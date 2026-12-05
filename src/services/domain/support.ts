import type { UserRole } from './access.ts';

export function validateAndNormalizePhone(raw: unknown): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) {
    return {
      valid: false,
      normalized: '',
      error: 'يرجى إدخال رقم هاتف ولي الأمر.',
    };
  }
  if (!/^[+\d\s()-]{8,22}$/.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      error: 'صيغة رقم الهاتف غير صحيحة. مثال: 0501234567 أو +966501234567.',
    };
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    return {
      valid: false,
      normalized: '',
      error: 'يجب أن يحتوي رقم الهاتف على 8 إلى 15 رقماً.',
    };
  }
  return { valid: true, normalized: trimmed };
}

export function canAccessSupportThread(params: {
  actorRoles: UserRole[];
  actorGuardianId: number | null;
  threadGuardianId: number;
}): boolean {
  const { actorRoles, actorGuardianId, threadGuardianId } = params;
  if (actorRoles.includes('admin') || actorRoles.includes('content_manager')) {
    return true;
  }
  if (actorRoles.includes('guardian') && actorGuardianId !== null) {
    return actorGuardianId === threadGuardianId;
  }
  return false;
}

export function formatEmailFromHeader(rawFrom: string): string {
  const cleaned = rawFrom.trim();
  if (!cleaned) return 'FAHEEM AI <noreply@faheem.local>';
  return cleaned.includes('<') ? cleaned : `FAHEEM AI <${cleaned}>`;
}

export function sanitizeEnvSecret(raw: string | undefined | null): string {
  if (!raw) return '';
  let val = String(raw).trim();
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1).trim();
  }
  if (!val) return '';
  if (/^(MY_|YOUR_|CHANGE_ME|REPLACE_|EXAMPLE)/i.test(val)) {
    return '';
  }
  return val;
}

export interface MailConfigResolution {
  resendConfigured: boolean;
  smtpConfigured: boolean;
  emailConfigured: boolean;
  activeProvider: 'resend' | 'smtp' | 'none';
  resendApiKey: string;
  resendFrom: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  smtpFrom: string;
}

export function resolveMailConfig(
  env: Record<string, string | undefined>
): MailConfigResolution {
  const resendApiKey = sanitizeEnvSecret(env.RESEND_API_KEY);
  const resendFromRaw = sanitizeEnvSecret(env.RESEND_FROM);
  const smtpHost = sanitizeEnvSecret(env.SMTP_HOST);
  const smtpPortRaw = Number(sanitizeEnvSecret(env.SMTP_PORT) || 587);
  const smtpPort = Number.isFinite(smtpPortRaw) && smtpPortRaw > 0 ? smtpPortRaw : 587;
  const smtpUser = sanitizeEnvSecret(env.SMTP_USER);
  const smtpPass = sanitizeEnvSecret(env.SMTP_PASS);
  const smtpFromRaw = sanitizeEnvSecret(env.SMTP_FROM);

  const resendConfigured = Boolean(resendApiKey);
  const smtpConfigured = Boolean(smtpHost && smtpUser && smtpPass);
  const emailConfigured = resendConfigured || smtpConfigured;
  const activeProvider: 'resend' | 'smtp' | 'none' = resendConfigured
    ? 'resend'
    : smtpConfigured
      ? 'smtp'
      : 'none';

  return {
    resendConfigured,
    smtpConfigured,
    emailConfigured,
    activeProvider,
    resendApiKey,
    resendFrom: formatEmailFromHeader(resendFromRaw || 'onboarding@resend.dev'),
    smtpHost,
    smtpPort,
    smtpSecure: smtpPort === 465,
    smtpUser,
    smtpPass,
    smtpFrom: formatEmailFromHeader(smtpFromRaw || smtpUser || 'noreply@faheem.local'),
  };
}

