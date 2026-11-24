import {
    EXPERIENCE_IMAGE_MAX_BYTES,
    EXPERIENCE_IMAGE_TYPES,
    deleteExperienceImageObject,
    isExperienceImagePathOwnedBy,
    isExperienceImageStorageConfigured,
    storeExperienceImage,
} from '../services/experienceImageStorage.js';

export async function uploadExperienceImage(req, res) {
    const contentType = (req.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!EXPERIENCE_IMAGE_TYPES.has(contentType)) {
        return res.status(415).json({
            status: 'fail',
            message: 'Choose a JPEG, PNG, or WebP image.',
        });
    }

    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({
            status: 'fail',
            message: 'Choose an image to upload.',
        });
    }

    if (req.body.length > EXPERIENCE_IMAGE_MAX_BYTES) {
        return res.status(413).json({
            status: 'fail',
            message: 'The image must be no larger than 5 MB.',
        });
    }

    if (!isExperienceImageStorageConfigured()) {
        return res.status(503).json({
            status: 'error',
            message: 'Image storage is not configured. Add the Supabase Storage settings to the backend environment.',
        });
    }

    try {
        const heroImagePath = await storeExperienceImage({
            creatorId: req.auth.user.id,
            contentType,
            body: req.body,
        });
        return res.status(201).json({ status: 'success', data: { heroImagePath } });
    } catch (error) {
        console.error('Unable to upload experience image:', error);
        return res.status(502).json({
            status: 'error',
            message: 'We could not upload this image. Check the Supabase Storage configuration and try again.',
        });
    }
}

export async function deleteExperienceImage(req, res) {
    const heroImagePath = req.body?.heroImagePath;
    if (!isExperienceImagePathOwnedBy(heroImagePath, req.auth.user.id)) {
        return res.status(400).json({ status: 'fail', message: 'The selected image is not available.' });
    }

    if (!isExperienceImageStorageConfigured()) {
        return res.status(503).json({
            status: 'error',
            message: 'Image storage is not configured. Add the Supabase Storage settings to the backend environment.',
        });
    }

    try {
        await deleteExperienceImageObject(heroImagePath);
        return res.status(200).json({ status: 'success' });
    } catch (error) {
        console.error('Unable to remove experience image:', error);
        return res.status(502).json({
            status: 'error',
            message: 'We could not remove this image. Please try again.',
        });
    }
}
