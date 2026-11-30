import { prisma } from '../config/db.js';
import { toExperienceDraftData, validateExperienceDraft } from '../utils/experienceValidation.js';
import {
    createExperienceImageSignedUrl,
    deleteExperienceImageObject,
    isExperienceImagePathOwnedBy,
} from '../services/experienceImageStorage.js';

function hasImagePathOwnedByAnotherUser(req) {
    return req.body.heroImagePath
        && !isExperienceImagePathOwnedBy(req.body.heroImagePath, req.auth.user.id);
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
        if (req.body.heroImagePath && isExperienceImagePathOwnedBy(req.body.heroImagePath, req.auth.user.id)) {
            try {
                await deleteExperienceImageObject(req.body.heroImagePath);
            } catch (cleanupError) {
                console.error('Unable to remove the unreferenced experience image:', cleanupError);
            }
        }
        console.error('Unable to create experience draft:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not save your experience right now. Please try again.',
        });
    }
}

export async function listExperienceDrafts(req, res) {
    try {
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
        const experience = await prisma.experience.findFirst({
            where: {
                id: req.params.id,
                creatorId: req.auth.user.id,
            },
        });

        if (!experience) {
            return res.status(404).json({ status: 'fail', message: 'This experience could not be found.' });
        }

        if (!experience.heroImagePath) {
            return res.status(200).json({ status: 'success', data: { experience } });
        }
        if (!isExperienceImagePathOwnedBy(experience.heroImagePath, req.auth.user.id)) {
            throw new Error('The saved experience image path is invalid.');
        }

        const heroImageUrl = await createExperienceImageSignedUrl(experience.heroImagePath);
        return res.status(200).json({
            status: 'success',
            data: { experience: { ...experience, heroImageUrl } },
        });
    } catch (error) {
        console.error('Unable to load experience draft:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not load this experience right now. Please try again.',
        });
    }
}

export async function updateExperienceDraft(req, res) {
    const validationError = validateExperienceDraft(req.body, { partial: true });
    if (validationError) {
        return res.status(400).json({ status: 'fail', message: validationError });
    }
    if (hasImagePathOwnedByAnotherUser(req)) {
        return res.status(400).json({ status: 'fail', message: 'The selected image is not available.' });
    }

    try {
        const updated = await prisma.experience.updateMany({
            where: {
                id: req.params.id,
                creatorId: req.auth.user.id,
                status: 'DRAFT',
            },
            data: toExperienceDraftData(req.body, { partial: true }),
        });

        if (updated.count !== 1) {
            return res.status(404).json({ status: 'fail', message: 'This editable draft could not be found.' });
        }

        const experience = await prisma.experience.findFirst({
            where: {
                id: req.params.id,
                creatorId: req.auth.user.id,
            },
        });
        return res.status(200).json({ status: 'success', data: { experience } });
    } catch (error) {
        console.error('Unable to update experience draft:', error);
        return res.status(500).json({
            status: 'error',
            message: 'We could not update your experience right now. Please try again.',
        });
    }
}

export async function getSharedExperience(req, res) {
    try {
        const experience = await prisma.experience.findUnique({
            where: { shareToken: req.params.token },
        });
        if (
            !experience
            || experience.status !== 'ACTIVE'
            || experience.isPaymentSimulated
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

        const sharedExperience = {
            creatorName: experience.creatorName,
            recipientName: experience.recipientName,
            occasion: experience.occasion,
            templateKey: experience.templateKey,
            ...(heroImageUrl ? { heroImageUrl } : {}),
            heartfeltMessage: experience.heartfeltMessage,
            quoteText: experience.quoteText,
            selectedColor: experience.selectedColor,
            themeMode: experience.themeMode,
            createdAt: experience.createdAt,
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
