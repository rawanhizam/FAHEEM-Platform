import { Router } from 'express';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicTerms,
  aiRuns,
  assessmentQuestions,
  assessments,
  attempts,
  contentSources,
  enrollments,
  gradeLevels,
  lessons,
  lessonVersions,
  mediaAssets,
  questions,
  skillMastery,
  studentConversations,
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
import {
  analyzeMaterialToDraft,
  answer3DSceneQuestion,
  generateInteractive3DSceneSpec,
  generateLessonSpeechTts,
  orchestrateAdminPrompt,
  type ParsedCurriculumDraft,
  runStudentTutor,
  type SceneReferenceMedia,
} from '../services/server/gemini.ts';
import {
  EDUCATIONAL_SCENE_CATALOG,
  type InteractiveSceneSpec,
  resolveSceneTemplateForLesson,
  sanitizeAiSceneSpec,
} from '../services/domain/sceneCatalog.ts';
import { sanitizeQuestionForLearner } from '../services/domain/access.ts';
import { matchGradeOrderFromText } from '../services/domain/curriculum.ts';
import { ensureGradesTermsAndBackfill } from '../services/server/curriculumLibrary.ts';
import { readPersistentFile } from '../services/server/fileStorage.ts';
import {
  lookupIdempotentResponse,
  readIdempotencyKey,
  saveIdempotentResponse,
} from '../services/server/idempotency.ts';
import {
  beginTrackedAiOperation,
  formatAiRouteError,
  getTrackedAiOperation,
  makeAiDedupeKey,
  runWithInFlightDedupe,
  updateTrackedAiOperation,
} from '../services/server/aiGateway.ts';

function readOperationIdHeader(req: AuthRequest): string | null {
  const raw =
    (typeof req.headers['x-ai-operation-id'] === 'string' && req.headers['x-ai-operation-id']) ||
    (typeof req.body?.operationId === 'string' && req.body.operationId) ||
    '';
  const cleaned = raw.trim();
  return cleaned || null;
}

interface NormalizedPracticeQuestion {
  type: 'mcq' | 'true_false';
  prompt: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  skillTag: string;
}

function normalizeStudentPracticeQuestions(
  rawQuestions: unknown
): NormalizedPracticeQuestion[] {
  if (!Array.isArray(rawQuestions)) return [];
  const normalized: NormalizedPracticeQuestion[] = [];

  for (const item of rawQuestions) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const prompt = String(raw.prompt || '').trim();
    if (!prompt) continue;

    const rawType = String(raw.type || '').trim().toLowerCase();
    const isTrueFalse = rawType === 'true_false' || rawType === 'truefalse' || rawType === 'boolean';
    const explanation = String(raw.explanation || '').trim();
    const skillTag = String(raw.skillTag || 'تطبيق الدرس').trim() || 'تطبيق الدرس';

    if (isTrueFalse) {
      const rawAns = String(raw.correctAnswer ?? '').trim().toLowerCase();
      const isTrue =
        raw.correctAnswer === true ||
        rawAns === 'true' ||
        rawAns === 'صح' ||
        rawAns === 'صواب' ||
        rawAns === 'نعم';
      const isFalse =
        raw.correctAnswer === false ||
        rawAns === 'false' ||
        rawAns === 'خطأ' ||
        rawAns === 'خطا' ||
        rawAns === 'لا';
      if (!isTrue && !isFalse) continue;

      normalized.push({
        type: 'true_false',
        prompt,
        options: ['صح', 'خطأ'],
        correctAnswer: isTrue ? 'true' : 'false',
        explanation,
        skillTag,
      });
      continue;
    }

    const rawOptions = Array.isArray(raw.options)
      ? Array.from(
          new Set(
            raw.options
              .map((o) => String(o ?? '').trim())
              .filter(Boolean)
          )
        )
      : [];
    let correctAnswer = String(raw.correctAnswer ?? '').trim();
    if (!correctAnswer || rawOptions.length < 2) continue;

    const exactMatch = rawOptions.find((o) => o === correctAnswer);
    const insensitiveMatch =
      exactMatch ||
      rawOptions.find((o) => o.toLowerCase() === correctAnswer.toLowerCase());
    if (insensitiveMatch) {
      correctAnswer = insensitiveMatch;
    } else {
      rawOptions[0] = correctAnswer;
    }

    normalized.push({
      type: 'mcq',
      prompt,
      options: rawOptions.slice(0, 6),
      correctAnswer,
      explanation,
      skillTag,
    });
  }

  return normalized.slice(0, 5);
}

const ALLOWED_REFERENCE_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_INLINE_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_INLINE_LESSON_PDF_BYTES = 4 * 1024 * 1024;

async function loadLessonVisualAssets(params: {
  lessonId: number;
  pdfAssetId?: number | null;
  isEditor: boolean;
  includeBinary: boolean;
}): Promise<{
  metadata: Array<{ id: number; title: string; filename: string; mimeType: string }>;
  mediaForGemini: SceneReferenceMedia[];
}> {
  const attachedRows = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.lessonId, params.lessonId))
    .orderBy(desc(mediaAssets.createdAt));

  const visibleRows = attachedRows.filter(
    (a) => params.isEditor || a.status === 'published'
  );

  // Also include split lesson PDF asset if linked via lessons.pdfAssetId
  if (params.pdfAssetId && !visibleRows.some((r) => r.id === params.pdfAssetId)) {
    const pdfRows = await db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, params.pdfAssetId))
      .limit(1);
    if (pdfRows[0] && (params.isEditor || pdfRows[0].status === 'published')) {
      visibleRows.push(pdfRows[0]);
    }
  }

  const imageAssets = visibleRows.filter((a) => ALLOWED_REFERENCE_IMAGE_MIMES.has(a.mimeType));
  const pdfAssets = visibleRows.filter((a) => a.mimeType === 'application/pdf');

  const metadata = [...imageAssets, ...pdfAssets].map((a) => ({
    id: a.id,
    title: a.title,
    filename: a.originalFilename,
    mimeType: a.mimeType,
  }));

  if (!params.includeBinary) {
    return { metadata, mediaForGemini: [] };
  }

  const mediaForGemini: SceneReferenceMedia[] = [];
  // Prioritize actual diagram images first (up to 3 images)
  for (const img of imageAssets.slice(0, 3)) {
    if (img.sizeBytes > MAX_INLINE_IMAGE_BYTES) continue;
    try {
      const fileData = await readPersistentFile({
        storageKey: img.storageKey,
        storageProvider: img.storageProvider,
      });
      if (fileData && fileData.buffer.length <= MAX_INLINE_IMAGE_BYTES) {
        mediaForGemini.push({
          title: img.title,
          filename: img.originalFilename,
          mimeType: img.mimeType,
          base64Data: fileData.buffer.toString('base64'),
        });
      }
    } catch (err) {
      console.error('Failed reading lesson image asset for 3D generation:', img.id, err);
    }
  }

  // If no standalone image attachments exist, include the split lesson PDF (which often contains textbook diagrams)
  if (mediaForGemini.length === 0 && pdfAssets.length > 0) {
    const pdf = pdfAssets[0];
    if (pdf.sizeBytes <= MAX_INLINE_LESSON_PDF_BYTES) {
      try {
        const fileData = await readPersistentFile({
          storageKey: pdf.storageKey,
          storageProvider: pdf.storageProvider,
        });
        if (fileData && fileData.buffer.length <= MAX_INLINE_LESSON_PDF_BYTES) {
          mediaForGemini.push({
            title: pdf.title,
            filename: pdf.originalFilename,
            mimeType: 'application/pdf',
            base64Data: fileData.buffer.toString('base64'),
          });
        }
      } catch (err) {
        console.error('Failed reading lesson PDF asset for 3D generation:', pdf.id, err);
      }
    }
  }

  return { metadata, mediaForGemini };
}

async function resolveAiSubjectGradeTerm(gradeText?: string) {
  await ensureGradesTermsAndBackfill();
  const [allGrades, allTerms] = await Promise.all([
    db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
    db.select().from(academicTerms),
  ]);
  const order = matchGradeOrderFromText(gradeText);
  const grade = (order ? allGrades.find((g) => g.orderIndex === order) : null) ??
    allGrades.find((g) => g.orderIndex === 5) ??
    allGrades[0];
  const term1 = allTerms.find((t) => t.gradeLevelId === grade.id && t.termNumber === 1) ?? allTerms[0];
  return { gradeLevelId: grade.id, academicTermId: term1?.id ?? null, gradeName: grade.name };
}

const router = Router();

// Real server-side execution stage tracker for active AI operations (owner-scoped)
router.get('/operations/:operationId', requireAuth, (req: AuthRequest, res) => {
  const ctx = req.authCtx!;
  const opId = String(req.params.operationId || '').trim();
  if (!opId) {
    return res.status(400).json({ error: 'معرّف العملية مطلوب.' });
  }
  const op = getTrackedAiOperation(opId, ctx.userId);
  if (!op) {
    return res.status(404).json({ error: 'حالة العملية غير متاحة أو انتهت صلاحيتها.' });
  }
  res.json({ operation: op });
});

// ---------------------------------------------------------------------------
// Admin Agent Routes (Strictly limited to Admin / Content Manager)
// ---------------------------------------------------------------------------

router.get(
  '/admin/runs',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (_req, res) => {
    const runs = await db
      .select()
      .from(aiRuns)
      .where(eq(aiRuns.agentMode, 'admin_agent'))
      .orderBy(desc(aiRuns.createdAt))
      .limit(20);
    res.json({ runs });
  }
);

router.post(
  '/admin/analyze-source',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const { sourceId, instruction } = req.body || {};
      if (!sourceId) {
        return res.status(400).json({ error: 'معرّف المصدر مطلوب.' });
      }

      const rows = await db
        .select()
        .from(contentSources)
        .where(eq(contentSources.id, Number(sourceId)))
        .limit(1);
      const source = rows[0];
      if (!source) {
        return res.status(404).json({ error: 'المصدر غير موجود.' });
      }

      const opId = beginTrackedAiOperation({
        operationId: readOperationIdHeader(req),
        ownerUserId: ctx.userId,
        feature: 'admin_analyze_source',
        detailAr: `جارٍ تحليل ملف المصدر "${source.filename}" بالذكاء الاصطناعي...`,
      });

      const draft = await analyzeMaterialToDraft({
        filename: source.filename,
        extractedText: source.extractedText,
        instruction: instruction ? String(instruction) : undefined,
        operationId: opId,
      });

      updateTrackedAiOperation(opId, {
        stage: 'saving',
        detailAr: 'جارٍ حفظ مسودة التحليل في قاعدة البيانات...',
      });

      await db
        .update(contentSources)
        .set({ aiAnalysisDraft: draft as unknown as Record<string, unknown> })
        .where(eq(contentSources.id, source.id));

      const runRows = await db
        .insert(aiRuns)
        .values({
          userId: ctx.userId,
          agentMode: 'admin_agent',
          prompt: `تحليل المصدر: ${source.filename}`,
          planSummary: `استخراج هيكل مادة "${draft.subjectTitle}" مع ${draft.units?.length || 0} وحدات و${draft.questions?.length || 0} سؤال كمسودة قابلة للمراجعة.`,
          toolName: 'parse_learning_source',
          toolArgs: { sourceId: source.id, filename: source.filename },
          resultDraft: {
            kind: 'parsed_curriculum',
            sourceId: source.id,
            filename: source.filename,
            draft,
          },
          status: 'draft',
        })
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'ai_analyze_source',
        entityType: 'ai_run',
        entityId: runRows[0].id,
        details: { filename: source.filename },
      });

      updateTrackedAiOperation(opId, {
        stage: 'completed',
        detailAr: 'تم تحليل المصدر وحفظ المسودة بنجاح.',
      });

      res.status(201).json({ run: runRows[0], draft, operationId: opId });
    } catch (err: unknown) {
      console.error('analyze-source error:', err);
      const formatted = formatAiRouteError(err, 'تعذر تحليل المصدر بواسطة الذكاء الاصطناعي.');
      res.status(formatted.statusCode).json(formatted.body);
    }
  }
);

router.post(
  '/admin/orchestrate',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const { prompt, lessonId } = req.body || {};
      if (!prompt || !String(prompt).trim()) {
        return res.status(400).json({ error: 'يرجى كتابة الأمر المطلوب لوكيل الإدارة.' });
      }

      const allSubjects = await db.select().from(subjects);
      const allLessons = await db.select().from(lessons);
      const allAttempts = await db.select().from(attempts).limit(50);
      const allSkills = await db.select().from(skillMastery).limit(50);

      const subjectsSummary = allSubjects
        .map((s) => {
          const count = allLessons.filter((l) => l.subjectId === s.id).length;
          return `- [${s.id}] ${s.title} (${s.gradeLevel}) — الحالة: ${s.status} — الدروس: ${count}`;
        })
        .join('\n');

      const avgPct =
        allAttempts.length > 0
          ? Math.round(allAttempts.reduce((a, b) => a + b.percentage, 0) / allAttempts.length)
          : 0;
      const weakSkills = allSkills
        .filter((sk) => sk.masteryPct < 70)
        .map((sk) => `${sk.skillTag} (${sk.masteryPct}%)`);

      const analyticsSummary = `عدد المحاولات: ${allAttempts.length} | متوسط الدرجات: ${avgPct}% | المهارات التي تحتاج دعماً: ${weakSkills.join(', ') || 'لا توجد'}`;

      let selectedLessonContext = '';
      if (lessonId) {
        const lRows = await db
          .select()
          .from(lessons)
          .where(eq(lessons.id, Number(lessonId)))
          .limit(1);
        if (lRows[0]) {
          selectedLessonContext = `الدرس [${lRows[0].id}] ${lRows[0].title}\nالأهداف: ${(lRows[0].objectives || []).join(', ')}\nالشرح: ${lRows[0].explanation.slice(0, 1500)}`;
        }
      }

      const opId = beginTrackedAiOperation({
        operationId: readOperationIdHeader(req),
        ownerUserId: ctx.userId,
        feature: 'admin_orchestrate',
        detailAr: 'جارٍ تحليل أمر الإدارة وتجهيز المسودة...',
      });

      const decision = await orchestrateAdminPrompt({
        prompt: String(prompt).trim(),
        existingSubjectsSummary: subjectsSummary,
        analyticsSummary,
        selectedLessonContext,
        operationId: opId,
      });

      updateTrackedAiOperation(opId, {
        stage: 'saving',
        detailAr: 'جارٍ حفظ مسودة التنسيق الإداري...',
      });

      const runRows = await db
        .insert(aiRuns)
        .values({
          userId: ctx.userId,
          agentMode: 'admin_agent',
          prompt: String(prompt).trim(),
          planSummary: decision.planSummary,
          toolName: decision.toolName,
          toolArgs: { lessonId: lessonId || null },
          resultDraft: {
            kind: decision.toolName,
            message: decision.message,
            payload: decision.draftPayload,
          },
          status: 'draft',
        })
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'ai_admin_orchestrate',
        entityType: 'ai_run',
        entityId: runRows[0].id,
        details: { toolName: decision.toolName },
      });

      updateTrackedAiOperation(opId, {
        stage: 'completed',
        detailAr: 'تم تجهيز مسودة الأمر الإداري بنجاح.',
      });

      res.status(201).json({ run: runRows[0], decision, operationId: opId });
    } catch (err: unknown) {
      console.error('admin orchestrate error:', err);
      const formatted = formatAiRouteError(err, 'تعذر تنفيذ أمر الوكيل الإداري.');
      res.status(formatted.statusCode).json(formatted.body);
    }
  }
);

router.post(
  '/admin/runs/:id/commit',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const runId = Number(req.params.id);
      const idemKey = readIdempotencyKey(req);
      const idemPath = `/api/ai/admin/runs/${runId}/commit`;
      const cached = await lookupIdempotentResponse({
        key: idemKey,
        actorUserId: ctx.userId,
        method: 'POST',
        path: idemPath,
      });
      if (cached) {
        return res.status(cached.statusCode).json(cached.body);
      }

      const { actionMode, editedDraft } = req.body || {};
      // actionMode: 'save_draft' | 'approve' | 'publish' | 'reject'
      const runRows = await db
        .select()
        .from(aiRuns)
        .where(eq(aiRuns.id, runId))
        .limit(1);
      const run = runRows[0];
      if (!run) {
        return res.status(404).json({ error: 'السجل غير موجود.' });
      }

      if (actionMode === 'reject') {
        await db.update(aiRuns).set({ status: 'rejected' }).where(eq(aiRuns.id, runId));
        return res.json({ ok: true, status: 'rejected' });
      }

      if (run.status === 'published' || run.status === 'approved') {
        return res.status(409).json({
          code: 'ALREADY_COMMITTED',
          error: 'تم اعتماد أو نشر مخرجات هذه الجلسة مسبقاً ولا يمكن تكرار التنفيذ.',
        });
      }

      const targetStatus =
        actionMode === 'publish'
          ? 'published'
          : actionMode === 'approve'
            ? 'approved'
            : 'draft';

      const draftData = (editedDraft || run.resultDraft) as Record<string, unknown>;
      const createdIds: Record<string, unknown> = {};

      if (run.toolName === 'parse_learning_source') {
        const parsed = (draftData.draft || draftData) as ParsedCurriculumDraft;
        const filename = String(draftData.filename || 'مصدر مرفوع');
        const sourceId = Number(draftData.sourceId || 0) || undefined;
        const resolved = await resolveAiSubjectGradeTerm(parsed.gradeLevel);

        const subjRows = await db
          .insert(subjects)
          .values({
            title: parsed.subjectTitle || 'مادة مستخرجة',
            description: parsed.subjectDescription || '',
            gradeLevel: resolved.gradeName,
            gradeLevelId: resolved.gradeLevelId,
            academicTermId: resolved.academicTermId,
            status: targetStatus,
            createdBy: ctx.userId,
          })
          .returning();
        const subject = subjRows[0];
        createdIds.subjectId = subject.id;

        if (targetStatus === 'published') {
          const allStudents = await db
            .select({ id: studentProfiles.id })
            .from(studentProfiles)
            .where(eq(studentProfiles.gradeLevelId, resolved.gradeLevelId));
          for (const st of allStudents) {
            await db
              .insert(enrollments)
              .values({ studentId: st.id, subjectId: subject.id })
              .onConflictDoNothing();
          }
        }

        const lessonMap = new Map<string, { id: number; unitId: number }>();
        let uOrder = 1;
        for (const u of parsed.units || []) {
          const uRows = await db
            .insert(units)
            .values({
              subjectId: subject.id,
              title: u.title || `الوحدة ${uOrder}`,
              generalObjective: u.generalObjective || '',
              sortOrder: uOrder++,
            })
            .returning();
          const unit = uRows[0];

          let lOrder = 1;
          for (const l of u.lessons || []) {
            const lRows = await db
              .insert(lessons)
              .values({
                subjectId: subject.id,
                unitId: unit.id,
                title: l.title || `الدرس ${lOrder}`,
                objectives: l.objectives || [],
                explanation: l.explanation || '',
                definitions: l.definitions || [],
                examples: l.examples || [],
                activities: l.activities || [],
                estimatedMinutes: l.estimatedMinutes || 20,
                sourceReference: {
                  filename,
                  pages: l.sourcePages || [1],
                  sourceId,
                },
                status: targetStatus,
                approvedBy: targetStatus !== 'draft' ? ctx.userId : null,
                publishedAt: targetStatus === 'published' ? new Date() : null,
                sortOrder: lOrder++,
                createdBy: ctx.userId,
              })
              .returning();
            lessonMap.set(l.title, { id: lRows[0].id, unitId: unit.id });
            await db.insert(lessonVersions).values({
              lessonId: lRows[0].id,
              version: 1,
              snapshot: lRows[0] as unknown as Record<string, unknown>,
              changeNote: `إنشاء عبر تحليل ${filename}`,
              editedBy: ctx.userId,
            });
          }
        }

        const createdQuestionIds: number[] = [];
        for (const q of parsed.questions || []) {
          const linked = lessonMap.get(q.lessonTitle);
          const qRows = await db
            .insert(questions)
            .values({
              subjectId: subject.id,
              unitId: linked?.unitId ?? null,
              lessonId: linked?.id ?? null,
              type: q.type || 'mcq',
              prompt: q.prompt,
              options: q.options || [],
              correctAnswer: q.correctAnswer,
              explanation: q.explanation || '',
              skillTag: q.skillTag || 'فهم المفهوم',
              difficulty: q.difficulty || 'medium',
              marks: q.marks || 1,
              sourceReference: { filename, page: q.sourcePage || 1 },
              status: targetStatus === 'published' ? 'published' : 'approved',
              createdBy: ctx.userId,
            })
            .returning();
          createdQuestionIds.push(qRows[0].id);
        }

        if (createdQuestionIds.length > 0) {
          const asmRows = await db
            .insert(assessments)
            .values({
              subjectId: subject.id,
              title: `تقييم ${subject.title}`,
              description: `اختبار مستخرج من ${filename}`,
              status: targetStatus,
              createdBy: ctx.userId,
            })
            .returning();
          let order = 1;
          for (const qId of createdQuestionIds) {
            await db.insert(assessmentQuestions).values({
              assessmentId: asmRows[0].id,
              questionId: qId,
              sortOrder: order++,
            });
          }
          createdIds.assessmentId = asmRows[0].id;
        }
      } else if (run.toolName === 'create_subject_draft') {
        const p = (draftData.payload || draftData) as Record<string, unknown>;
        const resolved = await resolveAiSubjectGradeTerm(String(p.gradeLevel || ''));
        const subjRows = await db
          .insert(subjects)
          .values({
            title: String(p.title || 'مادة جديدة'),
            description: String(p.description || ''),
            gradeLevel: resolved.gradeName,
            gradeLevelId: resolved.gradeLevelId,
            academicTermId: resolved.academicTermId,
            status: targetStatus,
            createdBy: ctx.userId,
          })
          .returning();
        createdIds.subjectId = subjRows[0].id;

        if (targetStatus === 'published') {
          const allStudents = await db
            .select({ id: studentProfiles.id })
            .from(studentProfiles)
            .where(eq(studentProfiles.gradeLevelId, resolved.gradeLevelId));
          for (const st of allStudents) {
            await db
              .insert(enrollments)
              .values({ studentId: st.id, subjectId: subjRows[0].id })
              .onConflictDoNothing();
          }
        }

        const unitRows = await db
          .insert(units)
          .values({
            subjectId: subjRows[0].id,
            title: String(p.unitTitle || 'الوحدة الأولى'),
            generalObjective: String(p.description || ''),
            sortOrder: 1,
          })
          .returning();

        const lRows = await db
          .insert(lessons)
          .values({
            subjectId: subjRows[0].id,
            unitId: unitRows[0].id,
            title: String(p.lessonTitle || 'الدرس الأول'),
            objectives: Array.isArray(p.objectives) ? (p.objectives as string[]) : [],
            explanation: String(p.explanation || ''),
            status: targetStatus,
            approvedBy: targetStatus !== 'draft' ? ctx.userId : null,
            publishedAt: targetStatus === 'published' ? new Date() : null,
            createdBy: ctx.userId,
          })
          .returning();
        createdIds.lessonId = lRows[0].id;
      } else if (
        run.toolName === 'generate_question_bank' ||
        run.toolName === 'build_assessment_draft'
      ) {
        const p = (draftData.payload || draftData) as Record<string, unknown>;
        let subjectId = Number(p.subjectId || 0);
        if (!subjectId) {
          const firstSubj = await db.select().from(subjects).limit(1);
          if (!firstSubj[0]) {
            return res.status(400).json({ error: 'يرجى إنشاء مادة أولاً لربط الاختبار بها.' });
          }
          subjectId = firstSubj[0].id;
        }

        const asmRows = await db
          .insert(assessments)
          .values({
            subjectId,
            lessonId: p.lessonId ? Number(p.lessonId) : null,
            title: String(p.title || 'نموذج اختبار مقترح'),
            durationMinutes: Number(p.durationMinutes || 15),
            passingScore: Number(p.passingScore || 60),
            status: targetStatus,
            createdBy: ctx.userId,
          })
          .returning();
        createdIds.assessmentId = asmRows[0].id;

        const qList = Array.isArray(p.questions) ? (p.questions as Array<Record<string, unknown>>) : [];
        let order = 1;
        for (const q of qList) {
          const qRows = await db
            .insert(questions)
            .values({
              subjectId,
              lessonId: p.lessonId ? Number(p.lessonId) : null,
              type: String(q.type || 'mcq'),
              prompt: String(q.prompt || ''),
              options: q.options ?? [],
              correctAnswer: q.correctAnswer ?? '',
              explanation: String(q.explanation || ''),
              skillTag: String(q.skillTag || 'فهم المفهوم'),
              difficulty: String(q.difficulty || 'medium'),
              marks: Number(q.marks || 1),
              status: targetStatus === 'published' ? 'published' : 'approved',
              createdBy: ctx.userId,
            })
            .returning();
          await db.insert(assessmentQuestions).values({
            assessmentId: asmRows[0].id,
            questionId: qRows[0].id,
            sortOrder: order++,
          });
        }
      }

      await db
        .update(aiRuns)
        .set({
          status: targetStatus,
          resultDraft: draftData,
        })
        .where(eq(aiRuns.id, runId));

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: `ai_commit_${targetStatus}`,
        entityType: 'ai_run',
        entityId: runId,
        details: createdIds,
      });

      const responseBody = { ok: true, status: targetStatus, createdIds };
      await saveIdempotentResponse({
        key: idemKey,
        actorUserId: ctx.userId,
        method: 'POST',
        path: idemPath,
        statusCode: 200,
        body: responseBody,
      });
      res.json(responseBody);
    } catch (err) {
      console.error('ai commit error:', err);
      res.status(500).json({ error: 'تعذر حفظ واعتماد مخرجات الوكيل.' });
    }
  }
);

// ---------------------------------------------------------------------------
// Student Agent Routes (Strictly isolated to active learner + published lesson)
// ---------------------------------------------------------------------------

router.get('/student/conversations', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  const ctx = req.authCtx!;
  const studentId = ctx.activeStudentId;
  const lessonId = req.query.lessonId ? Number(req.query.lessonId) : null;
  if (!studentId) {
    return res.json({ messages: [], latestPracticeAssessment: null });
  }

  const rows = lessonId
    ? await db
        .select()
        .from(studentConversations)
        .where(
          and(
            eq(studentConversations.studentId, studentId),
            eq(studentConversations.lessonId, lessonId)
          )
        )
        .orderBy(asc(studentConversations.createdAt))
    : await db
        .select()
        .from(studentConversations)
        .where(eq(studentConversations.studentId, studentId))
        .orderBy(asc(studentConversations.createdAt))
        .limit(40);

  let latestPracticeAssessment: Record<string, unknown> | null = null;
  if (lessonId) {
    const practiceRows = await db
      .select()
      .from(assessments)
      .where(
        and(
          eq(assessments.lessonId, lessonId),
          eq(assessments.isPractice, true),
          eq(assessments.createdBy, ctx.userId),
          eq(assessments.status, 'published')
        )
      )
      .orderBy(desc(assessments.createdAt))
      .limit(5);

    for (const candidate of practiceRows) {
      const linkRows = await db
        .select()
        .from(assessmentQuestions)
        .where(eq(assessmentQuestions.assessmentId, candidate.id))
        .orderBy(asc(assessmentQuestions.sortOrder));
      if (linkRows.length === 0) continue;

      const qIds = linkRows.map((l) => l.questionId);
      const qRows = await db
        .select()
        .from(questions)
        .where(inArray(questions.id, qIds));
      const qMap = new Map(qRows.map((q) => [q.id, q]));
      const orderedQuestions = linkRows
        .map((l) => qMap.get(l.questionId))
        .filter((q): q is typeof questions.$inferSelect => Boolean(q))
        .map((q) => sanitizeQuestionForLearner(q, false));

      if (orderedQuestions.length > 0) {
        latestPracticeAssessment = {
          ...candidate,
          questions: orderedQuestions,
        };
        break;
      }
    }
  }

  res.json({ messages: rows, latestPracticeAssessment });
});

router.post('/student/chat', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  const ctx = req.authCtx!;
  const opId = beginTrackedAiOperation({
    operationId: readOperationIdHeader(req),
    ownerUserId: ctx.userId,
    feature: 'student_tutor_chat',
    detailAr: 'جارٍ تحضير سياق الدرس وإرسال سؤالك إلى فهيم...',
  });

  try {
    const studentId = ctx.activeStudentId;
    if (!studentId) {
      updateTrackedAiOperation(opId, {
        stage: 'failed',
        errorMessageAr: 'يتطلب وكيل الطالب وجود ملف طالب نشط.',
        retryable: false,
      });
      return res.status(403).json({ error: 'يتطلب وكيل الطالب وجود ملف طالب نشط.' });
    }

    const { lessonId, message, modeHint, activeSceneSummary } = req.body || {};
    if (!lessonId || !message || !String(message).trim()) {
      updateTrackedAiOperation(opId, {
        stage: 'failed',
        errorMessageAr: 'يرجى اختيار الدرس المنشور وكتابة سؤالك.',
        retryable: false,
      });
      return res.status(400).json({ error: 'يرجى اختيار الدرس المنشور وكتابة سؤالك.' });
    }

    const idemKey = readIdempotencyKey(req);
    const idemPath = `/api/ai/student/chat/${Number(lessonId)}`;
    if (idemKey) {
      const cached = await lookupIdempotentResponse({
        key: idemKey,
        actorUserId: ctx.userId,
        method: 'POST',
        path: idemPath,
      });
      if (cached) {
        updateTrackedAiOperation(opId, {
          stage: 'completed',
          detailAr: 'تم استرجاع الإجابة المحفوظة لنفس الطلب.',
        });
        return res.status(cached.statusCode).json(cached.body);
      }
    }

    const lessonRows = await db
      .select()
      .from(lessons)
      .where(eq(lessons.id, Number(lessonId)))
      .limit(1);
    const lesson = lessonRows[0];
    if (!lesson || lesson.status !== 'published') {
      updateTrackedAiOperation(opId, {
        stage: 'failed',
        errorMessageAr: 'لا يمكن لوكيل الطالب الوصول إلى درس غير منشور.',
        retryable: false,
      });
      return res.status(403).json({
        error: 'لا يمكن لوكيل الطالب الوصول إلى درس غير منشور.',
      });
    }

    const userMsg = String(message).trim();
    const dedupeKey = idemKey
      ? makeAiDedupeKey('student_chat', ctx.userId, `${lesson.id}:${idemKey}`)
      : null;

    const responsePayload = await runWithInFlightDedupe(dedupeKey, async () => {
      const [subjRows, spRows, skills, priorMessages] = await Promise.all([
        db.select().from(subjects).where(eq(subjects.id, lesson.subjectId)).limit(1),
        db.select().from(studentProfiles).where(eq(studentProfiles.id, studentId)).limit(1),
        db.select().from(skillMastery).where(eq(skillMastery.studentId, studentId)),
        db
          .select({
            role: studentConversations.role,
            content: studentConversations.content,
          })
          .from(studentConversations)
          .where(
            and(
              eq(studentConversations.studentId, studentId),
              eq(studentConversations.lessonId, lesson.id)
            )
          )
          .orderBy(asc(studentConversations.createdAt)),
      ]);

      const weakSkillsSummary = skills
        .filter((s) => s.masteryPct < 75)
        .map((s) => `${s.skillTag}: ${s.masteryPct}%`)
        .join('، ');

      const tutorOutput = await runStudentTutor({
        studentName: spRows[0]?.displayName || ctx.displayName,
        gradeLevel: spRows[0]?.gradeLevel || 'عام',
        lessonTitle: lesson.title,
        subjectTitle: subjRows[0]?.title || 'مادة',
        objectives: lesson.objectives || [],
        explanation: lesson.explanation || '',
        examples: lesson.examples || [],
        recentMistakesSummary: weakSkillsSummary,
        conversationHistory: priorMessages.slice(-6),
        studentMessage: userMsg,
        modeHint: modeHint ? String(modeHint) : undefined,
        activeSceneSummary: activeSceneSummary ? String(activeSceneSummary).slice(0, 1200) : undefined,
        operationId: opId,
      });

      updateTrackedAiOperation(opId, {
        stage: 'saving',
        detailAr: 'جارٍ حفظ المحادثة والتمارين التفاعلية في حسابك...',
      });

      // Atomic conversation persistence: persist both turns ONLY after AI succeeds
      await db.insert(studentConversations).values([
        {
          studentId,
          lessonId: lesson.id,
          role: 'user',
          content: userMsg,
        },
        {
          studentId,
          lessonId: lesson.id,
          role: 'assistant',
          content: tutorOutput.reply,
        },
      ]);

      await db.insert(aiRuns).values({
        userId: ctx.userId,
        studentProfileId: studentId,
        agentMode: 'student_agent',
        prompt: userMsg,
        planSummary: tutorOutput.toolUsed,
        toolName: tutorOutput.toolUsed,
        toolArgs: { lessonId: lesson.id, studentId },
        status: 'completed',
      });

      // Validate and normalize practice questions BEFORE inserting assessment (never insert 0-question assessment)
      const validPracticeQuestions = normalizeStudentPracticeQuestions(
        tutorOutput.practiceQuestions
      );

      let practiceAssessment = null;
      let sanitizedPracticeQuestions: ReturnType<typeof sanitizeQuestionForLearner>[] = [];

      if (validPracticeQuestions.length > 0) {
        const asmRows = await db
          .insert(assessments)
          .values({
            subjectId: lesson.subjectId,
            unitId: lesson.unitId,
            lessonId: lesson.id,
            title: `تدريب فهيم التفاعلي: ${lesson.title}`,
            description: 'تمارين إضافية مرتبطة بأهداف الدرس مع تصحيح آلي فوري على الخادم',
            durationMinutes: 10,
            maxAttempts: 5,
            passingScore: 60,
            status: 'published',
            isPractice: true,
            createdBy: ctx.userId,
          })
          .returning();

        const sanitizedQs = [];
        let order = 1;
        for (const pq of validPracticeQuestions) {
          const qRows = await db
            .insert(questions)
            .values({
              subjectId: lesson.subjectId,
              unitId: lesson.unitId,
              lessonId: lesson.id,
              type: pq.type,
              prompt: pq.prompt,
              options: pq.options,
              correctAnswer: pq.correctAnswer,
              explanation: pq.explanation,
              skillTag: pq.skillTag,
              difficulty: 'medium',
              marks: 1,
              status: 'published',
              createdBy: ctx.userId,
            })
            .returning();
          await db.insert(assessmentQuestions).values({
            assessmentId: asmRows[0].id,
            questionId: qRows[0].id,
            sortOrder: order++,
          });
          sanitizedQs.push(sanitizeQuestionForLearner(qRows[0], false));
        }

        sanitizedPracticeQuestions = sanitizedQs;
        practiceAssessment = {
          ...asmRows[0],
          questions: sanitizedQs,
        };
      }

      const payload = {
        reply: tutorOutput.reply,
        toolUsed: tutorOutput.toolUsed,
        nextRecommendation: tutorOutput.nextRecommendation || null,
        interactiveSteps: tutorOutput.interactiveSteps || [],
        followUpSuggestions: tutorOutput.followUpSuggestions || [],
        suggestedSceneTemplate: tutorOutput.suggestedSceneTemplate || null,
        shouldOpen3D: Boolean(tutorOutput.shouldOpen3D),
        practiceAssessment,
        practiceQuestions: sanitizedPracticeQuestions,
        operationId: opId,
      };

      if (idemKey) {
        await saveIdempotentResponse({
          key: idemKey,
          actorUserId: ctx.userId,
          method: 'POST',
          path: idemPath,
          statusCode: 200,
          body: payload as unknown as Record<string, unknown>,
        });
      }

      return payload;
    });

    updateTrackedAiOperation(opId, {
      stage: 'completed',
      detailAr: 'تم تجهيز رد فهيم وحفظه بنجاح.',
    });

    res.json(responsePayload);
  } catch (err: unknown) {
    console.error('student chat error:', err);
    const formatted = formatAiRouteError(err, 'تعذر التواصل مع وكيل فهيم.');
    updateTrackedAiOperation(opId, {
      stage: 'failed',
      errorMessageAr: formatted.body.error,
      retryable: formatted.body.retryable,
    });
    res.status(formatted.statusCode).json(formatted.body);
  }
});

// Generate Arabic speech audio (WAV) via Gemini TTS (gemini-3.8-flash-lite-tts)
router.post('/student/tts', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const { text, voiceName } = req.body || {};
    const cleanText = String(text || '').trim();
    if (!cleanText) {
      return res.status(400).json({ error: 'يرجى تزويد النص المطلوب قراءته صوتياً.' });
    }
    const result = await generateLessonSpeechTts({
      text: cleanText,
      voiceName: voiceName ? String(voiceName) : undefined,
      operationId: readOperationIdHeader(req),
    });
    res.json(result);
  } catch (err: unknown) {
    console.error('student tts error:', err);
    const formatted = formatAiRouteError(err, 'تعذر توليد الشرح الصوتي حالياً.');
    res.status(formatted.statusCode).json(formatted.body);
  }
});

// Fetch persisted AI-generated 3D scenes & attached visual assets for a lesson
router.get('/student/3d-scenes', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const lessonId = req.query.lessonId ? Number(req.query.lessonId) : null;
    const isEditor =
      ctx.roles.includes('admin') || ctx.roles.includes('content_manager');

    const runs = await db
      .select()
      .from(aiRuns)
      .where(
        and(
          eq(aiRuns.toolName, 'generate_3d_scene'),
          ctx.activeStudentId
            ? eq(aiRuns.studentProfileId, ctx.activeStudentId)
            : eq(aiRuns.userId, ctx.userId)
        )
      )
      .orderBy(desc(aiRuns.createdAt))
      .limit(20);

    const savedScenes: Array<{ id: number; lessonId: number | null; scene: InteractiveSceneSpec; createdAt: Date }> = [];
    for (const r of runs) {
      const rd = (r.resultDraft || {}) as { lessonId?: number | null; sceneSpec?: InteractiveSceneSpec };
      if (!rd.sceneSpec) continue;
      if (lessonId && rd.lessonId !== lessonId) continue;
      savedScenes.push({
        id: r.id,
        lessonId: rd.lessonId ?? null,
        scene: rd.sceneSpec,
        createdAt: r.createdAt,
      });
    }

    let recommendedTemplate: string | null = null;
    let lessonVisualAssets: Array<{ id: number; title: string; filename: string; mimeType: string }> = [];

    if (lessonId) {
      const lRows = await db.select().from(lessons).where(eq(lessons.id, lessonId)).limit(1);
      if (lRows[0] && (isEditor || lRows[0].status === 'published')) {
        const sRows = await db
          .select()
          .from(subjects)
          .where(eq(subjects.id, lRows[0].subjectId))
          .limit(1);
        recommendedTemplate = resolveSceneTemplateForLesson({
          lessonTitle: lRows[0].title,
          subjectTitle: sRows[0]?.title,
          explanation: lRows[0].explanation,
        });
        const visuals = await loadLessonVisualAssets({
          lessonId: lRows[0].id,
          pdfAssetId: lRows[0].pdfAssetId,
          isEditor,
          includeBinary: false,
        });
        lessonVisualAssets = visuals.metadata;
      }
    }

    res.json({
      savedScenes,
      lessonVisualAssets,
      recommendedTemplate,
      catalog: Object.values(EDUCATIONAL_SCENE_CATALOG),
    });
  } catch (err) {
    console.error('GET /student/3d-scenes error:', err);
    res.status(500).json({ error: 'تعذر تحميل المشاهد ثلاثية الأبعاد المحفوظة.' });
  }
});

// Generate and persist a dynamic, lesson-aware & image-aware 3D interactive blueprint
router.post('/student/3d-scene', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const {
      lessonId,
      conceptPrompt,
      referenceImageBase64,
      referenceImageMimeType,
      referenceImageTitle,
    } = req.body || {};
    const isEditor =
      ctx.roles.includes('admin') || ctx.roles.includes('content_manager');

    let lessonTitle = String(conceptPrompt || 'مفهوم تعليمي تفاعلي').trim();
    let subjectTitle = 'العلوم';
    let explanation = '';
    let objectives: string[] = [];
    let definitions: Array<{ term: string; definition: string }> = [];
    let examples: Array<{ title: string; content: string }> = [];
    let resolvedLessonId: number | null = null;
    let referenceMedia: SceneReferenceMedia[] = [];

    if (lessonId) {
      const lRows = await db
        .select()
        .from(lessons)
        .where(eq(lessons.id, Number(lessonId)))
        .limit(1);
      const lesson = lRows[0];
      if (!lesson) {
        return res.status(404).json({ error: 'الدرس غير موجود.' });
      }
      if (!isEditor && lesson.status !== 'published') {
        return res.status(403).json({ error: 'لا يمكن توليد مشهد ثلاثي الأبعاد لدرس غير منشور.' });
      }
      resolvedLessonId = lesson.id;
      lessonTitle = lesson.title;
      explanation = lesson.explanation || '';
      objectives = lesson.objectives || [];
      definitions = lesson.definitions || [];
      examples = lesson.examples || [];

      const sRows = await db
        .select()
        .from(subjects)
        .where(eq(subjects.id, lesson.subjectId))
        .limit(1);
      if (sRows[0]) subjectTitle = sRows[0].title;

      const loadedVisuals = await loadLessonVisualAssets({
        lessonId: lesson.id,
        pdfAssetId: lesson.pdfAssetId,
        isEditor,
        includeBinary: true,
      });
      referenceMedia = loadedVisuals.mediaForGemini;
    }

    // Optional uploaded reference diagram image directly from the 3D Lab
    if (referenceImageBase64 && typeof referenceImageBase64 === 'string') {
      const mime = String(referenceImageMimeType || 'image/png').trim().toLowerCase();
      if (!ALLOWED_REFERENCE_IMAGE_MIMES.has(mime)) {
        return res.status(400).json({ error: 'صيغة الصورة غير مدعومة (يرجى استخدام PNG أو JPG أو WebP).' });
      }
      const cleanB64 = referenceImageBase64.replace(/^data:[^;]+;base64,/, '');
      const estimatedBytes = Math.floor((cleanB64.length * 3) / 4);
      if (estimatedBytes > MAX_INLINE_IMAGE_BYTES) {
        return res.status(400).json({ error: 'حجم الصورة المرجعية يتجاوز الحد المسموح (5 ميجابايت).' });
      }
      referenceMedia = [
        {
          title: String(referenceImageTitle || 'رسم علمي مرفوع').trim(),
          filename: String(referenceImageTitle || 'diagram.png').trim(),
          mimeType: mime,
          base64Data: cleanB64,
        },
        ...referenceMedia,
      ].slice(0, 3);
    }

    let gradeLevel = 'الصف الخامس';
    if (ctx.activeStudentId) {
      const spRows = await db
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.id, ctx.activeStudentId))
        .limit(1);
      if (spRows[0]?.gradeLevel) gradeLevel = spRows[0].gradeLevel;
    }

    const opId = beginTrackedAiOperation({
      operationId: readOperationIdHeader(req),
      ownerUserId: ctx.userId,
      feature: 'student_3d_scene',
      detailAr: 'جارٍ تحليل الدرس وتوليد النموذج ثلاثي الأبعاد...',
    });

    const sceneSpec = await generateInteractive3DSceneSpec({
      lessonTitle,
      subjectTitle,
      gradeLevel,
      objectives,
      explanation,
      definitions,
      examples,
      conceptPrompt: conceptPrompt ? String(conceptPrompt) : undefined,
      lessonId: resolvedLessonId,
      referenceMedia,
      operationId: opId,
    });

    updateTrackedAiOperation(opId, {
      stage: 'saving',
      detailAr: 'جارٍ حفظ النموذج ثلاثي الأبعاد في مكتبتك...',
    });

    const saved = await db
      .insert(aiRuns)
      .values({
        userId: ctx.userId,
        studentProfileId: ctx.activeStudentId,
        agentMode: 'student_agent',
        prompt: String(conceptPrompt || `مشهد 3D ديناميكي لدرس: ${lessonTitle}`).trim(),
        planSummary: sceneSpec.titleAr,
        toolName: 'generate_3d_scene',
        toolArgs: {
          lessonId: resolvedLessonId,
          templateId: sceneSpec.templateId,
          visualizable: sceneSpec.visualizable !== false,
          sourceImageUsed: Boolean(sceneSpec.sourceImageUsed),
          analyzedAssetsCount: referenceMedia.length,
        },
        resultDraft: {
          lessonId: resolvedLessonId,
          sceneSpec: sceneSpec as unknown as Record<string, unknown>,
        },
        status: 'completed',
      })
      .returning();

    updateTrackedAiOperation(opId, {
      stage: 'completed',
      detailAr: 'تم توليد وحفظ النموذج ثلاثي الأبعاد بنجاح.',
    });

    res.status(201).json({
      id: saved[0].id,
      scene: sceneSpec,
      analyzedAssetsCount: referenceMedia.length,
      operationId: opId,
    });
  } catch (err: unknown) {
    console.error('POST /student/3d-scene error:', err);
    const formatted = formatAiRouteError(err, 'تعذر إنشاء المشهد ثلاثي الأبعاد حالياً.');
    res.status(formatted.statusCode).json(formatted.body);
  }
});

// Contextual Q&A grounded in BOTH the active lesson and the currently rendered 3D model
router.post('/student/3d-ask', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const { lessonId, sceneSpec, selectedPartId, question } = req.body || {};
    const cleanQuestion = String(question || '').trim();
    if (!cleanQuestion) {
      return res.status(400).json({ error: 'يرجى كتابة سؤالك حول النموذج ثلاثي الأبعاد.' });
    }
    if (!sceneSpec || typeof sceneSpec !== 'object') {
      return res.status(400).json({ error: 'بيانات النموذج ثلاثي الأبعاد النشط مطلوبة.' });
    }

    const isEditor =
      ctx.roles.includes('admin') || ctx.roles.includes('content_manager');

    let lessonTitle = String((sceneSpec as InteractiveSceneSpec).titleAr || 'نموذج علمي');
    let subjectTitle = String((sceneSpec as InteractiveSceneSpec).subjectTagAr || 'العلوم');
    let objectives: string[] = [];
    let explanation = String((sceneSpec as InteractiveSceneSpec).descriptionAr || '');
    let resolvedLessonId: number | null = null;

    if (lessonId) {
      const lRows = await db
        .select()
        .from(lessons)
        .where(eq(lessons.id, Number(lessonId)))
        .limit(1);
      const lesson = lRows[0];
      if (!lesson) {
        return res.status(404).json({ error: 'الدرس غير موجود.' });
      }
      if (!isEditor && lesson.status !== 'published') {
        return res.status(403).json({ error: 'لا يمكن طرح أسئلة على درس غير منشور.' });
      }
      resolvedLessonId = lesson.id;
      lessonTitle = lesson.title;
      objectives = lesson.objectives || [];
      explanation = lesson.explanation || explanation;
      const sRows = await db
        .select()
        .from(subjects)
        .where(eq(subjects.id, lesson.subjectId))
        .limit(1);
      if (sRows[0]) subjectTitle = sRows[0].title;
    }

    let studentName = ctx.displayName;
    let gradeLevel = 'الصف الخامس';
    if (ctx.activeStudentId) {
      const spRows = await db
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.id, ctx.activeStudentId))
        .limit(1);
      if (spRows[0]) {
        studentName = spRows[0].displayName;
        gradeLevel = spRows[0].gradeLevel;
      }
    }

    const safeSpec = sanitizeAiSceneSpec(sceneSpec, lessonTitle, {
      lessonId: resolvedLessonId,
      gradeLevelAr: gradeLevel,
      subjectTagAr: subjectTitle,
    });

    const answer = await answer3DSceneQuestion({
      studentName,
      gradeLevel,
      lessonTitle,
      subjectTitle,
      objectives,
      explanation,
      sceneSpec: safeSpec,
      selectedPartId: selectedPartId ? String(selectedPartId) : null,
      question: cleanQuestion,
      operationId: readOperationIdHeader(req),
    });

    if (ctx.activeStudentId && resolvedLessonId) {
      await db.insert(studentConversations).values([
        {
          studentId: ctx.activeStudentId,
          lessonId: resolvedLessonId,
          role: 'user',
          content: `🧊 [المختبر 3D] ${cleanQuestion}`,
        },
        {
          studentId: ctx.activeStudentId,
          lessonId: resolvedLessonId,
          role: 'assistant',
          content: answer.reply,
        },
      ]);
    }

    await db.insert(aiRuns).values({
      userId: ctx.userId,
      studentProfileId: ctx.activeStudentId,
      agentMode: 'student_agent',
      prompt: cleanQuestion,
      planSummary: `إجابة تفاعلية على النموذج 3D: ${safeSpec.titleAr}`,
      toolName: 'ask_3d_scene',
      toolArgs: {
        lessonId: resolvedLessonId,
        selectedPartId: selectedPartId || null,
        highlightPartId: answer.highlightPartId || null,
      },
      status: 'completed',
    });

    res.json(answer);
  } catch (err: unknown) {
    console.error('POST /student/3d-ask error:', err);
    const formatted = formatAiRouteError(err, 'تعذر الإجابة عن السؤال حول النموذج حالياً.');
    res.status(formatted.statusCode).json(formatted.body);
  }
});

export default router;
