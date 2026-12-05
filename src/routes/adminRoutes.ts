import { Router } from 'express';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicTerms,
  aiRuns,
  assessments,
  attempts,
  auditLogs,
  books,
  classSchedules,
  gradeLevels,
  guardianSupportThreads,
  lessons,
  mediaAssets,
  models3d,
  platformSettings,
  questions,
  studentProfiles,
  subjects,
  subscriptionPlans,
  units,
  userRoles,
  users,
  userSubscriptions,
} from '../db/schema.ts';
import {
  type AuthRequest,
  requireAuth,
  requireRoles,
  writeAuditLog,
} from '../services/server/auth.ts';
import { ensureGradesTermsAndBackfill } from '../services/server/curriculumLibrary.ts';
import { getSafeEmailConfigStatus } from '../services/server/email.ts';
import { getStorageStatus } from '../services/server/fileStorage.ts';
import {
  lookupIdempotentResponse,
  readIdempotencyKey,
  saveIdempotentResponse,
} from '../services/server/idempotency.ts';
import { invalidatePlatformSettingsCache } from '../services/server/platformSettings.ts';
import {
  computeBackupChecksum,
  verifyBackupSnapshotIntegrity,
} from '../services/domain/securityPolicy.ts';

const router = Router();

const DEFAULT_PLATFORM_SETTINGS: Record<string, unknown> = {
  platformName: 'فهيم AI',
  supportEmail: '',
  supportPhone: '',
  defaultAcademicYear: '2026-2027',
  allowSelfRegistration: true,
  requireContentReviewBeforePublish: true,
  maintenanceMode: false,
  autoSyncIntervalSeconds: 25,
  defaultAiQuotaDaily: 50,
  allowExternalAiProcessing: true,
};

const VALID_BILLING_CYCLES = new Set(['free', 'monthly', 'term', 'yearly']);
const VALID_SUB_STATUSES = new Set(['active', 'trial', 'expired', 'cancelled']);

async function ensureDefaultSubscriptionPlans(actorUserId: number) {
  const existing = await db.select({ id: subscriptionPlans.id }).from(subscriptionPlans).limit(1);
  if (existing.length > 0) return;

  await db
    .insert(subscriptionPlans)
    .values([
      {
        code: 'starter_free',
        name: 'الخطة الأساسية المجانية',
        description: 'مناسبة للتجربة والوصول إلى الدروس المنشورة والمكتبة الأساسية.',
        priceMonthly: 0,
        currency: 'SAR',
        billingCycle: 'free',
        maxStudents: 1,
        aiQuotaDaily: 20,
        featuresJson: ['الوصول إلى الدروس المنشورة', 'تحميل الكتب المدرسية', 'مساعد فهيم الأساسي'],
        isActive: true,
        sortOrder: 1,
        createdBy: actorUserId,
      },
      {
        code: 'family_plus',
        name: 'خطة الأسرة المتقدمة',
        description: 'مخصصة لأولياء الأمور لمتابعة عدة طلاب مع المختبر ثلاثي الأبعاد والشرح الصوتي.',
        priceMonthly: 79,
        currency: 'SAR',
        billingCycle: 'monthly',
        maxStudents: 4,
        aiQuotaDaily: 120,
        featuresJson: [
          'حتى 4 ملفات طلاب تحت حساب ولي الأمر',
          'المختبر التفاعلي ثلاثي الأبعاد بدون قيود',
          'التقارير التحليلية الدورية وجدول الحصص',
        ],
        isActive: true,
        sortOrder: 2,
        createdBy: actorUserId,
      },
    ])
    .onConflictDoNothing();
}

// ---------------------------------------------------------------------------
// 1. Platform Admin Dashboard Overview
// ---------------------------------------------------------------------------

router.get(
  '/overview',
  requireAuth,
  requireRoles(['admin']),
  async (_req: AuthRequest, res) => {
    try {
      await ensureGradesTermsAndBackfill();
      const [
        allUsers,
        allRoles,
        allStudents,
        allGrades,
        allTerms,
        allSubjects,
        allLessons,
        allBooks,
        allAssets,
        allAssessments,
        allAttempts,
        allSchedules,
        allAiRuns,
        allThreads,
        allPlans,
        allSubs,
        recentLogs,
      ] = await Promise.all([
        db.select().from(users),
        db.select().from(userRoles),
        db.select().from(studentProfiles),
        db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
        db.select().from(academicTerms),
        db.select().from(subjects),
        db.select().from(lessons),
        db.select().from(books),
        db.select().from(mediaAssets),
        db.select().from(assessments),
        db.select().from(attempts),
        db.select().from(classSchedules),
        db
          .select()
          .from(aiRuns)
          .where(eq(aiRuns.agentMode, 'admin_agent'))
          .orderBy(desc(aiRuns.createdAt))
          .limit(30),
        db.select().from(guardianSupportThreads),
        db.select().from(subscriptionPlans),
        db.select().from(userSubscriptions),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(15),
      ]);

      const userMap = new Map(allUsers.map((u) => [u.id, u]));
      const roleCounts = {
        admin: 0,
        content_manager: 0,
        guardian: 0,
        learner: 0,
      };
      for (const u of allUsers) {
        const uRoles = new Set([u.role, ...allRoles.filter((r) => r.userId === u.id).map((r) => r.role)]);
        if (uRoles.has('admin')) roleCounts.admin += 1;
        if (uRoles.has('content_manager')) roleCounts.content_manager += 1;
        if (uRoles.has('guardian')) roleCounts.guardian += 1;
        if (uRoles.has('learner')) roleCounts.learner += 1;
      }

      const lessonStatusCounts = {
        draft: 0,
        processing: 0,
        in_review: 0,
        approved: 0,
        published: 0,
        archived: 0,
      };
      for (const l of allLessons) {
        if (l.status in lessonStatusCounts) {
          lessonStatusCounts[l.status as keyof typeof lessonStatusCounts] += 1;
        } else {
          lessonStatusCounts.draft += 1;
        }
      }

      const subjectStatusCounts = {
        draft: 0,
        processing: 0,
        in_review: 0,
        approved: 0,
        published: 0,
        archived: 0,
      };
      for (const s of allSubjects) {
        if (s.status in subjectStatusCounts) {
          subjectStatusCounts[s.status as keyof typeof subjectStatusCounts] += 1;
        } else {
          subjectStatusCounts.draft += 1;
        }
      }

      const activeUsers = allUsers.filter((u) => u.isActive).length;
      const activeSchedules = allSchedules.filter((sc) => sc.status === 'active').length;
      const openSupportThreads = allThreads.filter((t) => t.status === 'open').length;
      const pendingAiRuns = allAiRuns.filter((r) => r.status === 'draft' || r.status === 'in_review').length;
      const activeSubscriptions = allSubs.filter((s) => s.status === 'active' || s.status === 'trial').length;
      const avgScore =
        allAttempts.length > 0
          ? Math.round(allAttempts.reduce((sum, a) => sum + a.percentage, 0) / allAttempts.length)
          : 0;

      const enrichedLogs = recentLogs.map((log) => {
        const actor = log.actorUserId ? userMap.get(log.actorUserId) : null;
        return {
          ...log,
          actorName: actor?.displayName || 'النظام',
          actorEmail: actor?.email || '',
        };
      });

      const pendingReviewLessons = allLessons
        .filter((l) => l.status === 'in_review' || l.status === 'approved' || l.status === 'draft')
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, 8)
        .map((l) => {
          const subj = allSubjects.find((s) => s.id === l.subjectId);
          return {
            id: l.id,
            title: l.title,
            status: l.status,
            subjectId: l.subjectId,
            subjectTitle: subj?.title || 'مادة',
            gradeName: subj?.gradeLevel || '',
            updatedAt: l.updatedAt,
          };
        });

      res.json({
        kpis: {
          totalUsers: allUsers.length,
          activeUsers,
          totalStudents: allStudents.length,
          totalGrades: allGrades.length,
          totalTerms: allTerms.length,
          activeTerms: allTerms.filter((t) => t.status === 'active').length,
          totalSubjects: allSubjects.length,
          publishedSubjects: subjectStatusCounts.published,
          totalLessons: allLessons.length,
          publishedLessons: lessonStatusCounts.published,
          totalBooks: allBooks.length,
          totalAssets: allAssets.length,
          totalAssessments: allAssessments.length,
          totalAttempts: allAttempts.length,
          avgScore,
          activeSchedules,
          openSupportThreads,
          pendingAiRuns,
          totalPlans: allPlans.length,
          activeSubscriptions,
        },
        roleCounts,
        lessonStatusCounts,
        subjectStatusCounts,
        pendingReviewLessons,
        recentAuditLogs: enrichedLogs,
        serverTime: new Date().toISOString(),
      });
    } catch (err) {
      console.error('GET /admin/overview error:', err);
      res.status(500).json({ error: 'تعذر تحميل ملخص لوحة التحكم.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 2. Grades & Academic Terms Summary (12 Grades × 24 Terms)
// ---------------------------------------------------------------------------

router.get(
  '/classes-summary',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (_req, res) => {
    try {
      await ensureGradesTermsAndBackfill();
      const [allGrades, allTerms, allStudents, allSubjects, allLessons, allSchedules] =
        await Promise.all([
          db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
          db
            .select()
            .from(academicTerms)
            .orderBy(asc(academicTerms.gradeLevelId), asc(academicTerms.termNumber)),
          db.select().from(studentProfiles),
          db.select().from(subjects),
          db.select().from(lessons),
          db.select().from(classSchedules),
        ]);

      const grades = allGrades.map((g) => {
        const gStudents = allStudents.filter((s) => s.gradeLevelId === g.id);
        const gSubjects = allSubjects.filter((s) => s.gradeLevelId === g.id);
        const gTerms = allTerms
          .filter((t) => t.gradeLevelId === g.id)
          .map((t) => {
            const tSubjects = gSubjects.filter((s) => s.academicTermId === t.id);
            const tSubjectIds = new Set(tSubjects.map((s) => s.id));
            const tLessons = allLessons.filter((l) => tSubjectIds.has(l.subjectId));
            const activeSchedule = allSchedules.find(
              (sc) => sc.gradeLevelId === g.id && sc.academicTermId === t.id && sc.status === 'active'
            );
            const archivedSchedulesCount = allSchedules.filter(
              (sc) => sc.gradeLevelId === g.id && sc.academicTermId === t.id && sc.status === 'archived'
            ).length;

            return {
              id: t.id,
              gradeLevelId: t.gradeLevelId,
              termNumber: t.termNumber,
              name: t.name,
              shortName: t.shortName,
              status: t.status,
              subjectsCount: tSubjects.length,
              publishedSubjectsCount: tSubjects.filter((s) => s.status === 'published').length,
              lessonsCount: tLessons.length,
              publishedLessonsCount: tLessons.filter((l) => l.status === 'published').length,
              activeScheduleId: activeSchedule?.id ?? null,
              activeScheduleTitle: activeSchedule?.title ?? null,
              archivedSchedulesCount,
            };
          });

        return {
          id: g.id,
          orderIndex: g.orderIndex,
          stage: g.stage,
          name: g.name,
          shortName: g.name,
          studentsCount: gStudents.length,
          subjectsCount: gSubjects.length,
          terms: gTerms,
        };
      });

      res.json({ grades });
    } catch (err) {
      console.error('GET /admin/classes-summary error:', err);
      res.status(500).json({ error: 'تعذر تحميل ملخص الصفوف والفصول الدراسية.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 3. Audit Logs (Filterable + Enriched with Actor Info)
// ---------------------------------------------------------------------------

router.get(
  '/audit-logs',
  requireAuth,
  requireRoles(['admin']),
  async (req, res) => {
    try {
      const q = String(req.query.q || '').trim().toLowerCase();
      const actionFilter = String(req.query.action || '').trim();
      const roleFilter = String(req.query.role || '').trim();
      const entityTypeFilter = String(req.query.entityType || '').trim();
      const limit = Math.min(200, Math.max(10, Number(req.query.limit || 80)));

      const [logs, allUsers] = await Promise.all([
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(300),
        db.select({ id: users.id, displayName: users.displayName, email: users.email }).from(users),
      ]);

      const userMap = new Map(allUsers.map((u) => [u.id, u]));

      const enriched = logs
        .map((log) => {
          const actor = log.actorUserId ? userMap.get(log.actorUserId) : null;
          return {
            ...log,
            actorName: actor?.displayName || 'النظام',
            actorEmail: actor?.email || '',
          };
        })
        .filter((log) => {
          if (actionFilter && log.action !== actionFilter) return false;
          if (roleFilter && log.actorRole !== roleFilter) return false;
          if (entityTypeFilter && log.entityType !== entityTypeFilter) return false;
          if (q) {
            const hay = `${log.actorName} ${log.actorEmail} ${log.action} ${log.entityType} ${log.entityId} ${JSON.stringify(log.details || {})}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .slice(0, limit);

      const distinctActions = Array.from(new Set(logs.map((l) => l.action))).sort();
      const distinctEntityTypes = Array.from(new Set(logs.map((l) => l.entityType))).sort();

      res.json({
        logs: enriched,
        totalReturned: enriched.length,
        availableActions: distinctActions,
        availableEntityTypes: distinctEntityTypes,
      });
    } catch (err) {
      console.error('GET /admin/audit-logs error:', err);
      res.status(500).json({ error: 'تعذر تحميل سجل العمليات.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 4. Subscription Plans CRUD (PostgreSQL-backed + Optimistic Concurrency + Idempotency)
// ---------------------------------------------------------------------------

router.get(
  '/plans',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      await ensureDefaultSubscriptionPlans(req.authCtx!.userId);
      const [plans, subs] = await Promise.all([
        db
          .select()
          .from(subscriptionPlans)
          .orderBy(asc(subscriptionPlans.sortOrder), desc(subscriptionPlans.createdAt)),
        db.select().from(userSubscriptions),
      ]);

      const payload = plans.map((p) => ({
        ...p,
        subscribersCount: subs.filter((s) => s.planId === p.id).length,
        activeSubscribersCount: subs.filter(
          (s) => s.planId === p.id && (s.status === 'active' || s.status === 'trial')
        ).length,
      }));

      res.json({ plans: payload });
    } catch (err) {
      console.error('GET /admin/plans error:', err);
      res.status(500).json({ error: 'تعذر تحميل خطط الاشتراك.' });
    }
  }
);

router.post(
  '/plans',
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
        path: '/api/admin/plans',
      });
      if (cached) {
        return res.status(cached.statusCode).json(cached.body);
      }

      const {
        code,
        name,
        description,
        priceMonthly,
        currency,
        billingCycle,
        maxStudents,
        aiQuotaDaily,
        features,
        isActive,
      } = req.body || {};

      const cleanName = String(name || '').trim();
      const rawCode = String(code || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '_');
      const cleanCode = rawCode || `plan_${Date.now().toString(36)}`;

      if (!cleanName) {
        return res.status(400).json({ error: 'اسم خطة الاشتراك مطلوب.' });
      }

      const duplicate = await db
        .select({ id: subscriptionPlans.id })
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.code, cleanCode))
        .limit(1);
      if (duplicate.length > 0) {
        return res.status(409).json({ error: 'يوجد خطة اشتراك أخرى بنفس الرمز التعريفي.' });
      }

      const cycle = VALID_BILLING_CYCLES.has(String(billingCycle)) ? String(billingCycle) : 'monthly';
      const parsedPrice = Math.max(0, Math.round(Number(priceMonthly || 0)));
      const parsedMaxStudents = Math.max(1, Math.min(100, Math.round(Number(maxStudents || 1))));
      const parsedAiQuota = Math.max(5, Math.min(10000, Math.round(Number(aiQuotaDaily || 50))));
      const cleanFeatures = Array.isArray(features)
        ? features.map((f) => String(f).trim()).filter(Boolean).slice(0, 15)
        : [];

      const inserted = await db
        .insert(subscriptionPlans)
        .values({
          code: cleanCode,
          name: cleanName,
          description: String(description || '').trim(),
          priceMonthly: parsedPrice,
          currency: String(currency || 'SAR').trim().slice(0, 8) || 'SAR',
          billingCycle: cycle,
          maxStudents: parsedMaxStudents,
          aiQuotaDaily: parsedAiQuota,
          featuresJson: cleanFeatures,
          isActive: isActive !== false,
          createdBy: ctx.userId,
        })
        .returning();

      const plan = inserted[0];
      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'create_subscription_plan',
        entityType: 'subscription_plan',
        entityId: plan.id,
        details: { code: plan.code, name: plan.name, priceMonthly: plan.priceMonthly },
      });

      const responseBody = { plan };
      await saveIdempotentResponse({
        key: idemKey,
        actorUserId: ctx.userId,
        method: 'POST',
        path: '/api/admin/plans',
        statusCode: 201,
        body: responseBody,
      });

      res.status(201).json(responseBody);
    } catch (err) {
      console.error('POST /admin/plans error:', err);
      res.status(500).json({ error: 'تعذر إنشاء خطة الاشتراك.' });
    }
  }
);

router.patch(
  '/plans/:id',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const existingRows = await db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.id, id))
        .limit(1);
      const existing = existingRows[0];
      if (!existing) {
        return res.status(404).json({ error: 'خطة الاشتراك غير موجودة.' });
      }

      const body = req.body || {};
      if (
        body.expectedVersion !== undefined &&
        Number(body.expectedVersion) !== existing.version
      ) {
        return res.status(409).json({
          code: 'VERSION_CONFLICT',
          error: 'تم تعديل خطة الاشتراك من جلسة أخرى. يرجى تحديث البيانات ثم إعادة المحاولة.',
          latest: existing,
        });
      }

      const cycle =
        body.billingCycle && VALID_BILLING_CYCLES.has(String(body.billingCycle))
          ? String(body.billingCycle)
          : existing.billingCycle;

      const updated = await db
        .update(subscriptionPlans)
        .set({
          name: body.name !== undefined ? String(body.name).trim() || existing.name : existing.name,
          description:
            body.description !== undefined ? String(body.description).trim() : existing.description,
          priceMonthly:
            body.priceMonthly !== undefined
              ? Math.max(0, Math.round(Number(body.priceMonthly)))
              : existing.priceMonthly,
          currency:
            body.currency !== undefined
              ? String(body.currency).trim().slice(0, 8) || existing.currency
              : existing.currency,
          billingCycle: cycle,
          maxStudents:
            body.maxStudents !== undefined
              ? Math.max(1, Math.min(100, Math.round(Number(body.maxStudents))))
              : existing.maxStudents,
          aiQuotaDaily:
            body.aiQuotaDaily !== undefined
              ? Math.max(5, Math.min(10000, Math.round(Number(body.aiQuotaDaily))))
              : existing.aiQuotaDaily,
          featuresJson: Array.isArray(body.features)
            ? body.features.map((f: unknown) => String(f).trim()).filter(Boolean).slice(0, 15)
            : existing.featuresJson,
          isActive: typeof body.isActive === 'boolean' ? body.isActive : existing.isActive,
          version: existing.version + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(subscriptionPlans.id, id), eq(subscriptionPlans.version, existing.version)))
        .returning();

      if (!updated[0]) {
        const latest = await db
          .select()
          .from(subscriptionPlans)
          .where(eq(subscriptionPlans.id, id))
          .limit(1);
        return res.status(409).json({
          code: 'VERSION_CONFLICT',
          error: 'حدث تعارض في حفظ خطة الاشتراك بسبب تعديل متزامن. يرجى التحديث وإعادة المحاولة.',
          latest: latest[0] ?? null,
        });
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_subscription_plan',
        entityType: 'subscription_plan',
        entityId: id,
        details: { version: updated[0].version, isActive: updated[0].isActive },
      });

      res.json({ plan: updated[0] });
    } catch (err) {
      console.error('PATCH /admin/plans/:id error:', err);
      res.status(500).json({ error: 'تعذر تحديث خطة الاشتراك.' });
    }
  }
);

router.delete(
  '/plans/:id',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const linked = await db
        .select({ id: userSubscriptions.id })
        .from(userSubscriptions)
        .where(eq(userSubscriptions.planId, id))
        .limit(1);
      if (linked.length > 0) {
        return res.status(409).json({
          error: 'لا يمكن حذف خطة مرتبطة باشتراكات مستخدمين حالية. يمكنك تعطيلها بدلاً من ذلك.',
        });
      }

      const deleted = await db
        .delete(subscriptionPlans)
        .where(eq(subscriptionPlans.id, id))
        .returning();
      if (!deleted[0]) {
        return res.status(404).json({ error: 'خطة الاشتراك غير موجودة.' });
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'delete_subscription_plan',
        entityType: 'subscription_plan',
        entityId: id,
        details: { code: deleted[0].code, name: deleted[0].name },
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /admin/plans/:id error:', err);
      res.status(500).json({ error: 'تعذر حذف خطة الاشتراك.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 5. User Subscriptions CRUD
// ---------------------------------------------------------------------------

router.get(
  '/subscriptions',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      await ensureDefaultSubscriptionPlans(req.authCtx!.userId);
      const statusFilter = String(req.query.status || '').trim();
      const q = String(req.query.q || '').trim().toLowerCase();

      const [allSubs, allPlans, allUsers] = await Promise.all([
        db.select().from(userSubscriptions).orderBy(desc(userSubscriptions.updatedAt)),
        db.select().from(subscriptionPlans),
        db
          .select({
            id: users.id,
            displayName: users.displayName,
            email: users.email,
            role: users.role,
          })
          .from(users),
      ]);

      const planMap = new Map(allPlans.map((p) => [p.id, p]));
      const userMap = new Map(allUsers.map((u) => [u.id, u]));

      const enriched = allSubs
        .map((sub) => {
          const user = userMap.get(sub.userId);
          const plan = planMap.get(sub.planId);
          return {
            ...sub,
            userName: user?.displayName || 'مستخدم',
            userEmail: user?.email || '',
            userRole: user?.role || '',
            planName: plan?.name || 'خطة غير معروفة',
            planCode: plan?.code || '',
            planPriceMonthly: plan?.priceMonthly ?? 0,
            planCurrency: plan?.currency || 'SAR',
          };
        })
        .filter((item) => {
          if (statusFilter && item.status !== statusFilter) return false;
          if (q) {
            const hay = `${item.userName} ${item.userEmail} ${item.planName} ${item.notes}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

      res.json({ subscriptions: enriched });
    } catch (err) {
      console.error('GET /admin/subscriptions error:', err);
      res.status(500).json({ error: 'تعذر تحميل اشتراكات المستخدمين.' });
    }
  }
);

router.post(
  '/subscriptions',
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
        path: '/api/admin/subscriptions',
      });
      if (cached) {
        return res.status(cached.statusCode).json(cached.body);
      }

      const { userId, planId, status, startsAt, endsAt, autoRenew, notes } = req.body || {};
      const targetUserId = Number(userId);
      const targetPlanId = Number(planId);
      if (!targetUserId || !targetPlanId) {
        return res.status(400).json({ error: 'يرجى اختيار المستخدم وخطة الاشتراك.' });
      }

      const [userRows, planRows] = await Promise.all([
        db.select({ id: users.id }).from(users).where(eq(users.id, targetUserId)).limit(1),
        db
          .select({ id: subscriptionPlans.id })
          .from(subscriptionPlans)
          .where(eq(subscriptionPlans.id, targetPlanId))
          .limit(1),
      ]);
      if (!userRows[0]) return res.status(404).json({ error: 'المستخدم غير موجود.' });
      if (!planRows[0]) return res.status(404).json({ error: 'خطة الاشتراك غير موجودة.' });

      const cleanStatus = VALID_SUB_STATUSES.has(String(status)) ? String(status) : 'active';

      // Prevent duplicate active/trial subscription for same user + plan
      if (cleanStatus === 'active' || cleanStatus === 'trial') {
        const existingActive = await db
          .select({ id: userSubscriptions.id })
          .from(userSubscriptions)
          .where(
            and(
              eq(userSubscriptions.userId, targetUserId),
              eq(userSubscriptions.planId, targetPlanId),
              eq(userSubscriptions.status, cleanStatus)
            )
          )
          .limit(1);
        if (existingActive.length > 0) {
          return res.status(409).json({
            error: 'يمتلك هذا المستخدم اشتراكاً نشطاً في نفس الخطة بالفعل.',
          });
        }
      }

      const inserted = await db
        .insert(userSubscriptions)
        .values({
          userId: targetUserId,
          planId: targetPlanId,
          status: cleanStatus,
          startsAt: startsAt ? new Date(startsAt) : new Date(),
          endsAt: endsAt ? new Date(endsAt) : null,
          autoRenew: autoRenew !== false,
          notes: String(notes || '').trim(),
          assignedBy: ctx.userId,
        })
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'create_user_subscription',
        entityType: 'user_subscription',
        entityId: inserted[0].id,
        details: { userId: targetUserId, planId: targetPlanId, status: cleanStatus },
      });

      const responseBody = { subscription: inserted[0] };
      await saveIdempotentResponse({
        key: idemKey,
        actorUserId: ctx.userId,
        method: 'POST',
        path: '/api/admin/subscriptions',
        statusCode: 201,
        body: responseBody,
      });

      res.status(201).json(responseBody);
    } catch (err) {
      console.error('POST /admin/subscriptions error:', err);
      res.status(500).json({ error: 'تعذر تعيين الاشتراك للمستخدم.' });
    }
  }
);

router.patch(
  '/subscriptions/:id',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const rows = await db
        .select()
        .from(userSubscriptions)
        .where(eq(userSubscriptions.id, id))
        .limit(1);
      const existing = rows[0];
      if (!existing) {
        return res.status(404).json({ error: 'الاشتراك غير موجود.' });
      }

      const body = req.body || {};
      if (
        body.expectedVersion !== undefined &&
        Number(body.expectedVersion) !== existing.version
      ) {
        return res.status(409).json({
          code: 'VERSION_CONFLICT',
          error: 'تم تحديث بيانات الاشتراك من جلسة أخرى. يرجى تحديث القائمة أولاً.',
          latest: existing,
        });
      }

      const nextStatus =
        body.status && VALID_SUB_STATUSES.has(String(body.status))
          ? String(body.status)
          : existing.status;

      const updated = await db
        .update(userSubscriptions)
        .set({
          planId: body.planId ? Number(body.planId) : existing.planId,
          status: nextStatus,
          endsAt:
            body.endsAt !== undefined
              ? body.endsAt
                ? new Date(body.endsAt)
                : null
              : existing.endsAt,
          autoRenew: typeof body.autoRenew === 'boolean' ? body.autoRenew : existing.autoRenew,
          notes: body.notes !== undefined ? String(body.notes).trim() : existing.notes,
          version: existing.version + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(userSubscriptions.id, id), eq(userSubscriptions.version, existing.version)))
        .returning();

      if (!updated[0]) {
        return res.status(409).json({
          code: 'VERSION_CONFLICT',
          error: 'حدث تعديل متزامن على الاشتراك. يرجى التحديث وإعادة المحاولة.',
        });
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_user_subscription',
        entityType: 'user_subscription',
        entityId: id,
        details: { status: updated[0].status, planId: updated[0].planId },
      });

      res.json({ subscription: updated[0] });
    } catch (err) {
      console.error('PATCH /admin/subscriptions/:id error:', err);
      res.status(500).json({ error: 'تعذر تحديث الاشتراك.' });
    }
  }
);

router.delete(
  '/subscriptions/:id',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const deleted = await db
        .delete(userSubscriptions)
        .where(eq(userSubscriptions.id, id))
        .returning();
      if (!deleted[0]) {
        return res.status(404).json({ error: 'الاشتراك غير موجود.' });
      }
      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'delete_user_subscription',
        entityType: 'user_subscription',
        entityId: id,
        details: { userId: deleted[0].userId, planId: deleted[0].planId },
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /admin/subscriptions/:id error:', err);
      res.status(500).json({ error: 'تعذر حذف الاشتراك.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 6. Platform System Settings & Live Integrations Status
// ---------------------------------------------------------------------------

async function getOrCreateGeneralSettings() {
  const rows = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'general'))
    .limit(1);
  if (rows[0]) return rows[0];

  const inserted = await db
    .insert(platformSettings)
    .values({
      key: 'general',
      valueJson: DEFAULT_PLATFORM_SETTINGS,
      version: 1,
    })
    .onConflictDoNothing()
    .returning();
  if (inserted[0]) return inserted[0];

  const refetched = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'general'))
    .limit(1);
  return refetched[0];
}

router.get(
  '/settings',
  requireAuth,
  requireRoles(['admin']),
  async (_req, res) => {
    try {
      const [row, storage, dbCheck] = await Promise.all([
        getOrCreateGeneralSettings(),
        getStorageStatus(),
        db.execute(sql`SELECT 1`).then(() => 'connected').catch(() => 'error'),
      ]);

      const emailStatus = getSafeEmailConfigStatus();
      res.json({
        settings: {
          ...DEFAULT_PLATFORM_SETTINGS,
          ...(row?.valueJson || {}),
        },
        version: row?.version ?? 1,
        updatedAt: row?.updatedAt ?? null,
        integrations: {
          database: dbCheck,
          geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
          liveVoiceEnabled: Boolean(process.env.GEMINI_API_KEY),
          storageMode: storage.mode,
          storageDetail: storage.bucketName || 'تخزين دائم محلي/سحابي',
          email: emailStatus,
        },
      });
    } catch (err) {
      console.error('GET /admin/settings error:', err);
      res.status(500).json({ error: 'تعذر تحميل إعدادات النظام.' });
    }
  }
);

router.patch(
  '/settings',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const existing = await getOrCreateGeneralSettings();
      const body = req.body || {};

      if (
        body.expectedVersion !== undefined &&
        Number(body.expectedVersion) !== existing.version
      ) {
        return res.status(409).json({
          code: 'VERSION_CONFLICT',
          error: 'تم تعديل إعدادات النظام من جلسة أخرى. يرجى إعادة التحميل قبل الحفظ.',
          latest: {
            settings: { ...DEFAULT_PLATFORM_SETTINGS, ...(existing.valueJson || {}) },
            version: existing.version,
            updatedAt: existing.updatedAt,
          },
        });
      }

      const incoming = (body.settings || body) as Record<string, unknown>;
      const merged: Record<string, unknown> = {
        ...DEFAULT_PLATFORM_SETTINGS,
        ...(existing.valueJson || {}),
        platformName:
          typeof incoming.platformName === 'string' && incoming.platformName.trim()
            ? incoming.platformName.trim().slice(0, 80)
            : (existing.valueJson?.platformName ?? DEFAULT_PLATFORM_SETTINGS.platformName),
        supportEmail:
          typeof incoming.supportEmail === 'string'
            ? incoming.supportEmail.trim().slice(0, 120)
            : (existing.valueJson?.supportEmail ?? ''),
        supportPhone:
          typeof incoming.supportPhone === 'string'
            ? incoming.supportPhone.trim().slice(0, 40)
            : (existing.valueJson?.supportPhone ?? ''),
        defaultAcademicYear:
          typeof incoming.defaultAcademicYear === 'string' && incoming.defaultAcademicYear.trim()
            ? incoming.defaultAcademicYear.trim().slice(0, 32)
            : (existing.valueJson?.defaultAcademicYear ?? '2026-2027'),
        allowSelfRegistration:
          typeof incoming.allowSelfRegistration === 'boolean'
            ? incoming.allowSelfRegistration
            : Boolean(existing.valueJson?.allowSelfRegistration ?? true),
        requireContentReviewBeforePublish:
          typeof incoming.requireContentReviewBeforePublish === 'boolean'
            ? incoming.requireContentReviewBeforePublish
            : Boolean(existing.valueJson?.requireContentReviewBeforePublish ?? true),
        maintenanceMode:
          typeof incoming.maintenanceMode === 'boolean'
            ? incoming.maintenanceMode
            : Boolean(existing.valueJson?.maintenanceMode ?? false),
        autoSyncIntervalSeconds:
          incoming.autoSyncIntervalSeconds !== undefined
            ? Math.max(10, Math.min(300, Math.round(Number(incoming.autoSyncIntervalSeconds))))
            : Number(existing.valueJson?.autoSyncIntervalSeconds ?? 25),
        defaultAiQuotaDaily:
          incoming.defaultAiQuotaDaily !== undefined
            ? Math.max(5, Math.min(10000, Math.round(Number(incoming.defaultAiQuotaDaily))))
            : Number(existing.valueJson?.defaultAiQuotaDaily ?? 50),
        allowExternalAiProcessing:
          typeof incoming.allowExternalAiProcessing === 'boolean'
            ? incoming.allowExternalAiProcessing
            : Boolean(existing.valueJson?.allowExternalAiProcessing ?? true),
      };

      const updated = await db
        .update(platformSettings)
        .set({
          valueJson: merged,
          version: existing.version + 1,
          updatedBy: ctx.userId,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(platformSettings.id, existing.id),
            eq(platformSettings.version, existing.version)
          )
        )
        .returning();

      if (!updated[0]) {
        return res.status(409).json({
          code: 'VERSION_CONFLICT',
          error: 'حدث تعديل متزامن على إعدادات النظام. يرجى التحديث وإعادة المحاولة.',
        });
      }

      invalidatePlatformSettingsCache();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_platform_settings',
        entityType: 'platform_settings',
        entityId: 'general',
        details: { version: updated[0].version },
      });

      res.json({
        settings: updated[0].valueJson,
        version: updated[0].version,
        updatedAt: updated[0].updatedAt,
        message: 'تم حفظ إعدادات النظام بنجاح.',
      });
    } catch (err) {
      console.error('PATCH /admin/settings error:', err);
      res.status(500).json({ error: 'تعذر حفظ إعدادات النظام.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 7. Logical Backup Snapshot Export & Read-Only Restore Integrity Dry-Run
// ---------------------------------------------------------------------------

router.get(
  '/backup/snapshot',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const [
        allGrades,
        allTerms,
        allSubjects,
        allUnits,
        allLessons,
        allBooks,
        allAssessments,
        allQuestions,
        allModels3d,
        allSettings,
        allUsersSafe,
        allStudentsSafe,
      ] = await Promise.all([
        db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
        db.select().from(academicTerms).orderBy(asc(academicTerms.id)),
        db.select().from(subjects).orderBy(asc(subjects.id)),
        db.select().from(units).orderBy(asc(units.id)),
        db.select().from(lessons).orderBy(asc(lessons.id)),
        db.select().from(books).orderBy(asc(books.id)),
        db.select().from(assessments).orderBy(asc(assessments.id)),
        db.select().from(questions).orderBy(asc(questions.id)),
        db.select().from(models3d).orderBy(asc(models3d.id)),
        db.select().from(platformSettings).orderBy(asc(platformSettings.id)),
        // Explicitly omit passwordHash from backup exports
        db
          .select({
            id: users.id,
            uid: users.uid,
            email: users.email,
            username: users.username,
            displayName: users.displayName,
            role: users.role,
            gradeLevel: users.gradeLevel,
            timezone: users.timezone,
            isActive: users.isActive,
            createdAt: users.createdAt,
          })
          .from(users)
          .orderBy(asc(users.id)),
        // Explicitly omit accessPinHash from backup exports
        db
          .select({
            id: studentProfiles.id,
            userId: studentProfiles.userId,
            displayName: studentProfiles.displayName,
            gradeLevel: studentProfiles.gradeLevel,
            gradeLevelId: studentProfiles.gradeLevelId,
            points: studentProfiles.points,
            status: studentProfiles.status,
            createdAt: studentProfiles.createdAt,
          })
          .from(studentProfiles)
          .orderBy(asc(studentProfiles.id)),
      ]);

      const data: Record<string, unknown[]> = {
        gradeLevels: allGrades,
        academicTerms: allTerms,
        subjects: allSubjects,
        units: allUnits,
        lessons: allLessons,
        books: allBooks,
        assessments: allAssessments,
        questions: allQuestions,
        models3d: allModels3d,
        platformSettings: allSettings,
        users: allUsersSafe,
        studentProfiles: allStudentsSafe,
      };

      const counts: Record<string, number> = {};
      for (const [k, rows] of Object.entries(data)) {
        counts[k] = rows.length;
      }

      const snapshot = {
        schemaVersion: 1,
        service: 'FAHEEM AI',
        generatedAt: new Date().toISOString(),
        counts,
        data,
        sha256: computeBackupChecksum(data),
      };

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'admin_exported_backup_snapshot',
        entityType: 'system_backup',
        entityId: snapshot.sha256.slice(0, 16),
        details: { counts },
      });

      res.json({ snapshot });
    } catch (err) {
      console.error('GET /admin/backup/snapshot error:', err);
      res.status(500).json({ error: 'تعذر إنشاء النسخة الاحتياطية.' });
    }
  }
);

router.post(
  '/backup/verify',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const candidate = req.body?.snapshot ?? req.body;
      const result = verifyBackupSnapshotIntegrity(candidate);

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'admin_verified_backup_snapshot',
        entityType: 'system_backup',
        entityId: result.valid ? 'valid' : 'invalid',
        details: {
          valid: result.valid,
          checksumMatches: Boolean(result.checksumMatches),
          tableCounts: result.tableCounts ?? {},
        },
      });

      if (!result.valid) {
        return res.status(400).json(result);
      }

      res.json({
        ...result,
        dryRunOnly: true,
        message: 'تم التحقق من سلامة النسخة الاحتياطية وتطابق توقيع SHA-256 وخلوها من كلمات المرور بنجاح.',
      });
    } catch (err) {
      console.error('POST /admin/backup/verify error:', err);
      res.status(500).json({ error: 'تعذر التحقق من ملف النسخة الاحتياطية.' });
    }
  }
);

export default router;
