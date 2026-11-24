import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createExperienceImageSignedUrl,
    deleteExperienceImageObject,
    isExperienceImagePathOwnedBy,
    storeExperienceImage,
} from './experienceImageStorage.js';

const storageEnvironment = {
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_test-key',
    SUPABASE_STORAGE_BUCKET: 'experience-images',
};
const additionalEnvironmentKeys = ['SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'];

async function withStorageEnvironment(callback) {
    const previousEnvironment = {};
    for (const key of [...Object.keys(storageEnvironment), ...additionalEnvironmentKeys]) {
        previousEnvironment[key] = process.env[key];
    }
    Object.assign(process.env, storageEnvironment);
    for (const key of additionalEnvironmentKeys) delete process.env[key];

    const previousFetch = globalThis.fetch;
    try {
        await callback();
    } finally {
        globalThis.fetch = previousFetch;
        for (const key of Object.keys(previousEnvironment)) {
            if (previousEnvironment[key] === undefined) delete process.env[key];
            else process.env[key] = previousEnvironment[key];
        }
    }
}

test('uploads supported images into a creator-scoped Supabase object path', async () => {
    await withStorageEnvironment(async () => {
        let requestUrl;
        let requestOptions;
        globalThis.fetch = async (url, options) => {
            requestUrl = url instanceof Request ? url.url : url;
            requestOptions = options;
            return new Response(JSON.stringify({ Key: 'experience-images/creator-id/image.png' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        };

        const body = Buffer.from('fake image bytes');
        const objectPath = await storeExperienceImage({
            creatorId: 'creator-id',
            contentType: 'image/png',
            body,
        });

        assert.match(objectPath, /^creator-id\/[a-f\d-]+\.png$/i);
        assert.equal(isExperienceImagePathOwnedBy(objectPath, 'creator-id'), true);
        assert.equal(isExperienceImagePathOwnedBy(objectPath, 'another-creator'), false);
        assert.equal(new URL(requestUrl).pathname, `/storage/v1/object/experience-images/${objectPath}`);
        assert.equal(requestOptions.method, 'POST');
        const headers = new Headers(requestOptions.headers);
        assert.equal(headers.get('Authorization'), 'Bearer sb_secret_test-key');
        assert.equal(headers.get('apikey'), 'sb_secret_test-key');
        assert.equal(headers.get('Content-Type'), 'image/png');
        assert.equal(requestOptions.body, body);
    });
});

test('continues to accept the legacy service-role environment variable', async () => {
    await withStorageEnvironment(async () => {
        delete process.env.SUPABASE_SECRET_KEY;
        process.env.SUPABASE_SERVICE_ROLE_KEY = 'legacy-service-role-key';
        let requestHeaders;
        globalThis.fetch = async (_url, options) => {
            requestHeaders = new Headers(options.headers);
            return new Response(JSON.stringify({ Key: 'experience-images/creator-id/image.png' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        };

        await storeExperienceImage({
            creatorId: 'creator-id',
            contentType: 'image/png',
            body: Buffer.from('fake image bytes'),
        });

        assert.equal(requestHeaders.get('apikey'), 'legacy-service-role-key');
        assert.equal(requestHeaders.get('Authorization'), 'Bearer legacy-service-role-key');
    });
});

test('creates a signed URL for a private image object', async () => {
    await withStorageEnvironment(async () => {
        globalThis.fetch = async () => new Response(JSON.stringify({
            signedURL: '/object/sign/experience-images/creator-id/photo.png?token=temporary',
        }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });

        const signedUrl = await createExperienceImageSignedUrl(
            'creator-id/550e8400-e29b-41d4-a716-446655440000.png'
        );

        assert.equal(
            signedUrl,
            'https://project.supabase.co/storage/v1/object/sign/experience-images/creator-id/photo.png?token=temporary'
        );
    });
});

test('deletes only the requested Supabase object path', async () => {
    await withStorageEnvironment(async () => {
        let requestOptions;
        globalThis.fetch = async (_url, options) => {
            requestOptions = options;
            return new Response(JSON.stringify({}), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        };

        const objectPath = 'creator-id/550e8400-e29b-41d4-a716-446655440000.jpg';
        await deleteExperienceImageObject(objectPath);

        assert.equal(requestOptions.method, 'DELETE');
        assert.deepEqual(JSON.parse(requestOptions.body), { prefixes: [objectPath] });
    });
});
