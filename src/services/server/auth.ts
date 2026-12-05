import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { and, eq } from 'drizzle-orm';
import { adminAuth } from '../../lib/firebase-admin.ts';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  guardianProfiles,
  guardianStudentLinks,
  studentProfiles,
  userRoles,
  users,
} from '../../db/schema.ts';
import { isGuardianOnly, type UserRole } from '../domain/access.ts';
import { normalizeThemeMode, type ThemeMode } from '../domain/preferences.ts';

// Deterministic per-deployment session secret so Cloud Run scaling/restarts preserve active sessions
function resolveSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (process.env.SQL_PASSWORD && process.env.SQL_DB_NAME) {
    return crypto
      .createHmac('sha256', process.env.SQL_PASSWORD)
      .update(`faheem-session-key:${process.env.SQL_DB_NAME}`)
      .digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}

const PROCESS_SESSION_SECRET = resolveSessionSecret();

export function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(plain: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(plain, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export interface SessionTokenPayload {
  userId: number;
  uid: string;
  activeStudentId?: number | null;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionTokenPayload, 'exp'>, ttlHours = 24): string {
  const fullPayload: SessionTokenPayload = {
    ...payload,
    exp: Date.now() + ttlHours * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', PROCESS_SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `faheem_${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  if (!token.startsWith('faheem_')) return null;
  const body = token.slice('faheem_'.length);
  const [encoded, sig] = body.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', PROCESS_SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthenticatedContext {
  userId: number;
  uid: string;
  email: string;
  displayName: string;
  primaryRole: UserRole;
  roles: UserRole[];
  timezone: string;
  studentProfileId: number | null;
  guardianProfileId: number | null;
  linkedStudentIds: number[];
  activeStudentId: number | null; // For guardian switching or learner self
  emailVerified: boolean;
  onboardingCompleted: boolean;
  notificationsEnabled: boolean;
  themeMode: ThemeMode;
}

export interface AuthRequest extends Request {
  authCtx?: AuthenticatedContext;
}

export async function buildAuthContextForUser(
  userId: number,
  requestedActiveStudentId?: number | null
): Promise<AuthenticatedContext | null> {
  const userRows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const user = userRows[0];
  if (!user || !user.isActive) return null;

  const roleRows = await db
    .select()
    .from(userRoles)
    .where(eq(userRoles.userId, user.id));
  const roles = Array.from(
    new Set([user.role, ...roleRows.map((r) => r.role)])
  ) as UserRole[];

  const studentRows = await db
    .select()
    .from(studentProfiles)
    .where(eq(studentProfiles.userId, user.id))
    .limit(1);
  let studentProfile = studentRows[0] ?? null;

  // Auto-heal missing student_profiles row for existing learner accounts
  if (!studentProfile && roles.includes('learner')) {
    const insertedSp = await db
      .insert(studentProfiles)
      .values({
        userId: user.id,
        displayName: user.displayName,
        gradeLevel: user.gradeLevel || 'الصف الخامس',
      })
      .onConflictDoNothing()
      .returning();
    if (insertedSp[0]) {
      studentProfile = insertedSp[0];
    } else {
      const retryRows = await db
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.userId, user.id))
        .limit(1);
      studentProfile = retryRows[0] ?? null;
    }
  }

  const guardianRows = await db
    .select()
    .from(guardianProfiles)
    .where(eq(guardianProfiles.userId, user.id))
    .limit(1);
  const guardianProfile = guardianRows[0] ?? null;

  let linkedStudentIds: number[] = [];
  if (guardianProfile) {
    const links = await db
      .select()
      .from(guardianStudentLinks)
      .where(eq(guardianStudentLinks.guardianId, guardianProfile.id));
    linkedStudentIds = links
      .filter((l) => l.status === 'active')
      .map((l) => l.studentId);
  }

  let activeStudentId: number | null = studentProfile?.id ?? null;
  if (isGuardianOnly(roles)) {
    // Guardian-only accounts are strictly dedicated to child monitoring and never enter student learning mode
    activeStudentId = null;
  } else if (
    roles.includes('guardian') &&
    requestedActiveStudentId &&
    linkedStudentIds.includes(requestedActiveStudentId)
  ) {
    activeStudentId = requestedActiveStudentId;
  }

  return {
    userId: user.id,
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    primaryRole: user.role as UserRole,
    roles,
    timezone: user.timezone || 'Asia/Riyadh',
    studentProfileId: studentProfile?.id ?? null,
    guardianProfileId: guardianProfile?.id ?? null,
    linkedStudentIds,
    activeStudentId,
    emailVerified: Boolean(
      user.emailVerifiedAt || guardianProfile?.emailStatus === 'verified'
    ),
    onboardingCompleted: Boolean(user.onboardingCompletedAt),
    notificationsEnabled: user.notificationsEnabled ?? true,
    themeMode: normalizeThemeMode(user.themeMode),
  };
}

export async function upsertFirebaseUser(
  uid: string,
  email: string,
  displayName: string,
  emailVerified = false
): Promise<number> {
  const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  if (existing[0]) {
    if (emailVerified) {
      await db
        .update(users)
        .set({ emailVerifiedAt: existing[0].emailVerifiedAt ?? new Date() })
        .where(eq(users.id, existing[0].id));
      await db
        .update(guardianProfiles)
        .set({ emailStatus: 'verified', verifiedAt: new Date(), sendError: null })
        .where(eq(guardianProfiles.userId, existing[0].id));
    }
    return existing[0].id;
  }

  const cleanEmail = email.trim().toLowerCase();
  if (emailVerified && cleanEmail) {
    const byEmail = await db
      .select()
      .from(users)
      .where(eq(users.email, cleanEmail))
      .limit(1);
    if (byEmail[0]) {
      await db
        .update(guardianProfiles)
        .set({ emailStatus: 'verified', verifiedAt: new Date(), sendError: null })
        .where(eq(guardianProfiles.userId, byEmail[0].id));
      return byEmail[0].id;
    }
  }

  // First user or explicit project owner email becomes Platform Admin
  const existingAdmins = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, 'admin'))
    .limit(1);

  const isOwner = email.toLowerCase() === 'rawanhizam2003@gmail.com';
  const assignedRole: UserRole =
    existingAdmins.length === 0 || isOwner ? 'admin' : 'learner';

  const inserted = await db
    .insert(users)
    .values({
      uid,
      email,
      displayName: displayName || email.split('@')[0] || 'مستخدم',
      role: assignedRole,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { email },
    })
    .returning();

  const user = inserted[0];
  await db
    .insert(userRoles)
    .values({ userId: user.id, role: assignedRole })
    .onConflictDoNothing();

  if (assignedRole === 'admin') {
    await db
      .insert(userRoles)
      .values({ userId: user.id, role: 'content_manager' })
      .onConflictDoNothing();
  }

  if (assignedRole === 'learner') {
    await db
      .insert(studentProfiles)
      .values({
        userId: user.id,
        displayName: user.displayName,
        gradeLevel: 'الصف الخامس',
      })
      .onConflictDoNothing();
  }

  return user.id;
}

export const SESSION_COOKIE_NAME = 'faheem_session';

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').includes('https') ||
    process.env.NODE_ENV === 'production';
  const sameSite = isHttps ? 'None' : 'Lax';
  const secureFlag = isHttps ? '; Secure; Partitioned' : '';
  const maxAgeSec = 7 * 24 * 60 * 60; // 7 days cross-reload persistence
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${maxAgeSec}; SameSite=${sameSite}${secureFlag}`
  );
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').includes('https') ||
    process.env.NODE_ENV === 'production';
  const sameSite = isHttps ? 'None' : 'Lax';
  const secureFlag = isHttps ? '; Secure; Partitioned' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=${sameSite}${secureFlag}`
  );
}

export function extractTokenFromHeaders(
  authHeader: string | undefined,
  cookieHeader: string | undefined
): string | null {
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookieHeader(cookieHeader);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  return null;
}

export async function verifyAuthTokenToContext(token: string): Promise<AuthenticatedContext | null> {
  if (!token) return null;
  if (token.startsWith('faheem_')) {
    const parsed = verifySessionToken(token);
    if (!parsed) return null;
    return buildAuthContextForUser(parsed.userId, parsed.activeStudentId);
  }
  const decoded = await adminAuth.verifyIdToken(token);
  const userId = await upsertFirebaseUser(
    decoded.uid,
    decoded.email || `${decoded.uid}@firebase.local`,
    decoded.name || decoded.email?.split('@')[0] || 'مستخدم',
    Boolean(decoded.email_verified)
  );
  return buildAuthContextForUser(userId);
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const token = extractTokenFromHeaders(req.headers.authorization, req.headers.cookie);
  if (!token) {
    return res.status(401).json({ error: 'غير مصرح: يرجى تسجيل الدخول أولاً.' });
  }

  try {
    const ctx = await verifyAuthTokenToContext(token);
    if (!ctx) {
      return res.status(401).json({ error: 'انتهت صلاحية الجلسة أو الحساب غير متاح.' });
    }
    req.authCtx = ctx;
    return next();
  } catch (err) {
    console.error('Auth verification error:', err);
    return res.status(401).json({ error: 'فشل التحقق من الجلسة.' });
  }
};

export function requireRoles(allowed: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const ctx = req.authCtx;
    if (!ctx) {
      return res.status(401).json({ error: 'غير مصرح.' });
    }
    if (!ctx.roles.some((r) => allowed.includes(r))) {
      return res.status(403).json({
        error: 'ليست لديك الصلاحية اللازمة لتنفيذ هذا الإجراء.',
      });
    }
    return next();
  };
}

export const forbidGuardianOnlyLearningTools = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const ctx = req.authCtx;
  if (!ctx) {
    return res.status(401).json({ error: 'غير مصرح.' });
  }
  if (isGuardianOnly(ctx.roles)) {
    return res.status(403).json({
      error:
        'حساب ولي الأمر مخصص لمتابعة الأبناء فقط ولا يتيح الوصول إلى أدوات التعلم أو حل الاختبارات.',
    });
  }
  return next();
};

export async function verifyActiveGuardianChildLinkInDb(
  guardianProfileId: number | null,
  studentId: number
): Promise<typeof guardianStudentLinks.$inferSelect | null> {
  if (!guardianProfileId || !Number.isFinite(studentId) || studentId <= 0) {
    return null;
  }
  const rows = await db
    .select()
    .from(guardianStudentLinks)
    .where(
      and(
        eq(guardianStudentLinks.guardianId, guardianProfileId),
        eq(guardianStudentLinks.studentId, studentId),
        eq(guardianStudentLinks.status, 'active'),
        eq(guardianStudentLinks.canViewProgress, true)
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function writeAuditLog(params: {
  actorUserId: number | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string | number;
  details?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: params.action,
      entityType: params.entityType,
      entityId: String(params.entityId),
      details: params.details ?? {},
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}
