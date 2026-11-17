import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { prisma } from './db.js';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const JWT_ISSUER = 'digital-love-experience-api';
const JWT_AUDIENCE = 'digital-love-experience-frontend';

export function getAllowedOrigins() {
    const origins = (process.env.CORS_ORIGINS || process.env.FRONTEND_URL || 'http://localhost:3000')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);

    return [...new Set(origins.map((origin) => new URL(origin).origin))];
}

export function getFrontendUrl() {
    return new URL(process.env.FRONTEND_URL || 'http://localhost:3000').origin;
}

export function validateAuthConfiguration() {
    const secret = process.env.JWT_SECRET;
    if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
        throw new Error('JWT_SECRET must be configured with at least 32 bytes');
    }

    const sameSite = (process.env.COOKIE_SAME_SITE || 'strict').toLowerCase();
    if (!['strict', 'lax', 'none'].includes(sameSite)) {
        throw new Error('COOKIE_SAME_SITE must be strict, lax, or none');
    }
    if (sameSite === 'none' && process.env.NODE_ENV !== 'production') {
        throw new Error('COOKIE_SAME_SITE=none requires NODE_ENV=production');
    }

    getAllowedOrigins();
    getFrontendUrl();

    if (process.env.NODE_ENV === 'production') {
        for (const key of ['RESEND_API_KEY', 'EMAIL_FROM', 'FRONTEND_URL']) {
            if (!process.env[key]) {
                throw new Error(`${key} must be configured in production`);
            }
        }
    }
}

export function authCookieOptions() {
    const options = {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: (process.env.COOKIE_SAME_SITE || 'strict').toLowerCase(),
        path: '/',
        maxAge: SESSION_TTL_MS,
    };

    if (process.env.COOKIE_DOMAIN) options.domain = process.env.COOKIE_DOMAIN;
    return options;
}

export function clearAuthCookie(res) {
    const { maxAge, ...options } = authCookieOptions();
    res.clearCookie('jwt', options);
}

export async function createAuthSession(userId, res) {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    await prisma.authSession.deleteMany({
        where: {
            userId,
            OR: [
                { expiresAt: { lte: now } },
                { revokedAt: { not: null } },
            ],
        },
    });

    const sessionId = randomUUID();
    await prisma.authSession.create({
        data: { id: sessionId, userId, expiresAt },
    });

    try {
        const token = jwt.sign(
            { sub: userId },
            process.env.JWT_SECRET,
            {
                expiresIn: '7d',
                issuer: JWT_ISSUER,
                audience: JWT_AUDIENCE,
                jwtid: sessionId,
            }
        );
        res.cookie('jwt', token, authCookieOptions());
    } catch (error) {
        await prisma.authSession.update({
            where: { id: sessionId },
            data: { revokedAt: new Date() },
        });
        throw error;
    }
}

export function verifyAuthToken(token, options = {}) {
    return jwt.verify(token, process.env.JWT_SECRET, {
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        ...options,
    });
}
