import express from 'express';
import rateLimit from 'express-rate-limit';
import {
    initializeExperiencePayment,
    verifyPaystackCallback,
} from '../controllers/paystackController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { requireTrustedOrigin } from '../middleware/requireTrustedOrigin.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

const router = express.Router();

const paymentLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    message: 'Too many payment requests. Please try again later.',
});

router.post(
    '/paystack/experiences/:id/initialize',
    requireTrustedOrigin,
    requireAuth,
    paymentLimiter,
    initializeExperiencePayment
);
router.post(
    '/paystack/verify',
    requireTrustedOrigin,
    paymentLimiter,
    verifyPaystackCallback
);

export default router;
