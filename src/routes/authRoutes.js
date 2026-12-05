import express from 'express';
import rateLimit from 'express-rate-limit';
import {
    getCurrentUser,
    loginUser,
    logoutUser,
    registerUser,
    requestPasswordReset,
    resendVerificationEmail,
    resetPassword,
    verifyEmail,
} from '../controllers/authController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { requireTrustedOrigin } from '../middleware/requireTrustedOrigin.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

const router = express.Router();

const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 8,
    message: 'Too many sign-in attempts. Please try again later.',
});

const signupLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    message: 'Too many account requests. Please try again later.',
});

const recoveryLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    message: 'Too many recovery requests. Please try again later.',
});

router.post('/register', requireTrustedOrigin, signupLimiter, registerUser);
router.post('/verify-email', requireTrustedOrigin, signupLimiter, verifyEmail);
router.post('/resend-verification', requireTrustedOrigin, recoveryLimiter, resendVerificationEmail);
router.post('/login', requireTrustedOrigin, loginLimiter, loginUser);
router.get('/me', requireAuth, getCurrentUser);
router.post('/logout', requireTrustedOrigin, logoutUser);
router.post('/password-reset/request', requireTrustedOrigin, recoveryLimiter, requestPasswordReset);
router.post('/password-reset/confirm', requireTrustedOrigin, recoveryLimiter, resetPassword);

export default router;
