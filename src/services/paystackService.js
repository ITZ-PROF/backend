import { createHmac, timingSafeEqual } from 'node:crypto';
import { getAllowedOrigins } from '../config/auth.js';

const PAYSTACK_API_URL = 'https://api.paystack.co';
/** Frontend route that finishes checkout (DLE/src/App.tsx). */
const PAYMENT_CALLBACK_PATH = '/payment/callback';

export class PaystackConfigurationError extends Error {}

export class PaystackRequestError extends Error {}

function getSecretKey() {
    const secretKey = process.env.PAYSTACK_SECRET_KEY;
    const mode = process.env.PAYSTACK_MODE || 'test';

    if (!secretKey) {
        throw new PaystackConfigurationError('PAYSTACK_SECRET_KEY is not configured.');
    }
    if (!['test', 'live'].includes(mode)) {
        throw new PaystackConfigurationError('PAYSTACK_MODE must be "test" or "live".');
    }

    const expectedPrefix = mode === 'test' ? 'sk_test_' : 'sk_live_';
    if (!secretKey.startsWith(expectedPrefix)) {
        throw new PaystackConfigurationError(`PAYSTACK_SECRET_KEY must use a ${mode}-mode secret key.`);
    }

    return secretKey;
}

export function parseGhsAmountToPesewas(value) {
    if (typeof value !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(value.trim())) {
        throw new PaystackConfigurationError('PAYSTACK_AMOUNT_GHS must be a positive amount with up to two decimals.');
    }

    const [cedis, fraction = ''] = value.trim().split('.');
    const amount = Number(cedis) * 100 + Number(fraction.padEnd(2, '0'));
    if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw new PaystackConfigurationError('PAYSTACK_AMOUNT_GHS must be a positive supported amount.');
    }
    return amount;
}

/**
 * Returns the frontend origin that started checkout when it is one of the trusted
 * CORS origins, so Paystack sends the user back to the same site (prod or staging)
 * where their session cookie lives.
 */
function getTrustedRequestOrigin(requestOrigin) {
    if (!requestOrigin) return null;
    try {
        const origin = new URL(requestOrigin).origin;
        return getAllowedOrigins().includes(origin) ? origin : null;
    } catch {
        return null;
    }
}

export function getPaystackCheckoutConfig(requestOrigin) {
    getSecretKey();
    const trustedOrigin = getTrustedRequestOrigin(requestOrigin);
    const callbackUrl = trustedOrigin
        ? `${trustedOrigin}${PAYMENT_CALLBACK_PATH}`
        : process.env.PAYSTACK_CALLBACK_URL;
    if (!callbackUrl) {
        throw new PaystackConfigurationError('PAYSTACK_CALLBACK_URL is not configured.');
    }

    let parsedCallbackUrl;
    try {
        parsedCallbackUrl = new URL(callbackUrl);
    } catch {
        throw new PaystackConfigurationError('PAYSTACK_CALLBACK_URL must be a valid HTTP or HTTPS URL.');
    }
    if (!['http:', 'https:'].includes(parsedCallbackUrl.protocol)) {
        throw new PaystackConfigurationError('PAYSTACK_CALLBACK_URL must be a valid HTTP or HTTPS URL.');
    }
    if ((process.env.PAYSTACK_MODE || 'test') === 'live' && parsedCallbackUrl.protocol !== 'https:') {
        throw new PaystackConfigurationError('Live Paystack checkout requires an HTTPS callback URL.');
    }

    const currency = process.env.PAYSTACK_CURRENCY || 'GHS';
    if (currency !== 'GHS') {
        throw new PaystackConfigurationError('This experience checkout currently supports GHS only.');
    }

    return {
        amount: parseGhsAmountToPesewas(process.env.PAYSTACK_AMOUNT_GHS || ''),
        callbackUrl: parsedCallbackUrl.toString(),
        currency,
    };
}

async function requestPaystack(path, options = {}) {
    const secretKey = getSecretKey();
    let response;
    try {
        response = await fetch(`${PAYSTACK_API_URL}${path}`, {
            ...options,
            headers: {
                Authorization: `Bearer ${secretKey}`,
                'Content-Type': 'application/json',
                ...options.headers,
            },
            signal: AbortSignal.timeout(15000),
        });
    } catch (error) {
        throw new PaystackRequestError(`Unable to reach Paystack: ${error.message}`);
    }

    let payload;
    try {
        payload = await response.json();
    } catch {
        throw new PaystackRequestError('Paystack returned an unreadable response.');
    }

    if (!response.ok || payload.status !== true || !payload.data) {
        throw new PaystackRequestError(
            typeof payload.message === 'string' ? payload.message : 'Paystack rejected the request.'
        );
    }
    return payload.data;
}

export async function initializePaystackTransaction({
    email,
    reference,
    amount,
    currency,
    callbackUrl,
    channels,
    metadata,
}) {
    const data = await requestPaystack('/transaction/initialize', {
        method: 'POST',
        body: JSON.stringify({
            email,
            amount,
            currency,
            reference,
            callback_url: callbackUrl,
            channels,
            metadata,
        }),
    });

    let authorizationUrl;
    try {
        authorizationUrl = new URL(data.authorization_url);
    } catch {
        throw new PaystackRequestError('Paystack returned an invalid checkout response.');
    }
    if (
        data.reference !== reference
        || authorizationUrl.protocol !== 'https:'
        || authorizationUrl.hostname !== 'checkout.paystack.com'
    ) {
        throw new PaystackRequestError('Paystack returned an invalid checkout response.');
    }

    return {
        reference: data.reference,
        authorizationUrl: authorizationUrl.toString(),
    };
}

export async function verifyPaystackTransaction(reference) {
    return requestPaystack(`/transaction/verify/${encodeURIComponent(reference)}`);
}

export function verifyPaystackWebhookSignature(rawBody, signature) {
    if (!Buffer.isBuffer(rawBody) || typeof signature !== 'string' || !/^[a-f\d]{128}$/i.test(signature)) {
        return false;
    }

    const expected = createHmac('sha512', getSecretKey()).update(rawBody).digest();
    const received = Buffer.from(signature, 'hex');
    return received.length === expected.length && timingSafeEqual(received, expected);
}
