import { getAllowedOrigins } from '../config/auth.js';

export function requireTrustedOrigin(req, res, next) {
    const origin = req.get('origin');
    if (origin && getAllowedOrigins().includes(origin)) {
        return next();
    }

    // Name the rejected origin so a mismatch (www, http, a new tunnel URL, a missing header) can be
    // seen from the device that hit it and in the server logs. It is the caller's own header.
    const received = origin || 'none';
    console.warn(`Rejected ${req.method} ${req.originalUrl}: origin ${received} is not in CORS_ORIGINS`);
    return res.status(403).json({
        status: 'fail',
        message: `This request origin is not allowed (${received}).`,
    });
}
