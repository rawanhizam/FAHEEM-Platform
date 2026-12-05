import crypto from 'crypto';
import path from 'path';
import { Router } from 'express';
import multer from 'multer';
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicTerms,
  assessmentQuestions,
  assessments,
  classScheduleEntries,
  classSchedules,
  gradeLevels,
  lessons,
  notifications,
  questions,
  smartImportFiles,
  smartImportJobs,
  studentEnrollments,
  studentProfiles,
  subjects,
  users,
} from '../db/schema.ts';
import {
  type AuthRequest,
  requireAuth,
  requireRoles,
  writeAuditLog,
} from '../services/server/auth.ts';
import {
  readPersistentFile,
  savePersistentFile,
} from '../services/server/fileStorage.ts';
import {
  detectKindAndValidateMagicBytes,
  MAX_SMART_IMPORT_FILE_BYTES,
  MAX_SMART_IMPORT_FILES,
  parseUploadedSmartBundle,
} from '../services/server/smartDocumentParser.ts';
import {
  analyzeAssessmentDocumentWithAi,
  analyzeScheduleDocumentWithAi,
} from '../services/server/smartImporterAi.ts';
import {
  beginTrackedAiOperation,
  formatAiRouteError,
  updateTrackedAiOperation,
} from '../services/server/aiGateway.ts';
import { assertExternalAiProcessingAllowed } from '../services/server/platformSettings.ts';
import {
  computeBundleSha256,
  validateAndEnrichAssessmentDraft,
  validateAndEnrichScheduleDraft,
  type CatalogGradeRef,
  type CatalogLessonRef,
  type CatalogSubjectRef,
} from '../services/domain/smartImport.ts';
import { validateClassScheduleSlot } from '../services/domain/schedule.ts';
import {
  lookupIdempotentResponse,
  readIdempotencyKey,
  saveIdempotentResponse,
} from '../services/server/idempotency.ts';
import { getRecipientUserIdsForStudent } from '../services/server/notifications.ts';
import type {
  ExtractedAssessmentDraft,
  ExtractedScheduleDraft,
  SmartImportJobItem,
  SmartImportType,
} from '../types.ts';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: MAX_SMART_IMPORT_FILES,
    fileSize: MAX_SMART_IMPORT_FILE_BYTES,
  },
});

function sanitizeStorageExt(filename: string, mimeType: string): string {
  const ext = path.extname(filename || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
  if (['.docx', '.xlsx', '.pdf', '.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    return ext;
  }
  if (mimeType === 'application/pdf') return '.pdf';
  if (mimeType === 'image/png') return '.png';
  if (mimeType === 'image/webp') return '.webp';
  if (mimeType === 'image/jpeg') return '.jpg';
  return '.bin';
}

function sanitizeDownloadFilename(raw: string): string {
  const clean = String(raw || 'file')
    .replace(/[\r\n"\\]/g, '_')
    .trim();
  return clean || 'file';
}

async function loadCatalogRefs(): Promise<{
  grades: CatalogGradeRef[];
  subjects: CatalogSubjectRef[];
  lessons: CatalogLessonRef[];
}> {
  const [gradeRows, termRows, subjectRows, lessonRows] = await Promise.all([
    db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
    db.select().from(academicTerms).orderBy(asc(academicTerms.termNumber)),
    db.select().from(subjects).orderBy(asc(subjects.id)),
    db.select({ id: lessons.id, subjectId: lessons.subjectId, title: lessons.title }).from(lessons),
  ]);

  const termsByGrade = new Map<number, CatalogGradeRef['terms']>();
  for (const t of termRows) {
    const list = termsByGrade.get(t.gradeLevelId) ?? [];
    list.push({
      id: t.id,
      termNumber: t.termNumber,
      name: t.name,
      shortName: t.shortName,
    });
    termsByGrade.set(t.gradeLevelId, list);
  }

  return {
    grades: gradeRows.map((g) => ({
      id: g.id,
      orderIndex: g.orderIndex,
      name: g.name,
      terms: termsByGrade.get(g.id) ?? [],
    })),
    subjects: subjectRows.map((s) => ({
      id: s.id,
      title: s.title,
      gradeLevelId: s.gradeLevelId,
      academicTermId: s.academicTermId,
      gradeLevel: s.gradeLevel,
    })),
    lessons: lessonRows,
  };
}

async function hydrateJobs(
  jobRows: Array<typeof smartImportJobs.$inferSelect>
): Promise<SmartImportJobItem[]> {
  if (jobRows.length === 0) return [];
  const jobIds = jobRows.map((j) => j.id);
  const [fileRows, userRows] = await Promise.all([
    db
      .select()
      .from(smartImportFiles)
      .where(inArray(smartImportFiles.jobId, jobIds))
      .orderBy(asc(smartImportFiles.pageOrder), asc(smartImportFiles.id)),
    db.select({ id: users.id, displayName: users.displayName }).from(users),
  ]);

  const userMap = new Map(userRows.map((u) => [u.id, u.displayName]));
  const filesByJob = new Map<number, Array<typeof smartImportFiles.$inferSelect>>();
  for (const f of fileRows) {
    const list = filesByJob.get(f.jobId) ?? [];
    list.push(f);
    filesByJob.set(f.jobId, list);
  }

  return jobRows.map((job) => {
    const extracted =
      job.extractedJson && Object.keys(job.extractedJson).length > 0
        ? (job.extractedJson as unknown as ExtractedAssessmentDraft | ExtractedScheduleDraft)
        : null;
    const reviewed =
      job.reviewedJson && Object.keys(job.reviewedJson).length > 0
        ? (job.reviewedJson as unknown as ExtractedAssessmentDraft | ExtractedScheduleDraft)
        : null;
    const files = (filesByJob.get(job.id) ?? []).map((f) => ({
      id: f.id,
      jobId: f.jobId,
      pageOrder: f.pageOrder,
      originalFilename: f.originalFilename,
      mimeType: f.mimeType,
      sizeBytes: f.sizeBytes,
      sha256: f.sha256,
      downloadUrl: `/api/smart-imports/files/${f.id}/download`,
      createdAt: f.createdAt.toISOString(),
    }));

    return {
      id: job.id,
      importType: job.importType as SmartImportType,
      bundleSha256: job.bundleSha256,
      title: job.title,
      status: job.status as SmartImportJobItem['status'],
      modelUsed: job.modelUsed,
      extractedDraft: extracted,
      reviewedDraft: reviewed,
      activeDraft: reviewed ?? extracted,
      issuesCount: job.issuesCount,
      errorMessage: job.errorMessage || '',
      targetAssessmentId: job.targetAssessmentId,
      targetScheduleId: job.targetScheduleId,
      createdBy: job.createdBy,
      createdByName: userMap.get(job.createdBy) || 'الإدارة',
      approvedBy: job.approvedBy,
      approvedAt: job.approvedAt ? job.approvedAt.toISOString() : null,
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString(),
      files,
    };
  });
}

async function notifyClassStudentsScheduleImported(params: {
  gradeLevelId: number;
  title: string;
  body: string;
  scheduleId: number;
}): Promise<void> {
  try {
    const [directStudents, enrollmentRows] = await Promise.all([
      db
        .select({ id: studentProfiles.id })
        .from(studentProfiles)
        .where(
          and(
            eq(studentProfiles.gradeLevelId, params.gradeLevelId),
            eq(studentProfiles.status, 'active')
          )
        ),
      db
        .select({ studentId: studentEnrollments.studentId })
        .from(studentEnrollments)
        .where(
          and(
            eq(studentEnrollments.gradeLevelId, params.gradeLevelId),
            eq(studentEnrollments.status, 'active')
          )
        ),
    ]);
    const studentIds = Array.from(
      new Set([...directStudents.map((s) => s.id), ...enrollmentRows.map((e) => e.studentId)])
    );
    if (studentIds.length === 0) return;

    const recipientSet = new Set<number>();
    const studentByRecipient = new Map<number, number>();
    for (const sid of studentIds) {
      const recips = await getRecipientUserIdsForStudent(sid);
      for (const uid of recips) {
        recipientSet.add(uid);
        if (!studentByRecipient.has(uid)) studentByRecipient.set(uid, sid);
      }
    }

    const rows = Array.from(recipientSet).map((uid) => ({
      userId: uid,
      studentId: studentByRecipient.get(uid) ?? null,
      title: params.title,
      body: params.body,
      type: 'schedule',
      dedupeKey: null,
      targetNav: 'schedule',
      targetEntityId: params.scheduleId,
      isRead: false,
    }));
    if (rows.length > 0) {
      await db.insert(notifications).values(rows);
    }
  } catch (err) {
    console.error('notifyClassStudentsScheduleImported warning:', err);
  }
}

// ---------------------------------------------------------------------------
// List & Inspect Jobs + Download Original Persistent Files
// ---------------------------------------------------------------------------

router.get(
  '/',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const typeParam = String(req.query.type || '').trim();
      const rows =
        typeParam === 'assessment' || typeParam === 'class_schedule'
          ? await db
              .select()
              .from(smartImportJobs)
              .where(
                and(
                  eq(smartImportJobs.importType, typeParam),
                  ne(smartImportJobs.status, 'discarded')
                )
              )
              .orderBy(desc(smartImportJobs.createdAt))
              .limit(30)
          : await db
              .select()
              .from(smartImportJobs)
              .where(ne(smartImportJobs.status, 'discarded'))
              .orderBy(desc(smartImportJobs.createdAt))
              .limit(40);

      const jobs = await hydrateJobs(rows);
      res.json({ jobs });
    } catch (err) {
      console.error('GET /smart-imports error:', err);
      res.status(500).json({ error: 'تعذر تحميل سجل الاستيراد الذكي.' });
    }
  }
);

router.get(
  '/files/:fileId/download',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const fileId = Number(req.params.fileId);
      if (!Number.isInteger(fileId) || fileId <= 0) {
        return res.status(400).json({ error: 'معرّف الملف غير صالح.' });
      }
      const rows = await db
        .select()
        .from(smartImportFiles)
        .where(eq(smartImportFiles.id, fileId))
        .limit(1);
      const fileRecord = rows[0];
      if (!fileRecord) {
        return res.status(404).json({ error: 'الملف غير موجود.' });
      }

      const blob = await readPersistentFile({
        storageKey: fileRecord.storageKey,
        storageProvider: fileRecord.storageProvider,
      });
      if (!blob) {
        return res.status(404).json({ error: 'تعذر استرجاع الملف من التخزين الدائم.' });
      }

      const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
      const safeName = sanitizeDownloadFilename(fileRecord.originalFilename);
      res.setHeader('Content-Type', fileRecord.mimeType || blob.mimeType || 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=0, no-store');
      res.setHeader(
        'Content-Disposition',
        `${disposition}; filename="file"; filename*=UTF-8''${encodeURIComponent(safeName)}`
      );
      res.send(blob.buffer);
    } catch (err) {
      console.error('GET /smart-imports/files/:fileId/download error:', err);
      res.status(500).json({ error: 'تعذر تنزيل الملف.' });
    }
  }
);

router.get(
  '/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'معرّف طلب الاستيراد غير صالح.' });
      }
      const rows = await db
        .select()
        .from(smartImportJobs)
        .where(eq(smartImportJobs.id, id))
        .limit(1);
      if (!rows[0]) {
        return res.status(404).json({ error: 'طلب الاستيراد غير موجود.' });
      }
      const hydrated = await hydrateJobs(rows);
      res.json({ job: hydrated[0] });
    } catch (err) {
      console.error('GET /smart-imports/:id error:', err);
      res.status(500).json({ error: 'تعذر تحميل تفاصيل الاستيراد.' });
    }
  }
);

// ---------------------------------------------------------------------------
// Upload & AI Analysis (DOCX, XLSX, PDF, JPG, PNG, WEBP + Multi-Page Images)
// ---------------------------------------------------------------------------

router.post(
  '/analyze',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  (req, res, next) => {
    upload.array('files', MAX_SMART_IMPORT_FILES)(req, res, (err: unknown) => {
      if (err) {
        const msg =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? 'حجم أحد الملفات يتجاوز الحد المسموح (20 ميجابايت).'
            : err instanceof multer.MulterError && err.code === 'LIMIT_FILE_COUNT'
            ? `يمكن رفع حتى ${MAX_SMART_IMPORT_FILES} ملفات أو صور في الطلب الواحد.`
            : 'تعذر استلام الملفات المرفوعة.';
        return res.status(400).json({ error: msg });
      }
      next();
    });
  },
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const aiGate = await assertExternalAiProcessingAllowed();
      if (!aiGate.allowed) {
        return res.status(503).json({ error: aiGate.error });
      }
      const importType = String(req.body?.importType || '').trim() as SmartImportType;
      if (importType !== 'assessment' && importType !== 'class_schedule') {
        return res.status(400).json({ error: 'نوع الاستيراد غير صالح (assessment أو class_schedule).' });
      }
      const forceReanalyze = String(req.body?.forceReanalyze || '') === 'true';

      const uploadedFiles = (req.files as Express.Multer.File[] | undefined) || [];
      if (uploadedFiles.length === 0) {
        return res.status(400).json({ error: 'يرجى اختيار ملف أو صورة واحدة على الأقل للتحليل.' });
      }

      // Fix UTF-8 filenames if browsers send latin1-encoded multipart filenames
      const decodedFiles = uploadedFiles.map((f, idx) => {
        let filename = f.originalname || `page_${idx + 1}`;
        try {
          if (/[\u0080-\u00ff]/.test(filename) && !/[\u0600-\u06ff]/.test(filename)) {
            const utf8Decoded = Buffer.from(filename, 'latin1').toString('utf8');
            if (/[\u0600-\u06ff]/.test(utf8Decoded)) {
              filename = utf8Decoded;
            }
          }
        } catch {
          // keep original
        }
        const sha256 = crypto.createHash('sha256').update(f.buffer).digest('hex');
        const check = detectKindAndValidateMagicBytes(filename, f.mimetype, f.buffer);
        return {
          originalFilename: filename,
          mimeType: f.mimetype,
          buffer: f.buffer,
          pageOrder: idx + 1,
          sha256,
          validation: check,
        };
      });

      const invalid = decodedFiles.find((f) => !f.validation.ok);
      if (invalid && !invalid.validation.ok) {
        return res.status(400).json({ error: invalid.validation.error });
      }

      const bundleSha256 = computeBundleSha256(
        importType,
        decodedFiles.map((f) => f.sha256)
      );

      // Duplicate file/bundle prevention
      if (!forceReanalyze) {
        const existingJobs = await db
          .select()
          .from(smartImportJobs)
          .where(
            and(
              eq(smartImportJobs.importType, importType),
              eq(smartImportJobs.bundleSha256, bundleSha256),
              ne(smartImportJobs.status, 'discarded'),
              ne(smartImportJobs.status, 'failed')
            )
          )
          .orderBy(desc(smartImportJobs.createdAt))
          .limit(1);

        if (existingJobs[0]) {
          const hydrated = await hydrateJobs(existingJobs);
          return res.status(200).json({
            duplicate: true,
            existingJob: hydrated[0],
            message:
              existingJobs[0].status === 'approved'
                ? 'تم رفع واعتماد هذا الملف مسبقًا. تم فتح السجل السابق لتجنب تكرار البيانات.'
                : 'تم تحليل هذا الملف مسبقًا ولديك مسودة جاهزة للمراجعة. يمكنك متابعة مراجعتها مباشرة أو إعادة التحليل إذا رغبت.',
          });
        }
      }

      // Create processing job first
      const defaultTitle =
        decodedFiles.length === 1
          ? decodedFiles[0].originalFilename.replace(/\.[^.]+$/, '')
          : `${importType === 'assessment' ? 'اختبار متعدد الصفحات' : 'جدول حصص متعدد الصفحات'} (${decodedFiles.length} صفحات)`;

      const [createdJob] = await db
        .insert(smartImportJobs)
        .values({
          importType,
          bundleSha256,
          title: defaultTitle,
          status: 'processing',
          createdBy: ctx.userId,
        })
        .returning();

      // Persist every uploaded original file durably
      for (const file of decodedFiles) {
        const normalizedMime = file.validation.ok ? file.validation.normalizedMime : file.mimeType;
        const ext = sanitizeStorageExt(file.originalFilename, normalizedMime);
        const storageKey = `smart_${createdJob.id}_p${file.pageOrder}_${crypto.randomBytes(6).toString('hex')}${ext}`;
        const saved = await savePersistentFile({
          storageKey,
          buffer: file.buffer,
          mimeType: normalizedMime,
        });
        await db.insert(smartImportFiles).values({
          jobId: createdJob.id,
          pageOrder: file.pageOrder,
          originalFilename: file.originalFilename,
          mimeType: normalizedMime,
          sizeBytes: saved.sizeBytes,
          sha256: saved.sha256,
          storageKey,
          storageProvider: saved.storageProvider,
        });
      }

      const requestedOpId =
        typeof req.headers['x-ai-operation-id'] === 'string'
          ? req.headers['x-ai-operation-id'].trim()
          : null;
      const opId = beginTrackedAiOperation({
        operationId: requestedOpId,
        ownerUserId: ctx.userId,
        feature: importType === 'assessment' ? 'smart_import_assessment' : 'smart_import_schedule',
        detailAr:
          importType === 'assessment'
            ? 'جارٍ استخراج الأسئلة والإجابات من ملف الاختبار...'
            : 'جارٍ تحليل ملف الجدول الدراسي واستخراج الحصص...',
      });

      try {
        const [parsedBundle, catalog] = await Promise.all([
          parseUploadedSmartBundle(
            decodedFiles.map((f) => ({
              originalFilename: f.originalFilename,
              mimeType: f.validation.ok ? f.validation.normalizedMime : f.mimeType,
              buffer: f.buffer,
              pageOrder: f.pageOrder,
            }))
          ),
          loadCatalogRefs(),
        ]);

        let draft: ExtractedAssessmentDraft | ExtractedScheduleDraft;
        let modelUsed: string;
        if (importType === 'assessment') {
          const result = await analyzeAssessmentDocumentWithAi({
            bundle: parsedBundle,
            catalog,
            operationId: opId,
          });
          draft = result.draft;
          modelUsed = result.modelUsed;
        } else {
          const result = await analyzeScheduleDocumentWithAi({
            bundle: parsedBundle,
            catalog,
            operationId: opId,
          });
          draft = result.draft;
          modelUsed = result.modelUsed;
        }

        updateTrackedAiOperation(opId, {
          stage: 'saving',
          detailAr: 'جارٍ حفظ مسودة الاستيراد الذكي للمراجعة...',
          modelUsed,
        });

        const resolvedTitle = draft.title || defaultTitle;
        const [updatedJob] = await db
          .update(smartImportJobs)
          .set({
            title: resolvedTitle,
            status: 'needs_review',
            modelUsed,
            extractedJson: draft as unknown as Record<string, unknown>,
            reviewedJson: draft as unknown as Record<string, unknown>,
            issuesCount: draft.issues.length,
            errorMessage: '',
            updatedAt: new Date(),
          })
          .where(eq(smartImportJobs.id, createdJob.id))
          .returning();

        await writeAuditLog({
          actorUserId: ctx.userId,
          actorRole: ctx.primaryRole,
          action:
            importType === 'assessment'
              ? 'smart_import_analyzed_assessment'
              : 'smart_import_analyzed_schedule',
          entityType: 'smart_import_job',
          entityId: updatedJob.id,
          details: {
            filesCount: decodedFiles.length,
            modelUsed,
            issuesCount: draft.issues.length,
          },
        });

        updateTrackedAiOperation(opId, {
          stage: 'completed',
          detailAr: 'تم تحليل الملف وتجهيز المسودة للمراجعة بنجاح.',
          modelUsed,
        });

        const hydrated = await hydrateJobs([updatedJob]);
        return res.status(201).json({
          duplicate: false,
          job: hydrated[0],
          operationId: opId,
        });
      } catch (aiErr) {
        const formatted = formatAiRouteError(aiErr, 'تعذر تحليل الملف بالذكاء الاصطناعي.');
        updateTrackedAiOperation(opId, {
          stage: 'failed',
          errorMessageAr: formatted.body.error,
          retryable: formatted.body.retryable,
        });
        await db
          .update(smartImportJobs)
          .set({
            status: 'failed',
            errorMessage: formatted.body.error,
            updatedAt: new Date(),
          })
          .where(eq(smartImportJobs.id, createdJob.id));
        return res.status(formatted.statusCode).json({ ...formatted.body, jobId: createdJob.id });
      }
    } catch (err) {
      console.error('POST /smart-imports/analyze error:', err);
      res.status(500).json({ error: 'تعذر معالجة الملفات المرفوعة.' });
    }
  }
);

// ---------------------------------------------------------------------------
// Save User Review Edits Before Approval
// ---------------------------------------------------------------------------

router.patch(
  '/:id/draft',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const rows = await db
        .select()
        .from(smartImportJobs)
        .where(eq(smartImportJobs.id, id))
        .limit(1);
      const job = rows[0];
      if (!job) {
        return res.status(404).json({ error: 'طلب الاستيراد غير موجود.' });
      }
      if (job.status === 'approved') {
        return res.status(409).json({ error: 'تم اعتماد هذا الاستيراد بالفعل ولا يمكن تعديل مسودته.' });
      }

      const incomingDraft = req.body?.draft;
      if (!incomingDraft || typeof incomingDraft !== 'object') {
        return res.status(400).json({ error: 'بيانات المسودة غير مكتملة.' });
      }

      const catalog = await loadCatalogRefs();
      const validated =
        job.importType === 'assessment'
          ? validateAndEnrichAssessmentDraft(incomingDraft, catalog)
          : validateAndEnrichScheduleDraft(incomingDraft, catalog);

      const [updated] = await db
        .update(smartImportJobs)
        .set({
          title: validated.title || job.title,
          reviewedJson: validated as unknown as Record<string, unknown>,
          issuesCount: validated.issues.length,
          status: 'needs_review',
          updatedAt: new Date(),
        })
        .where(eq(smartImportJobs.id, id))
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'smart_import_updated_draft',
        entityType: 'smart_import_job',
        entityId: id,
        details: { issuesCount: validated.issues.length },
      });

      const hydrated = await hydrateJobs([updated]);
      res.json({ job: hydrated[0] });
    } catch (err) {
      console.error('PATCH /smart-imports/:id/draft error:', err);
      res.status(500).json({ error: 'تعذر حفظ التعديلات على المسودة.' });
    }
  }
);

// ---------------------------------------------------------------------------
// Explicit User Approval & Final Save (Never Auto-Published Before Approval)
// ---------------------------------------------------------------------------

router.post(
  '/:id/approve',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const idempotencyKey = readIdempotencyKey(req);
      if (idempotencyKey) {
        const cached = await lookupIdempotentResponse({
          key: idempotencyKey,
          actorUserId: ctx.userId,
          method: 'POST',
          path: `/api/smart-imports/${id}/approve`,
        });
        if (cached) {
          return res.status(cached.statusCode).json(cached.body);
        }
      }

      const rows = await db
        .select()
        .from(smartImportJobs)
        .where(eq(smartImportJobs.id, id))
        .limit(1);
      const job = rows[0];
      if (!job) {
        return res.status(404).json({ error: 'طلب الاستيراد غير موجود.' });
      }
      if (job.status === 'approved') {
        return res.status(409).json({
          code: 'ALREADY_APPROVED',
          error: 'تم اعتماد وحفظ هذا الملف مسبقًا لتفادي تكرار البيانات.',
          targetAssessmentId: job.targetAssessmentId,
          targetScheduleId: job.targetScheduleId,
        });
      }

      const catalog = await loadCatalogRefs();
      const rawDraft = req.body?.draft ?? job.reviewedJson ?? job.extractedJson;

      if (job.importType === 'assessment') {
        const draft = validateAndEnrichAssessmentDraft(
          (rawDraft || {}) as Partial<ExtractedAssessmentDraft>,
          catalog
        );
        const publishStatus = req.body?.publishStatus === 'published' ? 'published' : 'draft';

        if (!draft.title) {
          return res.status(400).json({ error: 'يرجى إدخال عنوان للاختبار قبل الاعتماد.' });
        }
        if (!draft.subjectId) {
          return res.status(400).json({ error: 'يرجى اختيار المادة الدراسية قبل الاعتماد.' });
        }
        if (draft.questions.length === 0) {
          return res.status(400).json({ error: 'يجب أن يحتوي الاختبار على سؤال واحد على الأقل.' });
        }

        // Guardrail: verify every question has valid prompt and objective questions have explicit answer chosen by user or file
        for (let idx = 0; idx < draft.questions.length; idx += 1) {
          const q = draft.questions[idx];
          const num = idx + 1;
          if (!q.prompt.trim()) {
            return res.status(400).json({ error: `السؤال رقم ${num}: نص السؤال مطلوب.` });
          }
          if (q.type === 'mcq' && q.options.length < 2) {
            return res.status(400).json({
              error: `السؤال رقم ${num}: يجب إضافة خيارين على الأقل لسؤال الاختيار من متعدد.`,
            });
          }
          if (q.type !== 'open_ended' && (q.correctAnswer === null || q.correctAnswer === '')) {
            return res.status(400).json({
              error: `السؤال رقم ${num}: يرجى تحديد الإجابة الصحيحة يدويًا لأنها لم تكن مذكورة في الملف.`,
            });
          }
        }

        const primaryFile = await db
          .select({ originalFilename: smartImportFiles.originalFilename })
          .from(smartImportFiles)
          .where(eq(smartImportFiles.jobId, id))
          .orderBy(asc(smartImportFiles.pageOrder))
          .limit(1);

        const [createdAssessment] = await db
          .insert(assessments)
          .values({
            subjectId: draft.subjectId,
            lessonId: draft.lessonId,
            title: draft.title,
            description: draft.description,
            instructions: draft.instructions,
            durationMinutes: draft.durationMinutes || 15,
            maxAttempts: draft.maxAttempts || 3,
            passingScore: draft.passingScore ?? 60,
            status: publishStatus,
            isPractice: Boolean(draft.isPractice),
            createdBy: ctx.userId,
          })
          .returning();

        for (let idx = 0; idx < draft.questions.length; idx += 1) {
          const q = draft.questions[idx];
          const normalizedAnswer =
            q.correctAnswer === null || q.correctAnswer === undefined
              ? ''
              : q.type === 'true_false'
              ? Boolean(q.correctAnswer === true || q.correctAnswer === 'true')
              : q.correctAnswer;

          const [createdQ] = await db
            .insert(questions)
            .values({
              subjectId: draft.subjectId,
              lessonId: draft.lessonId,
              type: q.type,
              prompt: q.prompt,
              options: q.type === 'true_false' ? ['صح', 'خطأ'] : q.options,
              correctAnswer: normalizedAnswer,
              explanation: q.explanation || '',
              skillTag: q.skillTag || 'فهم المفهوم',
              difficulty: q.difficulty || 'medium',
              marks: q.marks || 1,
              sourceReference: {
                filename: primaryFile[0]?.originalFilename,
                page: q.sourcePage ?? undefined,
              },
              status: publishStatus === 'published' ? 'published' : 'approved',
              createdBy: ctx.userId,
            })
            .returning();

          await db.insert(assessmentQuestions).values({
            assessmentId: createdAssessment.id,
            questionId: createdQ.id,
            sortOrder: idx + 1,
            marksOverride: q.marks || 1,
          });
        }

        const [updatedJob] = await db
          .update(smartImportJobs)
          .set({
            title: draft.title,
            status: 'approved',
            reviewedJson: draft as unknown as Record<string, unknown>,
            issuesCount: 0,
            targetAssessmentId: createdAssessment.id,
            approvedBy: ctx.userId,
            approvedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(smartImportJobs.id, id))
          .returning();

        await writeAuditLog({
          actorUserId: ctx.userId,
          actorRole: ctx.primaryRole,
          action: 'smart_import_approved_assessment',
          entityType: 'assessment',
          entityId: createdAssessment.id,
          details: {
            jobId: id,
            title: createdAssessment.title,
            questionsCount: draft.questions.length,
            status: publishStatus,
          },
        });

        const hydrated = await hydrateJobs([updatedJob]);
        const payload = {
          assessment: createdAssessment,
          job: hydrated[0],
        };
        if (idempotencyKey) {
          await saveIdempotentResponse({
            key: idempotencyKey,
            actorUserId: ctx.userId,
            method: 'POST',
            path: `/api/smart-imports/${id}/approve`,
            statusCode: 201,
            body: payload as unknown as Record<string, unknown>,
          });
        }
        return res.status(201).json(payload);
      }

      // --- Class Schedule Approval (Single Shared Schedule per Class) ---
      const draft = validateAndEnrichScheduleDraft(
        (rawDraft || {}) as Partial<ExtractedScheduleDraft>,
        catalog
      );
      const replaceExistingActive = Boolean(req.body?.replaceExistingActive);

      if (!draft.gradeLevelId || !draft.academicTermId) {
        return res.status(400).json({
          error: 'يرجى تحديد الصف الدراسي والفصل الدراسي قبل اعتماد جدول الحصص.',
        });
      }
      if (draft.slots.length === 0) {
        return res.status(400).json({
          error: 'يجب أن يحتوي الجدول على حصة واحدة على الأقل قبل الاعتماد.',
        });
      }

      // Strict validation of every slot & overlap check
      const validatedSlots: Array<{
        dayOfWeek: number;
        startTime: string;
        endTime: string;
        subjectId: number;
        lessonId: number | null;
        teacherName: string;
        notes: string;
      }> = [];

      for (let idx = 0; idx < draft.slots.length; idx += 1) {
        const s = draft.slots[idx];
        const num = idx + 1;
        if (s.dayOfWeek === null || s.dayOfWeek < 0 || s.dayOfWeek > 6) {
          return res.status(400).json({ error: `الحصة رقم ${num}: يرجى تحديد اليوم الصحيح.` });
        }
        if (!s.subjectId) {
          return res.status(400).json({ error: `الحصة رقم ${num}: يرجى اختيار المادة الدراسية.` });
        }
        const slotCheck = validateClassScheduleSlot(
          {
            id: num,
            dayOfWeek: s.dayOfWeek,
            startTime: s.startTime,
            endTime: s.endTime,
            subjectId: s.subjectId,
            lessonId: s.lessonId,
          },
          validatedSlots.map((v, i) => ({
            id: i + 1,
            dayOfWeek: v.dayOfWeek,
            startTime: v.startTime,
            endTime: v.endTime,
          }))
        );
        if (!slotCheck.ok) {
          return res.status(400).json({ error: `الحصة رقم ${num}: ${slotCheck.error}` });
        }
        validatedSlots.push({
          dayOfWeek: s.dayOfWeek,
          startTime: s.startTime,
          endTime: s.endTime,
          subjectId: s.subjectId,
          lessonId: s.lessonId,
          teacherName: s.teacherName || '',
          notes: s.notes || '',
        });
      }

      // Check existing active schedule for the exact same (gradeLevelId, academicTermId)
      const existingActiveRows = await db
        .select()
        .from(classSchedules)
        .where(
          and(
            eq(classSchedules.gradeLevelId, draft.gradeLevelId),
            eq(classSchedules.academicTermId, draft.academicTermId),
            eq(classSchedules.status, 'active')
          )
        )
        .limit(1);

      if (existingActiveRows[0] && !replaceExistingActive) {
        return res.status(409).json({
          code: 'ACTIVE_SCHEDULE_EXISTS',
          error:
            'يوجد جدول حصص نشط بالفعل لهذا الصف والفصل الدراسي. يُمنع إنشاء جداول مكررة للفصل نفسه — يمكنك تفعيل خيار أرشفة الجدول الحالي واستبداله بالجدول الجديد.',
          existingScheduleId: existingActiveRows[0].id,
          existingScheduleTitle: existingActiveRows[0].title,
        });
      }

      const previousVersions = await db
        .select({ versionNumber: classSchedules.versionNumber })
        .from(classSchedules)
        .where(
          and(
            eq(classSchedules.gradeLevelId, draft.gradeLevelId),
            eq(classSchedules.academicTermId, draft.academicTermId)
          )
        );
      const nextVersion =
        previousVersions.reduce((max, row) => Math.max(max, row.versionNumber || 0), 0) + 1;

      const archivedScheduleId = existingActiveRows[0]?.id ?? null;
      if (existingActiveRows[0] && replaceExistingActive) {
        await db
          .update(classSchedules)
          .set({
            status: 'archived',
            archiveReason: 'تمت الأرشفة تلقائيًا عند اعتماد جدول حصص جديد مستورد بالذكاء الاصطناعي',
            archivedBy: ctx.userId,
            archivedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(classSchedules.id, existingActiveRows[0].id));
      }

      const [createdSchedule] = await db
        .insert(classSchedules)
        .values({
          gradeLevelId: draft.gradeLevelId,
          academicTermId: draft.academicTermId,
          title: draft.title || 'جدول الحصص الأسبوعي',
          timezone: draft.timezone || 'Asia/Riyadh',
          status: 'active',
          versionNumber: nextVersion,
          createdBy: ctx.userId,
        })
        .returning();

      // Sort by dayOfWeek then startTime before storing
      const sortedSlots = [...validatedSlots].sort((a, b) =>
        a.dayOfWeek !== b.dayOfWeek
          ? a.dayOfWeek - b.dayOfWeek
          : a.startTime.localeCompare(b.startTime)
      );

      for (let i = 0; i < sortedSlots.length; i += 1) {
        const slot = sortedSlots[i];
        await db.insert(classScheduleEntries).values({
          scheduleId: createdSchedule.id,
          subjectId: slot.subjectId,
          lessonId: slot.lessonId,
          dayOfWeek: slot.dayOfWeek,
          startTime: slot.startTime,
          endTime: slot.endTime,
          teacherName: slot.teacherName,
          notes: slot.notes,
          sortOrder: i + 1,
        });
      }

      const [updatedJob] = await db
        .update(smartImportJobs)
        .set({
          title: createdSchedule.title,
          status: 'approved',
          reviewedJson: draft as unknown as Record<string, unknown>,
          issuesCount: 0,
          targetScheduleId: createdSchedule.id,
          approvedBy: ctx.userId,
          approvedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(smartImportJobs.id, id))
        .returning();

      await notifyClassStudentsScheduleImported({
        gradeLevelId: draft.gradeLevelId,
        title: archivedScheduleId ? 'تحديث جدول الحصص الأسبوعي لصفك' : 'جدول حصص جديد لصفك الدراسي',
        body: `تم اعتماد ${createdSchedule.title} بعدد ${sortedSlots.length} حصص أسبوعية وأصبح متاحًا الآن في حسابك.`,
        scheduleId: createdSchedule.id,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'smart_import_approved_schedule',
        entityType: 'class_schedule',
        entityId: createdSchedule.id,
        details: {
          jobId: id,
          gradeLevelId: draft.gradeLevelId,
          academicTermId: draft.academicTermId,
          slotsCount: sortedSlots.length,
          archivedScheduleId,
        },
      });

      const hydrated = await hydrateJobs([updatedJob]);
      const payload = {
        schedule: createdSchedule,
        archivedScheduleId,
        job: hydrated[0],
      };
      if (idempotencyKey) {
        await saveIdempotentResponse({
          key: idempotencyKey,
          actorUserId: ctx.userId,
          method: 'POST',
          path: `/api/smart-imports/${id}/approve`,
          statusCode: 201,
          body: payload as unknown as Record<string, unknown>,
        });
      }
      return res.status(201).json(payload);
    } catch (err) {
      console.error('POST /smart-imports/:id/approve error:', err);
      res.status(500).json({ error: 'تعذر اعتماد وحفظ البيانات المستوردة.' });
    }
  }
);

router.delete(
  '/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const rows = await db
        .select()
        .from(smartImportJobs)
        .where(eq(smartImportJobs.id, id))
        .limit(1);
      if (!rows[0]) {
        return res.status(404).json({ error: 'طلب الاستيراد غير موجود.' });
      }
      if (rows[0].status === 'approved') {
        return res.status(400).json({ error: 'لا يمكن إلغاء طلب استيراد تم اعتماده وحفظه بالفعل.' });
      }
      await db
        .update(smartImportJobs)
        .set({ status: 'discarded', updatedAt: new Date() })
        .where(eq(smartImportJobs.id, id));

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'smart_import_discarded',
        entityType: 'smart_import_job',
        entityId: id,
        details: { importType: rows[0].importType },
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /smart-imports/:id error:', err);
      res.status(500).json({ error: 'تعذر إلغاء مسودة الاستيراد.' });
    }
  }
);

export default router;
