const FIELD_LIMITS = {
    creatorName: 120,
    recipientName: 120,
    recipientRelationship: 120,
    occasion: 32,
    milestone: 60,
    // A calendar date, YYYY-MM-DD; '' clears it.
    togetherSince: 10,
    templateKey: 40,
    heroImagePath: 255,
    heartfeltMessage: 10000,
    letterGreeting: 80,
    letterSignoff: 80,
    quoteText: 1000,
    musicKey: 32,
    selectedColor: 20,
    themeMode: 20,
    paymentPhone: 32,
    paymentProvider: 20,
};

export const MAX_GALLERY_IMAGES = 6;
const MAX_IMAGE_PATH_LENGTH = 255;

function validateGalleryImagePaths(value) {
    if (!Array.isArray(value)) return 'galleryImagePaths must be a list.';
    if (value.length > MAX_GALLERY_IMAGES) return `Add no more than ${MAX_GALLERY_IMAGES} gallery photos.`;
    for (const path of value) {
        if (typeof path !== 'string' || !path.trim()) return 'Each gallery photo must be a saved image.';
        if (path.length > MAX_IMAGE_PATH_LENGTH) return `Gallery image paths must be no more than ${MAX_IMAGE_PATH_LENGTH} characters.`;
    }
    if (new Set(value).size !== value.length) return 'Each gallery photo can only be added once.';
    return null;
}

// Must match DLE/src/occasions/occasionConfig.ts (and birthdayTemplateKeys.ts).
const TEMPLATE_KEYS_BY_OCCASION = {
    birthday: ['birthday-template-1', 'birthday-elegant', 'birthday-romantic', 'birthday-memory-book'],
    christmas: ['christmas-eve', 'christmas-paper-winter'],
    anniversary: ['anniversary-rewind', 'anniversary-stars', 'anniversary-two-lines'],
};

/** Whether a template belongs to an occasion (each template belongs to exactly one). */
export function isTemplateForOccasion(occasion, templateKey) {
    const keys = TEMPLATE_KEYS_BY_OCCASION[String(occasion ?? '').trim().toLowerCase()] ?? [];
    return keys.includes(String(templateKey ?? '').trim().toLowerCase());
}

const ALLOWED_VALUES = {
    occasion: new Set(Object.keys(TEMPLATE_KEYS_BY_OCCASION)),
    templateKey: new Set(Object.values(TEMPLATE_KEYS_BY_OCCASION).flat()),
    selectedColor: new Set(['purple', 'green', 'olive']),
    themeMode: new Set(['dark', 'light']),
    // The frontend picks the track from the occasion; this only records music on (the occasion) or off ('').
    musicKey: new Set(['', 'birthday']),
    paymentProvider: new Set(['', 'momo', 'telecel', 'card']),
};

const EARLIEST_TOGETHER_SINCE = '1900-01-01';

/** A real calendar date, YYYY-MM-DD, no earlier than 1900 and not in the future anywhere on Earth. */
function validateTogetherSince(value) {
    if (!value) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'togetherSince must be a date (YYYY-MM-DD).';
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
        return 'togetherSince must be a real date.';
    }
    if (value < EARLIEST_TOGETHER_SINCE) return 'togetherSince must be no earlier than 1900.';
    // The latest time zone is UTC+14, so "today" there is the latest date anyone can pick.
    const latestToday = new Date(Date.now() + 14 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (value > latestToday) return 'togetherSince cannot be in the future.';
    return null;
}

function normalizeGhanaMobileNumber(value) {
    const compact = value.trim().replace(/[\s()-]/g, '');
    return compact.startsWith('+233') ? `0${compact.slice(4)}` : compact;
}

function isValidGhanaMobileNumber(value) {
    return /^0[25]\d{8}$/.test(normalizeGhanaMobileNumber(value));
}

export function validateExperienceDraft(input, { partial = false } = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return 'Please provide experience details.';
    }

    const fields = Object.keys(input);
    if (partial && fields.length === 0) {
        return 'Provide at least one experience field to update.';
    }

    if (!partial) {
        for (const field of [
            'creatorName',
            'recipientName',
            'occasion',
            'templateKey',
            'heartfeltMessage',
            'paymentProvider',
        ]) {
            if (typeof input[field] !== 'string' || !input[field].trim()) {
                return `${field} is required.`;
            }
        }
    }

    for (const field of fields) {
        if (field === 'galleryImagePaths') {
            const galleryError = validateGalleryImagePaths(input[field]);
            if (galleryError) return galleryError;
            continue;
        }
        if (!Object.hasOwn(FIELD_LIMITS, field)) {
            return `The field "${field}" cannot be updated.`;
        }

        const value = input[field];
        if (typeof value !== 'string') {
            return `${field} must be a string.`;
        }
        if (value.length > FIELD_LIMITS[field]) {
            return `${field} must be no more than ${FIELD_LIMITS[field]} characters.`;
        }
        if (ALLOWED_VALUES[field] && !ALLOWED_VALUES[field].has(value.trim().toLowerCase())) {
            return `Please select a supported ${field}.`;
        }
        if (field === 'togetherSince') {
            const dateError = validateTogetherSince(value.trim());
            if (dateError) return dateError;
        }
    }

    // Each template belongs to one occasion, so a pair sent together must match.
    if (typeof input.occasion === 'string' && typeof input.templateKey === 'string') {
        if (!isTemplateForOccasion(input.occasion, input.templateKey)) {
            return 'Please select a template for this occasion.';
        }
    }

    if (
        input.paymentPhone?.trim()
        && !isValidGhanaMobileNumber(input.paymentPhone)
    ) {
        return 'Please provide a valid Ghana mobile number.';
    }

    return null;
}

export function toExperienceDraftData(input, { partial = false } = {}) {
    const values = {};
    for (const field of Object.keys(FIELD_LIMITS)) {
        if (!Object.hasOwn(input, field)) continue;
        const value = input[field].trim();
        values[field] = field === 'occasion' || field === 'templateKey' || field === 'selectedColor'
            || field === 'themeMode' || field === 'paymentProvider' || field === 'musicKey'
            ? value.toLowerCase()
            : field === 'paymentPhone' && value
                ? normalizeGhanaMobileNumber(value)
                : value;
    }

    // Stored as a DATE column; '' clears it.
    if (Object.hasOwn(values, 'togetherSince')) {
        values.togetherSince = values.togetherSince ? new Date(`${values.togetherSince}T00:00:00.000Z`) : null;
    }

    if (Object.hasOwn(input, 'galleryImagePaths')) {
        values.galleryImagePaths = input.galleryImagePaths.map((path) => path.trim());
    }

    if (partial) return values;

    return {
        creatorName: '',
        recipientName: '',
        recipientRelationship: null,
        occasion: '',
        milestone: null,
        togetherSince: null,
        templateKey: 'birthday-template-1',
        heroImagePath: null,
        galleryImagePaths: [],
        heartfeltMessage: '',
        letterGreeting: null,
        letterSignoff: null,
        quoteText: null,
        musicKey: null,
        selectedColor: 'purple',
        themeMode: 'dark',
        paymentPhone: null,
        paymentProvider: null,
        ...values,
        heroImagePath: values.heroImagePath || null,
        milestone: values.milestone || null,
        togetherSince: values.togetherSince || null,
        letterGreeting: values.letterGreeting || null,
        letterSignoff: values.letterSignoff || null,
        recipientRelationship: values.recipientRelationship || null,
        quoteText: values.quoteText || null,
        musicKey: values.musicKey || null,
        paymentPhone: values.paymentPhone || null,
        paymentProvider: values.paymentProvider || null,
    };
}
