const FIELD_LIMITS = {
    creatorName: 120,
    recipientName: 120,
    recipientRelationship: 120,
    occasion: 32,
    milestone: 60,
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
    christmas: ['christmas-letter', 'christmas-elegant', 'christmas-romantic', 'christmas-memory-book'],
};

const ALLOWED_VALUES = {
    occasion: new Set(Object.keys(TEMPLATE_KEYS_BY_OCCASION)),
    templateKey: new Set(Object.values(TEMPLATE_KEYS_BY_OCCASION).flat()),
    selectedColor: new Set(['purple', 'green', 'olive']),
    themeMode: new Set(['dark', 'light']),
    // The frontend picks the track from the occasion; this only records music on (the occasion) or off ('').
    musicKey: new Set(['', 'birthday']),
    paymentProvider: new Set(['', 'momo', 'telecel', 'card']),
};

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
    }

    // Each template belongs to one occasion, so a pair sent together must match.
    if (typeof input.occasion === 'string' && typeof input.templateKey === 'string') {
        const keys = TEMPLATE_KEYS_BY_OCCASION[input.occasion.trim().toLowerCase()] ?? [];
        if (!keys.includes(input.templateKey.trim().toLowerCase())) {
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
        letterGreeting: values.letterGreeting || null,
        letterSignoff: values.letterSignoff || null,
        recipientRelationship: values.recipientRelationship || null,
        quoteText: values.quoteText || null,
        musicKey: values.musicKey || null,
        paymentPhone: values.paymentPhone || null,
        paymentProvider: values.paymentProvider || null,
    };
}
