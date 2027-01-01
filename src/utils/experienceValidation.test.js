import test from 'node:test';
import assert from 'node:assert/strict';
import { toExperienceDraftData, validateExperienceDraft } from './experienceValidation.js';

test('accepts and normalizes a valid experience draft', () => {
    const input = {
        creatorName: '  Alex  ',
        recipientName: '  Sam  ',
        occasion: 'BIRTHDAY',
        templateKey: 'BIRTHDAY-TEMPLATE-1',
        heroImagePath: 'creator-id/550e8400-e29b-41d4-a716-446655440000.jpg',
        heartfeltMessage: '  Happy birthday!  ',
        selectedColor: 'GREEN',
        themeMode: 'DARK',
        paymentProvider: 'MOMO',
        paymentPhone: '+233 24 123 4567',
    };

    assert.equal(validateExperienceDraft(input), null);
    assert.deepEqual(toExperienceDraftData(input), {
        creatorName: 'Alex',
        recipientName: 'Sam',
        recipientRelationship: null,
        occasion: 'birthday',
        milestone: null,
        togetherSince: null,
        templateKey: 'birthday-template-1',
        heroImagePath: 'creator-id/550e8400-e29b-41d4-a716-446655440000.jpg',
        galleryImagePaths: [],
        heartfeltMessage: 'Happy birthday!',
        letterGreeting: null,
        letterSignoff: null,
        quoteText: null,
        musicKey: null,
        selectedColor: 'green',
        themeMode: 'dark',
        paymentPhone: '0241234567',
        paymentProvider: 'momo',
    });
});

test('accepts an optional milestone and rejects one that is too long', () => {
    assert.equal(validateExperienceDraft({ milestone: 'Thirty years' }, { partial: true }), null);
    assert.deepEqual(toExperienceDraftData({ milestone: '  Thirty years ' }, { partial: true }), { milestone: 'Thirty years' });
    assert.match(validateExperienceDraft({ milestone: 'x'.repeat(61) }, { partial: true }), /milestone must be no more than 60/);
});

test('accepts an optional letter greeting and sign-off up to 80 characters', () => {
    assert.equal(validateExperienceDraft({ letterGreeting: 'My dearest {name},', letterSignoff: 'Forever yours,' }, { partial: true }), null);
    assert.match(validateExperienceDraft({ letterSignoff: 'x'.repeat(81) }, { partial: true }), /letterSignoff must be no more than 80/);
});

test('records background music as on (the occasion) or off', () => {
    assert.equal(validateExperienceDraft({ musicKey: 'birthday' }, { partial: true }), null);
    assert.equal(validateExperienceDraft({ musicKey: '' }, { partial: true }), null);
    assert.match(validateExperienceDraft({ musicKey: 'some-copyrighted-song' }, { partial: true }), /supported musicKey/);
    assert.deepEqual(toExperienceDraftData({ musicKey: '' }, { partial: true }), { musicKey: '' });
});

test('accepts up to 6 distinct gallery photos', () => {
    const paths = Array.from({ length: 6 }, (_, index) => `creator-id/photo-${index}.jpg`);
    assert.equal(validateExperienceDraft({ galleryImagePaths: paths }, { partial: true }), null);
    assert.deepEqual(toExperienceDraftData({ galleryImagePaths: paths }, { partial: true }), { galleryImagePaths: paths });
    assert.match(validateExperienceDraft({ galleryImagePaths: [...paths, 'creator-id/photo-7.jpg'] }, { partial: true }), /no more than 6/);
    assert.match(validateExperienceDraft({ galleryImagePaths: ['a.jpg', 'a.jpg'] }, { partial: true }), /only be added once/);
    assert.match(validateExperienceDraft({ galleryImagePaths: 'a.jpg' }, { partial: true }), /must be a list/);
    assert.match(validateExperienceDraft({ galleryImagePaths: [42] }, { partial: true }), /saved image/);
});

test('rejects unsupported values, unknown fields, and oversized text', () => {
    assert.match(validateExperienceDraft({ occasion: 'graduation' }, { partial: true }), /supported occasion/i);
    assert.match(validateExperienceDraft({
        templateKey: 'unknown-template',
    }, { partial: true }), /supported templateKey/i);
    assert.match(validateExperienceDraft({ unexpected: 'value' }, { partial: true }), /cannot be updated/i);
    assert.match(validateExperienceDraft({ heartfeltMessage: 'x'.repeat(10001) }, { partial: true }), /10000 characters/i);
    assert.match(validateExperienceDraft({ heroImagePath: 'x'.repeat(256) }, { partial: true }), /255 characters/i);
});

test('requires a provider and validates any legacy stored mobile-money number', () => {
    const input = {
        creatorName: 'Alex',
        recipientName: 'Sam',
        occasion: 'birthday',
        templateKey: 'birthday-template-1',
        heartfeltMessage: 'Happy birthday!',
        paymentProvider: 'momo',
    };

    assert.match(validateExperienceDraft({ ...input, paymentProvider: '' }), /paymentProvider is required/i);
    assert.equal(validateExperienceDraft(input), null);
    assert.match(validateExperienceDraft({ ...input, paymentPhone: '12345' }), /valid Ghana mobile number/i);
    assert.equal(validateExperienceDraft({ ...input, paymentPhone: '0241234567' }), null);
});

test('supports partial updates but rejects empty patches', () => {
    assert.equal(validateExperienceDraft({ quoteText: 'A favorite quote' }, { partial: true }), null);
    assert.match(validateExperienceDraft({}, { partial: true }), /at least one/i);
    assert.deepEqual(toExperienceDraftData({ quoteText: 'A favorite quote' }, { partial: true }), {
        quoteText: 'A favorite quote',
    });
});

test('accepts every birthday template key', () => {
    for (const templateKey of ['birthday-template-1', 'birthday-elegant', 'birthday-romantic', 'birthday-memory-book']) {
        assert.equal(validateExperienceDraft({ templateKey }, { partial: true }), null, templateKey);
    }
});

test('accepts Christmas with its own templates and rejects mismatched pairs', () => {
    const christmas = {
        creatorName: 'Kojo',
        recipientName: 'Ama',
        occasion: 'Christmas',
        templateKey: 'christmas-eve',
        heartfeltMessage: 'Merry Christmas!',
        paymentProvider: 'card',
    };
    assert.equal(validateExperienceDraft(christmas), null);
    assert.equal(validateExperienceDraft({ ...christmas, templateKey: 'christmas-paper-winter' }), null);
        assert.match(
        validateExperienceDraft({ ...christmas, templateKey: 'birthday-elegant' }),
        /template for this occasion/i
    );
    assert.match(
        validateExperienceDraft({ ...christmas, occasion: 'birthday', templateKey: 'christmas-eve' }),
        /template for this occasion/i
    );
    // Christmas has no music track yet, so music can only be off.
    assert.match(validateExperienceDraft({ musicKey: 'christmas' }, { partial: true }), /supported musicKey/i);
    assert.equal(toExperienceDraftData(christmas).occasion, 'christmas');
});

test('accepts an anniversary with its own templates and a together-since date', () => {
    const anniversary = {
        creatorName: 'Kojo',
        recipientName: 'Ama',
        occasion: 'Anniversary',
        templateKey: 'anniversary-rewind',
        togetherSince: '2021-02-14',
        heartfeltMessage: 'Five years, and counting.',
        paymentProvider: 'card',
    };
    assert.equal(validateExperienceDraft(anniversary), null);
    for (const templateKey of ['anniversary-stars', 'anniversary-two-lines']) {
        assert.equal(validateExperienceDraft({ ...anniversary, templateKey }), null, templateKey);
    }
    assert.match(
        validateExperienceDraft({ ...anniversary, templateKey: 'christmas-eve' }),
        /template for this occasion/i
    );
    const data = toExperienceDraftData(anniversary);
    assert.equal(data.occasion, 'anniversary');
    assert.equal(data.togetherSince.toISOString(), '2021-02-14T00:00:00.000Z');
});

test('togetherSince must be a real, past date; empty clears it', () => {
    const check = (togetherSince) => validateExperienceDraft({ togetherSince }, { partial: true });
    assert.equal(check(''), null);
    assert.equal(check('2020-02-29'), null);
    assert.match(check('14/02/2021'), /YYYY-MM-DD/);
    assert.match(check('2021-02-30'), /real date/);
    assert.match(check('1899-12-31'), /1900/);
    // Two years out: next 1 January is already "today" in UTC+14 from 10:00 UTC on 31 December.
    const future = `${new Date().getUTCFullYear() + 2}-01-01`;
    assert.match(check(future), /future/);
    assert.match(check(20210214), /must be a string/);
    assert.equal(toExperienceDraftData({ togetherSince: '' }, { partial: true }).togetherSince, null);
});
