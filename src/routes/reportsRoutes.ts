import { Router } from 'express';
import { and, asc, desc, eq } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { db } from '../db/index.ts';
import {
  academicTerms,
  achievements,
  aiRuns,
  assessments,
  attempts,
  attendanceRecords,
  auditLogs,
  certificates,
  classScheduleEntries,
  classSchedules,
  classSessions,
  contentProgressEvents,
  gradeLevels,
  guardianProfiles,
  guardianSupportMessages,
  guardianSupportThreads,
  learningProgress,
  lessons,
  questions,
  skillMastery,
  studentConversations,
  studentProfiles,
  subjects,
  units,
  userRoles,
  users,
} from '../db/schema.ts';
import {
  type AuthRequest,
  forbidGuardianOnlyLearningTools,
  requireAuth,
  requireRoles,
  verifyActiveGuardianChildLinkInDb,
  writeAuditLog,
} from '../services/server/auth.ts';
import { canStudentAccessCurriculumItem } from '../services/domain/curriculum.ts';
import { classifyExamTiming } from '../services/domain/guardianMonitoring.ts';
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
  type AttendanceStatus,
  type ResolvedDateRange,
} from '../services/domain/reporting.ts';
import { getStudentAccessScope } from '../services/server/curriculumLibrary.ts';

const router = Router();

function parsePositiveInt(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function getStageLabelAr(stage?: string | null, gradeName?: string | null): string {
  if (stage === 'high') return 'المرحلة الثانوية';
  if (stage === 'middle') return 'المرحلة المتوسطة';
  if (stage === 'elementary') return 'المرحلة الابتدائية';
  const name = gradeName || '';
  if (name.includes('ثانوي') || name.includes('الثانوي')) return 'المرحلة الثانوية';
  if (name.includes('متوسط') || name.includes('المتوسط')) return 'المرحلة المتوسطة';
  return 'المرحلة الابتدائية';
}

function formatDayBucket(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function formatArabicShortDay(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('ar-SA', { month: 'short', day: 'numeric' });
}

interface AdminReportFilters {
  range: ResolvedDateRange;
  gradeLevelId: number | null;
  academicTermId: number | null;
  subjectId: number | null;
  studentId: number | null;
  assessmentId: number | null;
  teacherName: string | null;
}

function parseAdminFilters(src: Record<string, unknown>, now: Date): AdminReportFilters {
  const teacherRaw = typeof src.teacherName === 'string' ? src.teacherName.trim() : '';
  return {
    range: resolveReportDateRange({
      range: src.range,
      from: src.from,
      to: src.to,
      now,
    }),
    gradeLevelId: parsePositiveInt(src.gradeLevelId),
    academicTermId: parsePositiveInt(src.academicTermId),
    subjectId: parsePositiveInt(src.subjectId),
    studentId: parsePositiveInt(src.studentId),
    assessmentId: parsePositiveInt(src.assessmentId),
    teacherName: teacherRaw.length > 0 ? teacherRaw : null,
  };
}

async function computeAdminReportsData(filters: AdminReportFilters, now: Date) {
  const [
    allUsers,
    allUserRoles,
    allStudents,
    allGuardians,
    allGrades,
    allTerms,
    allSubjects,
    allUnits,
    allLessons,
    allAssessments,
    allQuestions,
    allAttempts,
    allProgress,
    allSchedules,
    allScheduleEntries,
    allSessions,
    allAttendance,
    allProgressEvents,
    allAiRuns,
    allConversations,
    allCerts,
    allSupportThreads,
    allSupportMsgs,
    allAuditLogs,
  ] = await Promise.all([
    db.select().from(users),
    db.select().from(userRoles),
    db.select().from(studentProfiles).orderBy(asc(studentProfiles.displayName)),
    db.select().from(guardianProfiles),
    db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
    db.select().from(academicTerms).orderBy(asc(academicTerms.id)),
    db.select().from(subjects).orderBy(asc(subjects.sortOrder), asc(subjects.id)),
    db.select().from(units).orderBy(asc(units.sortOrder), asc(units.id)),
    db.select().from(lessons).orderBy(asc(lessons.sortOrder), asc(lessons.id)),
    db.select().from(assessments).orderBy(desc(assessments.createdAt)),
    db.select().from(questions),
    db.select().from(attempts).orderBy(asc(attempts.submittedAt)),
    db.select().from(learningProgress),
    db.select().from(classSchedules),
    db.select().from(classScheduleEntries),
    db.select().from(classSessions),
    db.select().from(attendanceRecords).orderBy(desc(attendanceRecords.sessionDate), desc(attendanceRecords.id)),
    db.select().from(contentProgressEvents),
    db.select().from(aiRuns),
    db.select({ id: studentConversations.id, studentId: studentConversations.studentId, createdAt: studentConversations.createdAt }).from(studentConversations),
    db.select().from(certificates),
    db.select().from(guardianSupportThreads),
    db
      .select({
        id: guardianSupportMessages.id,
        threadId: guardianSupportMessages.threadId,
        senderRole: guardianSupportMessages.senderRole,
        createdAt: guardianSupportMessages.createdAt,
      })
      .from(guardianSupportMessages),
    db.select({ id: auditLogs.id, actorUserId: auditLogs.actorUserId, createdAt: auditLogs.createdAt }).from(auditLogs),
  ]);

  const gradeMap = new Map(allGrades.map((g) => [g.id, g]));
  const termMap = new Map(allTerms.map((t) => [t.id, t]));
  const subjectMap = new Map(allSubjects.map((s) => [s.id, s]));
  const lessonMap = new Map(allLessons.map((l) => [l.id, l]));
  const assessmentMap = new Map(allAssessments.map((a) => [a.id, a]));
  const questionMap = new Map(allQuestions.map((q) => [q.id, q]));
  const studentMap = new Map(allStudents.map((s) => [s.id, s]));

  // Available teacher names collected from schedule entries & real attendance records
  const teacherSet = new Set<string>();
  for (const e of allScheduleEntries) {
    if (e.teacherName && e.teacherName.trim()) teacherSet.add(e.teacherName.trim());
  }
  for (const a of allAttendance) {
    if (a.teacherName && a.teacherName.trim()) teacherSet.add(a.teacherName.trim());
  }
  const availableTeachers = Array.from(teacherSet).sort((a, b) => a.localeCompare(b, 'ar'));

  // Apply structural filters (grade, term, subject, student, assessment)
  const filteredSubjects = allSubjects.filter((s) => {
    if (filters.gradeLevelId && s.gradeLevelId !== filters.gradeLevelId) return false;
    if (filters.academicTermId && s.academicTermId !== filters.academicTermId) return false;
    if (filters.subjectId && s.id !== filters.subjectId) return false;
    return true;
  });
  const filteredSubjectIds = new Set(filteredSubjects.map((s) => s.id));

  const filteredStudents = allStudents.filter((st) => {
    if (filters.studentId && st.id !== filters.studentId) return false;
    if (filters.gradeLevelId && st.gradeLevelId !== filters.gradeLevelId) return false;
    return true;
  });
  const filteredStudentIds = new Set(filteredStudents.map((s) => s.id));

  const filteredUnits = allUnits.filter((u) => filteredSubjectIds.has(u.subjectId));
  const filteredLessons = allLessons.filter((l) => filteredSubjectIds.has(l.subjectId));
  const filteredLessonIds = new Set(filteredLessons.map((l) => l.id));
  const publishedFilteredLessons = filteredLessons.filter((l) => l.status === 'published');

  const filteredAssessments = allAssessments.filter((a) => {
    if (!filteredSubjectIds.has(a.subjectId)) return false;
    if (filters.assessmentId && a.id !== filters.assessmentId) return false;
    return true;
  });
  const filteredAssessmentIds = new Set(filteredAssessments.map((a) => a.id));

  // Deduplicated & date-range-filtered attempts
  const uniqueAttempts = dedupeByKey(allAttempts, (a) => String(a.id)).filter((a) => {
    if (!filteredStudentIds.has(a.studentId)) return false;
    if (!filteredAssessmentIds.has(a.assessmentId)) return false;
    if (a.status !== 'graded' && a.status !== 'submitted') return false;
    return isDateInRange(a.submittedAt || a.startedAt, filters.range);
  });

  // Deduplicated learning progress within filtered lessons & students
  const uniqueProgressAll = dedupeByKey(
    allProgress,
    (p) => `${p.studentId}:${p.lessonId}`
  ).filter((p) => filteredStudentIds.has(p.studentId) && filteredLessonIds.has(p.lessonId));

  const progressInPeriod = uniqueProgressAll.filter((p) =>
    isDateInRange(p.completedAt || p.updatedAt, filters.range)
  );
  const completedInPeriod = progressInPeriod.filter((p) => p.status === 'completed');

  // Filter sessions & attendance
  const filteredSessions = allSessions.filter((s) => {
    if (!filteredStudentIds.has(s.studentId)) return false;
    if (!filteredSubjectIds.has(s.subjectId)) return false;
    return isDateInRange(`${s.sessionDate}T12:00:00.000Z`, filters.range);
  });

  const filteredAttendance = dedupeByKey(allAttendance, (r) => String(r.id)).filter((r) => {
    if (!filteredStudentIds.has(r.studentId)) return false;
    if (filters.gradeLevelId && r.gradeLevelId !== filters.gradeLevelId) return false;
    if (filters.subjectId && r.subjectId !== filters.subjectId) return false;
    if (filters.teacherName && r.teacherName.trim() !== filters.teacherName) return false;
    return isDateInRange(`${r.sessionDate}T12:00:00.000Z`, filters.range);
  });

  // 1. Overview KPIs & Timeline
  const roleCountMap = new Map<string, Set<number>>();
  for (const r of allUserRoles) {
    const s = roleCountMap.get(r.role) ?? new Set<number>();
    s.add(r.userId);
    roleCountMap.set(r.role, s);
  }
  const staffUserIds = new Set([
    ...(roleCountMap.get('admin') ?? []),
    ...(roleCountMap.get('content_manager') ?? []),
  ]);

  const overviewAvgScore =
    uniqueAttempts.length > 0
      ? Math.round(
          uniqueAttempts.reduce((s, a) => s + a.percentage, 0) / uniqueAttempts.length
        )
      : null;
  const overviewPassRate =
    uniqueAttempts.length > 0
      ? Math.round(
          (uniqueAttempts.filter((a) => a.passed).length / uniqueAttempts.length) * 100
        )
      : null;

  // Timeline aggregated by date (YYYY-MM-DD)
  const timelineBuckets = new Map<
    string,
    { scoreSum: number; attemptsCount: number; completedLessonsCount: number; aiInteractions: number }
  >();
  const ensureBucket = (dateKey: string) => {
    let b = timelineBuckets.get(dateKey);
    if (!b) {
      b = { scoreSum: 0, attemptsCount: 0, completedLessonsCount: 0, aiInteractions: 0 };
      timelineBuckets.set(dateKey, b);
    }
    return b;
  };

  for (const a of uniqueAttempts) {
    const dt = a.submittedAt || a.startedAt;
    if (!dt) continue;
    const b = ensureBucket(formatDayBucket(new Date(dt)));
    b.scoreSum += a.percentage;
    b.attemptsCount += 1;
  }
  for (const p of completedInPeriod) {
    const dt = p.completedAt || p.updatedAt;
    if (!dt) continue;
    const b = ensureBucket(formatDayBucket(new Date(dt)));
    b.completedLessonsCount += 1;
  }

  const aiConvsInPeriod = allConversations.filter(
    (c) => filteredStudentIds.has(c.studentId) && isDateInRange(c.createdAt, filters.range)
  );
  const aiRunsInPeriod = allAiRuns.filter((r) => isDateInRange(r.createdAt, filters.range));
  for (const c of aiConvsInPeriod) {
    const b = ensureBucket(formatDayBucket(new Date(c.createdAt)));
    b.aiInteractions += 1;
  }

  const sortedDates = Array.from(timelineBuckets.keys()).sort();
  const performanceTimeline = sortedDates.slice(-14).map((date) => {
    const b = timelineBuckets.get(date)!;
    return {
      date,
      label: formatArabicShortDay(date),
      avgScorePct: b.attemptsCount > 0 ? Math.round(b.scoreSum / b.attemptsCount) : null,
      attemptsCount: b.attemptsCount,
      completedLessonsCount: b.completedLessonsCount,
    };
  });

  const dailyActivity = sortedDates.slice(-14).map((date) => {
    const b = timelineBuckets.get(date)!;
    return {
      date,
      label: formatArabicShortDay(date),
      lessonsCompleted: b.completedLessonsCount,
      assessmentsSubmitted: b.attemptsCount,
      aiInteractions: b.aiInteractions,
    };
  });

  // Grade progress bars
  const gradeProgressBars = allGrades
    .filter((g) => !filters.gradeLevelId || g.id === filters.gradeLevelId)
    .map((g) => {
      const gStudents = filteredStudents.filter((st) => st.gradeLevelId === g.id);
      const gStudentIds = new Set(gStudents.map((s) => s.id));
      const gSubjects = filteredSubjects.filter((s) => s.gradeLevelId === g.id);
      const gSubjectIds = new Set(gSubjects.map((s) => s.id));
      const gPubLessons = publishedFilteredLessons.filter((l) => gSubjectIds.has(l.subjectId));
      const gPubLessonIds = new Set(gPubLessons.map((l) => l.id));

      const gAttempts = uniqueAttempts.filter((a) => gStudentIds.has(a.studentId));
      const gAvg =
        gAttempts.length > 0
          ? Math.round(gAttempts.reduce((s, a) => s + a.percentage, 0) / gAttempts.length)
          : null;

      const gCompleted = uniqueProgressAll.filter(
        (p) =>
          gStudentIds.has(p.studentId) &&
          gPubLessonIds.has(p.lessonId) &&
          p.status === 'completed'
      ).length;
      const denom = gStudents.length * gPubLessons.length;
      const gCompletionPct = denom > 0 ? Math.min(100, Math.round((gCompleted / denom) * 100)) : null;

      return {
        gradeId: g.id,
        gradeName: g.name,
        studentsCount: gStudents.length,
        avgScorePct: gAvg,
        completionRatePct: gCompletionPct,
      };
    })
    .filter((g) => g.studentsCount > 0 || g.avgScorePct !== null);

  // 2. Student Performance & 6. At-Risk Detection
  const studentPerformance = filteredStudents.map((st) => {
    const gradeName =
      (st.gradeLevelId ? gradeMap.get(st.gradeLevelId)?.name : null) || st.gradeLevel || 'غير محدد';
    const stSubjects = filteredSubjects.filter(
      (s) => !s.gradeLevelId || !st.gradeLevelId || s.gradeLevelId === st.gradeLevelId
    );
    const stSubjIds = new Set(stSubjects.map((s) => s.id));
    const stAssignedLessons = publishedFilteredLessons.filter((l) => stSubjIds.has(l.subjectId));
    const stAssignedIds = new Set(stAssignedLessons.map((l) => l.id));

    const stCompleted = uniqueProgressAll.filter(
      (p) =>
        p.studentId === st.id && p.status === 'completed' && stAssignedIds.has(p.lessonId)
    ).length;
    const totalAssigned = stAssignedLessons.length;
    const remainingLessons = Math.max(0, totalAssigned - stCompleted);
    const completionRatePct =
      totalAssigned > 0 ? Math.round((stCompleted / totalAssigned) * 100) : null;

    const stAttempts = uniqueAttempts
      .filter((a) => a.studentId === st.id)
      .sort(
        (a, b) =>
          new Date(a.submittedAt || a.startedAt).getTime() -
          new Date(b.submittedAt || b.startedAt).getTime()
      );
    const avgScore =
      stAttempts.length > 0
        ? Math.round(stAttempts.reduce((s, a) => s + a.percentage, 0) / stAttempts.length)
        : null;
    const bestScore =
      stAttempts.length > 0 ? Math.max(...stAttempts.map((a) => a.percentage)) : null;
    const trend = computePerformanceTrend(stAttempts.map((a) => a.percentage));

    const stMissedSessions = filteredSessions.filter(
      (s) => s.studentId === st.id && s.status === 'missed'
    ).length;
    const stAbsentCount = filteredAttendance.filter(
      (r) => r.studentId === st.id && r.status === 'absent'
    ).length;

    return {
      studentId: st.id,
      displayName: st.displayName,
      gradeName,
      points: st.points,
      completedLessons: stCompleted,
      remainingLessons,
      totalAssignedLessons: totalAssigned,
      completionRatePct,
      attemptsCount: stAttempts.length,
      averageScorePct: avgScore,
      bestScorePct: bestScore,
      trendDirection: trend.direction,
      trendDeltaPct: trend.deltaPct,
      trendLabelAr: trend.labelAr,
      _missedSessions: stMissedSessions,
      _absentCount: stAbsentCount,
      _trendObj: trend,
    };
  });

  const atRiskStudents = detectAtRiskStudents(
    studentPerformance.map((s) => ({
      studentId: s.studentId,
      displayName: s.displayName,
      gradeName: s.gradeName,
      attemptsCount: s.attemptsCount,
      averageScorePct: s.averageScorePct,
      completedLessonsCount: s.completedLessons,
      totalAssignedLessons: s.totalAssignedLessons,
      completionRatePct: s.completionRatePct,
      trend: s._trendObj,
      missedSessionsCount: s._missedSessions,
      absentCount: s._absentCount,
    }))
  );

  // 3. Exam Results & Hardest Questions
  const allPercentages = uniqueAttempts.map((a) => a.percentage);
  const highestScorePct = allPercentages.length > 0 ? Math.max(...allPercentages) : null;
  const lowestScorePct = allPercentages.length > 0 ? Math.min(...allPercentages) : null;
  const scoreDistribution = computeScoreDistribution(allPercentages);

  const byAssessment = filteredAssessments
    .map((asm) => {
      const asmAttempts = uniqueAttempts.filter((a) => a.assessmentId === asm.id);
      const subj = subjectMap.get(asm.subjectId);
      const gradeName =
        (subj?.gradeLevelId ? gradeMap.get(subj.gradeLevelId)?.name : null) ||
        subj?.gradeLevel ||
        '—';
      const pcts = asmAttempts.map((a) => a.percentage);
      return {
        assessmentId: asm.id,
        title: asm.title,
        subjectTitle: subj?.title || 'مادة دراسية',
        gradeName,
        attemptsCount: asmAttempts.length,
        averageScorePct:
          pcts.length > 0 ? Math.round(pcts.reduce((s, v) => s + v, 0) / pcts.length) : null,
        highestScorePct: pcts.length > 0 ? Math.max(...pcts) : null,
        lowestScorePct: pcts.length > 0 ? Math.min(...pcts) : null,
        passRatePct:
          asmAttempts.length > 0
            ? Math.round(
                (asmAttempts.filter((a) => a.passed).length / asmAttempts.length) * 100
              )
            : null,
      };
    })
    .sort((a, b) => b.attemptsCount - a.attemptsCount);

  const bySubject = filteredSubjects
    .map((subj) => {
      const subjAsmIds = new Set(
        filteredAssessments.filter((a) => a.subjectId === subj.id).map((a) => a.id)
      );
      const subjAttempts = uniqueAttempts.filter((a) => subjAsmIds.has(a.assessmentId));
      const gradeName =
        (subj.gradeLevelId ? gradeMap.get(subj.gradeLevelId)?.name : null) ||
        subj.gradeLevel ||
        '—';
      return {
        subjectId: subj.id,
        subjectTitle: subj.title,
        gradeName,
        attemptsCount: subjAttempts.length,
        averageScorePct:
          subjAttempts.length > 0
            ? Math.round(
                subjAttempts.reduce((s, a) => s + a.percentage, 0) / subjAttempts.length
              )
            : null,
        passRatePct:
          subjAttempts.length > 0
            ? Math.round(
                (subjAttempts.filter((a) => a.passed).length / subjAttempts.length) * 100
              )
            : null,
      };
    })
    .filter((s) => s.attemptsCount > 0 || filters.subjectId === s.subjectId);

  const hardestAnalysis = analyzeHardestQuestions({
    attempts: uniqueAttempts,
    questionsById: questionMap,
    subjectsById: subjectMap,
    assessmentsById: assessmentMap,
  });

  // 4. Curriculum Coverage
  const coveredLessonIdSet = new Set(
    uniqueProgressAll.filter((p) => p.status === 'completed').map((p) => p.lessonId)
  );
  const curriculumRows = filteredSubjects.map((subj) => {
    const subjUnits = filteredUnits.filter((u) => u.subjectId === subj.id);
    const subjLessons = filteredLessons.filter((l) => l.subjectId === subj.id);
    const subjPubLessons = subjLessons.filter((l) => l.status === 'published');
    const subjPubIds = new Set(subjPubLessons.map((l) => l.id));
    const subjCompletedProg = uniqueProgressAll.filter(
      (p) => p.status === 'completed' && subjPubIds.has(p.lessonId)
    );
    const distinctStudentsCompleted = new Set(subjCompletedProg.map((p) => p.studentId)).size;
    const eligibleStudents = filteredStudents.filter(
      (st) => !subj.gradeLevelId || !st.gradeLevelId || st.gradeLevelId === subj.gradeLevelId
    );
    const denom = eligibleStudents.length * subjPubLessons.length;
    const avgStudentCompletionPct =
      denom > 0 ? Math.min(100, Math.round((subjCompletedProg.length / denom) * 100)) : null;

    return {
      subjectId: subj.id,
      subjectTitle: subj.title,
      gradeName:
        (subj.gradeLevelId ? gradeMap.get(subj.gradeLevelId)?.name : null) || subj.gradeLevel,
      termName:
        (subj.academicTermId ? termMap.get(subj.academicTermId)?.name : null) || 'الفصل الدراسي',
      unitsCount: subjUnits.length,
      totalLessons: subjLessons.length,
      publishedLessons: subjPubLessons.length,
      remainingDraftLessons: Math.max(0, subjLessons.length - subjPubLessons.length),
      studentsCompletedAny: distinctStudentsCompleted,
      completedLessonInstances: subjCompletedProg.length,
      avgStudentCompletionPct,
    };
  });

  const publishedLessonsTotal = publishedFilteredLessons.length;
  const coveredLessonsByStudents = publishedFilteredLessons.filter((l) =>
    coveredLessonIdSet.has(l.id)
  ).length;
  const coverageRatePct =
    publishedLessonsTotal > 0
      ? Math.round((coveredLessonsByStudents / publishedLessonsTotal) * 100)
      : null;

  // 5. Schedule & Attendance (strictly real DB records; never fabricated)
  const activeSchedules = allSchedules.filter((sc) => {
    if (sc.status !== 'active') return false;
    if (filters.gradeLevelId && sc.gradeLevelId !== filters.gradeLevelId) return false;
    if (filters.academicTermId && sc.academicTermId !== filters.academicTermId) return false;
    return true;
  });
  const activeSchedIds = new Set(activeSchedules.map((s) => s.id));
  const filteredSlots = allScheduleEntries.filter((e) => {
    if (!activeSchedIds.has(e.scheduleId)) return false;
    if (filters.subjectId && e.subjectId !== filters.subjectId) return false;
    if (filters.teacherName && e.teacherName.trim() !== filters.teacherName) return false;
    return true;
  });

  const attendanceSummary = computeAttendanceMetrics(filteredAttendance);

  const attGradeAgg = new Map<
    string,
    { total: number; present: number; absent: number; late: number; excused: number }
  >();
  const attTeacherAgg = new Map<
    string,
    { total: number; present: number; absent: number; late: number }
  >();

  for (const r of filteredAttendance) {
    const st = studentMap.get(r.studentId);
    const gName =
      (r.gradeLevelId ? gradeMap.get(r.gradeLevelId)?.name : null) ||
      (st?.gradeLevelId ? gradeMap.get(st.gradeLevelId)?.name : null) ||
      st?.gradeLevel ||
      'غير محدد';
    const gEntry = attGradeAgg.get(gName) ?? {
      total: 0,
      present: 0,
      absent: 0,
      late: 0,
      excused: 0,
    };
    gEntry.total += 1;
    if (r.status === 'present') gEntry.present += 1;
    else if (r.status === 'absent') gEntry.absent += 1;
    else if (r.status === 'late') gEntry.late += 1;
    else if (r.status === 'excused') gEntry.excused += 1;
    attGradeAgg.set(gName, gEntry);

    if (r.teacherName && r.teacherName.trim()) {
      const tName = r.teacherName.trim();
      const tEntry = attTeacherAgg.get(tName) ?? { total: 0, present: 0, absent: 0, late: 0 };
      tEntry.total += 1;
      if (r.status === 'present') tEntry.present += 1;
      else if (r.status === 'absent') tEntry.absent += 1;
      else if (r.status === 'late') tEntry.late += 1;
      attTeacherAgg.set(tName, tEntry);
    }
  }

  const attendanceByGrade = Array.from(attGradeAgg.entries()).map(([gradeName, v]) => ({
    gradeName,
    ...v,
    attendanceRatePct: Math.round(((v.present + v.late) / v.total) * 100),
  }));

  const attendanceByTeacher = Array.from(attTeacherAgg.entries()).map(([teacherName, v]) => ({
    teacherName,
    ...v,
    attendanceRatePct: Math.round(((v.present + v.late) / v.total) * 100),
  }));

  const recentAttendanceRecords = filteredAttendance.slice(0, 40).map((r) => {
    const st = studentMap.get(r.studentId);
    const subj = r.subjectId ? subjectMap.get(r.subjectId) : null;
    const gName =
      (r.gradeLevelId ? gradeMap.get(r.gradeLevelId)?.name : null) ||
      (st?.gradeLevelId ? gradeMap.get(st.gradeLevelId)?.name : null) ||
      st?.gradeLevel ||
      '—';
    return {
      id: r.id,
      studentId: r.studentId,
      studentName: st?.displayName || `طالب #${r.studentId}`,
      gradeName: gName,
      subjectTitle: subj?.title || 'حصة عامة',
      teacherName: r.teacherName || 'غير محدد',
      sessionDate: r.sessionDate,
      status: r.status as AttendanceStatus,
      notes: r.notes || '',
    };
  });

  // 7. Platform Usage
  const activeActorIds = new Set<number>();
  for (const l of allAuditLogs) {
    if (l.actorUserId && isDateInRange(l.createdAt, filters.range)) {
      activeActorIds.add(l.actorUserId);
    }
  }
  for (const a of uniqueAttempts) {
    const st = studentMap.get(a.studentId);
    if (st) activeActorIds.add(st.userId);
  }
  for (const p of progressInPeriod) {
    const st = studentMap.get(p.studentId);
    if (st) activeActorIds.add(st.userId);
  }

  const progressEventsInPeriod = allProgressEvents.filter(
    (e) => filteredStudentIds.has(e.studentId) && isDateInRange(e.serverTimestamp, filters.range)
  );
  const certsInPeriod = allCerts.filter(
    (c) => filteredStudentIds.has(c.studentId) && isDateInRange(c.issuedAt, filters.range)
  );

  // 8. Guardian Messages (strictly metadata & SLA — zero message body text!)
  const threadsInPeriod = allSupportThreads.filter((t) => {
    if (filters.studentId && t.studentId !== filters.studentId) return false;
    return isDateInRange(t.createdAt, filters.range);
  });
  const threadIdsInPeriod = new Set(threadsInPeriod.map((t) => t.id));
  const msgsForPeriodThreads = allSupportMsgs.filter((m) => threadIdsInPeriod.has(m.threadId));
  const guardianMessagesMetrics = computeGuardianMessagesMetrics({
    threads: threadsInPeriod,
    messages: msgsForPeriodThreads,
    now,
  });

  // Grounded Smart Analytical Insights
  const insights = buildAdminSmartInsights({
    totalStudents: filteredStudents.length,
    publishedLessons: publishedLessonsTotal,
    completedLessonsCount: completedInPeriod.length,
    attemptsCount: uniqueAttempts.length,
    averageScorePct: overviewAvgScore,
    passRatePct: overviewPassRate,
    atRiskCount: atRiskStudents.length,
    hardestQuestion: hardestAnalysis.items[0] ?? null,
    overdueGuardianThreads: guardianMessagesMetrics.overdueThreads,
    hasAttendanceData: attendanceSummary.hasAttendanceData,
    attendanceRatePct: attendanceSummary.attendanceRatePct,
  });

  return {
    meta: {
      title: 'تقرير التحليلات والأداء العام — إدارة منصة فَهيم',
      scopeRole: 'admin' as const,
      periodPreset: filters.range.preset,
      periodLabelAr: filters.range.labelAr,
      fromIso: filters.range.fromIso,
      toIso: filters.range.toIso,
      generatedAt: now.toISOString(),
      dataSource: 'قاعدة بيانات منصة فَهيم المباشرة',
    },
    filters: {
      grades: allGrades.map((g) => ({ id: g.id, name: g.name })),
      terms: allTerms.map((t) => ({ id: t.id, name: t.name })),
      subjects: allSubjects.map((s) => ({
        id: s.id,
        title: s.title,
        gradeLevelId: s.gradeLevelId,
        academicTermId: s.academicTermId,
      })),
      students: allStudents.map((s) => ({
        id: s.id,
        displayName: s.displayName,
        gradeLevelId: s.gradeLevelId,
        gradeName:
          (s.gradeLevelId ? gradeMap.get(s.gradeLevelId)?.name : null) || s.gradeLevel,
      })),
      assessments: allAssessments.map((a) => ({
        id: a.id,
        title: a.title,
        subjectId: a.subjectId,
      })),
      teachers: availableTeachers,
    },
    insights,
    overview: {
      totalUsers: allUsers.length,
      totalStudents: filteredStudents.length,
      totalGuardians: allGuardians.length,
      totalStaff: staffUserIds.size,
      publishedLessons: publishedLessonsTotal,
      draftLessons: Math.max(0, filteredLessons.length - publishedLessonsTotal),
      completedLessonsEvents: completedInPeriod.length,
      publishedAssessments: filteredAssessments.filter((a) => a.status === 'published').length,
      attemptsCount: uniqueAttempts.length,
      averageScorePct: overviewAvgScore,
      passRatePct: overviewPassRate,
      performanceTimeline,
      gradeProgressBars,
    },
    studentPerformance: studentPerformance.map(
      ({ _missedSessions, _absentCount, _trendObj, ...clean }) => clean
    ),
    examResults: {
      totalAttempts: uniqueAttempts.length,
      averageScorePct: overviewAvgScore,
      highestScorePct,
      lowestScorePct,
      passRatePct: overviewPassRate,
      scoreDistribution,
      byAssessment,
      bySubject,
      hasQuestionAnswerData: hardestAnalysis.hasAnswerData,
      hardestQuestions: hardestAnalysis.items.slice(0, 20),
    },
    curriculumCoverage: {
      summary: {
        totalUnits: filteredUnits.length,
        totalLessons: filteredLessons.length,
        publishedLessons: publishedLessonsTotal,
        draftLessons: Math.max(0, filteredLessons.length - publishedLessonsTotal),
        coveredLessonsByStudents,
        coverageRatePct,
      },
      rows: curriculumRows,
    },
    scheduleAndAttendance: {
      sessionsSummary: {
        totalSessions: filteredSessions.length,
        scheduledCount: filteredSessions.filter(
          (s) => s.status === 'upcoming' || s.status === 'preview_available'
        ).length,
        completedCount: filteredSessions.filter((s) => s.status === 'completed').length,
        missedCount: filteredSessions.filter((s) => s.status === 'missed').length,
        cancelledCount: filteredSessions.filter((s) => s.status === 'cancelled').length,
        activeWeeklyClassSchedules: activeSchedules.length,
        weeklySlotsCount: filteredSlots.length,
      },
      attendanceSummary,
      attendanceByGrade,
      attendanceByTeacher,
      recentAttendanceRecords,
    },
    atRiskStudents,
    platformUsage: {
      activeUsersInPeriod: activeActorIds.size,
      lessonsOpenedCount:
        progressInPeriod.length +
        progressEventsInPeriod.filter(
          (e) => e.eventType === 'preview_open' || e.eventType === 'session_start'
        ).length,
      lessonsCompletedCount: completedInPeriod.length,
      assessmentsSubmittedCount: uniqueAttempts.length,
      aiInteractionsCount: aiConvsInPeriod.length + aiRunsInPeriod.length,
      certificatesIssuedCount: certsInPeriod.length,
      dailyActivity,
    },
    guardianMessages: {
      ...guardianMessagesMetrics,
      privacyNote:
        'تُعرض الإحصاءات التجميعية وأوقات الاستجابة فقط دون إظهار محتوى رسائل أولياء الأمور حفاظاً على الخصوصية.',
    },
  };
}

async function computePersonalReportData(params: {
  studentId: number;
  scopeRole: 'learner' | 'guardian';
  periodModeRaw?: unknown;
  rangeRaw?: unknown;
  fromRaw?: unknown;
  toRaw?: unknown;
  subjectId: number | null;
  now: Date;
}) {
  const { studentId, scopeRole, subjectId, now } = params;
  const periodMode: 'weekly' | 'monthly' | 'custom' =
    params.periodModeRaw === 'weekly'
      ? 'weekly'
      : params.periodModeRaw === 'custom'
        ? 'custom'
        : 'monthly';

  const effectiveRange =
    params.rangeRaw !== undefined && params.rangeRaw !== ''
      ? params.rangeRaw
      : periodMode === 'weekly'
        ? '7d'
        : '30d';

  const range = resolveReportDateRange({
    range: effectiveRange,
    from: params.fromRaw,
    to: params.toRaw,
    now,
  });

  const [
    spRows,
    scope,
    allGrades,
    allSubjects,
    allUnits,
    pubLessons,
    pubAssessments,
    progRows,
    attemptRows,
    skillRows,
    badgeRows,
    certRows,
  ] = await Promise.all([
    db.select().from(studentProfiles).where(eq(studentProfiles.id, studentId)).limit(1),
    getStudentAccessScope(studentId),
    db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
    db.select().from(subjects).orderBy(asc(subjects.sortOrder), asc(subjects.id)),
    db.select().from(units).orderBy(asc(units.sortOrder), asc(units.id)),
    db
      .select()
      .from(lessons)
      .where(eq(lessons.status, 'published'))
      .orderBy(asc(lessons.sortOrder), asc(lessons.id)),
    db
      .select()
      .from(assessments)
      .where(eq(assessments.status, 'published'))
      .orderBy(desc(assessments.createdAt)),
    db.select().from(learningProgress).where(eq(learningProgress.studentId, studentId)),
    db
      .select()
      .from(attempts)
      .where(eq(attempts.studentId, studentId))
      .orderBy(asc(attempts.submittedAt)),
    db.select().from(skillMastery).where(eq(skillMastery.studentId, studentId)),
    db.select().from(achievements).where(eq(achievements.studentId, studentId)),
    db.select().from(certificates).where(eq(certificates.studentId, studentId)),
  ]);

  const sp = spRows[0];
  if (!sp) return null;

  const gradeMap = new Map(allGrades.map((g) => [g.id, g]));
  const matchedGrade =
    (sp.gradeLevelId ? gradeMap.get(sp.gradeLevelId) : null) ??
    allGrades.find((g) => g.name === sp.gradeLevel) ??
    null;

  const accessibleSubjects = allSubjects.filter((s) =>
    canStudentAccessCurriculumItem({
      isEditor: false,
      studentGradeLevelId: scope.studentGradeLevelId,
      enrollments: scope.enrollments,
      item: {
        gradeLevelId: s.gradeLevelId,
        academicTermId: s.academicTermId,
        subjectId: s.id,
        status: s.status,
      },
    })
  );

  const scopedSubjects = subjectId
    ? accessibleSubjects.filter((s) => s.id === subjectId)
    : accessibleSubjects;
  const scopedSubjectIds = new Set(scopedSubjects.map((s) => s.id));
  const subjectMap = new Map(allSubjects.map((s) => [s.id, s]));

  const scopedLessons = pubLessons.filter((l) => scopedSubjectIds.has(l.subjectId));
  const scopedLessonIds = new Set(scopedLessons.map((l) => l.id));

  const uniqueProg = dedupeByKey(progRows, (p) => `${p.studentId}:${p.lessonId}`).filter((p) =>
    scopedLessonIds.has(p.lessonId)
  );
  const completedLessonIds = new Set(
    uniqueProg.filter((p) => p.status === 'completed').map((p) => p.lessonId)
  );
  const completedInPeriod = uniqueProg.filter(
    (p) => p.status === 'completed' && isDateInRange(p.completedAt || p.updatedAt, range)
  );

  const scopedAssessments = pubAssessments.filter((a) => scopedSubjectIds.has(a.subjectId));
  const assessmentMap = new Map(pubAssessments.map((a) => [a.id, a]));
  const scopedAsmIds = new Set(scopedAssessments.map((a) => a.id));

  const uniqueAttemptsAll = dedupeByKey(attemptRows, (a) => String(a.id)).filter(
    (a) => scopedAsmIds.has(a.assessmentId) && (a.status === 'graded' || a.status === 'submitted')
  );
  const attemptsInPeriod = uniqueAttemptsAll.filter((a) =>
    isDateInRange(a.submittedAt || a.startedAt, range)
  );

  const avgScore =
    attemptsInPeriod.length > 0
      ? Math.round(
          attemptsInPeriod.reduce((s, a) => s + a.percentage, 0) / attemptsInPeriod.length
        )
      : null;
  const bestScore =
    attemptsInPeriod.length > 0
      ? Math.max(...attemptsInPeriod.map((a) => a.percentage))
      : null;
  const passRate =
    attemptsInPeriod.length > 0
      ? Math.round(
          (attemptsInPeriod.filter((a) => a.passed).length / attemptsInPeriod.length) * 100
        )
      : null;

  const trend = computePerformanceTrend(attemptsInPeriod.map((a) => a.percentage));
  const scoreDistribution = computeScoreDistribution(attemptsInPeriod.map((a) => a.percentage));

  // Timeline
  const tMap = new Map<string, { sum: number; cnt: number; lessons: number }>();
  const touch = (k: string) => {
    let b = tMap.get(k);
    if (!b) {
      b = { sum: 0, cnt: 0, lessons: 0 };
      tMap.set(k, b);
    }
    return b;
  };
  for (const a of attemptsInPeriod) {
    const dt = a.submittedAt || a.startedAt;
    if (!dt) continue;
    const b = touch(formatDayBucket(new Date(dt)));
    b.sum += a.percentage;
    b.cnt += 1;
  }
  for (const p of completedInPeriod) {
    const dt = p.completedAt || p.updatedAt;
    if (!dt) continue;
    const b = touch(formatDayBucket(new Date(dt)));
    b.lessons += 1;
  }
  const performanceTimeline = Array.from(tMap.keys())
    .sort()
    .slice(-14)
    .map((date) => {
      const b = tMap.get(date)!;
      return {
        date,
        label: formatArabicShortDay(date),
        avgScorePct: b.cnt > 0 ? Math.round(b.sum / b.cnt) : null,
        attemptsCount: b.cnt,
        completedLessonsCount: b.lessons,
      };
    });

  // Subject & Unit progress
  const subjectAndUnitProgress = scopedSubjects.map((subj) => {
    const sLessons = scopedLessons.filter((l) => l.subjectId === subj.id);
    const sCompleted = sLessons.filter((l) => completedLessonIds.has(l.id)).length;
    const sAsmIds = new Set(
      scopedAssessments.filter((a) => a.subjectId === subj.id).map((a) => a.id)
    );
    const sAttempts = attemptsInPeriod.filter((a) => sAsmIds.has(a.assessmentId));
    const sUnits = allUnits
      .filter((u) => u.subjectId === subj.id)
      .map((u) => {
        const uLessons = sLessons.filter((l) => l.unitId === u.id);
        const uComp = uLessons.filter((l) => completedLessonIds.has(l.id)).length;
        return {
          unitId: u.id,
          unitTitle: u.title,
          completedLessons: uComp,
          totalLessons: uLessons.length,
          progressPct:
            uLessons.length > 0 ? Math.round((uComp / uLessons.length) * 100) : null,
        };
      });

    return {
      subjectId: subj.id,
      subjectTitle: subj.title,
      color: subj.color || '#0F766E',
      completedLessons: sCompleted,
      totalLessons: sLessons.length,
      progressPct: sLessons.length > 0 ? Math.round((sCompleted / sLessons.length) * 100) : null,
      averageScorePct:
        sAttempts.length > 0
          ? Math.round(sAttempts.reduce((s, a) => s + a.percentage, 0) / sAttempts.length)
          : null,
      units: sUnits,
    };
  });

  // Skills scoped to filtered subjects
  const scopedSkills = skillRows
    .filter((sk) => scopedSubjectIds.has(sk.subjectId))
    .map((sk) => ({
      skillTag: sk.skillTag,
      subjectTitle: subjectMap.get(sk.subjectId)?.title || 'مادة دراسية',
      masteryPct: sk.masteryPct,
      correctCount: sk.correctCount,
      totalCount: sk.totalCount,
    }))
    .sort((a, b) => b.masteryPct - a.masteryPct);

  const strengths = scopedSkills.filter((s) => s.masteryPct >= 75);
  const needsImprovement = scopedSkills
    .filter((s) => s.masteryPct < 75)
    .sort((a, b) => a.masteryPct - b.masteryPct);

  // Upcoming exams (strictly read-only metadata, zero questions/answers)
  const attemptsByAsm = new Map<number, typeof uniqueAttemptsAll>();
  for (const att of uniqueAttemptsAll) {
    const arr = attemptsByAsm.get(att.assessmentId) ?? [];
    arr.push(att);
    attemptsByAsm.set(att.assessmentId, arr);
  }
  const upcomingExams = scopedAssessments
    .map((asm) => {
      const attList = attemptsByAsm.get(asm.id) ?? [];
      const passed = attList.some((a) => a.passed);
      const timing = classifyExamTiming({
        dueAt: asm.dueAt,
        now,
        attemptsCount: attList.length,
        maxAttempts: asm.maxAttempts,
        passed,
      });
      return {
        id: asm.id,
        title: asm.title,
        subjectTitle: subjectMap.get(asm.subjectId)?.title || 'مادة دراسية',
        dueAt: asm.dueAt ? asm.dueAt.toISOString() : null,
        durationMinutes: asm.durationMinutes,
        passingScore: asm.passingScore,
        timingStatus: timing.status,
        timingLabelAr: timing.labelAr,
        daysRemaining: timing.daysRemaining,
      };
    })
    .filter((e) => e.timingStatus !== 'completed')
    .sort((a, b) => {
      if (a.dueAt && b.dueAt) return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
      if (a.dueAt) return -1;
      if (b.dueAt) return 1;
      return 0;
    })
    .map(({ timingStatus: _ts, ...rest }) => rest);

  const totalAssignedLessons = scopedLessons.length;
  const completedLessons = scopedLessons.filter((l) => completedLessonIds.has(l.id)).length;
  const remainingLessons = Math.max(0, totalAssignedLessons - completedLessons);
  const completionRatePct =
    totalAssignedLessons > 0 ? Math.round((completedLessons / totalAssignedLessons) * 100) : null;

  const insights = buildStudentSmartInsights({
    studentName: sp.displayName,
    completedLessonsCount: completedLessons,
    totalAssignedLessons,
    completionRatePct,
    attemptsCount: attemptsInPeriod.length,
    averageScorePct: avgScore,
    trend,
    strongSkills: strengths,
    weakSkills: needsImprovement,
    upcomingExamsCount: upcomingExams.length,
  });

  return {
    meta: {
      title: `التقرير التعليمي التحليلي — ${sp.displayName}`,
      scopeRole,
      periodPreset: range.preset,
      periodLabelAr: range.labelAr,
      fromIso: range.fromIso,
      toIso: range.toIso,
      generatedAt: now.toISOString(),
      dataSource: 'سجلات التعلم والاختبارات الفعلية في منصة فَهيم',
    },
    periodMode,
    student: {
      studentId: sp.id,
      displayName: sp.displayName,
      gradeName: matchedGrade?.name || sp.gradeLevel,
      stageLabel: getStageLabelAr(matchedGrade?.stage, matchedGrade?.name || sp.gradeLevel),
      points: sp.points,
      streakDays: sp.streakDays,
    },
    filters: {
      subjects: accessibleSubjects.map((s) => ({ id: s.id, title: s.title })),
    },
    insights,
    summary: {
      completedLessons,
      remainingLessons,
      totalAssignedLessons,
      completionRatePct,
      attemptsCount: attemptsInPeriod.length,
      averageScorePct: avgScore,
      bestScorePct: bestScore,
      passRatePct: passRate,
      upcomingExamsCount: upcomingExams.length,
      achievementsCount: badgeRows.length,
      certificatesCount: certRows.length,
      trendDirection: trend.direction,
      trendDeltaPct: trend.deltaPct,
      trendLabelAr: trend.labelAr,
    },
    performanceTimeline,
    scoreDistribution,
    subjectAndUnitProgress,
    examResults: attemptsInPeriod
      .slice()
      .reverse()
      .map((a) => {
        const asm = assessmentMap.get(a.assessmentId);
        return {
          attemptId: a.id,
          assessmentId: a.assessmentId,
          assessmentTitle: asm?.title || 'اختبار',
          subjectTitle: (asm ? subjectMap.get(asm.subjectId)?.title : null) || 'مادة دراسية',
          score: a.score,
          maxScore: a.maxScore,
          percentage: a.percentage,
          passed: a.passed,
          submittedAt: (a.submittedAt || a.startedAt).toISOString(),
        };
      }),
    skills: {
      strengths,
      needsImprovement,
    },
    upcomingExams,
  };
}

// ---------------------------------------------------------------------------
// 1. Admin Comprehensive Reports (STRICTLY admin ONLY — blocks content_manager!)
// ---------------------------------------------------------------------------
router.get(
  '/admin',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const now = new Date();
      const filters = parseAdminFilters(req.query as Record<string, unknown>, now);
      const data = await computeAdminReportsData(filters, now);
      res.json(data);
    } catch (err) {
      console.error('GET /api/reports/admin error:', err);
      res.status(500).json({ error: 'تعذر تحميل تقارير الإدارة التحليلية.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 2. Real Attendance Recording Endpoint (Admin ONLY, deduplicated upsert)
// ---------------------------------------------------------------------------
const VALID_ATTENDANCE_STATUSES = new Set<AttendanceStatus>([
  'present',
  'absent',
  'late',
  'excused',
]);
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

router.post(
  '/admin/attendance',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const body = (req.body || {}) as Record<string, unknown>;
      const studentId = parsePositiveInt(body.studentId);
      const subjectId = parsePositiveInt(body.subjectId);
      const sessionDate = typeof body.sessionDate === 'string' ? body.sessionDate.trim() : '';
      const status = typeof body.status === 'string' ? body.status.trim() : '';
      const teacherName =
        typeof body.teacherName === 'string' ? body.teacherName.trim().slice(0, 120) : '';
      const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 400) : '';

      if (!studentId || !ISO_DATE_PATTERN.test(sessionDate)) {
        return res.status(400).json({
          error: 'يرجى تحديد الطالب وتاريخ الحصة بصيغة صحيحة (YYYY-MM-DD).',
        });
      }
      if (!VALID_ATTENDANCE_STATUSES.has(status as AttendanceStatus)) {
        return res.status(400).json({
          error: 'حالة الحضور غير صالحة. القيم المسموحة: حاضر، غائب، متأخر، بعذر.',
        });
      }

      const [st] = await db
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.id, studentId))
        .limit(1);
      if (!st) {
        return res.status(404).json({ error: 'ملف الطالب المحدد غير موجود.' });
      }

      let resolvedSubjectId: number | null = null;
      if (subjectId) {
        const [subj] = await db
          .select({ id: subjects.id })
          .from(subjects)
          .where(eq(subjects.id, subjectId))
          .limit(1);
        if (!subj) {
          return res.status(404).json({ error: 'المادة الدراسية المحددة غير موجودة.' });
        }
        resolvedSubjectId = subj.id;
      }

      // Check for existing duplicate record (studentId + sessionDate + subjectId)
      const existingRows = await db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.studentId, studentId),
            eq(attendanceRecords.sessionDate, sessionDate)
          )
        );
      const matchedExisting = existingRows.find(
        (r) => (r.subjectId ?? null) === resolvedSubjectId
      );

      let saved;
      if (matchedExisting) {
        const updated = await db
          .update(attendanceRecords)
          .set({
            status,
            teacherName,
            notes,
            gradeLevelId: st.gradeLevelId,
            recordedBy: ctx.userId,
            updatedAt: new Date(),
          })
          .where(eq(attendanceRecords.id, matchedExisting.id))
          .returning();
        saved = updated[0];
      } else {
        const inserted = await db
          .insert(attendanceRecords)
          .values({
            studentId,
            gradeLevelId: st.gradeLevelId,
            subjectId: resolvedSubjectId,
            sessionDate,
            teacherName,
            status,
            notes,
            recordedBy: ctx.userId,
          })
          .returning();
        saved = inserted[0];
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: 'admin',
        action: matchedExisting ? 'attendance.update' : 'attendance.create',
        entityType: 'attendance_record',
        entityId: String(saved.id),
        details: { studentId, subjectId: resolvedSubjectId, sessionDate, status },
      });

      res.status(matchedExisting ? 200 : 201).json({
        record: saved,
        message: matchedExisting
          ? 'تم تحديث سجل الحضور بنجاح دون تكرار.'
          : 'تم تسجيل الحضور الفعلي بنجاح وتحديث التقرير.',
      });
    } catch (err) {
      console.error('POST /api/reports/admin/attendance error:', err);
      res.status(500).json({ error: 'تعذر حفظ سجل الحضور.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 3. Student Personal Smart Report (Self-Only)
// ---------------------------------------------------------------------------
router.get(
  '/student',
  requireAuth,
  forbidGuardianOnlyLearningTools,
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const studentId = ctx.activeStudentId;
      if (!studentId) {
        return res.status(404).json({ error: 'لا يوجد ملف طالب نشط لهذا الحساب.' });
      }
      const now = new Date();
      const data = await computePersonalReportData({
        studentId,
        scopeRole: 'learner',
        periodModeRaw: req.query.periodMode,
        rangeRaw: req.query.range,
        fromRaw: req.query.from,
        toRaw: req.query.to,
        subjectId: parsePositiveInt(req.query.subjectId),
        now,
      });
      if (!data) {
        return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
      }
      res.json(data);
    } catch (err) {
      console.error('GET /api/reports/student error:', err);
      res.status(500).json({ error: 'تعذر تحميل تقرير الطالب التحليلي.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 4. Guardian Child Smart Report (Live DB link verification — strict child isolation)
// ---------------------------------------------------------------------------
router.get(
  '/guardian/children/:studentId',
  requireAuth,
  requireRoles(['guardian']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const studentId = parsePositiveInt(req.params.studentId);
      if (!studentId) {
        return res.status(400).json({ error: 'معرّف الطالب غير صالح.' });
      }

      const activeLink = await verifyActiveGuardianChildLinkInDb(
        ctx.guardianProfileId,
        studentId
      );
      if (!activeLink) {
        return res.status(403).json({
          error: 'غير مصرح لك بالاطلاع على تقارير هذا الطالب. يمكنك عرض تقارير أبنائك المرتبطين بحسابك فقط.',
        });
      }

      const now = new Date();
      const data = await computePersonalReportData({
        studentId,
        scopeRole: 'guardian',
        periodModeRaw: req.query.periodMode,
        rangeRaw: req.query.range,
        fromRaw: req.query.from,
        toRaw: req.query.to,
        subjectId: parsePositiveInt(req.query.subjectId),
        now,
      });
      if (!data) {
        return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
      }
      res.json(data);
    } catch (err) {
      console.error('GET /api/reports/guardian/children/:studentId error:', err);
      res.status(500).json({ error: 'تعذر تحميل التقرير التحليلي للابن.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 5. Real Excel (.xlsx) Export with Strict Server-Side RBAC Re-Verification
// ---------------------------------------------------------------------------
function addMetaHeader(
  ws: ExcelJS.Worksheet,
  meta: { title: string; periodLabelAr: string; generatedAt: string; dataSource: string }
) {
  ws.views = [{ rightToLeft: true }];
  ws.addRow([meta.title]).font = { bold: true, size: 14 };
  ws.addRow(['الفترة الزمنية:', meta.periodLabelAr]);
  ws.addRow(['تاريخ الإنشاء:', new Date(meta.generatedAt).toLocaleString('ar-SA')]);
  ws.addRow(['مصدر البيانات:', meta.dataSource]);
  ws.addRow([]);
}

function styleTableHeader(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F766E' },
    };
  });
}

router.post('/export/excel', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const body = (req.body || {}) as Record<string, unknown>;
    const scope = String(body.scope || '');
    const now = new Date();

    const wb = new ExcelJS.Workbook();
    wb.creator = 'FAHEEM AI';
    wb.created = now;

    if (scope === 'admin') {
      if (!ctx.roles.includes('admin')) {
        return res.status(403).json({
          error: 'غير مصرح لك بتصدير تقارير الإدارة العامة.',
        });
      }
      const filters = parseAdminFilters(body, now);
      const report = await computeAdminReportsData(filters, now);

      const wsOverview = wb.addWorksheet('ملخص الأداء العام');
      addMetaHeader(wsOverview, report.meta);
      styleTableHeader(wsOverview.addRow(['المؤشر', 'القيمة']));
      wsOverview.addRow(['إجمالي المستخدمين', report.overview.totalUsers]);
      wsOverview.addRow(['عدد الطلاب ضمن التصفية', report.overview.totalStudents]);
      wsOverview.addRow(['الدروس المنشورة', report.overview.publishedLessons]);
      wsOverview.addRow(['إكمالات الدروس في الفترة', report.overview.completedLessonsEvents]);
      wsOverview.addRow(['الاختبارات المنشورة', report.overview.publishedAssessments]);
      wsOverview.addRow(['محاولات الاختبارات', report.overview.attemptsCount]);
      wsOverview.addRow([
        'متوسط الدرجات',
        report.overview.averageScorePct !== null ? `${report.overview.averageScorePct}%` : 'لا توجد بيانات كافية',
      ]);
      wsOverview.addRow([
        'نسبة النجاح',
        report.overview.passRatePct !== null ? `${report.overview.passRatePct}%` : 'لا توجد بيانات كافية',
      ]);
      wsOverview.addRow([
        'نسبة الحضور الفعلية',
        report.scheduleAndAttendance.attendanceSummary.attendanceRatePct !== null
          ? `${report.scheduleAndAttendance.attendanceSummary.attendanceRatePct}%`
          : 'لم يُسجل بعد',
      ]);
      wsOverview.columns = [{ width: 32 }, { width: 28 }];

      const wsStudents = wb.addWorksheet('أداء الطلاب');
      addMetaHeader(wsStudents, report.meta);
      styleTableHeader(
        wsStudents.addRow([
          'الطالب',
          'الصف',
          'الدروس المكتملة',
          'المتبقية',
          'نسبة الإكمال',
          'محاولات الاختبار',
          'متوسط الدرجات',
          'النقاط',
          'الاتجاه',
        ])
      );
      for (const s of report.studentPerformance) {
        wsStudents.addRow([
          s.displayName,
          s.gradeName,
          s.completedLessons,
          s.remainingLessons,
          s.completionRatePct !== null ? `${s.completionRatePct}%` : 'لا توجد بيانات كافية',
          s.attemptsCount,
          s.averageScorePct !== null ? `${s.averageScorePct}%` : 'لم يُسجل بعد',
          s.points,
          s.trendLabelAr,
        ]);
      }
      wsStudents.columns = [
        { width: 24 },
        { width: 18 },
        { width: 15 },
        { width: 12 },
        { width: 15 },
        { width: 16 },
        { width: 16 },
        { width: 12 },
        { width: 22 },
      ];

      const wsExams = wb.addWorksheet('نتائج الاختبارات');
      addMetaHeader(wsExams, report.meta);
      styleTableHeader(
        wsExams.addRow([
          'الاختبار',
          'المادة',
          'الصف',
          'المحاولات',
          'المتوسط',
          'أعلى درجة',
          'أقل درجة',
          'نسبة النجاح',
        ])
      );
      for (const ex of report.examResults.byAssessment) {
        wsExams.addRow([
          ex.title,
          ex.subjectTitle,
          ex.gradeName,
          ex.attemptsCount,
          ex.averageScorePct !== null ? `${ex.averageScorePct}%` : 'لا توجد بيانات',
          ex.highestScorePct !== null ? `${ex.highestScorePct}%` : '—',
          ex.lowestScorePct !== null ? `${ex.lowestScorePct}%` : '—',
          ex.passRatePct !== null ? `${ex.passRatePct}%` : '—',
        ]);
      }
      wsExams.columns = [
        { width: 28 },
        { width: 20 },
        { width: 18 },
        { width: 12 },
        { width: 14 },
        { width: 14 },
        { width: 14 },
        { width: 14 },
      ];

      const wsCurr = wb.addWorksheet('تغطية المناهج');
      addMetaHeader(wsCurr, report.meta);
      styleTableHeader(
        wsCurr.addRow([
          'المادة',
          'الصف',
          'الفصل',
          'الوحدات',
          'المنشور',
          'المسودات المتبقية',
          'متوسط إنجاز الطلاب',
        ])
      );
      for (const c of report.curriculumCoverage.rows) {
        wsCurr.addRow([
          c.subjectTitle,
          c.gradeName,
          c.termName,
          c.unitsCount,
          c.publishedLessons,
          c.remainingDraftLessons,
          c.avgStudentCompletionPct !== null ? `${c.avgStudentCompletionPct}%` : 'لا توجد بيانات',
        ]);
      }
      wsCurr.columns = [
        { width: 24 },
        { width: 18 },
        { width: 18 },
        { width: 12 },
        { width: 12 },
        { width: 16 },
        { width: 20 },
      ];

      const wsRisk = wb.addWorksheet('طلاب يحتاجون متابعة');
      addMetaHeader(wsRisk, report.meta);
      styleTableHeader(wsRisk.addRow(['الطالب', 'الصف', 'الأولوية', 'المتوسط', 'الإكمال', 'الأسباب']));
      for (const r of report.atRiskStudents) {
        wsRisk.addRow([
          r.displayName,
          r.gradeName,
          r.priorityLabelAr,
          r.averageScorePct !== null ? `${r.averageScorePct}%` : '—',
          r.completionRatePct !== null ? `${r.completionRatePct}%` : '—',
          r.reasons.join(' | '),
        ]);
      }
      wsRisk.columns = [
        { width: 22 },
        { width: 18 },
        { width: 16 },
        { width: 14 },
        { width: 14 },
        { width: 55 },
      ];
    } else if (scope === 'student' || scope === 'guardian') {
      let targetStudentId: number | null = null;
      if (scope === 'student') {
        if (!ctx.activeStudentId || (ctx.roles.includes('guardian') && !ctx.roles.includes('learner') && !ctx.roles.includes('admin'))) {
          return res.status(403).json({ error: 'غير مصرح لك بتصدير تقرير الطالب.' });
        }
        targetStudentId = ctx.activeStudentId;
      } else {
        if (!ctx.roles.includes('guardian')) {
          return res.status(403).json({ error: 'غير مصرح لك بتصدير تقارير ولي الأمر.' });
        }
        const reqChildId = parsePositiveInt(body.studentId);
        if (!reqChildId) {
          return res.status(400).json({ error: 'يرجى تحديد الابن المطلوب تصدير تقريره.' });
        }
        const activeLink = await verifyActiveGuardianChildLinkInDb(
          ctx.guardianProfileId,
          reqChildId
        );
        if (!activeLink) {
          return res.status(403).json({ error: 'غير مصرح لك بتصدير بيانات هذا الطالب.' });
        }
        targetStudentId = reqChildId;
      }

      const personal = await computePersonalReportData({
        studentId: targetStudentId,
        scopeRole: scope === 'guardian' ? 'guardian' : 'learner',
        periodModeRaw: body.periodMode,
        rangeRaw: body.range,
        fromRaw: body.from,
        toRaw: body.to,
        subjectId: parsePositiveInt(body.subjectId),
        now,
      });
      if (!personal) {
        return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
      }

      const wsSummary = wb.addWorksheet('ملخص التقرير');
      addMetaHeader(wsSummary, personal.meta);
      styleTableHeader(wsSummary.addRow(['المؤشر', 'القيمة']));
      wsSummary.addRow(['اسم الطالب', personal.student.displayName]);
      wsSummary.addRow(['الصف الدراسي', personal.student.gradeName]);
      wsSummary.addRow([
        'الدروس المكتملة',
        `${personal.summary.completedLessons} من ${personal.summary.totalAssignedLessons}`,
      ]);
      wsSummary.addRow([
        'نسبة الإنجاز',
        personal.summary.completionRatePct !== null
          ? `${personal.summary.completionRatePct}%`
          : 'لا توجد بيانات كافية',
      ]);
      wsSummary.addRow([
        'متوسط الاختبارات',
        personal.summary.averageScorePct !== null
          ? `${personal.summary.averageScorePct}%`
          : 'لم يُسجل بعد',
      ]);
      wsSummary.addRow(['مسار الأداء', personal.summary.trendLabelAr]);
      wsSummary.addRow(['النقاط', personal.student.points]);
      wsSummary.columns = [{ width: 28 }, { width: 32 }];

      const wsGrades = wb.addWorksheet('نتائج الاختبارات');
      addMetaHeader(wsGrades, personal.meta);
      styleTableHeader(wsGrades.addRow(['الاختبار', 'المادة', 'الدرجة', 'النسبة', 'الحالة', 'التاريخ']));
      for (const g of personal.examResults) {
        wsGrades.addRow([
          g.assessmentTitle,
          g.subjectTitle,
          `${g.score}/${g.maxScore}`,
          `${g.percentage}%`,
          g.passed ? 'ناجح' : 'يحتاج مراجعة',
          new Date(g.submittedAt).toLocaleDateString('ar-SA'),
        ]);
      }
      wsGrades.columns = [
        { width: 28 },
        { width: 20 },
        { width: 12 },
        { width: 12 },
        { width: 16 },
        { width: 18 },
      ];

      const wsProg = wb.addWorksheet('التقدم في المواد');
      addMetaHeader(wsProg, personal.meta);
      styleTableHeader(wsProg.addRow(['المادة', 'المكتمل', 'الإجمالي', 'نسبة الإنجاز', 'متوسط الاختبارات']));
      for (const s of personal.subjectAndUnitProgress) {
        wsProg.addRow([
          s.subjectTitle,
          s.completedLessons,
          s.totalLessons,
          s.progressPct !== null ? `${s.progressPct}%` : 'لا توجد بيانات',
          s.averageScorePct !== null ? `${s.averageScorePct}%` : 'لم يُسجل بعد',
        ]);
      }
      wsProg.columns = [
        { width: 26 },
        { width: 12 },
        { width: 12 },
        { width: 16 },
        { width: 18 },
      ];
    } else {
      return res.status(400).json({ error: 'نطاق التصدير غير صالح.' });
    }

    const arrayBuffer = await wb.xlsx.writeBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const filename = `faheem-report-${scope}-${now.toISOString().slice(0, 10)}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    console.error('POST /api/reports/export/excel error:', err);
    res.status(500).json({ error: 'تعذر تصدير ملف Excel.' });
  }
});

// ---------------------------------------------------------------------------
// 6. Permission-Checked Report Share Summary (Never leaks private messages or other users)
// ---------------------------------------------------------------------------
router.post('/share', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const body = (req.body || {}) as Record<string, unknown>;
    const scope = String(body.scope || '');
    const now = new Date();

    if (scope === 'admin') {
      if (!ctx.roles.includes('admin')) {
        return res.status(403).json({ error: 'غير مصرح لك بمشاركة تقارير الإدارة.' });
      }
      const filters = parseAdminFilters(body, now);
      const report = await computeAdminReportsData(filters, now);
      const lines = [
        report.meta.title,
        `الفترة: ${report.meta.periodLabelAr}`,
        `تاريخ الإنشاء: ${new Date(report.meta.generatedAt).toLocaleString('ar-SA')}`,
        `مصدر البيانات: ${report.meta.dataSource}`,
        '---',
        `عدد الطلاب: ${report.overview.totalStudents}`,
        `الدروس المنشورة: ${report.overview.publishedLessons} | إكمالات الدروس: ${report.overview.completedLessonsEvents}`,
        `متوسط الاختبارات: ${report.overview.averageScorePct !== null ? `${report.overview.averageScorePct}%` : 'لا توجد بيانات كافية'}`,
        `طلاب يحتاجون متابعة: ${report.atRiskStudents.length}`,
        `ملخص التحليل: ${report.insights.headline}`,
      ];
      return res.json({
        allowed: true,
        title: report.meta.title,
        shareText: lines.join('\n'),
        generatedAt: report.meta.generatedAt,
      });
    }

    if (scope === 'student' || scope === 'guardian') {
      let targetStudentId: number | null = null;
      if (scope === 'student') {
        if (!ctx.activeStudentId || (ctx.roles.includes('guardian') && !ctx.roles.includes('learner') && !ctx.roles.includes('admin'))) {
          return res.status(403).json({ error: 'غير مصرح لك بمشاركة هذا التقرير.' });
        }
        targetStudentId = ctx.activeStudentId;
      } else {
        if (!ctx.roles.includes('guardian')) {
          return res.status(403).json({ error: 'غير مصرح لك بمشاركة تقارير ولي الأمر.' });
        }
        const reqChildId = parsePositiveInt(body.studentId);
        if (!reqChildId) {
          return res.status(400).json({ error: 'يرجى تحديد الابن.' });
        }
        const activeLink = await verifyActiveGuardianChildLinkInDb(
          ctx.guardianProfileId,
          reqChildId
        );
        if (!activeLink) {
          return res.status(403).json({ error: 'غير مصرح لك بمشاركة بيانات هذا الطالب.' });
        }
        targetStudentId = reqChildId;
      }

      const personal = await computePersonalReportData({
        studentId: targetStudentId,
        scopeRole: scope === 'guardian' ? 'guardian' : 'learner',
        periodModeRaw: body.periodMode,
        rangeRaw: body.range,
        fromRaw: body.from,
        toRaw: body.to,
        subjectId: parsePositiveInt(body.subjectId),
        now,
      });
      if (!personal) {
        return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
      }
      const lines = [
        personal.meta.title,
        `الصف: ${personal.student.gradeName}`,
        `الفترة: ${personal.meta.periodLabelAr}`,
        `تاريخ الإنشاء: ${new Date(personal.meta.generatedAt).toLocaleString('ar-SA')}`,
        '---',
        `الدروس المكتملة: ${personal.summary.completedLessons} من ${personal.summary.totalAssignedLessons} (${personal.summary.completionRatePct !== null ? `${personal.summary.completionRatePct}%` : 'لا توجد بيانات كافية'})`,
        `متوسط الاختبارات: ${personal.summary.averageScorePct !== null ? `${personal.summary.averageScorePct}%` : 'لم يُسجل بعد'} (${personal.summary.attemptsCount} محاولة)`,
        `مسار الأداء: ${personal.summary.trendLabelAr}`,
        `ملخص التحليل: ${personal.insights.headline}`,
      ];
      return res.json({
        allowed: true,
        title: personal.meta.title,
        shareText: lines.join('\n'),
        generatedAt: personal.meta.generatedAt,
      });
    }

    return res.status(400).json({ error: 'نطاق المشاركة غير صالح.' });
  } catch (err) {
    console.error('POST /api/reports/share error:', err);
    res.status(500).json({ error: 'تعذر تجهيز ملخص المشاركة.' });
  }
});

export default router;
