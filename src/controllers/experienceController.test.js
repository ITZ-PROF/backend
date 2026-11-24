import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../config/db.js';
import {
    createExperienceDraft,
    getExperienceDraft,
    listExperienceDrafts,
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

test('lists only the authenticated creator’s drafts', async () => {
    let findManyArgs;
    await withMockedPrismaMethod('findMany', async (args) => {
        findManyArgs = args;
        return [];
    }, async () => {
        const res = createResponse();
        await listExperienceDrafts({ auth: { user: { id: 'creator-id' } } }, res);

        assert.equal(res.statusCode, 200);
        assert.deepEqual(findManyArgs.where, { creatorId: 'creator-id' });
        assert.deepEqual(res.body.data.experiences, []);
    });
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

test('allows updates only while the creator’s experience is a draft', async () => {
    let updateArgs;
    await withMockedPrismaMethod('updateMany', async (args) => {
        updateArgs = args;
        return { count: 0 };
    }, async () => {
        const res = createResponse();
        await updateExperienceDraft({
            params: { id: 'draft-id' },
            body: { heartfeltMessage: 'A new message' },
            auth: { user: { id: 'creator-id' } },
        }, res);

        assert.equal(res.statusCode, 404);
        assert.deepEqual(updateArgs.where, {
            id: 'draft-id',
            creatorId: 'creator-id',
            status: 'DRAFT',
        });
    });
});
