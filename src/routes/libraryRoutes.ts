import crypto from 'crypto';
import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicTerms,
  books,
  contentVersions,
  gradeLevels,
  learningResources,
  lessons,
  mediaAssetBlobs,
  mediaAssets,
  studentEnrollments,
  studentProfiles,
  subjects,
  units,
  users,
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
  MAX_LIBRARY_FILE_BYTES,
  validateExternalResourceUrl,
  validateLibraryUploadFile,
} from '../services/domain/curriculum.ts';
import {
  evaluateUploadPersistenceIntegrity,
  validatePdfUploadBuffer,
} from '../services/domain/textbookPersistence.ts';
import {
  decodeMulterFilename,
  ensureGradesTermsAndBackfill,
  generateSafeStorageKey,
  getStudentAccessScope,
} from '../services/server/curriculumLibrary.ts';
import {
  deletePersistentFile,
  readPersistentFile,
  savePersistentFile,
  verifyPersistentFile,
} from '../services/server/fileStorage.ts';
import { inspectPdfBuffer } from '../services/server/pdfTextbook.ts';

const router = Router();

const storage = multer.memoryStorage();

const uploadMiddleware = multer({
  storage,
  limits: { fileSize: MAX_LIBRARY_FILE_BYTES },
  fileFilter: (_req, file, cb) => {
    const decoded = decodeMulterFilename(file.originalname);
    const check = validateLibraryUploadFile({ filename: decoded, sizeBytes: 1 });
    if (!check.valid) {
      cb(new Error(check.error || 'نوع الملف غير مدعوم.'));
      return;
    }
    cb(null, true);
  },
});

function handleUpload(fieldName: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    uploadMiddleware.single(fieldName)(req, res, (err: unknown) => {
      if (err) {
        const msg =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? 'الحد الأقصى لحجم الملف هو 50 ميجابايت.'
            : err instanceof Error
              ? err.message
              : 'تعذر رفع الملف.';
        res.status(400).json({ error: msg });
        return;
      }
      next();
    });
  };
}

function sanitizeDownloadFilename(name: string): string {
  return name.replace(/["\\\r\n/]/g, '_').trim() || 'download';
}

// ---------------------------------------------------------------------------
// 1. Grades & Terms Structure (12 Grades × 2 Terms = 24 Terms)
// ---------------------------------------------------------------------------

router.get('/structure', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureGradesTermsAndBackfill();
    const ctx = req.authCtx!;
    const isEditor = canManageContent(ctx.roles);

    const [allGrades, allTerms] = await Promise.all([
      db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
      db
        .select()
        .from(academicTerms)
        .orderBy(asc(academicTerms.gradeLevelId), asc(academicTerms.termNumber)),
    ]);

    const grades = allGrades.map((g) => ({
      ...g,
      terms: allTerms.filter((t) => t.gradeLevelId === g.id),
    }));

    const studentScope = !isEditor
      ? await getStudentAccessScope(ctx.activeStudentId)
      : { studentGradeLevelId: null, gradeLevelName: null, enrollments: [] };

    res.json({
      grades,
      terms: allTerms,
      studentGradeLevelId: studentScope.studentGradeLevelId,
      studentGradeName: studentScope.gradeLevelName,
      studentEnrollments: studentScope.enrollments,
    });
  } catch (err) {
    console.error('GET /library/structure error:', err);
    res.status(500).json({ error: 'تعذر تحميل هيكل الصفوف والفصول الدراسية.' });
  }
});

router.patch(
  '/terms/:id',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const status = String(req.body?.status || '').trim();
      if (status !== 'active' && status !== 'archived') {
        return res.status(400).json({ error: 'حالة الفصل الدراسي يجب أن تكون نشط أو مؤرشف.' });
      }
      const updated = await db
        .update(academicTerms)
        .set({ status })
        .where(eq(academicTerms.id, id))
        .returning();
      if (!updated[0]) {
        return res.status(404).json({ error: 'الفصل الدراسي غير موجود.' });
      }
      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_term_status',
        entityType: 'academic_term',
        entityId: id,
        details: { status, name: updated[0].name },
      });
      res.json({ term: updated[0] });
    } catch (err) {
      console.error('PATCH /library/terms/:id error:', err);
      res.status(500).json({ error: 'تعذر تحديث حالة الفصل الدراسي.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 2. Books CRUD (الصف ← الفصل ← المادة ← الكتاب)
// ---------------------------------------------------------------------------

router.get('/books', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    await ensureGradesTermsAndBackfill();
    const ctx = req.authCtx!;
    const isEditor = canManageContent(ctx.roles);
    const scope = !isEditor
      ? await getStudentAccessScope(ctx.activeStudentId)
      : { studentGradeLevelId: null, gradeLevelName: null, enrollments: [] };

    const gradeFilter = req.query.gradeLevelId ? Number(req.query.gradeLevelId) : null;
    const termFilter = req.query.academicTermId ? Number(req.query.academicTermId) : null;
    const subjectFilter = req.query.subjectId ? Number(req.query.subjectId) : null;
    const queryText = String(req.query.q || '').trim().toLowerCase();

    const [allBooks, allAssets, allSubjects, allGrades, allTerms] = await Promise.all([
      db.select().from(books).orderBy(asc(books.sortOrder), desc(books.createdAt)),
      db.select().from(mediaAssets).where(eq(mediaAssets.assetKind, 'full_book')),
      db.select().from(subjects),
      db.select().from(gradeLevels),
      db.select().from(academicTerms),
    ]);

    const gradeMap = new Map(allGrades.map((g) => [g.id, g]));
    const termMap = new Map(allTerms.map((t) => [t.id, t]));
    const subjMap = new Map(allSubjects.map((s) => [s.id, s]));

    const visibleBooks = allBooks
      .filter((b) => {
        const parentSubj = subjMap.get(b.subjectId);
        if (!isEditor && parentSubj && parentSubj.status !== 'published') {
          return false;
        }
        if (
          !canStudentAccessCurriculumItem({
            isEditor,
            studentGradeLevelId: scope.studentGradeLevelId,
            enrollments: scope.enrollments,
            item: {
              gradeLevelId: b.gradeLevelId,
              academicTermId: b.academicTermId,
              subjectId: b.subjectId,
              status: b.status,
            },
          })
        ) {
          return false;
        }
        if (gradeFilter && b.gradeLevelId !== gradeFilter) return false;
        if (termFilter && b.academicTermId !== termFilter) return false;
        if (subjectFilter && b.subjectId !== subjectFilter) return false;
        if (queryText) {
          const hay = `${b.title} ${b.description || ''} ${subjMap.get(b.subjectId)?.title || ''}`.toLowerCase();
          if (!hay.includes(queryText)) return false;
        }
        return true;
      })
      .map((b) => {
        const bookAssets = allAssets.filter(
          (a) =>
            (a.bookId === b.id || (a.bookId === null && a.subjectId === b.subjectId)) &&
            canStudentAccessCurriculumItem({
              isEditor,
              studentGradeLevelId: scope.studentGradeLevelId,
              enrollments: scope.enrollments,
              item: {
                gradeLevelId: a.gradeLevelId,
                academicTermId: a.academicTermId,
                subjectId: a.subjectId,
                status: a.status,
              },
            })
        );
        const primaryAsset = bookAssets[0] ?? null;
        return {
          ...b,
          gradeName: gradeMap.get(b.gradeLevelId)?.name ?? '',
          termName: termMap.get(b.academicTermId)?.name ?? '',
          termNumber: termMap.get(b.academicTermId)?.termNumber ?? 1,
          subjectTitle: subjMap.get(b.subjectId)?.title ?? '',
          fullBookAsset: primaryAsset
            ? {
                id: primaryAsset.id,
                title: primaryAsset.title,
                originalFilename: primaryAsset.originalFilename,
                mimeType: primaryAsset.mimeType,
                sizeBytes: primaryAsset.sizeBytes,
                version: primaryAsset.version,
                status: primaryAsset.status,
                downloadUrl: `/api/library/assets/${primaryAsset.id}/download`,
              }
            : null,
        };
      });

    res.json({ books: visibleBooks });
  } catch (err) {
    console.error('GET /library/books error:', err);
    res.status(500).json({ error: 'تعذر تحميل الكتب الدراسية.' });
  }
});

router.post(
  '/books',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      await ensureGradesTermsAndBackfill();
      const ctx = req.authCtx!;
      const { subjectId, gradeLevelId, academicTermId, title, description, editionYear, status } =
        req.body || {};

      if (!subjectId || !title || !String(title).trim()) {
        return res.status(400).json({ error: 'المادة واسم الكتاب مطلوبان.' });
      }

      const subjRows = await db
        .select()
        .from(subjects)
        .where(eq(subjects.id, Number(subjectId)))
        .limit(1);
      const subj = subjRows[0];
      if (!subj) {
        return res.status(404).json({ error: 'المادة غير موجودة.' });
      }

      const resolvedGradeId = Number(gradeLevelId || subj.gradeLevelId);
      const resolvedTermId = Number(academicTermId || subj.academicTermId);
      if (!resolvedGradeId || !resolvedTermId) {
        return res.status(400).json({ error: 'يجب تحديد الصف والفصل الدراسي للكتاب.' });
      }

      const nextStatus = status === 'published' ? 'published' : 'draft';
      const inserted = await db
        .insert(books)
        .values({
          gradeLevelId: resolvedGradeId,
          academicTermId: resolvedTermId,
          subjectId: subj.id,
          title: String(title).trim(),
          description: String(description || '').trim(),
          editionYear: String(editionYear || '').trim(),
          status: nextStatus,
          createdBy: ctx.userId,
          publishedAt: nextStatus === 'published' ? new Date() : null,
        })
        .returning();

      const book = inserted[0];
      await db.insert(contentVersions).values({
        entityType: 'book',
        entityId: book.id,
        version: 1,
        changeNote: 'إنشاء الكتاب',
        snapshot: book as unknown as Record<string, unknown>,
        editedBy: ctx.userId,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'create_book',
        entityType: 'book',
        entityId: book.id,
        details: { title: book.title, subjectId: book.subjectId, status: book.status },
      });

      res.status(201).json({ book });
    } catch (err) {
      console.error('POST /library/books error:', err);
      res.status(500).json({ error: 'تعذر إنشاء الكتاب.' });
    }
  }
);

router.patch(
  '/books/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const existingRows = await db.select().from(books).where(eq(books.id, id)).limit(1);
      const existing = existingRows[0];
      if (!existing) {
        return res.status(404).json({ error: 'الكتاب غير موجود.' });
      }

      const body = req.body || {};
      const nextStatus = body.status || existing.status;
      const nextVersion = existing.version + 1;

      const updated = await db
        .update(books)
        .set({
          title: body.title ? String(body.title).trim() : existing.title,
          description: body.description !== undefined ? String(body.description) : existing.description,
          editionYear: body.editionYear !== undefined ? String(body.editionYear) : existing.editionYear,
          gradeLevelId: body.gradeLevelId ? Number(body.gradeLevelId) : existing.gradeLevelId,
          academicTermId: body.academicTermId ? Number(body.academicTermId) : existing.academicTermId,
          status: nextStatus,
          version: nextVersion,
          publishedAt:
            nextStatus === 'published' && !existing.publishedAt ? new Date() : existing.publishedAt,
          updatedAt: new Date(),
        })
        .where(eq(books.id, id))
        .returning();

      const saved = updated[0];

      // Sync linked full_book assets so publishing/drafting a book never leaves its PDF out of sync
      if (body.status && (nextStatus === 'published' || nextStatus === 'draft' || nextStatus === 'archived')) {
        await db
          .update(mediaAssets)
          .set({
            status: nextStatus,
            publishedAt: nextStatus === 'published' ? new Date() : undefined,
            updatedAt: new Date(),
          })
          .where(and(eq(mediaAssets.bookId, saved.id), eq(mediaAssets.assetKind, 'full_book')));
      }

      await db.insert(contentVersions).values({
        entityType: 'book',
        entityId: saved.id,
        version: nextVersion,
        changeNote: String(body.changeNote || `تحديث الكتاب إلى ${nextStatus}`),
        snapshot: saved as unknown as Record<string, unknown>,
        editedBy: ctx.userId,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_book',
        entityType: 'book',
        entityId: saved.id,
        details: { status: saved.status, version: nextVersion },
      });

      res.json({ book: saved });
    } catch (err) {
      console.error('PATCH /library/books/:id error:', err);
      res.status(500).json({ error: 'تعذر تحديث الكتاب.' });
    }
  }
);

router.delete(
  '/books/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      await db.delete(books).where(eq(books.id, id));
      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'delete_book',
        entityType: 'book',
        entityId: id,
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /library/books/:id error:', err);
      res.status(500).json({ error: 'تعذر حذف الكتاب.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 3. Central Educational Library (media_assets + upload/replace/download)
// ---------------------------------------------------------------------------

router.get('/assets', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    await ensureGradesTermsAndBackfill();
    const ctx = req.authCtx!;
    const isEditor = canManageContent(ctx.roles);
    const scope = !isEditor
      ? await getStudentAccessScope(ctx.activeStudentId)
      : { studentGradeLevelId: null, gradeLevelName: null, enrollments: [] };

    const gradeFilter = req.query.gradeLevelId ? Number(req.query.gradeLevelId) : null;
    const termFilter = req.query.academicTermId ? Number(req.query.academicTermId) : null;
    const subjectFilter = req.query.subjectId ? Number(req.query.subjectId) : null;
    const bookFilter = req.query.bookId ? Number(req.query.bookId) : null;
    const lessonFilter = req.query.lessonId ? Number(req.query.lessonId) : null;
    const kindFilter = req.query.assetKind ? String(req.query.assetKind) : null;
    const statusFilter = req.query.status ? String(req.query.status) : null;
    const q = String(req.query.q || '').trim().toLowerCase();

    const [allAssets, allGrades, allTerms, allSubjects, allBooks, allUnits, allLessons] =
      await Promise.all([
        db.select().from(mediaAssets).orderBy(desc(mediaAssets.updatedAt)),
        db.select().from(gradeLevels),
        db.select().from(academicTerms),
        db.select().from(subjects),
        db.select().from(books),
        db.select().from(units),
        db.select().from(lessons),
      ]);

    const gradeMap = new Map(allGrades.map((g) => [g.id, g]));
    const termMap = new Map(allTerms.map((t) => [t.id, t]));
    const subjMap = new Map(allSubjects.map((s) => [s.id, s]));
    const bookMap = new Map(allBooks.map((b) => [b.id, b]));
    const unitMap = new Map(allUnits.map((u) => [u.id, u]));
    const lessonMap = new Map(allLessons.map((l) => [l.id, l]));

    const filtered = allAssets
      .filter((a) => {
        if (
          !canStudentAccessCurriculumItem({
            isEditor,
            studentGradeLevelId: scope.studentGradeLevelId,
            enrollments: scope.enrollments,
            item: {
              gradeLevelId: a.gradeLevelId,
              academicTermId: a.academicTermId,
              subjectId: a.subjectId,
              status: a.status,
            },
          })
        ) {
          return false;
        }
        if (gradeFilter && a.gradeLevelId !== gradeFilter) return false;
        if (termFilter && a.academicTermId !== termFilter) return false;
        if (subjectFilter && a.subjectId !== subjectFilter) return false;
        if (bookFilter && a.bookId !== bookFilter) return false;
        if (lessonFilter && a.lessonId !== lessonFilter) return false;
        if (kindFilter && a.assetKind !== kindFilter) return false;
        if (isEditor && statusFilter && a.status !== statusFilter) return false;
        if (q) {
          const hay = `${a.title} ${a.originalFilename} ${subjMap.get(a.subjectId)?.title || ''} ${
            bookMap.get(a.bookId ?? 0)?.title || ''
          } ${lessonMap.get(a.lessonId ?? 0)?.title || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((a) => ({
        id: a.id,
        gradeLevelId: a.gradeLevelId,
        academicTermId: a.academicTermId,
        subjectId: a.subjectId,
        bookId: a.bookId,
        unitId: a.unitId,
        lessonId: a.lessonId,
        title: a.title,
        assetKind: a.assetKind,
        originalFilename: a.originalFilename,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        status: a.status,
        version: a.version,
        publishedAt: a.publishedAt,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
        gradeName: gradeMap.get(a.gradeLevelId)?.name ?? '',
        termName: termMap.get(a.academicTermId)?.name ?? '',
        termNumber: termMap.get(a.academicTermId)?.termNumber ?? 1,
        subjectTitle: subjMap.get(a.subjectId)?.title ?? '',
        bookTitle: a.bookId ? bookMap.get(a.bookId)?.title ?? '' : '',
        unitTitle: a.unitId ? unitMap.get(a.unitId)?.title ?? '' : '',
        lessonTitle: a.lessonId ? lessonMap.get(a.lessonId)?.title ?? '' : '',
        downloadUrl: `/api/library/assets/${a.id}/download`,
      }));

    res.json({ assets: filtered });
  } catch (err) {
    console.error('GET /library/assets error:', err);
    res.status(500).json({ error: 'تعذر تحميل ملفات المكتبة التعليمية.' });
  }
});

router.post(
  '/assets/upload',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  handleUpload('file'),
  async (req: AuthRequest, res) => {
    const uploadedFile = req.file;
    try {
      await ensureGradesTermsAndBackfill();
      const ctx = req.authCtx!;
      if (!uploadedFile || !uploadedFile.buffer) {
        return res.status(400).json({ error: 'يرجى إرفاق ملف صالح للرفع.' });
      }

      const decodedFilename = decodeMulterFilename(uploadedFile.originalname);
      const check = validateLibraryUploadFile({
        filename: decodedFilename,
        sizeBytes: uploadedFile.size,
      });
      if (!check.valid) {
        return res.status(400).json({ error: check.error || 'ملف غير صالح.' });
      }

      const {
        gradeLevelId,
        academicTermId,
        subjectId,
        bookId,
        unitId,
        lessonId,
        title,
        assetKind,
        status,
      } = req.body || {};

      const subjIdNum = Number(subjectId);
      if (!subjIdNum) {
        return res.status(400).json({ error: 'يجب تحديد المادة الدراسية المرتبطة بالملف.' });
      }

      const subjRows = await db
        .select()
        .from(subjects)
        .where(eq(subjects.id, subjIdNum))
        .limit(1);
      const subj = subjRows[0];
      if (!subj) {
        return res.status(404).json({ error: 'المادة المحددة غير موجودة.' });
      }

      const resolvedGradeId = Number(gradeLevelId || subj.gradeLevelId);
      const resolvedTermId = Number(academicTermId || subj.academicTermId);
      if (!resolvedGradeId || !resolvedTermId) {
        return res.status(400).json({ error: 'يجب تحديد الصف والفصل الدراسي للملف.' });
      }

      const allowedKinds = new Set([
        'full_book',
        'lesson_file',
        'summary',
        'worksheet',
        'exercise',
      ]);
      const finalKind = allowedKinds.has(String(assetKind))
        ? String(assetKind)
        : 'lesson_file';
      const finalStatus =
        status === 'published'
          ? 'published'
          : status === 'draft'
            ? 'draft'
            : subj.status === 'published'
              ? 'published'
              : 'draft';
      const finalTitle = String(title || '').trim() || decodedFilename;
      const isPdfFile =
        finalKind === 'full_book' ||
        decodedFilename.toLowerCase().endsWith('.pdf') ||
        uploadedFile.mimetype === 'application/pdf';

      let totalPages: number | null = null;
      if (isPdfFile) {
        const pdfCheck = validatePdfUploadBuffer({
          filename: decodedFilename,
          mimeType: uploadedFile.mimetype,
          buffer: uploadedFile.buffer,
          maxBytes: MAX_LIBRARY_FILE_BYTES,
        });
        if (!pdfCheck.valid) {
          return res.status(400).json({
            error: pdfCheck.error || 'ملف PDF غير صالح.',
            stage: pdfCheck.stage || 'validation',
          });
        }
        try {
          const inspected = await inspectPdfBuffer(uploadedFile.buffer);
          totalPages = inspected.totalPages;
        } catch (pdfErr) {
          return res.status(422).json({
            error: pdfErr instanceof Error ? pdfErr.message : 'تعذر قراءة ملف PDF.',
            stage: 'validation',
          });
        }
      }

      const uploadSha256 = crypto.createHash('sha256').update(uploadedFile.buffer).digest('hex');
      const mimeType = isPdfFile
        ? 'application/pdf'
        : uploadedFile.mimetype || 'application/octet-stream';

      // Always ensure a canonical book record exists when uploading a full_book PDF
      let resolvedBookId: number | null = bookId ? Number(bookId) : null;
      let createdAutoBookId: number | null = null;

      if (finalKind === 'full_book') {
        if (resolvedBookId) {
          const existingBookRow = await db
            .select()
            .from(books)
            .where(eq(books.id, resolvedBookId))
            .limit(1);
          if (!existingBookRow[0]) {
            resolvedBookId = null;
          } else {
            await db
              .update(books)
              .set({
                totalPages: totalPages ?? existingBookRow[0].totalPages,
                status: finalStatus === 'published' ? 'published' : existingBookRow[0].status,
                publishedAt:
                  finalStatus === 'published' && !existingBookRow[0].publishedAt
                    ? new Date()
                    : existingBookRow[0].publishedAt,
                updatedAt: new Date(),
              })
              .where(eq(books.id, existingBookRow[0].id));
          }
        }

        if (!resolvedBookId) {
          const existingSubjectBooks = await db
            .select()
            .from(books)
            .where(eq(books.subjectId, subj.id))
            .orderBy(asc(books.sortOrder), asc(books.id))
            .limit(1);

          if (existingSubjectBooks[0]) {
            resolvedBookId = existingSubjectBooks[0].id;
            await db
              .update(books)
              .set({
                totalPages: totalPages ?? existingSubjectBooks[0].totalPages,
                status: finalStatus === 'published' ? 'published' : existingSubjectBooks[0].status,
                publishedAt:
                  finalStatus === 'published' && !existingSubjectBooks[0].publishedAt
                    ? new Date()
                    : existingSubjectBooks[0].publishedAt,
                updatedAt: new Date(),
              })
              .where(eq(books.id, resolvedBookId));
          } else {
            const [autoBook] = await db
              .insert(books)
              .values({
                gradeLevelId: resolvedGradeId,
                academicTermId: resolvedTermId,
                subjectId: subj.id,
                title: finalTitle || `كتاب ${subj.title}`,
                description: subj.description || '',
                editionYear: '2026',
                totalPages,
                status: finalStatus,
                publishedAt: finalStatus === 'published' ? new Date() : null,
                createdBy: ctx.userId,
              })
              .returning();
            resolvedBookId = autoBook.id;
            createdAutoBookId = autoBook.id;
          }
        }
      }

      // Deduplicate repeated full_book uploads with identical SHA-256 on the same subject
      let deduplicated = false;
      let existingFullBookAsset: typeof mediaAssets.$inferSelect | null = null;
      if (finalKind === 'full_book') {
        const existingSubjectFullBooks = await db
          .select()
          .from(mediaAssets)
          .where(and(eq(mediaAssets.subjectId, subj.id), eq(mediaAssets.assetKind, 'full_book')))
          .orderBy(desc(mediaAssets.updatedAt), desc(mediaAssets.version));
        existingFullBookAsset = existingSubjectFullBooks[0] ?? null;
      }

      let storageKey = generateSafeStorageKey(decodedFilename);
      let newlyWrittenKey: string | null = null;
      let persistedProvider: 'gcs' | 'cloudsql_blob' = 'cloudsql_blob';
      let persistedSizeBytes = uploadedFile.buffer.length;

      if (
        existingFullBookAsset &&
        existingFullBookAsset.sizeBytes === uploadedFile.buffer.length
      ) {
        const existingBlob = await db
          .select({ sha256: mediaAssetBlobs.sha256 })
          .from(mediaAssetBlobs)
          .where(eq(mediaAssetBlobs.storageKey, existingFullBookAsset.storageKey))
          .limit(1);
        if (existingBlob[0]?.sha256 === uploadSha256) {
          const verifiedExisting = await verifyPersistentFile({
            storageKey: existingFullBookAsset.storageKey,
            storageProvider: existingFullBookAsset.storageProvider,
            expectedSizeBytes: uploadedFile.buffer.length,
            expectedSha256: uploadSha256,
            requirePdfHeader: isPdfFile,
          });
          if (verifiedExisting.ok) {
            deduplicated = true;
            storageKey = existingFullBookAsset.storageKey;
            persistedProvider = verifiedExisting.storageProvider;
            persistedSizeBytes = uploadedFile.buffer.length;
          }
        }
      }

      if (!deduplicated) {
        try {
          const persisted = await savePersistentFile({
            storageKey,
            buffer: uploadedFile.buffer,
            mimeType,
            requirePdfHeader: isPdfFile,
          });
          newlyWrittenKey = storageKey;
          persistedProvider = persisted.storageProvider;
          persistedSizeBytes = persisted.sizeBytes;
        } catch (storageErr) {
          await deletePersistentFile(storageKey).catch(() => {});
          if (createdAutoBookId) {
            await db.delete(books).where(eq(books.id, createdAutoBookId)).catch(() => {});
          }
          return res.status(500).json({
            error:
              storageErr instanceof Error
                ? storageErr.message
                : 'فشل حفظ الملف في التخزين الدائم.',
            stage: 'storage_write',
          });
        }
      }

      let asset: typeof mediaAssets.$inferSelect;
      try {
        if (finalKind === 'full_book' && existingFullBookAsset) {
          const nextVersion = deduplicated
            ? existingFullBookAsset.version
            : existingFullBookAsset.version + 1;
          const updatedRows = await db
            .update(mediaAssets)
            .set({
              gradeLevelId: resolvedGradeId,
              academicTermId: resolvedTermId,
              bookId: resolvedBookId,
              title: finalTitle,
              originalFilename: decodedFilename,
              storageKey,
              storageProvider: persistedProvider,
              mimeType,
              sizeBytes: persistedSizeBytes,
              status: finalStatus,
              version: nextVersion,
              publishedAt:
                finalStatus === 'published' && !existingFullBookAsset.publishedAt
                  ? new Date()
                  : existingFullBookAsset.publishedAt,
              updatedAt: new Date(),
            })
            .where(eq(mediaAssets.id, existingFullBookAsset.id))
            .returning();
          asset = updatedRows[0];
        } else {
          const inserted = await db
            .insert(mediaAssets)
            .values({
              gradeLevelId: resolvedGradeId,
              academicTermId: resolvedTermId,
              subjectId: subj.id,
              bookId: resolvedBookId,
              unitId: unitId ? Number(unitId) : null,
              lessonId: lessonId ? Number(lessonId) : null,
              title: finalTitle,
              assetKind: finalKind,
              originalFilename: decodedFilename,
              storageKey,
              storageProvider: persistedProvider,
              mimeType,
              sizeBytes: persistedSizeBytes,
              status: finalStatus,
              version: 1,
              uploadedBy: ctx.userId,
              publishedAt: finalStatus === 'published' ? new Date() : null,
            })
            .returning();
          asset = inserted[0];
        }

        if (!deduplicated) {
          await db.insert(contentVersions).values({
            entityType: 'media_asset',
            entityId: asset.id,
            version: asset.version,
            changeNote: `رفع الملف (${decodedFilename})`,
            previousFilename: decodedFilename,
            previousStorageKey: asset.storageKey,
            snapshot: {
              title: asset.title,
              assetKind: asset.assetKind,
              originalFilename: asset.originalFilename,
              sizeBytes: asset.sizeBytes,
              status: asset.status,
              storageProvider: persistedProvider,
              totalPages,
              sha256: uploadSha256,
            },
            editedBy: ctx.userId,
          });
        }
      } catch (dbErr) {
        if (newlyWrittenKey) {
          await deletePersistentFile(newlyWrittenKey).catch(() => {});
        }
        if (createdAutoBookId) {
          await db.delete(books).where(eq(books.id, createdAutoBookId)).catch(() => {});
        }
        console.error('POST /library/assets/upload DB error:', dbErr);
        return res.status(500).json({
          error: 'فشل حفظ سجل الملف في قاعدة البيانات.',
          stage: 'database_commit',
        });
      }

      // Post-commit persistence verification
      const storageCheck = await verifyPersistentFile({
        storageKey: asset.storageKey,
        storageProvider: asset.storageProvider,
        expectedSizeBytes: persistedSizeBytes,
        expectedSha256: uploadSha256,
        requirePdfHeader: isPdfFile,
      });

      const integrity = evaluateUploadPersistenceIntegrity({
        expectedBytes: persistedSizeBytes,
        expectedSha256: uploadSha256,
        actualBytes: storageCheck.verifiedBytes,
        actualSha256: storageCheck.verifiedSha256,
        hasValidPdfHeader: isPdfFile ? storageCheck.hasValidPdfHeader : undefined,
        hasBookRecord: finalKind !== 'full_book' || Boolean(resolvedBookId),
        hasAssetRecord: Boolean(asset?.id),
        assetLinkedToBook: finalKind !== 'full_book' || asset.bookId === resolvedBookId,
      });

      if (!integrity.verified) {
        return res.status(500).json({
          error: integrity.error || 'فشل التحقق النهائي من حفظ الملف.',
          stage: integrity.failedStage || 'post_commit_verify',
        });
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'upload_library_asset',
        entityType: 'media_asset',
        entityId: asset.id,
        details: {
          filename: decodedFilename,
          assetKind: finalKind,
          bookId: asset.bookId,
          sizeBytes: persistedSizeBytes,
          totalPages,
          status: finalStatus,
          storageProvider: persistedProvider,
          deduplicated,
        },
      });

      res.status(201).json({
        asset: {
          ...asset,
          downloadUrl: `/api/library/assets/${asset.id}/download`,
        },
        bookId: asset.bookId,
        verification: {
          persisted: true,
          storageProvider: persistedProvider,
          sizeBytes: persistedSizeBytes,
          sha256: uploadSha256,
          totalPages,
          deduplicated,
        },
      });
    } catch (err) {
      console.error('POST /library/assets/upload error:', err);
      res.status(500).json({
        error: 'تعذر حفظ الملف في التخزين الدائم للمكتبة.',
        stage: 'storage_write',
      });
    }
  }
);

router.post(
  '/assets/:id/replace',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  handleUpload('file'),
  async (req: AuthRequest, res) => {
    const uploadedFile = req.file;
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      if (!uploadedFile || !uploadedFile.buffer) {
        return res.status(400).json({ error: 'يرجى إرفاق ملف جديد لاستبدال الإصدار الحالي.' });
      }

      const existingRows = await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, id))
        .limit(1);
      const existing = existingRows[0];
      if (!existing) {
        return res.status(404).json({ error: 'الملف غير موجود في المكتبة.' });
      }

      const decodedFilename = decodeMulterFilename(uploadedFile.originalname);
      const check = validateLibraryUploadFile({
        filename: decodedFilename,
        sizeBytes: uploadedFile.size,
      });
      if (!check.valid) {
        return res.status(400).json({ error: check.error || 'ملف غير صالح.' });
      }

      const nextVersion = existing.version + 1;
      const changeNote = String(req.body?.changeNote || `استبدال الملف إلى ${decodedFilename}`);
      const newStorageKey = generateSafeStorageKey(decodedFilename);
      const mimeType = uploadedFile.mimetype || existing.mimeType;

      const persisted = await savePersistentFile({
        storageKey: newStorageKey,
        buffer: uploadedFile.buffer,
        mimeType,
      });

      await db.insert(contentVersions).values({
        entityType: 'media_asset',
        entityId: existing.id,
        version: nextVersion,
        changeNote,
        previousStorageKey: existing.storageKey,
        previousFilename: existing.originalFilename,
        snapshot: {
          previousFilename: existing.originalFilename,
          newFilename: decodedFilename,
          sizeBytes: persisted.sizeBytes,
          storageProvider: persisted.storageProvider,
        },
        editedBy: ctx.userId,
      });

      const updated = await db
        .update(mediaAssets)
        .set({
          title: req.body?.title ? String(req.body.title).trim() : existing.title,
          originalFilename: decodedFilename,
          storageKey: newStorageKey,
          storageProvider: persisted.storageProvider,
          mimeType,
          sizeBytes: persisted.sizeBytes,
          version: nextVersion,
          updatedAt: new Date(),
        })
        .where(eq(mediaAssets.id, id))
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'replace_library_asset',
        entityType: 'media_asset',
        entityId: id,
        details: {
          oldFilename: existing.originalFilename,
          newFilename: decodedFilename,
          version: nextVersion,
          storageProvider: persisted.storageProvider,
        },
      });

      res.json({
        asset: {
          ...updated[0],
          downloadUrl: `/api/library/assets/${updated[0].id}/download`,
        },
      });
    } catch (err) {
      console.error('POST /library/assets/:id/replace error:', err);
      res.status(500).json({ error: 'تعذر استبدال الملف.' });
    }
  }
);

router.patch(
  '/assets/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const existingRows = await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, id))
        .limit(1);
      const existing = existingRows[0];
      if (!existing) {
        return res.status(404).json({ error: 'الملف غير موجود.' });
      }

      const body = req.body || {};
      const nextStatus = body.status || existing.status;
      const nextVersion = existing.version + 1;

      const updated = await db
        .update(mediaAssets)
        .set({
          title: body.title ? String(body.title).trim() : existing.title,
          assetKind: body.assetKind ? String(body.assetKind) : existing.assetKind,
          gradeLevelId: body.gradeLevelId ? Number(body.gradeLevelId) : existing.gradeLevelId,
          academicTermId: body.academicTermId ? Number(body.academicTermId) : existing.academicTermId,
          subjectId: body.subjectId ? Number(body.subjectId) : existing.subjectId,
          bookId:
            body.bookId !== undefined
              ? body.bookId
                ? Number(body.bookId)
                : null
              : existing.bookId,
          unitId:
            body.unitId !== undefined
              ? body.unitId
                ? Number(body.unitId)
                : null
              : existing.unitId,
          lessonId:
            body.lessonId !== undefined
              ? body.lessonId
                ? Number(body.lessonId)
                : null
              : existing.lessonId,
          status: nextStatus,
          version: nextVersion,
          publishedAt:
            nextStatus === 'published' && !existing.publishedAt ? new Date() : existing.publishedAt,
          updatedAt: new Date(),
        })
        .where(eq(mediaAssets.id, id))
        .returning();

      if (
        updated[0].assetKind === 'full_book' &&
        updated[0].bookId &&
        body.status &&
        (nextStatus === 'published' || nextStatus === 'draft' || nextStatus === 'archived')
      ) {
        await db
          .update(books)
          .set({
            status: nextStatus,
            publishedAt: nextStatus === 'published' ? new Date() : undefined,
            updatedAt: new Date(),
          })
          .where(eq(books.id, updated[0].bookId));
      }

      await db.insert(contentVersions).values({
        entityType: 'media_asset',
        entityId: id,
        version: nextVersion,
        changeNote: String(body.changeNote || `تحديث حالة/بيانات الملف إلى ${nextStatus}`),
        snapshot: updated[0] as unknown as Record<string, unknown>,
        editedBy: ctx.userId,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_library_asset',
        entityType: 'media_asset',
        entityId: id,
        details: { status: nextStatus, version: nextVersion },
      });

      res.json({
        asset: {
          ...updated[0],
          downloadUrl: `/api/library/assets/${updated[0].id}/download`,
        },
      });
    } catch (err) {
      console.error('PATCH /library/assets/:id error:', err);
      res.status(500).json({ error: 'تعذر تحديث بيانات الملف.' });
    }
  }
);

router.delete(
  '/assets/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const rows = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id)).limit(1);
      const existing = rows[0];
      if (!existing) {
        return res.status(404).json({ error: 'الملف غير موجود.' });
      }
      await db.delete(mediaAssets).where(eq(mediaAssets.id, id));
      await deletePersistentFile(existing.storageKey);
      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'delete_library_asset',
        entityType: 'media_asset',
        entityId: id,
        details: { filename: existing.originalFilename },
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /library/assets/:id error:', err);
      res.status(500).json({ error: 'تعذر حذف الملف.' });
    }
  }
);

router.get(
  '/assets/:id/versions',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req, res) => {
    const id = Number(req.params.id);
    const versions = await db
      .select()
      .from(contentVersions)
      .where(
        and(
          eq(contentVersions.entityType, 'media_asset'),
          eq(contentVersions.entityId, id)
        )
      )
      .orderBy(desc(contentVersions.version));
    res.json({ versions });
  }
);

router.get('/assets/:id/download', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const isEditor = canManageContent(ctx.roles);
    const id = Number(req.params.id);
    const rows = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id)).limit(1);
    const asset = rows[0];
    if (!asset) {
      return res.status(404).json({ error: 'الملف غير موجود.' });
    }

    const scope = !isEditor
      ? await getStudentAccessScope(ctx.activeStudentId)
      : { studentGradeLevelId: null, gradeLevelName: null, enrollments: [] };

    const allowed = canStudentAccessCurriculumItem({
      isEditor,
      studentGradeLevelId: scope.studentGradeLevelId,
      enrollments: scope.enrollments,
      item: {
        gradeLevelId: asset.gradeLevelId,
        academicTermId: asset.academicTermId,
        subjectId: asset.subjectId,
        status: asset.status,
      },
    });

    if (!allowed) {
      return res.status(403).json({
        error: 'غير مصرح لك بتنزيل هذا الملف (لا ينتمي لصفك الدراسي أو ما زال مسودة).',
      });
    }

    if (!isEditor) {
      const [subjRows, lessonRows, bookRows] = await Promise.all([
        db.select().from(subjects).where(eq(subjects.id, asset.subjectId)).limit(1),
        asset.lessonId
          ? db.select().from(lessons).where(eq(lessons.id, asset.lessonId)).limit(1)
          : Promise.resolve([]),
        asset.bookId
          ? db.select().from(books).where(eq(books.id, asset.bookId)).limit(1)
          : Promise.resolve([]),
      ]);

      if (subjRows[0]?.status !== 'published') {
        return res.status(403).json({
          error: 'هذا الملف غير متاح قبل نشر المادة الدراسية.',
        });
      }
      if (asset.bookId && bookRows[0] && bookRows[0].status !== 'published') {
        return res.status(403).json({
          error: 'الكتاب الدراسي غير منشور للطلاب حالياً.',
        });
      }
      if (asset.lessonId && lessonRows[0]?.status !== 'published') {
        return res.status(403).json({
          error: 'ملف هذا الدرس غير متاح للتنزيل قبل اعتماد الدرس ونشره.',
        });
      }
    }

    const stored = await readPersistentFile({
      storageKey: asset.storageKey,
      storageProvider: asset.storageProvider,
    });
    if (!stored) {
      return res.status(404).json({ error: 'ملف المادة غير متاح على الخادم.' });
    }

    const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
    const safeName = sanitizeDownloadFilename(asset.originalFilename);
    const encodedUtf8Name = encodeURIComponent(asset.originalFilename);

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', asset.mimeType || stored.mimeType || 'application/octet-stream');
    res.setHeader('Content-Length', String(stored.buffer.length));
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${safeName}"; filename*=UTF-8''${encodedUtf8Name}`
    );

    res.send(stored.buffer);
  } catch (err) {
    console.error('GET /library/assets/:id/download error:', err);
    res.status(500).json({ error: 'تعذر تنزيل الملف.' });
  }
});

// ---------------------------------------------------------------------------
// 4. External Learning Resources (learning_resources)
// ---------------------------------------------------------------------------

router.get('/resources', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    await ensureGradesTermsAndBackfill();
    const ctx = req.authCtx!;
    const isEditor = canManageContent(ctx.roles);
    const scope = !isEditor
      ? await getStudentAccessScope(ctx.activeStudentId)
      : { studentGradeLevelId: null, gradeLevelName: null, enrollments: [] };

    const gradeFilter = req.query.gradeLevelId ? Number(req.query.gradeLevelId) : null;
    const termFilter = req.query.academicTermId ? Number(req.query.academicTermId) : null;
    const subjectFilter = req.query.subjectId ? Number(req.query.subjectId) : null;
    const unitFilter = req.query.unitId ? Number(req.query.unitId) : null;
    const lessonFilter = req.query.lessonId ? Number(req.query.lessonId) : null;

    const [allResources, allAssets] = await Promise.all([
      db
        .select()
        .from(learningResources)
        .orderBy(asc(learningResources.sortOrder), desc(learningResources.createdAt)),
      db.select().from(mediaAssets),
    ]);
    const assetMap = new Map(allAssets.map((a) => [a.id, a]));

    const visible = allResources
      .filter((r) => {
        if (
          !canStudentAccessCurriculumItem({
            isEditor,
            studentGradeLevelId: scope.studentGradeLevelId,
            enrollments: scope.enrollments,
            item: {
              gradeLevelId: r.gradeLevelId,
              academicTermId: r.academicTermId,
              subjectId: r.subjectId,
              status: r.status,
            },
          })
        ) {
          return false;
        }
        if (gradeFilter && r.gradeLevelId !== gradeFilter) return false;
        if (termFilter && r.academicTermId !== termFilter) return false;
        if (subjectFilter && r.subjectId !== subjectFilter) return false;
        if (unitFilter && r.unitId !== unitFilter) return false;
        if (lessonFilter && r.lessonId !== lessonFilter) return false;
        return true;
      })
      .map((r) => {
        const linkedAsset = r.mediaAssetId ? assetMap.get(r.mediaAssetId) : null;
        return {
          ...r,
          downloadUrl: linkedAsset ? `/api/library/assets/${linkedAsset.id}/download` : null,
          linkedFilename: linkedAsset?.originalFilename ?? null,
          linkedSizeBytes: linkedAsset?.sizeBytes ?? null,
        };
      });

    res.json({ resources: visible });
  } catch (err) {
    console.error('GET /library/resources error:', err);
    res.status(500).json({ error: 'تعذر تحميل مصادر التعلم الإضافية.' });
  }
});

router.post(
  '/resources',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      await ensureGradesTermsAndBackfill();
      const ctx = req.authCtx!;
      const {
        subjectId,
        gradeLevelId,
        academicTermId,
        bookId,
        unitId,
        lessonId,
        title,
        description,
        resourceType,
        externalUrl,
        mediaAssetId,
        status,
      } = req.body || {};

      if (!subjectId || !title || !String(title).trim()) {
        return res.status(400).json({ error: 'المادة وعنوان المصدر مطلوبان.' });
      }

      const subjRows = await db
        .select()
        .from(subjects)
        .where(eq(subjects.id, Number(subjectId)))
        .limit(1);
      const subj = subjRows[0];
      if (!subj) {
        return res.status(404).json({ error: 'المادة غير موجودة.' });
      }

      const resolvedGradeId = Number(gradeLevelId || subj.gradeLevelId);
      const resolvedTermId = Number(academicTermId || subj.academicTermId);
      if (!resolvedGradeId || !resolvedTermId) {
        return res.status(400).json({ error: 'يجب تحديد الصف والفصل للمصدر.' });
      }

      let safeUrl = '';
      if (externalUrl && String(externalUrl).trim()) {
        const check = validateExternalResourceUrl(String(externalUrl));
        if (!check.valid) {
          return res.status(400).json({ error: check.error || 'الرابط غير صالح.' });
        }
        safeUrl = check.normalized;
      }

      if (!safeUrl && !mediaAssetId) {
        return res
          .status(400)
          .json({ error: 'يرجى إدخال رابط خارجي موثوق أو ربط ملف من المكتبة.' });
      }

      const allowedTypes = new Set([
        'video',
        'explanation',
        'website',
        'helper_file',
        'external_activity',
      ]);
      const finalType = allowedTypes.has(String(resourceType))
        ? String(resourceType)
        : 'explanation';
      const finalStatus = status === 'published' ? 'published' : 'draft';

      const inserted = await db
        .insert(learningResources)
        .values({
          gradeLevelId: resolvedGradeId,
          academicTermId: resolvedTermId,
          subjectId: subj.id,
          bookId: bookId ? Number(bookId) : null,
          unitId: unitId ? Number(unitId) : null,
          lessonId: lessonId ? Number(lessonId) : null,
          title: String(title).trim(),
          description: String(description || '').trim(),
          resourceType: finalType,
          externalUrl: safeUrl,
          mediaAssetId: mediaAssetId ? Number(mediaAssetId) : null,
          status: finalStatus,
          createdBy: ctx.userId,
        })
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'create_learning_resource',
        entityType: 'learning_resource',
        entityId: inserted[0].id,
        details: { title: inserted[0].title, resourceType: finalType },
      });

      res.status(201).json({ resource: inserted[0] });
    } catch (err) {
      console.error('POST /library/resources error:', err);
      res.status(500).json({ error: 'تعذر إضافة المصدر التعليمي.' });
    }
  }
);

router.patch(
  '/resources/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const rows = await db
        .select()
        .from(learningResources)
        .where(eq(learningResources.id, id))
        .limit(1);
      const existing = rows[0];
      if (!existing) {
        return res.status(404).json({ error: 'المصدر غير موجود.' });
      }

      const body = req.body || {};
      let safeUrl = existing.externalUrl || '';
      if (body.externalUrl !== undefined) {
        if (String(body.externalUrl).trim()) {
          const check = validateExternalResourceUrl(String(body.externalUrl));
          if (!check.valid) {
            return res.status(400).json({ error: check.error || 'الرابط غير صالح.' });
          }
          safeUrl = check.normalized;
        } else {
          safeUrl = '';
        }
      }

      const updated = await db
        .update(learningResources)
        .set({
          title: body.title ? String(body.title).trim() : existing.title,
          description:
            body.description !== undefined ? String(body.description) : existing.description,
          resourceType: body.resourceType ? String(body.resourceType) : existing.resourceType,
          externalUrl: safeUrl,
          status: body.status || existing.status,
          updatedAt: new Date(),
        })
        .where(eq(learningResources.id, id))
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_learning_resource',
        entityType: 'learning_resource',
        entityId: id,
        details: { status: updated[0].status },
      });

      res.json({ resource: updated[0] });
    } catch (err) {
      console.error('PATCH /library/resources/:id error:', err);
      res.status(500).json({ error: 'تعذر تحديث المصدر التعليمي.' });
    }
  }
);

router.delete(
  '/resources/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      await db.delete(learningResources).where(eq(learningResources.id, id));
      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /library/resources/:id error:', err);
      res.status(500).json({ error: 'تعذر حذف المصدر.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 5. Student Grade Assignment & Exception Enrollments (Admin & Guardian)
// ---------------------------------------------------------------------------

router.get(
  '/enrollments',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (_req, res) => {
    try {
      await ensureGradesTermsAndBackfill();
      const [allStudents, allEnr, allGrades, allTerms, allSubjects] = await Promise.all([
        db.select().from(studentProfiles).orderBy(asc(studentProfiles.displayName)),
        db.select().from(studentEnrollments).orderBy(desc(studentEnrollments.createdAt)),
        db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
        db.select().from(academicTerms),
        db.select().from(subjects),
      ]);

      const gradeMap = new Map(allGrades.map((g) => [g.id, g]));
      const termMap = new Map(allTerms.map((t) => [t.id, t]));
      const subjMap = new Map(allSubjects.map((s) => [s.id, s]));
      const studentMap = new Map(allStudents.map((s) => [s.id, s]));

      res.json({
        students: allStudents.map((s) => ({
          id: s.id,
          userId: s.userId,
          displayName: s.displayName,
          gradeLevel: s.gradeLevel,
          gradeLevelId: s.gradeLevelId,
        })),
        enrollments: allEnr.map((e) => ({
          ...e,
          studentName: studentMap.get(e.studentId)?.displayName ?? '',
          gradeName: gradeMap.get(e.gradeLevelId)?.name ?? '',
          termName: e.academicTermId ? termMap.get(e.academicTermId)?.shortName ?? '' : 'كل الفصلين',
          subjectTitle: e.subjectId ? subjMap.get(e.subjectId)?.title ?? '' : 'كل مواد الصف',
        })),
      });
    } catch (err) {
      console.error('GET /library/enrollments error:', err);
      res.status(500).json({ error: 'تعذر جلب تسجيلات الطلاب.' });
    }
  }
);

router.patch(
  '/students/:studentId/grade',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      await ensureGradesTermsAndBackfill();
      const ctx = req.authCtx!;
      const studentId = Number(req.params.studentId);
      const isAdminOrEditor = ctx.roles.includes('admin');
      const isAuthorizedGuardian =
        ctx.roles.includes('guardian') && ctx.linkedStudentIds.includes(studentId);

      if (!isAdminOrEditor && !isAuthorizedGuardian) {
        return res
          .status(403)
          .json({ error: 'تعيين الصف الدراسي مسموح فقط للإدارة أو ولي الأمر المرتبط.' });
      }

      const gradeLevelId = Number(req.body?.gradeLevelId);
      if (!gradeLevelId) {
        return res.status(400).json({ error: 'يرجى تحديد الصف الدراسي.' });
      }

      const gRows = await db
        .select()
        .from(gradeLevels)
        .where(eq(gradeLevels.id, gradeLevelId))
        .limit(1);
      const grade = gRows[0];
      if (!grade) {
        return res.status(404).json({ error: 'الصف الدراسي غير موجود.' });
      }

      const sRows = await db
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.id, studentId))
        .limit(1);
      const student = sRows[0];
      if (!student) {
        return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
      }

      await db
        .update(studentProfiles)
        .set({ gradeLevelId: grade.id, gradeLevel: grade.name })
        .where(eq(studentProfiles.id, student.id));

      await db
        .update(users)
        .set({ gradeLevel: grade.name, updatedAt: new Date() })
        .where(eq(users.id, student.userId));

      await db
        .update(studentEnrollments)
        .set({ status: 'revoked' })
        .where(
          and(
            eq(studentEnrollments.studentId, student.id),
            eq(studentEnrollments.accessType, 'primary')
          )
        );

      await db.insert(studentEnrollments).values({
        studentId: student.id,
        gradeLevelId: grade.id,
        accessType: 'primary',
        status: 'active',
        grantedBy: ctx.userId,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_student_grade',
        entityType: 'student_profile',
        entityId: student.id,
        details: { gradeLevelId: grade.id, gradeName: grade.name },
      });

      res.json({ ok: true, gradeLevelId: grade.id, gradeLevel: grade.name });
    } catch (err) {
      console.error('PATCH /library/students/:studentId/grade error:', err);
      res.status(500).json({ error: 'تعذر تحديث الصف الدراسي للطالب.' });
    }
  }
);

router.post(
  '/enrollments',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const { studentId, gradeLevelId, academicTermId, subjectId, accessType } = req.body || {};
      if (!studentId || !gradeLevelId) {
        return res.status(400).json({ error: 'الطالب والصف الدراسي مطلوبان.' });
      }
      const inserted = await db
        .insert(studentEnrollments)
        .values({
          studentId: Number(studentId),
          gradeLevelId: Number(gradeLevelId),
          academicTermId: academicTermId ? Number(academicTermId) : null,
          subjectId: subjectId ? Number(subjectId) : null,
          accessType: accessType === 'primary' ? 'primary' : 'exception',
          status: 'active',
          grantedBy: ctx.userId,
        })
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'grant_student_enrollment',
        entityType: 'student_enrollment',
        entityId: inserted[0].id,
        details: { studentId, gradeLevelId, subjectId: subjectId || null },
      });

      res.status(201).json({ enrollment: inserted[0] });
    } catch (err) {
      console.error('POST /library/enrollments error:', err);
      res.status(500).json({ error: 'تعذر إضافة استثناء الوصول للطالب.' });
    }
  }
);

router.delete(
  '/enrollments/:id',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      await db.delete(studentEnrollments).where(eq(studentEnrollments.id, id));
      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /library/enrollments/:id error:', err);
      res.status(500).json({ error: 'تعذر حذف الاستثناء.' });
    }
  }
);

export default router;
