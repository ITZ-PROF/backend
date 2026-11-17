import { getAllowedOrigins } from '../config/auth.js';

export function requireTrustedOrigin(req, res, next) {
    const origin = req.get('origin');
    if (origin && getAllowedOrigins().includes(origin)) {
        return next();
    }

    return res.status(403).json({
        status: 'fail',
        message: 'This request origin is not allowed.',
    });
}
