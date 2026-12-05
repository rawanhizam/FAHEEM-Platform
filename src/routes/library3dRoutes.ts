import { Router } from 'express';
import multer from 'multer';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  gradeLevels,
  lessons,
  model3dLessonLinks,
  models3d,
  notifications,
  studentProfiles,
  subjects,
  units,
  userRoles,
  users,
  type Model3dPartMetadata,
} from '../db/schema.ts';
import {
  type AuthRequest,
  forbidGuardianOnlyLearningTools,
  requireAuth,
  requireRoles,
  writeAuditLog,
} from '../services/server/auth.ts';
import {
  deletePersistentFile,
  readPersistentFile,
  savePersistentFile,
} from '../services/server/fileStorage.ts';
import {
  MAX_3D_MODEL_BYTES,
  validateGlbOrGltfBuffer,
} from '../services/domain/glbBuilder.ts';
import {
  MODEL_TYPES,
  SCIENTIFIC_CATEGORIES,
  VALID_CATEGORIES,
  VALID_MODEL_TYPES,
  canEditOrDeleteModel3d,
  canManage3dLibrary,
  canViewModel3d,
  computeConceptFingerprint,
  isModelOwner,
  scoreLessonToModelRelevance,
  scoreModelSearchRelevance,
  type ScientificCategory,
} from '../services/domain/library3d.ts';
import {
  Ai3dGenerationError,
  generateAi3dModelToPersonalLibrary,
  makeUniqueSlug,
} from '../services/server/library3dService.ts';

const router = Router();

const upload3d = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_3D_MODEL_BYTES,
    files: 1,
  },
});

type ModelRow = typeof models3d.$inferSelect;

async function hydrateModels3d(rows: ModelRow[]) {
  if (rows.length === 0) return [];

  const modelIds = rows.map((r) => r.id);
  const [linksRows, allSubjects, allGrades, allUnits, allLessons, ownerUsers] =
    await Promise.all([
      db
        .select()
        .from(model3dLessonLinks)
        .where(inArray(model3dLessonLinks.modelId, modelIds)),
      db.select({ id: subjects.id, title: subjects.title, gradeLevelId: subjects.gradeLevelId }).from(subjects),
      db.select({ id: gradeLevels.id, name: gradeLevels.name }).from(gradeLevels),
      db.select({ id: units.id, title: units.title, subjectId: units.subjectId }).from(units),
      db.select({ id: lessons.id, title: lessons.title, subjectId: lessons.subjectId, unitId: lessons.unitId }).from(lessons),
      db.select({ id: users.id, displayName: users.displayName }).from(users),
    ]);

  const subjectMap = new Map(allSubjects.map((s) => [s.id, s]));
  const gradeMap = new Map(allGrades.map((g) => [g.id, g]));
  const unitMap = new Map(allUnits.map((u) => [u.id, u]));
  const lessonMap = new Map(allLessons.map((l) => [l.id, l]));
  const userMap = new Map(ownerUsers.map((u) => [u.id, u]));

  const linksByModel = new Map<number, typeof linksRows>();
  for (const link of linksRows) {
    const arr = linksByModel.get(link.modelId) ?? [];
    arr.push(link);
    linksByModel.set(link.modelId, arr);
  }

  return rows.map((row) => {
    const modelLinks = linksByModel.get(row.id) ?? [];
    const linkedLessonIds = Array.from(
      new Set([
        ...(row.lessonId ? [row.lessonId] : []),
        ...modelLinks.map((l) => l.lessonId),
      ])
    );

    const linkedLessons = linkedLessonIds
      .map((lid) => {
        const l = lessonMap.get(lid);
        if (!l) return null;
        const s = subjectMap.get(l.subjectId);
        const u = unitMap.get(l.unitId);
        return {
          lessonId: l.id,
          lessonTitle: l.title,
          unitId: l.unitId,
          unitTitle: u?.title || '',
          subjectId: l.subjectId,
          subjectTitle: s?.title || '',
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const primarySubject = row.subjectId ? subjectMap.get(row.subjectId) : null;
    const primaryGrade = row.gradeLevelId ? gradeMap.get(row.gradeLevelId) : null;
    const primaryUnit = row.unitId ? unitMap.get(row.unitId) : null;
    const primaryLesson = row.lessonId ? lessonMap.get(row.lessonId) : null;
    const owner = row.ownerUserId ? userMap.get(row.ownerUserId) : null;
    const catMeta = SCIENTIFIC_CATEGORIES.find((c) => c.id === row.scientificCategory);
    const typeMeta = MODEL_TYPES.find((t) => t.id === row.modelType);

    return {
      id: row.id,
      slug: row.slug,
      titleAr: row.titleAr,
      titleEn: row.titleEn,
      descriptionAr: row.descriptionAr,
      scientificSummaryAr: row.scientificSummaryAr,
      scientificCategory: row.scientificCategory,
      scientificCategoryLabelAr: catMeta?.labelAr || row.scientificCategory,
      modelType: row.modelType,
      modelTypeLabelAr: typeMeta?.labelAr || row.modelType,
      keywords: row.keywordsJson ?? [],
      parts: (row.partsJson ?? []) as Model3dPartMetadata[],
      gradeLevelId: row.gradeLevelId,
      gradeName: primaryGrade?.name || null,
      subjectId: row.subjectId,
      subjectName: primarySubject?.title || null,
      unitId: row.unitId,
      unitTitle: primaryUnit?.title || null,
      lessonId: row.lessonId,
      lessonTitle: primaryLesson?.title || null,
      linkedLessonIds,
      linkedLessons,
      fileFormat: row.fileFormat,
      originalFilename: row.originalFilename,
      fileUrl: `/api/library-3d/models/${row.id}/file`,
      sizeBytes: row.sizeBytes,
      meshCount: row.meshCount,
      vertexCount: row.vertexCount,
      libraryScope: row.libraryScope,
      sourceType: row.sourceType,
      ownerUserId: row.ownerUserId,
      ownerStudentId: row.ownerStudentId,
      ownerDisplayName: owner?.displayName || null,
      aiPrompt: row.aiPrompt,
      reviewStatus: row.reviewStatus,
      isPublished: row.isPublished,
      reviewNote: row.reviewNote,
      reviewedAt: row.reviewedAt,
      publishedAt: row.publishedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  });
}

function parsePartsInput(raw: unknown, fallbackNodeNames: string[] = []): Model3dPartMetadata[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = [];
    }
  }
  if (Array.isArray(parsed) && parsed.length > 0) {
    const out: Model3dPartMetadata[] = [];
    for (let i = 0; i < Math.min(parsed.length, 32); i += 1) {
      const item = parsed[i] as Record<string, unknown>;
      if (!item || typeof item !== 'object') continue;
      const labelAr = typeof item.labelAr === 'string' ? item.labelAr.trim().slice(0, 100) : '';
      const nodeName =
        typeof item.nodeName === 'string' && item.nodeName.trim()
          ? item.nodeName.trim().slice(0, 80)
          : fallbackNodeNames[i] || `part_${i + 1}`;
      if (!labelAr) continue;
      out.push({
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `part_${i + 1}`,
        nodeName,
        labelAr,
        labelEn: typeof item.labelEn === 'string' ? item.labelEn.trim() : undefined,
        summaryAr:
          typeof item.summaryAr === 'string' && item.summaryAr.trim()
            ? item.summaryAr.trim().slice(0, 500)
            : `مكون علمي داخل النموذج (${labelAr}).`,
        functionAr: typeof item.functionAr === 'string' ? item.functionAr.trim().slice(0, 260) : undefined,
        factAr: typeof item.factAr === 'string' ? item.factAr.trim().slice(0, 260) : undefined,
        colorHex:
          typeof item.colorHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.colorHex)
            ? item.colorHex
            : '#0d9488',
        visibleByDefault: item.visibleByDefault !== false,
      });
    }
    if (out.length > 0) return out;
  }

  return fallbackNodeNames.slice(0, 24).map((name, idx) => ({
    id: `node_${idx + 1}`,
    nodeName: name,
    labelAr: name,
    summaryAr: 'مكون ثلاثي الأبعاد داخل النموذج القابل للفحص والإخفاء والإظهار.',
    colorHex: '#0d9488',
    visibleByDefault: true,
  }));
}

function parseStringArrayInput(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((x) => (typeof x === 'string' ? x.trim() : ''))
      .filter((x) => x.length >= 2)
      .slice(0, 20);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const arr = JSON.parse(trimmed);
        if (Array.isArray(arr)) {
          return arr
            .map((x) => (typeof x === 'string' ? x.trim() : ''))
            .filter((x) => x.length >= 2)
            .slice(0, 20);
        }
      } catch {
        // fall through to comma split
      }
    }
    return trimmed
      .split(/[,،\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)
      .slice(0, 20);
  }
  return [];
}

function parseIntArrayInput(raw: unknown): number[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = raw.split(',').map((s) => s.trim());
    }
  }
  return Array.from(
    new Set(
      list
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  ).slice(0, 30);
}

// ---------------------------------------------------------------------------
// 1. Metadata & Taxonomy for Filters and Curriculum Linking
// ---------------------------------------------------------------------------

router.get('/meta', requireAuth, async (_req: AuthRequest, res) => {
  try {
    const [allGrades, allSubjects, allUnits, allLessons] = await Promise.all([
      db.select({ id: gradeLevels.id, name: gradeLevels.name, sortOrder: gradeLevels.orderIndex }).from(gradeLevels),
      db
        .select({
          id: subjects.id,
          title: subjects.title,
          gradeLevelId: subjects.gradeLevelId,
          gradeLevel: subjects.gradeLevel,
        })
        .from(subjects),
      db
        .select({ id: units.id, title: units.title, subjectId: units.subjectId })
        .from(units),
      db
        .select({
          id: lessons.id,
          title: lessons.title,
          subjectId: lessons.subjectId,
          unitId: lessons.unitId,
          status: lessons.status,
        })
        .from(lessons),
    ]);

    res.json({
      categories: SCIENTIFIC_CATEGORIES,
      modelTypes: MODEL_TYPES,
      gradeLevels: allGrades.sort((a, b) => a.sortOrder - b.sortOrder),
      subjects: allSubjects,
      units: allUnits,
      lessons: allLessons.filter((l) => l.status === 'published'),
    });
  } catch (err) {
    console.error('GET /api/library-3d/meta error:', err);
    res.status(500).json({ error: 'تعذر تحميل بيانات تصنيفات المكتبة ثلاثية الأبعاد.' });
  }
});

// ---------------------------------------------------------------------------
// 2. Public Educational 3D Library (Approved & Published ONLY)
// ---------------------------------------------------------------------------

router.get('/public', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const category = String(req.query.category || '').trim();
    const modelType = String(req.query.modelType || '').trim();
    const subjectId = Number(req.query.subjectId || 0) || null;
    const gradeLevelId = Number(req.query.gradeLevelId || 0) || null;
    const unitId = Number(req.query.unitId || 0) || null;
    const lessonId = Number(req.query.lessonId || 0) || null;

    const publicRows = await db
      .select()
      .from(models3d)
      .where(
        and(
          eq(models3d.libraryScope, 'public'),
          eq(models3d.isPublished, true),
          eq(models3d.reviewStatus, 'approved')
        )
      )
      .orderBy(desc(models3d.publishedAt), desc(models3d.id));

    let hydrated = await hydrateModels3d(publicRows);

    if (category && VALID_CATEGORIES.has(category)) {
      hydrated = hydrated.filter((m) => m.scientificCategory === category);
    }
    if (modelType && VALID_MODEL_TYPES.has(modelType)) {
      hydrated = hydrated.filter((m) => m.modelType === modelType);
    }
    if (subjectId) {
      hydrated = hydrated.filter(
        (m) =>
          m.subjectId === subjectId ||
          m.linkedLessons.some((l) => l.subjectId === subjectId)
      );
    }
    if (gradeLevelId) {
      hydrated = hydrated.filter((m) => m.gradeLevelId === gradeLevelId);
    }
    if (unitId) {
      hydrated = hydrated.filter(
        (m) => m.unitId === unitId || m.linkedLessons.some((l) => l.unitId === unitId)
      );
    }
    if (lessonId) {
      hydrated = hydrated.filter((m) => m.linkedLessonIds.includes(lessonId));
    }

    if (q) {
      const scored = hydrated
        .map((m) => ({
          model: m,
          score: scoreModelSearchRelevance(
            {
              id: m.id,
              titleAr: m.titleAr,
              titleEn: m.titleEn,
              descriptionAr: m.descriptionAr,
              scientificSummaryAr: m.scientificSummaryAr,
              scientificCategory: m.scientificCategory,
              modelType: m.modelType,
              keywordsJson: m.keywords,
              partsJson: m.parts,
              subjectName: m.subjectName,
              unitTitle: m.unitTitle,
              lessonTitle: m.lessonTitle,
            },
            q
          ),
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score);

      hydrated = scored.map((x) => x.model);
    }

    // Real curriculum-relevant recommendations for the logged-in student (without filler)
    let recommendedModels: typeof hydrated = [];
    if (!q && req.authCtx?.studentProfileId) {
      const spRows = await db
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.id, req.authCtx.studentProfileId))
        .limit(1);
      const sp = spRows[0];
      if (sp?.gradeLevelId) {
        recommendedModels = hydrated
          .filter((m) => m.gradeLevelId === sp.gradeLevelId)
          .slice(0, 4);
      }
    }

    res.json({
      models: hydrated,
      recommendedModels,
      total: hydrated.length,
    });
  } catch (err) {
    console.error('GET /api/library-3d/public error:', err);
    res.status(500).json({ error: 'تعذر تحميل المكتبة التعليمية ثلاثية الأبعاد.' });
  }
});

// ---------------------------------------------------------------------------
// 3. Automatic Curriculum & Lesson Integration Lookup
// ---------------------------------------------------------------------------

router.get(
  '/lesson/:lessonId',
  requireAuth,
  forbidGuardianOnlyLearningTools,
  async (req: AuthRequest, res) => {
    try {
      const lessonId = Number(req.params.lessonId);
      if (!Number.isInteger(lessonId) || lessonId <= 0) {
        return res.status(400).json({ error: 'معرف الدرس غير صالح.' });
      }

      const lessonRows = await db
        .select()
        .from(lessons)
        .where(eq(lessons.id, lessonId))
        .limit(1);
      const lesson = lessonRows[0];
      if (!lesson) {
        return res.status(404).json({ error: 'الدرس غير موجود.' });
      }

      const [subjectRows, unitRows, explicitLinks, publicRows, ownPersonalRows] =
        await Promise.all([
          db.select().from(subjects).where(eq(subjects.id, lesson.subjectId)).limit(1),
          db.select().from(units).where(eq(units.id, lesson.unitId)).limit(1),
          db
            .select()
            .from(model3dLessonLinks)
            .where(eq(model3dLessonLinks.lessonId, lessonId)),
          db
            .select()
            .from(models3d)
            .where(
              and(
                eq(models3d.libraryScope, 'public'),
                eq(models3d.isPublished, true),
                eq(models3d.reviewStatus, 'approved')
              )
            ),
          db
            .select()
            .from(models3d)
            .where(
              and(
                eq(models3d.libraryScope, 'personal'),
                req.authCtx!.studentProfileId
                  ? or(
                      eq(models3d.ownerUserId, req.authCtx!.userId),
                      eq(models3d.ownerStudentId, req.authCtx!.studentProfileId)
                    )
                  : eq(models3d.ownerUserId, req.authCtx!.userId)
              )
            ),
        ]);

      const subject = subjectRows[0] ?? null;
      const unit = unitRows[0] ?? null;
      const explicitModelIds = new Set(explicitLinks.map((l) => l.modelId));

      const matchedPublic: Array<{ row: ModelRow; matchType: 'linked' | 'relevant'; score: number }> = [];
      for (const row of publicRows) {
        if (explicitModelIds.has(row.id) || row.lessonId === lessonId) {
          matchedPublic.push({ row, matchType: 'linked', score: 1000 });
          continue;
        }
        const score = scoreLessonToModelRelevance(
          {
            title: lesson.title,
            subjectTitle: subject?.title,
            unitTitle: unit?.title,
            explanation: lesson.explanation,
          },
          {
            id: row.id,
            titleAr: row.titleAr,
            titleEn: row.titleEn,
            descriptionAr: row.descriptionAr,
            scientificSummaryAr: row.scientificSummaryAr,
            scientificCategory: row.scientificCategory,
            modelType: row.modelType,
            keywordsJson: row.keywordsJson,
            partsJson: row.partsJson,
          }
        );
        if (score >= 42) {
          matchedPublic.push({ row, matchType: 'relevant', score });
        }
      }

      // Include current student's OWN personal models explicitly linked to this lesson
      const matchedPersonal = ownPersonalRows.filter(
        (r) => r.lessonId === lessonId || explicitModelIds.has(r.id)
      );

      matchedPublic.sort((a, b) => b.score - a.score);

      const combinedRows = [
        ...matchedPublic.map((x) => x.row),
        ...matchedPersonal.filter((p) => !matchedPublic.some((m) => m.row.id === p.id)),
      ];

      const hydrated = await hydrateModels3d(combinedRows);
      const matchMetaById = new Map<number, 'linked' | 'relevant' | 'personal'>();
      for (const m of matchedPublic) matchMetaById.set(m.row.id, m.matchType);
      for (const p of matchedPersonal) {
        if (!matchMetaById.has(p.id)) matchMetaById.set(p.id, 'personal');
      }

      const modelsWithMatch = hydrated.map((m) => ({
        ...m,
        lessonMatchType: matchMetaById.get(m.id) || 'linked',
      }));

      res.json({
        lesson: {
          id: lesson.id,
          title: lesson.title,
          unitId: lesson.unitId,
          unitTitle: unit?.title || '',
          subjectId: lesson.subjectId,
          subjectTitle: subject?.title || '',
        },
        models: modelsWithMatch,
        hasModels: modelsWithMatch.length > 0,
        suggestedAiPrompt: `أنشئ نموذجًا ثلاثي الأبعاد تعليميًا لدرس «${lesson.title}»${
          subject ? ` في مادة ${subject.title}` : ''
        } يوضح مكوناته الرئيسية مع تسميات وشرح علمي لكل مكون.`,
      });
    } catch (err) {
      console.error('GET /api/library-3d/lesson/:lessonId error:', err);
      res.status(500).json({ error: 'تعذر تحميل النماذج ثلاثية الأبعاد المرتبطة بالدرس.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 4. Student Personal 3D Library (Strictly Owner-Isolated)
// ---------------------------------------------------------------------------

router.get(
  '/personal',
  requireAuth,
  forbidGuardianOnlyLearningTools,
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const ownerCondition = ctx.studentProfileId
        ? or(
            eq(models3d.ownerUserId, ctx.userId),
            eq(models3d.ownerStudentId, ctx.studentProfileId)
          )
        : eq(models3d.ownerUserId, ctx.userId);

      const rows = await db
        .select()
        .from(models3d)
        .where(ownerCondition)
        .orderBy(desc(models3d.createdAt));

      const hydrated = await hydrateModels3d(rows);
      res.json({
        models: hydrated,
        total: hydrated.length,
      });
    } catch (err) {
      console.error('GET /api/library-3d/personal error:', err);
      res.status(500).json({ error: 'تعذر تحميل مكتبتك الخاصة للنماذج ثلاثية الأبعاد.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 5. AI-Powered Real 3D Model Generation (.glb) -> Auto-Saved to Personal Library
// ---------------------------------------------------------------------------

router.post(
  '/generate',
  requireAuth,
  forbidGuardianOnlyLearningTools,
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const lessonId = Number(req.body?.lessonId || 0) || null;
      const subjectId = Number(req.body?.subjectId || 0) || null;
      const rawCat = typeof req.body?.scientificCategory === 'string' ? req.body.scientificCategory.trim() : '';
      const scientificCategoryHint = VALID_CATEGORIES.has(rawCat)
        ? (rawCat as ScientificCategory)
        : null;

      if (prompt.length < 4 || prompt.length > 1000) {
        return res.status(400).json({
          error: 'يرجى كتابة وصف واضح للنموذج ثلاثي الأبعاد المطلوب (من 4 إلى 1000 حرف).',
        });
      }

      const result = await generateAi3dModelToPersonalLibrary({
        prompt,
        ownerUserId: ctx.userId,
        ownerStudentId: ctx.studentProfileId,
        lessonId,
        subjectId,
        scientificCategoryHint,
      });

      const [hydrated] = await hydrateModels3d([result.model]);
      res.status(201).json({
        model: hydrated,
        duplicateNoticeAr: result.duplicateNoticeAr,
        validationSummary: result.validationSummary,
        message: 'تم توليد النموذج ثلاثي الأبعاد والتحقق من سلامته وحفظه تلقائياً في مكتبتك الخاصة.',
      });
    } catch (err) {
      if (err instanceof Ai3dGenerationError) {
        return res.status(err.status).json({ error: err.message });
      }
      console.error('POST /api/library-3d/generate error:', err);
      res.status(500).json({
        error: 'حدث خطأ أثناء توليد النموذج ثلاثي الأبعاد. لم يتم حفظ أي نموذج غير صالح.',
      });
    }
  }
);

// ---------------------------------------------------------------------------
// 6. Content Manager & Admin Management Dashboard Routes
// (Strictly scoped to admin & content_manager — never grants admin-only routes)
// ---------------------------------------------------------------------------

router.get(
  '/manage',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const tab = String(req.query.tab || 'all').trim();
      const q = String(req.query.q || '').trim();
      const category = String(req.query.category || '').trim();

      // Staff see all public library models + student models that were submitted for review
      const rows = await db
        .select()
        .from(models3d)
        .where(
          or(
            eq(models3d.libraryScope, 'public'),
            inArray(models3d.reviewStatus, ['pending_review', 'approved', 'rejected'])
          )
        )
        .orderBy(desc(models3d.updatedAt), desc(models3d.id));

      const allHydrated = await hydrateModels3d(rows);

      const stats = {
        totalPublic: allHydrated.filter((m) => m.libraryScope === 'public').length,
        publishedPublic: allHydrated.filter((m) => m.libraryScope === 'public' && m.isPublished).length,
        pendingReview: allHydrated.filter((m) => m.reviewStatus === 'pending_review').length,
        rejectedCount: allHydrated.filter((m) => m.reviewStatus === 'rejected').length,
        aiApprovedCount: allHydrated.filter(
          (m) => m.libraryScope === 'public' && m.sourceType === 'ai_generated'
        ).length,
      };

      let filtered = allHydrated;
      if (tab === 'public') {
        filtered = filtered.filter((m) => m.libraryScope === 'public');
      } else if (tab === 'pending_review') {
        filtered = filtered.filter((m) => m.reviewStatus === 'pending_review');
      } else if (tab === 'rejected') {
        filtered = filtered.filter((m) => m.reviewStatus === 'rejected');
      }

      if (category && VALID_CATEGORIES.has(category)) {
        filtered = filtered.filter((m) => m.scientificCategory === category);
      }
      if (q) {
        filtered = filtered
          .map((m) => ({
            m,
            score: scoreModelSearchRelevance(
              {
                id: m.id,
                titleAr: m.titleAr,
                titleEn: m.titleEn,
                descriptionAr: m.descriptionAr,
                scientificSummaryAr: m.scientificSummaryAr,
                scientificCategory: m.scientificCategory,
                modelType: m.modelType,
                keywordsJson: m.keywords,
                partsJson: m.parts,
                subjectName: m.subjectName,
                unitTitle: m.unitTitle,
                lessonTitle: m.lessonTitle,
              },
              q
            ),
          }))
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score)
          .map((x) => x.m);
      }

      res.json({
        models: filtered,
        stats,
      });
    } catch (err) {
      console.error('GET /api/library-3d/manage error:', err);
      res.status(500).json({ error: 'تعذر تحميل لوحة إدارة المكتبة ثلاثية الأبعاد.' });
    }
  }
);

router.post(
  '/manage/upload',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  (req, res, next) => {
    upload3d.single('file')(req, res, (err) => {
      if (err) {
        const msg =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? 'حجم الملف يتجاوز الحد الأقصى المسموح به (15 ميجابايت).'
            : 'تعذر قراءة ملف النموذج المرفوع.';
        return res.status(400).json({ error: msg });
      }
      next();
    });
  },
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        return res.status(400).json({ error: 'يرجى اختيار ملف نموذج ثلاثي الأبعاد بصيغة GLB أو GLTF.' });
      }

      const validation = validateGlbOrGltfBuffer(file.buffer, file.originalname);
      if (!validation.valid || !validation.format) {
        return res.status(400).json({
          error: validation.error || 'ملف النموذج ثلاثي الأبعاد غير صالح أو تالف.',
        });
      }

      const titleAr = String(req.body?.titleAr || '').trim();
      const titleEn = String(req.body?.titleEn || '').trim();
      const descriptionAr = String(req.body?.descriptionAr || '').trim();
      const scientificSummaryAr = String(req.body?.scientificSummaryAr || '').trim();
      const scientificCategory = String(req.body?.scientificCategory || '').trim();
      const modelType = String(req.body?.modelType || 'other').trim();

      if (titleAr.length < 2) {
        return res.status(400).json({ error: 'يرجى إدخال عنوان عربي واضح للنموذج.' });
      }
      if (!VALID_CATEGORIES.has(scientificCategory)) {
        return res.status(400).json({ error: 'التصنيف العلمي المحدد غير صالح.' });
      }
      const safeModelType = VALID_MODEL_TYPES.has(modelType) ? modelType : 'other';

      const gradeLevelId = Number(req.body?.gradeLevelId || 0) || null;
      const subjectId = Number(req.body?.subjectId || 0) || null;
      const unitId = Number(req.body?.unitId || 0) || null;
      const lessonId = Number(req.body?.lessonId || 0) || null;
      const linkedLessonIds = parseIntArrayInput(req.body?.linkedLessonIds);
      if (lessonId && !linkedLessonIds.includes(lessonId)) {
        linkedLessonIds.unshift(lessonId);
      }

      const publishNow = String(req.body?.publishNow ?? 'true') !== 'false';
      const keywords = parseStringArrayInput(req.body?.keywords);
      const parts = parsePartsInput(req.body?.parts, validation.nodeNames);

      const slug = makeUniqueSlug(titleEn || scientificCategory || 'uploaded-3d');
      const ext = validation.format;
      const mimeType = ext === 'glb' ? 'model/gltf-binary' : 'model/gltf+json';
      const storageKey = `model3d_up_${slug.replace(/[^a-z0-9_-]+/gi, '_')}.${ext}`;

      const saved = await savePersistentFile({
        storageKey,
        buffer: file.buffer,
        mimeType,
        requirePdfHeader: false,
      });

      // Duplicate SHA-256 warning check on public library
      const duplicateByHash = await db
        .select({ id: models3d.id, titleAr: models3d.titleAr })
        .from(models3d)
        .where(
          and(eq(models3d.sha256, saved.sha256), eq(models3d.libraryScope, 'public'))
        )
        .limit(1);

      if (duplicateByHash[0] && String(req.body?.allowDuplicate || '') !== 'true') {
        await deletePersistentFile(storageKey).catch(() => {});
        return res.status(409).json({
          error: `هذا الملف مطابق تماماً لنموذج موجود مسبقاً في المكتبة العامة بعنوان «${duplicateByHash[0].titleAr}».`,
          existingModelId: duplicateByHash[0].id,
        });
      }

      const fingerprint = computeConceptFingerprint(titleAr, scientificCategory, keywords);

      const inserted = await db
        .insert(models3d)
        .values({
          slug,
          titleAr,
          titleEn,
          descriptionAr: descriptionAr || `نموذج تعليمي ثلاثي الأبعاد: ${titleAr}.`,
          scientificSummaryAr: scientificSummaryAr || descriptionAr || '',
          scientificCategory,
          modelType: safeModelType,
          keywordsJson: keywords,
          partsJson: parts,
          gradeLevelId,
          subjectId,
          unitId,
          lessonId: lessonId ?? linkedLessonIds[0] ?? null,
          fileFormat: ext,
          originalFilename: file.originalname.slice(0, 180),
          storageKey,
          storageProvider: saved.storageProvider,
          mimeType,
          sizeBytes: saved.sizeBytes,
          sha256: saved.sha256,
          meshCount: validation.meshCount,
          vertexCount: validation.vertexCount,
          libraryScope: 'public',
          sourceType: 'uploaded',
          ownerUserId: ctx.userId,
          ownerStudentId: null,
          conceptFingerprint: fingerprint,
          reviewStatus: 'approved',
          isPublished: publishNow,
          reviewedBy: ctx.userId,
          reviewedAt: new Date(),
          publishedAt: publishNow ? new Date() : null,
        })
        .returning();

      const created = inserted[0];

      if (linkedLessonIds.length > 0) {
        const validLessons = await db
          .select()
          .from(lessons)
          .where(inArray(lessons.id, linkedLessonIds));
        for (const vl of validLessons) {
          await db
            .insert(model3dLessonLinks)
            .values({
              modelId: created.id,
              lessonId: vl.id,
              subjectId: vl.subjectId,
              unitId: vl.unitId,
              gradeLevelId,
              createdBy: ctx.userId,
            })
            .onConflictDoNothing();
        }
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'upload_3d_model',
        entityType: 'models_3d',
        entityId: created.id,
        details: {
          titleAr,
          fileFormat: ext,
          meshCount: validation.meshCount,
          vertexCount: validation.vertexCount,
          isPublished: publishNow,
        },
      });

      const [hydrated] = await hydrateModels3d([created]);
      res.status(201).json({
        model: hydrated,
        message: 'تم رفع النموذج ثلاثي الأبعاد والتحقق منه بنجاح.',
      });
    } catch (err) {
      console.error('POST /api/library-3d/manage/upload error:', err);
      res.status(500).json({ error: 'حدث خطأ أثناء رفع النموذج ثلاثي الأبعاد.' });
    }
  }
);

router.post(
  '/manage/:id/publish',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'معرف النموذج غير صالح.' });
      }
      const existing = await db.select().from(models3d).where(eq(models3d.id, id)).limit(1);
      const model = existing[0];
      if (!model) {
        return res.status(404).json({ error: 'النموذج غير موجود.' });
      }

      const publish = Boolean(req.body?.isPublished);
      const updated = await db
        .update(models3d)
        .set({
          libraryScope: 'public',
          reviewStatus: publish ? 'approved' : model.reviewStatus,
          isPublished: publish,
          publishedAt: publish ? model.publishedAt ?? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(models3d.id, id))
        .returning();

      await writeAuditLog({
        actorUserId: req.authCtx!.userId,
        actorRole: req.authCtx!.primaryRole,
        action: publish ? 'publish_3d_model' : 'unpublish_3d_model',
        entityType: 'models_3d',
        entityId: id,
        details: { titleAr: model.titleAr },
      });

      const [hydrated] = await hydrateModels3d(updated);
      res.json({ model: hydrated });
    } catch (err) {
      console.error('POST /api/library-3d/manage/:id/publish error:', err);
      res.status(500).json({ error: 'تعذر تحديث حالة نشر النموذج.' });
    }
  }
);

router.post(
  '/manage/:id/review',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'معرف النموذج غير صالح.' });
      }

      const decision = String(req.body?.decision || '').trim();
      const reviewNote = String(req.body?.reviewNote || '').trim();

      if (decision !== 'approve' && decision !== 'reject') {
        return res.status(400).json({ error: 'قرار المراجعة يجب أن يكون approve أو reject.' });
      }
      if (decision === 'reject' && reviewNote.length < 3) {
        return res.status(400).json({
          error: 'يرجى كتابة سبب واضح للرفض حتى يظهر للطالب.',
        });
      }

      const existing = await db.select().from(models3d).where(eq(models3d.id, id)).limit(1);
      const model = existing[0];
      if (!model) {
        return res.status(404).json({ error: 'النموذج غير موجود.' });
      }

      const approved = decision === 'approve';
      const updated = await db
        .update(models3d)
        .set({
          libraryScope: approved ? 'public' : 'personal',
          reviewStatus: approved ? 'approved' : 'rejected',
          isPublished: approved,
          reviewedBy: ctx.userId,
          reviewedAt: new Date(),
          reviewNote: reviewNote || (approved ? 'تمت الموافقة العلمية والنشر في المكتبة العامة.' : ''),
          publishedAt: approved ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(models3d.id, id))
        .returning();

      // Notify the student owner while preserving original ownership attribution
      if (model.ownerUserId) {
        await db
          .insert(notifications)
          .values({
            userId: model.ownerUserId,
            title: approved
              ? `تم اعتماد نموذجك ثلاثي الأبعاد: ${model.titleAr}`
              : `ملاحظة حول نموذجك ثلاثي الأبعاد: ${model.titleAr}`,
            body: approved
              ? 'وافق مدير المحتوى على نموذجك وتم نشره في المكتبة التعليمية العامة ثلاثية الأبعاد مع حفظ نسبتك إليه.'
              : `تعذر نشر النموذج في المكتبة العامة حالياً. السبب: ${reviewNote}`,
            type: 'library_3d_review',
            targetNav: 'library_3d',
            targetEntityId: id,
          })
          .catch(() => {});
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: approved ? 'approve_student_3d_model' : 'reject_student_3d_model',
        entityType: 'models_3d',
        entityId: id,
        details: {
          titleAr: model.titleAr,
          ownerUserId: model.ownerUserId,
          ownerStudentId: model.ownerStudentId,
          reviewNote,
        },
      });

      const [hydrated] = await hydrateModels3d(updated);
      res.json({
        model: hydrated,
        message: approved
          ? 'تم اعتماد النموذج ونشره في المكتبة العامة مع حفظ ملكية الطالب.'
          : 'تم رفض طلب النشر وإرسال الملاحظة إلى الطالب.',
      });
    } catch (err) {
      console.error('POST /api/library-3d/manage/:id/review error:', err);
      res.status(500).json({ error: 'تعذر إتمام مراجعة النموذج.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 7. Single Model Detail, Binary File Stream, Update, Delete & Submit-for-Review
// ---------------------------------------------------------------------------

router.get('/models/:id', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'معرف النموذج غير صالح.' });
    }

    const rows = await db.select().from(models3d).where(eq(models3d.id, id)).limit(1);
    const model = rows[0];
    if (!model) {
      return res.status(404).json({ error: 'النموذج ثلاثي الأبعاد غير موجود.' });
    }

    const actor = {
      userId: req.authCtx!.userId,
      roles: req.authCtx!.roles,
      studentProfileId: req.authCtx!.studentProfileId,
    };

    if (!canViewModel3d(model, actor)) {
      return res.status(403).json({
        error: 'ليست لديك صلاحية الوصول إلى هذا النموذج الخاص.',
      });
    }

    const [hydrated] = await hydrateModels3d([model]);
    res.json({ model: hydrated });
  } catch (err) {
    console.error('GET /api/library-3d/models/:id error:', err);
    res.status(500).json({ error: 'تعذر تحميل تفاصيل النموذج.' });
  }
});

router.get('/models/:id/file', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'معرف النموذج غير صالح.' });
    }

    const rows = await db.select().from(models3d).where(eq(models3d.id, id)).limit(1);
    const model = rows[0];
    if (!model) {
      return res.status(404).json({ error: 'النموذج ثلاثي الأبعاد غير موجود.' });
    }

    const actor = {
      userId: req.authCtx!.userId,
      roles: req.authCtx!.roles,
      studentProfileId: req.authCtx!.studentProfileId,
    };

    if (!canViewModel3d(model, actor)) {
      return res.status(403).json({
        error: 'ليست لديك صلاحية تحميل ملف هذا النموذج الخاص.',
      });
    }

    const stored = await readPersistentFile({
      storageKey: model.storageKey,
      storageProvider: model.storageProvider,
    });
    if (!stored || stored.buffer.length === 0) {
      return res.status(404).json({ error: 'ملف النموذج غير متوفر في التخزين الدائم.' });
    }

    res.setHeader(
      'Content-Type',
      model.fileFormat === 'gltf' ? 'model/gltf+json; charset=utf-8' : 'model/gltf-binary'
    );
    res.setHeader('Content-Length', String(stored.buffer.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${model.slug}.${model.fileFormat}"`);
    res.send(stored.buffer);
  } catch (err) {
    console.error('GET /api/library-3d/models/:id/file error:', err);
    res.status(500).json({ error: 'تعذر استرجاع ملف النموذج ثلاثي الأبعاد.' });
  }
});

router.patch('/models/:id', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'معرف النموذج غير صالح.' });
    }

    const rows = await db.select().from(models3d).where(eq(models3d.id, id)).limit(1);
    const model = rows[0];
    if (!model) {
      return res.status(404).json({ error: 'النموذج غير موجود.' });
    }

    const actor = {
      userId: req.authCtx!.userId,
      roles: req.authCtx!.roles,
      studentProfileId: req.authCtx!.studentProfileId,
    };

    if (!canEditOrDeleteModel3d(model, actor)) {
      return res.status(403).json({ error: 'ليست لديك صلاحية تعديل هذا النموذج.' });
    }

    const isStaff = canManage3dLibrary(actor.roles);
    const patch: Partial<typeof models3d.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (typeof req.body?.titleAr === 'string' && req.body.titleAr.trim().length >= 2) {
      patch.titleAr = req.body.titleAr.trim().slice(0, 120);
    }
    if (typeof req.body?.titleEn === 'string') {
      patch.titleEn = req.body.titleEn.trim().slice(0, 120);
    }
    if (typeof req.body?.descriptionAr === 'string' && req.body.descriptionAr.trim()) {
      patch.descriptionAr = req.body.descriptionAr.trim().slice(0, 900);
    }
    if (typeof req.body?.scientificSummaryAr === 'string') {
      patch.scientificSummaryAr = req.body.scientificSummaryAr.trim().slice(0, 900);
    }
    if (
      typeof req.body?.scientificCategory === 'string' &&
      VALID_CATEGORIES.has(req.body.scientificCategory.trim())
    ) {
      patch.scientificCategory = req.body.scientificCategory.trim();
    }
    if (
      typeof req.body?.modelType === 'string' &&
      VALID_MODEL_TYPES.has(req.body.modelType.trim())
    ) {
      patch.modelType = req.body.modelType.trim();
    }

    if (req.body?.keywords !== undefined) {
      patch.keywordsJson = parseStringArrayInput(req.body.keywords);
    }

    if (isStaff && req.body?.parts !== undefined) {
      patch.partsJson = parsePartsInput(req.body.parts);
    }

    if (req.body?.gradeLevelId !== undefined) {
      patch.gradeLevelId = Number(req.body.gradeLevelId) || null;
    }
    if (req.body?.subjectId !== undefined) {
      patch.subjectId = Number(req.body.subjectId) || null;
    }
    if (req.body?.unitId !== undefined) {
      patch.unitId = Number(req.body.unitId) || null;
    }
    if (req.body?.lessonId !== undefined) {
      patch.lessonId = Number(req.body.lessonId) || null;
    }

    patch.conceptFingerprint = computeConceptFingerprint(
      patch.titleAr || model.titleAr,
      patch.scientificCategory || model.scientificCategory,
      (patch.keywordsJson as string[] | undefined) || model.keywordsJson || []
    );

    const updated = await db
      .update(models3d)
      .set(patch)
      .where(eq(models3d.id, id))
      .returning();

    if (req.body?.linkedLessonIds !== undefined) {
      const nextLessonIds = parseIntArrayInput(req.body.linkedLessonIds);
      await db.delete(model3dLessonLinks).where(eq(model3dLessonLinks.modelId, id));
      if (nextLessonIds.length > 0) {
        const validLessons = await db
          .select()
          .from(lessons)
          .where(inArray(lessons.id, nextLessonIds));
        for (const vl of validLessons) {
          await db
            .insert(model3dLessonLinks)
            .values({
              modelId: id,
              lessonId: vl.id,
              subjectId: vl.subjectId,
              unitId: vl.unitId,
              gradeLevelId: updated[0].gradeLevelId,
              createdBy: actor.userId,
            })
            .onConflictDoNothing();
        }
      }
    }

    const [hydrated] = await hydrateModels3d(updated);
    res.json({ model: hydrated });
  } catch (err) {
    console.error('PATCH /api/library-3d/models/:id error:', err);
    res.status(500).json({ error: 'تعذر تحديث بيانات النموذج.' });
  }
});

router.delete('/models/:id', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'معرف النموذج غير صالح.' });
    }

    const rows = await db.select().from(models3d).where(eq(models3d.id, id)).limit(1);
    const model = rows[0];
    if (!model) {
      return res.status(404).json({ error: 'النموذج غير موجود.' });
    }

    const actor = {
      userId: req.authCtx!.userId,
      roles: req.authCtx!.roles,
      studentProfileId: req.authCtx!.studentProfileId,
    };

    if (!canEditOrDeleteModel3d(model, actor)) {
      return res.status(403).json({ error: 'ليست لديك صلاحية حذف هذا النموذج.' });
    }

    await db.delete(models3d).where(eq(models3d.id, id));

    const remainingWithKey = await db
      .select({ id: models3d.id })
      .from(models3d)
      .where(eq(models3d.storageKey, model.storageKey))
      .limit(1);

    if (remainingWithKey.length === 0) {
      await deletePersistentFile(model.storageKey).catch(() => {});
    }

    await writeAuditLog({
      actorUserId: actor.userId,
      actorRole: req.authCtx!.primaryRole,
      action: 'delete_3d_model',
      entityType: 'models_3d',
      entityId: id,
      details: { titleAr: model.titleAr, libraryScope: model.libraryScope },
    });

    res.json({ deleted: true, id });
  } catch (err) {
    console.error('DELETE /api/library-3d/models/:id error:', err);
    res.status(500).json({ error: 'تعذر حذف النموذج ثلاثي الأبعاد.' });
  }
});

router.post(
  '/models/:id/submit-review',
  requireAuth,
  forbidGuardianOnlyLearningTools,
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'معرف النموذج غير صالح.' });
      }

      const rows = await db.select().from(models3d).where(eq(models3d.id, id)).limit(1);
      const model = rows[0];
      if (!model) {
        return res.status(404).json({ error: 'النموذج غير موجود.' });
      }

      const actor = {
        userId: ctx.userId,
        roles: ctx.roles,
        studentProfileId: ctx.studentProfileId,
      };
      if (!isModelOwner(model, actor)) {
        return res.status(403).json({
          error: 'يمكن لمالك النموذج فقط إرسال طلب لنشره في المكتبة العامة.',
        });
      }
      if (model.libraryScope === 'public' && model.isPublished) {
        return res.status(400).json({ error: 'هذا النموذج منشور بالفعل في المكتبة العامة.' });
      }
      if (model.reviewStatus === 'pending_review') {
        return res.status(400).json({ error: 'هذا النموذج قيد المراجعة بالفعل لدى مدير المحتوى.' });
      }

      const updated = await db
        .update(models3d)
        .set({
          reviewStatus: 'pending_review',
          reviewNote: null,
          updatedAt: new Date(),
        })
        .where(eq(models3d.id, id))
        .returning();

      // Notify Content Managers & Admins
      const reviewerRoles = await db
        .select({ userId: userRoles.userId })
        .from(userRoles)
        .where(inArray(userRoles.role, ['content_manager', 'admin']));
      const reviewerIds = Array.from(new Set(reviewerRoles.map((r) => r.userId)));
      for (const reviewerId of reviewerIds) {
        await db
          .insert(notifications)
          .values({
            userId: reviewerId,
            title: `طلب مراجعة نموذج 3D جديد: ${model.titleAr}`,
            body: `أرسل الطالب ${ctx.displayName} نموذجاً ثلاثي الأبعاد للمراجعة والاعتماد في المكتبة العامة.`,
            type: 'library_3d_submission',
            targetNav: 'manage_3d_library',
            targetEntityId: id,
          })
          .catch(() => {});
      }

      const [hydrated] = await hydrateModels3d(updated);
      res.json({
        model: hydrated,
        message: 'تم إرسال النموذج للمراجعة من قِبل مدير المحتوى بنجاح.',
      });
    } catch (err) {
      console.error('POST /api/library-3d/models/:id/submit-review error:', err);
      res.status(500).json({ error: 'تعذر إرسال طلب المراجعة.' });
    }
  }
);

export default router;
