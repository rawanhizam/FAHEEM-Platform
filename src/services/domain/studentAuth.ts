import { normalizeArabicText, toWesternDigits } from './arabicText.ts';

export interface StudentLoginCandidate {
  userId: number;
  studentProfileId: number;
  uid: string;
  email: string;
  username?: string | null;
  displayName: string;
  studentDisplayName: string;
  passwordHash: string | null;
  accessPinHash: string | null;
  isActive: boolean;
  studentStatus: string | null;
}

export type StudentCandidateSelectionResult =
  | { status: 'matched'; candidate: StudentLoginCandidate }
  | { status: 'ambiguous' }
  | { status: 'invalid' };

export type ValidationResult<T = string> =
  | { valid: true; value: T }
  | { valid: false; error: string };

const MAX_LOGIN_FAILURES = 15;
const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MIN_STUDENT_PASSWORD_LENGTH = 6;
const MAX_STUDENT_PASSWORD_LENGTH = 128;

export function looksLikeEmailIdentifier(rawIdentifier: string): boolean {
  const trimmed = String(rawIdentifier || '').trim();
  return trimmed.includes('@');
}

export function normalizeLoginIdentifier(rawIdentifier: string): string {
  return String(rawIdentifier || '').trim();
}

/**
 * Validates that a newly registered student name is a full quadruple name
 * (الاسم الرباعي للطالب — at least 4 meaningful name parts).
 */
export function validateQuadrupleStudentName(rawName: string): ValidationResult<string> {
  const collapsed = String(rawName || '')
    .trim()
    .replace(/\s+/g, ' ');

  if (!collapsed) {
    return { valid: false, error: 'يرجى إدخال الاسم الرباعي للطالب.' };
  }
  if (collapsed.length > 120) {
    return { valid: false, error: 'الاسم الرباعي للطالب طويل جداً (الحد الأقصى 120 حرفاً).' };
  }

  const parts = collapsed.split(' ').filter(Boolean);
  if (parts.length < 4) {
    return {
      valid: false,
      error: 'يرجى إدخال الاسم الرباعي للطالب كاملاً (أربعة أسماء على الأقل).',
    };
  }

  const invalidPart = parts.find((part) => (part.match(/\p{L}/gu) || []).length < 2);
  if (invalidPart) {
    return {
      valid: false,
      error: 'يجب أن يحتوي كل جزء من الاسم الرباعي على حرفين على الأقل.',
    };
  }

  return { valid: true, value: collapsed };
}

/**
 * Validates and normalizes a unique student login username.
 * Supports Latin/Arabic letters, digits, dots, underscores, and hyphens (3–40 chars),
 * with Arabic-Indic digits normalized to Western digits and case-folded to lowercase.
 */
export function validateAndNormalizeUsername(rawUsername: string): ValidationResult<string> {
  const normalized = toWesternDigits(String(rawUsername || ''))
    .trim()
    .toLowerCase();

  if (!normalized) {
    return { valid: false, error: 'يرجى إدخال اسم المستخدم للطالب.' };
  }
  if (normalized.includes('@')) {
    return {
      valid: false,
      error: 'اسم المستخدم لا يجب أن يحتوي على الرمز @ (يُستخدم اسم مستخدم مستقل وليس بريداً إلكترونياً).',
    };
  }
  if (/\s/.test(normalized)) {
    return { valid: false, error: 'اسم المستخدم لا يجب أن يحتوي على مسافات.' };
  }
  if (normalized.length < 3 || normalized.length > 40) {
    return {
      valid: false,
      error: 'يجب أن يتراوح طول اسم المستخدم بين 3 و40 حرفاً.',
    };
  }
  if (!/^[\p{L}\p{N}._-]{3,40}$/u.test(normalized) || !/[\p{L}\p{N}]/u.test(normalized)) {
    return {
      valid: false,
      error: 'يُسمح في اسم المستخدم بالأحرف والأرقام والنقطة والشرطة السفلية (_) والشرطة (-) فقط.',
    };
  }

  return { valid: true, value: normalized };
}

/**
 * Validates password strength and confirmation match when a guardian creates
 * or configures an independent student account.
 */
export function validateStudentPasswordCreation(
  rawPassword: string,
  rawConfirmPassword: string
): ValidationResult<string> {
  const password = String(rawPassword ?? '');
  const confirmPassword = String(rawConfirmPassword ?? '');

  if (!password || !password.trim()) {
    return { valid: false, error: 'يرجى إدخال كلمة المرور للطالب.' };
  }
  if (password.length < MIN_STUDENT_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `يجب أن تتكون كلمة المرور من ${MIN_STUDENT_PASSWORD_LENGTH} أحرف أو أرقام على الأقل.`,
    };
  }
  if (password.length > MAX_STUDENT_PASSWORD_LENGTH) {
    return { valid: false, error: 'كلمة المرور طويلة جداً.' };
  }
  if (!confirmPassword) {
    return { valid: false, error: 'يرجى تأكيد كلمة المرور.' };
  }
  if (password !== confirmPassword) {
    return { valid: false, error: 'كلمة المرور وتأكيد كلمة المرور غير متطابقتين.' };
  }

  return { valid: true, value: password };
}

function extractLocalPart(email: string): string {
  const idx = email.indexOf('@');
  return idx > 0 ? email.slice(0, idx).toLowerCase() : email.toLowerCase();
}

/**
 * Matches active student accounts against the username/name/uid/email entered by a student
 * on the main login page. Prioritizes dedicated unique `username` first, while preserving
 * backward-compatible login for all existing guardian-created student accounts.
 */
export function matchStudentLoginCandidates(
  candidates: readonly StudentLoginCandidate[],
  rawIdentifier: string
): StudentLoginCandidate[] {
  const trimmed = normalizeLoginIdentifier(rawIdentifier);
  if (!trimmed) return [];

  const activeCandidates = candidates.filter(
    (c) => c.isActive && c.studentStatus !== 'inactive'
  );
  if (activeCandidates.length === 0) return [];

  const lower = trimmed.toLowerCase();
  const lowerWestern = toWesternDigits(trimmed).toLowerCase();

  if (looksLikeEmailIdentifier(trimmed)) {
    return activeCandidates.filter((c) => c.email.trim().toLowerCase() === lower);
  }

  // Priority 0: Exact match on dedicated unique student username
  const usernameMatches = activeCandidates.filter((c) => {
    if (!c.username) return false;
    const u = toWesternDigits(c.username).trim().toLowerCase();
    return u === lower || u === lowerWestern;
  });
  if (usernameMatches.length > 0) {
    return usernameMatches;
  }

  // Priority 1: Exact case-insensitive match on student display name, user display name, uid, or local part
  const exactMatches = activeCandidates.filter((c) => {
    const spName = c.studentDisplayName.trim().toLowerCase();
    const uName = c.displayName.trim().toLowerCase();
    const uidLower = c.uid.trim().toLowerCase();
    const localPart = extractLocalPart(c.email.trim());
    return (
      spName === lower ||
      spName === lowerWestern ||
      uName === lower ||
      uName === lowerWestern ||
      uidLower === lower ||
      localPart === lower
    );
  });

  if (exactMatches.length > 0) {
    return exactMatches;
  }

  // Priority 2: Normalized Arabic match (handles extra spaces, hamza variants أ/إ/آ, ة/ه, ى/ي, Arabic digits)
  const normInput = normalizeArabicText(trimmed);
  if (!normInput) return [];

  return activeCandidates.filter((c) => {
    const spNorm = normalizeArabicText(c.studentDisplayName);
    const uNorm = normalizeArabicText(c.displayName);
    return spNorm === normInput || uNorm === normInput;
  });
}

/**
 * Builds the ordered list of secret values to verify (exact password first, plus Western-digit
 * equivalent only if the student typed Arabic-Indic numerals on a mobile keyboard).
 */
export function buildPasswordVerificationVariants(rawPassword: string): string[] {
  const exact = String(rawPassword ?? '');
  if (!exact) return [];
  const western = toWesternDigits(exact);
  if (western !== exact) {
    return [exact, western];
  }
  return [exact];
}

/**
 * Evaluates all matched student candidates using the provided timing-safe verifier.
 * Guarantees we never log into an ambiguous account if two legacy students share the exact
 * same name and exact same password.
 */
export function selectVerifiedStudentCandidate(
  candidates: readonly StudentLoginCandidate[],
  verifyCandidate: (candidate: StudentLoginCandidate) => boolean
): StudentCandidateSelectionResult {
  const verified: StudentLoginCandidate[] = [];
  for (const candidate of candidates) {
    if (!candidate.isActive || candidate.studentStatus === 'inactive') continue;
    if (verifyCandidate(candidate)) {
      verified.push(candidate);
    }
  }

  if (verified.length === 1) {
    return { status: 'matched', candidate: verified[0] };
  }
  if (verified.length > 1) {
    return { status: 'ambiguous' };
  }
  return { status: 'invalid' };
}

export interface LoginRateLimitEntry {
  failures: number[];
}

export class LoginRateLimiter {
  private readonly store = new Map<string, LoginRateLimitEntry>();

  isBlocked(key: string, nowMs = Date.now()): boolean {
    const entry = this.store.get(key);
    if (!entry) return false;
    entry.failures = entry.failures.filter((ts) => nowMs - ts < LOGIN_FAILURE_WINDOW_MS);
    if (entry.failures.length === 0) {
      this.store.delete(key);
      return false;
    }
    return entry.failures.length >= MAX_LOGIN_FAILURES;
  }

  recordFailure(key: string, nowMs = Date.now()): void {
    const existing = this.store.get(key);
    const recent = (existing?.failures || []).filter(
      (ts) => nowMs - ts < LOGIN_FAILURE_WINDOW_MS
    );
    recent.push(nowMs);
    this.store.set(key, { failures: recent });
  }

  clear(key: string): void {
    this.store.delete(key);
  }
}
