import { prisma } from '../config/db.js';
import { toExperienceDraftData, validateExperienceDraft } from '../utils/experienceValidation.js';

export async function createExperienceDraft(req, res) {
    const validationError = validateExperienceDraft(req.body);
    if (validationError) {
        return res.status(400).json({ status: 'fail', message: validationError });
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
        return res.status(200).json({ status: 'success', data: { experiences } });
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

        return res.status(200).json({ status: 'success', data: { experience } });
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
