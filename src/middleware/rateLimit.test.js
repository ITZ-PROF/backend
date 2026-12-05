import test from 'node:test';
import assert from 'node:assert/strict';
import { clientRateLimitKey, getClientIp } from './rateLimit.js';

const SECRET = 'a-long-shared-secret-for-tests-0123456789';

function fakeRequest(headers, ip = '172.64.0.1') {
    const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    return { ip, get: (name) => lower[name.toLowerCase()] };
}

function withSecret(value, run) {
    const previous = process.env.PROXY_SHARED_SECRET;
    if (value === undefined) delete process.env.PROXY_SHARED_SECRET;
    else process.env.PROXY_SHARED_SECRET = value;
    try {
        run();
    } finally {
        if (previous === undefined) delete process.env.PROXY_SHARED_SECRET;
        else process.env.PROXY_SHARED_SECRET = previous;
    }
}

test('uses the forwarded visitor IP when the Worker secret matches', () => {
    withSecret(SECRET, () => {
        const req = fakeRequest({ 'x-client-ip': '41.66.10.20', 'x-proxy-secret': SECRET });
        assert.equal(getClientIp(req), '41.66.10.20');
    });
});

test('gives different visitors behind the Worker different rate-limit keys', () => {
    withSecret(SECRET, () => {
        const a = fakeRequest({ 'x-client-ip': '41.66.10.20', 'x-proxy-secret': SECRET });
        const b = fakeRequest({ 'x-client-ip': '154.160.1.7', 'x-proxy-secret': SECRET });
        assert.notEqual(clientRateLimitKey(a), clientRateLimitKey(b));
    });
});

test('ignores a forwarded IP sent with a wrong or missing secret', () => {
    withSecret(SECRET, () => {
        assert.equal(getClientIp(fakeRequest({ 'x-client-ip': '1.2.3.4', 'x-proxy-secret': 'guess' })), '172.64.0.1');
        assert.equal(getClientIp(fakeRequest({ 'x-client-ip': '1.2.3.4' })), '172.64.0.1');
    });
});

test('ignores the forwarded IP when no secret is configured', () => {
    withSecret(undefined, () => {
        const req = fakeRequest({ 'x-client-ip': '1.2.3.4', 'x-proxy-secret': '' });
        assert.equal(getClientIp(req), '172.64.0.1');
    });
});

test('ignores a forwarded value that is not an IP address', () => {
    withSecret(SECRET, () => {
        const req = fakeRequest({ 'x-client-ip': 'not-an-ip', 'x-proxy-secret': SECRET });
        assert.equal(getClientIp(req), '172.64.0.1');
    });
});

test('groups IPv6 visitors by /56 so one host cannot rotate addresses', () => {
    withSecret(SECRET, () => {
        const a = fakeRequest({ 'x-client-ip': '2001:db8:abcd:1200::1', 'x-proxy-secret': SECRET });
        const b = fakeRequest({ 'x-client-ip': '2001:db8:abcd:12ff::9', 'x-proxy-secret': SECRET });
        assert.equal(clientRateLimitKey(a), clientRateLimitKey(b));
    });
});
