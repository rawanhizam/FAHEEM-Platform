import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAdminReportDocument,
  buildPersonalReportDocument,
  buildPrintableHtml,
  escapeHtml,
} from './reportDocument';
import type { AdminReportsPayload, PersonalReportPayload } from '../../types';

test('escapeHtml neutralizes HTML injection characters completely', () => {
  const escaped = escapeHtml(`<script>alert("xss")</script> & 'test'`);
  assert.equal(escaped.includes('<script>'), false);
  assert.equal(
    escaped,
    '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;test&#39;'
  );
});

test('buildAdminReportDocument preserves honest empty states without inventing metrics', () => {
  const payload = {
    meta: {
      title: 'تقرير الإدارة',
      scopeRole: 'admin',
      periodPreset: '30d',
      periodLabelAr: 'آخر 30 يوماً',
      fromIso: '2026-11-01T00:00:00.000Z',
      toIso: '2026-12-01T00:00:00.000Z',
      generatedAt: '2026-12-01T12:00:00.000Z',
      dataSource: 'قاعدة بيانات منصة فَهيم المباشرة',
    },
    filters: { grades: [], terms: [], subjects: [], students: [], assessments: [], teachers: [] },
    insights: {
      headline: 'ملخص اختباري',
      strengths: [],
      concerns: ['لم تُسجل محاولات اختبار بعد.'],
      recommendations: ['تفعيل جدول الحصص.'],
      methodology: [],
    },
    overview: {
      totalUsers: 5,
      totalStudents: 2,
      totalGuardians: 2,
      totalStaff: 1,
      publishedLessons: 8,
      draftLessons: 0,
      completedLessonsEvents: 0,
      publishedAssessments: 3,
      attemptsCount: 0,
      averageScorePct: null,
      passRatePct: null,
      performanceTimeline: [],
      gradeProgressBars: [],
    },
    studentPerformance: [],
    examResults: {
      totalAttempts: 0,
      averageScorePct: null,
      highestScorePct: null,
      lowestScorePct: null,
      passRatePct: null,
      scoreDistribution: [],
      byAssessment: [],
      bySubject: [],
      hasQuestionAnswerData: false,
      hardestQuestions: [],
    },
    curriculumCoverage: {
      summary: {
        totalUnits: 0,
        totalLessons: 0,
        publishedLessons: 0,
        draftLessons: 0,
        coveredLessonsByStudents: 0,
        coverageRatePct: null,
      },
      rows: [],
    },
    scheduleAndAttendance: {
      sessionsSummary: {
        totalSessions: 0,
        scheduledCount: 0,
        completedCount: 0,
        missedCount: 0,
        cancelledCount: 0,
        activeWeeklyClassSchedules: 0,
        weeklySlotsCount: 0,
      },
      attendanceSummary: {
        hasAttendanceData: false,
        totalRecords: 0,
        presentCount: 0,
        absentCount: 0,
        lateCount: 0,
        excusedCount: 0,
        attendanceRatePct: null,
      },
      attendanceByGrade: [],
      attendanceByTeacher: [],
      recentAttendanceRecords: [],
    },
    atRiskStudents: [],
    platformUsage: {
      activeUsersInPeriod: 1,
      lessonsOpenedCount: 0,
      lessonsCompletedCount: 0,
      assessmentsSubmittedCount: 0,
      aiInteractionsCount: 0,
      certificatesIssuedCount: 0,
      dailyActivity: [],
    },
    guardianMessages: {
      totalThreads: 0,
      openThreads: 0,
      repliedThreads: 0,
      closedThreads: 0,
      overdueThreads: 0,
      avgFirstResponseHours: null,
      byCategory: [],
      privacyNote: 'إحصائيات دون نصوص الرسائل',
    },
  } as AdminReportsPayload;

  const doc = buildAdminReportDocument(payload);
  assert.equal(doc.kpis.length, 4);
  assert.equal(doc.kpis[2].value, 'لا توجد بيانات كافية');
  const html = buildPrintableHtml(doc);
  assert.ok(html.includes('dir="rtl"'));
  assert.ok(html.includes('لم يُسجل بعد'));
  assert.ok(html.includes('تقرير الإدارة'));
});

test('buildPersonalReportDocument maps student KPIs and escapes untrusted names in HTML', () => {
  const payload = {
    meta: {
      title: 'التقرير التعليمي — <b>سارة</b>',
      scopeRole: 'guardian',
      periodPreset: '30d',
      periodLabelAr: 'آخر 30 يوماً',
      fromIso: null,
      toIso: '2026-12-01T00:00:00.000Z',
      generatedAt: '2026-12-01T12:00:00.000Z',
      dataSource: 'سجلات التعلم والاختبارات الفعلية في منصة فَهيم',
    },
    periodMode: 'monthly',
    student: {
      studentId: 7,
      displayName: '<b>سارة</b>',
      gradeName: 'الصف السادس',
      stageLabel: 'المرحلة الابتدائية',
      points: 150,
      streakDays: 3,
    },
    filters: { subjects: [] },
    insights: {
      headline: 'ملخص سارة',
      strengths: ['متقدمة في الرياضيات'],
      concerns: [],
      recommendations: [],
      methodology: [],
    },
    summary: {
      completedLessons: 4,
      remainingLessons: 2,
      totalAssignedLessons: 6,
      completionRatePct: 67,
      attemptsCount: 2,
      averageScorePct: 88,
      bestScorePct: 95,
      passRatePct: 100,
      upcomingExamsCount: 1,
      achievementsCount: 2,
      certificatesCount: 1,
      trendDirection: 'improving',
      trendDeltaPct: 12,
      trendLabelAr: 'في تحسّن (+12%)',
    },
    performanceTimeline: [],
    scoreDistribution: [],
    subjectAndUnitProgress: [],
    examResults: [],
    skills: { strengths: [], needsImprovement: [] },
    upcomingExams: [],
  } as PersonalReportPayload;

  const doc = buildPersonalReportDocument(payload);
  assert.equal(doc.kpis[0].value, '67%');
  assert.equal(doc.kpis[1].value, '88%');
  const html = buildPrintableHtml(doc);
  assert.equal(html.includes('<b>سارة</b>'), false);
  assert.ok(html.includes('&lt;b&gt;سارة&lt;/b&gt;'));
});
