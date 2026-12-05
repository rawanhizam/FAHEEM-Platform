import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CERTIFICATE_POLICY,
  buildPublicVerificationUrl,
  evaluateAcademicEligibility,
  formatUniqueCertificateNumber,
  validateNameConfirmationAction,
  validatePolicyConfigInput,
  type SubjectAcademicRecordInput,
} from './certificates.ts';

test('evaluateAcademicEligibility never treats missing academic data as zero and returns pending_completion', () => {
  const result = evaluateAcademicEligibility({
    certificateType: 'semester_1',
    records: [
      {
        subjectId: 1,
        title: 'الرياضيات',
        termNumber: 1,
        publishedLessonsCount: 5,
        completedLessonsCount: 5,
        mandatoryAssessmentsCount: 2,
        completedMandatoryAssessmentsCount: 0,
        bestAveragePct: null,
        gradedAssessmentsCount: 0,
      },
    ],
    policy: DEFAULT_CERTIFICATE_POLICY,
  });

  assert.equal(result.status, 'pending_completion');
  assert.equal(result.overallAveragePct, null);
  assert.equal(result.lessonCompletionPct, 100);
  assert.ok(result.missingRequirements.length >= 2);
});

test('evaluateAcademicEligibility returns eligible when all semester thresholds and core subjects pass', () => {
  const records: SubjectAcademicRecordInput[] = [
    {
      subjectId: 1,
      title: 'الرياضيات',
      termNumber: 1,
      publishedLessonsCount: 10,
      completedLessonsCount: 9,
      mandatoryAssessmentsCount: 2,
      completedMandatoryAssessmentsCount: 2,
      bestAveragePct: 85,
      gradedAssessmentsCount: 2,
    },
    {
      subjectId: 2,
      title: 'اللغة العربية',
      termNumber: 1,
      publishedLessonsCount: 10,
      completedLessonsCount: 8,
      mandatoryAssessmentsCount: 1,
      completedMandatoryAssessmentsCount: 1,
      bestAveragePct: 75,
      gradedAssessmentsCount: 1,
    },
  ];

  const result = evaluateAcademicEligibility({
    certificateType: 'semester_1',
    records,
    policy: DEFAULT_CERTIFICATE_POLICY,
  });

  assert.equal(result.status, 'eligible');
  assert.equal(result.lessonCompletionPct, 85);
  assert.equal(result.overallAveragePct, 80);
  assert.equal(result.coreSubjectsPassedCount, 2);
  assert.equal(result.missingRequirements.length, 0);
  assert.equal(result.failedRequirements.length, 0);
});

test('evaluateAcademicEligibility returns not_eligible when all mandatory work is complete but core subject < 50% or average < 60%', () => {
  const records: SubjectAcademicRecordInput[] = [
    {
      subjectId: 1,
      title: 'الرياضيات',
      termNumber: 1,
      publishedLessonsCount: 5,
      completedLessonsCount: 5,
      mandatoryAssessmentsCount: 1,
      completedMandatoryAssessmentsCount: 1,
      bestAveragePct: 45,
      gradedAssessmentsCount: 1,
    },
    {
      subjectId: 2,
      title: 'العلوم',
      termNumber: 1,
      publishedLessonsCount: 5,
      completedLessonsCount: 5,
      mandatoryAssessmentsCount: 1,
      completedMandatoryAssessmentsCount: 1,
      bestAveragePct: 90,
      gradedAssessmentsCount: 1,
    },
  ];

  const result = evaluateAcademicEligibility({
    certificateType: 'semester_1',
    records,
    policy: DEFAULT_CERTIFICATE_POLICY,
  });

  assert.equal(result.status, 'not_eligible');
  assert.equal(result.missingRequirements.length, 0);
  assert.ok(result.failedRequirements.some((m) => m.includes('الرياضيات')));
});

test('evaluateAcademicEligibility for annual certificate requires BOTH Semester 1 and Semester 2 completion', () => {
  const sem1Only: SubjectAcademicRecordInput[] = [
    {
      subjectId: 1,
      title: 'الرياضيات',
      termNumber: 1,
      publishedLessonsCount: 5,
      completedLessonsCount: 5,
      mandatoryAssessmentsCount: 1,
      completedMandatoryAssessmentsCount: 1,
      bestAveragePct: 90,
      gradedAssessmentsCount: 1,
    },
  ];

  const pendingAnnual = evaluateAcademicEligibility({
    certificateType: 'annual',
    records: sem1Only,
    policy: DEFAULT_CERTIFICATE_POLICY,
  });
  assert.equal(pendingAnnual.status, 'pending_completion');
  assert.ok(pendingAnnual.missingRequirements.some((m) => m.includes('الفصل الثاني')));

  const fullYear: SubjectAcademicRecordInput[] = [
    ...sem1Only,
    {
      subjectId: 2,
      title: 'الرياضيات - الفصل الثاني',
      termNumber: 2,
      publishedLessonsCount: 5,
      completedLessonsCount: 5,
      mandatoryAssessmentsCount: 1,
      completedMandatoryAssessmentsCount: 1,
      bestAveragePct: 86,
      gradedAssessmentsCount: 1,
    },
  ];

  const eligibleAnnual = evaluateAcademicEligibility({
    certificateType: 'annual',
    records: fullYear,
    policy: DEFAULT_CERTIFICATE_POLICY,
  });
  assert.equal(eligibleAnnual.status, 'eligible');
  assert.equal(eligibleAnnual.overallAveragePct, 88);
  assert.equal(eligibleAnnual.semester1Summary?.overallAveragePct, 90);
  assert.equal(eligibleAnnual.semester2Summary?.overallAveragePct, 86);
});

test('validateNameConfirmationAction enforces 1 pre-confirmation correction and locks after confirmation', () => {
  // Initial save
  const step1 = validateNameConfirmationAction(null, {
    action: 'save',
    arabicFullName: 'أحمد محمد العتيبي',
    englishFullName: 'Ahmed Mohammed Alotaibi',
  });
  assert.equal(step1.ok, true);
  assert.equal(step1.nextCorrectionCount, 0);
  assert.equal(step1.willBeConfirmed, false);

  // 1st allowed pre-confirmation correction
  const step2 = validateNameConfirmationAction(
    {
      arabicFullName: 'أحمد محمد العتيبي',
      englishFullName: 'Ahmed Mohammed Alotaibi',
      correctionCount: 0,
      isConfirmed: false,
    },
    {
      action: 'save',
      arabicFullName: 'أحمد محمد عبدالله العتيبي',
      englishFullName: 'Ahmed Mohammed Abdullah Alotaibi',
    }
  );
  assert.equal(step2.ok, true);
  assert.equal(step2.nextCorrectionCount, 1);

  // 2nd pre-confirmation edit MUST be blocked
  const step3Blocked = validateNameConfirmationAction(
    {
      arabicFullName: 'أحمد محمد عبدالله العتيبي',
      englishFullName: 'Ahmed Mohammed Abdullah Alotaibi',
      correctionCount: 1,
      isConfirmed: false,
    },
    {
      action: 'save',
      arabicFullName: 'أحمد سعيد العتيبي',
      englishFullName: 'Ahmed Saeed Alotaibi',
    }
  );
  assert.equal(step3Blocked.ok, false);
  assert.equal(step3Blocked.errorCode, 'CORRECTION_LIMIT_REACHED');

  // Confirming the current unchanged name succeeds
  const step4Confirm = validateNameConfirmationAction(
    {
      arabicFullName: 'أحمد محمد عبدالله العتيبي',
      englishFullName: 'Ahmed Mohammed Abdullah Alotaibi',
      correctionCount: 1,
      isConfirmed: false,
    },
    {
      action: 'confirm',
      arabicFullName: 'أحمد محمد عبدالله العتيبي',
      englishFullName: 'Ahmed Mohammed Abdullah Alotaibi',
    }
  );
  assert.equal(step4Confirm.ok, true);
  assert.equal(step4Confirm.willBeConfirmed, true);

  // Direct edit after confirmation MUST be blocked
  const step5Locked = validateNameConfirmationAction(
    {
      arabicFullName: 'أحمد محمد عبدالله العتيبي',
      englishFullName: 'Ahmed Mohammed Abdullah Alotaibi',
      correctionCount: 1,
      isConfirmed: true,
    },
    {
      action: 'save',
      arabicFullName: 'أحمد خالد العتيبي',
      englishFullName: 'Ahmed Khalid Alotaibi',
    }
  );
  assert.equal(step5Locked.ok, false);
  assert.equal(step5Locked.errorCode, 'ALREADY_CONFIRMED');

  // Post-confirmation admin correction request succeeds when reason is provided
  const step6Request = validateNameConfirmationAction(
    {
      arabicFullName: 'أحمد محمد عبدالله العتيبي',
      englishFullName: 'Ahmed Mohammed Abdullah Alotaibi',
      correctionCount: 1,
      isConfirmed: true,
    },
    {
      action: 'request_correction',
      arabicFullName: 'أحمد خالد العتيبي',
      englishFullName: 'Ahmed Khalid Alotaibi',
      correctionReason: 'تطابق الهوية الوطنية الرسمية',
    }
  );
  assert.equal(step6Request.ok, true);
});

test('formatUniqueCertificateNumber, verification URL, and policy config validation work reliably', () => {
  const num1 = formatUniqueCertificateNumber({
    academicYear: '2025-2026',
    certificateType: 'semester_1',
    sequenceNumber: 1,
    entropyHex: 'a9f3',
  });
  const num2 = formatUniqueCertificateNumber({
    academicYear: '2025-2026',
    certificateType: 'annual',
    sequenceNumber: 2,
    entropyHex: 'b4c2',
  });
  assert.equal(num1, 'FHM-2026-S1-000001-A9F3');
  assert.equal(num2, 'FHM-2026-YR-000002-B4C2');
  assert.notEqual(num1, num2);

  const url = buildPublicVerificationUrl('https://faheem.ai/', num1);
  assert.equal(url, 'https://faheem.ai/verify/FHM-2026-S1-000001-A9F3');

  const badPolicy = validatePolicyConfigInput({
    minLessonCompletionPct: 120,
    minOverallAveragePct: 60,
    minCoreSubjectPct: 50,
    requireMandatoryAssessments: true,
  });
  assert.equal(badPolicy.ok, false);

  const goodPolicy = validatePolicyConfigInput({
    minLessonCompletionPct: 85,
    minOverallAveragePct: 65,
    minCoreSubjectPct: 55,
    requireMandatoryAssessments: true,
    currentAcademicYear: '2025-2026',
  });
  assert.equal(goodPolicy.ok, true);
});
