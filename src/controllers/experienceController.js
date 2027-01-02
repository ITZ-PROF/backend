import { prisma } from '../config/db.js';
import { verifyAuthToken } from '../config/auth.js';
import { isTemplateForOccasion, toExperienceDraftData, validateExperienceDraft } from '../utils/experienceValidation.js';
import {
    createExperienceImageSignedUrl,
    deleteExperienceImageObject,
    isExperienceImagePathOwnedBy,
    isExperienceImageStorageConfigured,
} from '../services/experienceImageStorage.js';

function hasImagePathOwnedByAnotherUser(req) {
    const paths = [req.body.heroImagePath, ...(Array.isArray(req.body.galleryImagePaths) ? req.body.galleryImagePaths : [])];
    return paths.some((path) => path && !isExperienceImagePathOwnedBy(path, req.auth.user.id));
}

/** Short-lived view links for the "Our moments" photos, in their saved order. */
async function createGalleryImageUrls(paths, creatorId) {
    if (!paths?.length) return [];
    return Promise.all(paths.map((path) => {
        if (!isExperienceImagePathOwnedBy(path, creatorId)) {
            throw new Error('A saved gallery image path is invalid.');
        }
        return createExperienceImageSignedUrl(path);
    }));
}

/** Best-effort removal of stored images that no saved experience points to any more. */
async function deleteStoredImages(paths, creatorId, reason) {
    if (!isExperienceImageStorageConfigured()) return;
    for (const path of paths) {
        if (!path || !isExperienceImagePathOwnedBy(path, creatorId)) continue;
        try {
            await deleteExperienceImageObject(path);
        } catch (cleanupError) {
            console.error(`Unable to remove ${reason} image:`, cleanupError);
        }
    }
}

async function expireElapsedExperiences(where) {
    await prisma.experience.updateMany({
        where: {
            ...where,
            status: 'ACTIVE',
            expiresAt: { lte: new Date() },
        },
        data: { status: 'EXPIRED' },
    });
}

export async function addDashboardImageUrls(experiences, creatorId, createSignedUrl = createExperienceImageSignedUrl) {
    return Promise.all(experiences.map(async (experience) => {
        if (!experience.heroImagePath) return experience;
        if (!isExperienceImagePathOwnedBy(experience.heroImagePath, creatorId)) {
            throw new Error('The saved experience image path is invalid.');
        }

        return {
            ...experience,
            heroImageUrl: await createSignedUrl(experience.heroImagePath),
        };
    }));
}

export async function createExperienceDraft(req, res) {
    const validationError = validateExperienceDraft(req.body);
    if (validationError) {
        return res.status(400).json({ status: 'fail', message: validationError });
    }
    if (hasImagePathOwnedByAnotherUser(req)) {
        return res.status(400).json({ status: 'fail', message: 'The selected image is not available.' });
    }

    try {
        const experience = await prisma.experience.create({
            data: {
                ...toExperienceDraftData(req.body),
                creatorId: req.auth.user.id,
            },
        });
        return res.status(201).json({ status: 'success', data: { experience } });
    } catch (error) {
        await deleteStoredImages(
            [req.body.heroImagePath, ...(req.body.galleryImagePaths ?? [])],
            req.auth.user.id,
            'the unreferenced experience'
        );
        console.error('Unable to create experience draft:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not save your experience right now. Please try again.',
        });
    }
}

export async function listExperienceDrafts(req, res) {
    try {
        await expireElapsedExperiences({ creatorId: req.auth.user.id });
        const experiences = await prisma.experience.findMany({
            where: { creatorId: req.auth.user.id },
            orderBy: { createdAt: 'desc' },
        });
        const experiencesWithImages = await addDashboardImageUrls(experiences, req.auth.user.id);
        return res.status(200).json({ status: 'success', data: { experiences: experiencesWithImages } });
    } catch (error) {
        console.error('Unable to list experience drafts:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not load your experiences right now. Please try again.',
        });
    }
}

export async function getExperienceDraft(req, res) {
    try {
        let experience = await prisma.experience.findFirst({
            where: {
                id: req.params.id,
                creatorId: req.auth.user.id,
            },
        });

        if (!experience) {
            return res.status(404).json({ status: 'fail', message: 'This experience could not be found.' });
        }

        if (
            experience.status === 'ACTIVE'
            && experience.expiresAt
            && experience.expiresAt <= new Date()
        ) {
            await expireElapsedExperiences({
                id: experience.id,
                creatorId: req.auth.user.id,
            });
            experience = { ...experience, status: 'EXPIRED' };
        }

        let heroImageUrl;
        if (experience.heroImagePath) {
            if (!isExperienceImagePathOwnedBy(experience.heroImagePath, req.auth.user.id)) {
                throw new Error('The saved experience image path is invalid.');
            }
            heroImageUrl = await createExperienceImageSignedUrl(experience.heroImagePath);
        }
        const galleryImageUrls = await createGalleryImageUrls(experience.galleryImagePaths, req.auth.user.id);

        return res.status(200).json({
            status: 'success',
            data: { experience: { ...experience, ...(heroImageUrl ? { heroImageUrl } : {}), galleryImageUrls } },
        });
    } catch (error) {
        console.error('Unable to load experience draft:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not load this experience right now. Please try again.',
        });
    }
}

/** Drafts, experiences awaiting payment and live ones can be edited; expired ones cannot. */
const EDITABLE_STATUSES = ['DRAFT', 'PENDING_PAYMENT', 'ACTIVE'];
/** Once paid for, an experience stays for the same person and occasion. */
const LOCKED_AFTER_PUBLISHING = ['recipientName', 'occasion'];
// What the recipient's page can't do without, once it is live or about to be.
const REQUIRED_ONCE_PAID = ['creatorName', 'recipientName', 'heartfeltMessage', 'templateKey'];

export async function updateExperienceDraft(req, res) {
    const validationError = validateExperienceDraft(req.body, { partial: true });
    if (validationError) {
        return res.status(400).json({ status: 'fail', message: validationError });
    }
    if (hasImagePathOwnedByAnotherUser(req)) {
        return res.status(400).json({ status: 'fail', message: 'The selected image is not available.' });
    }

    const id = req.params.id;
    const creatorId = req.auth.user.id;
    try {
        // A live experience past its end date is expired, and no longer editable.
        await expireElapsedExperiences({ id, creatorId });
        const existing = await prisma.experience.findFirst({
            where: { id, creatorId, status: { in: EDITABLE_STATUSES } },
        });
        if (!existing) {
            return res.status(404).json({ status: 'fail', message: 'This editable experience could not be found.' });
        }

        const data = toExperienceDraftData(req.body, { partial: true });
        // Paid for at least once: a later checkout doesn't reopen the recipient or the occasion.
        if (existing.status === 'ACTIVE' || existing.activatedAt) {
            const locked = LOCKED_AFTER_PUBLISHING.some((field) => (
                Object.hasOwn(data, field) && data[field] !== existing[field]
            ));
            if (locked) {
                return res.status(400).json({
                    status: 'fail',
                    message: 'The recipient\'s name and occasion can\'t be changed after the experience is published.',
                });
            }
        }
        if (existing.status !== 'DRAFT' && REQUIRED_ONCE_PAID.some((field) => data[field] === '')) {
            return res.status(400).json({ status: 'fail', message: 'Please fill in every required detail before saving.' });
        }
        // A template sent on its own must still belong to the experience's occasion.
        if (
            (Object.hasOwn(data, 'templateKey') || Object.hasOwn(data, 'occasion'))
            && !isTemplateForOccasion(data.occasion ?? existing.occasion, data.templateKey ?? existing.templateKey)
        ) {
            return res.status(400).json({ status: 'fail', message: 'Please select a template for this occasion.' });
        }
        // '' removes the photo.
        if (Object.hasOwn(data, 'heroImagePath')) data.heroImagePath = data.heroImagePath || null;

        // Only if nothing changed it since it was read: a payment confirmed, or its end date passed.
        const updated = await prisma.experience.updateMany({
            where: {
                id,
                creatorId,
                status: existing.status,
                ...(existing.status === 'ACTIVE' ? { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } : {}),
            },
            data,
        });
        if (updated.count !== 1) {
            return res.status(409).json({
                status: 'fail',
                message: 'This experience changed while you were saving. Please reload it and try again.',
            });
        }

        const experience = await prisma.experience.findFirst({ where: { id, creatorId } });
        if (!experience) {
            return res.status(404).json({ status: 'fail', message: 'This editable experience could not be found.' });
        }

        // Photos this edit took off the page, unless an experience of this creator still uses them.
        const candidates = [existing.heroImagePath, ...(existing.galleryImagePaths ?? [])].filter(Boolean);
        if (candidates.length) {
            const stillUsed = await prisma.experience.findMany({
                where: {
                    creatorId,
                    OR: [{ heroImagePath: { in: candidates } }, { galleryImagePaths: { hasSome: candidates } }],
                },
                select: { heroImagePath: true, galleryImagePaths: true },
            });
            const kept = new Set(stillUsed.flatMap((other) => [other.heroImagePath, ...(other.galleryImagePaths ?? [])]));
            await deleteStoredImages(candidates.filter((path) => !kept.has(path)), creatorId, 'removed experience');
        }

        return res.status(200).json({ status: 'success', data: { experience } });
    } catch (error) {
        console.error('Unable to update experience:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not update your experience right now. Please try again.',
        });
    }
}

export async function deleteExperience(req, res) {
    const { id } = req.params;
    const creatorId = req.auth.user.id;

    try {
        const existing = await prisma.experience.findFirst({
            where: { id, creatorId },
            select: { id: true, heroImagePath: true, galleryImagePaths: true },
        });

        if (!existing) {
            return res.status(404).json({
                status: 'fail',
                message: 'This experience could not be found.',
            });
        }

        const deleted = await prisma.experience.deleteMany({
            where: { id, creatorId },
        });

        if (deleted.count !== 1) {
            return res.status(404).json({
                status: 'fail',
                message: 'This experience could not be found.',
            });
        }

        await deleteStoredImages(
            [existing.heroImagePath, ...(existing.galleryImagePaths ?? [])],
            creatorId,
            'deleted experience'
        );

        return res.status(200).json({
            status: 'success',
            message: 'Experience deleted.',
        });
    } catch (error) {
        console.error('Unable to delete experience:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not delete this experience right now. Please try again.',
        });
    }
}

/** Sent by the Cloudflare Worker when it looks up an experience to build a link preview. */
export const LINK_PREVIEW_HEADER = 'x-dle-link-preview';

function isCreatorRequest(req, creatorId) {
    const token = req.cookies?.jwt;
    if (!token) return false;
    try {
        return verifyAuthToken(token).sub === creatorId;
    } catch {
        return false;
    }
}

/**
 * The letter is dated the day the recipient first opens the link. Link-preview lookups and
 * the creator checking their own link don't count. The conditional update makes the first
 * open win even if two requests race, and the date never changes afterwards.
 */
async function recordFirstRecipientOpen(req, experience) {
    if (experience.firstOpenedAt) return experience.firstOpenedAt;
    if (req.get?.(LINK_PREVIEW_HEADER) || isCreatorRequest(req, experience.creatorId)) return null;

    const openedAt = new Date();
    try {
        const { count } = await prisma.experience.updateMany({
            where: { id: experience.id, firstOpenedAt: null },
            data: { firstOpenedAt: openedAt },
        });
        if (count === 1) return openedAt;
        // Another request recorded the first open a moment earlier: use its date.
        const stored = await prisma.experience.findUnique({
            where: { id: experience.id },
            select: { firstOpenedAt: true },
        });
        return stored?.firstOpenedAt ?? openedAt;
    } catch (error) {
        // Never block the gift from loading because the date couldn't be saved.
        console.error('Unable to record the first open of a shared experience:', error);
        return openedAt;
    }
}

export const MAX_REPLY_MESSAGE_LENGTH = 280;

function isShareable(experience) {
    return Boolean(experience)
        && experience.status === 'ACTIVE'
        && !experience.isPaymentSimulated
        && !(experience.expiresAt && experience.expiresAt <= new Date());
}

function toRecipientReply(experience) {
    return experience.recipientReplyAt
        ? { message: experience.recipientReplyMessage, repliedAt: experience.recipientReplyAt }
        : null;
}

/** The recipient sends (or edits) their one heart + optional thank-you note for a gift. */
export async function replyToSharedExperience(req, res) {
    const rawMessage = req.body?.message ?? '';
    if (typeof rawMessage !== 'string') {
        return res.status(400).json({ status: 'fail', message: 'The message must be text.' });
    }
    const message = rawMessage.trim();
    if (message.length > MAX_REPLY_MESSAGE_LENGTH) {
        return res.status(400).json({
            status: 'fail',
            message: `Keep your message under ${MAX_REPLY_MESSAGE_LENGTH} characters.`,
        });
    }

    try {
        const experience = await prisma.experience.findUnique({
            where: { shareToken: req.params.token },
        });
        if (!isShareable(experience)) {
            return res.status(404).json({ status: 'fail', message: 'This shared experience could not be found.' });
        }
        if (isCreatorRequest(req, experience.creatorId)) {
            return res.status(403).json({ status: 'fail', message: 'Only the recipient can reply to this gift.' });
        }

        const updated = await prisma.experience.update({
            where: { id: experience.id },
            data: { recipientReplyAt: new Date(), recipientReplyMessage: message || null },
        });
        return res.status(200).json({ status: 'success', data: { reply: toRecipientReply(updated) } });
    } catch (error) {
        console.error('Unable to save a reply to a shared experience:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not send your reply right now. Please try again.',
        });
    }
}

export async function getSharedExperience(req, res) {
    try {
        const experience = await prisma.experience.findUnique({
            where: { shareToken: req.params.token },
        });
        if (
            experience?.status === 'ACTIVE'
            && experience.expiresAt
            && experience.expiresAt <= new Date()
        ) {
            await prisma.experience.updateMany({
                where: {
                    id: experience.id,
                    status: 'ACTIVE',
                    expiresAt: { lte: new Date() },
                },
                data: { status: 'EXPIRED' },
            });
        }
        if (
            !experience
            || experience.status !== 'ACTIVE'
            || experience.isPaymentSimulated
            || (experience.expiresAt && experience.expiresAt <= new Date())
        ) {
            return res.status(404).json({
                status: 'fail',
                message: 'This shared experience could not be found.',
            });
        }

        let heroImageUrl;
        if (experience.heroImagePath) {
            if (!isExperienceImagePathOwnedBy(experience.heroImagePath, experience.creatorId)) {
                throw new Error('The saved experience image path is invalid.');
            }
            heroImageUrl = await createExperienceImageSignedUrl(experience.heroImagePath);
        }

        const galleryImageUrls = await createGalleryImageUrls(experience.galleryImagePaths, experience.creatorId);
        const firstOpenedAt = await recordFirstRecipientOpen(req, experience);

        const sharedExperience = {
            creatorName: experience.creatorName,
            recipientName: experience.recipientName,
            occasion: experience.occasion,
            milestone: experience.milestone,
            togetherSince: experience.togetherSince,
            templateKey: experience.templateKey,
            ...(heroImageUrl ? { heroImageUrl } : {}),
            galleryImageUrls,
            heartfeltMessage: experience.heartfeltMessage,
            letterGreeting: experience.letterGreeting,
            letterSignoff: experience.letterSignoff,
            quoteText: experience.quoteText,
            musicKey: experience.musicKey,
            selectedColor: experience.selectedColor,
            themeMode: experience.themeMode,
            createdAt: experience.createdAt,
            activatedAt: experience.activatedAt,
            firstOpenedAt,
            recipientReply: toRecipientReply(experience),
            // Lets the page skip the recipient-only "Make A Wish" reveal when the creator checks their link.
            viewerIsCreator: isCreatorRequest(req, experience.creatorId),
        };
        return res.status(200).json({
            status: 'success',
            data: { experience: sharedExperience },
        });
    } catch (error) {
        console.error('Unable to load shared experience:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not load this experience right now. Please try again.',
        });
    }
}
