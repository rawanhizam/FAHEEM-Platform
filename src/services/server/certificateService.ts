import crypto from 'crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  academicCertificates,
  academicTerms,
  assessments,
  attempts,
  certificateNumberLedger,
  certificatePolicies,
  gradeLevels,
  learningProgress,
  lessons,
  notifications,
  studentCertificateNameConfirmations,
  studentEnrollments,
  studentProfiles,
  subjects,
} from '../../db/schema.ts';
import {
  ACADEMIC_CERTIFICATE_TYPES,
  CERTIFICATE_TYPE_META,
  DEFAULT_CERTIFICATE_POLICY,
  buildPublicVerificationPath,
  buildPublicVerificationUrl,
  evaluateAcademicEligibility,
  formatStudentCode,
  formatUniqueCertificateNumber,
  type AcademicCertificateType,
  type AcademicEligibilityEvaluation,
  type CertificatePolicyConfig,
  type SubjectAcademicRecordInput,
} from '../domain/certificates.ts';
import { writeAuditLog } from './auth.ts';
import { generateMasterCertificatePdf } from './certificatePdf.ts';
import { deletePersistentFile, savePersistentFile } from './fileStorage.ts';

export interface ActivePolicyRecord extends CertificatePolicyConfig {
  id: number;
  isActive: boolean;
  notes: string;
  createdBy: number | null;
  createdAt: Date;
}

export async function ensureActiveCertificatePolicy(): Promise<ActivePolicyRecord> {
  const existing = await db
    .select()
    .from(certificatePolicies)
    .where(eq(certificatePolicies.isActive, true))
    .orderBy(desc(certificatePolicies.version))
    .limit(1);

  if (existing[0]) {
    return {
      id: existing[0].id,
      version: existing[0].version,
      isActive: existing[0].isActive,
      minLessonCompletionPct: existing[0].minLessonCompletionPct,
      minOverallAveragePct: existing[0].minOverallAveragePct,
      minCoreSubjectPct: existing[0].minCoreSubjectPct,
      requireMandatoryAssessments: existing[0].requireMandatoryAssessments,
      coreSubjectKeywords: Array.isArray(existing[0].coreSubjectKeywords)
        ? existing[0].coreSubjectKeywords
        : DEFAULT_CERTIFICATE_POLICY.coreSubjectKeywords,
      activeTemplateVersion: existing[0].activeTemplateVersion,
      currentAcademicYear: existing[0].currentAcademicYear,
      notes: existing[0].notes,
      createdBy: existing[0].createdBy,
      createdAt: existing[0].createdAt,
    };
  }

  const maxRow = await db
    .select({ maxVer: sql<number>`coalesce(max(${certificatePolicies.version}), 0)` })
    .from(certificatePolicies);
  const nextVersion = Number(maxRow[0]?.maxVer || 0) + 1;

  const inserted = await db
    .insert(certificatePolicies)
    .values({
      version: nextVersion,
      isActive: true,
      minLessonCompletionPct: DEFAULT_CERTIFICATE_POLICY.minLessonCompletionPct,
      minOverallAveragePct: DEFAULT_CERTIFICATE_POLICY.minOverallAveragePct,
      minCoreSubjectPct: DEFAULT_CERTIFICATE_POLICY.minCoreSubjectPct,
      requireMandatoryAssessments: DEFAULT_CERTIFICATE_POLICY.requireMandatoryAssessments,
      coreSubjectKeywords: DEFAULT_CERTIFICATE_POLICY.coreSubjectKeywords,
      activeTemplateVersion: DEFAULT_CERTIFICATE_POLICY.activeTemplateVersion,
      currentAcademicYear: DEFAULT_CERTIFICATE_POLICY.currentAcademicYear,
      notes: 'السياسة الافتراضية الأولى لنظام الشهادات الأكاديمية في منصة فَهيم',
    })
    .returning();

  const row = inserted[0];
  return {
    id: row.id,
    version: row.version,
    isActive: row.isActive,
    minLessonCompletionPct: row.minLessonCompletionPct,
    minOverallAveragePct: row.minOverallAveragePct,
    minCoreSubjectPct: row.minCoreSubjectPct,
    requireMandatoryAssessments: row.requireMandatoryAssessments,
    coreSubjectKeywords: row.coreSubjectKeywords,
    activeTemplateVersion: row.activeTemplateVersion,
    currentAcademicYear: row.currentAcademicYear,
    notes: row.notes,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

export async function getStudentAcademicRecordInputs(
  studentId: number
): Promise<{
  student: typeof studentProfiles.$inferSelect;
  gradeLevelId: number | null;
  gradeName: string;
  records: SubjectAcademicRecordInput[];
} | null> {
  const studentRows = await db
    .select()
    .from(studentProfiles)
    .where(eq(studentProfiles.id, studentId))
    .limit(1);
  const student = studentRows[0];
  if (!student) return null;

  // Determine student's active grade levels (primary + enrollments)
  const enrollmentRows = await db
    .select()
    .from(studentEnrollments)
    .where(and(eq(studentEnrollments.studentId, studentId), eq(studentEnrollments.status, 'active')));

  const gradeIdsSet = new Set<number>();
  if (student.gradeLevelId) gradeIdsSet.add(student.gradeLevelId);
  for (const enr of enrollmentRows) {
    if (enr.gradeLevelId) gradeIdsSet.add(enr.gradeLevelId);
  }
  const gradeIds = Array.from(gradeIdsSet);

  let gradeName = student.gradeLevel || 'غير محدد';
  if (student.gradeLevelId) {
    const gRow = (
      await db.select().from(gradeLevels).where(eq(gradeLevels.id, student.gradeLevelId)).limit(1)
    )[0];
    if (gRow) gradeName = gRow.name;
  }

  if (gradeIds.length === 0) {
    return { student, gradeLevelId: student.gradeLevelId ?? null, gradeName, records: [] };
  }

  const [termRows, subjectRows] = await Promise.all([
    db.select().from(academicTerms).where(inArray(academicTerms.gradeLevelId, gradeIds)),
    db
      .select()
      .from(subjects)
      .where(and(inArray(subjects.gradeLevelId, gradeIds), eq(subjects.status, 'published'))),
  ]);

  if (subjectRows.length === 0) {
    return { student, gradeLevelId: student.gradeLevelId ?? null, gradeName, records: [] };
  }

  const termById = new Map(termRows.map((t) => [t.id, t]));
  const subjectIds = subjectRows.map((s) => s.id);

  const [publishedLessons, progressRows, publishedAssessments, studentAttempts] = await Promise.all([
    db
      .select({ id: lessons.id, subjectId: lessons.subjectId })
      .from(lessons)
      .where(and(inArray(lessons.subjectId, subjectIds), eq(lessons.status, 'published'))),
    db
      .select({ lessonId: learningProgress.lessonId, status: learningProgress.status })
      .from(learningProgress)
      .where(eq(learningProgress.studentId, studentId)),
    db
      .select({
        id: assessments.id,
        subjectId: assessments.subjectId,
        isPractice: assessments.isPractice,
      })
      .from(assessments)
      .where(and(inArray(assessments.subjectId, subjectIds), eq(assessments.status, 'published'))),
    db
      .select({
        assessmentId: attempts.assessmentId,
        status: attempts.status,
        percentage: attempts.percentage,
      })
      .from(attempts)
      .where(eq(attempts.studentId, studentId)),
  ]);

  const completedLessonIds = new Set(
    progressRows.filter((p) => p.status === 'completed').map((p) => p.lessonId)
  );

  // Best graded percentage per assessment (only graded/submitted real attempts — never invent 0!)
  const bestPctByAssessmentId = new Map<number, number>();
  for (const att of studentAttempts) {
    if (att.status !== 'graded' && att.status !== 'submitted') continue;
    const prev = bestPctByAssessmentId.get(att.assessmentId);
    if (prev === undefined || att.percentage > prev) {
      bestPctByAssessmentId.set(att.assessmentId, att.percentage);
    }
  }

  const records: SubjectAcademicRecordInput[] = subjectRows.map((subj) => {
    const term = subj.academicTermId ? termById.get(subj.academicTermId) : undefined;
    const termNumber = term ? term.termNumber : 1;

    const subjLessons = publishedLessons.filter((l) => l.subjectId === subj.id);
    const completedLessonsCount = subjLessons.filter((l) => completedLessonIds.has(l.id)).length;

    const subjAssessments = publishedAssessments.filter((a) => a.subjectId === subj.id);
    const mandatoryAssessments = subjAssessments.filter((a) => !a.isPractice);

    let completedMandatory = 0;
    for (const ma of mandatoryAssessments) {
      if (bestPctByAssessmentId.has(ma.id)) {
        completedMandatory += 1;
      }
    }

    const gradedScores: number[] = [];
    for (const a of subjAssessments) {
      const score = bestPctByAssessmentId.get(a.id);
      if (score !== undefined) {
        gradedScores.push(score);
      }
    }

    const bestAveragePct =
      gradedScores.length > 0
        ? Math.round(gradedScores.reduce((acc, s) => acc + s, 0) / gradedScores.length)
        : null;

    return {
      subjectId: subj.id,
      title: subj.title,
      termNumber,
      publishedLessonsCount: subjLessons.length,
      completedLessonsCount,
      mandatoryAssessmentsCount: mandatoryAssessments.length,
      completedMandatoryAssessmentsCount: completedMandatory,
      bestAveragePct,
      gradedAssessmentsCount: gradedScores.length,
    };
  });

  return {
    student,
    gradeLevelId: student.gradeLevelId ?? null,
    gradeName,
    records,
  };
}

export async function evaluateStudentYearCertificates(params: {
  studentId: number;
  academicYear: string;
  policy: CertificatePolicyConfig;
}) {
  const academicData = await getStudentAcademicRecordInputs(params.studentId);
  if (!academicData) return null;

  const existingCerts = await db
    .select()
    .from(academicCertificates)
    .where(
      and(
        eq(academicCertificates.studentId, params.studentId),
        eq(academicCertificates.academicYear, params.academicYear)
      )
    );

  const certByType = new Map(existingCerts.map((c) => [c.certificateType, c]));

  const entries = ACADEMIC_CERTIFICATE_TYPES.map((certType) => {
    const evaluation: AcademicEligibilityEvaluation = evaluateAcademicEligibility({
      certificateType: certType,
      records: academicData.records,
      policy: params.policy,
    });
    const issued = certByType.get(certType) || null;

    return {
      certificateType: certType,
      titleAr: CERTIFICATE_TYPE_META[certType].titleAr,
      titleEn: CERTIFICATE_TYPE_META[certType].titleEn,
      evaluation,
      certificate: issued
        ? {
            id: issued.id,
            certificateNumber: issued.certificateNumber,
            verificationToken: issued.verificationToken,
            verificationPath: buildPublicVerificationPath(issued.certificateNumber),
            status: issued.status as 'issued' | 'revoked',
            printedArabicName: issued.printedArabicName,
            printedEnglishName: issued.printedEnglishName,
            studentCodeSnapshot: issued.studentCodeSnapshot,
            gradeName: issued.gradeName,
            academicYear: issued.academicYear,
            overallAveragePct: issued.overallAveragePct,
            lessonCompletionPct: issued.lessonCompletionPct,
            policyVersion: issued.policyVersion,
            templateVersion: issued.templateVersion,
            pdfSizeBytes: issued.pdfSizeBytes,
            issuedAt: issued.issuedAt.toISOString(),
            revokedAt: issued.revokedAt ? issued.revokedAt.toISOString() : null,
            revocationReason: issued.revocationReason || null,
          }
        : null,
    };
  });

  return {
    student: academicData.student,
    gradeLevelId: academicData.gradeLevelId,
    gradeName: academicData.gradeName,
    academicYear: params.academicYear,
    entries,
  };
}

/**
 * Allocates a globally unique certificate number and records it in the permanent
 * append-only ledger so no number can ever be reused, even after revocation.
 */
async function allocateUniqueCertificateNumber(params: {
  studentId: number;
  academicYear: string;
  certificateType: AcademicCertificateType;
}): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const countRow = await db
      .select({ cnt: sql<number>`coalesce(max(${certificateNumberLedger.id}), 0)` })
      .from(certificateNumberLedger);
    const nextSeq = Number(countRow[0]?.cnt || 0) + 1 + attempt;
    const entropy = crypto.randomBytes(3).toString('hex');
    const candidate = formatUniqueCertificateNumber({
      academicYear: params.academicYear,
      certificateType: params.certificateType,
      sequenceNumber: nextSeq,
      entropyHex: entropy,
    });

    try {
      await db.insert(certificateNumberLedger).values({
        certificateNumber: candidate,
        studentId: params.studentId,
        academicYear: params.academicYear,
        certificateType: params.certificateType,
      });
      return candidate;
    } catch (err: unknown) {
      const code = (err as { code?: string; cause?: { code?: string } })?.code ||
        (err as { cause?: { code?: string } })?.cause?.code;
      if (code === '23505') {
        continue; // Unique violation -> retry with fresh sequence/entropy
      }
      throw err;
    }
  }
  throw new Error('تعذر توليد رقم شهادة فريد حالياً. يرجى إعادة المحاولة.');
}

export async function approveAndIssueCertificate(params: {
  studentId: number;
  academicYear: string;
  certificateType: AcademicCertificateType;
  adminUserId: number;
  approvedNote?: string;
  baseOrigin: string;
}) {
  const policy = await ensureActiveCertificatePolicy();

  // 1. Check student exists & has confirmed bilingual name
  const studentRows = await db
    .select()
    .from(studentProfiles)
    .where(eq(studentProfiles.id, params.studentId))
    .limit(1);
  const student = studentRows[0];
  if (!student) {
    return { ok: false as const, status: 404, error: 'ملف الطالب غير موجود.' };
  }

  const nameRows = await db
    .select()
    .from(studentCertificateNameConfirmations)
    .where(eq(studentCertificateNameConfirmations.studentId, params.studentId))
    .limit(1);
  const nameConf = nameRows[0];
  if (!nameConf || !nameConf.isConfirmed) {
    return {
      ok: false as const,
      status: 400,
      error:
        'لا يمكن إصدار الشهادة قبل مراجعة الطالب لاسمه الكامل بالعربية والإنجليزية واعتماده نهائياً من صفحة «شهاداتي».',
    };
  }

  // 2. Prevent duplicate issuance for (studentId, academicYear, certificateType)
  const existing = await db
    .select({ id: academicCertificates.id, certificateNumber: academicCertificates.certificateNumber, status: academicCertificates.status })
    .from(academicCertificates)
    .where(
      and(
        eq(academicCertificates.studentId, params.studentId),
        eq(academicCertificates.academicYear, params.academicYear),
        eq(academicCertificates.certificateType, params.certificateType)
      )
    )
    .limit(1);

  if (existing[0]) {
    return {
      ok: false as const,
      status: 409,
      error: `تم إصدار هذه الشهادة مسبقاً برقم (${existing[0].certificateNumber}). يمنع إصدار شهادات مكررة لنفس الطالب والفترة.`,
    };
  }

  // 3. Evaluate real academic eligibility against active policy
  const academicData = await getStudentAcademicRecordInputs(params.studentId);
  if (!academicData) {
    return { ok: false as const, status: 404, error: 'تعذر قراءة السجل الأكاديمي للطالب.' };
  }

  const evaluation = evaluateAcademicEligibility({
    certificateType: params.certificateType,
    records: academicData.records,
    policy,
  });

  if (evaluation.status !== 'eligible') {
    const reasons = [...evaluation.missingRequirements, ...evaluation.failedRequirements];
    return {
      ok: false as const,
      status: 400,
      error:
        reasons[0] ||
        'الطالب غير مستوفٍ لشروط الأهلية الأكاديمية المطلوبة لإصدار هذه الشهادة.',
      evaluation,
    };
  }

  const overallAvg = evaluation.overallAveragePct ?? 0;
  const lessonComp = evaluation.lessonCompletionPct ?? 0;

  // 4. Allocate globally unique certificate number & verification token
  const certificateNumber = await allocateUniqueCertificateNumber({
    studentId: params.studentId,
    academicYear: params.academicYear,
    certificateType: params.certificateType,
  });
  const verificationToken = crypto.randomBytes(18).toString('base64url');
  const verificationUrl = buildPublicVerificationUrl(params.baseOrigin, certificateNumber);
  const studentCode = formatStudentCode(student.id);
  const issuedAt = new Date();

  // 5. Generate real high-quality Arabic/RTL PDF with embedded QR code
  const pdfResult = await generateMasterCertificatePdf({
    certificateNumber,
    studentCode,
    arabicFullName: nameConf.arabicFullName,
    englishFullName: nameConf.englishFullName,
    gradeName: academicData.gradeName,
    academicYear: params.academicYear,
    certificateType: params.certificateType,
    overallAveragePct: overallAvg,
    lessonCompletionPct: lessonComp,
    issuedAt,
    policyVersion: policy.version,
    templateVersion: policy.activeTemplateVersion,
    verificationUrl,
  });

  // 6. Save and verify immutable PDF in persistent storage
  const safeYear = params.academicYear.replace(/[^0-9-]/g, '');
  const pdfStorageKey = `cert_${safeYear}_${certificateNumber}.pdf`;
  const stored = await savePersistentFile({
    storageKey: pdfStorageKey,
    buffer: pdfResult.buffer,
    mimeType: 'application/pdf',
    requirePdfHeader: true,
  });

  // 7. Commit immutable certificate record in PostgreSQL (rollback blob on DB error)
  try {
    const insertedRows = await db
      .insert(academicCertificates)
      .values({
        certificateNumber,
        verificationToken,
        studentId: params.studentId,
        gradeLevelId: academicData.gradeLevelId,
        gradeName: academicData.gradeName,
        academicYear: params.academicYear,
        certificateType: params.certificateType,
        status: 'issued',
        printedArabicName: nameConf.arabicFullName,
        printedEnglishName: nameConf.englishFullName,
        studentCodeSnapshot: studentCode,
        overallAveragePct: overallAvg,
        lessonCompletionPct: lessonComp,
        coreSubjectsSummaryJson: evaluation.subjects.map((s) => ({
          subjectId: s.subjectId,
          title: s.title,
          termNumber: s.termNumber,
          scorePct: s.scorePct,
          passed: s.passed,
          isCore: s.isCore,
        })),
        eligibilitySnapshotJson: {
          lessonCompletionPct: evaluation.lessonCompletionPct,
          completedLessons: evaluation.completedLessons,
          totalPublishedLessons: evaluation.totalPublishedLessons,
          overallAveragePct: evaluation.overallAveragePct,
          gradedAssessmentsCount: evaluation.gradedAssessmentsCount,
          mandatoryAssessmentsCount: evaluation.mandatoryAssessmentsCount,
          completedMandatoryAssessmentsCount: evaluation.completedMandatoryAssessmentsCount,
          coreSubjectsPassedCount: evaluation.coreSubjectsPassedCount,
          coreSubjectsTotalCount: evaluation.coreSubjectsTotalCount,
          semester1AveragePct: evaluation.semester1Summary?.overallAveragePct ?? null,
          semester2AveragePct: evaluation.semester2Summary?.overallAveragePct ?? null,
          semester1CompletionPct: evaluation.semester1Summary?.lessonCompletionPct ?? null,
          semester2CompletionPct: evaluation.semester2Summary?.lessonCompletionPct ?? null,
        },
        policyId: policy.id,
        policyVersion: policy.version,
        templateVersion: policy.activeTemplateVersion,
        pdfStorageKey,
        pdfStorageProvider: stored.storageProvider,
        pdfSha256: stored.sha256,
        pdfSizeBytes: stored.sizeBytes,
        issuedAt,
        approvedByAdminId: params.adminUserId,
        approvedNote: String(params.approvedNote || '').trim(),
      })
      .returning();

    const created = insertedRows[0];

    // Notify student cleanly
    await db
      .insert(notifications)
      .values({
        userId: student.userId,
        studentId: student.id,
        title: `صدرت ${CERTIFICATE_TYPE_META[params.certificateType].titleAr}`,
        body: `تهانينا! تم اعتماد وإصدار شهادتك للعام الدراسي ${params.academicYear} برقم ${certificateNumber}. يمكنك عرضها وتحميل ملف PDF من صفحة «شهاداتي».`,
        type: 'system',
        dedupeKey: `academic_cert_${created.id}`,
        targetNav: 'certificates',
        targetEntityId: created.id,
      })
      .onConflictDoNothing();

    await writeAuditLog({
      actorUserId: params.adminUserId,
      actorRole: 'admin',
      action: 'certificate_issued',
      entityType: 'academic_certificate',
      entityId: String(created.id),
      details: {
        certificateNumber,
        studentId: params.studentId,
        academicYear: params.academicYear,
        certificateType: params.certificateType,
        policyVersion: policy.version,
        templateVersion: policy.activeTemplateVersion,
        overallAveragePct: overallAvg,
        lessonCompletionPct: lessonComp,
        pdfSha256: stored.sha256,
      },
    });

    return {
      ok: true as const,
      certificate: {
        ...created,
        verificationPath: buildPublicVerificationPath(created.certificateNumber),
        verificationUrl,
      },
    };
  } catch (dbErr) {
    await deletePersistentFile(pdfStorageKey).catch(() => undefined);
    throw dbErr;
  }
}
