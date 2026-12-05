import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  emailOtpTokens,
  emailVerificationTokens,
  guardianProfiles,
  users,
} from '../../db/schema.ts';
import { type MailConfigResolution, resolveMailConfig } from '../domain/support.ts';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function hashVerificationCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim()).digest('hex');
}

export function getMailConfig(): MailConfigResolution {
  return resolveMailConfig(process.env);
}

export function isSmtpConfigured(): boolean {
  return getMailConfig().smtpConfigured;
}

export function isResendConfigured(): boolean {
  return getMailConfig().resendConfigured;
}

export function isEmailDeliveryConfigured(): boolean {
  return getMailConfig().emailConfigured;
}

export function getActiveEmailProvider(): 'resend' | 'smtp' | 'none' {
  return getMailConfig().activeProvider;
}

export function getSafeEmailConfigStatus() {
  const cfg = getMailConfig();
  return {
    emailConfigured: cfg.emailConfigured,
    resendConfigured: cfg.resendConfigured,
    smtpConfigured: cfg.smtpConfigured,
    activeProvider: cfg.activeProvider,
    hasResendFrom: Boolean(process.env.RESEND_FROM?.trim()),
    hasSmtpFrom: Boolean(process.env.SMTP_FROM?.trim()),
    smtpPort: cfg.smtpPort,
  };
}

export async function dispatchTransactionalEmail(params: {
  to: string;
  subject: string;
  html: string;
  text?: string;
}): Promise<{
  sent: boolean;
  provider: 'resend' | 'smtp' | 'none';
  error?: string;
}> {
  const { to, subject, html, text } = params;
  const cfg = getMailConfig();
  const plainText = text || html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const errors: string[] = [];

  if (cfg.resendConfigured) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: cfg.resendFrom,
          to: [to],
          subject,
          html,
          text: plainText,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        return { sent: true, provider: 'resend' };
      }
      const errBody = await res.text().catch(() => '');
      const resendErr = `تعذر الإرسال عبر Resend (${res.status}): ${errBody.slice(0, 180)}`;
      console.warn('[email] Resend delivery failed:', res.status);
      errors.push(resendErr);
      if (!cfg.smtpConfigured) {
        return { sent: false, provider: 'resend', error: resendErr };
      }
    } catch (err: unknown) {
      const resendErr =
        err instanceof Error ? err.message : 'فشل الاتصال بخدمة Resend.';
      console.warn('[email] Resend transport error:', resendErr);
      errors.push(resendErr);
      if (!cfg.smtpConfigured) {
        return { sent: false, provider: 'resend', error: resendErr };
      }
    }
  }

  if (cfg.smtpConfigured) {
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpSecure,
        requireTLS: cfg.smtpPort === 587,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        auth: {
          user: cfg.smtpUser,
          pass: cfg.smtpPass,
        },
      });
      await transporter.sendMail({
        from: cfg.smtpFrom,
        to,
        subject,
        text: plainText,
        html,
      });
      return { sent: true, provider: 'smtp' };
    } catch (err: unknown) {
      const smtpErr =
        err instanceof Error ? err.message : 'فشل إرسال البريد عبر SMTP.';
      console.warn('[email] SMTP delivery failed:', smtpErr);
      errors.push(smtpErr);
      return {
        sent: false,
        provider: 'smtp',
        error: errors.join(' | '),
      };
    }
  }

  return {
    sent: false,
    provider: 'none',
    error:
      'خدمة إرسال البريد غير مهيأة بعد (أضف RESEND_API_KEY أو بيانات SMTP في إعدادات Secrets أو .env). يمكنك تسجيل الدخول بكلمة المرور أو عبر Google.',
  };
}

export async function testEmailDelivery(toEmail: string, appUrl: string) {
  const cfg = getMailConfig();
  if (!cfg.emailConfigured) {
    return {
      sent: false,
      provider: 'none' as const,
      error:
        'لا توجد إعدادات مفعلة لـ Resend أو SMTP في .env أو Secrets.',
      status: getSafeEmailConfigStatus(),
    };
  }

  if (cfg.smtpConfigured && !cfg.resendConfigured) {
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpSecure,
        requireTLS: cfg.smtpPort === 587,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        auth: {
          user: cfg.smtpUser,
          pass: cfg.smtpPass,
        },
      });
      await transporter.verify();
    } catch (err: unknown) {
      return {
        sent: false,
        provider: 'smtp' as const,
        error:
          err instanceof Error
            ? `تعذر التحقق من اتصال خادم SMTP: ${err.message}`
            : 'تعذر التحقق من اتصال خادم SMTP.',
        status: getSafeEmailConfigStatus(),
      };
    }
  }

  const delivery = await dispatchTransactionalEmail({
    to: toEmail,
    subject: 'اختبار خدمة البريد — فَهيم | FAHEEM AI',
    text: `تم التحقق بنجاح من إعدادات إرسال البريد الإلكتروني في منصة فَهيم. رابط المنصة: ${appUrl}`,
    html: `
      <div dir="rtl" style="font-family: Arial, sans-serif; padding: 24px; background: #f6f8fb; color: #0f172a;">
        <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 16px; padding: 24px; border: 1px solid #e2e8f0;">
          <h2 style="color: #0f766e; margin-top: 0;">تم التحقق من خدمة البريد بنجاح</h2>
          <p>إعدادات الإرسال في منصة <strong>فَهيم (FAHEEM AI)</strong> تعمل بشكل سليم لإرسال رموز التحقق وكلمات المرور المؤقتة.</p>
          <p style="font-size: 13px; color: #475569;">رابط المنصة: ${escapeHtml(appUrl)}</p>
        </div>
      </div>
    `,
  });

  return {
    ...delivery,
    status: getSafeEmailConfigStatus(),
  };
}

export async function sendEmailVerificationLink(params: {
  userId: number;
  guardianProfileId?: number | null;
  email: string;
  displayName: string;
  appUrl: string;
}): Promise<{
  emailStatus: 'pending_verification' | 'send_failed';
  message: string;
  smtpConfigured: boolean;
  emailConfigured: boolean;
}> {
  const { userId, guardianProfileId, email, displayName, appUrl } = params;

  // Enforce 60-second cooldown per user on active verification link sends
  const recentTokens = await db
    .select()
    .from(emailVerificationTokens)
    .where(
      and(
        eq(emailVerificationTokens.userId, userId),
        isNull(emailVerificationTokens.usedAt)
      )
    )
    .orderBy(desc(emailVerificationTokens.createdAt))
    .limit(1);

  if (recentTokens[0]) {
    const elapsedMs = Date.now() - new Date(recentTokens[0].createdAt).getTime();
    if (elapsedMs < 60_000) {
      const waitSec = Math.ceil((60_000 - elapsedMs) / 1000);
      throw new Error(`يرجى الانتظار ${waitSec} ثانية قبل إعادة إرسال رابط التوثيق.`);
    }
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashVerificationCode(rawToken);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
  const cleanAppUrl = appUrl.trim().replace(/\/+$/, '');
  const verifyLink = `${cleanAppUrl}/?verifyEmailToken=${encodeURIComponent(rawToken)}`;

  const [insertedToken] = await db
    .insert(emailVerificationTokens)
    .values({
      userId,
      guardianProfileId: guardianProfileId ?? null,
      tokenType: 'link',
      tokenHash,
      expiresAt,
    })
    .returning();

  const delivery = await dispatchTransactionalEmail({
    to: email,
    subject: 'توثيق البريد الإلكتروني — فَهيم | FAHEEM AI',
    text: `مرحباً ${displayName}، اضغط على الرابط التالي لتأكيد بريدك الإلكتروني في منصة فَهيم (صالح لمدة 24 ساعة): ${verifyLink}`,
    html: `
      <div dir="rtl" style="font-family: Cairo, Arial, sans-serif; padding: 24px; background: #f6f8fb; color: #0f172a;">
        <div style="max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 16px; padding: 28px; border: 1px solid #e2e8f0;">
          <h2 style="color: #0f766e; margin-top: 0;">مرحباً ${escapeHtml(displayName)}</h2>
          <p style="line-height: 1.8;">شكراً لانضمامك إلى منصة <strong>فَهيم (FAHEEM AI)</strong>. لتأكيد بريدك الإلكتروني وتفعيل التوثيق الكامل لحسابك، اضغط على الزر أدناه:</p>
          <div style="text-align: center; margin: 28px 0;">
            <a href="${escapeHtml(verifyLink)}" style="display: inline-block; padding: 14px 28px; background: #0f766e; color: #ffffff; text-decoration: none; border-radius: 12px; font-weight: bold; font-size: 15px;">
              تأكيد البريد الإلكتروني
            </a>
          </div>
          <p style="font-size: 12px; color: #475569; line-height: 1.7;">إذا لم يعمل الزر، يمكنك نسخ الرابط التالي ولصقه في المتصفح:</p>
          <p dir="ltr" style="font-size: 12px; color: #0f766e; word-break: break-all; background: #f8fafc; padding: 10px 12px; border-radius: 8px; border: 1px solid #e2e8f0;">
            ${escapeHtml(verifyLink)}
          </p>
          <p style="font-size: 12px; color: #64748b; margin-bottom: 0;">هذا الرابط صالح لمدة 24 ساعة ويُستخدم لمرة واحدة فقط.</p>
        </div>
      </div>
    `,
  });

  if (!delivery.sent) {
    if (insertedToken) {
      await db
        .delete(emailVerificationTokens)
        .where(eq(emailVerificationTokens.id, insertedToken.id));
    }
    const errMsg =
      'تعذر إرسال رابط التوثيق لأن خدمة البريد الإلكتروني غير مهيأة حالياً في إعدادات الخادم. يمكنك المتابعة واستخدام حسابك وإعادة طلب الرابط لاحقاً.';
    if (guardianProfileId) {
      await db
        .update(guardianProfiles)
        .set({
          emailStatus: 'send_failed',
          lastSentAt: new Date(),
          sendError: errMsg,
        })
        .where(eq(guardianProfiles.id, guardianProfileId));
    }

    return {
      emailStatus: 'send_failed',
      message: errMsg,
      smtpConfigured: isSmtpConfigured(),
      emailConfigured: isEmailDeliveryConfigured(),
    };
  }

  if (guardianProfileId) {
    await db
      .update(guardianProfiles)
      .set({
        emailStatus: 'pending_verification',
        lastSentAt: new Date(),
        sendError: null,
      })
      .where(eq(guardianProfiles.id, guardianProfileId));
  }

  return {
    emailStatus: 'pending_verification',
    message: 'تم إرسال رابط تأكيد البريد الإلكتروني بنجاح. افتح بريدك واضغط على الرابط لإكمال التوثيق.',
    smtpConfigured: isSmtpConfigured(),
    emailConfigured: true,
  };
}

export async function verifyEmailVerificationLinkToken(rawToken: string): Promise<{
  ok: boolean;
  status: 'verified' | 'expired' | 'already_used' | 'invalid';
  userId?: number;
  message: string;
}> {
  const clean = rawToken.trim();
  if (!clean || clean.length < 16) {
    return {
      ok: false,
      status: 'invalid',
      message: 'رابط التوثيق غير صالح أو غير مكتمل. يرجى طلب رابط تحقق جديد.',
    };
  }

  const submittedHash = hashVerificationCode(clean);
  const rows = await db
    .select()
    .from(emailVerificationTokens)
    .where(eq(emailVerificationTokens.tokenHash, submittedHash))
    .orderBy(desc(emailVerificationTokens.createdAt))
    .limit(1);

  const tokenRow = rows[0];
  if (!tokenRow) {
    return {
      ok: false,
      status: 'invalid',
      message: 'رابط التوثيق غير صالح أو غير موجود. يرجى طلب رابط تحقق جديد.',
    };
  }

  if (tokenRow.usedAt) {
    return {
      ok: false,
      status: 'already_used',
      userId: tokenRow.userId ?? undefined,
      message: 'تم استخدام رابط التوثيق هذا مسبقاً، وحسابك موثّق بالفعل.',
    };
  }

  const now = new Date();
  if (new Date(tokenRow.expiresAt) <= now) {
    return {
      ok: false,
      status: 'expired',
      userId: tokenRow.userId ?? undefined,
      message: 'انتهت صلاحية رابط التوثيق. يرجى طلب رابط جديد لإكمال تأكيد بريدك الإلكتروني.',
    };
  }

  let resolvedUserId = tokenRow.userId ?? null;
  if (!resolvedUserId && tokenRow.guardianProfileId) {
    const gRows = await db
      .select({ userId: guardianProfiles.userId })
      .from(guardianProfiles)
      .where(eq(guardianProfiles.id, tokenRow.guardianProfileId))
      .limit(1);
    resolvedUserId = gRows[0]?.userId ?? null;
  }

  if (!resolvedUserId) {
    return {
      ok: false,
      status: 'invalid',
      message: 'تعذر ربط رابط التوثيق بحساب مستخدم صالح.',
    };
  }

  await db
    .update(emailVerificationTokens)
    .set({ usedAt: now })
    .where(eq(emailVerificationTokens.id, tokenRow.id));

  await db
    .update(users)
    .set({ emailVerifiedAt: now, updatedAt: now })
    .where(eq(users.id, resolvedUserId));

  await db
    .update(guardianProfiles)
    .set({
      emailStatus: 'verified',
      verifiedAt: now,
      sendError: null,
    })
    .where(eq(guardianProfiles.userId, resolvedUserId));

  return {
    ok: true,
    status: 'verified',
    userId: resolvedUserId,
    message: 'تم تأكيد بريدك الإلكتروني بنجاح! جارٍ تحويلك إلى لوحتك التعليمية...',
  };
}

export async function sendGuardianVerificationEmail(params: {
  guardianProfileId: number;
  userId?: number;
  email: string;
  displayName: string;
  appUrl: string;
}): Promise<{
  emailStatus: 'pending_verification' | 'send_failed';
  message: string;
  smtpConfigured: boolean;
  emailConfigured: boolean;
}> {
  let targetUserId = params.userId;
  if (!targetUserId) {
    const gRows = await db
      .select({ userId: guardianProfiles.userId })
      .from(guardianProfiles)
      .where(eq(guardianProfiles.id, params.guardianProfileId))
      .limit(1);
    targetUserId = gRows[0]?.userId;
  }
  if (!targetUserId) {
    return {
      emailStatus: 'send_failed',
      message: 'تعذر العثور على الحساب المرتبط بملف ولي الأمر.',
      smtpConfigured: isSmtpConfigured(),
      emailConfigured: isEmailDeliveryConfigured(),
    };
  }
  return sendEmailVerificationLink({
    userId: targetUserId,
    guardianProfileId: params.guardianProfileId,
    email: params.email,
    displayName: params.displayName,
    appUrl: params.appUrl,
  });
}

export async function verifyGuardianCode(params: {
  guardianProfileId: number;
  code: string;
}): Promise<{ verified: boolean; message: string }> {
  const { guardianProfileId, code } = params;
  const submittedHash = hashVerificationCode(code);

  const tokens = await db
    .select()
    .from(emailVerificationTokens)
    .where(
      and(
        eq(emailVerificationTokens.guardianProfileId, guardianProfileId),
        isNull(emailVerificationTokens.usedAt)
      )
    )
    .orderBy(desc(emailVerificationTokens.createdAt))
    .limit(5);

  const now = new Date();
  const matching = tokens.find(
    (t) => t.tokenHash === submittedHash && new Date(t.expiresAt) > now
  );

  if (!matching) {
    return {
      verified: false,
      message: 'رمز التحقق غير صحيح أو منتهي الصلاحية.',
    };
  }

  await db
    .update(emailVerificationTokens)
    .set({ usedAt: now })
    .where(eq(emailVerificationTokens.id, matching.id));

  await db
    .update(guardianProfiles)
    .set({
      emailStatus: 'verified',
      verifiedAt: now,
      sendError: null,
    })
    .where(eq(guardianProfiles.id, guardianProfileId));

  return {
    verified: true,
    message: 'تم توثيق البريد الإلكتروني لولي الأمر بنجاح.',
  };
}

export async function sendEmailAuthOtp(params: {
  userId: number;
  email: string;
  displayName: string;
  purpose: 'login' | 'reset_password' | 'account_invite';
  appUrl: string;
}): Promise<{
  sent: boolean;
  emailConfigured: boolean;
  provider: 'resend' | 'smtp' | 'none';
  message: string;
}> {
  const { userId, email, displayName, purpose, appUrl } = params;
  const dbPurpose: 'login' | 'reset_password' =
    purpose === 'account_invite' ? 'reset_password' : purpose;

  const recentTokens = await db
    .select()
    .from(emailOtpTokens)
    .where(
      and(
        eq(emailOtpTokens.email, email),
        eq(emailOtpTokens.purpose, dbPurpose),
        isNull(emailOtpTokens.usedAt)
      )
    )
    .orderBy(desc(emailOtpTokens.createdAt))
    .limit(1);

  if (recentTokens[0]) {
    const elapsedMs = Date.now() - new Date(recentTokens[0].createdAt).getTime();
    if (elapsedMs < 60_000) {
      const waitSec = Math.ceil((60_000 - elapsedMs) / 1000);
      throw new Error(`يرجى الانتظار ${waitSec} ثانية قبل طلب رمز جديد.`);
    }
  }

  if (!isEmailDeliveryConfigured()) {
    return {
      sent: false,
      emailConfigured: false,
      provider: 'none',
      message:
        'خدمة إرسال البريد غير مهيأة حالياً (أضف RESEND_API_KEY أو بيانات SMTP في إعدادات Secrets أو .env). يمكنك استخدام كلمة المرور أو تسجيل الدخول عبر Google.',
    };
  }

  const code = String(crypto.randomInt(100000, 999999));
  const tokenHash = hashVerificationCode(code);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

  const [insertedToken] = await db
    .insert(emailOtpTokens)
    .values({
      userId,
      email,
      purpose: dbPurpose,
      tokenHash,
      attemptsCount: 0,
      expiresAt,
    })
    .returning();

  const subject =
    purpose === 'account_invite'
      ? 'تفعيل حسابك وكلمة السر المؤقتة — فَهيم | FAHEEM AI'
      : purpose === 'reset_password'
        ? 'رمز إعادة تعيين كلمة المرور — فَهيم | FAHEEM AI'
        : 'رمز الدخول المؤقت (OTP) — فَهيم | FAHEEM AI';
  const heading =
    purpose === 'account_invite'
      ? 'تم إنشاء حسابك في منصة فَهيم. استخدم هذا الرمز لتعيين كلمة مرورك الخاصة:'
      : purpose === 'reset_password'
        ? 'استخدم الرمز التالي لإعادة تعيين كلمة المرور:'
        : 'استخدم كلمة السر المؤقتة التالية لتسجيل الدخول إلى حسابك:';

  const delivery = await dispatchTransactionalEmail({
    to: email,
    subject,
    text: `مرحباً ${displayName}، ${heading} الرمز: ${code} (صالح لمدة 15 دقيقة). رابط المنصة: ${appUrl}`,
    html: `
      <div dir="rtl" style="font-family: Arial, sans-serif; padding: 24px; background: #f6f8fb; color: #0f172a;">
        <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 16px; padding: 24px; border: 1px solid #e2e8f0;">
          <h2 style="color: #0f766e; margin-top: 0;">مرحباً ${escapeHtml(displayName)}</h2>
          <p>${heading}</p>
          <div dir="ltr" style="font-size: 28px; font-weight: bold; letter-spacing: 6px; text-align: center; padding: 16px; background: #ecfdf5; color: #0f766e; border-radius: 12px; margin: 20px 0;">
            ${code}
          </div>
          <p style="font-size: 13px; color: #475569;">ينتهي هذا الرمز خلال 15 دقيقة ولا تشاركه مع أي شخص. المنصة: ${escapeHtml(appUrl)}</p>
        </div>
      </div>
    `,
  });

  if (!delivery.sent) {
    if (insertedToken) {
      await db
        .delete(emailOtpTokens)
        .where(eq(emailOtpTokens.id, insertedToken.id));
    }
    return {
      sent: false,
      emailConfigured: true,
      provider: delivery.provider,
      message: delivery.error || 'تعذر إرسال رمز المصادقة إلى البريد الإلكتروني.',
    };
  }

  return {
    sent: true,
    emailConfigured: true,
    provider: delivery.provider,
    message: 'تم إرسال رمز المصادقة المؤقت إلى بريدك الإلكتروني بنجاح.',
  };
}

export async function verifyEmailAuthOtp(params: {
  email: string;
  purpose: 'login' | 'reset_password';
  code: string;
}): Promise<{ ok: boolean; userId?: number; message: string }> {
  const { email, purpose, code } = params;
  const submittedHash = hashVerificationCode(code);

  const tokens = await db
    .select()
    .from(emailOtpTokens)
    .where(
      and(
        eq(emailOtpTokens.email, email),
        eq(emailOtpTokens.purpose, purpose),
        isNull(emailOtpTokens.usedAt)
      )
    )
    .orderBy(desc(emailOtpTokens.createdAt))
    .limit(3);

  const latest = tokens[0];
  const now = new Date();
  if (!latest || new Date(latest.expiresAt) <= now) {
    return {
      ok: false,
      message: 'رمز المصادقة غير صالح أو منتهي الصلاحية. اطلب رمزاً جديداً.',
    };
  }

  if (latest.attemptsCount >= 5) {
    return {
      ok: false,
      message: 'تم تجاوز الحد الأقصى لمحاولات إدخال الرمز. اطلب رمزاً جديداً.',
    };
  }

  if (latest.tokenHash !== submittedHash) {
    await db
      .update(emailOtpTokens)
      .set({ attemptsCount: latest.attemptsCount + 1 })
      .where(eq(emailOtpTokens.id, latest.id));
    return {
      ok: false,
      message: 'رمز المصادقة غير صحيح.',
    };
  }

  await db
    .update(emailOtpTokens)
    .set({ usedAt: now })
    .where(eq(emailOtpTokens.id, latest.id));

  return { ok: true, userId: latest.userId, message: 'تم التحقق بنجاح.' };
}
