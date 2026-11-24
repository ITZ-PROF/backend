import { randomUUID } from 'node:crypto';
import { createAdminClient } from '@supabase/server/core';

export const EXPERIENCE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const EXPERIENCE_IMAGE_TYPES = new Map([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp'],
]);

const SIGNED_URL_TTL_SECONDS = 60 * 60;
const STORAGE_REQUEST_TIMEOUT_MS = 15000;

function getStorageConfig() {
    const url = process.env.SUPABASE_URL?.replace(/\/+$/, '');
    const secretKey = process.env.SUPABASE_SECRET_KEY
        || process.env.SUPABASE_SECRET_KEYS
        || process.env.SUPABASE_SERVICE_ROLE_KEY;
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'experience-images';

    if (!url || !secretKey) {
        const error = new Error('Supabase Storage is not configured.');
        error.code = 'SUPABASE_STORAGE_NOT_CONFIGURED';
        throw error;
    }

    return {
        bucket,
        legacySecretKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SECRET_KEYS
            ? undefined
            : process.env.SUPABASE_SERVICE_ROLE_KEY,
    };
}

function createStorageClient(legacySecretKey) {
    const options = {
        supabaseOptions: {
            global: {
                fetch: (input, init = {}) => {
                    const timeoutSignal = AbortSignal.timeout(STORAGE_REQUEST_TIMEOUT_MS);
                    const signal = init.signal
                        ? AbortSignal.any([init.signal, timeoutSignal])
                        : timeoutSignal;
                    return globalThis.fetch(input, { ...init, signal });
                },
            },
        },
    };
    if (legacySecretKey) {
        options.env = { secretKeys: { default: legacySecretKey } };
    }
    return createAdminClient(options);
}

export function isExperienceImagePathOwnedBy(objectPath, creatorId) {
    if (typeof objectPath !== 'string' || typeof creatorId !== 'string') return false;
    const [ownerId, filename, ...extraSegments] = objectPath.split('/');
    return ownerId === creatorId
        && extraSegments.length === 0
        && /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}\.(jpg|png|webp)$/i.test(filename);
}

export function isExperienceImageStorageConfigured() {
    return Boolean(
        process.env.SUPABASE_URL
        && (
            process.env.SUPABASE_SECRET_KEY
            || process.env.SUPABASE_SECRET_KEYS
            || process.env.SUPABASE_SERVICE_ROLE_KEY
        )
    );
}

export async function storeExperienceImage({ creatorId, contentType, body }) {
    const extension = EXPERIENCE_IMAGE_TYPES.get(contentType);
    if (!extension) throw new Error('Unsupported experience image content type.');
    if (!Buffer.isBuffer(body) || body.length === 0) throw new Error('An image file is required.');
    if (body.length > EXPERIENCE_IMAGE_MAX_BYTES) throw new Error('The image must be no larger than 5 MB.');

    const { bucket, legacySecretKey } = getStorageConfig();
    const objectPath = `${creatorId}/${randomUUID()}.${extension}`;
    const { error } = await createStorageClient(legacySecretKey).storage.from(bucket).upload(objectPath, body, {
        contentType,
        upsert: false,
    });
    if (error) throw new Error(`Supabase Storage upload failed: ${error.message}`);
    return objectPath;
}

export async function createExperienceImageSignedUrl(objectPath) {
    const { bucket, legacySecretKey } = getStorageConfig();
    const { data, error } = await createStorageClient(legacySecretKey)
        .storage
        .from(bucket)
        .createSignedUrl(objectPath, SIGNED_URL_TTL_SECONDS);
    if (error) throw new Error(`Supabase Storage signed URL creation failed: ${error.message}`);
    if (!data?.signedUrl) throw new Error('Supabase Storage returned an invalid signed URL.');
    return data.signedUrl;
}

export async function deleteExperienceImageObject(objectPath) {
    const { bucket, legacySecretKey } = getStorageConfig();
    const { error } = await createStorageClient(legacySecretKey).storage.from(bucket).remove([objectPath]);
    if (error) throw new Error(`Supabase Storage image deletion failed: ${error.message}`);
}
