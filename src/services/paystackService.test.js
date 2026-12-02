import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
    getPaystackCheckoutConfig,
    initializePaystackTransaction,
    parseGhsAmountToPesewas,
    verifyPaystackTransaction,
    verifyPaystackWebhookSignature,
} from './paystackService.js';

async function withEnvironment(values, callback) {
    const previous = Object.fromEntries(
        Object.keys(values).map((key) => [key, process.env[key]])
    );
    Object.assign(process.env, values);
    try {
        await callback();
    } finally {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
}

async function withMockedFetch(implementation, callback) {
    const originalFetch = global.fetch;
    global.fetch = implementation;
    try {
        await callback();
    } finally {
        global.fetch = originalFetch;
    }
}

function jsonResponse(payload, ok = true) {
    return {
        ok,
        json: async () => payload,
    };
}

test('converts configured GHS amounts to pesewas without floating-point rounding', () => {
    assert.equal(parseGhsAmountToPesewas('20'), 2000);
    assert.equal(parseGhsAmountToPesewas('20.5'), 2050);
    assert.equal(parseGhsAmountToPesewas('0.01'), 1);
    assert.throws(() => parseGhsAmountToPesewas('0'), /positive/i);
    assert.throws(() => parseGhsAmountToPesewas('20.999'), /up to two decimals/i);
});

test('requires a test secret key when configured for test mode', async () => {
    await withEnvironment({
        PAYSTACK_MODE: 'test',
        PAYSTACK_SECRET_KEY: 'sk_live_not-a-real-key',
        PAYSTACK_AMOUNT_GHS: '20',
        PAYSTACK_CURRENCY: 'GHS',
        PAYSTACK_CALLBACK_URL: 'http://localhost:3000/payment/callback',
    }, async () => {
        assert.throws(() => getPaystackCheckoutConfig(), /test-mode secret key/i);
    });
});

test('returns checkout to the trusted frontend origin that started it', async () => {
    await withEnvironment({
        PAYSTACK_MODE: 'test',
        PAYSTACK_SECRET_KEY: 'sk_test_not-a-real-key',
        PAYSTACK_AMOUNT_GHS: '20',
        PAYSTACK_CURRENCY: 'GHS',
        PAYSTACK_CALLBACK_URL: 'https://prod.example.com/payment/callback',
        CORS_ORIGINS: 'https://prod.example.com,https://staging.example.com',
    }, async () => {
        assert.equal(
            getPaystackCheckoutConfig('https://staging.example.com').callbackUrl,
            'https://staging.example.com/payment/callback'
        );
        assert.equal(
            getPaystackCheckoutConfig('https://evil.example.com').callbackUrl,
            'https://prod.example.com/payment/callback'
        );
        assert.equal(
            getPaystackCheckoutConfig(undefined).callbackUrl,
            'https://prod.example.com/payment/callback'
        );
    });
});

test('initializes hosted checkout with the server-calculated amount and callback', async () => {
    await withEnvironment({
        PAYSTACK_MODE: 'test',
        PAYSTACK_SECRET_KEY: 'sk_test_not-a-real-key',
        PAYSTACK_AMOUNT_GHS: '20',
        PAYSTACK_CURRENCY: 'GHS',
        PAYSTACK_CALLBACK_URL: 'http://localhost:3000/payment/callback',
    }, async () => {
        let requestBody;
        await withMockedFetch(async (url, options) => {
            assert.equal(url, 'https://api.paystack.co/transaction/initialize');
            assert.equal(options.headers.Authorization, 'Bearer sk_test_not-a-real-key');
            requestBody = JSON.parse(options.body);
            return jsonResponse({
                status: true,
                data: {
                    reference: 'DLEreference',
                    authorization_url: 'https://checkout.paystack.com/checkout-code',
                },
            });
        }, async () => {
            const checkout = await initializePaystackTransaction({
                email: 'creator@example.com',
                reference: 'DLEreference',
                amount: 2000,
                currency: 'GHS',
                callbackUrl: 'http://localhost:3000/payment/callback',
                channels: ['mobile_money'],
                metadata: { experienceId: 'experience-id' },
            });

            assert.deepEqual(checkout, {
                reference: 'DLEreference',
                authorizationUrl: 'https://checkout.paystack.com/checkout-code',
            });
        });

        assert.equal(requestBody.amount, 2000);
        assert.equal(requestBody.currency, 'GHS');
        assert.equal(requestBody.callback_url, 'http://localhost:3000/payment/callback');
        assert.deepEqual(requestBody.channels, ['mobile_money']);
    });
});

test('verifies a transaction reference through Paystack and encodes the reference', async () => {
    await withEnvironment({
        PAYSTACK_MODE: 'test',
        PAYSTACK_SECRET_KEY: 'sk_test_not-a-real-key',
    }, async () => {
        await withMockedFetch(async (url, options) => {
            assert.equal(url, 'https://api.paystack.co/transaction/verify/ref%2Fpart');
            assert.equal(options.method, undefined);
            return jsonResponse({ status: true, data: { reference: 'ref/part', status: 'success' } });
        }, async () => {
            const result = await verifyPaystackTransaction('ref/part');
            assert.equal(result.status, 'success');
        });
    });
});

test('validates webhook signatures using the test secret key', async () => {
    await withEnvironment({
        PAYSTACK_MODE: 'test',
        PAYSTACK_SECRET_KEY: 'sk_test_not-a-real-key',
    }, async () => {
        const body = Buffer.from('{"event":"charge.success"}');
        const signature = createHmac('sha512', 'sk_test_not-a-real-key').update(body).digest('hex');
        assert.equal(verifyPaystackWebhookSignature(body, signature), true);
        assert.equal(verifyPaystackWebhookSignature(body, `${signature.slice(0, -1)}0`), false);
        assert.equal(verifyPaystackWebhookSignature('not a buffer', signature), false);
    });
});
