import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const ORIGIN = 'https://app.example';
const SECRET = 'route-test-shared-secret-0123456789abcdef';
process.env.CORS_ORIGINS = ORIGIN;
process.env.PROXY_SHARED_SECRET = SECRET;

const { default: authRoutes } = await import('./authRoutes.js');
// Loading the other routers catches broken imports in them too.
await import('./experienceRoutes.js');
await import('./paymentRoutes.js');

async function withServer(run) {
    const app = express();
    app.use(express.json());
    app.use('/auth', authRoutes);
    const server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
    try {
        await run(`http://127.0.0.1:${server.address().port}`);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

function register(base, clientIp) {
    // An empty body fails validation before any database work, but still counts toward the limit.
    return fetch(`${base}/auth/register`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            origin: ORIGIN,
            'x-client-ip': clientIp,
            'x-proxy-secret': SECRET,
        },
        body: '{}',
    });
}

test('sign-up limits apply per visitor, not to everyone behind the Worker', async () => {
    await withServer(async (base) => {
        for (let attempt = 0; attempt < 5; attempt += 1) {
            assert.notEqual((await register(base, '41.66.10.20')).status, 429);
        }
        assert.equal((await register(base, '41.66.10.20')).status, 429);
        // A different visitor arriving through the same proxy is unaffected.
        assert.notEqual((await register(base, '154.160.1.7')).status, 429);
    });
});
