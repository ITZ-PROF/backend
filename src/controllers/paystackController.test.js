import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { prisma } from '../config/db.js';
import {
    handlePaystackWebhook,
    initializeExperiencePayment,
    verifyPaystackCallback,
} from './paystackController.js';

function createResponse() {
    return {
        statusCode: 0,
        body: null,
        status(statusCode) {
            this.statusCode = statusCode;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        },
    };
}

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

async function withMockedMethod(target, methodName, implementation, callback) {
    const original = target[methodName];
    target[methodName] = implementation;
    try {
        await callback();
    } finally {
        target[methodName] = original;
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

function jsonResponse(payload) {
    return { ok: true, json: async () => payload };
}

test('initializes checkout using the saved method and server-owned price', async () => {
    await withEnvironment({
        PAYSTACK_MODE: 'test',
        PAYSTACK_SECRET_KEY: 'sk_test_not-a-real-key',
        PAYSTACK_AMOUNT_GHS: '20',
        PAYSTACK_CURRENCY: 'GHS',
        PAYSTACK_CALLBACK_URL: 'http://localhost:3000/payment/callback',
    }, async () => {
        let createdPayment;
        let experienceUpdate;
        let storedPaymentUpdate;
        let requestBody;
        const tx = {
            experience: {
                findFirst: async () => ({
                    id: 'experience-id',
                    creatorId: 'creator-id',
                    status: 'DRAFT',
                    isPaymentSimulated: false,
                    paymentProvider: 'momo',
                }),
                updateMany: async (args) => {
                    experienceUpdate = args;
                    return { count: 1 };
                },
            },
            paymentTransaction: {
                findFirst: async () => null,
                create: async (args) => {
                    createdPayment = args.data;
                    return { id: 'payment-id', ...args.data };
                },
            },
        };

        await withMockedMethod(prisma, '$transaction', (callback) => callback(tx), async () => {
            await withMockedMethod(prisma.paymentTransaction, 'update', async (args) => {
                storedPaymentUpdate = args;
            }, async () => {
                await withMockedFetch(async (_url, options) => {
                    requestBody = JSON.parse(options.body);
                    return jsonResponse({
                        status: true,
                        data: {
                            reference: requestBody.reference,
                            authorization_url: 'https://checkout.paystack.com/test-code',
                        },
                    });
                }, async () => {
                    const res = createResponse();
                    await initializeExperiencePayment({
                        params: { id: 'experience-id' },
                        auth: { user: { id: 'creator-id', email: 'creator@example.com' } },
                        body: { amount: 1, paymentProvider: 'card' },
                    }, res);

                    assert.equal(res.statusCode, 200);
                    assert.equal(res.body.data.authorizationUrl, 'https://checkout.paystack.com/test-code');
                });
            });
        });

        assert.match(createdPayment.reference, /^DLE[a-f\d]{32}$/);
        assert.equal(createdPayment.amount, 2000);
        assert.equal(createdPayment.currency, 'GHS');
        assert.equal(createdPayment.status, 'INITIALIZING');
        assert.deepEqual(experienceUpdate.data, {
            status: 'PENDING_PAYMENT',
            isPaymentSimulated: false,
        });
        assert.equal(storedPaymentUpdate.data.status, 'PENDING');
        assert.equal(requestBody.amount, 2000);
        assert.deepEqual(requestBody.channels, ['mobile_money']);
        assert.equal(requestBody.metadata.paymentProvider, 'momo');
        assert.equal(requestBody.callback_url, 'http://localhost:3000/payment/callback');
    });
});

test('activates and creates a share token only after Paystack confirms matching payment details', async () => {
    await withEnvironment({
        PAYSTACK_MODE: 'test',
        PAYSTACK_SECRET_KEY: 'sk_test_not-a-real-key',
    }, async () => {
        const payment = {
            id: 'payment-id',
            experienceId: 'experience-id',
            reference: 'DLEpaymentreference',
            amount: 2000,
            currency: 'GHS',
            status: 'PENDING',
            experience: {
                id: 'experience-id',
                creatorId: 'creator-id',
                paymentProvider: 'momo',
            },
        };
        let updatedPayment;
        let updatedExperience;
        const tx = {
            paymentTransaction: {
                findUnique: async () => payment,
                updateMany: async (args) => {
                    updatedPayment = args;
                    return { count: 1 };
                },
            },
            experience: {
                updateMany: async (args) => {
                    updatedExperience = args;
                    return { count: 1 };
                },
                findUnique: async () => ({
                    id: 'experience-id',
                    status: 'ACTIVE',
                    shareToken: updatedExperience.data.shareToken,
                }),
            },
        };

        await withMockedMethod(prisma.paymentTransaction, 'findUnique', async () => payment, async () => {
            await withMockedMethod(prisma, '$transaction', (callback) => callback(tx), async () => {
                await withMockedFetch(async () => jsonResponse({
                    status: true,
                    data: {
                        id: 98321,
                        reference: payment.reference,
                        amount: 2000,
                        currency: 'GHS',
                        status: 'success',
                        channel: 'mobile_money',
                        paid_at: '2026-11-24T19:00:00.000Z',
                    },
                }), async () => {
                    const res = createResponse();
                    await verifyPaystackCallback({
                        body: { reference: payment.reference },
                    }, res);

                    assert.equal(res.statusCode, 200);
                    assert.equal(res.body.data.paymentStatus, 'SUCCESS');
                    assert.equal(res.body.data.shareToken, undefined);
                    assert.equal(res.body.data.experienceId, undefined);
                });
            });
        });

        assert.equal(updatedPayment.data.status, 'SUCCESS');
        assert.equal(updatedPayment.data.gatewayTransactionId, '98321');
        assert.equal(updatedExperience.data.status, 'ACTIVE');
        assert.equal(updatedExperience.data.isPaymentSimulated, false);
        assert.match(updatedExperience.data.shareToken, /^[A-Za-z0-9_-]{43}$/);
        assert.equal(updatedExperience.data.expiresAt.toISOString(), '2026-12-09T19:00:00.000Z');
    });
});

test('does not activate an experience when verified amount or currency does not match', async () => {
    await withEnvironment({
        PAYSTACK_MODE: 'test',
        PAYSTACK_SECRET_KEY: 'sk_test_not-a-real-key',
    }, async () => {
        const payment = {
            id: 'payment-id',
            experienceId: 'experience-id',
            reference: 'DLEpaymentreference',
            amount: 2000,
            currency: 'GHS',
            status: 'PENDING',
            experience: { creatorId: 'creator-id' },
        };
        let transactionStarted = false;

        await withMockedMethod(prisma.paymentTransaction, 'findUnique', async () => payment, async () => {
            await withMockedMethod(prisma, '$transaction', async (callback) => {
                transactionStarted = true;
                return callback({});
            }, async () => {
                await withMockedFetch(async () => jsonResponse({
                    status: true,
                    data: {
                        reference: payment.reference,
                        amount: 1000,
                        currency: 'GHS',
                        status: 'success',
                    },
                }), async () => {
                    const res = createResponse();
                    await verifyPaystackCallback({
                        body: { reference: payment.reference },
                    }, res);

                    assert.equal(res.statusCode, 409);
                });
            });
        });

        assert.equal(transactionStarted, false);
    });
});

test('rejects webhook requests with an invalid Paystack signature', async () => {
    await withEnvironment({
        PAYSTACK_MODE: 'test',
        PAYSTACK_SECRET_KEY: 'sk_test_not-a-real-key',
    }, async () => {
        const res = createResponse();
        await handlePaystackWebhook({
            body: Buffer.from('{"event":"charge.success"}'),
            get: () => '0'.repeat(128),
        }, res);

        assert.equal(res.statusCode, 401);
    });
});

test('processes signed success webhooks idempotently', async () => {
    await withEnvironment({
        PAYSTACK_MODE: 'test',
        PAYSTACK_SECRET_KEY: 'sk_test_not-a-real-key',
    }, async () => {
        const payment = {
            id: 'payment-id',
            experienceId: 'experience-id',
            reference: 'DLEwebhookreference',
            amount: 2000,
            currency: 'GHS',
            experience: { id: 'experience-id', creatorId: 'creator-id' },
        };
        const body = Buffer.from(JSON.stringify({
            event: 'charge.success',
            data: { reference: payment.reference },
        }));
        const signature = createHmac('sha512', 'sk_test_not-a-real-key').update(body).digest('hex');
        let paymentStatus = 'PENDING';
        let verificationCalls = 0;
        let activationCalls = 0;
        const tx = {
            paymentTransaction: {
                findUnique: async () => ({ ...payment, status: paymentStatus }),
                updateMany: async () => {
                    if (paymentStatus !== 'PENDING') return { count: 0 };
                    paymentStatus = 'SUCCESS';
                    return { count: 1 };
                },
            },
            experience: {
                updateMany: async () => {
                    activationCalls += 1;
                    return { count: 1 };
                },
                findUnique: async () => ({ ...payment.experience, status: 'ACTIVE' }),
            },
        };

        await withMockedMethod(
            prisma.paymentTransaction,
            'findUnique',
            async () => ({ ...payment, status: paymentStatus }),
            async () => {
                await withMockedMethod(prisma, '$transaction', (callback) => callback(tx), async () => {
                    await withMockedFetch(async () => {
                        verificationCalls += 1;
                        return jsonResponse({
                            status: true,
                            data: {
                                id: 98322,
                                reference: payment.reference,
                                amount: 2000,
                                currency: 'GHS',
                                status: 'success',
                            },
                        });
                    }, async () => {
                        for (let attempt = 0; attempt < 2; attempt += 1) {
                            const res = createResponse();
                            await handlePaystackWebhook({
                                body,
                                get: () => signature,
                            }, res);
                            assert.equal(res.statusCode, 200);
                        }
                    });
                });
            }
        );

        assert.equal(verificationCalls, 1);
        assert.equal(activationCalls, 1);
        assert.equal(paymentStatus, 'SUCCESS');
    });
});

test('refuses to charge twice for a paid experience, with a code the app can act on', async () => {
    await withEnvironment({
        PAYSTACK_MODE: 'test',
        PAYSTACK_SECRET_KEY: 'sk_test_not-a-real-key',
        PAYSTACK_AMOUNT_GHS: '20',
        PAYSTACK_CURRENCY: 'GHS',
        PAYSTACK_CALLBACK_URL: 'http://localhost:3000/payment/callback',
    }, async () => {
        const tx = {
            experience: {
                findFirst: async () => ({
                    id: 'experience-id',
                    creatorId: 'creator-id',
                    status: 'ACTIVE',
                    isPaymentSimulated: false,
                    expiresAt: new Date(Date.now() + 86_400_000),
                    paymentProvider: 'card',
                }),
            },
        };

        await withMockedMethod(prisma, '$transaction', (callback) => callback(tx), async () => {
            const res = createResponse();
            await initializeExperiencePayment({
                params: { id: 'experience-id' },
                auth: { user: { id: 'creator-id', email: 'creator@example.com' } },
                body: {},
            }, res);

            assert.equal(res.statusCode, 409);
            assert.equal(res.body.code, 'EXPERIENCE_ALREADY_PAID');
            assert.match(res.body.message, /already been paid/);
        });
    });
});
