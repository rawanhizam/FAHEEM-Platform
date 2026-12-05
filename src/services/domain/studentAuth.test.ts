import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPasswordVerificationVariants,
  LoginRateLimiter,
  looksLikeEmailIdentifier,
  matchStudentLoginCandidates,
  selectVerifiedStudentCandidate,
  validateAndNormalizeUsername,
  validateQuadrupleStudentName,
  validateStudentPasswordCreation,
  type StudentLoginCandidate,
} from './studentAuth.ts';

const SAMPLE_STUDENTS: StudentLoginCandidate[] = [
  {
    userId: 20,
    studentProfileId: 8,
    uid: 'student_1795820843543_3a7m9b',
    email: 'student_1795820843543_3a7m9b@student.faheem.local',
    username: null,
    displayName: 'محمد',
    studentDisplayName: 'محمد',
    passwordHash: null,
    accessPinHash: 'pin-hash-mohammed',
    isActive: true,
    studentStatus: 'active',
  },
  {
    userId: 37,
    studentProfileId: 17,
    uid: 'student_1795867981316_tmmjyd',
    email: 'student_1795867981316_tmmjyd@student.faheem.local',
    username: 'yassin_2026',
    displayName: 'ياسين أحمد علي السالم',
    studentDisplayName: 'ياسين أحمد علي السالم',
    passwordHash: 'pw-hash-yassin',
    accessPinHash: null,
    isActive: true,
    studentStatus: 'active',
  },
  {
    userId: 41,
    studentProfileId: 22,
    uid: 'student_duplicate_mohammed',
    email: 'student_duplicate_mohammed@student.faheem.local',
    username: null,
    displayName: 'محمد',
    studentDisplayName: 'محمد',
    passwordHash: null,
    accessPinHash: 'pin-hash-mohammed-2',
    isActive: true,
    studentStatus: 'active',
  },
  {
    userId: 50,
    studentProfileId: 30,
    uid: 'student_disabled',
    email: 'student_disabled@student.faheem.local',
    username: 'disabled_student',
    displayName: 'أحمد علي سالم الحربي',
    studentDisplayName: 'أحمد علي سالم الحربي',
    passwordHash: 'pw-hash-disabled',
    accessPinHash: null,
    isActive: false,
    studentStatus: 'active',
  },
];

test('validateQuadrupleStudentName requires at least 4 valid name parts and collapses whitespace', () => {
  assert.equal(validateQuadrupleStudentName('').valid, false);
  assert.equal(validateQuadrupleStudentName('أحمد').valid, false);
  assert.equal(validateQuadrupleStudentName('أحمد محمد').valid, false);
  assert.equal(validateQuadrupleStudentName('أحمد محمد علي').valid, false);
  assert.equal(validateQuadrupleStudentName('أحمد م علي السالم').valid, false);

  const validAr = validateQuadrupleStudentName('  أحمد   محمد  علي   السالم  ');
  assert.equal(validAr.valid, true);
  if (validAr.valid) {
    assert.equal(validAr.value, 'أحمد محمد علي السالم');
  }

  // Short valid 2-letter Arabic parts like طه / آل / بن pass
  const validShortPart = validateQuadrupleStudentName('طه بن علي آل سعود');
  assert.equal(validShortPart.valid, true);
});

test('validateAndNormalizeUsername enforces format, uniqueness normalization, and blocks spaces/@', () => {
  assert.equal(validateAndNormalizeUsername('').valid, false);
  assert.equal(validateAndNormalizeUsername('ab').valid, false);
  assert.equal(validateAndNormalizeUsername('ali@example.com').valid, false);
  assert.equal(validateAndNormalizeUsername('ali mohammed').valid, false);
  assert.equal(validateAndNormalizeUsername('___').valid, false);

  const en = validateAndNormalizeUsername('  Yassin_2026  ');
  assert.equal(en.valid, true);
  if (en.valid) assert.equal(en.value, 'yassin_2026');

  const arDigits = validateAndNormalizeUsername('أحمد_٢٠٢٦');
  assert.equal(arDigits.valid, true);
  if (arDigits.valid) assert.equal(arDigits.value, 'أحمد_2026');
});

test('validateStudentPasswordCreation checks min length and exact confirmation match', () => {
  assert.equal(validateStudentPasswordCreation('', '').valid, false);
  assert.equal(validateStudentPasswordCreation('12345', '12345').valid, false);
  assert.equal(validateStudentPasswordCreation('secret123', 'secret124').valid, false);
  assert.equal(validateStudentPasswordCreation('secret123', '').valid, false);

  const ok = validateStudentPasswordCreation('Faheem@2026', 'Faheem@2026');
  assert.equal(ok.valid, true);
  if (ok.valid) assert.equal(ok.value, 'Faheem@2026');
});

test('matchStudentLoginCandidates prioritizes unique username while preserving legacy student login', () => {
  assert.equal(looksLikeEmailIdentifier('user@example.com'), true);
  assert.equal(looksLikeEmailIdentifier('yassin_2026'), false);

  // Priority 0: unique username (case-insensitive & Arabic-Indic digits)
  const byUsername = matchStudentLoginCandidates(SAMPLE_STUDENTS, 'YASSIN_2026');
  assert.equal(byUsername.length, 1);
  assert.equal(byUsername[0].studentProfileId, 17);

  const byArabicDigitsUsername = matchStudentLoginCandidates(SAMPLE_STUDENTS, 'yassin_٢٠٢٦');
  assert.equal(byArabicDigitsUsername.length, 1);
  assert.equal(byArabicDigitsUsername[0].studentProfileId, 17);

  // Legacy student without username still matches by displayName or uid
  const byUid = matchStudentLoginCandidates(SAMPLE_STUDENTS, 'student_1795820843543_3a7m9b');
  assert.equal(byUid.length, 1);
  assert.equal(byUid[0].userId, 20);

  // Disabled users are never matched
  assert.equal(matchStudentLoginCandidates(SAMPLE_STUDENTS, 'disabled_student').length, 0);
});

test('selectVerifiedStudentCandidate disambiguates duplicate legacy names via password and blocks ambiguous collisions', () => {
  const mohammeds = matchStudentLoginCandidates(SAMPLE_STUDENTS, 'محمد');
  assert.equal(mohammeds.length, 2);

  const matchedFirst = selectVerifiedStudentCandidate(
    mohammeds,
    (c) => c.accessPinHash === 'pin-hash-mohammed'
  );
  assert.equal(matchedFirst.status, 'matched');
  if (matchedFirst.status === 'matched') {
    assert.equal(matchedFirst.candidate.studentProfileId, 8);
  }

  assert.equal(selectVerifiedStudentCandidate(mohammeds, () => false).status, 'invalid');
  assert.equal(selectVerifiedStudentCandidate(mohammeds, () => true).status, 'ambiguous');
});

test('buildPasswordVerificationVariants handles exact secret and Arabic-Indic mobile numeral fallback', () => {
  assert.deepEqual(buildPasswordVerificationVariants('1234'), ['1234']);
  assert.deepEqual(buildPasswordVerificationVariants('١٢٣٤'), ['١٢٣٤', '1234']);
  assert.deepEqual(buildPasswordVerificationVariants(''), []);
});

test('LoginRateLimiter blocks brute force after 15 failures and resets after clear or window expiry', () => {
  const limiter = new LoginRateLimiter();
  const key = '127.0.0.1:محمد';
  const t0 = 1_700_000_000_000;

  for (let i = 0; i < 14; i++) {
    limiter.recordFailure(key, t0 + i * 100);
    assert.equal(limiter.isBlocked(key, t0 + i * 100), false);
  }

  limiter.recordFailure(key, t0 + 2000);
  assert.equal(limiter.isBlocked(key, t0 + 2001), true);
  assert.equal(limiter.isBlocked(key, t0 + 16 * 60 * 1000), false);

  for (let i = 0; i < 15; i++) limiter.recordFailure(key, t0 + 20 * 60 * 1000);
  assert.equal(limiter.isBlocked(key, t0 + 20 * 60 * 1000), true);
  limiter.clear(key);
  assert.equal(limiter.isBlocked(key, t0 + 20 * 60 * 1000), false);
});
