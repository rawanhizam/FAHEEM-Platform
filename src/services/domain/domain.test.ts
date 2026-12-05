import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeAssessmentAttempt, gradeSingleQuestion } from './grading.ts';
import { computeSessionProgress, isLessonUnlockedForStudent } from './progress.ts';
import { evaluateSessionStatus, generateSessionDatesForRule } from './schedule.ts';
import { computeStudentReminderNotifications } from './notifications.ts';
import {
  canAccessStudentRecord,
  canManageContent,
  sanitizeQuestionForLearner,
} from './access.ts';
import {
  canAccessSupportThread,
  formatEmailFromHeader,
  validateAndNormalizePhone,
} from './support.ts';

test('objective grading grades MCQ, True/False, Ordering, Matching, Short Answer and flags Open-Ended', () => {
  const questions = [
    {
      id: 1,
      type: 'mcq' as const,
      prompt: 'ما عاصمة المملكة العربية السعودية؟',
      correctAnswer: 'الرياض',
      skillTag: 'الجغرافيا',
      marks: 2,
    },
    {
      id: 2,
      type: 'true_false' as const,
      prompt: 'الماء يتكون من الهيدروجين والأكسجين.',
      correctAnswer: 'صح',
      skillTag: 'العلوم',
      marks: 1,
    },
    {
      id: 3,
      type: 'ordering' as const,
      prompt: 'رتب مراحل دورة الماء',
      correctAnswer: ['التبخر', 'التكاثف', 'الهطول'],
      skillTag: 'العلوم',
      marks: 3,
    },
    {
      id: 4,
      type: 'matching' as const,
      prompt: 'طابق العضو بوظيفته',
      correctAnswer: { القلب: 'ضخ الدم', الرئة: 'التنفس' },
      skillTag: 'الأحياء',
      marks: 2,
    },
    {
      id: 5,
      type: 'short_answer' as const,
      prompt: 'كم عدد أركان الإسلام؟',
      correctAnswer: ['5', 'خمسة'],
      skillTag: 'الدين',
      marks: 2,
    },
    {
      id: 6,
      type: 'open_ended' as const,
      prompt: 'اشرح أهمية الحفاظ على الماء.',
      correctAnswer: 'يحفظ الحياة والبيئة',
      skillTag: 'التعبير',
      marks: 2,
    },
  ];

  const summary = gradeAssessmentAttempt(
    questions,
    {
      '1': 'الرياض',
      '2': 'true',
      '3': ['التبخر', 'التكاثف', 'الهطول'],
      '4': { القلب: 'ضخ الدم', الرئة: 'التنفس' },
      '5': 'خمسه', // Arabic ta-marbuta / ha normalization
      '6': 'الماء ضروري لجميع الكائنات الحية',
    },
    70
  );

  // 2 + 1 + 3 + 2 + 2 = 10 out of 12 (open_ended awaits manual/rubric review)
  assert.equal(summary.score, 10);
  assert.equal(summary.maxScore, 12);
  assert.equal(summary.percentage, 83);
  assert.equal(summary.passed, true);
  assert.equal(summary.hasOpenEnded, true);
  assert.equal(
    gradeSingleQuestion(questions[0], 'جدة').isCorrect,
    false
  );
});

test('session progress never reaches 100% on preview alone and enforces mandatory + assessment items', () => {
  const items = [
    { id: 10, itemType: 'reading' as const, weight: 40, isMandatory: true },
    { id: 11, itemType: 'example' as const, weight: 30, isMandatory: true },
    { id: 12, itemType: 'assessment' as const, weight: 30, isMandatory: true },
  ];

  const previewOnly = computeSessionProgress({
    items,
    completedItemIds: [],
    hasPreviewOpened: true,
    hasStarted: false,
  });
  assert.equal(previewOnly.progressPct, 0);
  assert.equal(previewOnly.status, 'previewed');
  assert.equal(previewOnly.canMarkCompleted, false);

  const partial = computeSessionProgress({
    items,
    completedItemIds: [10],
    hasPreviewOpened: true,
    hasStarted: true,
  });
  assert.equal(partial.progressPct, 40);
  assert.equal(partial.status, 'in_progress');
  assert.equal(partial.canMarkCompleted, false);

  const full = computeSessionProgress({
    items,
    completedItemIds: [10, 11, 12],
    hasPreviewOpened: true,
    hasStarted: true,
  });
  assert.equal(full.progressPct, 100);
  assert.equal(full.status, 'completed');
  assert.equal(full.canMarkCompleted, true);
});

test('prerequisite lesson unlocking blocks unpublished or prerequisite-unmet lessons', () => {
  const completed = new Set<number>([1]);
  assert.equal(
    isLessonUnlockedForStudent({ lessonId: 1, prerequisiteLessonId: null, status: 'published' }, completed),
    true
  );
  assert.equal(
    isLessonUnlockedForStudent({ lessonId: 2, prerequisiteLessonId: 1, status: 'published' }, completed),
    true
  );
  assert.equal(
    isLessonUnlockedForStudent({ lessonId: 3, prerequisiteLessonId: 2, status: 'published' }, completed),
    false
  );
  assert.equal(
    isLessonUnlockedForStudent({ lessonId: 4, prerequisiteLessonId: null, status: 'draft' }, completed),
    false
  );
});

test('weekly schedule recurrence and server-time session state transitions work deterministically', () => {
  const dates = generateSessionDatesForRule({
    daysOfWeek: [0, 2], // Sunday and Tuesday
    startDate: '2026-11-29', // Sunday
    endDate: '2026-12-06',
    startTime: '16:00',
    endTime: '17:00',
  });
  assert.deepEqual(dates, ['2026-11-29', '2026-12-01', '2026-12-06']);

  // Tomorrow session within 24h early access window -> preview_available
  const tomorrowStatus = evaluateSessionStatus({
    sessionDate: '2026-11-28',
    startTime: '16:00',
    endTime: '17:00',
    timezone: 'UTC',
    earlyAccessHours: 24,
    persistedStatus: 'upcoming',
    progressStatus: 'not_started',
    now: new Date('2026-11-27T18:00:00Z'),
  });
  assert.equal(tomorrowStatus.status, 'preview_available');
  assert.equal(tomorrowStatus.canOpenContent, true);

  // Active session window -> auto-transitions to started
  const liveStatus = evaluateSessionStatus({
    sessionDate: '2026-11-27',
    startTime: '16:00',
    endTime: '17:00',
    timezone: 'UTC',
    earlyAccessHours: 24,
    persistedStatus: 'upcoming',
    progressStatus: 'not_started',
    now: new Date('2026-11-27T16:30:00Z'),
  });
  assert.equal(liveStatus.status, 'started');
  assert.equal(liveStatus.canStartSession, true);

  // Ended session -> auto-transitions to missed
  const endedStatus = evaluateSessionStatus({
    sessionDate: '2026-11-27',
    startTime: '14:00',
    endTime: '15:00',
    timezone: 'UTC',
    earlyAccessHours: 24,
    persistedStatus: 'upcoming',
    progressStatus: 'not_started',
    now: new Date('2026-11-27T16:30:00Z'),
  });
  assert.equal(endedStatus.status, 'missed');
  assert.equal(endedStatus.canStartSession, false);

  // Far future session outside early access window -> upcoming
  const farFutureStatus = evaluateSessionStatus({
    sessionDate: '2026-12-10',
    startTime: '16:00',
    endTime: '17:00',
    timezone: 'UTC',
    earlyAccessHours: 24,
    persistedStatus: 'upcoming',
    progressStatus: 'not_started',
    now: new Date('2026-11-27T18:00:00Z'),
  });
  assert.equal(farFutureStatus.status, 'upcoming');
  assert.equal(farFutureStatus.canOpenContent, false);
});

test('reminder notifications alert for upcoming/live sessions and assessment deadlines with deduplication', () => {
  const now = new Date('2026-11-27T15:30:00Z');
  const reminders = computeStudentReminderNotifications({
    studentId: 7,
    now,
    sessions: [
      {
        id: 1,
        title: 'تركيب الخلية',
        subjectTitle: 'العلوم',
        sessionDate: '2026-11-27',
        startTime: '16:00',
        endTime: '17:00',
        timezone: 'UTC',
        earlyAccessHours: 24,
        persistedStatus: 'upcoming',
        progressStatus: 'not_started',
      },
      {
        id: 2,
        title: 'حصة ملغاة',
        subjectTitle: 'الرياضيات',
        sessionDate: '2026-11-27',
        startTime: '16:00',
        endTime: '17:00',
        timezone: 'UTC',
        earlyAccessHours: 24,
        persistedStatus: 'cancelled',
        progressStatus: 'not_started',
      },
    ],
    assessments: [
      {
        id: 10,
        title: 'اختبار الوحدة الأولى',
        subjectTitle: 'العلوم',
        dueAt: '2026-11-27T19:30:00Z', // 4 hours from now -> urgent
        status: 'published',
        maxAttempts: 3,
      },
      {
        id: 11,
        title: 'اختبار تم تسليمه',
        subjectTitle: 'العلوم',
        dueAt: '2026-11-27T19:30:00Z',
        status: 'published',
        maxAttempts: 3,
      },
    ],
    attemptCountsByAssessmentId: { 11: 1 },
  });

  assert.equal(reminders.length, 2);
  assert.equal(reminders[0].type, 'schedule');
  assert.equal(reminders[0].targetNav, 'schedule');
  assert.equal(reminders[0].dedupeKey, 'session_soon_60m:1:s7');
  assert.equal(reminders[1].type, 'assessment');
  assert.equal(reminders[1].targetNav, 'assessments');
  assert.equal(reminders[1].dedupeKey, 'assessment_due_6h:10:s7');
});

test('RBAC isolation prevents student A from accessing student B and hides answer keys before submission', () => {
  assert.equal(
    canAccessStudentRecord({
      actorRoles: ['learner'],
      actorStudentProfileId: 101,
      linkedStudentIds: [],
      targetStudentId: 102,
    }),
    false
  );
  assert.equal(
    canAccessStudentRecord({
      actorRoles: ['guardian'],
      actorStudentProfileId: null,
      linkedStudentIds: [101, 102],
      targetStudentId: 102,
    }),
    true
  );
  assert.equal(canManageContent(['learner']), false);
  assert.equal(canManageContent(['content_manager']), true);

  const sanitized = sanitizeQuestionForLearner(
    { id: 1, prompt: 'Q1', correctAnswer: 'A', explanation: 'Because' },
    false
  );
  assert.equal('correctAnswer' in sanitized, false);
  assert.equal('explanation' in sanitized, false);
});

test('guardian phone validation, support thread isolation, and email From header formatting work safely', () => {
  assert.equal(validateAndNormalizePhone('').valid, false);
  assert.equal(validateAndNormalizePhone('1234').valid, false);
  assert.equal(validateAndNormalizePhone('abc-def-123').valid, false);
  const okPhone = validateAndNormalizePhone(' +966 50 123 4567 ');
  assert.equal(okPhone.valid, true);
  assert.equal(okPhone.normalized, '+966 50 123 4567');

  assert.equal(
    canAccessSupportThread({
      actorRoles: ['guardian'],
      actorGuardianId: 10,
      threadGuardianId: 10,
    }),
    true
  );
  assert.equal(
    canAccessSupportThread({
      actorRoles: ['guardian'],
      actorGuardianId: 10,
      threadGuardianId: 11,
    }),
    false
  );
  assert.equal(
    canAccessSupportThread({
      actorRoles: ['learner'],
      actorGuardianId: null,
      threadGuardianId: 10,
    }),
    false
  );
  assert.equal(
    canAccessSupportThread({
      actorRoles: ['admin'],
      actorGuardianId: null,
      threadGuardianId: 10,
    }),
    true
  );

  assert.equal(formatEmailFromHeader('noreply@faheem.edu'), 'FAHEEM AI <noreply@faheem.edu>');
  assert.equal(formatEmailFromHeader('FAHEEM <noreply@faheem.edu>'), 'FAHEEM <noreply@faheem.edu>');
});

test('resolveMailConfig sanitizes env values, rejects placeholders, and resolves Resend/SMTP priority', async () => {
  const { sanitizeEnvSecret, resolveMailConfig } = await import('./support.ts');

  assert.equal(sanitizeEnvSecret(' "re_12345" '), 're_12345');
  assert.equal(sanitizeEnvSecret('MY_RESEND_API_KEY'), '');
  assert.equal(sanitizeEnvSecret('   '), '');

  const noneCfg = resolveMailConfig({});
  assert.equal(noneCfg.emailConfigured, false);
  assert.equal(noneCfg.activeProvider, 'none');

  const resendCfg = resolveMailConfig({
    RESEND_API_KEY: ' "re_live_abc" ',
    SMTP_FROM: 'teacher@school.edu',
  });
  assert.equal(resendCfg.resendConfigured, true);
  assert.equal(resendCfg.activeProvider, 'resend');
  assert.equal(resendCfg.resendFrom, 'FAHEEM AI <onboarding@resend.dev>');

  const smtpCfg = resolveMailConfig({
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '465',
    SMTP_USER: 'school@gmail.com',
    SMTP_PASS: 'app-pass',
  });
  assert.equal(smtpCfg.smtpConfigured, true);
  assert.equal(smtpCfg.activeProvider, 'smtp');
  assert.equal(smtpCfg.smtpSecure, true);
  assert.equal(smtpCfg.smtpFrom, 'FAHEEM AI <school@gmail.com>');
});

test('12 grade levels, grade matching, external resource URL safety, and student grade isolation work properly', async () => {
  const {
    GRADE_LEVEL_DEFINITIONS,
    TERM_DEFINITIONS,
    matchGradeOrderFromText,
    validateExternalResourceUrl,
    validateLibraryUploadFile,
    isSafeStorageKey,
    canStudentAccessCurriculumItem,
  } = await import('./curriculum.ts');

  assert.equal(GRADE_LEVEL_DEFINITIONS.length, 12);
  assert.equal(GRADE_LEVEL_DEFINITIONS[0].name, 'الصف الأول');
  assert.equal(GRADE_LEVEL_DEFINITIONS[11].name, 'الصف الثالث الثانوي');
  assert.equal(TERM_DEFINITIONS.length, 2);

  assert.equal(matchGradeOrderFromText('الصف الخامس'), 5);
  assert.equal(matchGradeOrderFromText('الصف الأول الثانوي'), 10);
  assert.equal(matchGradeOrderFromText('الصف الثالث الثانوي'), 12);
  assert.equal(matchGradeOrderFromText('الصف الأول الابتدائي'), 1);

  assert.equal(validateExternalResourceUrl('javascript:alert(1)').valid, false);
  assert.equal(validateExternalResourceUrl('http://127.0.0.1:8080/secret').valid, false);
  assert.equal(validateExternalResourceUrl('https://www.khanacademy.org/math').valid, true);

  assert.equal(
    validateLibraryUploadFile({ filename: 'malware.exe', sizeBytes: 1024 }).valid,
    false
  );
  assert.equal(
    validateLibraryUploadFile({ filename: 'math_grade5.pdf', sizeBytes: 60 * 1024 * 1024 }).valid,
    false
  );
  assert.equal(
    validateLibraryUploadFile({ filename: 'math_grade5.pdf', sizeBytes: 25 * 1024 * 1024 }).valid,
    true
  );

  assert.equal(isSafeStorageKey('../etc/passwd'), false);
  assert.equal(isSafeStorageKey('asset_1700_abc.pdf'), true);

  // Student in grade 5 cannot access published grade 6 subject without exception
  assert.equal(
    canStudentAccessCurriculumItem({
      isEditor: false,
      studentGradeLevelId: 5,
      enrollments: [],
      item: { gradeLevelId: 6, academicTermId: 11, subjectId: 22, status: 'published' },
    }),
    false
  );

  // Draft item is never visible to student even in matching grade
  assert.equal(
    canStudentAccessCurriculumItem({
      isEditor: false,
      studentGradeLevelId: 5,
      enrollments: [],
      item: { gradeLevelId: 5, academicTermId: 9, subjectId: 20, status: 'draft' },
    }),
    false
  );

  // Student with explicit exception enrollment can access published item from another grade
  assert.equal(
    canStudentAccessCurriculumItem({
      isEditor: false,
      studentGradeLevelId: 5,
      enrollments: [
        { gradeLevelId: 6, academicTermId: 11, subjectId: 22, accessType: 'exception', status: 'active' },
      ],
      item: { gradeLevelId: 6, academicTermId: 11, subjectId: 22, status: 'published' },
    }),
    true
  );
});


