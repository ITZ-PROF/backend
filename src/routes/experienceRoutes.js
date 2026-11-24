import express from 'express';
import rateLimit from 'express-rate-limit';
import {
    createExperienceDraft,
    getExperienceDraft,
    listExperienceDrafts,
    updateExperienceDraft,
} from '../controllers/experienceController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { requireTrustedOrigin } from '../middleware/requireTrustedOrigin.js';

const router = express.Router();

const writeLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { status: 'fail', message: 'Too many experience changes. Please try again later.' },
});

router.get('/', requireAuth, listExperienceDrafts);
router.post('/', requireTrustedOrigin, requireAuth, writeLimiter, createExperienceDraft);
router.get('/:id', requireAuth, getExperienceDraft);
router.patch('/:id', requireTrustedOrigin, requireAuth, writeLimiter, updateExperienceDraft);

export default router;
