import test from 'node:test';
import assert from 'node:assert/strict';
import { authCookieOptions, getFrontendUrl } from './auth.js';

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

function withEnv(values, run) {
    const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
    Object.assign(process.env, values);
    try {
        run();
    } finally {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
}

test('email links follow the allowed site the request came from', () => {
    withEnv({
        CORS_ORIGINS: 'https://digitalloveexperience.live,https://staging-tunnel.example',
        FRONTEND_URL: 'https://staging-tunnel.example',
    }, () => {
        assert.equal(getFrontendUrl('https://digitalloveexperience.live'), 'https://digitalloveexperience.live');
        assert.equal(getFrontendUrl('https://staging-tunnel.example'), 'https://staging-tunnel.example');
    });
});

test('email links fall back to FRONTEND_URL for unknown or missing origins', () => {
    withEnv({
        CORS_ORIGINS: 'https://digitalloveexperience.live',
        FRONTEND_URL: 'https://digitalloveexperience.live',
    }, () => {
        assert.equal(getFrontendUrl('https://evil.example'), 'https://digitalloveexperience.live');
        assert.equal(getFrontendUrl(undefined), 'https://digitalloveexperience.live');
        assert.equal(getFrontendUrl('not a url'), 'https://digitalloveexperience.live');
    });
});
