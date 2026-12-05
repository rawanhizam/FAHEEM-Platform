export type AcademicCertificateType = 'semester_1' | 'semester_2' | 'annual';

export type EligibilityStatus = 'eligible' | 'pending_completion' | 'not_eligible';

export type CertificateRecordStatus = 'issued' | 'revoked';

export const ACADEMIC_CERTIFICATE_TYPES: AcademicCertificateType[] = [
  'semester_1',
  'semester_2',
  'annual',
];

export const OFFICIAL_PLATFORM_VERIFICATION_AR =
  'شهادة رقمية موثّقة وصادرة من سجلات منصة فَهيم التعليمية (FAHEEM AI).';

export const OFFICIAL_PLATFORM_VERIFICATION_EN =
  'Digitally verified certificate issued from FAHEEM AI platform academic records.';

export const GOVERNMENT_ACCREDITATION_NOTICE_AR =
  'تنويه رسمي: التحقق الرقمي خاص بمنصة فَهيم التعليمية (FAHEEM AI) فقط. الاعتماد الرسمي من وزارة التعليم غير متاح حالياً.';

export const GOVERNMENT_ACCREDITATION_NOTICE_EN =
  'Official Notice: Verification confirms FAHEEM AI platform issuance only. Ministry of Education accreditation is currently unavailable.';

export interface CertificateTypeMeta {
  type: AcademicCertificateType;
  titleAr: string;
  titleEn: string;
  shortLabelAr: string;
  termFilter: 1 | 2 | 'all';
}

export const CERTIFICATE_TYPE_META: Record<AcademicCertificateType, CertificateTypeMeta> = {
  semester_1: {
    type: 'semester_1',
    titleAr: 'شهادة إتمام الفصل الدراسي الأول',
    titleEn: 'First Semester Completion Certificate',
    shortLabelAr: 'الفصل الدراسي الأول',
    termFilter: 1,
  },
  semester_2: {
    type: 'semester_2',
    titleAr: 'شهادة إتمام الفصل الدراسي الثاني',
    titleEn: 'Second Semester Completion Certificate',
    shortLabelAr: 'الفصل الدراسي الثاني',
    termFilter: 2,
  },
  annual: {
    type: 'annual',
    titleAr: 'شهادة إتمام العام الدراسي الكامل',
    titleEn: 'Full Academic Year Completion Certificate',
    shortLabelAr: 'العام الدراسي الكامل',
    termFilter: 'all',
  },
};

export interface CertificatePolicyConfig {
  id?: number;
  version: number;
  minLessonCompletionPct: number;
  minOverallAveragePct: number;
  minCoreSubjectPct: number;
  requireMandatoryAssessments: boolean;
  coreSubjectKeywords: string[];
  activeTemplateVersion: string;
  currentAcademicYear: string;
}

export const DEFAULT_CERTIFICATE_POLICY: CertificatePolicyConfig = {
  version: 1,
  minLessonCompletionPct: 80,
  minOverallAveragePct: 60,
  minCoreSubjectPct: 50,
  requireMandatoryAssessments: true,
  coreSubjectKeywords: [
    'القرآن',
    'الإسلامية',
    'العربية',
    'لغتي',
    'الرياضيات',
    'العلوم',
    'الإنجليزي',
    'الفيزياء',
    'الكيمياء',
    'الأحياء',
  ],
  activeTemplateVersion: 'FAHEEM-CERT-V1',
  currentAcademicYear: '2025-2026',
};

export interface SubjectAcademicRecordInput {
  subjectId: number;
  title: string;
  termNumber: number | null; // 1 | 2 | null
  publishedLessonsCount: number;
  completedLessonsCount: number;
  mandatoryAssessmentsCount: number;
  completedMandatoryAssessmentsCount: number;
  /** Best graded percentage across assessments in this subject, or null if no graded attempts exist. */
  bestAveragePct: number | null;
  gradedAssessmentsCount: number;
  /** Optional explicit override; otherwise determined from policy coreSubjectKeywords. */
  isCoreOverride?: boolean;
}

export interface EvaluatedSubjectSummary {
  subjectId: number;
  title: string;
  termNumber: number | null;
  isCore: boolean;
  publishedLessonsCount: number;
  completedLessonsCount: number;
  lessonCompletionPct: number | null;
  mandatoryAssessmentsCount: number;
  completedMandatoryAssessmentsCount: number;
  scorePct: number | null;
  passed: boolean;
}

export interface TermEligibilityBreakdown {
  hasPublishedCurriculum: boolean;
  lessonCompletionPct: number | null;
  completedLessons: number;
  totalPublishedLessons: number;
  overallAveragePct: number | null;
  gradedAssessmentsCount: number;
  mandatoryAssessmentsCount: number;
  completedMandatoryAssessmentsCount: number;
  coreSubjectsTotalCount: number;
  coreSubjectsPassedCount: number;
  missingCoreSubjectsCount: number;
  failedCoreSubjectsCount: number;
}

export interface AcademicEligibilityEvaluation {
  certificateType: AcademicCertificateType;
  status: EligibilityStatus;
  policyVersion: number;
  lessonCompletionPct: number | null;
  completedLessons: number;
  totalPublishedLessons: number;
  overallAveragePct: number | null;
  gradedAssessmentsCount: number;
  mandatoryAssessmentsCount: number;
  completedMandatoryAssessmentsCount: number;
  coreSubjectsPassedCount: number;
  coreSubjectsTotalCount: number;
  semester1Summary?: TermEligibilityBreakdown;
  semester2Summary?: TermEligibilityBreakdown;
  subjects: EvaluatedSubjectSummary[];
  missingRequirements: string[];
  failedRequirements: string[];
}

export function isCoreSubjectTitle(title: string, keywords: string[]): boolean {
  const normalized = title.trim().toLowerCase();
  if (!normalized) return false;
  return keywords.some((kw) => {
    const cleanKw = kw.trim().toLowerCase();
    return cleanKw.length > 0 && normalized.includes(cleanKw);
  });
}

function evaluateSubjectsSlice(
  slice: SubjectAcademicRecordInput[],
  policy: CertificatePolicyConfig,
  labelPrefix = ''
): {
  summary: TermEligibilityBreakdown;
  evaluatedSubjects: EvaluatedSubjectSummary[];
  missing: string[];
  failed: string[];
} {
  const prefix = labelPrefix ? `${labelPrefix}: ` : '';
  const missing: string[] = [];
  const failed: string[] = [];

  if (slice.length === 0) {
    missing.push(`${prefix}لا توجد مواد دراسية منشورة ومعتمدة في هذا النطاق بعد.`);
    return {
      summary: {
        hasPublishedCurriculum: false,
        lessonCompletionPct: null,
        completedLessons: 0,
        totalPublishedLessons: 0,
        overallAveragePct: null,
        gradedAssessmentsCount: 0,
        mandatoryAssessmentsCount: 0,
        completedMandatoryAssessmentsCount: 0,
        coreSubjectsTotalCount: 0,
        coreSubjectsPassedCount: 0,
        missingCoreSubjectsCount: 0,
        failedCoreSubjectsCount: 0,
      },
      evaluatedSubjects: [],
      missing,
      failed,
    };
  }

  let totalPublishedLessons = 0;
  let completedLessons = 0;
  let mandatoryAssessmentsCount = 0;
  let completedMandatoryAssessmentsCount = 0;
  let gradedAssessmentsCount = 0;

  const subjectScores: number[] = [];
  const evaluatedSubjects: EvaluatedSubjectSummary[] = [];

  let coreSubjectsTotalCount = 0;
  let coreSubjectsPassedCount = 0;
  let missingCoreSubjectsCount = 0;
  let failedCoreSubjectsCount = 0;

  for (const subj of slice) {
    const isCore =
      typeof subj.isCoreOverride === 'boolean'
        ? subj.isCoreOverride
        : isCoreSubjectTitle(subj.title, policy.coreSubjectKeywords);

    totalPublishedLessons += Math.max(0, subj.publishedLessonsCount);
    completedLessons += Math.min(
      Math.max(0, subj.completedLessonsCount),
      Math.max(0, subj.publishedLessonsCount)
    );
    mandatoryAssessmentsCount += Math.max(0, subj.mandatoryAssessmentsCount);
    completedMandatoryAssessmentsCount += Math.min(
      Math.max(0, subj.completedMandatoryAssessmentsCount),
      Math.max(0, subj.mandatoryAssessmentsCount)
    );
    gradedAssessmentsCount += Math.max(0, subj.gradedAssessmentsCount);

    const subjLessonPct =
      subj.publishedLessonsCount > 0
        ? Math.round((Math.min(subj.completedLessonsCount, subj.publishedLessonsCount) / subj.publishedLessonsCount) * 100)
        : null;

    const validScore =
      typeof subj.bestAveragePct === 'number' && Number.isFinite(subj.bestAveragePct)
        ? Math.max(0, Math.min(100, Math.round(subj.bestAveragePct)))
        : null;

    if (validScore !== null) {
      subjectScores.push(validScore);
    }

    let passed = false;
    if (isCore) {
      coreSubjectsTotalCount += 1;
      if (validScore === null) {
        missingCoreSubjectsCount += 1;
        missing.push(`${prefix}لم تُسجَّل درجة تقييم للمادة الأساسية «${subj.title}» بعد.`);
      } else if (validScore < policy.minCoreSubjectPct) {
        failedCoreSubjectsCount += 1;
        failed.push(
          `${prefix}الدرجة في المادة الأساسية «${subj.title}» (${validScore}%) أقل من الحد الأدنى المطلوب (${policy.minCoreSubjectPct}%).`
        );
      } else {
        coreSubjectsPassedCount += 1;
        passed = true;
      }
    } else {
      passed = validScore !== null ? validScore >= policy.minCoreSubjectPct : false;
    }

    evaluatedSubjects.push({
      subjectId: subj.subjectId,
      title: subj.title,
      termNumber: subj.termNumber,
      isCore,
      publishedLessonsCount: subj.publishedLessonsCount,
      completedLessonsCount: subj.completedLessonsCount,
      lessonCompletionPct: subjLessonPct,
      mandatoryAssessmentsCount: subj.mandatoryAssessmentsCount,
      completedMandatoryAssessmentsCount: subj.completedMandatoryAssessmentsCount,
      scorePct: validScore,
      passed,
    });
  }

  // Never fabricate 0% if no published lessons exist
  const lessonCompletionPct =
    totalPublishedLessons > 0 ? Math.round((completedLessons / totalPublishedLessons) * 100) : null;

  // Never fabricate 0% if no graded assessments exist
  const overallAveragePct =
    subjectScores.length > 0
      ? Math.round(subjectScores.reduce((acc, v) => acc + v, 0) / subjectScores.length)
      : null;

  if (totalPublishedLessons === 0) {
    missing.push(`${prefix}لا توجد دروس منشورة مكتملة لاحتساب نسبة الإنجاز بعد.`);
  } else if (lessonCompletionPct !== null && lessonCompletionPct < policy.minLessonCompletionPct) {
    missing.push(
      `${prefix}نسبة إتمام الدروس الحالية ${lessonCompletionPct}% (المطلوب ${policy.minLessonCompletionPct}% على الأقل).`
    );
  }

  if (policy.requireMandatoryAssessments) {
    if (mandatoryAssessmentsCount === 0) {
      missing.push(`${prefix}لم تُعتمد اختبارات أو واجبات إلزامية في هذا النطاق بعد.`);
    } else if (completedMandatoryAssessmentsCount < mandatoryAssessmentsCount) {
      const remaining = mandatoryAssessmentsCount - completedMandatoryAssessmentsCount;
      missing.push(
        `${prefix}متبقٍ ${remaining} من الاختبارات والواجبات الإلزامية غير المكتملة (${completedMandatoryAssessmentsCount}/${mandatoryAssessmentsCount}).`
      );
    }
  }

  if (overallAveragePct === null) {
    missing.push(`${prefix}لم تُسجَّل نتائج تقييمية معتمدة لحساب المعدل العام بعد.`);
  } else if (overallAveragePct < policy.minOverallAveragePct) {
    failed.push(
      `${prefix}المعدل العام الحالي ${overallAveragePct}% أقل من الحد الأدنى المطلوب (${policy.minOverallAveragePct}%).`
    );
  }

  return {
    summary: {
      hasPublishedCurriculum: totalPublishedLessons > 0 || mandatoryAssessmentsCount > 0,
      lessonCompletionPct,
      completedLessons,
      totalPublishedLessons,
      overallAveragePct,
      gradedAssessmentsCount,
      mandatoryAssessmentsCount,
      completedMandatoryAssessmentsCount,
      coreSubjectsTotalCount,
      coreSubjectsPassedCount,
      missingCoreSubjectsCount,
      failedCoreSubjectsCount,
    },
    evaluatedSubjects,
    missing,
    failed,
  };
}

export function evaluateAcademicEligibility(params: {
  certificateType: AcademicCertificateType;
  records: SubjectAcademicRecordInput[];
  policy: CertificatePolicyConfig;
}): AcademicEligibilityEvaluation {
  const { certificateType, records, policy } = params;

  if (certificateType === 'semester_1' || certificateType === 'semester_2') {
    const termNum = certificateType === 'semester_1' ? 1 : 2;
    const termRecords = records.filter((r) => r.termNumber === termNum);
    const evaluated = evaluateSubjectsSlice(termRecords, policy);

    let status: EligibilityStatus;
    if (evaluated.missing.length === 0 && evaluated.failed.length === 0) {
      status = 'eligible';
    } else if (evaluated.missing.length > 0) {
      // Incomplete requirements or missing data -> pending_completion (unless all mandatory exams & lessons are done and grade failed)
      status = 'pending_completion';
    } else {
      status = 'not_eligible';
    }

    return {
      certificateType,
      status,
      policyVersion: policy.version,
      lessonCompletionPct: evaluated.summary.lessonCompletionPct,
      completedLessons: evaluated.summary.completedLessons,
      totalPublishedLessons: evaluated.summary.totalPublishedLessons,
      overallAveragePct: evaluated.summary.overallAveragePct,
      gradedAssessmentsCount: evaluated.summary.gradedAssessmentsCount,
      mandatoryAssessmentsCount: evaluated.summary.mandatoryAssessmentsCount,
      completedMandatoryAssessmentsCount: evaluated.summary.completedMandatoryAssessmentsCount,
      coreSubjectsPassedCount: evaluated.summary.coreSubjectsPassedCount,
      coreSubjectsTotalCount: evaluated.summary.coreSubjectsTotalCount,
      subjects: evaluated.evaluatedSubjects,
      missingRequirements: evaluated.missing,
      failedRequirements: evaluated.failed,
    };
  }

  // Annual certificate: evaluate BOTH Semester 1 AND Semester 2 + full academic year combined!
  const term1Records = records.filter((r) => r.termNumber === 1);
  const term2Records = records.filter((r) => r.termNumber === 2);

  const t1 = evaluateSubjectsSlice(term1Records, policy, 'الفصل الأول');
  const t2 = evaluateSubjectsSlice(term2Records, policy, 'الفصل الثاني');
  const combined = evaluateSubjectsSlice(records, policy, 'إجمالي العام');

  const missing = [...t1.missing, ...t2.missing];
  const failed = [...t1.failed, ...t2.failed];

  // Also include combined year average/completion checks if not already flagged
  if (
    combined.summary.overallAveragePct !== null &&
    combined.summary.overallAveragePct < policy.minOverallAveragePct
  ) {
    const annualAvgMsg = `المعدل التراكمي للعام الدراسي الكامل (${combined.summary.overallAveragePct}%) أقل من الحد الأدنى المطلوب (${policy.minOverallAveragePct}%).`;
    if (!failed.includes(annualAvgMsg)) {
      failed.push(annualAvgMsg);
    }
  }
  if (
    combined.summary.lessonCompletionPct !== null &&
    combined.summary.lessonCompletionPct < policy.minLessonCompletionPct
  ) {
    const annualCompMsg = `نسبة إتمام دروس العام الدراسي الكامل (${combined.summary.lessonCompletionPct}%) أقل من المطلوب (${policy.minLessonCompletionPct}%).`;
    if (!missing.includes(annualCompMsg)) {
      missing.push(annualCompMsg);
    }
  }

  let status: EligibilityStatus;
  if (missing.length === 0 && failed.length === 0) {
    status = 'eligible';
  } else if (missing.length > 0) {
    status = 'pending_completion';
  } else {
    status = 'not_eligible';
  }

  return {
    certificateType: 'annual',
    status,
    policyVersion: policy.version,
    lessonCompletionPct: combined.summary.lessonCompletionPct,
    completedLessons: combined.summary.completedLessons,
    totalPublishedLessons: combined.summary.totalPublishedLessons,
    overallAveragePct: combined.summary.overallAveragePct,
    gradedAssessmentsCount: combined.summary.gradedAssessmentsCount,
    mandatoryAssessmentsCount: combined.summary.mandatoryAssessmentsCount,
    completedMandatoryAssessmentsCount: combined.summary.completedMandatoryAssessmentsCount,
    coreSubjectsPassedCount: combined.summary.coreSubjectsPassedCount,
    coreSubjectsTotalCount: combined.summary.coreSubjectsTotalCount,
    semester1Summary: t1.summary,
    semester2Summary: t2.summary,
    subjects: combined.evaluatedSubjects,
    missingRequirements: missing,
    failedRequirements: failed,
  };
}

// ---------------------------------------------------------------------------
// Student Name Confirmation Rules (1 pre-confirmation correction; locked after confirm)
// ---------------------------------------------------------------------------

export interface ExistingNameConfirmationState {
  arabicFullName: string;
  englishFullName: string;
  correctionCount: number;
  isConfirmed: boolean;
}

export interface NameConfirmationActionInput {
  action: 'save' | 'confirm' | 'request_correction';
  arabicFullName: string;
  englishFullName: string;
  correctionReason?: string;
}

export interface NameConfirmationValidationResult {
  ok: boolean;
  error?: string;
  errorCode?:
    | 'INVALID_ARABIC_NAME'
    | 'INVALID_ENGLISH_NAME'
    | 'CORRECTION_LIMIT_REACHED'
    | 'ALREADY_CONFIRMED'
    | 'MISSING_REASON';
  normalizedArabic?: string;
  normalizedEnglish?: string;
  nextCorrectionCount?: number;
  willBeConfirmed?: boolean;
}

const ARABIC_NAME_REGEX = /^[\u0600-\u06FF\s\u0640\-']+$/;
const ENGLISH_NAME_REGEX = /^[A-Za-z\s\-'.]+$/;

export function normalizeFullName(raw: string): string {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateBilingualStudentNames(
  arabicRaw: string,
  englishRaw: string
): { ok: true; arabic: string; english: string } | { ok: false; error: string; code: 'INVALID_ARABIC_NAME' | 'INVALID_ENGLISH_NAME' } {
  const arabic = normalizeFullName(arabicRaw);
  const english = normalizeFullName(englishRaw);

  const arabicParts = arabic.split(' ').filter((p) => p.length >= 2);
  if (arabic.length < 5 || arabicParts.length < 2 || !ARABIC_NAME_REGEX.test(arabic)) {
    return {
      ok: false,
      code: 'INVALID_ARABIC_NAME',
      error: 'يرجى إدخال الاسم الكامل باللغة العربية بشكل صحيح (اسمان على الأقل بحروف عربية فقط).',
    };
  }

  const englishParts = english.split(' ').filter((p) => p.length >= 2);
  if (english.length < 5 || englishParts.length < 2 || !ENGLISH_NAME_REGEX.test(english)) {
    return {
      ok: false,
      code: 'INVALID_ENGLISH_NAME',
      error: 'يرجى إدخال الاسم الكامل باللغة الإنجليزية بشكل صحيح (اسمان على الأقل بحروف إنجليزية فقط).',
    };
  }

  return { ok: true, arabic, english };
}

export function validateNameConfirmationAction(
  existing: ExistingNameConfirmationState | null,
  input: NameConfirmationActionInput
): NameConfirmationValidationResult {
  const nameCheck = validateBilingualStudentNames(input.arabicFullName, input.englishFullName);
  if (!nameCheck.ok) {
    return { ok: false, error: nameCheck.error, errorCode: nameCheck.code };
  }

  if (input.action === 'request_correction') {
    if (!existing || !existing.isConfirmed) {
      return {
        ok: false,
        errorCode: 'ALREADY_CONFIRMED',
        error: 'يمكنك تعديل الاسم مباشرة قبل الاعتماد النهائي دون الحاجة لطلب إداري.',
      };
    }
    const reason = String(input.correctionReason || '').trim();
    if (reason.length < 5) {
      return {
        ok: false,
        errorCode: 'MISSING_REASON',
        error: 'يرجى كتابة سبب طلب تصحيح الاسم بوضوح (5 أحرف على الأقل).',
      };
    }
    return {
      ok: true,
      normalizedArabic: nameCheck.arabic,
      normalizedEnglish: nameCheck.english,
      nextCorrectionCount: existing.correctionCount,
      willBeConfirmed: true,
    };
  }

  // Direct save or confirm is strictly forbidden once confirmed!
  if (existing && existing.isConfirmed) {
    return {
      ok: false,
      errorCode: 'ALREADY_CONFIRMED',
      error: 'تم اعتماد الاسم نهائياً ولا يمكن تعديله مباشرة. يمكنك رفع طلب تصحيح لمراجعته واعتماده من مسؤول المنصة.',
    };
  }

  // First-time record creation
  if (!existing) {
    return {
      ok: true,
      normalizedArabic: nameCheck.arabic,
      normalizedEnglish: nameCheck.english,
      nextCorrectionCount: 0,
      willBeConfirmed: input.action === 'confirm',
    };
  }

  const changed =
    normalizeFullName(existing.arabicFullName) !== nameCheck.arabic ||
    normalizeFullName(existing.englishFullName).toLowerCase() !== nameCheck.english.toLowerCase();

  if (changed && existing.correctionCount >= 1) {
    return {
      ok: false,
      errorCode: 'CORRECTION_LIMIT_REACHED',
      error: 'تم استنفاد فرصة التصحيح الواحدة المتاحة قبل الاعتماد. يمكنك اعتماد الاسم الحالي أو التواصل مع مسؤول المنصة لتصحيحه.',
    };
  }

  return {
    ok: true,
    normalizedArabic: nameCheck.arabic,
    normalizedEnglish: nameCheck.english,
    nextCorrectionCount: changed ? existing.correctionCount + 1 : existing.correctionCount,
    willBeConfirmed: input.action === 'confirm',
  };
}

// ---------------------------------------------------------------------------
// Globally Unique Certificate Number & Public Verification URL Helpers
// ---------------------------------------------------------------------------

export function formatUniqueCertificateNumber(params: {
  academicYear: string;
  certificateType: AcademicCertificateType;
  sequenceNumber: number;
  entropyHex: string;
}): string {
  const yearCompact = params.academicYear.replace(/[^0-9]/g, '').slice(-4) || '2026';
  const typeCode =
    params.certificateType === 'semester_1'
      ? 'S1'
      : params.certificateType === 'semester_2'
        ? 'S2'
        : 'YR';
  const seqPadded = String(Math.max(1, Math.trunc(params.sequenceNumber))).padStart(6, '0');
  const suffix = params.entropyHex.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4).padEnd(4, 'X');
  return `FHM-${yearCompact}-${typeCode}-${seqPadded}-${suffix}`;
}

export function buildPublicVerificationPath(certificateNumber: string): string {
  return `/verify/${encodeURIComponent(certificateNumber.trim())}`;
}

export function buildPublicVerificationUrl(baseOrigin: string, certificateNumber: string): string {
  const cleanOrigin = baseOrigin.replace(/\/+$/, '');
  return `${cleanOrigin}${buildPublicVerificationPath(certificateNumber)}`;
}

export function formatStudentCode(studentId: number): string {
  return `FHM-ST-${String(Math.max(1, Math.trunc(studentId))).padStart(5, '0')}`;
}

export function validatePolicyConfigInput(input: {
  minLessonCompletionPct: unknown;
  minOverallAveragePct: unknown;
  minCoreSubjectPct: unknown;
  requireMandatoryAssessments: unknown;
  coreSubjectKeywords?: unknown;
  currentAcademicYear?: unknown;
  activeTemplateVersion?: unknown;
}): { ok: true; value: Omit<CertificatePolicyConfig, 'id' | 'version'> } | { ok: false; error: string } {
  const minLesson = Number(input.minLessonCompletionPct);
  const minOverall = Number(input.minOverallAveragePct);
  const minCore = Number(input.minCoreSubjectPct);

  if (!Number.isFinite(minLesson) || minLesson < 0 || minLesson > 100) {
    return { ok: false, error: 'نسبة إتمام الدروس يجب أن تكون بين 0 و 100.' };
  }
  if (!Number.isFinite(minOverall) || minOverall < 0 || minOverall > 100) {
    return { ok: false, error: 'الحد الأدنى للمعدل العام يجب أن يكون بين 0 و 100.' };
  }
  if (!Number.isFinite(minCore) || minCore < 0 || minCore > 100) {
    return { ok: false, error: 'الحد الأدنى للمواد الأساسية يجب أن يكون بين 0 و 100.' };
  }

  const academicYear = String(input.currentAcademicYear || DEFAULT_CERTIFICATE_POLICY.currentAcademicYear).trim();
  if (!/^\d{4}-\d{4}$/.test(academicYear)) {
    return { ok: false, error: 'صيغة العام الدراسي يجب أن تكون مثل 2025-2026.' };
  }

  const templateVersion = String(
    input.activeTemplateVersion || DEFAULT_CERTIFICATE_POLICY.activeTemplateVersion
  ).trim();
  if (!templateVersion || templateVersion.length > 40) {
    return { ok: false, error: 'إصدار القالب غير صالح.' };
  }

  const rawKeywords = Array.isArray(input.coreSubjectKeywords)
    ? input.coreSubjectKeywords.map((k) => String(k || '').trim()).filter(Boolean)
    : DEFAULT_CERTIFICATE_POLICY.coreSubjectKeywords;

  return {
    ok: true,
    value: {
      minLessonCompletionPct: Math.round(minLesson),
      minOverallAveragePct: Math.round(minOverall),
      minCoreSubjectPct: Math.round(minCore),
      requireMandatoryAssessments: Boolean(input.requireMandatoryAssessments),
      coreSubjectKeywords:
        rawKeywords.length > 0 ? rawKeywords : DEFAULT_CERTIFICATE_POLICY.coreSubjectKeywords,
      activeTemplateVersion: templateVersion,
      currentAcademicYear: academicYear,
    },
  };
}
