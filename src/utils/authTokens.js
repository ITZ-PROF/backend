import { createHash, randomBytes } from 'node:crypto';

export function createOpaqueToken() {
    return randomBytes(32).toString('hex');
}

export function hashOpaqueToken(token) {
    return createHash('sha256').update(token).digest('hex');
}
