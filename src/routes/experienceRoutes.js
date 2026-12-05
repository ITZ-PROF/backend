import express from 'express';
import rateLimit from 'express-rate-limit';
import {
    createExperienceDraft,
    deleteExperience,
    getExperienceDraft,
    getSharedExperience,
    listExperienceDrafts,
    replyToSharedExperience,
    updateExperienceDraft,
} from '../controllers/experienceController.js';
import {
    deleteExperienceImage,
    uploadExperienceImage,
} from '../controllers/experienceImageController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { requireTrustedOrigin } from '../middleware/requireTrustedOrigin.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { EXPERIENCE_IMAGE_MAX_BYTES } from '../services/experienceImageStorage.js';

const router = express.Router();

const writeLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    message: 'Too many experience changes. Please try again later.',
});

const publicShareLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 120,
    message: 'Too many shared experience requests. Please try again later.',
});

// A recipient sends one reply per gift (they can edit it), so a handful of writes is plenty.
const replyLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    message: 'Too many replies. Please try again later.',
});

const parseExperienceImage = express.raw({
    type: () => true,
    limit: EXPERIENCE_IMAGE_MAX_BYTES,
});

function handleExperienceImageBody(req, res, next) {
    parseExperienceImage(req, res, (error) => {
        if (!error) return next();
        if (error.type === 'entity.too.large') {
            return res.status(413).json({
                status: 'fail',
                message: 'The image must be no larger than 5 MB.',
            });
        }
        return res.status(400).json({
            status: 'fail',
            message: 'We could not read this image. Please choose another file.',
        });
    });
}

router.get('/', requireAuth, listExperienceDrafts);
router.post(
    '/images',
    requireTrustedOrigin,
    requireAuth,
    writeLimiter,
    handleExperienceImageBody,
    uploadExperienceImage
);
router.delete('/images', requireTrustedOrigin, requireAuth, writeLimiter, deleteExperienceImage);
router.get('/share/:token', publicShareLimiter, getSharedExperience);
router.post('/share/:token/reply', requireTrustedOrigin, replyLimiter, replyToSharedExperience);
router.post('/', requireTrustedOrigin, requireAuth, writeLimiter, createExperienceDraft);
router.get('/:id', requireAuth, getExperienceDraft);
router.patch('/:id', requireTrustedOrigin, requireAuth, writeLimiter, updateExperienceDraft);
router.delete('/:id', requireTrustedOrigin, requireAuth, writeLimiter, deleteExperience);

export default router;
