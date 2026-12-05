import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../config/db.js';
import {
    clearAuthCookie,
    createAuthSession,
    verifyAuthToken,
} from '../config/auth.js';
import { sendPasswordResetEmail, sendVerificationEmail, EmailDeliveryError } from '../services/email.service.js';
import { createOpaqueToken, hashOpaqueToken } from '../utils/authTokens.js';
import { normalizeEmail, validateEmail, validatePassword, validateRegistration } from '../utils/authValidation.js';

const PASSWORD_HASH_ROUNDS = 12;
const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
const GENERIC_REGISTRATION_MESSAGE = 'If this address can be used, check your email for verification instructions.';
const GENERIC_RESET_MESSAGE = 'If an account exists for this address, check your email for password reset instructions.';
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dle-timing-safe-dummy-password', PASSWORD_HASH_ROUNDS);

const publicUser = (user) => ({
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    emailVerifiedAt: user.emailVerifiedAt,
});

async function issueEmailVerification(user, requestOrigin) {
    const token = createOpaqueToken();
    await prisma.user.update({
        where: { id: user.id },
        data: {
            emailVerificationTokenHash: hashOpaqueToken(token),
            emailVerificationTokenExpiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS),
        },
    });
    await sendVerificationEmail(user.email, token, requestOrigin);
}

async function issuePasswordReset(user, requestOrigin) {
    const token = createOpaqueToken();
    await prisma.user.update({
        where: { id: user.id },
        data: {
            passwordResetTokenHash: hashOpaqueToken(token),
            passwordResetTokenExpiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
        },
    });
    await sendPasswordResetEmail(user.email, token, requestOrigin);
}

async function findUserByEmail(email) {
    return prisma.user.findFirst({
        where: {
            email: {
                equals: normalizeEmail(email),
                mode: 'insensitive',
            },
        },
    });
}

function isJwtValidationError(error) {
    return error instanceof jwt.JsonWebTokenError;
}

export const registerUser = async (req, res) => {
    const validationError = validateRegistration(req.body);
    if (validationError) {
        return res.status(400).json({ status: 'fail', message: validationError });
    }

    const email = normalizeEmail(req.body.email);
    try {
        const existingUser = await findUserByEmail(email);
        if (existingUser) {
            if (!existingUser.emailVerifiedAt) {
                try {
                    await issueEmailVerification(existingUser, req.get?.('origin'));
                } catch (error) {
                    if (error instanceof EmailDeliveryError) {
                        console.error('Unable to deliver verification email:', error.message);
                        return res.status(202).json({ status: 'success', message: GENERIC_REGISTRATION_MESSAGE });
                    }
                    throw error;
                }
            }
            return res.status(202).json({ status: 'success', message: GENERIC_REGISTRATION_MESSAGE });
        }

        const user = await prisma.user.create({
            data: {
                fullName: req.body.fullName.trim(),
                email,
                password: await bcrypt.hash(req.body.password, PASSWORD_HASH_ROUNDS),
            },
        });

        try {
            await issueEmailVerification(user, req.get?.('origin'));
        } catch (error) {
            if (error instanceof EmailDeliveryError) {
                console.error('Unable to deliver verification email:', error.message);
                return res.status(202).json({ status: 'success', message: GENERIC_REGISTRATION_MESSAGE });
            }
            throw error;
        }

        return res.status(202).json({ status: 'success', message: GENERIC_REGISTRATION_MESSAGE });
    } catch (error) {
        if (error?.code === 'P2002') {
            return res.status(202).json({ status: 'success', message: GENERIC_REGISTRATION_MESSAGE });
        }

        console.error('Unable to register user:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not create your account right now. Please try again later.',
        });
    }
};

export const verifyEmail = async (req, res) => {
    const { token } = req.body ?? {};
    if (typeof token !== 'string' || token.length !== 64) {
        return res.status(400).json({ status: 'fail', message: 'This verification link is invalid or has expired.' });
    }

    try {
        const now = new Date();
        const updated = await prisma.user.updateMany({
            where: {
                emailVerificationTokenHash: hashOpaqueToken(token),
                emailVerificationTokenExpiresAt: { gt: now },
                emailVerifiedAt: null,
            },
            data: {
                emailVerifiedAt: now,
                emailVerificationTokenHash: null,
                emailVerificationTokenExpiresAt: null,
            },
        });

        if (updated.count !== 1) {
            return res.status(400).json({ status: 'fail', message: 'This verification link is invalid or has expired.' });
        }

        return res.status(200).json({
            status: 'success',
            message: 'Your email is verified. You can now sign in.',
        });
    } catch (error) {
        console.error('Unable to verify email:', error);
        return res.status(500).json({ status: 'error', message: 'We could not verify your email right now.' });
    }
};

export const resendVerificationEmail = async (req, res) => {
    const { email: inputEmail } = req.body ?? {};
    if (typeof inputEmail !== 'string' || !validateEmail(inputEmail)) {
        return res.status(400).json({ status: 'fail', message: 'Please provide a valid email address.' });
    }

    try {
        const user = await findUserByEmail(inputEmail);
        if (user && !user.emailVerifiedAt) {
            await issueEmailVerification(user, req.get?.('origin'));
        }
        return res.status(202).json({ status: 'success', message: GENERIC_REGISTRATION_MESSAGE });
    } catch (error) {
        if (error instanceof EmailDeliveryError) {
            console.error('Unable to resend verification email:', error.message);
            return res.status(202).json({ status: 'success', message: GENERIC_REGISTRATION_MESSAGE });
        }
        console.error('Unable to process verification email request:', error);
        return res.status(500).json({ status: 'error', message: 'We could not process your request right now.' });
    }
};

export const loginUser = async (req, res) => {
    const { email: inputEmail, password } = req.body ?? {};
    if (
        typeof inputEmail !== 'string' ||
        !validateEmail(inputEmail) ||
        typeof password !== 'string' ||
        !password ||
        Buffer.byteLength(password, 'utf8') > 72
    ) {
        return res.status(400).json({ status: 'fail', message: 'Please provide a valid email address and password.' });
    }

    try {
        const email = normalizeEmail(inputEmail);
        const user = await findUserByEmail(email);
        const passwordMatches = await bcrypt.compare(password, user?.password ?? DUMMY_PASSWORD_HASH);

        if (!user || !passwordMatches) {
            return res.status(401).json({ status: 'fail', message: 'The email or password you entered is incorrect.' });
        }
        if (!user.emailVerifiedAt) {
            return res.status(403).json({
                status: 'fail',
                code: 'EMAIL_NOT_VERIFIED',
                message: 'Please verify your email address before signing in.',
            });
        }

        await createAuthSession(user.id, res);
        return res.status(200).json({ status: 'success', data: { user: publicUser(user) } });
    } catch (error) {
        console.error('Unable to log in user:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not log you in right now. Please try again later.',
        });
    }
};

export const getCurrentUser = async (req, res) => {
    return res.status(200).json({ status: 'success', data: { user: req.auth.user } });
};

export const logoutUser = async (req, res) => {
    const token = req.cookies?.jwt;
    clearAuthCookie(res);

    if (token) {
        try {
            const payload = verifyAuthToken(token, { ignoreExpiration: true });
            if (typeof payload.jti === 'string') {
                await prisma.authSession.updateMany({
                    where: { id: payload.jti, revokedAt: null },
                    data: { revokedAt: new Date() },
                });
            }
        } catch (error) {
            if (!isJwtValidationError(error)) {
                console.error('Unable to revoke auth session:', error);
                return res.status(500).json({ status: 'error', message: 'We could not log you out right now.' });
            }
        }
    }

    return res.status(200).json({ status: 'success', message: 'Logged out successfully.' });
};

export const requestPasswordReset = async (req, res) => {
    const { email: inputEmail } = req.body ?? {};
    if (typeof inputEmail !== 'string' || !validateEmail(inputEmail)) {
        return res.status(400).json({ status: 'fail', message: 'Please provide a valid email address.' });
    }

    try {
        const user = await findUserByEmail(inputEmail);
        if (user?.emailVerifiedAt) {
            await issuePasswordReset(user, req.get?.('origin'));
        }
        return res.status(202).json({ status: 'success', message: GENERIC_RESET_MESSAGE });
    } catch (error) {
        if (error instanceof EmailDeliveryError) {
            console.error('Unable to deliver password reset email:', error.message);
            return res.status(202).json({ status: 'success', message: GENERIC_RESET_MESSAGE });
        }
        console.error('Unable to request password reset:', error);
        return res.status(500).json({ status: 'error', message: 'We could not process your request right now.' });
    }
};

export const resetPassword = async (req, res) => {
    const { token, password } = req.body ?? {};
    if (typeof token !== 'string' || token.length !== 64) {
        return res.status(400).json({ status: 'fail', message: 'This reset link is invalid or has expired.' });
    }
    if (!validatePassword(password)) {
        return res.status(400).json({
            status: 'fail',
            message: 'Password must be at least 8 characters and no more than 72 UTF-8 bytes.',
        });
    }

    try {
        const now = new Date();
        const passwordHash = await bcrypt.hash(password, PASSWORD_HASH_ROUNDS);
        const updated = await prisma.$transaction(async (transaction) => {
            const user = await transaction.user.findFirst({
                where: {
                    passwordResetTokenHash: hashOpaqueToken(token),
                    passwordResetTokenExpiresAt: { gt: now },
                    emailVerifiedAt: { not: null },
                },
                select: { id: true },
            });
            if (!user) return false;

            const result = await transaction.user.updateMany({
                where: {
                    id: user.id,
                    passwordResetTokenHash: hashOpaqueToken(token),
                    passwordResetTokenExpiresAt: { gt: now },
                    emailVerifiedAt: { not: null },
                },
                data: {
                    password: passwordHash,
                    passwordResetTokenHash: null,
                    passwordResetTokenExpiresAt: null,
                    updatedAt: now,
                },
            });

            if (result.count !== 1) return false;

            await transaction.authSession.updateMany({
                where: { userId: user.id, revokedAt: null },
                data: { revokedAt: now },
            });
            return true;
        });

        if (!updated) {
            return res.status(400).json({ status: 'fail', message: 'This reset link is invalid or has expired.' });
        }

        clearAuthCookie(res);
        return res.status(200).json({ status: 'success', message: 'Your password has been reset. Please sign in.' });
    } catch (error) {
        console.error('Unable to reset password:', error);
        return res.status(500).json({ status: 'error', message: 'We could not reset your password right now.' });
    }
};
