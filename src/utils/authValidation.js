const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_BYTES = 72;

export function normalizeEmail(email) {
    return email.trim().toLowerCase();
}

export function validateEmail(email) {
    return typeof email === 'string'
        && email.length <= 254
        && EMAIL_PATTERN.test(normalizeEmail(email));
}

export function validatePassword(password) {
    return typeof password === 'string'
        && [...password].length >= MIN_PASSWORD_LENGTH
        && Buffer.byteLength(password, 'utf8') <= MAX_PASSWORD_BYTES;
}

export function validateRegistration(body = {}) {
    const values = body && typeof body === 'object' ? body : {};
    const { fullName, email, password } = values;
    if (typeof fullName !== 'string' || fullName.trim().length < 2 || fullName.trim().length > 120) {
        return 'Please provide your full name (2 to 120 characters).';
    }
    if (!validateEmail(email)) {
        return 'Please provide a valid email address.';
    }
    if (!validatePassword(password)) {
        return 'Password must be at least 12 characters and no more than 72 UTF-8 bytes.';
    }
    return null;
}
