import crypto from 'crypto';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicTerms,
  aiRuns,
  books,
  contentVersions,
  enrollments,
  gradeLevels,
  lessons,
  lessonVersions,
  mediaAssetBlobs,
  mediaAssets,
  notifications,
  studentProfiles,
  subjects,
  units,
} from '../db/schema.ts';
import {
  type AuthRequest,
  requireAuth,
  requireRoles,
  writeAuditLog,
} from '../services/server/auth.ts';
import {
  decodeMulterFilename,
  ensureGradesTermsAndBackfill,
  generateSafeStorageKey,
} from '../services/server/curriculumLibrary.ts';
import {
  deletePersistentFile,
  readPersistentFile,
  savePersistentFile,
  verifyPersistentFile,
} from '../services/server/fileStorage.ts';
import { MAX_LIBRARY_FILE_BYTES } from '../services/domain/curriculum.ts';
import {
  normalizeAndValidateDivisionDraft,
  type DraftLessonNode,
} from '../services/domain/textbookDivision.ts';
import {
  evaluateUploadPersistenceIntegrity,
  extractLessonReviewMetadata,
  resolveEffectiveBookAndAssetStatus,
  validatePdfUploadBuffer,
} from '../services/domain/textbookPersistence.ts';
import {
  inspectPdfBuffer,
  splitPdfPageRange,
} from '../services/server/pdfTextbook.ts';
import { analyzeTextbookAndDivideLessons } from '../services/server/gemini.ts';
import {
  beginTrackedAiOperation,
  formatAiRouteError,
  updateTrackedAiOperation,
} from '../services/server/aiGateway.ts';

const router = Router();

const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_LIBRARY_FILE_BYTES },
  fileFilter: (_req, file, cb) => {
    const name = decodeMulterFilename(file.originalname).toLowerCase();
    if (!name.endsWith('.pdf') && file.mimetype !== 'application/pdf') {
      cb(new Error('يُسمح فقط برفع ملفات بصيغة PDF.'));
      return;
    }
    cb(null, true);
  },
});

function handlePdfUpload(fieldName: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    pdfUpload.single(fieldName)(req, res, (err: unknown) => {
      if (err) {
        const msg =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? 'الحد الأقصى لحجم ملف PDF هو 50 ميجابايت.'
            : err instanceof Error
              ? err.message
              : 'تعذر رفع ملف PDF.';
        res.status(400).json({ error: msg });
        return;
      }
      next();
    });
  };
}

function makeLessonPdfFilename(sortOrder: number, title: string): string {
  const cleaned = String(title || 'lesson')
    .replace(/["\\/\r\n:*?<>|]+/g, ' ')
    .trim()
    .slice(0, 60);
  return `lesson-${sortOrder}-${cleaned || 'unit'}.pdf`;
}

async function buildSubjectWorkspace(subjectId: number) {
  const subjRows = await db
    .select()
    .from(subjects)
    .where(eq(subjects.id, subjectId))
    .limit(1);
  const subject = subjRows[0];
  if (!subject) return null;

  const [gradeRows, termRows, subjBooks, subjUnits, subjLessons, subjAssets] =
    await Promise.all([
      subject.gradeLevelId
        ? db.select().from(gradeLevels).where(eq(gradeLevels.id, subject.gradeLevelId)).limit(1)
        : Promise.resolve([]),
      subject.academicTermId
        ? db.select().from(academicTerms).where(eq(academicTerms.id, subject.academicTermId)).limit(1)
        : Promise.resolve([]),
      db
        .select()
        .from(books)
        .where(eq(books.subjectId, subjectId))
        .orderBy(asc(books.sortOrder), desc(books.createdAt)),
      db.select().from(units).where(eq(units.subjectId, subjectId)).orderBy(asc(units.sortOrder)),
      db
        .select()
        .from(lessons)
        .where(eq(lessons.subjectId, subjectId))
        .orderBy(asc(lessons.sortOrder), asc(lessons.id)),
      db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.subjectId, subjectId))
        .orderBy(desc(mediaAssets.updatedAt)),
    ]);

  const primaryBook = subjBooks[0] ?? null;
  const fullBookAssetRow = primaryBook
    ? subjAssets.find((a) => a.bookId === primaryBook.id && a.assetKind === 'full_book') ??
      subjAssets.find((a) => a.assetKind === 'full_book') ??
      null
    : subjAssets.find((a) => a.assetKind === 'full_book') ?? null;

  const unitMap = new Map(subjUnits.map((u) => [u.id, u]));
  const assetById = new Map(subjAssets.map((a) => [a.id, a]));
  const lessonAssetByLessonId = new Map(
    subjAssets
      .filter((a) => a.assetKind === 'lesson_file' && a.lessonId !== null)
      .map((a) => [a.lessonId!, a])
  );

  const enrichedLessons = subjLessons.map((l) => {
    const pdfAsset =
      (l.pdfAssetId ? assetById.get(l.pdfAssetId) : null) ??
      lessonAssetByLessonId.get(l.id) ??
      null;
    const unit = unitMap.get(l.unitId);
    const reviewMeta = extractLessonReviewMetadata(l.sourceReference);
    return {
      ...l,
      unitTitle: unit?.title ?? 'الوحدة الأولى',
      needsReview: reviewMeta.needsReview,
      reviewNote: reviewMeta.reviewNote,
      lessonPdfAsset: pdfAsset
        ? {
            id: pdfAsset.id,
            title: pdfAsset.title,
            assetKind: pdfAsset.assetKind,
            originalFilename: pdfAsset.originalFilename,
            mimeType: pdfAsset.mimeType,
            sizeBytes: pdfAsset.sizeBytes,
            status: pdfAsset.status,
            version: pdfAsset.version,
            bookId: pdfAsset.bookId,
            lessonId: pdfAsset.lessonId,
            downloadUrl: `/api/library/assets/${pdfAsset.id}/download`,
          }
        : null,
    };
  });

  return {
    subject: {
      ...subject,
      gradeName: gradeRows[0]?.name ?? subject.gradeLevel,
      termName: termRows[0]?.name ?? 'الفصل الدراسي الأول (الترم الأول)',
      termNumber: termRows[0]?.termNumber ?? 1,
    },
    book: primaryBook
      ? {
          ...primaryBook,
          fullBookAsset: fullBookAssetRow
            ? {
                id: fullBookAssetRow.id,
                title: fullBookAssetRow.title,
                assetKind: fullBookAssetRow.assetKind,
                originalFilename: fullBookAssetRow.originalFilename,
                mimeType: fullBookAssetRow.mimeType,
                sizeBytes: fullBookAssetRow.sizeBytes,
                status: fullBookAssetRow.status,
                version: fullBookAssetRow.version,
                bookId: fullBookAssetRow.bookId,
                lessonId: fullBookAssetRow.lessonId,
                downloadUrl: `/api/library/assets/${fullBookAssetRow.id}/download`,
              }
            : null,
        }
      : null,
    fullBookAsset: fullBookAssetRow
      ? {
          id: fullBookAssetRow.id,
          title: fullBookAssetRow.title,
          assetKind: fullBookAssetRow.assetKind,
          originalFilename: fullBookAssetRow.originalFilename,
          mimeType: fullBookAssetRow.mimeType,
          sizeBytes: fullBookAssetRow.sizeBytes,
          status: fullBookAssetRow.status,
          version: fullBookAssetRow.version,
          bookId: fullBookAssetRow.bookId,
          lessonId: fullBookAssetRow.lessonId,
          downloadUrl: `/api/library/assets/${fullBookAssetRow.id}/download`,
        }
      : null,
    units: subjUnits,
    lessons: enrichedLessons,
  };
}

class TextbookUploadError extends Error {
  stage: string;
  statusCode: number;
  constructor(message: string, stage: string, statusCode = 400) {
    super(message);
    this.stage = stage;
    this.statusCode = statusCode;
  }
}

async function upsertPrimaryBookWithPdf(params: {
  subjectId: number;
  gradeLevelId: number;
  academicTermId: number;
  bookTitle: string;
  bookDescription: string;
  userId: number;
  pdfFile?: Express.Multer.File;
  assetStatus?: string;
  subjectStatus?: string;
}) {
  const { subjectId, gradeLevelId, academicTermId, bookTitle, bookDescription, userId, pdfFile } = params;

  let totalPages: number | null = null;
  let decodedFilename: string | null = null;
  let uploadSha256: string | null = null;

  // Stage 1: Validate PDF buffer & structure BEFORE touching storage or DB
  if (pdfFile?.buffer) {
    decodedFilename = decodeMulterFilename(pdfFile.originalname);
    const basicCheck = validatePdfUploadBuffer({
      filename: decodedFilename,
      mimeType: pdfFile.mimetype,
      buffer: pdfFile.buffer,
      maxBytes: MAX_LIBRARY_FILE_BYTES,
    });
    if (!basicCheck.valid) {
      throw new TextbookUploadError(
        basicCheck.error || 'ملف PDF غير صالح.',
        basicCheck.stage || 'validation',
        400
      );
    }
    try {
      const inspected = await inspectPdfBuffer(pdfFile.buffer);
      totalPages = inspected.totalPages;
    } catch (err) {
      throw new TextbookUploadError(
        err instanceof Error ? err.message : 'تعذر قراءة ملف PDF.',
        'validation',
        422
      );
    }
    uploadSha256 = crypto.createHash('sha256').update(pdfFile.buffer).digest('hex');
  }

  const existingBooks = await db
    .select()
    .from(books)
    .where(eq(books.subjectId, subjectId))
    .orderBy(asc(books.sortOrder), asc(books.id));

  const existingBook = existingBooks[0] ?? null;
  const effectiveStatus = resolveEffectiveBookAndAssetStatus({
    subjectStatus: params.subjectStatus,
    existingBookStatus: existingBook?.status,
    requestedStatus: params.assetStatus,
  });

  // Stage 2: Check for exact duplicate upload (idempotent retry — prevents duplicate blobs/records)
  let deduplicated = false;
  let newlyStoredKey: string | null = null;
  let persistedInfo: {
    storageKey: string;
    storageProvider: 'gcs' | 'cloudsql_blob';
    sha256: string;
    sizeBytes: number;
  } | null = null;

  const existingAssets = await db
    .select()
    .from(mediaAssets)
    .where(and(eq(mediaAssets.subjectId, subjectId), eq(mediaAssets.assetKind, 'full_book')))
    .orderBy(desc(mediaAssets.updatedAt), desc(mediaAssets.version));
  const existingPrimaryAsset = existingAssets[0] ?? null;

  if (pdfFile?.buffer && decodedFilename && uploadSha256) {
    if (existingPrimaryAsset && existingPrimaryAsset.sizeBytes === pdfFile.buffer.length) {
      const blobMeta = await db
        .select({ sha256: mediaAssetBlobs.sha256 })
        .from(mediaAssetBlobs)
        .where(eq(mediaAssetBlobs.storageKey, existingPrimaryAsset.storageKey))
        .limit(1);
      if (blobMeta[0]?.sha256 === uploadSha256) {
        const verifiedExisting = await verifyPersistentFile({
          storageKey: existingPrimaryAsset.storageKey,
          storageProvider: existingPrimaryAsset.storageProvider,
          expectedSizeBytes: pdfFile.buffer.length,
          expectedSha256: uploadSha256,
          requirePdfHeader: true,
        });
        if (verifiedExisting.ok) {
          deduplicated = true;
          persistedInfo = {
            storageKey: existingPrimaryAsset.storageKey,
            storageProvider: verifiedExisting.storageProvider,
            sha256: uploadSha256,
            sizeBytes: pdfFile.buffer.length,
          };
        }
      }
    }

    // Stage 3: Write to durable persistent storage + verify read-back BEFORE committing DB changes
    if (!persistedInfo) {
      const storageKey = generateSafeStorageKey(decodedFilename);
      try {
        const saved = await savePersistentFile({
          storageKey,
          buffer: pdfFile.buffer,
          mimeType: 'application/pdf',
          requirePdfHeader: true,
        });
        newlyStoredKey = storageKey;
        persistedInfo = {
          storageKey,
          storageProvider: saved.storageProvider,
          sha256: saved.sha256,
          sizeBytes: saved.sizeBytes,
        };
      } catch (err) {
        await deletePersistentFile(storageKey).catch(() => {});
        throw new TextbookUploadError(
          err instanceof Error
            ? err.message
            : 'فشل حفظ ملف الكتاب في وحدة التخزين الدائمة.',
          'storage_write',
          500
        );
      }
    }
  }

  // Stage 4: Commit book + media_asset records cleanly (cleanup orphan blob if DB fails)
  let book: typeof books.$inferSelect;
  let fullBookAsset: typeof mediaAssets.$inferSelect | null = null;
  try {
    const now = new Date();
    if (!existingBook) {
      const inserted = await db
        .insert(books)
        .values({
          gradeLevelId,
          academicTermId,
          subjectId,
          title: bookTitle,
          description: bookDescription,
          status: effectiveStatus,
          publishedAt: effectiveStatus === 'published' ? now : null,
          totalPages,
          aiAnalysisStatus: 'none',
          aiTocSummary: [],
          createdBy: userId,
        })
        .returning();
      book = inserted[0];
    } else {
      const nextVersion = pdfFile && !deduplicated ? existingBook.version + 1 : existingBook.version;
      const updated = await db
        .update(books)
        .set({
          gradeLevelId,
          academicTermId,
          title: bookTitle || existingBook.title,
          description: bookDescription || existingBook.description,
          totalPages: totalPages ?? existingBook.totalPages,
          status: effectiveStatus,
          publishedAt:
            effectiveStatus === 'published' && !existingBook.publishedAt
              ? now
              : existingBook.publishedAt,
          version: nextVersion,
          updatedAt: now,
        })
        .where(eq(books.id, existingBook.id))
        .returning();
      book = updated[0];
    }

    if (pdfFile?.buffer && decodedFilename && persistedInfo) {
      if (existingPrimaryAsset) {
        const nextAssetVersion = deduplicated
          ? existingPrimaryAsset.version
          : existingPrimaryAsset.version + 1;

        if (!deduplicated) {
          await db.insert(contentVersions).values({
            entityType: 'media_asset',
            entityId: existingPrimaryAsset.id,
            version: nextAssetVersion,
            changeNote: `استبدال كتاب المادة دون حذف الدروس (${decodedFilename})`,
            previousStorageKey: existingPrimaryAsset.storageKey,
            previousFilename: existingPrimaryAsset.originalFilename,
            snapshot: {
              previousFilename: existingPrimaryAsset.originalFilename,
              newFilename: decodedFilename,
              totalPages,
              sizeBytes: persistedInfo.sizeBytes,
              sha256: persistedInfo.sha256,
            },
            editedBy: userId,
          });
        }

        const updatedAsset = await db
          .update(mediaAssets)
          .set({
            gradeLevelId,
            academicTermId,
            bookId: book.id,
            title: book.title,
            originalFilename: decodedFilename,
            storageKey: persistedInfo.storageKey,
            storageProvider: persistedInfo.storageProvider,
            mimeType: 'application/pdf',
            sizeBytes: persistedInfo.sizeBytes,
            status: effectiveStatus,
            publishedAt:
              effectiveStatus === 'published' && !existingPrimaryAsset.publishedAt
                ? now
                : existingPrimaryAsset.publishedAt,
            version: nextAssetVersion,
            updatedAt: now,
          })
          .where(eq(mediaAssets.id, existingPrimaryAsset.id))
          .returning();
        fullBookAsset = updatedAsset[0];
      } else {
        const insertedAsset = await db
          .insert(mediaAssets)
          .values({
            gradeLevelId,
            academicTermId,
            subjectId,
            bookId: book.id,
            title: book.title,
            assetKind: 'full_book',
            originalFilename: decodedFilename,
            storageKey: persistedInfo.storageKey,
            storageProvider: persistedInfo.storageProvider,
            mimeType: 'application/pdf',
            sizeBytes: persistedInfo.sizeBytes,
            status: effectiveStatus,
            publishedAt: effectiveStatus === 'published' ? now : null,
            version: 1,
            uploadedBy: userId,
          })
          .returning();
        fullBookAsset = insertedAsset[0];

        await db.insert(contentVersions).values({
          entityType: 'media_asset',
          entityId: fullBookAsset.id,
          version: 1,
          changeNote: `رفع كتاب المادة الرسمي (${decodedFilename})`,
          previousStorageKey: persistedInfo.storageKey,
          previousFilename: decodedFilename,
          snapshot: {
            filename: decodedFilename,
            totalPages,
            sizeBytes: persistedInfo.sizeBytes,
            sha256: persistedInfo.sha256,
          },
          editedBy: userId,
        });
      }
    }
  } catch (err) {
    if (newlyStoredKey) {
      await deletePersistentFile(newlyStoredKey).catch(() => {});
    }
    throw new TextbookUploadError(
      err instanceof Error
        ? err.message
        : 'فشل تسجيل بيانات الكتاب في قاعدة البيانات بعد رفع الملف.',
      'database_commit',
      500
    );
  }

  // Stage 5: Post-commit verification (confirm storage + DB linkage BEFORE returning success)
  if (pdfFile?.buffer && persistedInfo) {
    const verifyStorage = await verifyPersistentFile({
      storageKey: persistedInfo.storageKey,
      storageProvider: persistedInfo.storageProvider,
      expectedSizeBytes: persistedInfo.sizeBytes,
      expectedSha256: persistedInfo.sha256,
      requirePdfHeader: true,
    });

    const [recheckedBook, recheckedAsset] = await Promise.all([
      db.select().from(books).where(eq(books.id, book.id)).limit(1),
      fullBookAsset
        ? db.select().from(mediaAssets).where(eq(mediaAssets.id, fullBookAsset.id)).limit(1)
        : Promise.resolve([]),
    ]);

    const integrity = evaluateUploadPersistenceIntegrity({
      expectedBytes: persistedInfo.sizeBytes,
      expectedSha256: persistedInfo.sha256,
      actualBytes: verifyStorage.verifiedBytes,
      actualSha256: verifyStorage.verifiedSha256,
      hasValidPdfHeader: verifyStorage.hasValidPdfHeader,
      hasBookRecord: Boolean(recheckedBook[0]),
      hasAssetRecord: Boolean(recheckedAsset[0]),
      assetLinkedToBook: Boolean(recheckedAsset[0] && recheckedAsset[0].bookId === book.id),
    });

    if (!integrity.verified) {
      throw new TextbookUploadError(
        integrity.error || 'فشل التحقق النهائي من حفظ الكتاب.',
        integrity.failedStage || 'post_commit_verify',
        500
      );
    }
  }

  return {
    book,
    fullBookAsset,
    verification: persistedInfo
      ? {
          persisted: true as const,
          storageProvider: persistedInfo.storageProvider,
          sizeBytes: persistedInfo.sizeBytes,
          sha256: persistedInfo.sha256,
          totalPages,
          deduplicated,
        }
      : null,
  };
}

router.use(requireAuth, requireRoles(['admin', 'content_manager']));

router.get('/subjects', async (_req, res) => {
  try {
    await ensureGradesTermsAndBackfill();
    const [allSubjects, allGrades, allTerms, allBooks, allLessons, allAssets] =
      await Promise.all([
        db.select().from(subjects).orderBy(desc(subjects.updatedAt), desc(subjects.id)),
        db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
        db.select().from(academicTerms),
        db.select().from(books).orderBy(asc(books.sortOrder)),
        db.select().from(lessons),
        db.select().from(mediaAssets).where(eq(mediaAssets.assetKind, 'full_book')),
      ]);

    const gradeMap = new Map(allGrades.map((g) => [g.id, g]));
    const termMap = new Map(allTerms.map((t) => [t.id, t]));

    const items = allSubjects.map((s) => {
      const book = allBooks.find((b) => b.subjectId === s.id) ?? null;
      const fullBookAsset = book
        ? allAssets.find((a) => a.bookId === book.id) ??
          allAssets.find((a) => a.subjectId === s.id) ??
          null
        : allAssets.find((a) => a.subjectId === s.id) ?? null;
      const subjLessons = allLessons.filter((l) => l.subjectId === s.id);
      return {
        ...s,
        gradeName: s.gradeLevelId ? gradeMap.get(s.gradeLevelId)?.name ?? s.gradeLevel : s.gradeLevel,
        termName: s.academicTermId ? termMap.get(s.academicTermId)?.name ?? '' : '',
        termNumber: s.academicTermId ? termMap.get(s.academicTermId)?.termNumber ?? 1 : 1,
        book,
        hasTextbookPdf: Boolean(fullBookAsset),
        totalPages: book?.totalPages ?? null,
        aiAnalysisStatus: book?.aiAnalysisStatus ?? 'none',
        lessonsCount: subjLessons.length,
        splitLessonsCount: subjLessons.filter((l) => Boolean(l.pdfAssetId)).length,
        publishedLessonsCount: subjLessons.filter((l) => l.status === 'published').length,
      };
    });

    res.json({ subjects: items });
  } catch (err) {
    console.error('GET /api/textbook/subjects error:', err);
    res.status(500).json({ error: 'تعذر تحميل قائمة المواد والكتب.' });
  }
});

router.get('/subjects/:subjectId/workspace', async (req, res) => {
  try {
    await ensureGradesTermsAndBackfill();
    const subjectId = Number(req.params.subjectId);
    const workspace = await buildSubjectWorkspace(subjectId);
    if (!workspace) {
      return res.status(404).json({ error: 'المادة غير موجودة.' });
    }
    res.json({ workspace });
  } catch (err) {
    console.error('GET /api/textbook/subjects/:subjectId/workspace error:', err);
    res.status(500).json({ error: 'تعذر تحميل مساحة عمل الكتاب.' });
  }
});

router.post('/subjects', handlePdfUpload('file'), async (req: AuthRequest, res) => {
  try {
    await ensureGradesTermsAndBackfill();
    const ctx = req.authCtx!;
    const {
      title,
      description,
      gradeLevelId,
      academicTermId,
      bookTitle,
      editionYear,
    } = req.body || {};

    if (!title || !String(title).trim()) {
      return res.status(400).json({ error: 'اسم المادة مطلوب.' });
    }
    const gid = Number(gradeLevelId);
    const tid = Number(academicTermId);
    if (!gid || !tid) {
      return res.status(400).json({ error: 'يرجى اختيار الصف الدراسي والفصل الدراسي.' });
    }

    const [gradeRows, termRows] = await Promise.all([
      db.select().from(gradeLevels).where(eq(gradeLevels.id, gid)).limit(1),
      db
        .select()
        .from(academicTerms)
        .where(and(eq(academicTerms.id, tid), eq(academicTerms.gradeLevelId, gid)))
        .limit(1),
    ]);
    const grade = gradeRows[0];
    const term = termRows[0];
    if (!grade || !term) {
      return res.status(400).json({ error: 'الصف الدراسي أو الفصل الدراسي غير صالح.' });
    }

    if (req.file?.buffer) {
      await inspectPdfBuffer(req.file.buffer);
    }

    const createdSubj = await db
      .insert(subjects)
      .values({
        title: String(title).trim(),
        description: String(description || '').trim(),
        gradeLevel: grade.name,
        gradeLevelId: grade.id,
        academicTermId: term.id,
        status: 'draft',
        createdBy: ctx.userId,
      })
      .returning();
    const subj = createdSubj[0];

    const resolvedBookTitle = String(bookTitle || '').trim() || `كتاب ${subj.title}`;
    const { book, verification } = await upsertPrimaryBookWithPdf({
      subjectId: subj.id,
      gradeLevelId: grade.id,
      academicTermId: term.id,
      bookTitle: resolvedBookTitle,
      bookDescription: String(description || '').trim(),
      userId: ctx.userId,
      pdfFile: req.file,
      subjectStatus: subj.status,
      assetStatus: 'draft',
    });

    if (editionYear) {
      await db
        .update(books)
        .set({ editionYear: String(editionYear).trim() })
        .where(eq(books.id, book.id));
    }

    await writeAuditLog({
      actorUserId: ctx.userId,
      actorRole: ctx.primaryRole,
      action: 'create_textbook_subject',
      entityType: 'subject',
      entityId: subj.id,
      details: {
        title: subj.title,
        gradeLevelId: grade.id,
        academicTermId: term.id,
        hasPdf: Boolean(req.file),
        verified: Boolean(verification?.persisted),
      },
    });

    const workspace = await buildSubjectWorkspace(subj.id);
    if (req.file && (!workspace?.book || !workspace?.fullBookAsset)) {
      return res.status(500).json({
        error: 'فشل التحقق من حفظ ملف الكتاب بعد إنشاء المادة.',
        stage: 'post_commit_verify',
      });
    }
    res.status(201).json({ workspace, verification });
  } catch (err) {
    const statusCode = err instanceof TextbookUploadError ? err.statusCode : 400;
    const stage = err instanceof TextbookUploadError ? err.stage : 'validation';
    const msg = err instanceof Error ? err.message : 'تعذر إنشاء المادة ورفع الكتاب.';
    res.status(statusCode).json({ error: msg, stage });
  }
});

router.post(
  '/subjects/:subjectId/upload-pdf',
  handlePdfUpload('file'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const subjectId = Number(req.params.subjectId);
      if (!req.file?.buffer) {
        return res.status(400).json({ error: 'يرجى إرفاق ملف كتاب PDF.', stage: 'validation' });
      }

      const subjRows = await db
        .select()
        .from(subjects)
        .where(eq(subjects.id, subjectId))
        .limit(1);
      const subj = subjRows[0];
      if (!subj) {
        return res.status(404).json({ error: 'المادة غير موجودة.', stage: 'validation' });
      }

      await ensureGradesTermsAndBackfill();
      const gradeId = subj.gradeLevelId;
      const termId = subj.academicTermId;
      if (!gradeId || !termId) {
        return res.status(400).json({
          error: 'المادة غير مرتبطة بصف أو فصل دراسي.',
          stage: 'validation',
        });
      }

      const bookTitle = String(req.body?.bookTitle || '').trim() || `كتاب ${subj.title}`;
      const uploadResult = await upsertPrimaryBookWithPdf({
        subjectId: subj.id,
        gradeLevelId: gradeId,
        academicTermId: termId,
        bookTitle,
        bookDescription: subj.description || '',
        userId: ctx.userId,
        pdfFile: req.file,
        subjectStatus: subj.status,
      });

      const workspace = await buildSubjectWorkspace(subj.id);
      if (!workspace?.book || !workspace?.fullBookAsset || !uploadResult.verification?.persisted) {
        return res.status(500).json({
          error: 'تعذر التحقق من حفظ ملف الكتاب واسترجاعه في النظام بعد الرفع.',
          stage: 'post_commit_verify',
        });
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'upload_replace_textbook_pdf',
        entityType: 'subject',
        entityId: subj.id,
        details: {
          filename: decodeMulterFilename(req.file.originalname),
          bookId: workspace.book.id,
          assetId: workspace.fullBookAsset.id,
          sizeBytes: uploadResult.verification.sizeBytes,
          totalPages: uploadResult.verification.totalPages,
          deduplicated: uploadResult.verification.deduplicated,
          storageProvider: uploadResult.verification.storageProvider,
        },
      });

      res.json({ workspace, verification: uploadResult.verification });
    } catch (err) {
      const statusCode = err instanceof TextbookUploadError ? err.statusCode : 400;
      const stage = err instanceof TextbookUploadError ? err.stage : 'storage_write';
      const msg = err instanceof Error ? err.message : 'تعذر رفع أو استبدال كتاب المادة.';
      res.status(statusCode).json({ error: msg, stage });
    }
  }
);

router.post('/subjects/:subjectId/analyze', async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const subjectId = Number(req.params.subjectId);
    const customInstructions = String(req.body?.instructions || '').trim();
    const workspaceBefore = await buildSubjectWorkspace(subjectId);
    if (!workspaceBefore) {
      return res.status(404).json({ error: 'المادة غير موجودة.' });
    }
    const { subject, book, fullBookAsset } = workspaceBefore;
    if (!book || !fullBookAsset) {
      return res.status(400).json({
        error: 'يرجى رفع ملف PDF الرسمي للكتاب أولاً قبل تشغيل التحليل بالذكاء الاصطناعي.',
      });
    }

    const assetRow = (
      await db.select().from(mediaAssets).where(eq(mediaAssets.id, fullBookAsset.id)).limit(1)
    )[0];
    if (!assetRow) {
      return res.status(404).json({ error: 'سجل ملف الكتاب غير موجود.' });
    }

    const stored = await readPersistentFile({
      storageKey: assetRow.storageKey,
      storageProvider: assetRow.storageProvider,
    });
    if (!stored) {
      return res.status(404).json({ error: 'تعذر قراءة ملف الكتاب من التخزين الدائم.' });
    }

    const requestedOpId =
      typeof req.headers['x-ai-operation-id'] === 'string'
        ? req.headers['x-ai-operation-id'].trim()
        : null;
    const opId = beginTrackedAiOperation({
      operationId: requestedOpId,
      ownerUserId: ctx.userId,
      feature: 'textbook_analyze',
      detailAr: `جارٍ فحص صفحات كتاب "${book.title}" وإرسالها للتحليل الذكي...`,
    });

    const inspected = await inspectPdfBuffer(stored.buffer);
    const division = await analyzeTextbookAndDivideLessons({
      subjectTitle: subject.title,
      gradeName: subject.gradeName || subject.gradeLevel,
      termName: subject.termName || 'الفصل الدراسي الأول',
      bookTitle: book.title,
      pdfBuffer: stored.buffer,
      totalPages: inspected.totalPages,
      hasTextLayer: inspected.hasTextLayer,
      extractedPages: inspected.pages,
      customInstructions,
      operationId: opId,
      splitPdfChunkFn: async (startPage, endPage) => {
        const resChunk = await splitPdfPageRange({
          sourceBuffer: stored.buffer,
          startPage,
          endPage,
        });
        return resChunk.buffer;
      },
    });

    updateTrackedAiOperation(opId, {
      stage: 'saving',
      detailAr: 'جارٍ حفظ هيكل الوحدات والدروس المستخرجة كمسودة قابلة للمراجعة...',
    });

    const normalized = normalizeAndValidateDivisionDraft(
      division.lessons.map((l, idx) => ({
        unitTitle: l.unitTitle,
        title: l.title,
        description: l.description,
        objectives: l.objectives,
        startPage: l.startPage,
        endPage: l.endPage,
        estimatedMinutes: l.estimatedMinutes,
        sortOrder: idx + 1,
      })),
      inspected.totalPages
    );

    if (normalized.lessons.length === 0) {
      return res.status(422).json({
        error: 'لم يتمكن وكيل الذكاء الاصطناعي من استخراج دروس واضحة من الملف. يمكنك إضافة الدروس يدوياً ومراجعتها.',
      });
    }

    // Clear unpublished draft lessons so re-analysis creates a fresh clean draft without deleting published lessons
    const existingLessons = await db
      .select()
      .from(lessons)
      .where(eq(lessons.subjectId, subject.id));
    for (const oldLesson of existingLessons) {
      if (oldLesson.status !== 'published') {
        await db.delete(lessons).where(eq(lessons.id, oldLesson.id));
      }
    }

    const existingUnits = await db
      .select()
      .from(units)
      .where(eq(units.subjectId, subject.id))
      .orderBy(asc(units.sortOrder));
    const unitByTitle = new Map<string, number>();
    for (const u of existingUnits) {
      unitByTitle.set(u.title.trim(), u.id);
    }

    let nextUnitSort = existingUnits.length + 1;
    const baseLessonSort =
      existingLessons.filter((l) => l.status === 'published').length + 1;

    for (let i = 0; i < normalized.lessons.length; i += 1) {
      const item = normalized.lessons[i];
      let unitId = unitByTitle.get(item.unitTitle.trim());
      if (!unitId) {
        const insertedUnit = await db
          .insert(units)
          .values({
            subjectId: subject.id,
            academicTermId: subject.academicTermId,
            bookId: book.id,
            title: item.unitTitle.trim(),
            sortOrder: nextUnitSort++,
          })
          .returning();
        unitId = insertedUnit[0].id;
        unitByTitle.set(item.unitTitle.trim(), unitId);
      }

      const pagesList: number[] = [];
      for (let p = item.startPage; p <= item.endPage && pagesList.length < 40; p += 1) {
        pagesList.push(p);
      }

      const pageTextExcerpt = inspected.pages
        .filter((pg) => pg.page >= item.startPage && pg.page <= item.endPage && pg.text.length > 0)
        .map((pg) => pg.text)
        .join('\n\n')
        .slice(0, 2500);

      const matchedSource = division.lessons.find(
        (dl) => dl.title.trim() === item.title.trim() && dl.startPage === item.startPage
      );

      const createdLesson = await db
        .insert(lessons)
        .values({
          subjectId: subject.id,
          bookId: book.id,
          unitId,
          title: item.title,
          description: item.description,
          objectives: item.objectives,
          explanation:
            pageTextExcerpt ||
            `${item.description}\n\n(الصفحات المقررة من الكتاب: من صفحة ${item.startPage} إلى صفحة ${item.endPage})`,
          estimatedMinutes: item.estimatedMinutes,
          startPage: item.startPage,
          endPage: item.endPage,
          sourceReference: {
            filename: fullBookAsset.originalFilename,
            pages: pagesList,
            needsReview: Boolean(matchedSource?.needsReview),
            reviewNote: matchedSource?.reviewNote || null,
          } as { filename?: string; pages?: number[]; sourceId?: number },
          status: 'draft',
          sortOrder: baseLessonSort + i,
          createdBy: ctx.userId,
        })
        .returning();

      await db.insert(lessonVersions).values({
        lessonId: createdLesson[0].id,
        version: 1,
        snapshot: createdLesson[0] as unknown as Record<string, unknown>,
        changeNote: 'اقتراح تقسيم الدرس بواسطة وكيل الذكاء الاصطناعي',
        editedBy: ctx.userId,
      });
    }

    await db
      .update(books)
      .set({
        totalPages: inspected.totalPages,
        aiAnalysisStatus: 'analyzed',
        aiTocSummary: division.tableOfContents,
        updatedAt: new Date(),
      })
      .where(eq(books.id, book.id));

    await db.insert(aiRuns).values({
      userId: ctx.userId,
      agentMode: 'admin_agent',
      prompt: `تحليل وتقسيم كتاب "${book.title}" إلى دروس`,
      planSummary: `استخراج ${normalized.lessons.length} درساً من ${inspected.totalPages} صفحة${division.usedOcrMode ? ' (OCR)' : ''}.`,
      toolName: 'analyze_textbook_divide_lessons',
      resultDraft: {
        bookId: book.id,
        totalPages: inspected.totalPages,
        lessonsCount: normalized.lessons.length,
        tableOfContents: division.tableOfContents,
      },
      status: 'draft',
    });

    await writeAuditLog({
      actorUserId: ctx.userId,
      actorRole: ctx.primaryRole,
      action: 'ai_analyze_divide_textbook',
      entityType: 'book',
      entityId: book.id,
      details: {
        totalPages: inspected.totalPages,
        lessonsProposed: normalized.lessons.length,
        usedOcrMode: division.usedOcrMode,
      },
    });

    updateTrackedAiOperation(opId, {
      stage: 'completed',
      detailAr: `تم استخراج ${normalized.lessons.length} درساً بنجاح.`,
    });

    const workspace = await buildSubjectWorkspace(subject.id);
    res.json({
      workspace,
      warnings: normalized.warnings,
      usedOcrMode: division.usedOcrMode,
      operationId: opId,
    });
  } catch (err) {
    console.error('POST /api/textbook/subjects/:subjectId/analyze error:', err);
    const formatted = formatAiRouteError(err, 'تعذر تحليل الكتاب بالذكاء الاصطناعي.');
    res.status(formatted.statusCode).json(formatted.body);
  }
});

router.put('/subjects/:subjectId/lessons/structure', async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const subjectId = Number(req.params.subjectId);
    const workspaceBefore = await buildSubjectWorkspace(subjectId);
    if (!workspaceBefore) {
      return res.status(404).json({ error: 'المادة غير موجودة.' });
    }

    const incomingLessons = (req.body?.lessons || []) as DraftLessonNode[];
    const totalPages = workspaceBefore.book?.totalPages ?? null;
    const validation = normalizeAndValidateDivisionDraft(incomingLessons, totalPages);

    if (!validation.valid) {
      return res.status(400).json({
        error: validation.errors[0] || 'بيانات تقسيم الدروس غير صالحة.',
        errors: validation.errors,
      });
    }

    const existingLessons = await db
      .select()
      .from(lessons)
      .where(eq(lessons.subjectId, subjectId));
    const existingById = new Map(existingLessons.map((l) => [l.id, l]));

    const existingUnits = await db
      .select()
      .from(units)
      .where(eq(units.subjectId, subjectId));
    const unitByTitle = new Map(existingUnits.map((u) => [u.title.trim(), u.id]));
    let nextUnitSort = existingUnits.length + 1;

    const keptIds = new Set<number>();

    for (let i = 0; i < validation.lessons.length; i += 1) {
      const item = validation.lessons[i];
      let unitId = unitByTitle.get(item.unitTitle.trim());
      if (!unitId) {
        const insertedUnit = await db
          .insert(units)
          .values({
            subjectId,
            academicTermId: workspaceBefore.subject.academicTermId,
            bookId: workspaceBefore.book?.id ?? null,
            title: item.unitTitle.trim(),
            sortOrder: nextUnitSort++,
          })
          .returning();
        unitId = insertedUnit[0].id;
        unitByTitle.set(item.unitTitle.trim(), unitId);
      }

      const existing = item.id ? existingById.get(item.id) : undefined;
      if (existing) {
        keptIds.add(existing.id);
        const rangeChanged =
          existing.startPage !== item.startPage || existing.endPage !== item.endPage;
        await db
          .update(lessons)
          .set({
            unitId,
            title: item.title,
            description: item.description,
            objectives: item.objectives,
            startPage: item.startPage,
            endPage: item.endPage,
            estimatedMinutes: item.estimatedMinutes,
            sortOrder: i + 1,
            pdfAssetId: rangeChanged ? null : existing.pdfAssetId,
            splitError: rangeChanged ? null : existing.splitError,
            updatedAt: new Date(),
          })
          .where(eq(lessons.id, existing.id));
      } else {
        const inserted = await db
          .insert(lessons)
          .values({
            subjectId,
            bookId: workspaceBefore.book?.id ?? null,
            unitId,
            title: item.title,
            description: item.description,
            objectives: item.objectives,
            explanation:
              item.description ||
              `درس ${item.title} (صفحات ${item.startPage} إلى ${item.endPage})`,
            estimatedMinutes: item.estimatedMinutes,
            startPage: item.startPage,
            endPage: item.endPage,
            status: 'draft',
            sortOrder: i + 1,
            createdBy: ctx.userId,
          })
          .returning();
        keptIds.add(inserted[0].id);
      }
    }

    for (const oldLesson of existingLessons) {
      if (!keptIds.has(oldLesson.id)) {
        await db.delete(lessons).where(eq(lessons.id, oldLesson.id));
      }
    }

    if (workspaceBefore.book) {
      await db
        .update(books)
        .set({
          aiAnalysisStatus: 'analyzed',
          updatedAt: new Date(),
        })
        .where(eq(books.id, workspaceBefore.book.id));
    }

    await writeAuditLog({
      actorUserId: ctx.userId,
      actorRole: ctx.primaryRole,
      action: 'update_textbook_lesson_structure',
      entityType: 'subject',
      entityId: subjectId,
      details: { lessonsCount: validation.lessons.length },
    });

    const workspace = await buildSubjectWorkspace(subjectId);
    res.json({ workspace, warnings: validation.warnings });
  } catch (err) {
    console.error('PUT /api/textbook/subjects/:subjectId/lessons/structure error:', err);
    res.status(500).json({ error: 'تعذر حفظ هيكل الدروس.' });
  }
});

router.post('/subjects/:subjectId/approve-structure', async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const subjectId = Number(req.params.subjectId);
    let workspaceBefore = await buildSubjectWorkspace(subjectId);
    if (!workspaceBefore) {
      return res.status(404).json({ error: 'المادة غير موجودة.' });
    }

    // If caller submitted edited lessons inline with approval, persist them first so edits are never lost
    const submittedLessons = Array.isArray(req.body?.lessons)
      ? (req.body.lessons as DraftLessonNode[])
      : null;

    if (submittedLessons && submittedLessons.length > 0) {
      const saveValidation = normalizeAndValidateDivisionDraft(
        submittedLessons,
        workspaceBefore.book?.totalPages ?? null
      );
      if (!saveValidation.valid) {
        return res.status(400).json({
          error: saveValidation.errors[0] || 'يرجى تصحيح بيانات الدروس قبل الاعتماد.',
          errors: saveValidation.errors,
        });
      }
      const existingLessons = await db
        .select()
        .from(lessons)
        .where(eq(lessons.subjectId, subjectId));
      const existingById = new Map(existingLessons.map((l) => [l.id, l]));
      const existingUnits = await db
        .select()
        .from(units)
        .where(eq(units.subjectId, subjectId));
      const unitByTitle = new Map(existingUnits.map((u) => [u.title.trim(), u.id]));
      let nextUnitSort = existingUnits.length + 1;
      const keptIds = new Set<number>();

      for (let i = 0; i < saveValidation.lessons.length; i += 1) {
        const item = saveValidation.lessons[i];
        let unitId = unitByTitle.get(item.unitTitle.trim());
        if (!unitId) {
          const insertedUnit = await db
            .insert(units)
            .values({
              subjectId,
              academicTermId: workspaceBefore.subject.academicTermId,
              bookId: workspaceBefore.book?.id ?? null,
              title: item.unitTitle.trim(),
              sortOrder: nextUnitSort++,
            })
            .returning();
          unitId = insertedUnit[0].id;
          unitByTitle.set(item.unitTitle.trim(), unitId);
        }
        const existing = item.id ? existingById.get(item.id) : undefined;
        if (existing) {
          keptIds.add(existing.id);
          const rangeChanged =
            existing.startPage !== item.startPage || existing.endPage !== item.endPage;
          await db
            .update(lessons)
            .set({
              unitId,
              title: item.title,
              description: item.description,
              objectives: item.objectives,
              startPage: item.startPage,
              endPage: item.endPage,
              estimatedMinutes: item.estimatedMinutes,
              sortOrder: i + 1,
              pdfAssetId: rangeChanged ? null : existing.pdfAssetId,
              splitError: rangeChanged ? null : existing.splitError,
              updatedAt: new Date(),
            })
            .where(eq(lessons.id, existing.id));
        } else {
          const inserted = await db
            .insert(lessons)
            .values({
              subjectId,
              bookId: workspaceBefore.book?.id ?? null,
              unitId,
              title: item.title,
              description: item.description,
              objectives: item.objectives,
              explanation:
                item.description ||
                `درس ${item.title} (صفحات ${item.startPage} إلى ${item.endPage})`,
              estimatedMinutes: item.estimatedMinutes,
              startPage: item.startPage,
              endPage: item.endPage,
              status: 'draft',
              sortOrder: i + 1,
              createdBy: ctx.userId,
            })
            .returning();
          keptIds.add(inserted[0].id);
        }
      }
      for (const oldLesson of existingLessons) {
        if (!keptIds.has(oldLesson.id)) {
          await db.delete(lessons).where(eq(lessons.id, oldLesson.id));
        }
      }
      workspaceBefore = (await buildSubjectWorkspace(subjectId))!;
    }

    const validation = normalizeAndValidateDivisionDraft(
      workspaceBefore.lessons.map((l) => ({
        id: l.id,
        unitId: l.unitId,
        unitTitle: l.unitTitle,
        title: l.title,
        description: l.description || '',
        objectives: l.objectives || [],
        startPage: l.startPage ?? 0,
        endPage: l.endPage ?? 0,
        estimatedMinutes: l.estimatedMinutes,
        sortOrder: l.sortOrder,
      })),
      workspaceBefore.book?.totalPages
    );

    if (!validation.valid) {
      return res.status(400).json({
        error: validation.errors[0] || 'يرجى استكمال نطاقات الصفحات والعناوين قبل الاعتماد.',
        errors: validation.errors,
      });
    }

    for (const l of workspaceBefore.lessons) {
      const nextStatus = l.status === 'published' ? 'published' : 'approved';
      await db
        .update(lessons)
        .set({
          status: nextStatus,
          approvedBy: ctx.userId,
          updatedAt: new Date(),
        })
        .where(eq(lessons.id, l.id));
    }

    if (workspaceBefore.book) {
      await db
        .update(books)
        .set({ aiAnalysisStatus: 'approved', updatedAt: new Date() })
        .where(eq(books.id, workspaceBefore.book.id));
    }

    await writeAuditLog({
      actorUserId: ctx.userId,
      actorRole: ctx.primaryRole,
      action: 'approve_textbook_structure',
      entityType: 'subject',
      entityId: subjectId,
      details: { lessonsCount: workspaceBefore.lessons.length },
    });

    const workspace = await buildSubjectWorkspace(subjectId);
    res.json({ workspace, warnings: validation.warnings });
  } catch (err) {
    console.error('POST /api/textbook/subjects/:subjectId/approve-structure error:', err);
    res.status(500).json({ error: 'تعذر اعتماد تقسيم الدروس.' });
  }
});

async function splitSingleLessonPdf(params: {
  lessonRow: typeof lessons.$inferSelect;
  subjectRow: typeof subjects.$inferSelect;
  bookRow: typeof books.$inferSelect | null;
  sourceBuffer: Buffer;
  userId: number;
}): Promise<{ ok: boolean; error?: string }> {
  const { lessonRow, subjectRow, bookRow, sourceBuffer, userId } = params;
  if (!lessonRow.startPage || !lessonRow.endPage) {
    const err = 'نطاق صفحات الدرس غير محدد.';
    await db
      .update(lessons)
      .set({ splitError: err, updatedAt: new Date() })
      .where(eq(lessons.id, lessonRow.id));
    return { ok: false, error: err };
  }

  try {
    const splitRes = await splitPdfPageRange({
      sourceBuffer,
      startPage: lessonRow.startPage,
      endPage: lessonRow.endPage,
      lessonTitle: lessonRow.title,
      subjectTitle: subjectRow.title,
    });

    const filename = makeLessonPdfFilename(lessonRow.sortOrder, lessonRow.title);
    const storageKey = generateSafeStorageKey(filename);
    const persisted = await savePersistentFile({
      storageKey,
      buffer: splitRes.buffer,
      mimeType: 'application/pdf',
    });

    const targetAssetStatus =
      subjectRow.status === 'published' && lessonRow.status === 'published'
        ? 'published'
        : 'draft';

    let assetId = lessonRow.pdfAssetId;
    if (assetId) {
      const existing = await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, assetId))
        .limit(1);
      if (existing[0]) {
        const nextVersion = existing[0].version + 1;
        await db.insert(contentVersions).values({
          entityType: 'media_asset',
          entityId: existing[0].id,
          version: nextVersion,
          changeNote: `إعادة تقسيم PDF للدرس (${lessonRow.startPage}-${lessonRow.endPage})`,
          previousStorageKey: existing[0].storageKey,
          previousFilename: existing[0].originalFilename,
          snapshot: {
            startPage: lessonRow.startPage,
            endPage: lessonRow.endPage,
            sizeBytes: persisted.sizeBytes,
          },
          editedBy: userId,
        });
        await db
          .update(mediaAssets)
          .set({
            title: lessonRow.title,
            originalFilename: filename,
            storageKey,
            storageProvider: persisted.storageProvider,
            mimeType: 'application/pdf',
            sizeBytes: persisted.sizeBytes,
            status: targetAssetStatus,
            version: nextVersion,
            updatedAt: new Date(),
          })
          .where(eq(mediaAssets.id, existing[0].id));
      } else {
        assetId = null;
      }
    }

    if (!assetId) {
      const insertedAsset = await db
        .insert(mediaAssets)
        .values({
          gradeLevelId: subjectRow.gradeLevelId!,
          academicTermId: subjectRow.academicTermId!,
          subjectId: subjectRow.id,
          bookId: bookRow?.id ?? lessonRow.bookId ?? null,
          unitId: lessonRow.unitId,
          lessonId: lessonRow.id,
          title: lessonRow.title,
          assetKind: 'lesson_file',
          originalFilename: filename,
          storageKey,
          storageProvider: persisted.storageProvider,
          mimeType: 'application/pdf',
          sizeBytes: persisted.sizeBytes,
          status: targetAssetStatus,
          version: 1,
          uploadedBy: userId,
          publishedAt: targetAssetStatus === 'published' ? new Date() : null,
        })
        .returning();
      assetId = insertedAsset[0].id;
    }

    await db
      .update(lessons)
      .set({
        pdfAssetId: assetId,
        splitError: null,
        updatedAt: new Date(),
      })
      .where(eq(lessons.id, lessonRow.id));

    return { ok: true };
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : 'تعذر إنشاء ملف PDF المستقل للدرس.';
    await db
      .update(lessons)
      .set({ splitError: errMsg, updatedAt: new Date() })
      .where(eq(lessons.id, lessonRow.id));
    return { ok: false, error: errMsg };
  }
}

router.post('/subjects/:subjectId/split-lessons', async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const subjectId = Number(req.params.subjectId);
    const workspaceBefore = await buildSubjectWorkspace(subjectId);
    if (!workspaceBefore) {
      return res.status(404).json({ error: 'المادة غير موجودة.' });
    }
    if (!workspaceBefore.fullBookAsset || !workspaceBefore.book) {
      return res.status(400).json({ error: 'ملف الكتاب الأصلي غير مرفوع لهذه المادة.' });
    }
    if (workspaceBefore.lessons.length === 0) {
      return res.status(400).json({ error: 'لا توجد دروس لتقسيم ملفاتها بعد.' });
    }

    const assetRow = (
      await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, workspaceBefore.fullBookAsset.id))
        .limit(1)
    )[0];
    if (!assetRow) {
      return res.status(404).json({ error: 'ملف الكتاب غير موجود.' });
    }
    const stored = await readPersistentFile({
      storageKey: assetRow.storageKey,
      storageProvider: assetRow.storageProvider,
    });
    if (!stored) {
      return res.status(404).json({ error: 'تعذر قراءة ملف الكتاب الأصلي من التخزين.' });
    }

    const subjRow = (
      await db.select().from(subjects).where(eq(subjects.id, subjectId)).limit(1)
    )[0]!;
    const bookRow = (
      await db.select().from(books).where(eq(books.id, workspaceBefore.book.id)).limit(1)
    )[0] ?? null;
    const lessonRows = await db
      .select()
      .from(lessons)
      .where(eq(lessons.subjectId, subjectId))
      .orderBy(asc(lessons.sortOrder), asc(lessons.id));

    let splitCount = 0;
    let failedCount = 0;
    for (const l of lessonRows) {
      const result = await splitSingleLessonPdf({
        lessonRow: l,
        subjectRow: subjRow,
        bookRow,
        sourceBuffer: stored.buffer,
        userId: ctx.userId,
      });
      if (result.ok) splitCount += 1;
      else failedCount += 1;
    }

    if (failedCount === 0 && bookRow) {
      await db
        .update(books)
        .set({ aiAnalysisStatus: 'split_completed', updatedAt: new Date() })
        .where(eq(books.id, bookRow.id));
    }

    await writeAuditLog({
      actorUserId: ctx.userId,
      actorRole: ctx.primaryRole,
      action: 'split_textbook_lessons_pdf',
      entityType: 'subject',
      entityId: subjectId,
      details: { splitCount, failedCount },
    });

    const workspace = await buildSubjectWorkspace(subjectId);
    res.json({ workspace, splitCount, failedCount });
  } catch (err) {
    console.error('POST /api/textbook/subjects/:subjectId/split-lessons error:', err);
    res.status(500).json({ error: 'تعذر تقسيم ملفات الدروس من الكتاب.' });
  }
});

router.post('/lessons/:lessonId/split-pdf', async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const lessonId = Number(req.params.lessonId);
    const lessonRows = await db.select().from(lessons).where(eq(lessons.id, lessonId)).limit(1);
    const lessonRow = lessonRows[0];
    if (!lessonRow) {
      return res.status(404).json({ error: 'الدرس غير موجود.' });
    }

    const workspaceBefore = await buildSubjectWorkspace(lessonRow.subjectId);
    if (!workspaceBefore?.fullBookAsset) {
      return res.status(400).json({ error: 'ملف الكتاب الأصلي غير مرفوع لهذه المادة.' });
    }

    const assetRow = (
      await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, workspaceBefore.fullBookAsset.id))
        .limit(1)
    )[0];
    const stored = assetRow
      ? await readPersistentFile({
          storageKey: assetRow.storageKey,
          storageProvider: assetRow.storageProvider,
        })
      : null;
    if (!stored) {
      return res.status(404).json({ error: 'تعذر قراءة ملف الكتاب الأصلي.' });
    }

    const subjRow = (
      await db.select().from(subjects).where(eq(subjects.id, lessonRow.subjectId)).limit(1)
    )[0]!;
    const bookRow = workspaceBefore.book
      ? (await db.select().from(books).where(eq(books.id, workspaceBefore.book.id)).limit(1))[0] ?? null
      : null;

    const result = await splitSingleLessonPdf({
      lessonRow,
      subjectRow: subjRow,
      bookRow,
      sourceBuffer: stored.buffer,
      userId: ctx.userId,
    });

    const workspace = await buildSubjectWorkspace(lessonRow.subjectId);
    if (!result.ok) {
      return res.status(400).json({ error: result.error, workspace });
    }
    res.json({ workspace });
  } catch (err) {
    console.error('POST /api/textbook/lessons/:lessonId/split-pdf error:', err);
    res.status(500).json({ error: 'تعذر إنشاء ملف الدرس المستقل.' });
  }
});

router.post(
  '/lessons/:lessonId/upload-pdf',
  handlePdfUpload('file'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const lessonId = Number(req.params.lessonId);
      if (!req.file?.buffer) {
        return res.status(400).json({ error: 'يرجى إرفاق ملف PDF للدرس.' });
      }

      const lessonRows = await db.select().from(lessons).where(eq(lessons.id, lessonId)).limit(1);
      const lessonRow = lessonRows[0];
      if (!lessonRow) {
        return res.status(404).json({ error: 'الدرس غير موجود.' });
      }

      const subjRow = (
        await db.select().from(subjects).where(eq(subjects.id, lessonRow.subjectId)).limit(1)
      )[0];
      if (!subjRow || !subjRow.gradeLevelId || !subjRow.academicTermId) {
        return res.status(400).json({ error: 'بيانات المادة غير مكتملة.' });
      }

      await inspectPdfBuffer(req.file.buffer);
      const decodedFilename = decodeMulterFilename(req.file.originalname);
      const storageKey = generateSafeStorageKey(decodedFilename);
      const persisted = await savePersistentFile({
        storageKey,
        buffer: req.file.buffer,
        mimeType: 'application/pdf',
      });

      const targetStatus =
        subjRow.status === 'published' && lessonRow.status === 'published'
          ? 'published'
          : 'draft';

      const inserted = await db
        .insert(mediaAssets)
        .values({
          gradeLevelId: subjRow.gradeLevelId,
          academicTermId: subjRow.academicTermId,
          subjectId: subjRow.id,
          bookId: lessonRow.bookId,
          unitId: lessonRow.unitId,
          lessonId: lessonRow.id,
          title: lessonRow.title,
          assetKind: 'lesson_file',
          originalFilename: decodedFilename,
          storageKey,
          storageProvider: persisted.storageProvider,
          mimeType: 'application/pdf',
          sizeBytes: persisted.sizeBytes,
          status: targetStatus,
          version: 1,
          uploadedBy: ctx.userId,
          publishedAt: targetStatus === 'published' ? new Date() : null,
        })
        .returning();

      await db
        .update(lessons)
        .set({
          pdfAssetId: inserted[0].id,
          splitError: null,
          updatedAt: new Date(),
        })
        .where(eq(lessons.id, lessonRow.id));

      const workspace = await buildSubjectWorkspace(lessonRow.subjectId);
      res.json({ workspace });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر رفع ملف الدرس يدوياً.';
      res.status(400).json({ error: msg });
    }
  }
);

router.post('/subjects/:subjectId/publish', async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const subjectId = Number(req.params.subjectId);
    const subjRows = await db.select().from(subjects).where(eq(subjects.id, subjectId)).limit(1);
    const subj = subjRows[0];
    if (!subj) {
      return res.status(404).json({ error: 'المادة غير موجودة.' });
    }

    const [subjLessons, subjFullBookAssets] = await Promise.all([
      db
        .select()
        .from(lessons)
        .where(eq(lessons.subjectId, subjectId))
        .orderBy(asc(lessons.sortOrder)),
      db
        .select()
        .from(mediaAssets)
        .where(and(eq(mediaAssets.subjectId, subjectId), eq(mediaAssets.assetKind, 'full_book'))),
    ]);

    if (subjLessons.length === 0 && subjFullBookAssets.length === 0) {
      return res.status(400).json({
        error: 'يرجى رفع الكتاب الرسمي بصيغة PDF أو إضافة درس واحد على الأقل قبل نشر المادة.',
      });
    }

    const now = new Date();
    await db
      .update(subjects)
      .set({ status: 'published', updatedAt: now })
      .where(eq(subjects.id, subjectId));

    await db
      .update(books)
      .set({ status: 'published', publishedAt: now, updatedAt: now })
      .where(eq(books.subjectId, subjectId));

    for (const l of subjLessons) {
      await db
        .update(lessons)
        .set({
          status: 'published',
          approvedBy: l.approvedBy ?? ctx.userId,
          publishedAt: l.publishedAt ?? now,
          updatedAt: now,
        })
        .where(eq(lessons.id, l.id));

      if (l.pdfAssetId) {
        await db
          .update(mediaAssets)
          .set({ status: 'published', publishedAt: now, updatedAt: now })
          .where(eq(mediaAssets.id, l.pdfAssetId));
      }
    }

    await db
      .update(mediaAssets)
      .set({ status: 'published', publishedAt: now, updatedAt: now })
      .where(and(eq(mediaAssets.subjectId, subjectId), eq(mediaAssets.assetKind, 'full_book')));

    if (subj.gradeLevelId) {
      const students = await db
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.gradeLevelId, subj.gradeLevelId));
      for (const st of students) {
        await db
          .insert(enrollments)
          .values({ studentId: st.id, subjectId: subj.id })
          .onConflictDoNothing();
        await db
          .insert(notifications)
          .values({
            userId: st.userId,
            studentId: st.id,
            title: 'مادة دراسية جديدة متاحة',
            body: `تم نشر مادة "${subj.title}" مع دروسها وكتابها المدرسي.`,
            type: 'system',
            dedupeKey: `subj-pub-${subj.id}-${st.id}`,
            targetNav: 'subjects',
            targetEntityId: subj.id,
          })
          .onConflictDoNothing();
      }
    }

    await writeAuditLog({
      actorUserId: ctx.userId,
      actorRole: ctx.primaryRole,
      action: 'publish_textbook_subject',
      entityType: 'subject',
      entityId: subjectId,
      details: { publishedLessonsCount: subjLessons.length },
    });

    const workspace = await buildSubjectWorkspace(subjectId);
    res.json({ workspace });
  } catch (err) {
    console.error('POST /api/textbook/subjects/:subjectId/publish error:', err);
    res.status(500).json({ error: 'تعذر نشر المادة والكتاب.' });
  }
});

export default router;
