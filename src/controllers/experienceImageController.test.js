import test from 'node:test';
import assert from 'node:assert/strict';
import {
    deleteExperienceImage,
    uploadExperienceImage,
} from './experienceImageController.js';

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

async function withSupabaseSettings(callback) {
    const keys = [
        'SUPABASE_URL',
        'SUPABASE_SECRET_KEY',
        'SUPABASE_SECRET_KEYS',
        'SUPABASE_STORAGE_BUCKET',
    ];
    const previousSettings = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    const previousFetch = globalThis.fetch;
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test-key';
    delete process.env.SUPABASE_SECRET_KEYS;
    process.env.SUPABASE_STORAGE_BUCKET = 'experience-images';

    try {
        await callback();
    } finally {
        globalThis.fetch = previousFetch;
        for (const key of keys) {
            if (previousSettings[key] === undefined) delete process.env[key];
            else process.env[key] = previousSettings[key];
        }
    }
}

test('rejects unsupported image content types', async () => {
    const res = createResponse();
    await uploadExperienceImage({
        get: () => 'image/gif',
        body: Buffer.from('not an accepted image'),
        auth: { user: { id: 'creator-id' } },
    }, res);

    assert.equal(res.statusCode, 415);
    assert.match(res.body.message, /JPEG, PNG, or WebP/);
});

test('returns the stored image path after a successful Supabase upload', async () => {
    await withSupabaseSettings(async () => {
        globalThis.fetch = async () => new Response(JSON.stringify({ Key: 'experience-images/image.webp' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
        const res = createResponse();
        await uploadExperienceImage({
            get: () => 'image/webp',
            body: Buffer.from('fake image'),
            auth: { user: { id: 'creator-id' } },
        }, res);

        assert.equal(res.statusCode, 201);
        assert.match(res.body.data.heroImagePath, /^creator-id\/[a-f\d-]+\.webp$/i);
    });
});

test('deletes only an image owned by the authenticated creator', async () => {
    await withSupabaseSettings(async () => {
        globalThis.fetch = async () => new Response(JSON.stringify({}), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
        const res = createResponse();
        await deleteExperienceImage({
            body: { heroImagePath: 'creator-id/550e8400-e29b-41d4-a716-446655440000.webp' },
            auth: { user: { id: 'creator-id' } },
        }, res);

        assert.equal(res.statusCode, 200);
    });
});
