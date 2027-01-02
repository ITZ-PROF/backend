import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { prisma } from '../config/db.js';
import {
    addDashboardImageUrls,
    createExperienceDraft,
    deleteExperience,
    getExperienceDraft,
    getSharedExperience,
    listExperienceDrafts,
    replyToSharedExperience,
    updateExperienceDraft,
} from './experienceController.js';

const draftPayload = {
    creatorName: 'Alex',
    recipientName: 'Sam',
    recipientRelationship: 'Friend',
    occasion: 'birthday',
    templateKey: 'birthday-template-1',
    heroImagePath: 'creator-id/550e8400-e29b-41d4-a716-446655440000.jpg',
    heartfeltMessage: 'Happy birthday!',
    quoteText: '',
    selectedColor: 'purple',
    themeMode: 'dark',
    paymentPhone: '0241234567',
    paymentProvider: 'momo',
};

function createResponse() {
    return {
        statusCode: 0,
        body: null,
        status(statusCode) {
            this.statusCode = statusCode;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        },
    };
}

async function withMockedPrismaMethod(methodName, implementation, callback) {
    const original = prisma.experience[methodName];
    prisma.experience[methodName] = implementation;
    try {
        await callback();
    } finally {
        prisma.experience[methodName] = original;
    }
}

test('creates a draft under the authenticated creator', async () => {
    let createArgs;
    await withMockedPrismaMethod('create', async (args) => {
        createArgs = args;
        return { id: 'draft-id', ...args.data };
    }, async () => {
        const res = createResponse();
        await createExperienceDraft({
            body: draftPayload,
            auth: { user: { id: 'creator-id' } },
        }, res);

        assert.equal(res.statusCode, 201);
        assert.equal(createArgs.data.creatorId, 'creator-id');
        assert.equal(createArgs.data.heroImagePath, 'creator-id/550e8400-e29b-41d4-a716-446655440000.jpg');
        assert.equal(createArgs.data.status, undefined);
        assert.equal(res.body.data.experience.id, 'draft-id');
    });
});

test('rejects another creator’s uploaded image path', async () => {
    const res = createResponse();
    await createExperienceDraft({
        body: {
            ...draftPayload,
            heroImagePath: 'other-creator/550e8400-e29b-41d4-a716-446655440000.jpg',
        },
        auth: { user: { id: 'creator-id' } },
    }, res);

    assert.equal(res.statusCode, 400);
});

test('rejects another creator’s image in the gallery', async () => {
    const res = createResponse();
    await createExperienceDraft({
        body: {
            ...draftPayload,
            galleryImagePaths: [
                'creator-id/550e8400-e29b-41d4-a716-446655440001.jpg',
                'other-creator/550e8400-e29b-41d4-a716-446655440002.jpg',
            ],
        },
        auth: { user: { id: 'creator-id' } },
    }, res);

    assert.equal(res.statusCode, 400);
});

test('lists only the authenticated creator’s drafts', async () => {
    let findManyArgs;
    let expiryArgs;
    await withMockedPrismaMethod('updateMany', async (args) => {
        expiryArgs = args;
        return { count: 0 };
    }, async () => {
        await withMockedPrismaMethod('findMany', async (args) => {
            findManyArgs = args;
            return [];
        }, async () => {
            const res = createResponse();
            await listExperienceDrafts({ auth: { user: { id: 'creator-id' } } }, res);

            assert.equal(res.statusCode, 200);
            assert.deepEqual(findManyArgs.where, { creatorId: 'creator-id' });
            assert.deepEqual(res.body.data.experiences, []);
            assert.equal(expiryArgs.where.creatorId, 'creator-id');
            assert.equal(expiryArgs.where.status, 'ACTIVE');
            assert.ok(expiryArgs.where.expiresAt.lte instanceof Date);
            assert.deepEqual(expiryArgs.data, { status: 'EXPIRED' });
        });
    });
});

test('automatically expires active experiences after 15 days when reading a draft', async () => {
    let expiryArgs;
    await withMockedPrismaMethod('updateMany', async (args) => {
        expiryArgs = args;
        return { count: 1 };
    }, async () => {
        await withMockedPrismaMethod('findFirst', async () => ({
            id: 'experience-id',
            creatorId: 'creator-id',
            heroImagePath: null,
            status: 'ACTIVE',
            expiresAt: new Date('2026-01-01T00:00:00.000Z'),
        }), async () => {
            const res = createResponse();
            await getExperienceDraft({
                params: { id: 'experience-id' },
                auth: { user: { id: 'creator-id' } },
            }, res);

            assert.equal(res.statusCode, 200);
            assert.equal(res.body.data.experience.status, 'EXPIRED');
            assert.equal(expiryArgs.where.id, 'experience-id');
            assert.equal(expiryArgs.where.creatorId, 'creator-id');
            assert.equal(expiryArgs.where.status, 'ACTIVE');
            assert.ok(expiryArgs.where.expiresAt.lte instanceof Date);
            assert.deepEqual(expiryArgs.data, { status: 'EXPIRED' });
        });
    });
});

test('adds signed URLs for creator-owned dashboard images', async () => {
    const experiences = [
        { id: 'with-image', heroImagePath: draftPayload.heroImagePath },
        { id: 'without-image', heroImagePath: null },
    ];
    const signedPaths = [];

    const result = await addDashboardImageUrls(experiences, 'creator-id', async (path) => {
        signedPaths.push(path);
        return `https://images.example/${path}`;
    });

    assert.deepEqual(signedPaths, [draftPayload.heroImagePath]);
    assert.equal(result[0].heroImageUrl, `https://images.example/${draftPayload.heroImagePath}`);
    assert.equal(result[1].heroImageUrl, undefined);
});

test('does not sign dashboard image paths owned by another creator', async () => {
    await assert.rejects(
        addDashboardImageUrls(
            [{ heroImagePath: 'another-creator/550e8400-e29b-41d4-a716-446655440000.jpg' }],
            'creator-id',
            async () => 'https://images.example/photo.jpg'
        ),
        /image path is invalid/
    );
});

test('does not expose another creator’s draft by id', async () => {
    let findFirstArgs;
    await withMockedPrismaMethod('findFirst', async (args) => {
        findFirstArgs = args;
        return null;
    }, async () => {
        const res = createResponse();
        await getExperienceDraft({
            params: { id: 'draft-id' },
            auth: { user: { id: 'creator-id' } },
        }, res);

        assert.equal(res.statusCode, 404);
        assert.deepEqual(findFirstArgs.where, { id: 'draft-id', creatorId: 'creator-id' });
    });
});

/** Runs an update against a saved experience; returns the response and the update's arguments. */
/** Runs the update against one saved experience; `changedMeanwhile` makes the guarded write miss. */
async function runUpdate(saved, body, { changedMeanwhile = false } = {}) {
    const updateCalls = [];
    let current = saved && { ...saved };
    let result;
    await withMockedPrismaMethod('findFirst', async (args) => (
        args.where.status && current && !args.where.status.in.includes(current.status) ? null : current
    ), () => withMockedPrismaMethod('findMany', async () => (current ? [current] : []), async () => {
        await withMockedPrismaMethod('updateMany', async (args) => {
            // The expiry sweep filters on expiresAt; the edit itself does not.
            if (args.where.expiresAt) return { count: 0 };
            updateCalls.push(args);
            if (changedMeanwhile) return { count: 0 };
            current = { ...current, ...args.data };
            return { count: 1 };
        }, async () => {
            const res = createResponse();
            await updateExperienceDraft({
                params: { id: 'experience-id' },
                body,
                auth: { user: { id: 'creator-id' } },
            }, res);
            result = { res, update: updateCalls[0], current };
        });
    }));
    return result;
}

const savedExperience = (overrides = {}) => ({
    id: 'experience-id',
    creatorId: 'creator-id',
    recipientName: 'Sam',
    occasion: 'birthday',
    templateKey: 'birthday-template-1',
    heroImagePath: null,
    galleryImagePaths: [],
    status: 'DRAFT',
    ...overrides,
});

test('updates drafts, experiences awaiting payment and live ones, but not expired ones', async () => {
    for (const status of ['DRAFT', 'PENDING_PAYMENT', 'ACTIVE']) {
        const { res, update } = await runUpdate(savedExperience({ status }), { heartfeltMessage: 'A new message' });
        assert.equal(res.statusCode, 200, status);
        assert.equal(update.where.id, 'experience-id');
        assert.equal(update.where.creatorId, 'creator-id');
        assert.equal(update.where.status, status);
        // A live one only while it hasn't reached its end date.
        assert.equal(Boolean(update.where.OR), status === 'ACTIVE');
        assert.deepEqual(update.data, { heartfeltMessage: 'A new message' });
    }

    const expired = await runUpdate(savedExperience({ status: 'EXPIRED' }), { heartfeltMessage: 'Too late' });
    assert.equal(expired.res.statusCode, 404);
    assert.equal(expired.update, undefined);

    const missing = await runUpdate(null, { heartfeltMessage: 'Nobody' });
    assert.equal(missing.res.statusCode, 404);
});

test('a published experience keeps its recipient and occasion', async () => {
    const live = savedExperience({ status: 'ACTIVE' });
    for (const body of [{ recipientName: 'Someone else' }, { occasion: 'christmas', templateKey: 'christmas-eve' }]) {
        const { res, update } = await runUpdate(live, body);
        assert.equal(res.statusCode, 400);
        assert.match(res.body.message, /can't be changed after the experience is published/);
        assert.equal(update, undefined);
    }
    // Sending the same values is fine: the builder sends every field.
    const same = await runUpdate(live, { recipientName: ' Sam ', occasion: 'birthday', heartfeltMessage: 'Still you' });
    assert.equal(same.res.statusCode, 200);

    // Paid once, expired and being paid for again: still locked.
    const repaying = await runUpdate(
        savedExperience({ status: 'PENDING_PAYMENT', activatedAt: new Date('2026-11-01T00:00:00.000Z') }),
        { recipientName: 'Someone else' },
    );
    assert.equal(repaying.res.statusCode, 400);
    assert.equal(repaying.update, undefined);

    // Drafts can still change both.
    const draft = await runUpdate(savedExperience(), { recipientName: 'Kim', occasion: 'christmas', templateKey: 'christmas-eve' });
    assert.equal(draft.res.statusCode, 200);
});

test('a template sent on its own must belong to the saved occasion', async () => {
    const { res, update } = await runUpdate(savedExperience({ status: 'ACTIVE' }), { templateKey: 'christmas-eve' });
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /template for this occasion/);
    assert.equal(update, undefined);

    const ok = await runUpdate(savedExperience({ status: 'ACTIVE' }), { templateKey: 'birthday-elegant' });
    assert.equal(ok.res.statusCode, 200);
});

test('an empty hero photo path removes the photo', async () => {
    const { res, update } = await runUpdate(
        savedExperience({ heroImagePath: 'creator-id/550e8400-e29b-41d4-a716-446655440000.jpg' }),
        { heroImagePath: '' },
    );
    assert.equal(res.statusCode, 200);
    assert.deepEqual(update.data, { heroImagePath: null });
});

test('public sharing returns active content without internal or payment data', async () => {
    const experience = {
        id: 'internal-id',
        creatorId: 'creator-id',
        creatorName: 'Alex',
        recipientName: 'Sam',
        recipientRelationship: 'Friend',
        occasion: 'birthday',
        templateKey: 'birthday-template-1',
        shareToken: 'random-public-token',
        heroImagePath: null,
        heartfeltMessage: 'Happy birthday!',
        quoteText: 'A favorite quote',
        selectedColor: 'purple',
        themeMode: 'dark',
        paymentPhone: '0241234567',
        paymentProvider: 'momo',
        isPaymentSimulated: false,
        status: 'ACTIVE',
        createdAt: new Date('2026-11-24T00:00:00.000Z'),
    };
    let findUniqueArgs;
    await withMockedPrismaMethod('findUnique', async (args) => {
        findUniqueArgs = args;
        return experience;
    }, () => withMockedPrismaMethod('updateMany', async () => ({ count: 1 }), async () => {
        const res = createResponse();
        await getSharedExperience({ params: { token: 'random-public-token' } }, res);

        assert.equal(res.statusCode, 200);
        assert.deepEqual(findUniqueArgs.where, { shareToken: 'random-public-token' });
        assert.equal(res.body.data.experience.creatorName, 'Alex');
        assert.equal(res.body.data.experience.id, undefined);
        assert.equal(res.body.data.experience.paymentPhone, undefined);
        assert.equal(res.body.data.experience.paymentProvider, undefined);
        assert.equal(res.body.data.experience.creatorId, undefined);
        assert.equal(res.body.data.experience.isPaymentSimulated, undefined);
        assert.equal(res.body.data.experience.shareToken, undefined);
    }));
});

function sharedRequest({ headers = {}, cookies = {} } = {}) {
    return {
        params: { token: 'random-public-token' },
        cookies,
        get: (name) => headers[name.toLowerCase()],
    };
}

const activeSharedExperience = {
    id: 'internal-id',
    creatorId: 'creator-id',
    creatorName: 'Alex',
    recipientName: 'Sam',
    occasion: 'birthday',
    templateKey: 'birthday-template-1',
    heroImagePath: null,
    heartfeltMessage: 'Happy birthday!',
    quoteText: null,
    selectedColor: 'purple',
    themeMode: 'dark',
    isPaymentSimulated: false,
    status: 'ACTIVE',
    firstOpenedAt: null,
    createdAt: new Date('2026-11-24T00:00:00.000Z'),
};

test('records the first time the recipient opens a shared link', async () => {
    let updateArgs;
    await withMockedPrismaMethod('findUnique', async () => activeSharedExperience, () => withMockedPrismaMethod('updateMany', async (args) => {
        updateArgs = args;
        return { count: 1 };
    }, async () => {
        const res = createResponse();
        await getSharedExperience(sharedRequest(), res);

        assert.equal(res.statusCode, 200);
        assert.deepEqual(updateArgs.where, { id: 'internal-id', firstOpenedAt: null });
        assert.equal(res.body.data.experience.viewerIsCreator, false);
        assert.ok(res.body.data.experience.firstOpenedAt instanceof Date);
    }));
});

test('keeps the original first-open date on later visits', async () => {
    const firstOpenedAt = new Date('2026-12-01T08:00:00.000Z');
    let updated = false;
    await withMockedPrismaMethod('findUnique', async () => ({ ...activeSharedExperience, firstOpenedAt }), () => withMockedPrismaMethod('updateMany', async () => {
        updated = true;
        return { count: 0 };
    }, async () => {
        const res = createResponse();
        await getSharedExperience(sharedRequest(), res);

        assert.equal(updated, false);
        assert.equal(res.body.data.experience.firstOpenedAt, firstOpenedAt);
    }));
});

test('does not count the creator viewing their own link as the recipient opening it', async () => {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'test-secret-for-share-open';
    const creatorToken = jwt.sign({ sub: 'creator-id' }, process.env.JWT_SECRET, {
        issuer: 'digital-love-experience-api',
        audience: 'digital-love-experience-frontend',
        jwtid: 'session-id',
    });
    let updated = false;
    try {
        await withMockedPrismaMethod('findUnique', async () => activeSharedExperience, () => withMockedPrismaMethod('updateMany', async () => {
            updated = true;
            return { count: 1 };
        }, async () => {
            const res = createResponse();
            await getSharedExperience(sharedRequest({ cookies: { jwt: creatorToken } }), res);

            assert.equal(res.statusCode, 200);
            assert.equal(updated, false);
            assert.equal(res.body.data.experience.viewerIsCreator, true);
        }));
    } finally {
        process.env.JWT_SECRET = previousSecret;
    }
});

test('does not count link-preview lookups as the recipient opening the gift', async () => {
    let updated = false;
    await withMockedPrismaMethod('findUnique', async () => activeSharedExperience, () => withMockedPrismaMethod('updateMany', async () => {
        updated = true;
        return { count: 1 };
    }, async () => {
        const res = createResponse();
        await getSharedExperience(sharedRequest({ headers: { 'x-dle-link-preview': '1' } }), res);

        assert.equal(res.statusCode, 200);
        assert.equal(updated, false);
        assert.equal(res.body.data.experience.firstOpenedAt, null);
    }));
});

test('public sharing rejects drafts and simulated-payment records', async () => {
    for (const experience of [
        { status: 'DRAFT', isPaymentSimulated: false },
        { status: 'ACTIVE', isPaymentSimulated: true },
    ]) {
        await withMockedPrismaMethod('findUnique', async () => experience, async () => {
            const res = createResponse();
            await getSharedExperience({ params: { token: 'not-shareable' } }, res);
            assert.equal(res.statusCode, 404);
        });
    }
});

test('expires the public link when its 15-day lifetime has passed', async () => {
    let updateArgs;
    await withMockedPrismaMethod('updateMany', async (args) => {
        updateArgs = args;
        return { count: 1 };
    }, async () => {
        await withMockedPrismaMethod('findUnique', async () => ({
            id: 'experience-id',
            creatorId: 'creator-id',
            shareToken: 'expired-token',
            heroImagePath: null,
            status: 'ACTIVE',
            isPaymentSimulated: false,
            expiresAt: new Date('2026-01-01T00:00:00.000Z'),
        }), async () => {
            const res = createResponse();
            await getSharedExperience({ params: { token: 'expired-token' } }, res);

            assert.equal(res.statusCode, 404);
            assert.equal(updateArgs.where.id, 'experience-id');
            assert.equal(updateArgs.where.status, 'ACTIVE');
            assert.ok(updateArgs.where.expiresAt.lte instanceof Date);
            assert.deepEqual(updateArgs.data, { status: 'EXPIRED' });
        });
    });
});

test('deletes a creator-owned experience', async () => {
    let findArgs;
    let deleteArgs;
    await withMockedPrismaMethod('findFirst', async (args) => {
        findArgs = args;
        return { id: 'experience-id', heroImagePath: null };
    }, async () => {
        await withMockedPrismaMethod('deleteMany', async (args) => {
            deleteArgs = args;
            return { count: 1 };
        }, async () => {
            const res = createResponse();
            await deleteExperience({
                params: { id: 'experience-id' },
                auth: { user: { id: 'creator-id' } },
            }, res);

            assert.equal(res.statusCode, 200);
            assert.equal(res.body.status, 'success');
            assert.deepEqual(findArgs.where, { id: 'experience-id', creatorId: 'creator-id' });
            assert.deepEqual(deleteArgs.where, { id: 'experience-id', creatorId: 'creator-id' });
        });
    });
});

test('returns 404 when deleting an unowned or missing experience', async () => {
    await withMockedPrismaMethod('findFirst', async () => null, async () => {
        const res = createResponse();
        await deleteExperience({
            params: { id: 'missing-id' },
            auth: { user: { id: 'creator-id' } },
        }, res);

        assert.equal(res.statusCode, 404);
    });
});

function replyRequest(body, options) {
    return { ...sharedRequest(options), body };
}

test('lets the recipient send a heart with an optional thank-you note', async () => {
    let updateArgs;
    await withMockedPrismaMethod('findUnique', async () => activeSharedExperience, () => withMockedPrismaMethod('update', async (args) => {
        updateArgs = args;
        return { ...activeSharedExperience, ...args.data };
    }, async () => {
        const res = createResponse();
        await replyToSharedExperience(replyRequest({ message: '  Thank you, I love it!  ' }), res);

        assert.equal(res.statusCode, 200);
        assert.equal(updateArgs.where.id, 'internal-id');
        assert.equal(updateArgs.data.recipientReplyMessage, 'Thank you, I love it!');
        assert.ok(updateArgs.data.recipientReplyAt instanceof Date);
        assert.equal(res.body.data.reply.message, 'Thank you, I love it!');
    }));
});

test('a heart without a note is a valid reply', async () => {
    let updateArgs;
    await withMockedPrismaMethod('findUnique', async () => activeSharedExperience, () => withMockedPrismaMethod('update', async (args) => {
        updateArgs = args;
        return { ...activeSharedExperience, ...args.data };
    }, async () => {
        const res = createResponse();
        await replyToSharedExperience(replyRequest({}), res);

        assert.equal(res.statusCode, 200);
        assert.equal(updateArgs.data.recipientReplyMessage, null);
    }));
});

test('rejects reply notes that are too long or not text', async () => {
    for (const body of [{ message: 'x'.repeat(281) }, { message: 42 }]) {
        const res = createResponse();
        await replyToSharedExperience(replyRequest(body), res);
        assert.equal(res.statusCode, 400);
    }
});

test('does not accept replies to drafts or expired gifts', async () => {
    for (const experience of [
        { ...activeSharedExperience, status: 'DRAFT' },
        { ...activeSharedExperience, expiresAt: new Date('2020-01-01T00:00:00.000Z') },
    ]) {
        await withMockedPrismaMethod('findUnique', async () => experience, async () => {
            const res = createResponse();
            await replyToSharedExperience(replyRequest({ message: 'Hi' }), res);
            assert.equal(res.statusCode, 404);
        });
    }
});

test('a paid experience cannot be saved with its required details blanked out', async () => {
    for (const status of ['PENDING_PAYMENT', 'ACTIVE']) {
        const { res, update } = await runUpdate(savedExperience({ status }), { heartfeltMessage: '' });
        assert.equal(res.statusCode, 400, status);
        assert.match(res.body.message, /required detail/);
        assert.equal(update, undefined);
    }
    const draft = await runUpdate(savedExperience(), { heartfeltMessage: '' });
    assert.equal(draft.res.statusCode, 200);
});

test('a save that loses a race with a payment or the end date asks to try again', async () => {
    const { res } = await runUpdate(savedExperience({ status: 'PENDING_PAYMENT' }), { heartfeltMessage: 'Hi' }, { changedMeanwhile: true });
    assert.equal(res.statusCode, 409);
    assert.match(res.body.message, /changed while you were saving/);
});
