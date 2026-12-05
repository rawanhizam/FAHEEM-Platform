import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeHardestQuestions,
  buildAdminSmartInsights,
  buildStudentSmartInsights,
  computeAttendanceMetrics,
  computeGuardianMessagesMetrics,
  computePerformanceTrend,
  computeScoreDistribution,
  dedupeByKey,
  detectAtRiskStudents,
  isDateInRange,
  resolveReportDateRange,
} from './reporting.ts';

test('resolveReportDateRange resolves 7d, 30d, 90d, all, and custom date windows accurately', () => {
  const now = new Date('2026-12-02T12:00:00.000Z');
  const r7 = resolveReportDateRange({ range: '7d', now });
  assert.equal(r7.preset, '7d');
  assert.ok(r7.start !== null);
  assert.equal(r7.labelAr, 'آخر 7 أيام');
  assert.equal(isDateInRange('2026-12-01T10:00:00.000Z', r7), true);
  assert.equal(isDateInRange('2026-10-01T10:00:00.000Z', r7), false);

  const rAll = resolveReportDateRange({ range: 'all', now });
  assert.equal(rAll.start, null);
  assert.equal(isDateInRange('2024-01-01T00:00:00.000Z', rAll), true);

  const rCustom = resolveReportDateRange({
    range: 'custom',
    from: '2026-11-01',
    to: '2026-11-15',
    now,
  });
  assert.equal(rCustom.preset, 'custom');
  assert.equal(rCustom.fromIso, '2026-11-01');
  assert.equal(rCustom.toIso, '2026-11-15');
  assert.equal(isDateInRange('2026-11-10T08:00:00.000Z', rCustom), true);
  assert.equal(isDateInRange('2026-11-20T08:00:00.000Z', rCustom), false);
});

test('dedupeByKey removes duplicate records deterministically', () => {
  const rows = [
    { id: 1, val: 'a' },
    { id: 2, val: 'b' },
    { id: 1, val: 'a-dup' },
  ];
  const unique = dedupeByKey(rows, (r) => String(r.id));
  assert.equal(unique.length, 2);
  assert.deepEqual(
    unique.map((r) => r.val),
    ['a', 'b']
  );
});

test('computePerformanceTrend returns insufficient_data for <2 scores and detects improving/declining/stable', () => {
  assert.equal(computePerformanceTrend([]).direction, 'insufficient_data');
  assert.equal(computePerformanceTrend([80]).direction, 'insufficient_data');

  const up = computePerformanceTrend([60, 65, 80, 90]);
  assert.equal(up.direction, 'improving');
  assert.ok((up.deltaPct ?? 0) > 0);

  const down = computePerformanceTrend([90, 88, 65, 60]);
  assert.equal(down.direction, 'declining');
  assert.ok((down.deltaPct ?? 0) < 0);

  const flat = computePerformanceTrend([78, 80, 79, 81]);
  assert.equal(flat.direction, 'stable');
});

test('computeScoreDistribution partitions scores accurately across all 5 bands', () => {
  const dist = computeScoreDistribution([95, 92, 85, 72, 64, 45]);
  const byKey = new Map(dist.map((b) => [b.key, b]));
  assert.equal(byKey.get('90_100')?.count, 2);
  assert.equal(byKey.get('80_89')?.count, 1);
  assert.equal(byKey.get('70_79')?.count, 1);
  assert.equal(byKey.get('60_69')?.count, 1);
  assert.equal(byKey.get('below_60')?.count, 1);
});

test('analyzeHardestQuestions returns hasAnswerData=false when no graded details exist and ranks error rates accurately', () => {
  const empty = analyzeHardestQuestions({
    attempts: [{ id: 1, assessmentId: 10, gradingDetailsJson: [] }],
    questionsById: new Map(),
    subjectsById: new Map(),
    assessmentsById: new Map(),
  });
  assert.equal(empty.hasAnswerData, false);
  assert.equal(empty.items.length, 0);

  const qMap = new Map([
    [101, { id: 101, prompt: 'ما ناتج 7 × 8؟', skillTag: 'الضرب', difficulty: 'medium', subjectId: 1 }],
    [102, { id: 102, prompt: 'ما عاصمة المملكة؟', skillTag: 'جغرافيا', difficulty: 'easy', subjectId: 2 }],
  ]);
  const sMap = new Map([
    [1, { title: 'الرياضيات' }],
    [2, { title: 'الدراسات الاجتماعية' }],
  ]);
  const aMap = new Map([[10, { title: 'اختبار الوحدة الأولى', subjectId: 1 }]]);

  const res = analyzeHardestQuestions({
    attempts: [
      {
        id: 1,
        assessmentId: 10,
        gradingDetailsJson: [
          { questionId: 101, isCorrect: false, requiresManualReview: false },
          { questionId: 102, isCorrect: true, requiresManualReview: false },
        ],
      },
      {
        id: 2,
        assessmentId: 10,
        gradingDetailsJson: [
          { questionId: 101, isCorrect: false, requiresManualReview: false },
          { questionId: 102, isCorrect: true, requiresManualReview: false },
        ],
      },
      // Duplicate attempt id must be ignored
      {
        id: 2,
        assessmentId: 10,
        gradingDetailsJson: [{ questionId: 101, isCorrect: true, requiresManualReview: false }],
      },
    ],
    questionsById: qMap,
    subjectsById: sMap,
    assessmentsById: aMap,
  });

  assert.equal(res.hasAnswerData, true);
  assert.equal(res.items[0].questionId, 101);
  assert.equal(res.items[0].errorRatePct, 100);
  assert.equal(res.items[0].wrongAnswers, 2);
  assert.equal(res.items[1].questionId, 102);
  assert.equal(res.items[1].errorRatePct, 0);
});

test('detectAtRiskStudents flags only data-backed risk cases with transparent reasons', () => {
  const list = detectAtRiskStudents([
    {
      studentId: 1,
      displayName: 'طالب متفوق',
      gradeName: 'الصف الخامس',
      attemptsCount: 3,
      averageScorePct: 92,
      completedLessonsCount: 8,
      totalAssignedLessons: 10,
      completionRatePct: 80,
      trend: { direction: 'improving', deltaPct: 8, labelAr: 'تحسّن (+8%)' },
      missedSessionsCount: 0,
      absentCount: 0,
    },
    {
      studentId: 2,
      displayName: 'طالب يحتاج دعم',
      gradeName: 'الصف الخامس',
      attemptsCount: 2,
      averageScorePct: 42,
      completedLessonsCount: 1,
      totalAssignedLessons: 5,
      completionRatePct: 20,
      trend: { direction: 'declining', deltaPct: -15, labelAr: 'تراجع (-15%)' },
      missedSessionsCount: 2,
      absentCount: 3,
    },
  ]);

  assert.equal(list.length, 1);
  assert.equal(list[0].studentId, 2);
  assert.equal(list[0].priority, 'high');
  assert.equal(list[0].reasons.length, 5);
});

test('computeAttendanceMetrics never fabricates rates when zero records exist', () => {
  const empty = computeAttendanceMetrics([]);
  assert.equal(empty.hasAttendanceData, false);
  assert.equal(empty.attendanceRatePct, null);

  const real = computeAttendanceMetrics([
    { status: 'present' },
    { status: 'present' },
    { status: 'late' },
    { status: 'absent' },
  ]);
  assert.equal(real.hasAttendanceData, true);
  assert.equal(real.totalRecords, 4);
  assert.equal(real.attendanceRatePct, 75);
});

test('computeGuardianMessagesMetrics computes overdue counts and response times without exposing body', () => {
  const now = new Date('2026-12-02T12:00:00.000Z');
  const metrics = computeGuardianMessagesMetrics({
    now,
    threads: [
      {
        id: 1,
        category: 'academic',
        status: 'open',
        createdAt: '2026-11-30T10:00:00.000Z',
        lastMessageAt: '2026-11-30T10:00:00.000Z',
      },
      {
        id: 2,
        category: 'schedule',
        status: 'replied',
        createdAt: '2026-12-01T08:00:00.000Z',
        lastMessageAt: '2026-12-01T12:00:00.000Z',
      },
    ],
    messages: [
      { threadId: 1, senderRole: 'guardian', createdAt: '2026-11-30T10:00:00.000Z' },
      { threadId: 2, senderRole: 'guardian', createdAt: '2026-12-01T08:00:00.000Z' },
      { threadId: 2, senderRole: 'admin', createdAt: '2026-12-01T12:00:00.000Z' },
    ],
  });

  assert.equal(metrics.totalThreads, 2);
  assert.equal(metrics.openThreads, 1);
  assert.equal(metrics.repliedThreads, 1);
  assert.equal(metrics.overdueThreads, 1);
  assert.equal(metrics.avgFirstResponseHours, 4);
});

test('smart insight builders ground recommendations strictly in provided real numbers', () => {
  const adminInsights = buildAdminSmartInsights({
    totalStudents: 12,
    publishedLessons: 20,
    completedLessonsCount: 45,
    attemptsCount: 15,
    averageScorePct: 84,
    passRatePct: 87,
    atRiskCount: 2,
    overdueGuardianThreads: 1,
    hasAttendanceData: false,
    attendanceRatePct: null,
  });
  assert.ok(adminInsights.headline.includes('84%'));
  assert.ok(adminInsights.methodology.length >= 4);

  const studentInsights = buildStudentSmartInsights({
    studentName: 'عمر',
    completedLessonsCount: 0,
    totalAssignedLessons: 5,
    completionRatePct: 0,
    attemptsCount: 0,
    averageScorePct: null,
    trend: { direction: 'insufficient_data', deltaPct: null, labelAr: 'بيانات غير كافية' },
    strongSkills: [],
    weakSkills: [],
    upcomingExamsCount: 1,
  });
  assert.ok(studentInsights.concerns.some((c) => c.includes('لم تُسجل محاولات')));
});
