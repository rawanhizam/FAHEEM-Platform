import { Router } from 'express';
import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  achievements,
  assessments,
  attempts,
  certificates,
  enrollments,
  gradeLevels,
  guardianProfiles,
  guardianStudentLinks,
  learningProgress,
  lessons,
  studentEnrollments,
  studentProfiles,
  subjects,
  userRoles,
  users,
} from '../db/schema.ts';
import {
  type AuthRequest,
  buildAuthContextForUser,
  clearSessionCookie,
  extractTokenFromHeaders,
  forbidGuardianOnlyLearningTools,
  hashSecret,
  requireAuth,
  requireRoles,
  setSessionCookie,
  signSessionToken,
  verifyActiveGuardianChildLinkInDb,
  verifySecret,
  writeAuditLog,
} from '../services/server/auth.ts';
import {
  getActiveEmailProvider,
  getSafeEmailConfigStatus,
  isEmailDeliveryConfigured,
  isSmtpConfigured,
  sendEmailAuthOtp,
  sendEmailVerificationLink,
  sendGuardianVerificationEmail,
  testEmailDelivery,
  verifyEmailAuthOtp,
  verifyEmailVerificationLinkToken,
  verifyGuardianCode,
} from '../services/server/email.ts';
import {
  buildPasswordVerificationVariants,
  LoginRateLimiter,
  looksLikeEmailIdentifier,
  matchStudentLoginCandidates,
  normalizeLoginIdentifier,
  selectVerifiedStudentCandidate,
  validateAndNormalizeUsername,
  validateQuadrupleStudentName,
  validateStudentPasswordCreation,
  type StudentLoginCandidate,
} from '../services/domain/studentAuth.ts';

import {
  canAccessStudentRecord,
  isGuardianOnly,
  type UserRole,
} from '../services/domain/access.ts';
import { canStudentAccessCurriculumItem, matchGradeOrderFromText } from '../services/domain/curriculum.ts';
import {
  normalizeThemeMode,
  validatePasswordConfirmation,
} from '../services/domain/preferences.ts';
import { validateAndNormalizePhone } from '../services/domain/support.ts';
import {
  ensureGradesTermsAndBackfill,
  getStudentAccessScope,
} from '../services/server/curriculumLibrary.ts';
import { getNotificationsForAuthContext } from '../services/server/notifications.ts';
import {
  lookupIdempotentResponse,
  readIdempotencyKey,
  saveIdempotentResponse,
} from '../services/server/idempotency.ts';

import { getRuntimePlatformSettings } from '../services/server/platformSettings.ts';

const loginRateLimiter = new LoginRateLimiter();
const otpVerifyRateLimiter = new LoginRateLimiter();
const registerRateLimiter = new LoginRateLimiter();

function verifyPasswordAgainstHashes(
  rawPassword: string,
  passwordHash: string | null | undefined,
  accessPinHash?: string | null
): boolean {
  const variants = buildPasswordVerificationVariants(rawPassword);
  for (const variant of variants) {
    if (passwordHash && verifySecret(variant, passwordHash)) {
      return true;
    }
    if (accessPinHash && verifySecret(variant, accessPinHash)) {
      return true;
    }
  }
  return false;
}

async function resolveStudentGrade(gradeLevelIdInput: unknown, gradeLevelText: unknown) {
  await ensureGradesTermsAndBackfill();
  const allGrades = await db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex));
  let matched = gradeLevelIdInput
    ? allGrades.find((g) => g.id === Number(gradeLevelIdInput))
    : undefined;
  if (!matched && gradeLevelText) {
    const order = matchGradeOrderFromText(String(gradeLevelText));
    if (order) matched = allGrades.find((g) => g.orderIndex === order);
  }
  if (!matched) {
    matched = allGrades.find((g) => g.orderIndex === 5) ?? allGrades[0];
  }
  return matched;
}

const router = Router();

router.get('/bootstrap-status', async (req, res) => {
  try {
    const admins = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, 'admin'))
      .limit(1);
    const hasSession = Boolean(
      extractTokenFromHeaders(req.headers.authorization, req.headers.cookie)
    );
    res.json({
      hasAdmin: admins.length > 0,
      hasSession,
      smtpConfigured: isSmtpConfigured(),
      emailConfigured: isEmailDeliveryConfigured(),
      activeEmailProvider: getActiveEmailProvider(),
      productionUrl: (process.env.APP_URL || '').trim(),
    });
  } catch (err) {
    console.error('bootstrap-status error:', err);
    res.status(500).json({ error: 'تعذر التحقق من حالة النظام.' });
  }
});

router.post('/claim-admin', async (req, res) => {
  try {
    const { email, displayName, password } = req.body || {};
    if (!email || !displayName || !password || String(password).length < 6) {
      return res.status(400).json({
        error: 'يرجى إدخال البريد الإلكتروني والاسم وكلمة مرور لا تقل عن 6 أحرف.',
      });
    }

    const existingAdmins = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, 'admin'))
      .limit(1);

    if (existingAdmins.length > 0) {
      return res.status(403).json({
        error: 'تم إعداد حساب مسؤول المنصة مسبقاً. يرجى تسجيل الدخول.',
      });
    }

    const uid = `admin_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const passwordHash = hashSecret(String(password));

    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: String(email).trim().toLowerCase(),
        displayName: String(displayName).trim(),
        role: 'admin',
        passwordHash,
      })
      .returning();

    const user = inserted[0];
    await db.insert(userRoles).values([
      { userId: user.id, role: 'admin' },
      { userId: user.id, role: 'content_manager' },
    ]);

    await writeAuditLog({
      actorUserId: user.id,
      actorRole: 'admin',
      action: 'admin_claimed',
      entityType: 'user',
      entityId: user.id,
      details: { email: user.email },
    });

    const token = signSessionToken({ userId: user.id, uid: user.uid }, 24 * 7);
    setSessionCookie(req, res, token);
    const ctx = await buildAuthContextForUser(user.id);
    res.status(201).json({ token, user: ctx });
  } catch (err) {
    console.error('claim-admin error:', err);
    res.status(500).json({ error: 'تعذر إنشاء حساب المسؤول.' });
  }
});

router.post('/register-guardian', async (req, res) => {
  try {
    const runtimeSettings = await getRuntimePlatformSettings();
    if (!runtimeSettings.allowSelfRegistration) {
      return res.status(403).json({
        error: 'التسجيل الذاتي لحسابات أولياء الأمور متوقف حالياً من قِبل إدارة المنصة.',
      });
    }

    const regRateKey = `reg:${req.ip || 'unknown'}`;
    if (registerRateLimiter.isBlocked(regRateKey)) {
      return res.status(429).json({
        error: 'تم تجاوز الحد المسموح لمحاولات التسجيل مؤقتاً. يرجى المحاولة لاحقاً.',
      });
    }

    const {
      email,
      displayName,
      password,
      confirmPassword,
      phone,
      onboardingCompleted,
    } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(displayName || '').trim();
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanName || String(password || '').length < 6) {
      registerRateLimiter.recordFailure(regRateKey);
      return res.status(400).json({
        error: 'يرجى إدخال بريد إلكتروني صحيح، الاسم الكامل، وكلمة مرور من 6 أحرف على الأقل.',
      });
    }

    if (confirmPassword !== undefined) {
      const pwCheck = validatePasswordConfirmation(String(password), String(confirmPassword));
      if (!pwCheck.valid) {
        return res.status(400).json({ error: pwCheck.error || 'كلمتا المرور غير متطابقتين.' });
      }
    }

    const phoneCheck = validateAndNormalizePhone(phone);
    if (!phoneCheck.valid) {
      return res.status(400).json({ error: phoneCheck.error || 'رقم هاتف ولي الأمر غير صالح.' });
    }

    const existing = await db
      .select()
      .from(users)
      .where(eq(users.email, cleanEmail))
      .limit(1);
    if (existing.length > 0) {
      return res.status(409).json({
        error: 'يوجد حساب مسجل بهذا البريد الإلكتروني بالفعل.',
      });
    }

    const uid = `guardian_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        displayName: cleanName,
        phone: phoneCheck.normalized,
        role: 'guardian',
        passwordHash: hashSecret(String(password)),
        onboardingCompletedAt: onboardingCompleted ? new Date() : null,
      })
      .returning();

    const user = inserted[0];
    await db.insert(userRoles).values({ userId: user.id, role: 'guardian' });

    const gRows = await db
      .insert(guardianProfiles)
      .values({
        userId: user.id,
        email: cleanEmail,
        phone: phoneCheck.normalized,
        emailStatus: 'unverified',
      })
      .returning();
    const guardianProfile = gRows[0];

    const appUrl = (process.env.APP_URL || '').trim() || `${req.protocol}://${req.get('host')}`;
    const emailResult = await sendEmailVerificationLink({
      userId: user.id,
      guardianProfileId: guardianProfile.id,
      email: cleanEmail,
      displayName: cleanName,
      appUrl,
    });

    await writeAuditLog({
      actorUserId: user.id,
      actorRole: 'guardian',
      action: 'guardian_registered',
      entityType: 'guardian_profile',
      entityId: guardianProfile.id,
      details: { emailStatus: emailResult.emailStatus },
    });

    const token = signSessionToken({ userId: user.id, uid: user.uid }, 24 * 7);
    setSessionCookie(req, res, token);
    const ctx = await buildAuthContextForUser(user.id);
    res.status(201).json({
      token,
      user: ctx,
      verification: emailResult,
    });
  } catch (err) {
    console.error('register-guardian error:', err);
    res.status(500).json({ error: 'تعذر تسجيل حساب ولي الأمر.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const body = req.body || {};
    const rawIdentifier = normalizeLoginIdentifier(body.identifier ?? body.email ?? '');
    const rawPassword = typeof body.password === 'string' ? body.password : String(body.password ?? '');

    if (!rawIdentifier || !rawPassword) {
      return res.status(400).json({
        error: 'يرجى إدخال البريد الإلكتروني أو اسم المستخدم وكلمة المرور.',
      });
    }

    const clientIp = req.ip || 'unknown';
    const rateKey = `${clientIp}:${rawIdentifier.toLowerCase()}`;
    if (loginRateLimiter.isBlocked(rateKey)) {
      return res.status(429).json({
        error: 'تم تجاوز عدد محاولات الدخول المسموح بها مؤقتاً. يرجى الانتظار قليلاً ثم إعادة المحاولة.',
      });
    }

    if (looksLikeEmailIdentifier(rawIdentifier)) {
      const cleanEmail = rawIdentifier.toLowerCase();
      const found = await db
        .select()
        .from(users)
        .where(eq(users.email, cleanEmail))
        .limit(1);
      const user = found[0];

      let studentPinHash: string | null = null;
      if (user && !user.passwordHash && user.role === 'learner') {
        const spRows = await db
          .select({ accessPinHash: studentProfiles.accessPinHash })
          .from(studentProfiles)
          .where(eq(studentProfiles.userId, user.id))
          .limit(1);
        studentPinHash = spRows[0]?.accessPinHash ?? null;
      }

      if (!user || !verifyPasswordAgainstHashes(rawPassword, user.passwordHash, studentPinHash)) {
        loginRateLimiter.recordFailure(rateKey);
        return res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
      }
      if (!user.isActive) {
        return res.status(403).json({ error: 'هذا الحساب معطل حالياً.' });
      }

      loginRateLimiter.clear(rateKey);
      const ctx = await buildAuthContextForUser(user.id);
      if (!ctx) {
        return res.status(403).json({ error: 'الحساب غير متاح حالياً.' });
      }
      const token = signSessionToken(
        { userId: user.id, uid: user.uid, activeStudentId: ctx.activeStudentId },
        24 * 7
      );
      setSessionCookie(req, res, token);
      return res.json({ token, user: ctx });
    }

    // Independent Student Account Login via unique username or legacy name + password/PIN
    const studentRows = await db
      .select({
        userId: users.id,
        studentProfileId: studentProfiles.id,
        uid: users.uid,
        email: users.email,
        username: users.username,
        displayName: users.displayName,
        studentDisplayName: studentProfiles.displayName,
        passwordHash: users.passwordHash,
        accessPinHash: studentProfiles.accessPinHash,
        isActive: users.isActive,
        studentStatus: studentProfiles.status,
      })
      .from(studentProfiles)
      .innerJoin(users, eq(studentProfiles.userId, users.id));

    const candidates: StudentLoginCandidate[] = studentRows;
    const matchedByUsername = matchStudentLoginCandidates(candidates, rawIdentifier);
    const selection = selectVerifiedStudentCandidate(matchedByUsername, (candidate) =>
      verifyPasswordAgainstHashes(rawPassword, candidate.passwordHash, candidate.accessPinHash)
    );

    if (selection.status === 'ambiguous') {
      return res.status(409).json({
        error:
          'يوجد أكثر من حساب طالب بنفس الاسم وكلمة المرور. يرجى التواصل مع ولي الأمر أو الإدارة لتمييز بيانات الدخول.',
      });
    }

    if (selection.status !== 'matched') {
      loginRateLimiter.recordFailure(rateKey);
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
    }

    const chosen = selection.candidate;
    loginRateLimiter.clear(rateKey);

    const ctx = await buildAuthContextForUser(chosen.userId, chosen.studentProfileId);
    if (!ctx || ctx.studentProfileId !== chosen.studentProfileId) {
      return res.status(403).json({ error: 'تعذر التحقق من صلاحية حساب الطالب.' });
    }

    const token = signSessionToken(
      {
        userId: ctx.userId,
        uid: ctx.uid,
        activeStudentId: ctx.studentProfileId,
      },
      24 * 7
    );
    setSessionCookie(req, res, token);

    await writeAuditLog({
      actorUserId: ctx.userId,
      actorRole: 'learner',
      action: 'student_login',
      entityType: 'student_profile',
      entityId: chosen.studentProfileId,
      details: { loginMethod: 'student_username' },
    });

    return res.json({ token, user: ctx });
  } catch (err) {
    console.error('login error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء تسجيل الدخول.' });
  }
});

router.post('/email-otp/request', async (req, res) => {
  try {
    const { email, purpose } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPurpose = purpose === 'reset_password' ? 'reset_password' : 'login';

    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح.' });
    }

    const found = await db
      .select()
      .from(users)
      .where(eq(users.email, cleanEmail))
      .limit(1);
    const user = found[0];
    if (!user) {
      return res.status(404).json({ error: 'لا يوجد حساب مسجل بهذا البريد الإلكتروني.' });
    }
    if (!user.isActive) {
      return res.status(403).json({ error: 'هذا الحساب معطل حالياً.' });
    }

    const appUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const result = await sendEmailAuthOtp({
      userId: user.id,
      email: cleanEmail,
      displayName: user.displayName,
      purpose: cleanPurpose,
      appUrl,
    });

    if (!result.sent) {
      const status = result.provider === 'none' ? 503 : 502;
      return res.status(status).json({
        error: result.message,
        emailConfigured: result.emailConfigured,
      });
    }

    await writeAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'email_otp_requested',
      entityType: 'user',
      entityId: user.id,
      details: { purpose: cleanPurpose, provider: result.provider },
    });

    res.json({ sent: true, message: result.message });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'تعذر إرسال رمز المصادقة.';
    const status = msg.includes('الانتظار') ? 429 : 500;
    res.status(status).json({ error: msg });
  }
});

router.post('/email-otp/verify', async (req, res) => {
  try {
    const { email, purpose, code, newPassword } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPurpose = purpose === 'reset_password' ? 'reset_password' : 'login';
    const cleanCode = String(code || '').trim();

    if (!cleanEmail || !cleanCode) {
      return res.status(400).json({ error: 'يرجى إدخال البريد الإلكتروني ورمز المصادقة.' });
    }

    if (cleanPurpose === 'reset_password' && String(newPassword || '').length < 6) {
      return res.status(400).json({ error: 'يجب أن تتكون كلمة المرور الجديدة من 6 أحرف على الأقل.' });
    }

    const otpRateKey = `otp:${req.ip || 'unknown'}:${cleanEmail}`;
    if (otpVerifyRateLimiter.isBlocked(otpRateKey)) {
      return res.status(429).json({
        error: 'تم تجاوز محاولات التحقق من الرمز مؤقتاً. يرجى الانتظار قليلاً ثم المحاولة مجدداً.',
      });
    }

    const verified = await verifyEmailAuthOtp({
      email: cleanEmail,
      purpose: cleanPurpose,
      code: cleanCode,
    });

    if (!verified.ok || !verified.userId) {
      otpVerifyRateLimiter.recordFailure(otpRateKey);
      return res.status(400).json({ error: verified.message });
    }
    otpVerifyRateLimiter.clear(otpRateKey);

    const found = await db
      .select()
      .from(users)
      .where(eq(users.id, verified.userId))
      .limit(1);
    const user = found[0];
    if (!user || !user.isActive) {
      return res.status(403).json({ error: 'الحساب غير متاح حالياً.' });
    }

    if (cleanPurpose === 'reset_password') {
      await db
        .update(users)
        .set({ passwordHash: hashSecret(String(newPassword)), updatedAt: new Date() })
        .where(eq(users.id, user.id));
    }

    await db
      .update(guardianProfiles)
      .set({ emailStatus: 'verified', verifiedAt: new Date(), sendError: null })
      .where(eq(guardianProfiles.userId, user.id));

    await writeAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      action: cleanPurpose === 'reset_password' ? 'password_reset_via_otp' : 'login_via_email_otp',
      entityType: 'user',
      entityId: user.id,
    });

    if (cleanPurpose === 'reset_password') {
      return res.json({ ok: true, message: 'تم تحديث كلمة المرور بنجاح. يمكنك تسجيل الدخول الآن.' });
    }

    const token = signSessionToken({ userId: user.id, uid: user.uid }, 24 * 7);
    setSessionCookie(req, res, token);
    const ctx = await buildAuthContextForUser(user.id);
    res.json({ token, user: ctx });
  } catch (err) {
    console.error('email-otp/verify error:', err);
    res.status(500).json({ error: 'تعذر التحقق من رمز المصادقة.' });
  }
});

router.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    let guardianProfile = null;
    let linkedStudents: Array<{
      id: number;
      userId: number;
      displayName: string;
      gradeLevel: string;
      gradeLevelId: number | null;
      points: number;
      relationship: string;
      hasPin: boolean;
    }> = [];

    if (ctx.guardianProfileId) {
      const gRows = await db
        .select()
        .from(guardianProfiles)
        .where(eq(guardianProfiles.id, ctx.guardianProfileId))
        .limit(1);
      guardianProfile = gRows[0] ?? null;

      const links = await db
        .select()
        .from(guardianStudentLinks)
        .where(eq(guardianStudentLinks.guardianId, ctx.guardianProfileId));

      for (const link of links) {
        if (link.status !== 'active') continue;
        const sRows = await db
          .select()
          .from(studentProfiles)
          .where(eq(studentProfiles.id, link.studentId))
          .limit(1);
        if (sRows[0]) {
          linkedStudents.push({
            id: sRows[0].id,
            userId: sRows[0].userId,
            displayName: sRows[0].displayName,
            gradeLevel: sRows[0].gradeLevel,
            gradeLevelId: sRows[0].gradeLevelId,
            points: sRows[0].points,
            relationship: link.relationship,
            hasPin: Boolean(sRows[0].accessPinHash),
          });
        }
      }
    }

    const notifs = await getNotificationsForAuthContext(ctx);
    const sessionToken = signSessionToken(
      { userId: ctx.userId, uid: ctx.uid, activeStudentId: ctx.activeStudentId },
      24 * 7
    );
    setSessionCookie(req, res, sessionToken);

    res.json({
      token: sessionToken,
      user: ctx,
      guardianProfile,
      linkedStudents,
      notifications: notifs,
    });
  } catch (err) {
    console.error('/me error:', err);
    res.status(500).json({ error: 'تعذر تحميل بيانات الحساب.' });
  }
});

router.post('/session', requireAuth, async (req: AuthRequest, res) => {
  const ctx = req.authCtx!;
  const sessionToken = signSessionToken(
    { userId: ctx.userId, uid: ctx.uid, activeStudentId: ctx.activeStudentId },
    24 * 7
  );
  setSessionCookie(req, res, sessionToken);
  res.json({ token: sessionToken, user: ctx });
});

router.post('/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

router.post(
  '/guardian/verify-email',
  requireAuth,
  requireRoles(['guardian']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      if (!ctx.guardianProfileId) {
        return res.status(400).json({ error: 'لا يوجد ملف ولي أمر مرتبط بهذا الحساب.' });
      }
      const { code } = req.body || {};
      if (!code || String(code).trim().length < 4) {
        return res.status(400).json({ error: 'يرجى إدخال رمز التحقق.' });
      }

      const result = await verifyGuardianCode({
        guardianProfileId: ctx.guardianProfileId,
        code: String(code),
      });

      if (!result.verified) {
        return res.status(400).json({ error: result.message });
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: 'guardian',
        action: 'guardian_email_verified',
        entityType: 'guardian_profile',
        entityId: ctx.guardianProfileId,
      });

      res.json(result);
    } catch (err) {
      console.error('verify-email error:', err);
      res.status(500).json({ error: 'فشل التحقق من الرمز.' });
    }
  }
);

router.post(
  '/guardian/resend-verification',
  requireAuth,
  requireRoles(['guardian']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      if (!ctx.guardianProfileId) {
        return res.status(400).json({ error: 'لا يوجد ملف ولي أمر.' });
      }
      const appUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
      const result = await sendGuardianVerificationEmail({
        guardianProfileId: ctx.guardianProfileId,
        email: ctx.email,
        displayName: ctx.displayName,
        appUrl,
      });
      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'تعذر إعادة الإرسال.';
      res.status(429).json({ error: msg });
    }
  }
);

router.patch(
  '/guardian/profile',
  requireAuth,
  requireRoles(['guardian']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      if (!ctx.guardianProfileId) {
        return res.status(400).json({ error: 'لا يوجد ملف ولي أمر مرتبط بهذا الحساب.' });
      }

      const { phone, displayName } = req.body || {};
      const phoneCheck = validateAndNormalizePhone(phone);
      if (!phoneCheck.valid) {
        return res.status(400).json({ error: phoneCheck.error || 'رقم الهاتف غير صالح.' });
      }

      const cleanName =
        typeof displayName === 'string' && displayName.trim().length > 0
          ? displayName.trim()
          : ctx.displayName;

      await db
        .update(users)
        .set({ phone: phoneCheck.normalized, displayName: cleanName, updatedAt: new Date() })
        .where(eq(users.id, ctx.userId));

      const updatedProfiles = await db
        .update(guardianProfiles)
        .set({ phone: phoneCheck.normalized })
        .where(eq(guardianProfiles.id, ctx.guardianProfileId))
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: 'guardian',
        action: 'guardian_updated_profile',
        entityType: 'guardian_profile',
        entityId: ctx.guardianProfileId,
        details: { phoneUpdated: true },
      });

      const updatedCtx = await buildAuthContextForUser(ctx.userId, ctx.activeStudentId);
      res.json({
        guardianProfile: updatedProfiles[0],
        user: updatedCtx,
        message: 'تم حفظ بيانات التواصل لولي الأمر بنجاح.',
      });
    } catch (err) {
      console.error('PATCH /guardian/profile error:', err);
      res.status(500).json({ error: 'تعذر تحديث رقم هاتف ولي الأمر.' });
    }
  }
);

router.post(
  '/guardian/students',
  requireAuth,
  requireRoles(['guardian']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      if (!ctx.guardianProfileId) {
        return res.status(400).json({ error: 'لا يوجد ملف ولي أمر.' });
      }

      const {
        displayName,
        username,
        password,
        confirmPassword,
        gradeLevel,
        gradeLevelId,
        accessPin,
        relationship,
      } = req.body || {};

      const nameCheck = validateQuadrupleStudentName(String(displayName || ''));
      if (!nameCheck.valid) {
        return res.status(400).json({ error: nameCheck.error });
      }
      const cleanName = nameCheck.value;

      const usernameCheck = validateAndNormalizeUsername(String(username || ''));
      if (!usernameCheck.valid) {
        return res.status(400).json({ error: usernameCheck.error });
      }
      const cleanUsername = usernameCheck.value;

      const passwordCheck = validateStudentPasswordCreation(
        String(password ?? ''),
        String(confirmPassword ?? '')
      );
      if (!passwordCheck.valid) {
        return res.status(400).json({ error: passwordCheck.error });
      }
      const validPassword = passwordCheck.value;

      // Enforce global username uniqueness across all users
      const existingUsernameRows = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, cleanUsername))
        .limit(1);
      if (existingUsernameRows[0]) {
        return res.status(409).json({
          error: 'اسم المستخدم هذا مستخدم بالفعل. يرجى اختيار اسم مستخدم آخر.',
        });
      }

      const resolvedGrade = await resolveStudentGrade(gradeLevelId, gradeLevel);
      const cleanGrade = resolvedGrade?.name || String(gradeLevel || 'الصف الخامس').trim();

      const uid = `student_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const childEmail = `${uid}@student.faheem.local`;

      const insertedUser = await db
        .insert(users)
        .values({
          uid,
          email: childEmail,
          username: cleanUsername,
          displayName: cleanName,
          role: 'learner',
          passwordHash: hashSecret(validPassword),
          gradeLevel: cleanGrade,
          timezone: ctx.timezone,
        })
        .returning();

      const childUser = insertedUser[0];
      await db.insert(userRoles).values({ userId: childUser.id, role: 'learner' });

      const insertedStudent = await db
        .insert(studentProfiles)
        .values({
          userId: childUser.id,
          displayName: cleanName,
          gradeLevel: cleanGrade,
          gradeLevelId: resolvedGrade?.id ?? null,
          accessPinHash: accessPin ? hashSecret(String(accessPin)) : null,
        })
        .returning();
      const student = insertedStudent[0];

      if (resolvedGrade) {
        await db.insert(studentEnrollments).values({
          studentId: student.id,
          gradeLevelId: resolvedGrade.id,
          accessType: 'primary',
          status: 'active',
          grantedBy: ctx.userId,
        });
      }

      // Auto-enroll only in matching-grade published subjects
      const pubSubjects = await db
        .select()
        .from(subjects)
        .where(eq(subjects.status, 'published'));
      for (const subj of pubSubjects) {
        if (!resolvedGrade || subj.gradeLevelId === resolvedGrade.id) {
          await db
            .insert(enrollments)
            .values({ studentId: student.id, subjectId: subj.id })
            .onConflictDoNothing();
        }
      }

      await db.insert(guardianStudentLinks).values({
        guardianId: ctx.guardianProfileId,
        studentId: student.id,
        relationship: String(relationship || 'ولي أمر'),
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: 'guardian',
        action: 'guardian_linked_student',
        entityType: 'student_profile',
        entityId: student.id,
        details: { studentName: cleanName, username: cleanUsername },
      });

      res.status(201).json({
        student: {
          id: student.id,
          userId: childUser.id,
          displayName: student.displayName,
          username: childUser.username,
          gradeLevel: student.gradeLevel,
          points: student.points,
          hasLoginCredentials: true,
        },
      });
    } catch (err: unknown) {
      const pgCode =
        (err as { code?: string; cause?: { code?: string } })?.code ||
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        return res.status(409).json({
          error: 'اسم المستخدم هذا مستخدم بالفعل. يرجى اختيار اسم مستخدم آخر.',
        });
      }
      console.error('guardian create student error:', err);
      res.status(500).json({ error: 'تعذر إضافة ملف الطالب.' });
    }
  }
);

router.post(
  '/guardian/students/:studentId/credentials',
  requireAuth,
  requireRoles(['guardian']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      if (!ctx.guardianProfileId) {
        return res.status(400).json({ error: 'لا يوجد ملف ولي أمر.' });
      }

      const targetStudentId = Number(req.params.studentId);
      if (!Number.isInteger(targetStudentId) || targetStudentId <= 0) {
        return res.status(400).json({ error: 'معرّف الطالب غير صالح.' });
      }

      // Strictly verify active guardian -> student link in DB
      const isLinked = await verifyActiveGuardianChildLinkInDb(
        ctx.guardianProfileId,
        targetStudentId
      );
      if (!isLinked) {
        return res.status(403).json({
          error: 'غير مصرح بإعداد بيانات الدخول لهذا الطالب.',
        });
      }

      const studentRows = await db
        .select({
          studentId: studentProfiles.id,
          userId: studentProfiles.userId,
          displayName: studentProfiles.displayName,
          accessPinHash: studentProfiles.accessPinHash,
          existingUsername: users.username,
          existingPasswordHash: users.passwordHash,
        })
        .from(studentProfiles)
        .innerJoin(users, eq(studentProfiles.userId, users.id))
        .where(eq(studentProfiles.id, targetStudentId))
        .limit(1);

      const existing = studentRows[0];
      if (!existing) {
        return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
      }

      // Preserve existing login credentials for students who already have an active account
      if (existing.existingPasswordHash || existing.accessPinHash) {
        return res.status(409).json({
          error: 'هذا الطالب يمتلك بيانات دخول مفعّلة بالفعل، وتم الاحتفاظ بها دون تعديل.',
        });
      }

      const { username, password, confirmPassword } = req.body || {};
      const usernameCheck = validateAndNormalizeUsername(String(username || ''));
      if (!usernameCheck.valid) {
        return res.status(400).json({ error: usernameCheck.error });
      }
      const cleanUsername = usernameCheck.value;

      const passwordCheck = validateStudentPasswordCreation(
        String(password ?? ''),
        String(confirmPassword ?? '')
      );
      if (!passwordCheck.valid) {
        return res.status(400).json({ error: passwordCheck.error });
      }
      const validPassword = passwordCheck.value;

      // Ensure unique username excluding the student's own user record
      const conflictRows = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.username, cleanUsername), ne(users.id, existing.userId)))
        .limit(1);
      if (conflictRows[0]) {
        return res.status(409).json({
          error: 'اسم المستخدم هذا مستخدم بالفعل. يرجى اختيار اسم مستخدم آخر.',
        });
      }

      // Bind credentials directly to the existing user record (zero duplicate profiles)
      await db
        .update(users)
        .set({
          username: cleanUsername,
          passwordHash: hashSecret(validPassword),
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.userId));

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: 'guardian',
        action: 'guardian_setup_student_credentials',
        entityType: 'student_profile',
        entityId: existing.studentId,
        details: { studentName: existing.displayName, username: cleanUsername },
      });

      return res.json({
        student: {
          id: existing.studentId,
          userId: existing.userId,
          displayName: existing.displayName,
          username: cleanUsername,
          hasLoginCredentials: true,
        },
        message: `تم إعداد بيانات الدخول للطالب "${existing.displayName}" وربطها بملفه الحالي بنجاح.`,
      });
    } catch (err: unknown) {
      const pgCode =
        (err as { code?: string; cause?: { code?: string } })?.code ||
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        return res.status(409).json({
          error: 'اسم المستخدم هذا مستخدم بالفعل. يرجى اختيار اسم مستخدم آخر.',
        });
      }
      console.error('guardian setup student credentials error:', err);
      res.status(500).json({ error: 'تعذر حفظ بيانات الدخول للطالب.' });
    }
  }
);

router.post(
  '/guardian/switch-student',
  requireAuth,
  requireRoles(['guardian']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      if (isGuardianOnly(ctx.roles)) {
        return res.status(403).json({
          error:
            'حساب ولي الأمر مخصص لمتابعة الأبناء فقط ولا يتيح الدخول إلى واجهة الطالب التعليمية.',
        });
      }
      const { studentId, pin } = req.body || {};
      const targetId = Number(studentId);
      if (!targetId || !ctx.linkedStudentIds.includes(targetId)) {
        return res.status(403).json({ error: 'غير مصرح بالوصول إلى ملف هذا الطالب.' });
      }

      const sRows = await db
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.id, targetId))
        .limit(1);
      const student = sRows[0];
      if (!student) {
        return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
      }

      if (student.accessPinHash && !verifySecret(String(pin || ''), student.accessPinHash)) {
        return res.status(403).json({ error: 'رمز الدخول الخاص بالطالب غير صحيح.' });
      }

      const newToken = signSessionToken(
        {
          userId: ctx.userId,
          uid: ctx.uid,
          activeStudentId: targetId,
        },
        24 * 7
      );
      setSessionCookie(req, res, newToken);
      const updatedCtx = await buildAuthContextForUser(ctx.userId, targetId);

      res.json({ token: newToken, user: updatedCtx, activeStudentId: targetId });
    } catch (err) {
      console.error('switch-student error:', err);
      res.status(500).json({ error: 'تعذر التبديل إلى ملف الطالب.' });
    }
  }
);

router.post(
  '/guardian/exit-student-mode',
  requireAuth,
  requireRoles(['guardian']),
  async (req: AuthRequest, res) => {
    const ctx = req.authCtx!;
    const newToken = signSessionToken(
      {
        userId: ctx.userId,
        uid: ctx.uid,
        activeStudentId: null,
      },
      24 * 7
    );
    setSessionCookie(req, res, newToken);
    const updatedCtx = await buildAuthContextForUser(ctx.userId, null);
    res.json({ token: newToken, user: updatedCtx });
  }
);

// Admin User & Role Management
router.get(
  '/admin/users',
  requireAuth,
  requireRoles(['admin']),
  async (_req, res) => {
    try {
      const [allUsers, allRoles, allStudents, allGuardians] = await Promise.all([
        db.select().from(users).orderBy(desc(users.createdAt)),
        db.select().from(userRoles),
        db.select().from(studentProfiles),
        db.select().from(guardianProfiles),
      ]);

      const enriched = allUsers.map((u) => {
        const roles = Array.from(
          new Set([u.role, ...allRoles.filter((r) => r.userId === u.id).map((r) => r.role)])
        );
        const studentProfile = allStudents.find((s) => s.userId === u.id) ?? null;
        const guardianProfile = allGuardians.find((g) => g.userId === u.id) ?? null;
        return {
          id: u.id,
          email: u.email,
          displayName: u.displayName,
          phone: guardianProfile?.phone || u.phone || '',
          primaryRole: u.role,
          roles,
          gradeLevel: studentProfile?.gradeLevel || u.gradeLevel,
          gradeLevelId: studentProfile?.gradeLevelId ?? null,
          timezone: u.timezone,
          isActive: u.isActive,
          studentProfileId: studentProfile?.id ?? null,
          createdAt: u.createdAt,
        };
      });
      res.json({ users: enriched });
    } catch (err) {
      console.error('admin/users error:', err);
      res.status(500).json({ error: 'تعذر جلب المستخدمين.' });
    }
  }
);

router.get(
  '/admin/email-status',
  requireAuth,
  requireRoles(['admin']),
  (_req, res) => {
    res.json(getSafeEmailConfigStatus());
  }
);

router.post(
  '/admin/test-email',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const rawTo = String(req.body?.to || ctx.email || '').trim().toLowerCase();
      if (!rawTo || !rawTo.includes('@')) {
        return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح للاختبار.' });
      }
      const appUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
      const result = await testEmailDelivery(rawTo, appUrl);
      if (!result.sent) {
        const status = result.provider === 'none' ? 503 : 502;
        return res.status(status).json(result);
      }
      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'admin_tested_email_delivery',
        entityType: 'system',
        entityId: result.provider,
        details: { to: rawTo, provider: result.provider },
      });
      res.json(result);
    } catch (err) {
      console.error('admin/test-email error:', err);
      res.status(500).json({ error: 'تعذر تنفيذ اختبار إرسال البريد.' });
    }
  }
);

router.post(
  '/admin/users',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const idemKey = readIdempotencyKey(req);
      const cached = await lookupIdempotentResponse({
        key: idemKey,
        actorUserId: ctx.userId,
        method: 'POST',
        path: '/api/auth/admin/users',
      });
      if (cached) {
        return res.status(cached.statusCode).json(cached.body);
      }
      const {
        email,
        displayName,
        password,
        role,
        gradeLevel,
        gradeLevelId,
        phone,
        sendAuthEmail,
      } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanName = String(displayName || '').trim();
      const assignedRole = (role || 'learner') as UserRole;
      if (!cleanEmail || !cleanName || !password || String(password).length < 6) {
        return res.status(400).json({ error: 'يرجى إكمال بيانات المستخدم وكلمة المرور.' });
      }

      let normalizedPhone = '';
      if (phone && String(phone).trim()) {
        const phoneCheck = validateAndNormalizePhone(phone);
        if (!phoneCheck.valid) {
          return res.status(400).json({ error: phoneCheck.error || 'رقم الهاتف غير صالح.' });
        }
        normalizedPhone = phoneCheck.normalized;
      }

      const existing = await db
        .select()
        .from(users)
        .where(eq(users.email, cleanEmail))
        .limit(1);
      if (existing.length > 0) {
        return res.status(409).json({ error: 'البريد الإلكتروني مستخدم مسبقاً.' });
      }

      const resolvedGrade =
        assignedRole === 'learner'
          ? await resolveStudentGrade(gradeLevelId, gradeLevel)
          : null;
      const finalGradeName =
        resolvedGrade?.name || String(gradeLevel || 'الصف الخامس');

      const uid = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const inserted = await db
        .insert(users)
        .values({
          uid,
          email: cleanEmail,
          displayName: cleanName,
          phone: normalizedPhone,
          role: assignedRole,
          passwordHash: hashSecret(String(password)),
          gradeLevel: finalGradeName,
        })
        .returning();
      const user = inserted[0];

      await db.insert(userRoles).values({ userId: user.id, role: assignedRole });

      let studentProfileId: number | null = null;
      if (assignedRole === 'learner') {
        const sp = await db
          .insert(studentProfiles)
          .values({
            userId: user.id,
            displayName: cleanName,
            gradeLevel: finalGradeName,
            gradeLevelId: resolvedGrade?.id ?? null,
          })
          .returning();
        studentProfileId = sp[0].id;

        if (resolvedGrade) {
          await db.insert(studentEnrollments).values({
            studentId: studentProfileId,
            gradeLevelId: resolvedGrade.id,
            accessType: 'primary',
            status: 'active',
            grantedBy: ctx.userId,
          });
        }

        const pubSubjects = await db
          .select()
          .from(subjects)
          .where(eq(subjects.status, 'published'));
        for (const subj of pubSubjects) {
          if (!resolvedGrade || subj.gradeLevelId === resolvedGrade.id) {
            await db
              .insert(enrollments)
              .values({ studentId: studentProfileId, subjectId: subj.id })
              .onConflictDoNothing();
          }
        }
      } else if (assignedRole === 'guardian') {
        await db.insert(guardianProfiles).values({
          userId: user.id,
          email: cleanEmail,
          phone: normalizedPhone,
          emailStatus: 'unverified',
        });
      }

      let emailDelivery: { sent: boolean; message: string } | null = null;
      if (sendAuthEmail) {
        try {
          const appUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
          const delivery = await sendEmailAuthOtp({
            userId: user.id,
            email: cleanEmail,
            displayName: cleanName,
            purpose: 'account_invite',
            appUrl,
          });
          emailDelivery = { sent: delivery.sent, message: delivery.message };
        } catch (err: unknown) {
          emailDelivery = {
            sent: false,
            message: err instanceof Error ? err.message : 'تعذر إرسال رسالة التفعيل.',
          };
        }
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'admin_created_user',
        entityType: 'user',
        entityId: user.id,
        details: {
          role: assignedRole,
          email: cleanEmail,
          emailSent: Boolean(emailDelivery?.sent),
        },
      });

      const responseBody = {
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          phone: normalizedPhone,
          primaryRole: user.role,
          roles: [assignedRole],
          isActive: true,
          studentProfileId,
        },
        emailDelivery,
      };
      await saveIdempotentResponse({
        key: idemKey,
        actorUserId: ctx.userId,
        method: 'POST',
        path: '/api/auth/admin/users',
        statusCode: 201,
        body: responseBody,
      });
      res.status(201).json(responseBody);
    } catch (err) {
      console.error('admin create user error:', err);
      res.status(500).json({ error: 'تعذر إنشاء الحساب.' });
    }
  }
);

router.post(
  '/admin/users/:id/send-login-code',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const targetUserId = Number(req.params.id);
      const found = await db
        .select()
        .from(users)
        .where(eq(users.id, targetUserId))
        .limit(1);
      const targetUser = found[0];
      if (!targetUser) {
        return res.status(404).json({ error: 'المستخدم غير موجود.' });
      }
      const appUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
      const delivery = await sendEmailAuthOtp({
        userId: targetUser.id,
        email: targetUser.email,
        displayName: targetUser.displayName,
        purpose: 'login',
        appUrl,
      });
      if (!delivery.sent) {
        return res
          .status(delivery.provider === 'none' ? 503 : 502)
          .json({ error: delivery.message, emailConfigured: delivery.emailConfigured });
      }
      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'admin_sent_user_login_otp',
        entityType: 'user',
        entityId: targetUser.id,
        details: { provider: delivery.provider },
      });
      res.json({ sent: true, message: delivery.message });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'تعذر إرسال رمز الدخول.';
      res.status(msg.includes('الانتظار') ? 429 : 500).json({ error: msg });
    }
  }
);

router.patch(
  '/admin/users/:id/roles',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const targetUserId = Number(req.params.id);
      const { roles } = req.body as { roles: UserRole[] };
      if (!targetUserId || !Array.isArray(roles) || roles.length === 0) {
        return res.status(400).json({ error: 'بيانات الأدوار غير صالحة.' });
      }

      if (targetUserId === ctx.userId && !roles.includes('admin')) {
        return res.status(400).json({
          error: 'لا يمكنك إزالة صلاحية مسؤول المنصة عن حسابك الحالي لتجنب فقدان الوصول.',
        });
      }

      await db.delete(userRoles).where(eq(userRoles.userId, targetUserId));
      for (const r of roles) {
        await db.insert(userRoles).values({ userId: targetUserId, role: r }).onConflictDoNothing();
      }
      await db
        .update(users)
        .set({ role: roles[0], updatedAt: new Date() })
        .where(eq(users.id, targetUserId));

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'admin_updated_roles',
        entityType: 'user',
        entityId: targetUserId,
        details: { roles },
      });

      res.json({ ok: true, roles });
    } catch (err) {
      console.error('update roles error:', err);
      res.status(500).json({ error: 'تعذر تحديث الأدوار.' });
    }
  }
);

router.patch(
  '/admin/users/:id/status',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const targetUserId = Number(req.params.id);
      const { isActive } = req.body || {};
      if (!targetUserId || typeof isActive !== 'boolean') {
        return res.status(400).json({ error: 'حالة الحساب المطلوبة غير صالحة.' });
      }
      if (targetUserId === ctx.userId && !isActive) {
        return res.status(400).json({ error: 'لا يمكنك تعطيل حسابك الحالي.' });
      }

      const updated = await db
        .update(users)
        .set({ isActive, updatedAt: new Date() })
        .where(eq(users.id, targetUserId))
        .returning({ id: users.id, isActive: users.isActive });
      if (!updated[0]) {
        return res.status(404).json({ error: 'المستخدم غير موجود.' });
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'admin_updated_user_status',
        entityType: 'user',
        entityId: targetUserId,
        details: { isActive },
      });

      res.json({ ok: true, id: targetUserId, isActive: updated[0].isActive });
    } catch (err) {
      console.error('update user status error:', err);
      res.status(500).json({ error: 'تعذر تحديث حالة الحساب.' });
    }
  }
);

// ---------------------------------------------------------------------------
// Secure Email Verification Links (Token-Based)
// ---------------------------------------------------------------------------

async function handleVerifyEmailLinkRequest(req: AuthRequest, res: import('express').Response) {
  try {
    const rawToken =
      typeof req.query.token === 'string'
        ? req.query.token
        : typeof req.body?.token === 'string'
          ? req.body.token
          : '';
    const result = await verifyEmailVerificationLinkToken(rawToken);
    if (!result.ok || !result.userId) {
      const httpStatus = result.status === 'expired' ? 410 : 400;
      return res.status(httpStatus).json({
        ok: false,
        status: result.status,
        error: result.message,
      });
    }

    const found = await db
      .select()
      .from(users)
      .where(eq(users.id, result.userId))
      .limit(1);
    const verifiedUser = found[0];
    if (!verifiedUser || !verifiedUser.isActive) {
      return res.status(403).json({
        ok: false,
        status: 'invalid',
        error: 'الحساب غير متاح حالياً.',
      });
    }

    await writeAuditLog({
      actorUserId: verifiedUser.id,
      actorRole: verifiedUser.role,
      action: 'email_verified_via_link',
      entityType: 'user',
      entityId: verifiedUser.id,
    });

    const token = signSessionToken({ userId: verifiedUser.id, uid: verifiedUser.uid }, 24 * 7);
    setSessionCookie(req, res, token);
    const ctx = await buildAuthContextForUser(verifiedUser.id);
    res.json({
      ok: true,
      status: 'verified',
      message: result.message,
      token,
      user: ctx,
    });
  } catch (err) {
    console.error('verify-email-link error:', err);
    res.status(500).json({
      ok: false,
      status: 'invalid',
      error: 'تعذر التحقق من رابط البريد الإلكتروني حالياً. يرجى المحاولة لاحقاً.',
    });
  }
}

router.get('/verify-email-link', handleVerifyEmailLinkRequest);
router.post('/verify-email-link', handleVerifyEmailLinkRequest);

router.post('/resend-verification-link', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    if (ctx.emailVerified) {
      return res.json({
        emailStatus: 'verified',
        message: 'بريدك الإلكتروني موثّق بالفعل.',
        emailConfigured: isEmailDeliveryConfigured(),
      });
    }
    const appUrl = (process.env.APP_URL || '').trim() || `${req.protocol}://${req.get('host')}`;
    const result = await sendEmailVerificationLink({
      userId: ctx.userId,
      guardianProfileId: ctx.guardianProfileId,
      email: ctx.email,
      displayName: ctx.displayName,
      appUrl,
    });
    res.json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'تعذر إعادة إرسال رابط التوثيق.';
    res.status(msg.includes('الانتظار') ? 429 : 500).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// User Preferences & Cross-Device Onboarding Sync
// ---------------------------------------------------------------------------

router.get('/preferences', requireAuth, async (req: AuthRequest, res) => {
  const ctx = req.authCtx!;
  res.json({
    notificationsEnabled: ctx.notificationsEnabled,
    themeMode: ctx.themeMode,
    onboardingCompleted: ctx.onboardingCompleted,
    emailVerified: ctx.emailVerified,
  });
});

router.patch('/preferences', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const { notificationsEnabled, themeMode, onboardingCompleted } = req.body || {};
    const updates: Record<string, unknown> = { updatedAt: new Date() };

    if (typeof notificationsEnabled === 'boolean') {
      updates.notificationsEnabled = notificationsEnabled;
    }
    if (themeMode !== undefined) {
      if (themeMode !== 'light' && themeMode !== 'dark' && themeMode !== 'system') {
        return res.status(400).json({ error: 'خيار المظهر غير صالح.' });
      }
      updates.themeMode = normalizeThemeMode(themeMode);
    }
    if (onboardingCompleted === true) {
      updates.onboardingCompletedAt = new Date();
    }

    await db.update(users).set(updates).where(eq(users.id, ctx.userId));
    const updatedCtx = await buildAuthContextForUser(ctx.userId, ctx.activeStudentId);
    res.json({
      user: updatedCtx,
      message: 'تم حفظ تفضيلاتك بنجاح.',
    });
  } catch (err) {
    console.error('PATCH /preferences error:', err);
    res.status(500).json({ error: 'تعذر حفظ التفضيلات حالياً.' });
  }
});

// ---------------------------------------------------------------------------
// Student Profile (Personal + Academic Data with Strict Ownership Enforcement)
// ---------------------------------------------------------------------------

async function buildStudentProfilePayload(targetStudentId: number) {
  await ensureGradesTermsAndBackfill();
  const [
    spRows,
    allGrades,
    allSubjects,
    pubLessons,
    progRows,
    attemptRows,
    badgeRows,
    certRows,
    links,
    allAssessments,
    scope,
  ] = await Promise.all([
    db.select().from(studentProfiles).where(eq(studentProfiles.id, targetStudentId)).limit(1),
    db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
    db.select().from(subjects),
    db.select().from(lessons).where(eq(lessons.status, 'published')),
    db.select().from(learningProgress).where(eq(learningProgress.studentId, targetStudentId)),
    db
      .select()
      .from(attempts)
      .where(eq(attempts.studentId, targetStudentId))
      .orderBy(desc(attempts.submittedAt)),
    db
      .select()
      .from(achievements)
      .where(eq(achievements.studentId, targetStudentId))
      .orderBy(desc(achievements.earnedAt)),
    db
      .select()
      .from(certificates)
      .where(eq(certificates.studentId, targetStudentId))
      .orderBy(desc(certificates.issuedAt)),
    db
      .select()
      .from(guardianStudentLinks)
      .where(eq(guardianStudentLinks.studentId, targetStudentId)),
    db.select().from(assessments),
    getStudentAccessScope(targetStudentId),
  ]);

  const sp = spRows[0];
  if (!sp) return null;

  const userRows = await db.select().from(users).where(eq(users.id, sp.userId)).limit(1);
  const studentUser = userRows[0] ?? null;

  const matchedGrade =
    (sp.gradeLevelId ? allGrades.find((g) => g.id === sp.gradeLevelId) : null) ??
    allGrades.find((g) => g.name === sp.gradeLevel) ??
    null;

  const stageLabel =
    matchedGrade?.stage === 'high'
      ? 'المرحلة الثانوية'
      : matchedGrade?.stage === 'middle'
        ? 'المرحلة المتوسطة'
        : 'المرحلة الابتدائية';

  // Resolve linked guardian name (never expose sensitive guardian secrets)
  let guardianName: string | null = null;
  const activeLink = links.find((l) => l.status === 'active');
  if (activeLink) {
    const gRows = await db
      .select({ userId: guardianProfiles.userId })
      .from(guardianProfiles)
      .where(eq(guardianProfiles.id, activeLink.guardianId))
      .limit(1);
    if (gRows[0]) {
      const guRows = await db
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.id, gRows[0].userId))
        .limit(1);
      guardianName = guRows[0]?.displayName ?? null;
    }
  }

  const accessibleSubjects = allSubjects.filter((s) =>
    canStudentAccessCurriculumItem({
      isEditor: false,
      studentGradeLevelId: scope.studentGradeLevelId,
      enrollments: scope.enrollments,
      item: {
        gradeLevelId: s.gradeLevelId,
        academicTermId: s.academicTermId,
        subjectId: s.id,
        status: s.status,
      },
    })
  );

  const completedLessonIds = new Set(
    progRows.filter((p) => p.status === 'completed').map((p) => p.lessonId)
  );
  const accessibleSubjectIds = new Set(accessibleSubjects.map((s) => s.id));
  const gradePubLessons = pubLessons.filter((l) => accessibleSubjectIds.has(l.subjectId));
  const completedLessonsCount = gradePubLessons.filter((l) => completedLessonIds.has(l.id)).length;
  const totalPublishedLessons = gradePubLessons.length;
  const completionRatePct =
    totalPublishedLessons > 0
      ? Math.round((completedLessonsCount / totalPublishedLessons) * 100)
      : 0;

  const averageScorePct =
    attemptRows.length > 0
      ? Math.round(attemptRows.reduce((acc, a) => acc + a.percentage, 0) / attemptRows.length)
      : 0;

  const assessmentTitleMap = new Map(allAssessments.map((a) => [a.id, a.title]));

  const enrolledSubjectSummaries = accessibleSubjects.map((subj) => {
    const subjLessons = gradePubLessons.filter((l) => l.subjectId === subj.id);
    const subjCompleted = subjLessons.filter((l) => completedLessonIds.has(l.id)).length;
    return {
      id: subj.id,
      title: subj.title,
      gradeLevel: subj.gradeLevel,
      color: subj.color,
      completedLessons: subjCompleted,
      totalLessons: subjLessons.length,
      progressPct:
        subjLessons.length > 0 ? Math.round((subjCompleted / subjLessons.length) * 100) : 0,
    };
  });

  const cleanEmail =
    studentUser?.email && !studentUser.email.endsWith('@student.faheem.local')
      ? studentUser.email
      : null;

  return {
    studentId: sp.id,
    userId: sp.userId,
    personal: {
      displayName: sp.displayName,
      email: cleanEmail,
      gradeLevel: matchedGrade?.name || sp.gradeLevel,
      gradeLevelId: matchedGrade?.id ?? sp.gradeLevelId,
      stageLabel,
      status: sp.status,
      guardianName,
      hasPin: Boolean(sp.accessPinHash),
      joinedAt: sp.createdAt,
    },
    academic: {
      points: sp.points,
      streakDays: sp.streakDays,
      enrolledSubjectsCount: enrolledSubjectSummaries.length,
      completedLessonsCount,
      totalPublishedLessons,
      completionRatePct,
      averageScorePct,
      attemptsCount: attemptRows.length,
      passedAssessmentsCount: attemptRows.filter((a) => a.passed).length,
      certificatesCount: certRows.length,
      achievementsCount: badgeRows.length,
    },
    enrolledSubjects: enrolledSubjectSummaries,
    recentAttempts: attemptRows.slice(0, 6).map((a) => ({
      id: a.id,
      assessmentId: a.assessmentId,
      assessmentTitle: assessmentTitleMap.get(a.assessmentId) || `اختبار #${a.assessmentId}`,
      percentage: a.percentage,
      score: a.score,
      maxScore: a.maxScore,
      passed: a.passed,
      submittedAt: a.submittedAt,
    })),
    recentAchievements: badgeRows.slice(0, 6).map((b) => ({
      id: b.id,
      title: b.title,
      description: b.description || '',
      pointsAwarded: b.pointsAwarded,
      earnedAt: b.earnedAt,
    })),
    recentCertificates: certRows.slice(0, 6).map((c) => ({
      id: c.id,
      verificationCode: c.verificationCode,
      subjectTitle: c.subjectTitle,
      scorePct: c.scorePct,
      issuedAt: c.issuedAt,
    })),
  };
}

router.get('/student-profile', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const targetStudentId = ctx.activeStudentId;
    if (!targetStudentId) {
      return res.status(403).json({
        error: 'هذا القسم مخصص لعرض ملف الطالب. اختر أحد الأبناء أو سجّل الدخول بحساب طالب.',
      });
    }
    const allowed = canAccessStudentRecord({
      actorRoles: ctx.roles,
      actorStudentProfileId: ctx.studentProfileId,
      linkedStudentIds: ctx.linkedStudentIds,
      targetStudentId,
    });
    if (!allowed) {
      return res.status(403).json({ error: 'لا تملك صلاحية الوصول إلى ملف هذا الطالب.' });
    }
    const payload = await buildStudentProfilePayload(targetStudentId);
    if (!payload) {
      return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
    }
    res.json({ profile: payload });
  } catch (err) {
    console.error('GET /student-profile error:', err);
    res.status(500).json({ error: 'تعذر تحميل الملف الشخصي للطالب.' });
  }
});

router.get('/student-profile/:studentId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const targetStudentId = Number(req.params.studentId);
    if (!Number.isInteger(targetStudentId) || targetStudentId <= 0) {
      return res.status(400).json({ error: 'معرف الطالب غير صالح.' });
    }
    const allowed = canAccessStudentRecord({
      actorRoles: ctx.roles,
      actorStudentProfileId: ctx.studentProfileId,
      linkedStudentIds: ctx.linkedStudentIds,
      targetStudentId,
    });
    if (!allowed) {
      return res.status(403).json({
        error: 'لا تملك صلاحية الوصول إلى ملف طالب آخر.',
      });
    }
    if (isGuardianOnly(ctx.roles)) {
      const activeLink = await verifyActiveGuardianChildLinkInDb(
        ctx.guardianProfileId,
        targetStudentId
      );
      if (!activeLink) {
        return res.status(403).json({
          error: 'لا تملك صلاحية الوصول إلى ملف هذا الطالب.',
        });
      }
    }
    const payload = await buildStudentProfilePayload(targetStudentId);
    if (!payload) {
      return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
    }
    res.json({ profile: payload });
  } catch (err) {
    console.error('GET /student-profile/:studentId error:', err);
    res.status(500).json({ error: 'تعذر تحميل الملف الشخصي للطالب.' });
  }
});

router.patch('/student-profile', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const targetStudentId = ctx.activeStudentId;
    if (!targetStudentId) {
      return res.status(403).json({ error: 'لا يوجد ملف طالب نشط لتعديله.' });
    }
    const allowed = canAccessStudentRecord({
      actorRoles: ctx.roles,
      actorStudentProfileId: ctx.studentProfileId,
      linkedStudentIds: ctx.linkedStudentIds,
      targetStudentId,
    });
    if (!allowed) {
      return res.status(403).json({ error: 'لا تملك صلاحية تعديل ملف طالب آخر.' });
    }

    const cleanName = String(req.body?.displayName || '').trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      return res.status(400).json({ error: 'يرجى إدخال اسم صحيح لا يقل عن حرفين.' });
    }

    const spRows = await db
      .select()
      .from(studentProfiles)
      .where(eq(studentProfiles.id, targetStudentId))
      .limit(1);
    const sp = spRows[0];
    if (!sp) {
      return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
    }

    await db
      .update(studentProfiles)
      .set({ displayName: cleanName })
      .where(eq(studentProfiles.id, sp.id));
    await db
      .update(users)
      .set({ displayName: cleanName, updatedAt: new Date() })
      .where(eq(users.id, sp.userId));

    const payload = await buildStudentProfilePayload(sp.id);
    res.json({
      profile: payload,
      message: 'تم تحديث الاسم في ملف الطالب بنجاح.',
    });
  } catch (err) {
    console.error('PATCH /student-profile error:', err);
    res.status(500).json({ error: 'تعذر تحديث ملف الطالب.' });
  }
});

export default router;
