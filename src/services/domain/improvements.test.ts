import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeUserErrorMessage,
  isSessionExpiredStatus,
} from './errorHandling.ts';
import {
  normalizeThemeMode,
  resolveEffectiveTheme,
  resolveShareAppUrl,
  validatePasswordConfirmation,
} from './preferences.ts';
import { resolveInitialEntryScreen } from './entryFlow.ts';
import { canAccessStudentRecord } from './access.ts';

test('sanitizeUserErrorMessage blocks raw HTML, SQL, stack traces, and technical English errors', () => {
  const htmlErr = sanitizeUserErrorMessage('<!DOCTYPE html><html><body>502 Bad Gateway</body></html>', 502);
  assert.doesNotMatch(htmlErr, /<html|Bad Gateway/i);
  assert.match(htmlErr, /[\u0600-\u06FF]/);

  const sqlErr = sanitizeUserErrorMessage('error: column "foo" does not exist in SELECT * FROM users', 500);
  assert.doesNotMatch(sqlErr, /SELECT|column/i);
  assert.match(sqlErr, /[\u0600-\u06FF]/);

  const stackErr = sanitizeUserErrorMessage('TypeError: Cannot read properties of undefined\n    at Object.run (server.ts:42:10)', 500);
  assert.doesNotMatch(stackErr, /TypeError|server\.ts/i);

  const arabicBusinessErr = sanitizeUserErrorMessage('بيانات الدخول غير صحيحة.', 401);
  assert.equal(arabicBusinessErr, 'بيانات الدخول غير صحيحة.');

  assert.equal(isSessionExpiredStatus(401), true);
  assert.equal(isSessionExpiredStatus(403), false);
});

test('theme mode normalization and system preference resolution work accurately', () => {
  assert.equal(normalizeThemeMode('dark'), 'dark');
  assert.equal(normalizeThemeMode('light'), 'light');
  assert.equal(normalizeThemeMode('system'), 'system');
  assert.equal(normalizeThemeMode('invalid-theme'), 'system');

  assert.equal(resolveEffectiveTheme('dark', false), 'dark');
  assert.equal(resolveEffectiveTheme('light', true), 'light');
  assert.equal(resolveEffectiveTheme('system', true), 'dark');
  assert.equal(resolveEffectiveTheme('system', false), 'light');
});

test('share app URL prefers real HTTPS production URL over localhost', () => {
  assert.equal(
    resolveShareAppUrl({
      productionUrl: 'https://faheem-prod.run.app/',
      currentOrigin: 'http://localhost:3000',
    }),
    'https://faheem-prod.run.app'
  );
  assert.equal(
    resolveShareAppUrl({
      productionUrl: 'http://localhost:3000',
      currentOrigin: 'https://ais-pre-example.run.app/',
    }),
    'https://ais-pre-example.run.app'
  );
});

test('password confirmation validation rejects short or mismatched passwords with Arabic errors', () => {
  assert.equal(validatePasswordConfirmation('12345', '12345').valid, false);
  const mismatch = validatePasswordConfirmation('Secret123', 'Secret124');
  assert.equal(mismatch.valid, false);
  assert.match(mismatch.error || '', /غير متطابقتين/);
  assert.equal(validatePasswordConfirmation('Secret123', 'Secret123').valid, true);
});

test('email verification link token always routes directly to verify_email screen', () => {
  assert.equal(
    resolveInitialEntryScreen({
      onboardingCompleted: false,
      verifyEmailToken: 'abc123token',
    }),
    'verify_email'
  );
  assert.equal(
    resolveInitialEntryScreen({
      onboardingCompleted: true,
      verifyEmailToken: 'abc123token',
    }),
    'verify_email'
  );
});

test('student profile authorization strictly isolates students from other students', () => {
  // Student 10 accessing own profile -> allowed
  assert.equal(
    canAccessStudentRecord({
      actorRoles: ['learner'],
      actorStudentProfileId: 10,
      linkedStudentIds: [],
      targetStudentId: 10,
    }),
    true
  );
  // Student 10 accessing Student 11 -> strictly forbidden
  assert.equal(
    canAccessStudentRecord({
      actorRoles: ['learner'],
      actorStudentProfileId: 10,
      linkedStudentIds: [],
      targetStudentId: 11,
    }),
    false
  );
  // Guardian accessing linked student 10 -> allowed; unlinked student 99 -> forbidden
  assert.equal(
    canAccessStudentRecord({
      actorRoles: ['guardian'],
      actorStudentProfileId: null,
      linkedStudentIds: [10],
      targetStudentId: 10,
    }),
    true
  );
  assert.equal(
    canAccessStudentRecord({
      actorRoles: ['guardian'],
      actorStudentProfileId: null,
      linkedStudentIds: [10],
      targetStudentId: 99,
    }),
    false
  );
});
