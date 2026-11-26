import test from 'node:test';
import assert from 'node:assert/strict';
import {
    normalizeEmail,
    validateEmail,
    validatePassword,
    validateRegistration,
} from './authValidation.js';

test('normalizes email addresses before account lookup', () => {
    assert.equal(normalizeEmail('  CREATOR@Example.com '), 'creator@example.com');
    assert.equal(validateEmail('Creator@example.com'), true);
    assert.equal(validateEmail('not-an-email'), false);
});

test('enforces a usable bcrypt-compatible password length', () => {
    assert.equal(validatePassword('12345678'), true);
    assert.equal(validatePassword('1234567'), false);
    assert.equal(validatePassword('long-enough-password'), true);
    assert.equal(validatePassword('short'), false);
    assert.equal(validatePassword('é'.repeat(36)), true);
    assert.equal(validatePassword('é'.repeat(37)), false);
});

test('rejects malformed or incomplete registration payloads', () => {
    assert.match(validateRegistration(null), /full name/i);
    assert.match(validateRegistration({ fullName: 'A', email: 'a@example.com', password: 'long-enough-password' }), /full name/i);
    assert.equal(validateRegistration({
        fullName: 'Creator Name',
        email: 'CREATOR@example.com',
        password: '12345678',
    }), null);
    assert.match(validateRegistration({
        fullName: 'Creator Name',
        email: 'creator@example.com',
        password: '1234567',
    }), /at least 8 characters/i);
});
