import { Resend } from 'resend';
import { getFrontendUrl } from '../config/auth.js';

export class EmailDeliveryError extends Error {
    constructor(message) {
        super(message);
        this.name = 'EmailDeliveryError';
    }
}

function verificationUrl(token, requestOrigin) {
    const url = new URL('/verify-email', getFrontendUrl(requestOrigin));
    url.hash = new URLSearchParams({ token }).toString();
    return url.toString();
}

function passwordResetUrl(token, requestOrigin) {
    const url = new URL('/reset-password', getFrontendUrl(requestOrigin));
    url.hash = new URLSearchParams({ token }).toString();
    return url.toString();
}

async function sendEmail({ to, subject, html, text }) {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    if (!apiKey || !from) {
        throw new EmailDeliveryError('Resend email delivery is not configured');
    }

    const resend = new Resend(apiKey);
    try {
        const { error } = await resend.emails.send({ from, to, subject, html, text });
        if (error) {
            throw new EmailDeliveryError(`Resend could not deliver email: ${error.message}`);
        }
    } catch (error) {
        if (error instanceof EmailDeliveryError) throw error;
        const detail = error instanceof Error ? error.message : String(error);
        throw new EmailDeliveryError(`Resend email request failed: ${detail}`);
    }
}

export async function sendVerificationEmail(email, token, requestOrigin) {
    const link = verificationUrl(token, requestOrigin);
    await sendEmail({
        to: email,
        subject: 'Verify your Digital Love Experience account',
        html: `<p>Verify your email address to start creating experiences.</p><p><a href="${link}">Verify email</a></p><p>This link expires in 24 hours. If you did not create an account, you can ignore this message.</p>`,
        text: `Verify your email address to start creating experiences: ${link}\nThis link expires in 24 hours.`,
    });
}

export async function sendPasswordResetEmail(email, token, requestOrigin) {
    const link = passwordResetUrl(token, requestOrigin);
    await sendEmail({
        to: email,
        subject: 'Reset your Digital Love Experience password',
        html: `<p>Use the link below to reset your password.</p><p><a href="${link}">Reset password</a></p><p>This link expires in one hour. If you did not request a reset, you can ignore this message.</p>`,
        text: `Reset your password: ${link}\nThis link expires in one hour.`,
    });
}
