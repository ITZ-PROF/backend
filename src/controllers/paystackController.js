import { randomBytes } from 'node:crypto';
import { prisma } from '../config/db.js';
import {
    getPaystackCheckoutConfig,
    initializePaystackTransaction,
    PaystackConfigurationError,
    verifyPaystackTransaction,
    verifyPaystackWebhookSignature,
} from '../services/paystackService.js';

const EXPERIENCE_ACCESS_DAYS = 15;
const EXPERIENCE_ACCESS_DURATION_MS = EXPERIENCE_ACCESS_DAYS * 24 * 60 * 60 * 1000;

class PaymentFlowError extends Error {
    /** `code` lets the app react to a specific case without matching on the message. */
    constructor(statusCode, message, code) {
        super(message);
        this.statusCode = statusCode;
        this.code = code;
    }
}

function getPaymentChannels(paymentProvider) {
    if (paymentProvider === 'card') return ['card'];
    if (paymentProvider === 'momo' || paymentProvider === 'telecel') return ['mobile_money'];
    throw new PaymentFlowError(400, 'Choose a supported payment method before continuing.');
}

function isValidReference(reference) {
    return typeof reference === 'string'
        && reference.length <= 100
        && /^[A-Za-z0-9._-]+$/.test(reference);
}

async function restoreExperienceAfterPaymentAttempt(transaction, experienceId) {
    const now = new Date();
    await transaction.experience.updateMany({
        where: {
            id: experienceId,
            status: 'PENDING_PAYMENT',
            expiresAt: { lte: now },
        },
        data: { status: 'EXPIRED' },
    });
    await transaction.experience.updateMany({
        where: {
            id: experienceId,
            status: 'PENDING_PAYMENT',
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        data: { status: 'DRAFT' },
    });
}

async function reservePaymentAttempt({ experienceId, creatorId, amount, currency, reference }) {
    return prisma.$transaction(async (transaction) => {
        let experience = await transaction.experience.findFirst({
            where: { id: experienceId, creatorId },
        });
        let canStartAttempt = experience?.status === 'DRAFT' || experience?.status === 'EXPIRED';
        if (!experience) {
            throw new PaymentFlowError(404, 'This experience could not be found.');
        }
        if (
            experience.status === 'ACTIVE'
            && experience.expiresAt
            && experience.expiresAt <= new Date()
        ) {
            await transaction.experience.updateMany({
                where: {
                    id: experienceId,
                    creatorId,
                    status: 'ACTIVE',
                    expiresAt: { lte: new Date() },
                },
                data: { status: 'EXPIRED' },
            });
            experience = { ...experience, status: 'EXPIRED' };
            canStartAttempt = true;
        }
        if (experience.status === 'ACTIVE' && !experience.isPaymentSimulated) {
            throw new PaymentFlowError(409, 'This experience has already been paid for.', 'EXPERIENCE_ALREADY_PAID');
        }
        if (experience.status === 'PENDING_PAYMENT') {
            const existingAttempt = await transaction.paymentTransaction.findFirst({
                where: {
                    experienceId,
                    status: { in: ['INITIALIZING', 'PENDING'] },
                },
                orderBy: { createdAt: 'desc' },
            });
            if (existingAttempt?.status === 'PENDING' && existingAttempt.authorizationUrl) {
                return { existingAttempt };
            }
            const staleInitializingAttempt = existingAttempt?.status === 'INITIALIZING'
                && existingAttempt.updatedAt < new Date(Date.now() - 5 * 60 * 1000);
            if (!staleInitializingAttempt) {
                throw new PaymentFlowError(409, 'A payment attempt is already being initialized.');
            }

            await transaction.paymentTransaction.updateMany({
                where: { id: existingAttempt.id, status: 'INITIALIZING' },
                data: { status: 'FAILED' },
            });
            await restoreExperienceAfterPaymentAttempt(transaction, experienceId);
            canStartAttempt = true;
        }
        if (!canStartAttempt) {
            throw new PaymentFlowError(409, 'Only a saved draft or expired experience can be paid for.');
        }
        const channels = getPaymentChannels(experience.paymentProvider);

        const payment = await transaction.paymentTransaction.create({
            data: {
                experienceId,
                reference,
                amount,
                currency,
                status: 'INITIALIZING',
            },
        });
        const updated = await transaction.experience.updateMany({
            where: { id: experienceId, creatorId, status: { in: ['DRAFT', 'EXPIRED'] } },
            data: { status: 'PENDING_PAYMENT', isPaymentSimulated: false },
        });
        if (updated.count !== 1) {
            throw new PaymentFlowError(409, 'This draft changed before checkout could start. Please try again.');
        }

        return { payment, channels, paymentProvider: experience.paymentProvider };
    });
}

async function markPaymentFailed(paymentId, experienceId) {
    await prisma.$transaction(async (transaction) => {
        const updated = await transaction.paymentTransaction.updateMany({
            where: {
                id: paymentId,
                status: { in: ['INITIALIZING', 'PENDING'] },
            },
            data: { status: 'FAILED' },
        });
        if (updated.count === 1) {
            await restoreExperienceAfterPaymentAttempt(transaction, experienceId);
        }
    });
}

function matchesExpectedTransaction(payment, verified) {
    return verified.reference === payment.reference
        && verified.amount === payment.amount
        && verified.currency === payment.currency;
}

async function activateVerifiedPayment(reference, verified) {
    return prisma.$transaction(async (transaction) => {
        const payment = await transaction.paymentTransaction.findUnique({
            where: { reference },
            include: { experience: true },
        });
        if (!payment) {
            throw new PaymentFlowError(404, 'This payment reference could not be found.');
        }
        if (!matchesExpectedTransaction(payment, verified)) {
            throw new PaymentFlowError(409, 'The verified payment details do not match this checkout.');
        }
        if (payment.status === 'SUCCESS') {
            return payment.experience;
        }

        const paymentDate = verified.paid_at ? new Date(verified.paid_at) : new Date();
        const paidAt = Number.isNaN(paymentDate.getTime()) ? new Date() : paymentDate;
        const updatePayment = await transaction.paymentTransaction.updateMany({
            where: {
                id: payment.id,
                status: { in: ['INITIALIZING', 'PENDING', 'FAILED'] },
            },
            data: {
                status: 'SUCCESS',
                gatewayTransactionId: verified.id == null ? null : String(verified.id),
                channel: typeof verified.channel === 'string' ? verified.channel : null,
                paidAt,
            },
        });
        if (updatePayment.count !== 1) {
            const latestPayment = await transaction.paymentTransaction.findUnique({
                where: { reference },
                include: { experience: true },
            });
            if (latestPayment?.status === 'SUCCESS') return latestPayment.experience;
            throw new PaymentFlowError(409, 'This payment has already been processed.');
        }

        const updateExperience = await transaction.experience.updateMany({
            where: {
                id: payment.experienceId,
                status: { in: ['DRAFT', 'PENDING_PAYMENT'] },
                isPaymentSimulated: false,
            },
            data: {
                status: 'ACTIVE',
                isPaymentSimulated: false,
                shareToken: randomBytes(32).toString('base64url'),
                expiresAt: new Date(paidAt.getTime() + EXPERIENCE_ACCESS_DURATION_MS),
                activatedAt: paidAt,
            },
        });
        if (updateExperience.count !== 1) {
            throw new PaymentFlowError(409, 'The experience could not be activated after payment verification.');
        }

        return transaction.experience.findUnique({
            where: { id: payment.experienceId },
        });
    });
}

async function verifyAndApplyPayment(reference, payment) {
    const verified = await verifyPaystackTransaction(reference);
    if (!matchesExpectedTransaction(payment, verified)) {
        throw new PaymentFlowError(409, 'The verified payment details do not match this checkout.');
    }

    if (verified.status === 'success') {
        await activateVerifiedPayment(reference, verified);
        return 'SUCCESS';
    }

    if (['failed', 'abandoned'].includes(verified.status)) {
        await markPaymentFailed(payment.id, payment.experienceId);
        return 'FAILED';
    }

    return 'PENDING';
}

export async function initializeExperiencePayment(req, res) {
    let payment;
    let experienceId;

    try {
        const config = getPaystackCheckoutConfig(req.get?.('origin'));
        const reference = `DLE${randomBytes(16).toString('hex')}`;
        const reservation = await reservePaymentAttempt({
            experienceId: req.params.id,
            creatorId: req.auth.user.id,
            amount: config.amount,
            currency: config.currency,
            reference,
        });

        if (reservation.existingAttempt) {
            return res.status(200).json({
                status: 'success',
                data: {
                    reference: reservation.existingAttempt.reference,
                    authorizationUrl: reservation.existingAttempt.authorizationUrl,
                },
            });
        }

        payment = reservation.payment;
        experienceId = payment.experienceId;
        const checkout = await initializePaystackTransaction({
            email: req.auth.user.email,
            reference,
            amount: config.amount,
            currency: config.currency,
            callbackUrl: config.callbackUrl,
            channels: reservation.channels,
            metadata: {
                experienceId,
                paymentProvider: reservation.paymentProvider,
            },
        });
        await prisma.paymentTransaction.update({
            where: { id: payment.id },
            data: {
                status: 'PENDING',
                authorizationUrl: checkout.authorizationUrl,
            },
        });

        return res.status(200).json({
            status: 'success',
            data: checkout,
        });
    } catch (error) {
        if (payment && experienceId) {
            try {
                await markPaymentFailed(payment.id, experienceId);
            } catch (cleanupError) {
                console.error('Unable to release failed Paystack payment attempt:', cleanupError);
            }
        }
        if (error instanceof PaymentFlowError) {
            return res.status(error.statusCode).json({
                status: 'fail',
                message: error.message,
                ...(error.code ? { code: error.code } : {}),
            });
        }
        if (error instanceof PaystackConfigurationError) {
            // The message names the missing or invalid setting (never its value).
            console.error('Paystack configuration error:', error.message);
            return res.status(503).json({
                status: 'error',
                message: 'Paystack is not configured yet. Please contact support.',
            });
        }
        console.error('Unable to initialize Paystack checkout:', error);
        return res.status(502).json({
            status: 'error',
            message: 'We could not start Paystack checkout. Your draft is still saved; please try again.',
        });
    }
}

export async function verifyPaystackCallback(req, res) {
    const { reference } = req.body ?? {};
    if (!isValidReference(reference)) {
        return res.status(400).json({ status: 'fail', message: 'A valid payment reference is required.' });
    }

    try {
        const payment = await prisma.paymentTransaction.findUnique({
            where: { reference },
            include: { experience: true },
        });
        if (!payment) {
            return res.status(404).json({ status: 'fail', message: 'This payment reference could not be found.' });
        }
        if (payment.status === 'SUCCESS') {
            return res.status(200).json({ status: 'success', data: { paymentStatus: 'SUCCESS' } });
        }

        const paymentStatus = await verifyAndApplyPayment(reference, payment);
        return res.status(200).json({ status: 'success', data: { paymentStatus } });
    } catch (error) {
        if (error instanceof PaymentFlowError) {
            return res.status(error.statusCode).json({
                status: 'fail',
                message: error.message,
                ...(error.code ? { code: error.code } : {}),
            });
        }
        if (error instanceof PaystackConfigurationError) {
            // The message names the missing or invalid setting (never its value).
            console.error('Paystack configuration error:', error.message);
            return res.status(503).json({
                status: 'error',
                message: 'Paystack verification is not configured yet. Please contact support.',
            });
        }
        console.error('Unable to verify Paystack payment:', error);
        return res.status(502).json({
            status: 'error',
            message: 'We could not verify this payment yet. Please try again.',
        });
    }
}

export async function handlePaystackWebhook(req, res) {
    let event;
    try {
        if (!verifyPaystackWebhookSignature(req.body, req.get('x-paystack-signature'))) {
            return res.status(401).json({ status: 'fail', message: 'Invalid Paystack webhook signature.' });
        }
        event = JSON.parse(req.body.toString('utf8'));
    } catch (error) {
        if (error instanceof PaystackConfigurationError) {
            // The message names the missing or invalid setting (never its value).
            console.error('Paystack configuration error:', error.message);
            return res.status(503).json({ status: 'error', message: 'Paystack is not configured.' });
        }
        return res.status(400).json({ status: 'fail', message: 'Invalid Paystack webhook payload.' });
    }

    if (event.event !== 'charge.success') {
        return res.status(200).json({ status: 'success' });
    }

    const reference = event.data?.reference;
    if (!isValidReference(reference)) {
        return res.status(400).json({ status: 'fail', message: 'The Paystack event has no valid reference.' });
    }

    try {
        const payment = await prisma.paymentTransaction.findUnique({
            where: { reference },
            include: { experience: true },
        });
        if (!payment) {
            console.warn('Ignoring Paystack success event for an unknown payment reference.');
            return res.status(200).json({ status: 'success' });
        }
        if (payment.status === 'SUCCESS') {
            return res.status(200).json({ status: 'success' });
        }

        const verified = await verifyPaystackTransaction(reference);
        if (!matchesExpectedTransaction(payment, verified) || verified.status !== 'success') {
            console.error('Paystack webhook verification did not match the stored payment.');
            return res.status(200).json({ status: 'success' });
        }

        await activateVerifiedPayment(reference, verified);
        return res.status(200).json({ status: 'success' });
    } catch (error) {
        if (error instanceof PaystackConfigurationError) {
            // The message names the missing or invalid setting (never its value).
            console.error('Paystack configuration error:', error.message);
            return res.status(503).json({ status: 'error', message: 'Paystack is not configured.' });
        }
        console.error('Unable to process Paystack webhook:', error);
        return res.status(500).json({ status: 'error', message: 'The Paystack event could not be processed.' });
    }
}
