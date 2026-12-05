import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  academicTerms,
  books,
  gradeLevels,
  mediaAssets,
  studentEnrollments,
  studentProfiles,
  subjects,
  units,
} from '../../db/schema.ts';
import {
  GRADE_LEVEL_DEFINITIONS,
  TERM_DEFINITIONS,
  isSafeStorageKey,
  matchGradeOrderFromText,
  type StudentEnrollmentRule,
} from '../domain/curriculum.ts';
import { migrateLocalUploadsToPersistentStorage } from './fileStorage.ts';

export const LIBRARY_STORAGE_DIR = path.resolve(
  process.cwd(),
  'storage',
  'library_uploads'
);

let bootstrapPromise: Promise<void> | null = null;

export function ensureLibraryStorageDir(): void {
  if (!fs.existsSync(LIBRARY_STORAGE_DIR)) {
    fs.mkdirSync(LIBRARY_STORAGE_DIR, { recursive: true });
  }
}

export function decodeMulterFilename(rawName: string): string {
  const name = String(rawName || 'file.pdf').trim();
  try {
    // Multer encodes non-ASCII filename headers as latin1
    if (/[\u00C0-\u00FF]/.test(name) && !/[\u0600-\u06FF]/.test(name)) {
      const decoded = Buffer.from(name, 'latin1').toString('utf8').trim();
      if (decoded) return decoded;
    }
  } catch {
    // ignore and keep original
  }
  return name;
}

export function generateSafeStorageKey(originalFilename: string): string {
  const dotIdx = originalFilename.lastIndexOf('.');
  const rawExt = dotIdx >= 0 ? originalFilename.slice(dotIdx).toLowerCase() : '.bin';
  const safeExt = /^\.[a-z0-9]{1,8}$/.test(rawExt) ? rawExt : '.bin';
  return `lib_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${safeExt}`;
}

export function getProtectedFilePath(storageKey: string): string | null {
  if (!isSafeStorageKey(storageKey)) {
    return null;
  }
  ensureLibraryStorageDir();
  const resolved = path.resolve(LIBRARY_STORAGE_DIR, storageKey);
  if (!resolved.startsWith(LIBRARY_STORAGE_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

async function runGradesAndTermsBootstrap(): Promise<void> {
  ensureLibraryStorageDir();

  // 1. Ensure 12 grade levels exist
  for (const def of GRADE_LEVEL_DEFINITIONS) {
    await db
      .insert(gradeLevels)
      .values({
        orderIndex: def.orderIndex,
        code: def.code,
        name: def.name,
        stage: def.stage,
      })
      .onConflictDoNothing();
  }

  const allGrades = await db
    .select()
    .from(gradeLevels)
    .orderBy(asc(gradeLevels.orderIndex));

  // 2. Ensure 2 independent terms per grade (24 academic_terms total)
  for (const grade of allGrades) {
    for (const termDef of TERM_DEFINITIONS) {
      await db
        .insert(academicTerms)
        .values({
          gradeLevelId: grade.id,
          termNumber: termDef.termNumber,
          name: termDef.name,
          shortName: termDef.shortName,
          status: 'active',
        })
        .onConflictDoNothing();
    }
  }

  const allTerms = await db
    .select()
    .from(academicTerms)
    .orderBy(asc(academicTerms.gradeLevelId), asc(academicTerms.termNumber));

  const gradeByOrder = new Map<number, (typeof allGrades)[number]>();
  for (const g of allGrades) {
    gradeByOrder.set(g.orderIndex, g);
  }
  const term1ByGradeId = new Map<number, (typeof allTerms)[number]>();
  for (const t of allTerms) {
    if (t.termNumber === 1) {
      term1ByGradeId.set(t.gradeLevelId, t);
    }
  }

  const defaultGrade = gradeByOrder.get(5) ?? allGrades[0];
  if (!defaultGrade) return;

  // 3. Backfill existing subjects to matching Grade + Term 1
  const existingSubjects = await db.select().from(subjects);
  for (const subj of existingSubjects) {
    if (subj.gradeLevelId && subj.academicTermId) continue;
    const matchedOrder = matchGradeOrderFromText(subj.gradeLevel);
    const targetGrade = (matchedOrder ? gradeByOrder.get(matchedOrder) : null) ?? defaultGrade;
    const targetTerm1 = term1ByGradeId.get(targetGrade.id);
    await db
      .update(subjects)
      .set({
        gradeLevelId: subj.gradeLevelId ?? targetGrade.id,
        academicTermId: subj.academicTermId ?? targetTerm1?.id ?? null,
        gradeLevel: subj.gradeLevel && subj.gradeLevel !== 'عام' ? subj.gradeLevel : targetGrade.name,
      })
      .where(eq(subjects.id, subj.id));
  }

  // 4. Backfill existing units lacking academicTermId
  const refreshedSubjects = await db.select().from(subjects);
  const subjMap = new Map(refreshedSubjects.map((s) => [s.id, s]));
  const existingUnits = await db.select().from(units);
  for (const u of existingUnits) {
    if (u.academicTermId) continue;
    const parent = subjMap.get(u.subjectId);
    if (parent?.academicTermId) {
      await db
        .update(units)
        .set({ academicTermId: parent.academicTermId })
        .where(eq(units.id, u.id));
    }
  }

  // 5. Backfill existing student_profiles lacking gradeLevelId & ensure primary student_enrollments
  const existingStudents = await db.select().from(studentProfiles);
  for (const st of existingStudents) {
    let targetGradeId = st.gradeLevelId;
    if (!targetGradeId) {
      const matchedOrder = matchGradeOrderFromText(st.gradeLevel);
      const targetGrade = (matchedOrder ? gradeByOrder.get(matchedOrder) : null) ?? defaultGrade;
      targetGradeId = targetGrade.id;
      await db
        .update(studentProfiles)
        .set({
          gradeLevelId: targetGrade.id,
          gradeLevel: targetGrade.name,
        })
        .where(eq(studentProfiles.id, st.id));
    }

    const existingPrimary = await db
      .select()
      .from(studentEnrollments)
      .where(
        and(
          eq(studentEnrollments.studentId, st.id),
          eq(studentEnrollments.accessType, 'primary'),
          eq(studentEnrollments.status, 'active')
        )
      )
      .limit(1);

    if (!existingPrimary[0]) {
      await db.insert(studentEnrollments).values({
        studentId: st.id,
        gradeLevelId: targetGradeId,
        accessType: 'primary',
        status: 'active',
      });
    }
  }

  // 6. Migrate any existing local uploads into durable persistent storage (GCS or Cloud SQL blobs)
  await migrateLocalUploadsToPersistentStorage();

  // 7. Backfill any orphaned full_book media_assets (book_id IS NULL) so they always appear in the Books list
  const orphanedFullBookAssets = await db
    .select()
    .from(mediaAssets)
    .where(and(eq(mediaAssets.assetKind, 'full_book'), isNull(mediaAssets.bookId)));

  for (const asset of orphanedFullBookAssets) {
    if (!asset.subjectId) continue;
    const parentSubj = subjMap.get(asset.subjectId);
    if (!parentSubj || !parentSubj.gradeLevelId || !parentSubj.academicTermId) continue;

    const existingSubjBook = await db
      .select()
      .from(books)
      .where(eq(books.subjectId, parentSubj.id))
      .orderBy(asc(books.id))
      .limit(1);

    let linkedBookId = existingSubjBook[0]?.id ?? null;
    if (!linkedBookId) {
      const [createdBook] = await db
        .insert(books)
        .values({
          gradeLevelId: parentSubj.gradeLevelId,
          academicTermId: parentSubj.academicTermId,
          subjectId: parentSubj.id,
          title: asset.title || `كتاب ${parentSubj.title}`,
          editionYear: '2026',
          status: asset.status === 'published' ? 'published' : parentSubj.status === 'published' ? 'published' : 'draft',
          publishedAt: asset.status === 'published' ? new Date() : null,
          createdBy: asset.uploadedBy ?? parentSubj.createdBy,
        })
        .returning();
      linkedBookId = createdBook.id;
    }

    await db
      .update(mediaAssets)
      .set({
        bookId: linkedBookId,
        gradeLevelId: asset.gradeLevelId ?? parentSubj.gradeLevelId,
        academicTermId: asset.academicTermId ?? parentSubj.academicTermId,
      })
      .where(eq(mediaAssets.id, asset.id));
  }
}

export async function ensureGradesTermsAndBackfill(): Promise<void> {
  if (!bootstrapPromise) {
    bootstrapPromise = runGradesAndTermsBootstrap().catch((err) => {
      bootstrapPromise = null;
      throw err;
    });
  }
  return bootstrapPromise;
}

export async function getStudentAccessScope(studentId: number | null): Promise<{
  studentGradeLevelId: number | null;
  gradeLevelName: string | null;
  enrollments: StudentEnrollmentRule[];
}> {
  if (!studentId) {
    return { studentGradeLevelId: null, gradeLevelName: null, enrollments: [] };
  }
  await ensureGradesTermsAndBackfill();
  const [stRows, enrRows] = await Promise.all([
    db
      .select()
      .from(studentProfiles)
      .where(eq(studentProfiles.id, studentId))
      .limit(1),
    db
      .select()
      .from(studentEnrollments)
      .where(eq(studentEnrollments.studentId, studentId)),
  ]);

  const student = stRows[0];
  return {
    studentGradeLevelId: student?.gradeLevelId ?? null,
    gradeLevelName: student?.gradeLevel ?? null,
    enrollments: enrRows.map((e) => ({
      gradeLevelId: e.gradeLevelId,
      academicTermId: e.academicTermId,
      subjectId: e.subjectId,
      accessType: e.accessType,
      status: e.status,
    })),
  };
}
