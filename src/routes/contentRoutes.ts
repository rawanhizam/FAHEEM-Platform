import { Router } from 'express';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicTerms,
  books,
  contentSources,
  contentVersions,
  enrollments,
  gradeLevels,
  learningProgress,
  learningResources,
  lessons,
  lessonVersions,
  levels,
  mediaAssets,
  notifications,
  studentProfiles,
  subjects,
  units,
} from '../db/schema.ts';
import {
  type AuthRequest,
  forbidGuardianOnlyLearningTools,
  requireAuth,
  requireRoles,
  writeAuditLog,
} from '../services/server/auth.ts';
import { canManageContent } from '../services/domain/access.ts';
import {
  canStudentAccessCurriculumItem,
  matchGradeOrderFromText,
} from '../services/domain/curriculum.ts';
import {
  ensureGradesTermsAndBackfill,
  getStudentAccessScope,
} from '../services/server/curriculumLibrary.ts';
import { isLessonUnlockedForStudent } from '../services/domain/progress.ts';
import { extractSourceContent } from '../services/server/fileParser.ts';
import {
  ALLOWED_WORKFLOW_STATUSES,
  normalizeWorkflowStatus,
} from '../services/domain/workflowStatus.ts';
import {
  lookupIdempotentResponse,
  readIdempotencyKey,
  saveIdempotentResponse,
} from '../services/server/idempotency.ts';
import { getRuntimePlatformSettings } from '../services/server/platformSettings.ts';

const WORKFLOW_STATUS_SET = new Set<string>(ALLOWED_WORKFLOW_STATUSES);

async function resolveGradeAndTerm(params: {
  gradeLevelId?: number | null;
  academicTermId?: number | null;
  gradeLevelText?: string | null;
  termNumber?: number | null;
}): Promise<{ gradeLevelId: number; academicTermId: number; gradeName: string }> {
  await ensureGradesTermsAndBackfill();
  const [allGrades, allTerms] = await Promise.all([
    db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
    db.select().from(academicTerms),
  ]);

  let grade = params.gradeLevelId
    ? allGrades.find((g) => g.id === Number(params.gradeLevelId))
    : undefined;

  if (!grade && params.academicTermId) {
    const t = allTerms.find((x) => x.id === Number(params.academicTermId));
    if (t) grade = allGrades.find((g) => g.id === t.gradeLevelId);
  }

  if (!grade && params.gradeLevelText) {
    const matchedOrder = matchGradeOrderFromText(params.gradeLevelText);
    if (matchedOrder) {
      grade = allGrades.find((g) => g.orderIndex === matchedOrder);
    }
  }

  if (!grade) {
    grade = allGrades.find((g) => g.orderIndex === 5) ?? allGrades[0];
  }

  let term = params.academicTermId
    ? allTerms.find(
        (t) => t.id === Number(params.academicTermId) && t.gradeLevelId === grade!.id
      )
    : undefined;

  if (!term) {
    const desiredNum = params.termNumber === 2 ? 2 : 1;
    term =
      allTerms.find((t) => t.gradeLevelId === grade!.id && t.termNumber === desiredNum) ??
      allTerms.find((t) => t.gradeLevelId === grade!.id);
  }

  return {
    gradeLevelId: grade.id,
    academicTermId: term!.id,
    gradeName: grade.name,
  };
}

const router = Router();

// Lightweight real PostgreSQL watermark for cross-role / cross-tab synchronization
router.get('/sync-token', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const isEditor = canManageContent(ctx.roles);
    const isAdmin = ctx.roles.includes('admin');

    const [
      subjAgg,
      unitAgg,
      lessonAgg,
      bookAgg,
      assetAgg,
      assessmentAgg,
      schedAggAll,
      model3dAgg,
      runtimeSettings,
    ] = await Promise.all([
      db.execute(
        isEditor
          ? sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM subjects`
          : sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM subjects WHERE status = 'published'`
      ),
      db.execute(sql`SELECT count(*)::int AS cnt, max(id)::int AS latest_id FROM units`),
      db.execute(
        isEditor
          ? sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM lessons`
          : sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM lessons WHERE status = 'published'`
      ),
      db.execute(
        isEditor
          ? sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM books`
          : sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM books WHERE status = 'published'`
      ),
      db.execute(
        isEditor
          ? sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM media_assets`
          : sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM media_assets WHERE status = 'published'`
      ),
      db.execute(
        isEditor
          ? sql`SELECT count(*)::int AS cnt, max(created_at) AS latest FROM assessments`
          : sql`SELECT count(*)::int AS cnt, max(created_at) AS latest FROM assessments WHERE status = 'published'`
      ),
      db.execute(
        isEditor
          ? sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM class_schedules`
          : sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM class_schedules WHERE status = 'active'`
      ),
      db.execute(
        isEditor
          ? sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM models_3d`
          : sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM models_3d WHERE library_scope = 'public' AND is_published = true`
      ),
      getRuntimePlatformSettings(),
    ]);

    const parts: string[] = [];
    for (const r of [subjAgg, lessonAgg, bookAgg, assetAgg, assessmentAgg, schedAggAll, model3dAgg]) {
      const row = (r.rows?.[0] || {}) as { cnt?: number; latest?: string | Date | null };
      const ts = row.latest ? new Date(row.latest).getTime() : 0;
      parts.push(`${row.cnt ?? 0}:${ts}`);
    }
    const unitRow = (unitAgg.rows?.[0] || {}) as { cnt?: number; latest_id?: number | null };
    parts.push(`u:${unitRow.cnt ?? 0}:${unitRow.latest_id ?? 0}`);

    if (isAdmin) {
      const [userAgg, subAgg, auditAgg] = await Promise.all([
        db.execute(sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM users`),
        db.execute(sql`SELECT count(*)::int AS cnt, max(updated_at) AS latest FROM user_subscriptions`),
        db.execute(sql`SELECT max(id)::int AS latest_id FROM audit_logs`),
      ]);
      for (const r of [userAgg, subAgg]) {
        const row = (r.rows?.[0] || {}) as { cnt?: number; latest?: string | Date | null };
        parts.push(`${row.cnt ?? 0}:${row.latest ? new Date(row.latest).getTime() : 0}`);
      }
      const auditRow = (auditAgg.rows?.[0] || {}) as { latest_id?: number | null };
      parts.push(`audit:${auditRow.latest_id ?? 0}`);
    }

    res.json({
      token: parts.join('|'),
      serverTime: new Date().toISOString(),
      recommendedPollSeconds: runtimeSettings.autoSyncIntervalSeconds,
    });
  } catch (err) {
    console.error('GET /content/sync-token error:', err);
    res.status(500).json({ error: 'تعذر التحقق من حالة المزامنة.' });
  }
});

router.get('/subjects', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    await ensureGradesTermsAndBackfill();
    const ctx = req.authCtx!;
    const isEditor = canManageContent(ctx.roles);
    const activeStudentId = ctx.activeStudentId;

    const gradeFilter = req.query.gradeLevelId ? Number(req.query.gradeLevelId) : null;
    const termFilter = req.query.academicTermId ? Number(req.query.academicTermId) : null;

    const [
      allSubjects,
      allUnits,
      allLevels,
      allLessons,
      allGrades,
      allTerms,
      allBooks,
      allAssets,
      allResources,
    ] = await Promise.all([
      db.select().from(subjects).orderBy(asc(subjects.sortOrder), desc(subjects.createdAt)),
      db.select().from(units).orderBy(asc(units.sortOrder)),
      db.select().from(levels).orderBy(asc(levels.sortOrder)),
      db.select().from(lessons).orderBy(asc(lessons.sortOrder)),
      db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
      db.select().from(academicTerms),
      db.select().from(books).orderBy(asc(books.sortOrder), desc(books.createdAt)),
      db.select().from(mediaAssets).orderBy(desc(mediaAssets.updatedAt)),
      db.select().from(learningResources).orderBy(asc(learningResources.sortOrder)),
    ]);

    const gradeMap = new Map(allGrades.map((g) => [g.id, g]));
    const termMap = new Map(allTerms.map((t) => [t.id, t]));
    const assetMap = new Map(allAssets.map((a) => [a.id, a]));

    let completedLessonIds = new Set<number>();
    const studentScope = !isEditor
      ? await getStudentAccessScope(activeStudentId)
      : { studentGradeLevelId: null, gradeLevelName: null, enrollments: [] };

    if (activeStudentId) {
      const progRows = await db
        .select()
        .from(learningProgress)
        .where(eq(learningProgress.studentId, activeStudentId));
      completedLessonIds = new Set(
        progRows.filter((p) => p.status === 'completed').map((p) => p.lessonId)
      );
    }

    const visibleSubjects = allSubjects.filter((s) => {
      if (
        !canStudentAccessCurriculumItem({
          isEditor,
          studentGradeLevelId: studentScope.studentGradeLevelId,
          enrollments: studentScope.enrollments,
          item: {
            gradeLevelId: s.gradeLevelId,
            academicTermId: s.academicTermId,
            subjectId: s.id,
            status: s.status,
          },
        })
      ) {
        return false;
      }
      if (gradeFilter && s.gradeLevelId !== gradeFilter) return false;
      if (termFilter && s.academicTermId !== termFilter) return false;
      return true;
    });

    const payload = visibleSubjects.map((subj) => {
      const subjLevels = allLevels.filter((l) => l.subjectId === subj.id);
      const subjUnits = allUnits.filter((u) => u.subjectId === subj.id);

      const subjBooks = allBooks
        .filter(
          (b) =>
            b.subjectId === subj.id &&
            canStudentAccessCurriculumItem({
              isEditor,
              studentGradeLevelId: studentScope.studentGradeLevelId,
              enrollments: studentScope.enrollments,
              item: {
                gradeLevelId: b.gradeLevelId,
                academicTermId: b.academicTermId,
                subjectId: b.subjectId,
                status: b.status,
              },
            })
        )
        .map((b) => {
          const fullAsset = allAssets.find(
            (a) =>
              (a.bookId === b.id || (a.bookId === null && a.subjectId === subj.id)) &&
              a.assetKind === 'full_book' &&
              canStudentAccessCurriculumItem({
                isEditor,
                studentGradeLevelId: studentScope.studentGradeLevelId,
                enrollments: studentScope.enrollments,
                item: {
                  gradeLevelId: a.gradeLevelId,
                  academicTermId: a.academicTermId,
                  subjectId: a.subjectId,
                  status: a.status,
                },
              })
          );
          return {
            ...b,
            fullBookAsset: fullAsset
              ? {
                  id: fullAsset.id,
                  title: fullAsset.title,
                  originalFilename: fullAsset.originalFilename,
                  mimeType: fullAsset.mimeType,
                  sizeBytes: fullAsset.sizeBytes,
                  version: fullAsset.version,
                  status: fullAsset.status,
                  downloadUrl: `/api/library/assets/${fullAsset.id}/download`,
                }
              : null,
          };
        });

      const subjAssets = allAssets
        .filter(
          (a) =>
            a.subjectId === subj.id &&
            canStudentAccessCurriculumItem({
              isEditor,
              studentGradeLevelId: studentScope.studentGradeLevelId,
              enrollments: studentScope.enrollments,
              item: {
                gradeLevelId: a.gradeLevelId,
                academicTermId: a.academicTermId,
                subjectId: a.subjectId,
                status: a.status,
              },
            })
        )
        .map((a) => ({
          id: a.id,
          title: a.title,
          assetKind: a.assetKind,
          originalFilename: a.originalFilename,
          mimeType: a.mimeType,
          sizeBytes: a.sizeBytes,
          bookId: a.bookId,
          unitId: a.unitId,
          lessonId: a.lessonId,
          status: a.status,
          version: a.version,
          downloadUrl: `/api/library/assets/${a.id}/download`,
        }));

      const subjResources = allResources
        .filter(
          (r) =>
            r.subjectId === subj.id &&
            canStudentAccessCurriculumItem({
              isEditor,
              studentGradeLevelId: studentScope.studentGradeLevelId,
              enrollments: studentScope.enrollments,
              item: {
                gradeLevelId: r.gradeLevelId,
                academicTermId: r.academicTermId,
                subjectId: r.subjectId,
                status: r.status,
              },
            })
        )
        .map((r) => {
          const linkedAsset = r.mediaAssetId ? assetMap.get(r.mediaAssetId) : null;
          return {
            ...r,
            downloadUrl: linkedAsset ? `/api/library/assets/${linkedAsset.id}/download` : null,
            linkedFilename: linkedAsset?.originalFilename ?? null,
          };
        });

      const subjLessons = allLessons
        .filter((l) => l.subjectId === subj.id && (isEditor || l.status === 'published'))
        .map((l) => {
          const linkedPdf = l.pdfAssetId
            ? assetMap.get(l.pdfAssetId) ?? null
            : allAssets.find((a) => a.lessonId === l.id && a.assetKind === 'lesson_file') ?? null;
          const canSeePdf =
            linkedPdf &&
            canStudentAccessCurriculumItem({
              isEditor,
              studentGradeLevelId: studentScope.studentGradeLevelId,
              enrollments: studentScope.enrollments,
              item: {
                gradeLevelId: linkedPdf.gradeLevelId,
                academicTermId: linkedPdf.academicTermId,
                subjectId: linkedPdf.subjectId,
                status: linkedPdf.status,
              },
            });
          return {
            id: l.id,
            subjectId: l.subjectId,
            bookId: l.bookId,
            unitId: l.unitId,
            title: l.title,
            description: l.description || '',
            objectives: l.objectives,
            estimatedMinutes: l.estimatedMinutes,
            startPage: l.startPage ?? null,
            endPage: l.endPage ?? null,
            pdfAssetId: canSeePdf ? linkedPdf!.id : null,
            splitError: isEditor ? l.splitError ?? null : null,
            lessonPdfAsset: canSeePdf
              ? {
                  id: linkedPdf!.id,
                  title: linkedPdf!.title,
                  assetKind: linkedPdf!.assetKind,
                  originalFilename: linkedPdf!.originalFilename,
                  mimeType: linkedPdf!.mimeType,
                  sizeBytes: linkedPdf!.sizeBytes,
                  bookId: linkedPdf!.bookId,
                  lessonId: linkedPdf!.lessonId,
                  status: linkedPdf!.status,
                  version: linkedPdf!.version,
                  downloadUrl: `/api/library/assets/${linkedPdf!.id}/download`,
                }
              : null,
            prerequisiteLessonId: l.prerequisiteLessonId,
            status: l.status,
            version: l.version,
            sortOrder: l.sortOrder,
            sourceReference: l.sourceReference,
            unlocked: isEditor
              ? true
              : isLessonUnlockedForStudent(
                  {
                    lessonId: l.id,
                    prerequisiteLessonId: l.prerequisiteLessonId,
                    status: l.status,
                  },
                  completedLessonIds
                ),
            completed: completedLessonIds.has(l.id),
          };
        });

      const grade = subj.gradeLevelId ? gradeMap.get(subj.gradeLevelId) : undefined;
      const term = subj.academicTermId ? termMap.get(subj.academicTermId) : undefined;

      return {
        ...subj,
        gradeName: grade?.name ?? subj.gradeLevel,
        termNumber: term?.termNumber ?? 1,
        termName: term?.name ?? 'الفصل الدراسي الأول (الترم الأول)',
        levels: subjLevels,
        units: subjUnits,
        books: subjBooks,
        mediaAssets: subjAssets,
        learningResources: subjResources,
        lessons: subjLessons,
      };
    });

    res.json({
      subjects: payload,
      studentGradeLevelId: studentScope.studentGradeLevelId,
      studentGradeName: studentScope.gradeLevelName,
    });
  } catch (err) {
    console.error('GET /subjects error:', err);
    res.status(500).json({ error: 'تعذر تحميل المواد الدراسية.' });
  }
});

router.post(
  '/subjects',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const idemKey = readIdempotencyKey(req);
      const cached = await lookupIdempotentResponse({
        key: idemKey,
        actorUserId: ctx.userId,
        method: 'POST',
        path: '/api/content/subjects',
      });
      if (cached) {
        return res.status(cached.statusCode).json(cached.body);
      }

      const {
        title,
        description,
        gradeLevel,
        gradeLevelId,
        academicTermId,
        termNumber,
        icon,
        color,
        status,
      } = req.body || {};
      if (!title || !String(title).trim()) {
        return res.status(400).json({ error: 'اسم المادة مطلوب.' });
      }

      const resolved = await resolveGradeAndTerm({
        gradeLevelId: gradeLevelId ? Number(gradeLevelId) : null,
        academicTermId: academicTermId ? Number(academicTermId) : null,
        gradeLevelText: gradeLevel ? String(gradeLevel) : null,
        termNumber: termNumber ? Number(termNumber) : null,
      });

      const initialStatus = WORKFLOW_STATUS_SET.has(String(status))
        ? normalizeWorkflowStatus(String(status))
        : 'draft';
      const inserted = await db
        .insert(subjects)
        .values({
          title: String(title).trim(),
          description: String(description || '').trim(),
          gradeLevel: resolved.gradeName,
          gradeLevelId: resolved.gradeLevelId,
          academicTermId: resolved.academicTermId,
          icon: String(icon || 'BookOpen'),
          color: String(color || '#0F766E'),
          status: initialStatus,
          createdBy: ctx.userId,
        })
        .returning();

      const subject = inserted[0];

      // Auto-enroll existing learners in matching grade when published
      if (initialStatus === 'published') {
        const students = await db
          .select({ id: studentProfiles.id })
          .from(studentProfiles)
          .where(eq(studentProfiles.gradeLevelId, resolved.gradeLevelId));
        for (const st of students) {
          await db
            .insert(enrollments)
            .values({ studentId: st.id, subjectId: subject.id })
            .onConflictDoNothing();
        }
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'create_subject',
        entityType: 'subject',
        entityId: subject.id,
        details: {
          title: subject.title,
          gradeLevelId: resolved.gradeLevelId,
          academicTermId: resolved.academicTermId,
          status: subject.status,
        },
      });

      const responseBody = { subject };
      await saveIdempotentResponse({
        key: idemKey,
        actorUserId: ctx.userId,
        method: 'POST',
        path: '/api/content/subjects',
        statusCode: 201,
        body: responseBody,
      });
      res.status(201).json(responseBody);
    } catch (err) {
      console.error('POST /subjects error:', err);
      res.status(500).json({ error: 'تعذر إنشاء المادة.' });
    }
  }
);

router.patch(
  '/subjects/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const {
        title,
        description,
        gradeLevel,
        gradeLevelId,
        academicTermId,
        status,
        expectedUpdatedAt,
      } = req.body || {};

      const existing = await db.select().from(subjects).where(eq(subjects.id, id)).limit(1);
      if (!existing[0]) {
        return res.status(404).json({ error: 'المادة غير موجودة.' });
      }

      if (expectedUpdatedAt) {
        const expectedMs = new Date(String(expectedUpdatedAt)).getTime();
        const actualMs = new Date(existing[0].updatedAt).getTime();
        if (Number.isFinite(expectedMs) && Math.abs(actualMs - expectedMs) > 1000) {
          return res.status(409).json({
            code: 'VERSION_CONFLICT',
            error: 'تم تعديل هذه المادة في جلسة أخرى. يرجى تحديث البيانات ثم إعادة المحاولة.',
            latest: existing[0],
          });
        }
      }

      const resolved =
        gradeLevelId || academicTermId || gradeLevel
          ? await resolveGradeAndTerm({
              gradeLevelId: gradeLevelId ? Number(gradeLevelId) : existing[0].gradeLevelId,
              academicTermId: academicTermId ? Number(academicTermId) : existing[0].academicTermId,
              gradeLevelText: gradeLevel ? String(gradeLevel) : existing[0].gradeLevel,
            })
          : {
              gradeLevelId: existing[0].gradeLevelId ?? 0,
              academicTermId: existing[0].academicTermId ?? 0,
              gradeName: existing[0].gradeLevel,
            };

      const nextStatus =
        status && WORKFLOW_STATUS_SET.has(String(status))
          ? normalizeWorkflowStatus(String(status))
          : existing[0].status;
      const updated = await db
        .update(subjects)
        .set({
          title: title ? String(title).trim() : existing[0].title,
          description: description !== undefined ? String(description) : existing[0].description,
          gradeLevel: resolved.gradeName,
          gradeLevelId: resolved.gradeLevelId || existing[0].gradeLevelId,
          academicTermId: resolved.academicTermId || existing[0].academicTermId,
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(subjects.id, id))
        .returning();

      if (nextStatus === 'published') {
        const now = new Date();
        // Publish associated official books & full_book PDFs so students immediately see the subject's uploaded textbook
        await db
          .update(books)
          .set({ status: 'published', publishedAt: now, updatedAt: now })
          .where(eq(books.subjectId, id));
        await db
          .update(mediaAssets)
          .set({ status: 'published', publishedAt: now, updatedAt: now })
          .where(and(eq(mediaAssets.subjectId, id), eq(mediaAssets.assetKind, 'full_book')));

        if (updated[0].gradeLevelId) {
          const students = await db
            .select({ id: studentProfiles.id })
            .from(studentProfiles)
            .where(eq(studentProfiles.gradeLevelId, updated[0].gradeLevelId));
          for (const st of students) {
            await db
              .insert(enrollments)
              .values({ studentId: st.id, subjectId: id })
              .onConflictDoNothing();
          }
        }
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_subject',
        entityType: 'subject',
        entityId: id,
        details: { status: nextStatus },
      });

      res.json({ subject: updated[0] });
    } catch (err) {
      console.error('PATCH /subjects error:', err);
      res.status(500).json({ error: 'تعذر تحديث المادة.' });
    }
  }
);

router.post(
  '/subjects/:id/archive',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const targetStatus = req.body?.restore ? 'draft' : 'archived';
      const existingRows = await db.select().from(subjects).where(eq(subjects.id, id)).limit(1);
      const existing = existingRows[0];
      if (!existing) {
        return res.status(404).json({ error: 'المادة غير موجودة.' });
      }

      const updated = await db
        .update(subjects)
        .set({ status: targetStatus, updatedAt: new Date() })
        .where(eq(subjects.id, id))
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: targetStatus === 'archived' ? 'archive_subject' : 'restore_subject',
        entityType: 'subject',
        entityId: id,
        details: {
          previousStatus: existing.status,
          newStatus: targetStatus,
          title: existing.title,
        },
      });

      res.json({
        subject: updated[0],
        message:
          targetStatus === 'archived'
            ? 'تمت أرشفة المادة وإخفاؤها عن الطلاب بأمان مع إمكانية استعادتها لاحقاً.'
            : 'تمت استعادة المادة إلى وضع المسودة بنجاح.',
      });
    } catch (err) {
      console.error('POST /subjects/:id/archive error:', err);
      res.status(500).json({ error: 'تعذر تحديث حالة أرشفة المادة.' });
    }
  }
);

router.delete(
  '/subjects/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const existing = await db.select().from(subjects).where(eq(subjects.id, id)).limit(1);
      if (!existing[0]) {
        return res.status(404).json({ error: 'المادة غير موجودة.' });
      }
      await db.delete(subjects).where(eq(subjects.id, id));
      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'delete_subject',
        entityType: 'subject',
        entityId: id,
        details: {
          title: existing[0].title,
          gradeLevel: existing[0].gradeLevel,
          previousStatus: existing[0].status,
        },
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /subjects error:', err);
      res.status(500).json({ error: 'تعذر حذف المادة.' });
    }
  }
);

router.post(
  '/units',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const idemKey = readIdempotencyKey(req);
      const cached = await lookupIdempotentResponse({
        key: idemKey,
        actorUserId: ctx.userId,
        method: 'POST',
        path: '/api/content/units',
      });
      if (cached) {
        return res.status(cached.statusCode).json(cached.body);
      }

      const { subjectId, bookId, academicTermId, title, generalObjective, sortOrder } = req.body || {};
      if (!subjectId || !title || !String(title).trim()) {
        return res.status(400).json({ error: 'المادة واسم الوحدة مطلوبان.' });
      }
      const subjRows = await db
        .select()
        .from(subjects)
        .where(eq(subjects.id, Number(subjectId)))
        .limit(1);
      const inserted = await db
        .insert(units)
        .values({
          subjectId: Number(subjectId),
          academicTermId: academicTermId
            ? Number(academicTermId)
            : subjRows[0]?.academicTermId ?? null,
          bookId: bookId ? Number(bookId) : null,
          title: String(title).trim(),
          generalObjective: String(generalObjective || ''),
          sortOrder: Number(sortOrder || 1),
        })
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'create_unit',
        entityType: 'unit',
        entityId: inserted[0].id,
        details: { title: inserted[0].title, subjectId: inserted[0].subjectId },
      });

      const responseBody = { unit: inserted[0] };
      await saveIdempotentResponse({
        key: idemKey,
        actorUserId: ctx.userId,
        method: 'POST',
        path: '/api/content/units',
        statusCode: 201,
        body: responseBody,
      });
      res.status(201).json(responseBody);
    } catch (err) {
      console.error('POST /units error:', err);
      res.status(500).json({ error: 'تعذر إنشاء الوحدة.' });
    }
  }
);

router.patch(
  '/units/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const existingRows = await db.select().from(units).where(eq(units.id, id)).limit(1);
      const existing = existingRows[0];
      if (!existing) {
        return res.status(404).json({ error: 'الوحدة غير موجودة.' });
      }
      const { title, generalObjective, sortOrder } = req.body || {};
      const updated = await db
        .update(units)
        .set({
          title: title ? String(title).trim() : existing.title,
          generalObjective:
            generalObjective !== undefined ? String(generalObjective) : existing.generalObjective,
          sortOrder: sortOrder !== undefined ? Number(sortOrder) : existing.sortOrder,
        })
        .where(eq(units.id, id))
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_unit',
        entityType: 'unit',
        entityId: id,
        details: { title: updated[0].title },
      });

      res.json({ unit: updated[0] });
    } catch (err) {
      console.error('PATCH /units/:id error:', err);
      res.status(500).json({ error: 'تعذر تحديث الوحدة.' });
    }
  }
);

router.delete(
  '/units/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const deleted = await db.delete(units).where(eq(units.id, id)).returning();
      if (!deleted[0]) {
        return res.status(404).json({ error: 'الوحدة غير موجودة.' });
      }
      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'delete_unit',
        entityType: 'unit',
        entityId: id,
        details: { title: deleted[0].title },
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /units/:id error:', err);
      res.status(500).json({ error: 'تعذر حذف الوحدة.' });
    }
  }
);

router.post(
  '/lessons',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const idemKey = readIdempotencyKey(req);
      const cached = await lookupIdempotentResponse({
        key: idemKey,
        actorUserId: ctx.userId,
        method: 'POST',
        path: '/api/content/lessons',
      });
      if (cached) {
        return res.status(cached.statusCode).json(cached.body);
      }

      const {
        subjectId,
        bookId,
        unitId,
        title,
        objectives,
        explanation,
        definitions,
        examples,
        activities,
        estimatedMinutes,
        prerequisiteLessonId,
        sourceReference,
        status,
      } = req.body || {};

      if (!subjectId || !unitId || !title || !String(title).trim()) {
        return res.status(400).json({ error: 'المادة والوحدة وعنوان الدرس مطلوبة.' });
      }

      const unitRows = await db
        .select()
        .from(units)
        .where(eq(units.id, Number(unitId)))
        .limit(1);
      const resolvedBookId = bookId ? Number(bookId) : unitRows[0]?.bookId ?? null;

      const initialStatus = WORKFLOW_STATUS_SET.has(String(status))
        ? normalizeWorkflowStatus(String(status))
        : 'draft';
      const inserted = await db
        .insert(lessons)
        .values({
          subjectId: Number(subjectId),
          bookId: resolvedBookId,
          unitId: Number(unitId),
          title: String(title).trim(),
          objectives: Array.isArray(objectives) ? objectives : [],
          explanation: String(explanation || ''),
          definitions: Array.isArray(definitions) ? definitions : [],
          examples: Array.isArray(examples) ? examples : [],
          activities: Array.isArray(activities) ? activities : [],
          estimatedMinutes: Number(estimatedMinutes || 20),
          prerequisiteLessonId: prerequisiteLessonId ? Number(prerequisiteLessonId) : null,
          sourceReference: sourceReference || null,
          status: initialStatus,
          createdBy: ctx.userId,
          approvedBy: initialStatus === 'published' ? ctx.userId : null,
          publishedAt: initialStatus === 'published' ? new Date() : null,
        })
        .returning();

      const lesson = inserted[0];
      await db.insert(lessonVersions).values({
        lessonId: lesson.id,
        version: 1,
        snapshot: lesson as unknown as Record<string, unknown>,
        changeNote: 'إنشاء الدرس',
        editedBy: ctx.userId,
      });
      await db.insert(contentVersions).values({
        entityType: 'lesson',
        entityId: lesson.id,
        version: 1,
        changeNote: 'إنشاء الدرس',
        snapshot: lesson as unknown as Record<string, unknown>,
        editedBy: ctx.userId,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'create_lesson',
        entityType: 'lesson',
        entityId: lesson.id,
        details: { title: lesson.title, status: lesson.status },
      });

      const responseBody = { lesson };
      await saveIdempotentResponse({
        key: idemKey,
        actorUserId: ctx.userId,
        method: 'POST',
        path: '/api/content/lessons',
        statusCode: 201,
        body: responseBody,
      });
      res.status(201).json(responseBody);
    } catch (err) {
      console.error('POST /lessons error:', err);
      res.status(500).json({ error: 'تعذر إنشاء الدرس.' });
    }
  }
);

router.patch(
  '/lessons/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const existingRows = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
      const existing = existingRows[0];
      if (!existing) {
        return res.status(404).json({ error: 'الدرس غير موجود.' });
      }

      const body = req.body || {};
      if (
        body.expectedVersion !== undefined &&
        Number(body.expectedVersion) !== existing.version
      ) {
        return res.status(409).json({
          code: 'VERSION_CONFLICT',
          error: 'تم تعديل هذا الدرس في جلسة أخرى. يرجى تحديث بيانات الدرس قبل حفظ تعديلاتك.',
          latest: existing,
        });
      }

      const nextStatus =
        body.status && WORKFLOW_STATUS_SET.has(String(body.status))
          ? normalizeWorkflowStatus(String(body.status))
          : existing.status;
      const nextVersion = existing.version + 1;

      const updated = await db
        .update(lessons)
        .set({
          title: body.title ? String(body.title).trim() : existing.title,
          description:
            body.description !== undefined ? String(body.description) : existing.description,
          bookId:
            body.bookId !== undefined
              ? body.bookId
                ? Number(body.bookId)
                : null
              : existing.bookId,
          objectives: Array.isArray(body.objectives) ? body.objectives : existing.objectives,
          explanation: body.explanation !== undefined ? String(body.explanation) : existing.explanation,
          definitions: Array.isArray(body.definitions) ? body.definitions : existing.definitions,
          examples: Array.isArray(body.examples) ? body.examples : existing.examples,
          activities: Array.isArray(body.activities) ? body.activities : existing.activities,
          estimatedMinutes: body.estimatedMinutes ? Number(body.estimatedMinutes) : existing.estimatedMinutes,
          prerequisiteLessonId:
            body.prerequisiteLessonId !== undefined
              ? body.prerequisiteLessonId
                ? Number(body.prerequisiteLessonId)
                : null
              : existing.prerequisiteLessonId,
          status: nextStatus,
          version: nextVersion,
          approvedBy:
            nextStatus === 'approved' || nextStatus === 'published'
              ? ctx.userId
              : existing.approvedBy,
          publishedAt:
            nextStatus === 'published' && !existing.publishedAt
              ? new Date()
              : existing.publishedAt,
          updatedAt: new Date(),
        })
        .where(and(eq(lessons.id, id), eq(lessons.version, existing.version)))
        .returning();

      const saved = updated[0];
      if (!saved) {
        const latest = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
        return res.status(409).json({
          code: 'VERSION_CONFLICT',
          error: 'حدث تعديل متزامن على الدرس. يرجى تحديث البيانات ثم المحاولة مرة أخرى.',
          latest: latest[0] ?? null,
        });
      }

      // Auto-publish parent subject if a lesson is published and enroll matching grade students
      if (nextStatus === 'published') {
        const subjUpdated = await db
          .update(subjects)
          .set({ status: 'published', updatedAt: new Date() })
          .where(eq(subjects.id, saved.subjectId))
          .returning();

        const targetGradeId = subjUpdated[0]?.gradeLevelId;
        const students = targetGradeId
          ? await db
              .select()
              .from(studentProfiles)
              .where(eq(studentProfiles.gradeLevelId, targetGradeId))
          : await db.select().from(studentProfiles);

        for (const st of students) {
          await db
            .insert(enrollments)
            .values({ studentId: st.id, subjectId: saved.subjectId })
            .onConflictDoNothing();
          await db.insert(notifications).values({
            userId: st.userId,
            studentId: st.id,
            title: 'درس جديد متاح للدراسة',
            body: `تم نشر درس "${saved.title}" وأصبح متاحاً الآن.`,
            type: 'system',
            targetNav: 'subjects',
            targetEntityId: saved.id,
          });
        }
      }

      await db.insert(lessonVersions).values({
        lessonId: saved.id,
        version: nextVersion,
        snapshot: saved as unknown as Record<string, unknown>,
        changeNote: String(body.changeNote || `تحديث الحالة إلى ${nextStatus}`),
        editedBy: ctx.userId,
      });
      await db.insert(contentVersions).values({
        entityType: 'lesson',
        entityId: saved.id,
        version: nextVersion,
        changeNote: String(body.changeNote || `تحديث الحالة إلى ${nextStatus}`),
        snapshot: saved as unknown as Record<string, unknown>,
        editedBy: ctx.userId,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_lesson',
        entityType: 'lesson',
        entityId: saved.id,
        details: { status: nextStatus, version: nextVersion },
      });

      res.json({ lesson: saved });
    } catch (err) {
      console.error('PATCH /lessons error:', err);
      res.status(500).json({ error: 'تعذر تحديث الدرس.' });
    }
  }
);

router.delete(
  '/lessons/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const deleted = await db.delete(lessons).where(eq(lessons.id, id)).returning();
      if (!deleted[0]) {
        return res.status(404).json({ error: 'الدرس غير موجود.' });
      }
      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'delete_lesson',
        entityType: 'lesson',
        entityId: id,
        details: {
          title: deleted[0].title,
          subjectId: deleted[0].subjectId,
          previousStatus: deleted[0].status,
          previousVersion: deleted[0].version,
        },
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /lessons/:id error:', err);
      res.status(500).json({ error: 'تعذر حذف الدرس.' });
    }
  }
);

router.get('/lessons/:id', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    await ensureGradesTermsAndBackfill();
    const ctx = req.authCtx!;
    const id = Number(req.params.id);
    const rows = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
    const lesson = rows[0];
    if (!lesson) {
      return res.status(404).json({ error: 'الدرس غير موجود.' });
    }

    const subjRows = await db
      .select()
      .from(subjects)
      .where(eq(subjects.id, lesson.subjectId))
      .limit(1);
    const subj = subjRows[0];

    const isEditor = canManageContent(ctx.roles);
    const studentScope = !isEditor
      ? await getStudentAccessScope(ctx.activeStudentId)
      : { studentGradeLevelId: null, gradeLevelName: null, enrollments: [] };

    if (!isEditor) {
      if (lesson.status !== 'published') {
        return res.status(403).json({ error: 'هذا الدرس مسودة غير منشورة ولا يمكن الوصول إليه.' });
      }
      if (
        subj &&
        !canStudentAccessCurriculumItem({
          isEditor: false,
          studentGradeLevelId: studentScope.studentGradeLevelId,
          enrollments: studentScope.enrollments,
          item: {
            gradeLevelId: subj.gradeLevelId,
            academicTermId: subj.academicTermId,
            subjectId: subj.id,
            status: subj.status,
          },
        })
      ) {
        return res.status(403).json({ error: 'غير مصرح لك بالوصول إلى درس من صف دراسي آخر.' });
      }
      if (lesson.prerequisiteLessonId && ctx.activeStudentId) {
        const prog = await db
          .select()
          .from(learningProgress)
          .where(eq(learningProgress.studentId, ctx.activeStudentId));
        const completedSet = new Set(
          prog.filter((p) => p.status === 'completed').map((p) => p.lessonId)
        );
        if (!completedSet.has(lesson.prerequisiteLessonId)) {
          return res.status(403).json({
            error: 'يرجى إكمال الدرس السابق (المتطلب السابق) لفتح هذا الدرس.',
          });
        }
      }
    }

    const [subjAssets, subjResources, subjBooks] = await Promise.all([
      db.select().from(mediaAssets).where(eq(mediaAssets.subjectId, lesson.subjectId)),
      db.select().from(learningResources).where(eq(learningResources.subjectId, lesson.subjectId)),
      db.select().from(books).where(eq(books.subjectId, lesson.subjectId)),
    ]);

    const visibleAssets = subjAssets
      .filter(
        (a) =>
          (a.lessonId === lesson.id ||
            (a.unitId === lesson.unitId && !a.lessonId) ||
            a.assetKind === 'full_book') &&
          canStudentAccessCurriculumItem({
            isEditor,
            studentGradeLevelId: studentScope.studentGradeLevelId,
            enrollments: studentScope.enrollments,
            item: {
              gradeLevelId: a.gradeLevelId,
              academicTermId: a.academicTermId,
              subjectId: a.subjectId,
              status: a.status,
            },
          })
      )
      .map((a) => ({
        id: a.id,
        title: a.title,
        assetKind: a.assetKind,
        originalFilename: a.originalFilename,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        lessonId: a.lessonId,
        bookId: a.bookId,
        status: a.status,
        version: a.version,
        downloadUrl: `/api/library/assets/${a.id}/download`,
      }));

    const assetLookup = new Map(subjAssets.map((a) => [a.id, a]));
    const visibleResources = subjResources
      .filter(
        (r) =>
          (r.lessonId === lesson.id ||
            (r.unitId === lesson.unitId && !r.lessonId) ||
            (!r.unitId && !r.lessonId)) &&
          canStudentAccessCurriculumItem({
            isEditor,
            studentGradeLevelId: studentScope.studentGradeLevelId,
            enrollments: studentScope.enrollments,
            item: {
              gradeLevelId: r.gradeLevelId,
              academicTermId: r.academicTermId,
              subjectId: r.subjectId,
              status: r.status,
            },
          })
      )
      .map((r) => {
        const linkedAsset = r.mediaAssetId ? assetLookup.get(r.mediaAssetId) : null;
        return {
          ...r,
          downloadUrl: linkedAsset ? `/api/library/assets/${linkedAsset.id}/download` : null,
          linkedFilename: linkedAsset?.originalFilename ?? null,
        };
      });

    const lessonBook = lesson.bookId
      ? subjBooks.find((b) => b.id === lesson.bookId) ?? null
      : subjBooks[0] ?? null;

    const lessonPdfAsset =
      visibleAssets.find((a) => a.id === lesson.pdfAssetId) ??
      visibleAssets.find((a) => a.lessonId === lesson.id && a.assetKind === 'lesson_file') ??
      null;

    let completed = false;
    if (ctx.activeStudentId) {
      const progRows = await db
        .select()
        .from(learningProgress)
        .where(eq(learningProgress.studentId, ctx.activeStudentId));
      completed = progRows.some((p) => p.lessonId === lesson.id && p.status === 'completed');
    }

    res.json({
      lesson: {
        ...lesson,
        splitError: isEditor ? lesson.splitError ?? null : null,
        lessonPdfAsset,
        completed,
      },
      subject: subj ?? null,
      book: lessonBook,
      assets: visibleAssets,
      resources: visibleResources,
    });
  } catch (err) {
    console.error('GET /lessons/:id error:', err);
    res.status(500).json({ error: 'تعذر تحميل الدرس.' });
  }
});

router.post('/lessons/:id/complete', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const lessonId = Number(req.params.id);
    const studentId = ctx.activeStudentId;
    if (!studentId) {
      return res.status(400).json({ error: 'يرجى الدخول بملف طالب لتسجيل إكمال الدرس.' });
    }

    const lessonRows = await db.select().from(lessons).where(eq(lessons.id, lessonId)).limit(1);
    const lesson = lessonRows[0];
    if (!lesson) {
      return res.status(404).json({ error: 'الدرس غير موجود.' });
    }

    const subjRows = await db
      .select()
      .from(subjects)
      .where(eq(subjects.id, lesson.subjectId))
      .limit(1);
    const subj = subjRows[0];
    const isEditor = canManageContent(ctx.roles);
    if (!isEditor) {
      const studentScope = await getStudentAccessScope(studentId);
      if (
        lesson.status !== 'published' ||
        !subj ||
        !canStudentAccessCurriculumItem({
          isEditor: false,
          studentGradeLevelId: studentScope.studentGradeLevelId,
          enrollments: studentScope.enrollments,
          item: {
            gradeLevelId: subj.gradeLevelId,
            academicTermId: subj.academicTermId,
            subjectId: subj.id,
            status: subj.status,
          },
        })
      ) {
        return res.status(403).json({ error: 'غير مصرح لك بتحديث تقدم هذا الدرس.' });
      }
    }

    const completed = req.body?.completed !== false;
    const isOfflineSync = req.body?.source === 'offline_sync';
    const rawCompletedAt = req.body?.completedAt ? new Date(String(req.body.completedAt)) : new Date();
    const effectiveCompletedAt = Number.isNaN(rawCompletedAt.getTime()) ? new Date() : rawCompletedAt;

    // Monotonic conflict-safe merge for offline sync: never downgrade an already-completed lesson
    if (isOfflineSync && completed) {
      const existingProg = await db
        .select()
        .from(learningProgress)
        .where(
          and(
            eq(learningProgress.studentId, studentId),
            eq(learningProgress.lessonId, lessonId)
          )
        )
        .limit(1);
      if (existingProg[0]?.status === 'completed') {
        return res.json({
          ok: true,
          completed: true,
          deduplicated: true,
        });
      }
    }

    await db
      .insert(learningProgress)
      .values({
        studentId,
        lessonId,
        status: completed ? 'completed' : 'in_progress',
        progressPct: completed ? 100 : 50,
        completedAt: completed ? effectiveCompletedAt : null,
      })
      .onConflictDoUpdate({
        target: [learningProgress.studentId, learningProgress.lessonId],
        set: {
          status: completed ? 'completed' : 'in_progress',
          progressPct: completed ? 100 : 50,
          completedAt: completed ? effectiveCompletedAt : null,
          updatedAt: new Date(),
        },
      });

    res.json({ ok: true, completed, deduplicated: false });
  } catch (err) {
    console.error('POST /lessons/:id/complete error:', err);
    res.status(500).json({ error: 'تعذر تحديث حالة إكمال الدرس.' });
  }
});

router.get(
  '/lessons/:id/versions',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req, res) => {
    const id = Number(req.params.id);
    const versions = await db
      .select()
      .from(lessonVersions)
      .where(eq(lessonVersions.lessonId, id))
      .orderBy(desc(lessonVersions.version));
    res.json({ versions });
  }
);

router.post(
  '/lessons/:id/restore-version',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const lessonId = Number(req.params.id);
      const targetVersion = Number(req.body?.version);
      if (!Number.isInteger(lessonId) || lessonId <= 0 || !Number.isInteger(targetVersion) || targetVersion <= 0) {
        return res.status(400).json({ error: 'يرجى تحديد رقم الإصدار المطلوب استعادته.' });
      }

      const [existingRows, versionRows] = await Promise.all([
        db.select().from(lessons).where(eq(lessons.id, lessonId)).limit(1),
        db
          .select()
          .from(lessonVersions)
          .where(and(eq(lessonVersions.lessonId, lessonId), eq(lessonVersions.version, targetVersion)))
          .limit(1),
      ]);

      const existing = existingRows[0];
      const versionRecord = versionRows[0];
      if (!existing) {
        return res.status(404).json({ error: 'الدرس غير موجود.' });
      }
      if (!versionRecord || !versionRecord.snapshot || typeof versionRecord.snapshot !== 'object') {
        return res.status(404).json({ error: 'الإصدار المطلوب غير موجود في سجل النسخ.' });
      }

      const snap = versionRecord.snapshot as Record<string, unknown>;
      const nextVersion = existing.version + 1;
      const updated = await db
        .update(lessons)
        .set({
          title: typeof snap.title === 'string' && snap.title.trim() ? snap.title.trim() : existing.title,
          description: typeof snap.description === 'string' ? snap.description : existing.description,
          objectives: Array.isArray(snap.objectives) ? (snap.objectives as string[]) : existing.objectives,
          explanation: typeof snap.explanation === 'string' ? snap.explanation : existing.explanation,
          definitions: Array.isArray(snap.definitions)
            ? (snap.definitions as Array<{ term: string; definition: string }>)
            : existing.definitions,
          examples: Array.isArray(snap.examples)
            ? (snap.examples as Array<{ title: string; content: string }>)
            : existing.examples,
          activities: Array.isArray(snap.activities)
            ? (snap.activities as Array<{ title: string; prompt: string; type: string }>)
            : existing.activities,
          estimatedMinutes:
            typeof snap.estimatedMinutes === 'number' ? snap.estimatedMinutes : existing.estimatedMinutes,
          version: nextVersion,
          updatedAt: new Date(),
        })
        .where(eq(lessons.id, lessonId))
        .returning();

      const restored = updated[0];
      const note = `استعادة الإصدار v${targetVersion}`;
      await db.insert(lessonVersions).values({
        lessonId: restored.id,
        version: nextVersion,
        snapshot: restored as unknown as Record<string, unknown>,
        changeNote: note,
        editedBy: ctx.userId,
      });
      await db.insert(contentVersions).values({
        entityType: 'lesson',
        entityId: restored.id,
        version: nextVersion,
        changeNote: note,
        snapshot: restored as unknown as Record<string, unknown>,
        editedBy: ctx.userId,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'restore_lesson_version',
        entityType: 'lesson',
        entityId: restored.id,
        details: { restoredFromVersion: targetVersion, newVersion: nextVersion },
      });

      res.json({
        lesson: restored,
        message: `تمت استعادة الإصدار v${targetVersion} وحفظه كإصدار جديد v${nextVersion}.`,
      });
    } catch (err) {
      console.error('POST /lessons/:id/restore-version error:', err);
      res.status(500).json({ error: 'تعذر استعادة إصدار الدرس.' });
    }
  }
);

router.post(
  '/sources/upload',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const { filename, mimeType, fileBase64, pastedText, subjectId } = req.body || {};

      let buffer: Buffer | undefined;
      if (fileBase64) {
        buffer = Buffer.from(String(fileBase64), 'base64');
        if (buffer.length > 10 * 1024 * 1024) {
          return res.status(400).json({ error: 'الحد الأقصى لحجم الملف هو 10 ميجابايت.' });
        }
      }

      const extracted = await extractSourceContent({
        filename: String(filename || 'مصدر-تعليمي.txt'),
        mimeType: String(mimeType || 'text/plain'),
        buffer,
        pastedText: pastedText ? String(pastedText) : undefined,
      });

      const inserted = await db
        .insert(contentSources)
        .values({
          subjectId: subjectId ? Number(subjectId) : null,
          filename: extracted.filename,
          mimeType: extracted.mimeType,
          sizeBytes: extracted.sizeBytes,
          extractedText: extracted.fullText,
          pageCount: extracted.pageCount,
          pagesJson: extracted.pages,
          uploadedBy: ctx.userId,
        })
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'upload_content_source',
        entityType: 'content_source',
        entityId: inserted[0].id,
        details: { filename: extracted.filename, pageCount: extracted.pageCount },
      });

      res.status(201).json({ source: inserted[0] });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'تعذر تحليل الملف المرفوع.';
      res.status(400).json({ error: msg });
    }
  }
);

router.get(
  '/sources',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (_req, res) => {
    const sources = await db
      .select()
      .from(contentSources)
      .orderBy(desc(contentSources.createdAt))
      .limit(30);
    res.json({ sources });
  }
);

export default router;
