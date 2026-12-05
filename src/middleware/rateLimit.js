import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

/**
 * Requests reach this API through the Cloudflare Worker, so `req.ip` is a Cloudflare address
 * shared by every visitor. The Worker forwards the visitor's real IP in `x-client-ip`, with a
 * shared secret in `x-proxy-secret` proving the header came from it and not from someone
 * calling the Render URL directly with a made-up IP.
 */
export const CLIENT_IP_HEADER = 'x-client-ip';
export const PROXY_SECRET_HEADER = 'x-proxy-secret';

function digest(value) {
    return createHash('sha256').update(value, 'utf8').digest();
}

function isTrustedProxy(req) {
    const expected = process.env.PROXY_SHARED_SECRET;
    const provided = req.get(PROXY_SECRET_HEADER);
    if (!expected || !provided) return false;
    // Compare fixed-length digests so the check takes the same time for any input.
    return timingSafeEqual(digest(provided), digest(expected));
}

/** The visitor's IP: the Worker's forwarded value when verified, otherwise the socket address. */
export function getClientIp(req) {
    const forwarded = req.get(CLIENT_IP_HEADER)?.trim();
    if (forwarded && isIP(forwarded) && isTrustedProxy(req)) return forwarded;
    return req.ip;
}

/** Rate-limit key per visitor; IPv6 addresses are grouped by /56 so one host can't rotate past it. */
export function clientRateLimitKey(req) {
    return ipKeyGenerator(getClientIp(req) || 'unknown');
}

export function createRateLimiter({ windowMs, limit, message }) {
    return rateLimit({
        windowMs,
        limit,
        standardHeaders: true,
        legacyHeaders: false,
        keyGenerator: clientRateLimitKey,
        message: { status: 'fail', message },
    });
}
