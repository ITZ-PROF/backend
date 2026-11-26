import test from 'node:test';
import assert from 'node:assert/strict';
import { authCookieOptions } from './auth.js';

test('uses a secure host-only lax cookie by default in production', () => {
    const previousEnvironment = process.env.NODE_ENV;
    const previousSameSite = process.env.COOKIE_SAME_SITE;
    const previousDomain = process.env.COOKIE_DOMAIN;

    try {
        process.env.NODE_ENV = 'production';
        delete process.env.COOKIE_SAME_SITE;
        process.env.COOKIE_DOMAIN = 'backend-ik78.onrender.com';

        const options = authCookieOptions();

        assert.equal(options.httpOnly, true);
        assert.equal(options.secure, true);
        assert.equal(options.sameSite, 'lax');
        assert.equal(options.path, '/');
        assert.equal(Object.hasOwn(options, 'domain'), false);
    } finally {
        if (previousEnvironment === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previousEnvironment;
        if (previousSameSite === undefined) delete process.env.COOKIE_SAME_SITE;
        else process.env.COOKIE_SAME_SITE = previousSameSite;
        if (previousDomain === undefined) delete process.env.COOKIE_DOMAIN;
        else process.env.COOKIE_DOMAIN = previousDomain;
    }
});
