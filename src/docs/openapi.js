const jsonResponse = (schema) => ({
    'application/json': { schema: { $ref: `#/components/schemas/${schema}` } },
});

const errorResponses = {
    400: { description: 'The request is invalid.', content: jsonResponse('MessageResponse') },
    401: { description: 'Authentication is required or the credentials are invalid.', content: jsonResponse('MessageResponse') },
    403: { description: 'The action is not permitted.', content: jsonResponse('MessageResponse') },
    404: { description: 'The requested resource was not found.', content: jsonResponse('MessageResponse') },
    409: { description: 'The request conflicts with the current resource state.', content: jsonResponse('MessageResponse') },
    413: { description: 'The uploaded image exceeds the 5 MB limit.', content: jsonResponse('MessageResponse') },
    415: { description: 'The image type is unsupported.', content: jsonResponse('MessageResponse') },
    429: { description: 'The rate limit was exceeded.', content: jsonResponse('MessageResponse') },
    500: { description: 'An unexpected server error occurred.', content: jsonResponse('MessageResponse') },
};

const openApiSpec = {
    openapi: '3.0.3',
    info: {
        title: 'Digital Love Experience API',
        version: '1.0.0',
        description: 'API for account authentication, experience drafts, image uploads, and Paystack payments.',
    },
    servers: [{ url: '/', description: 'Current server' }],
    tags: [
        { name: 'Health' },
        { name: 'Authentication' },
        { name: 'Experiences' },
        { name: 'Payments' },
    ],
    paths: {
        '/health': {
            get: {
                tags: ['Health'],
                summary: 'Check API health',
                responses: {
                    200: {
                        description: 'The API is running.',
                        content: {
                            'application/json': {
                                schema: {
                                    type: 'object',
                                    properties: { status: { type: 'string', example: 'ok' } },
                                },
                            },
                        },
                    },
                },
            },
        },
        '/auth/register': {
            post: {
                tags: ['Authentication'],
                summary: 'Register an account and send a verification email',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: { $ref: '#/components/schemas/RegisterRequest' },
                        },
                    },
                },
                responses: {
                    202: { description: 'Registration accepted.', content: jsonResponse('MessageResponse') },
                    ...errorResponses,
                },
            },
        },
        '/auth/verify-email': {
            post: {
                tags: ['Authentication'],
                summary: 'Verify an email address',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: { $ref: '#/components/schemas/TokenRequest' },
                        },
                    },
                },
                responses: {
                    200: { description: 'Email verified.', content: jsonResponse('MessageResponse') },
                    ...errorResponses,
                },
            },
        },
        '/auth/resend-verification': {
            post: {
                tags: ['Authentication'],
                summary: 'Resend a verification email',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: { $ref: '#/components/schemas/EmailRequest' },
                        },
                    },
                },
                responses: {
                    202: { description: 'Request accepted.', content: jsonResponse('MessageResponse') },
                    ...errorResponses,
                },
            },
        },
        '/auth/login': {
            post: {
                tags: ['Authentication'],
                summary: 'Sign in and receive an HTTP-only session cookie',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: { $ref: '#/components/schemas/LoginRequest' },
                        },
                    },
                },
                responses: {
                    200: {
                        description: 'Signed in successfully.',
                        headers: {
                            'Set-Cookie': {
                                description: 'HTTP-only JWT session cookie.',
                                schema: { type: 'string' },
                            },
                        },
                        content: jsonResponse('AuthResponse'),
                    },
                    ...errorResponses,
                },
            },
        },
        '/auth/me': {
            get: {
                tags: ['Authentication'],
                summary: 'Get the signed-in user',
                security: [{ cookieAuth: [] }],
                responses: {
                    200: { description: 'Current user.', content: jsonResponse('AuthResponse') },
                    ...errorResponses,
                },
            },
        },
        '/auth/logout': {
            post: {
                tags: ['Authentication'],
                summary: 'End the current session',
                responses: {
                    200: { description: 'Signed out.', content: jsonResponse('MessageResponse') },
                    ...errorResponses,
                },
            },
        },
        '/auth/password-reset/request': {
            post: {
                tags: ['Authentication'],
                summary: 'Request a password reset email',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: { $ref: '#/components/schemas/EmailRequest' },
                        },
                    },
                },
                responses: {
                    202: { description: 'Request accepted.', content: jsonResponse('MessageResponse') },
                    ...errorResponses,
                },
            },
        },
        '/auth/password-reset/confirm': {
            post: {
                tags: ['Authentication'],
                summary: 'Set a new password using a reset token',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: { $ref: '#/components/schemas/PasswordResetRequest' },
                        },
                    },
                },
                responses: {
                    200: { description: 'Password reset.', content: jsonResponse('MessageResponse') },
                    ...errorResponses,
                },
            },
        },
        '/experiences': {
            get: {
                tags: ['Experiences'],
                summary: "List the signed-in creator's experiences",
                security: [{ cookieAuth: [] }],
                responses: {
                    200: { description: 'Creator experiences.', content: jsonResponse('ExperienceListResponse') },
                    ...errorResponses,
                },
            },
            post: {
                tags: ['Experiences'],
                summary: 'Create an experience draft',
                security: [{ cookieAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: { $ref: '#/components/schemas/ExperienceDraftInput' },
                        },
                    },
                },
                responses: {
                    201: { description: 'Draft created.', content: jsonResponse('ExperienceResponse') },
                    ...errorResponses,
                },
            },
        },
        '/experiences/images': {
            post: {
                tags: ['Experiences'],
                summary: 'Upload an experience image',
                description: 'Send the image bytes directly as the request body. Maximum size is 5 MB.',
                security: [{ cookieAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        'image/jpeg': { schema: { type: 'string', format: 'binary' } },
                        'image/png': { schema: { type: 'string', format: 'binary' } },
                        'image/webp': { schema: { type: 'string', format: 'binary' } },
                    },
                },
                responses: {
                    201: { description: 'Image uploaded.', content: jsonResponse('ImageUploadResponse') },
                    ...errorResponses,
                    503: { description: 'Image storage is not configured.', content: jsonResponse('MessageResponse') },
                    502: { description: 'Image storage rejected or failed the upload.', content: jsonResponse('MessageResponse') },
                },
            },
            delete: {
                tags: ['Experiences'],
                summary: 'Delete an uploaded experience image',
                security: [{ cookieAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['heroImagePath'],
                                properties: {
                                    heroImagePath: { type: 'string', maxLength: 255 },
                                },
                            },
                        },
                    },
                },
                responses: {
                    200: { description: 'Image deleted.', content: jsonResponse('MessageResponse') },
                    ...errorResponses,
                    503: { description: 'Image storage is not configured.', content: jsonResponse('MessageResponse') },
                    502: { description: 'Image storage failed to delete the image.', content: jsonResponse('MessageResponse') },
                },
            },
        },
        '/experiences/share/{token}': {
            get: {
                tags: ['Experiences'],
                summary: 'Get a publicly shared, paid experience',
                parameters: [{
                    name: 'token',
                    in: 'path',
                    required: true,
                    schema: { type: 'string' },
                }],
                responses: {
                    200: { description: 'Public experience content.', content: jsonResponse('SharedExperienceResponse') },
                    ...errorResponses,
                },
            },
        },
        '/experiences/share/{token}/reply': {
            post: {
                tags: ['Experiences'],
                summary: "Send (or edit) the recipient's heart and optional thank-you note",
                description: 'One reply per gift; sending again replaces it. The creator cannot reply to their own gift. Rate limited to 10 requests per 15 minutes.',
                parameters: [{
                    name: 'token',
                    in: 'path',
                    required: true,
                    schema: { type: 'string' },
                }],
                requestBody: {
                    required: false,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                properties: { message: { type: 'string', maxLength: 280 } },
                            },
                        },
                    },
                },
                responses: {
                    200: { description: 'The saved reply.' },
                    ...errorResponses,
                },
            },
        },
        '/experiences/{id}': {
            parameters: [{
                name: 'id',
                in: 'path',
                required: true,
                schema: { type: 'string', format: 'uuid' },
            }],
            get: {
                tags: ['Experiences'],
                summary: "Get one of the signed-in creator's experiences",
                security: [{ cookieAuth: [] }],
                responses: {
                    200: { description: 'Experience details.', content: jsonResponse('ExperienceResponse') },
                    ...errorResponses,
                },
            },
            patch: {
                tags: ['Experiences'],
                summary: 'Update a draft, an experience awaiting payment, or a live experience',
                description: 'Expired experiences cannot be edited. Once an experience has been paid for, the '
                    + 'recipientName and occasion cannot change and the required details cannot be emptied. A '
                    + 'templateKey must belong to the saved occasion. An empty heroImagePath removes the photo; '
                    + 'photos no experience of the creator uses any more are deleted from storage.',
                security: [{ cookieAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: { $ref: '#/components/schemas/ExperienceDraftPatch' },
                        },
                    },
                },
                responses: {
                    200: { description: 'Experience updated.', content: jsonResponse('ExperienceResponse') },
                    ...errorResponses,
                    409: {
                        description: 'The experience changed while saving (a payment was confirmed or it expired). Reload it and try again.',
                        content: jsonResponse('MessageResponse'),
                    },
                },
            },
            delete: {
                tags: ['Experiences'],
                summary: "Delete one of the signed-in creator's experiences",
                security: [{ cookieAuth: [] }],
                responses: {
                    200: { description: 'Experience deleted.', content: jsonResponse('MessageResponse') },
                    ...errorResponses,
                },
            },
        },
        '/payments/paystack/experiences/{id}/initialize': {
            post: {
                tags: ['Payments'],
                summary: 'Initialize Paystack checkout for a saved draft',
                security: [{ cookieAuth: [] }],
                parameters: [{
                    name: 'id',
                    in: 'path',
                    required: true,
                    schema: { type: 'string', format: 'uuid' },
                }],
                responses: {
                    200: { description: 'Checkout initialized.', content: jsonResponse('PaymentInitializationResponse') },
                    ...errorResponses,
                    502: { description: 'Paystack could not initialize checkout.', content: jsonResponse('MessageResponse') },
                    503: { description: 'Paystack is not configured.', content: jsonResponse('MessageResponse') },
                },
            },
        },
        '/payments/paystack/verify': {
            post: {
                tags: ['Payments'],
                summary: 'Verify a Paystack payment reference',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['reference'],
                                properties: {
                                    reference: { type: 'string', maxLength: 100 },
                                },
                            },
                        },
                    },
                },
                responses: {
                    200: { description: 'Payment status verified.', content: jsonResponse('PaymentVerificationResponse') },
                    ...errorResponses,
                    502: { description: 'Paystack could not verify the payment.', content: jsonResponse('MessageResponse') },
                    503: { description: 'Paystack is not configured.', content: jsonResponse('MessageResponse') },
                },
            },
        },
        '/payments/paystack/webhook': {
            post: {
                tags: ['Payments'],
                summary: 'Receive a Paystack webhook event',
                description: 'Paystack signs the raw JSON request body. The backend verifies the signature and then verifies successful transactions directly with Paystack.',
                parameters: [{
                    name: 'x-paystack-signature',
                    in: 'header',
                    required: true,
                    schema: { type: 'string', pattern: '^[a-fA-F0-9]{128}$' },
                }],
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['event', 'data'],
                                properties: {
                                    event: { type: 'string', example: 'charge.success' },
                                    data: {
                                        type: 'object',
                                        required: ['reference'],
                                        properties: {
                                            reference: { type: 'string', example: 'DLEexampleReference' },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
                responses: {
                    200: { description: 'Event accepted or safely ignored.', content: jsonResponse('MessageResponse') },
                    400: { description: 'Invalid webhook payload.', content: jsonResponse('MessageResponse') },
                    401: { description: 'Invalid webhook signature.', content: jsonResponse('MessageResponse') },
                    500: { description: 'Event processing failed; Paystack may retry.', content: jsonResponse('MessageResponse') },
                    503: { description: 'Paystack is not configured.', content: jsonResponse('MessageResponse') },
                },
            },
        },
    },
    components: {
        securitySchemes: {
            cookieAuth: {
                type: 'apiKey',
                in: 'cookie',
                name: 'jwt',
                description: 'HTTP-only JWT cookie set by POST /auth/login.',
            },
        },
        schemas: {
            MessageResponse: {
                type: 'object',
                properties: {
                    status: { type: 'string', enum: ['success', 'fail', 'error'] },
                    message: { type: 'string' },
                    code: { type: 'string' },
                },
            },
            RegisterRequest: {
                type: 'object',
                additionalProperties: false,
                required: ['fullName', 'email', 'password'],
                properties: {
                    fullName: { type: 'string', minLength: 2, maxLength: 120 },
                    email: { type: 'string', format: 'email', maxLength: 254 },
                    password: { type: 'string', minLength: 8, description: 'At most 72 UTF-8 bytes.' },
                },
            },
            EmailRequest: {
                type: 'object',
                additionalProperties: false,
                required: ['email'],
                properties: { email: { type: 'string', format: 'email', maxLength: 254 } },
            },
            LoginRequest: {
                type: 'object',
                additionalProperties: false,
                required: ['email', 'password'],
                properties: {
                    email: { type: 'string', format: 'email', maxLength: 254 },
                    password: { type: 'string', minLength: 1, description: 'At most 72 UTF-8 bytes.' },
                },
            },
            TokenRequest: {
                type: 'object',
                additionalProperties: false,
                required: ['token'],
                properties: {
                    token: { type: 'string', minLength: 64, maxLength: 64 },
                },
            },
            PasswordResetRequest: {
                type: 'object',
                additionalProperties: false,
                required: ['token', 'password'],
                properties: {
                    token: { type: 'string', minLength: 64, maxLength: 64 },
                    password: { type: 'string', minLength: 8, description: 'At most 72 UTF-8 bytes.' },
                },
            },
            User: {
                type: 'object',
                properties: {
                    id: { type: 'string', format: 'uuid' },
                    fullName: { type: 'string' },
                    email: { type: 'string', format: 'email' },
                    emailVerifiedAt: { type: 'string', format: 'date-time', nullable: true },
                },
            },
            AuthResponse: {
                type: 'object',
                properties: {
                    status: { type: 'string', example: 'success' },
                    data: {
                        type: 'object',
                        properties: { user: { $ref: '#/components/schemas/User' } },
                    },
                },
            },
            ExperienceDraftInput: {
                type: 'object',
                additionalProperties: false,
                required: ['creatorName', 'recipientName', 'occasion', 'templateKey', 'heartfeltMessage', 'paymentProvider'],
                properties: {
                    creatorName: { type: 'string', minLength: 1, maxLength: 120 },
                    recipientName: { type: 'string', minLength: 1, maxLength: 120 },
                    recipientRelationship: { type: 'string', maxLength: 120 },
                    occasion: { type: 'string', enum: ['birthday', 'christmas', 'anniversary'] },
                    milestone: { type: 'string', maxLength: 60, description: 'Optional, e.g. "Thirty years".' },
                    togetherSince: { type: 'string', format: 'date', description: 'Optional date the couple got together (YYYY-MM-DD, not in the future); empty clears it.' },
                    templateKey: { type: 'string', enum: ['birthday-template-1', 'birthday-elegant', 'birthday-romantic', 'birthday-memory-book', 'christmas-eve', 'christmas-paper-winter', 'anniversary-rewind', 'anniversary-stars', 'anniversary-two-lines'], description: 'One of the chosen occasion’s templates.' },
                    heroImagePath: { type: 'string', maxLength: 255, description: 'Path returned by POST /experiences/images.' },
                    heartfeltMessage: { type: 'string', minLength: 1, maxLength: 10000 },
                    letterGreeting: { type: 'string', maxLength: 80, description: 'Optional; "{name}" is replaced with the recipient name.' },
                    letterSignoff: { type: 'string', maxLength: 80 },
                    galleryImagePaths: { type: 'array', maxItems: 6, items: { type: 'string', maxLength: 255 }, description: 'Up to 6 extra photo paths returned by the image upload endpoint.' },
                    quoteText: { type: 'string', maxLength: 1000 },
                    musicKey: { type: 'string', enum: ['', 'birthday'], description: 'Background music: the occasion to play its royalty-free track, or empty for none.' },
                    selectedColor: { type: 'string', enum: ['purple', 'green', 'olive'] },
                    themeMode: { type: 'string', enum: ['dark', 'light'] },
                    paymentPhone: { type: 'string', maxLength: 32, description: 'Optional Ghana mobile number.' },
                    paymentProvider: { type: 'string', enum: ['', 'momo', 'telecel', 'card'] },
                },
            },
            ExperienceDraftPatch: {
                type: 'object',
                additionalProperties: false,
                minProperties: 1,
                description: 'Supply one or more fields to update. Fields not supplied remain unchanged.',
                properties: {
                    creatorName: { type: 'string', minLength: 1, maxLength: 120 },
                    recipientName: { type: 'string', minLength: 1, maxLength: 120 },
                    recipientRelationship: { type: 'string', maxLength: 120 },
                    occasion: { type: 'string', enum: ['birthday', 'christmas', 'anniversary'] },
                    milestone: { type: 'string', maxLength: 60 },
                    togetherSince: { type: 'string', format: 'date', description: 'YYYY-MM-DD, or empty to clear.' },
                    templateKey: { type: 'string', enum: ['birthday-template-1', 'birthday-elegant', 'birthday-romantic', 'birthday-memory-book', 'christmas-eve', 'christmas-paper-winter', 'anniversary-rewind', 'anniversary-stars', 'anniversary-two-lines'], description: 'One of the chosen occasion’s templates.' },
                    heroImagePath: { type: 'string', maxLength: 255, description: 'Path returned by POST /experiences/images.' },
                    heartfeltMessage: { type: 'string', minLength: 1, maxLength: 10000 },
                    letterGreeting: { type: 'string', maxLength: 80, description: 'Optional; "{name}" is replaced with the recipient name.' },
                    letterSignoff: { type: 'string', maxLength: 80 },
                    galleryImagePaths: { type: 'array', maxItems: 6, items: { type: 'string', maxLength: 255 }, description: 'Up to 6 extra photo paths returned by the image upload endpoint.' },
                    quoteText: { type: 'string', maxLength: 1000 },
                    musicKey: { type: 'string', enum: ['', 'birthday'], description: 'Background music: the occasion to play its royalty-free track, or empty for none.' },
                    selectedColor: { type: 'string', enum: ['purple', 'green', 'olive'] },
                    themeMode: { type: 'string', enum: ['dark', 'light'] },
                    paymentPhone: { type: 'string', maxLength: 32, description: 'Optional Ghana mobile number.' },
                    paymentProvider: { type: 'string', enum: ['', 'momo', 'telecel', 'card'] },
                },
            },
            Experience: {
                type: 'object',
                properties: {
                    id: { type: 'string', format: 'uuid' },
                    creatorId: { type: 'string', format: 'uuid' },
                    creatorName: { type: 'string' },
                    recipientName: { type: 'string' },
                    recipientRelationship: { type: 'string', nullable: true },
                    occasion: { type: 'string', enum: ['birthday', 'christmas', 'anniversary'] },
                    milestone: { type: 'string', nullable: true },
                    togetherSince: { type: 'string', format: 'date-time', nullable: true, description: 'Date the couple got together, at midnight UTC.' },
                    templateKey: { type: 'string' },
                    heroImagePath: { type: 'string', nullable: true },
                    heroImageUrl: { type: 'string', format: 'uri', description: 'Signed image URL, when available.' },
                    heartfeltMessage: { type: 'string' },
                    letterGreeting: { type: 'string', nullable: true },
                    letterSignoff: { type: 'string', nullable: true },
                    galleryImageUrls: { type: 'array', items: { type: 'string', format: 'uri' }, description: 'Short-lived view links for the gallery photos, in order.' },
                    quoteText: { type: 'string', nullable: true },
                    musicKey: { type: 'string', nullable: true },
                    selectedColor: { type: 'string' },
                    themeMode: { type: 'string' },
                    paymentPhone: { type: 'string', nullable: true },
                    paymentProvider: { type: 'string', nullable: true },
                    isPaymentSimulated: { type: 'boolean' },
                    shareToken: { type: 'string', nullable: true },
                    status: { type: 'string', enum: ['DRAFT', 'PENDING_PAYMENT', 'ACTIVE', 'EXPIRED'] },
                    expiresAt: { type: 'string', format: 'date-time', nullable: true },
                    activatedAt: { type: 'string', format: 'date-time', nullable: true },
                    firstOpenedAt: { type: 'string', format: 'date-time', nullable: true, description: 'First time the recipient opened the shared link.' },
                    viewerIsCreator: { type: 'boolean', description: 'True when the signed-in creator is viewing their own link (the reveal screen is skipped).' },
                    recipientReply: { type: 'object', nullable: true, properties: { message: { type: 'string', nullable: true }, repliedAt: { type: 'string', format: 'date-time' } } },
                    createdAt: { type: 'string', format: 'date-time' },
                    updatedAt: { type: 'string', format: 'date-time' },
                },
            },
            ExperienceResponse: {
                type: 'object',
                properties: {
                    status: { type: 'string', example: 'success' },
                    data: {
                        type: 'object',
                        properties: { experience: { $ref: '#/components/schemas/Experience' } },
                    },
                },
            },
            ExperienceListResponse: {
                type: 'object',
                properties: {
                    status: { type: 'string', example: 'success' },
                    data: {
                        type: 'object',
                        properties: {
                            experiences: {
                                type: 'array',
                                items: { $ref: '#/components/schemas/Experience' },
                            },
                        },
                    },
                },
            },
            SharedExperience: {
                type: 'object',
                properties: {
                    creatorName: { type: 'string' },
                    recipientName: { type: 'string' },
                    occasion: { type: 'string' },
                    milestone: { type: 'string', nullable: true },
                    togetherSince: { type: 'string', format: 'date-time', nullable: true, description: 'Date the couple got together, at midnight UTC.' },
                    templateKey: { type: 'string' },
                    heroImageUrl: { type: 'string', format: 'uri' },
                    heartfeltMessage: { type: 'string' },
                    letterGreeting: { type: 'string', nullable: true },
                    letterSignoff: { type: 'string', nullable: true },
                    galleryImageUrls: { type: 'array', items: { type: 'string', format: 'uri' }, description: 'Short-lived view links for the gallery photos, in order.' },
                    quoteText: { type: 'string', nullable: true },
                    musicKey: { type: 'string', nullable: true },
                    selectedColor: { type: 'string' },
                    themeMode: { type: 'string' },
                    createdAt: { type: 'string', format: 'date-time' },
                    activatedAt: { type: 'string', format: 'date-time', nullable: true },
                    firstOpenedAt: { type: 'string', format: 'date-time', nullable: true, description: 'First time the recipient opened the shared link.' },
                },
            },
            SharedExperienceResponse: {
                type: 'object',
                properties: {
                    status: { type: 'string', example: 'success' },
                    data: {
                        type: 'object',
                        properties: { experience: { $ref: '#/components/schemas/SharedExperience' } },
                    },
                },
            },
            ImageUploadResponse: {
                type: 'object',
                properties: {
                    status: { type: 'string', example: 'success' },
                    data: {
                        type: 'object',
                        properties: { heroImagePath: { type: 'string' } },
                    },
                },
            },
            PaymentInitializationResponse: {
                type: 'object',
                properties: {
                    status: { type: 'string', example: 'success' },
                    data: {
                        type: 'object',
                        properties: {
                            reference: { type: 'string' },
                            authorizationUrl: { type: 'string', format: 'uri' },
                        },
                    },
                },
            },
            PaymentVerificationResponse: {
                type: 'object',
                properties: {
                    status: { type: 'string', example: 'success' },
                    data: {
                        type: 'object',
                        properties: {
                            paymentStatus: { type: 'string', enum: ['SUCCESS', 'FAILED', 'PENDING'] },
                        },
                    },
                },
            },
        },
    },
};

export default openApiSpec;
