import { prisma } from '../config/db.js';
import { clearAuthCookie, verifyAuthToken } from '../config/auth.js';

export async function requireAuth(req, res, next) {
    const token = req.cookies?.jwt;
    if (!token) {
        return res.status(401).json({
            status: 'fail',
            message: 'Please sign in to continue.',
        });
    }

    try {
        const payload = verifyAuthToken(token);
        const session = await prisma.authSession.findUnique({
            where: { id: payload.jti },
            include: { user: true },
        });

        if (
            !session ||
            session.userId !== payload.sub ||
            session.revokedAt ||
            session.expiresAt <= new Date() ||
            !session.user.emailVerifiedAt
        ) {
            clearAuthCookie(res);
            return res.status(401).json({
                status: 'fail',
                message: 'Your session has expired. Please sign in again.',
            });
        }

        req.auth = {
            sessionId: session.id,
            user: {
                id: session.user.id,
                fullName: session.user.fullName,
                email: session.user.email,
                emailVerifiedAt: session.user.emailVerifiedAt,
            },
        };
        return next();
    } catch (error) {
        if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError' || error.name === 'NotBeforeError') {
            clearAuthCookie(res);
            return res.status(401).json({
                status: 'fail',
                message: 'Your session has expired. Please sign in again.',
            });
        }
        return next(error);
    }
}
