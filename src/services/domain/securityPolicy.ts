import crypto from 'crypto';

export interface CsrfCheckInput {
  method: string;
  hasBearerAuth: boolean;
  hasSessionCookie: boolean;
  originHeader?: string;
  refererHeader?: string;
  hostHeader?: string;
  requestedWithHeader?: string;
  allowedAppUrl?: string;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function extractHostFromUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Protects cookie-authenticated mutating API endpoints against cross-site request forgery
 * while remaining compatible with Bearer API clients and iframe-hosted previews.
 */
export function shouldAllowCsrfMutation(input: CsrfCheckInput): {
  allowed: boolean;
  reason?: string;
} {
  const method = String(input.method || 'GET').toUpperCase();
  if (SAFE_METHODS.has(method)) {
    return { allowed: true };
  }

  // Bearer token authentication is not sent automatically by browsers on cross-site requests
  if (input.hasBearerAuth) {
    return { allowed: true };
  }

  // Unauthenticated endpoints (e.g., login/register) do not rely on ambient session cookies
  if (!input.hasSessionCookie) {
    return { allowed: true };
  }

  // Non-simple custom header (cannot be forged by cross-origin HTML forms or simple fetches)
  const reqWith = String(input.requestedWithHeader || '').trim().toLowerCase();
  if (reqWith === 'xmlhttprequest' || reqWith === 'faheem-app') {
    return { allowed: true };
  }

  const allowedHosts = new Set<string>();
  if (input.hostHeader) {
    allowedHosts.add(String(input.hostHeader).trim().toLowerCase());
  }
  const appHost = extractHostFromUrl(input.allowedAppUrl);
  if (appHost) {
    allowedHosts.add(appHost);
  }

  const originHost = extractHostFromUrl(input.originHeader);
  if (originHost && allowedHosts.has(originHost)) {
    return { allowed: true };
  }

  const refererHost = extractHostFromUrl(input.refererHeader);
  if (!originHost && refererHost && allowedHosts.has(refererHost)) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: 'تم رفض الطلب لحماية الجلسة من الطلبات الخارجية غير المصرح بها.',
  };
}

/**
 * Strips secrets, API keys, session tokens, and password fields from error/log strings.
 */
export function sanitizeLogMessage(raw: unknown): string {
  const text =
    raw instanceof Error
      ? `${raw.name}: ${raw.message}`
      : typeof raw === 'string'
        ? raw
        : String(raw ?? '');

  return text
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_API_KEY]')
    .replace(/faheem_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED_SESSION_TOKEN]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/re_[A-Za-z0-9_]{12,}/g, '[REDACTED_EMAIL_KEY]')
    .replace(/"(password|passwordHash|accessPinHash|secret|token|apiKey)"\s*:\s*"[^"]*"/gi, '"$1":"[REDACTED]"')
    .slice(0, 600);
}

export interface BackupSnapshotEnvelope {
  schemaVersion: number;
  service: string;
  generatedAt: string;
  counts: Record<string, number>;
  data: Record<string, unknown[]>;
  sha256: string;
}

const FORBIDDEN_BACKUP_KEYS = new Set([
  'passwordHash',
  'password_hash',
  'accessPinHash',
  'access_pin_hash',
  'password',
]);

export function containsSensitiveCredentialKey(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || value === undefined) return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsSensitiveCredentialKey(item, depth + 1));
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_BACKUP_KEYS.has(k)) {
        return true;
      }
      if (containsSensitiveCredentialKey(v, depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

export function computeBackupChecksum(data: Record<string, unknown[]>): string {
  const sortedKeys = Object.keys(data).sort();
  const canonical: Record<string, unknown[]> = {};
  for (const k of sortedKeys) {
    canonical[k] = data[k];
  }
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonical))
    .digest('hex');
}

export function verifyBackupSnapshotIntegrity(snapshot: unknown): {
  valid: boolean;
  error?: string;
  tableCounts?: Record<string, number>;
  checksumMatches?: boolean;
  containsSensitiveCredentials?: boolean;
} {
  if (!snapshot || typeof snapshot !== 'object') {
    return { valid: false, error: 'صيغة ملف النسخة الاحتياطية غير صالحة.' };
  }
  const env = snapshot as Partial<BackupSnapshotEnvelope>;
  if (env.schemaVersion !== 1 || env.service !== 'FAHEEM AI' || !env.data || typeof env.data !== 'object') {
    return { valid: false, error: 'ملف النسخة الاحتياطية لا يطابق هيكل منصة فَهيم المعتمد.' };
  }
  if (typeof env.sha256 !== 'string' || env.sha256.length !== 64) {
    return { valid: false, error: 'توقيع السلامة (SHA-256) مفقود أو غير صالح.' };
  }

  const dataRecord = env.data as Record<string, unknown[]>;
  for (const [table, rows] of Object.entries(dataRecord)) {
    if (!Array.isArray(rows)) {
      return { valid: false, error: `بيانات الجدول "${table}" ليست مصفوفة صالحة.` };
    }
  }

  const hasSecrets = containsSensitiveCredentialKey(dataRecord);
  if (hasSecrets) {
    return {
      valid: false,
      containsSensitiveCredentials: true,
      error: 'تم رفض التحقق: تحتوي النسخة الاحتياطية على حقول كلمات مرور أو رموز حساسة.',
    };
  }

  const computed = computeBackupChecksum(dataRecord);
  const checksumMatches = computed === env.sha256;
  const tableCounts: Record<string, number> = {};
  for (const [k, rows] of Object.entries(dataRecord)) {
    tableCounts[k] = rows.length;
  }

  if (!checksumMatches) {
    return {
      valid: false,
      checksumMatches: false,
      containsSensitiveCredentials: false,
      tableCounts,
      error: 'توقيع السلامة لا يطابق محتوى النسخة الاحتياطية (قد يكون الملف معدّلاً أو تالفاً).',
    };
  }

  return {
    valid: true,
    checksumMatches: true,
    containsSensitiveCredentials: false,
    tableCounts,
  };
}
