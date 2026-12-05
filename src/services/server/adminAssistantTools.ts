import {
  academicTerms,
  assessments,
  attendanceRecords,
  books,
  classScheduleEntries,
  classSchedules,
  classSessions,
  gradeLevels,
  guardianSupportMessages,
  guardianSupportThreads,
  learningProgress,
  lessons,
  questions,
  studentProfiles,
  subjects,
  units,
  userRoles,
  users,
  attempts,
} from '../../db/schema.ts';
import { db } from '../../db/index.ts';
import {
  analyzeHardestQuestions,
  computeAttendanceMetrics,
  computeGuardianMessagesMetrics,
  computePerformanceTrend,
  computeScoreDistribution,
  dedupeByKey,
  detectAtRiskStudents,
  isDateInRange,
  resolveReportDateRange,
  type ResolvedDateRange,
} from '../domain/reporting.ts';
import { normalizeArabicText } from '../domain/smartImport.ts';
import { searchPlatformGuide } from '../domain/platformGuide.ts';

export interface AdminToolExecutionResult {
  toolName: string;
  periodLabel: string;
  dataSource: string;
  generatedAt: string;
  payload: Record<string, unknown>;
}

function normalizePeriodPreset(raw: unknown, fallback: '7d' | '30d' | '90d' | 'all' = '30d'): '7d' | '30d' | '90d' | 'all' {
  const val = String(raw || '').trim().toLowerCase();
  if (val === '7d' || val === 'week' || val === 'weekly' || val === 'اسبوع' || val === 'أسبوع') return '7d';
  if (val === '30d' || val === 'month' || val === 'monthly' || val === 'شهر') return '30d';
  if (val === '90d' || val === 'quarter' || val === 'term' || val === 'فصل') return '90d';
  if (val === 'all' || val === 'all_time' || val === 'الكل') return 'all';
  return fallback;
}

function matchesArabicFilter(target: string | null | undefined, query: string | null | undefined): boolean {
  const qNorm = normalizeArabicText(query);
  if (!qNorm) return true;
  const tNorm = normalizeArabicText(target);
  if (!tNorm) return false;
  if (tNorm.includes(qNorm) || qNorm.includes(tNorm)) return true;
  const qTokens = qNorm.split(' ').filter((t) => t.length >= 2 && t !== 'الصف' && t !== 'ماده' && t !== 'مادة' && t !== 'اختبار' && t !== 'دروس');
  if (qTokens.length === 0) return tNorm.includes(qNorm);
  return qTokens.every((tok) => tNorm.includes(tok));
}

function resolveGradeIdsByQuery(
  allGrades: Array<{ id: number; name: string; orderIndex: number }>,
  gradeQuery: string | null | undefined
): number[] | null {
  const qNorm = normalizeArabicText(gradeQuery);
  if (!qNorm) return null;

  const matched = allGrades.filter((g) => matchesArabicFilter(g.name, qNorm));
  if (matched.length > 0) return matched.map((g) => g.id);

  // Support shorthand like "الخامس" or "5"
  const ordinalMap: Array<[number, string[]]> = [
    [1, ['اول ابتدائي', 'الاول الابتدائي', 'صف اول', 'الصف الاول', '1']],
    [2, ['ثاني ابتدائي', 'الثاني الابتدائي', 'صف ثاني', 'الصف الثاني', '2']],
    [3, ['ثالث ابتدائي', 'الثالث الابتدائي', 'صف ثالث', 'الصف الثالث', '3']],
    [4, ['رابع ابتدائي', 'الرابع الابتدائي', 'رابع', 'الرابع', '4']],
    [5, ['خامس ابتدائي', 'الخامس الابتدائي', 'خامس', 'الخامس', '5']],
    [6, ['سادس ابتدائي', 'السادس الابتدائي', 'سادس', 'السادس', '6']],
    [7, ['اول متوسط', 'الاول المتوسط', 'السابع', '7']],
    [8, ['ثاني متوسط', 'الثاني المتوسط', 'الثامن', '8']],
    [9, ['ثالث متوسط', 'الثالث المتوسط', 'التاسع', '9']],
    [10, ['اول ثانوي', 'الاول الثانوي', 'العاشر', '10']],
    [11, ['ثاني ثانوي', 'الثاني الثانوي', 'الحادي عشر', '11']],
    [12, ['ثالث ثانوي', 'الثالث الثانوي', 'الثاني عشر', '12']],
  ];
  for (const [orderIndex, keys] of ordinalMap) {
    if (keys.some((k) => qNorm.includes(normalizeArabicText(k)))) {
      const g = allGrades.find((gr) => gr.orderIndex === orderIndex);
      if (g) return [g.id];
    }
  }
  return [];
}

function buildPreviousDateRange(current: ResolvedDateRange): ResolvedDateRange | null {
  if (!current.start) return null;
  const durationMs = current.end.getTime() - current.start.getTime() + 1;
  const prevEnd = new Date(current.start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - durationMs + 1);
  return {
    preset: 'custom',
    start: prevStart,
    end: prevEnd,
    fromIso: prevStart.toISOString().slice(0, 10),
    toIso: prevEnd.toISOString().slice(0, 10),
    labelAr: `الفترة السابقة (${prevStart.toISOString().slice(0, 10)} إلى ${prevEnd.toISOString().slice(0, 10)})`,
  };
}

/**
 * Tool 1: High-level platform overview from real PostgreSQL tables.
 */
async function toolGetPlatformOverview(args: Record<string, unknown>): Promise<AdminToolExecutionResult> {
  const periodPreset = normalizePeriodPreset(args.period, '30d');
  const range = resolveReportDateRange({ range: periodPreset });
  const now = new Date();

  const [
    allUsers,
    allUserRoles,
    allStudents,
    allGrades,
    allSubjects,
    allLessons,
    allBooks,
    allAssessments,
    allAttempts,
    allProgress,
    allSchedules,
    allThreads,
  ] = await Promise.all([
    db.select({ id: users.id, role: users.role, isActive: users.isActive, createdAt: users.createdAt }).from(users),
    db.select({ userId: userRoles.userId, role: userRoles.role }).from(userRoles),
    db
      .select({
        id: studentProfiles.id,
        userId: studentProfiles.userId,
        gradeLevel: studentProfiles.gradeLevel,
        gradeLevelId: studentProfiles.gradeLevelId,
        status: studentProfiles.status,
      })
      .from(studentProfiles),
    db.select({ id: gradeLevels.id, name: gradeLevels.name, orderIndex: gradeLevels.orderIndex }).from(gradeLevels),
    db.select({ id: subjects.id, status: subjects.status, gradeLevelId: subjects.gradeLevelId }).from(subjects),
    db.select({ id: lessons.id, status: lessons.status, subjectId: lessons.subjectId }).from(lessons),
    db.select({ id: books.id, status: books.status }).from(books),
    db
      .select({
        id: assessments.id,
        status: assessments.status,
        dueAt: assessments.dueAt,
        isPractice: assessments.isPractice,
      })
      .from(assessments),
    db
      .select({
        id: attempts.id,
        percentage: attempts.percentage,
        passed: attempts.passed,
        status: attempts.status,
        submittedAt: attempts.submittedAt,
      })
      .from(attempts),
    db
      .select({
        id: learningProgress.id,
        status: learningProgress.status,
        completedAt: learningProgress.completedAt,
        updatedAt: learningProgress.updatedAt,
      })
      .from(learningProgress),
    db.select({ id: classSchedules.id, status: classSchedules.status }).from(classSchedules),
    db.select({ id: guardianSupportThreads.id, status: guardianSupportThreads.status }).from(guardianSupportThreads),
  ]);

  const rolesByUser = new Map<number, Set<string>>();
  for (const u of allUsers) {
    rolesByUser.set(u.id, new Set([u.role]));
  }
  for (const r of allUserRoles) {
    const s = rolesByUser.get(r.userId);
    if (s) s.add(r.role);
  }

  let guardiansCount = 0;
  let adminsCount = 0;
  let contentManagersCount = 0;
  for (const roleSet of rolesByUser.values()) {
    if (roleSet.has('guardian')) guardiansCount += 1;
    if (roleSet.has('admin')) adminsCount += 1;
    if (roleSet.has('content_manager')) contentManagersCount += 1;
  }

  const activeStudents = allStudents.filter((s) => s.status === 'active');
  const publishedSubjects = allSubjects.filter((s) => s.status === 'published');
  const publishedLessons = allLessons.filter((l) => l.status === 'published');
  const draftOrReviewLessons = allLessons.filter((l) => l.status !== 'published' && l.status !== 'archived');
  const publishedAssessments = allAssessments.filter((a) => a.status === 'published');
  const upcomingAssessments = publishedAssessments.filter((a) => a.dueAt && new Date(a.dueAt).getTime() >= now.getTime());

  const gradedAttemptsAll = dedupeByKey(
    allAttempts.filter((a) => a.status === 'graded' || a.status === 'submitted'),
    (a) => String(a.id)
  );
  const gradedAttemptsInPeriod = gradedAttemptsAll.filter((a) => isDateInRange(a.submittedAt, range));

  const avgScoreInPeriod =
    gradedAttemptsInPeriod.length > 0
      ? Math.round(
          gradedAttemptsInPeriod.reduce((sum, a) => sum + Number(a.percentage || 0), 0) /
            gradedAttemptsInPeriod.length
        )
      : null;
  const passRateInPeriod =
    gradedAttemptsInPeriod.length > 0
      ? Math.round(
          (gradedAttemptsInPeriod.filter((a) => a.passed).length / gradedAttemptsInPeriod.length) * 100
        )
      : null;

  const completedLessonsInPeriod = allProgress.filter(
    (p) => p.status === 'completed' && isDateInRange(p.completedAt || p.updatedAt, range)
  ).length;
  const completedLessonsAllTime = allProgress.filter((p) => p.status === 'completed').length;

  const gradeNameById = new Map(allGrades.map((g) => [g.id, g.name]));
  const studentsByGradeMap = new Map<string, number>();
  for (const st of allStudents) {
    const gName = (st.gradeLevelId ? gradeNameById.get(st.gradeLevelId) : null) || st.gradeLevel || 'غير محدد';
    studentsByGradeMap.set(gName, (studentsByGradeMap.get(gName) ?? 0) + 1);
  }
  const studentsByGrade = Array.from(studentsByGradeMap.entries())
    .map(([gradeName, count]) => ({ gradeName, studentsCount: count }))
    .sort((a, b) => b.studentsCount - a.studentsCount);

  return {
    toolName: 'get_platform_overview',
    periodLabel: range.labelAr,
    dataSource: 'قاعدة بيانات منصة فهيم (المستخدمون، ملفات الطلاب، المناهج، الاختبارات، والتقدم الدراسي)',
    generatedAt: now.toISOString(),
    payload: {
      periodLabel: range.labelAr,
      countsSnapshotNow: {
        totalUsers: allUsers.length,
        activeUsers: allUsers.filter((u) => u.isActive).length,
        totalRegisteredStudents: allStudents.length,
        activeStudents: activeStudents.length,
        guardiansCount,
        adminsCount,
        contentManagersCount,
        totalGrades: allGrades.length,
        totalSubjects: allSubjects.length,
        publishedSubjects: publishedSubjects.length,
        draftOrUnpublishedSubjects: allSubjects.length - publishedSubjects.length,
        totalLessons: allLessons.length,
        publishedLessons: publishedLessons.length,
        pendingOrDraftLessons: draftOrReviewLessons.length,
        totalBooks: allBooks.length,
        totalAssessments: allAssessments.length,
        publishedAssessments: publishedAssessments.length,
        upcomingPublishedAssessmentsWithDueDate: upcomingAssessments.length,
        activeWeeklySchedules: allSchedules.filter((s) => s.status === 'active').length,
        openGuardianSupportThreads: allThreads.filter((t) => t.status === 'open').length,
      },
      activityInSelectedPeriod: {
        periodLabel: range.labelAr,
        gradedAttemptsCount: gradedAttemptsInPeriod.length,
        averageScorePct: avgScoreInPeriod,
        passRatePct: passRateInPeriod,
        completedLessonsCount: completedLessonsInPeriod,
      },
      allTimeActivityReference: {
        totalGradedAttemptsAllTime: gradedAttemptsAll.length,
        totalCompletedLessonsAllTime: completedLessonsAllTime,
      },
      studentsByGrade,
    },
  };
}

/**
 * Tool 2: Student progress, incomplete lessons for a subject/period, at-risk detection, or individual student lookup.
 */
async function toolGetStudentProgressAndAtRisk(
  args: Record<string, unknown>
): Promise<AdminToolExecutionResult> {
  const periodPreset = normalizePeriodPreset(args.period, '30d');
  const range = resolveReportDateRange({ range: periodPreset });
  const subjectQuery = typeof args.subjectQuery === 'string' ? args.subjectQuery.trim() : '';
  const gradeQuery = typeof args.gradeQuery === 'string' ? args.gradeQuery.trim() : '';
  const studentNameQuery = typeof args.studentNameQuery === 'string' ? args.studentNameQuery.trim() : '';
  const onlyIncomplete = Boolean(args.onlyIncomplete);
  const onlyAtRisk = Boolean(args.onlyAtRisk);

  const [
    allGrades,
    allSubjects,
    allLessons,
    allStudents,
    allProgress,
    allAssessments,
    allAttempts,
    allSessions,
    allAttendance,
  ] = await Promise.all([
    db.select({ id: gradeLevels.id, name: gradeLevels.name, orderIndex: gradeLevels.orderIndex }).from(gradeLevels),
    db
      .select({
        id: subjects.id,
        title: subjects.title,
        gradeLevelId: subjects.gradeLevelId,
        gradeLevel: subjects.gradeLevel,
        status: subjects.status,
      })
      .from(subjects),
    db
      .select({
        id: lessons.id,
        subjectId: lessons.subjectId,
        title: lessons.title,
        status: lessons.status,
      })
      .from(lessons),
    db
      .select({
        id: studentProfiles.id,
        displayName: studentProfiles.displayName,
        gradeLevel: studentProfiles.gradeLevel,
        gradeLevelId: studentProfiles.gradeLevelId,
        points: studentProfiles.points,
        streakDays: studentProfiles.streakDays,
        status: studentProfiles.status,
      })
      .from(studentProfiles),
    db
      .select({
        studentId: learningProgress.studentId,
        lessonId: learningProgress.lessonId,
        status: learningProgress.status,
        completedAt: learningProgress.completedAt,
        updatedAt: learningProgress.updatedAt,
      })
      .from(learningProgress),
    db.select({ id: assessments.id, subjectId: assessments.subjectId }).from(assessments),
    db
      .select({
        id: attempts.id,
        assessmentId: attempts.assessmentId,
        studentId: attempts.studentId,
        percentage: attempts.percentage,
        passed: attempts.passed,
        status: attempts.status,
        submittedAt: attempts.submittedAt,
      })
      .from(attempts),
    db
      .select({
        id: classSessions.id,
        studentId: classSessions.studentId,
        status: classSessions.status,
        sessionDate: classSessions.sessionDate,
      })
      .from(classSessions),
    db
      .select({
        studentId: attendanceRecords.studentId,
        status: attendanceRecords.status,
        sessionDate: attendanceRecords.sessionDate,
      })
      .from(attendanceRecords),
  ]);

  const gradeById = new Map(allGrades.map((g) => [g.id, g]));
  const matchedGradeIds = resolveGradeIdsByQuery(allGrades, gradeQuery);

  const publishedLessons = allLessons.filter((l) => l.status === 'published');
  const matchingSubjects = allSubjects.filter((s) => {
    if (matchedGradeIds !== null && s.gradeLevelId && !matchedGradeIds.includes(s.gradeLevelId)) {
      return false;
    }
    if (subjectQuery && !matchesArabicFilter(s.title, subjectQuery)) {
      return false;
    }
    return true;
  });
  const matchingSubjectIds = new Set(matchingSubjects.map((s) => s.id));
  const assessmentSubjectMap = new Map(allAssessments.map((a) => [a.id, a.subjectId]));

  // Filter students by grade & student name query
  const filteredStudents = allStudents.filter((st) => {
    if (matchedGradeIds !== null) {
      if (st.gradeLevelId && !matchedGradeIds.includes(st.gradeLevelId)) return false;
      if (!st.gradeLevelId && !matchesArabicFilter(st.gradeLevel, gradeQuery)) return false;
    }
    if (studentNameQuery && !matchesArabicFilter(st.displayName, studentNameQuery)) {
      return false;
    }
    return true;
  });

  // If filtering by a specific subject, check which published lessons belong to that subject per grade
  const studentRows = filteredStudents.map((st) => {
    const gradeName = (st.gradeLevelId ? gradeById.get(st.gradeLevelId)?.name : null) || st.gradeLevel || 'غير محدد';

    const studentSubjects = matchingSubjects.filter((s) => {
      if (s.status !== 'published') return false;
      if (st.gradeLevelId && s.gradeLevelId) return s.gradeLevelId === st.gradeLevelId;
      return true;
    });
    const studentSubjectIds = new Set(studentSubjects.map((s) => s.id));

    const assignedPublishedLessons = publishedLessons.filter((l) => studentSubjectIds.has(l.subjectId));
    const assignedLessonIds = new Set(assignedPublishedLessons.map((l) => l.id));

    const stProgress = allProgress.filter(
      (p) => p.studentId === st.id && assignedLessonIds.has(p.lessonId) && p.status === 'completed'
    );
    const completedOverallIds = new Set(stProgress.map((p) => p.lessonId));
    const completedInPeriodIds = new Set(
      stProgress
        .filter((p) => isDateInRange(p.completedAt || p.updatedAt, range))
        .map((p) => p.lessonId)
    );

    const totalAssigned = assignedPublishedLessons.length;
    const completedOverall = completedOverallIds.size;
    const completedInPeriod = completedInPeriodIds.size;
    const remainingLessons = Math.max(0, totalAssigned - completedOverall);
    const completionRatePct =
      totalAssigned > 0 ? Math.round((completedOverall / totalAssigned) * 100) : null;

    const stAttempts = dedupeByKey(
      allAttempts.filter((a) => {
        if (a.studentId !== st.id) return false;
        if (a.status !== 'graded' && a.status !== 'submitted') return false;
        if (!isDateInRange(a.submittedAt, range)) return false;
        if (subjectQuery) {
          const subjId = assessmentSubjectMap.get(a.assessmentId);
          if (!subjId || !matchingSubjectIds.has(subjId)) return false;
        }
        return true;
      }),
      (a) => String(a.id)
    ).sort((a, b) => new Date(a.submittedAt || 0).getTime() - new Date(b.submittedAt || 0).getTime());

    const averageScorePct =
      stAttempts.length > 0
        ? Math.round(
            stAttempts.reduce((sum, a) => sum + Number(a.percentage || 0), 0) / stAttempts.length
          )
        : null;
    const trend = computePerformanceTrend(stAttempts.map((a) => Number(a.percentage || 0)));

    const missedSessionsCount = allSessions.filter(
      (s) =>
        s.studentId === st.id &&
        s.status === 'missed' &&
        isDateInRange(`${s.sessionDate}T12:00:00Z`, range)
    ).length;

    const absentCount = allAttendance.filter(
      (a) =>
        a.studentId === st.id &&
        a.status === 'absent' &&
        isDateInRange(`${a.sessionDate}T12:00:00Z`, range)
    ).length;

    return {
      studentId: st.id,
      displayName: st.displayName,
      gradeName,
      points: st.points,
      streakDays: st.streakDays,
      totalAssignedLessons: totalAssigned,
      completedLessonsOverall: completedOverall,
      completedLessonsInPeriod: completedInPeriod,
      remainingLessons,
      completionRatePct,
      attemptsCount: stAttempts.length,
      averageScorePct,
      trend,
      missedSessionsCount,
      absentCount,
    };
  });

  const atRiskEntries = detectAtRiskStudents(
    studentRows.map((s) => ({
      studentId: s.studentId,
      displayName: s.displayName,
      gradeName: s.gradeName,
      attemptsCount: s.attemptsCount,
      averageScorePct: s.averageScorePct,
      completedLessonsCount: s.completedLessonsOverall,
      totalAssignedLessons: s.totalAssignedLessons,
      completionRatePct: s.completionRatePct,
      trend: s.trend,
      missedSessionsCount: s.missedSessionsCount,
      absentCount: s.absentCount,
    }))
  );

  // When a subject filter is applied, highlight students who have assigned lessons in that subject
  const studentsWithAssignedLessons = studentRows.filter((s) => s.totalAssignedLessons > 0);
  const incompleteOverallList = studentsWithAssignedLessons.filter((s) => s.remainingLessons > 0);
  const noCompletionInPeriodList = studentsWithAssignedLessons.filter(
    (s) => s.completedLessonsInPeriod === 0 && s.remainingLessons > 0
  );

  let displayList = studentRows;
  if (onlyAtRisk) {
    const riskIds = new Set(atRiskEntries.map((r) => r.studentId));
    displayList = studentRows.filter((s) => riskIds.has(s.studentId));
  } else if (onlyIncomplete) {
    displayList = incompleteOverallList;
  }

  return {
    toolName: 'get_student_progress_and_at_risk',
    periodLabel: range.labelAr,
    dataSource: 'سجلات الطلاب، تقدم الدروس (learning_progress)، محاولات الاختبارات، والحضور الفعلي',
    generatedAt: new Date().toISOString(),
    payload: {
      periodLabel: range.labelAr,
      appliedFilters: {
        subjectQuery: subjectQuery || null,
        gradeQuery: gradeQuery || null,
        studentNameQuery: studentNameQuery || null,
        onlyIncomplete,
        onlyAtRisk,
      },
      matchedSubjectsCount: matchingSubjects.filter((s) => s.status === 'published').length,
      matchedPublishedSubjects: matchingSubjects
        .filter((s) => s.status === 'published')
        .slice(0, 12)
        .map((s) => ({
          id: s.id,
          title: s.title,
          gradeName: (s.gradeLevelId ? gradeById.get(s.gradeLevelId)?.name : null) || s.gradeLevel,
        })),
      totalStudentsEvaluated: studentRows.length,
      studentsWithPublishedLessonsInScope: studentsWithAssignedLessons.length,
      studentsWhoDidNotCompleteAllLessonsCount: incompleteOverallList.length,
      studentsWithZeroCompletionsInPeriodAndRemainingLessonsCount: noCompletionInPeriodList.length,
      atRiskStudentsCount: atRiskEntries.length,
      atRiskStudents: atRiskEntries.slice(0, 20),
      studentsBreakdown: displayList.slice(0, 25).map((s) => ({
        studentId: s.studentId,
        displayName: s.displayName,
        gradeName: s.gradeName,
        totalAssignedLessons: s.totalAssignedLessons,
        completedLessonsOverall: s.completedLessonsOverall,
        completedLessonsInPeriod: s.completedLessonsInPeriod,
        remainingLessons: s.remainingLessons,
        completionRatePct: s.completionRatePct,
        attemptsCountInPeriod: s.attemptsCount,
        averageScorePct: s.averageScorePct,
        trendLabelAr: s.trend.labelAr,
        absentCount: s.absentCount,
        missedSessionsCount: s.missedSessionsCount,
      })),
      hasData: studentRows.length > 0,
    },
  };
}

/**
 * Tool 3: Exam analytics by grade/subject, hardest questions from real grading_details_json, and upcoming exams.
 */
async function toolGetExamAnalyticsAndHardestQuestions(
  args: Record<string, unknown>
): Promise<AdminToolExecutionResult> {
  const periodPreset = normalizePeriodPreset(args.period, 'all');
  const range = resolveReportDateRange({ range: periodPreset });
  const gradeQuery = typeof args.gradeQuery === 'string' ? args.gradeQuery.trim() : '';
  const subjectQuery = typeof args.subjectQuery === 'string' ? args.subjectQuery.trim() : '';
  const includeUpcoming = args.includeUpcoming !== false;
  const now = new Date();

  const [allGrades, allSubjects, allAssessments, allQuestions, allAttempts] = await Promise.all([
    db.select({ id: gradeLevels.id, name: gradeLevels.name, orderIndex: gradeLevels.orderIndex }).from(gradeLevels),
    db
      .select({
        id: subjects.id,
        title: subjects.title,
        gradeLevelId: subjects.gradeLevelId,
        gradeLevel: subjects.gradeLevel,
      })
      .from(subjects),
    db
      .select({
        id: assessments.id,
        subjectId: assessments.subjectId,
        title: assessments.title,
        status: assessments.status,
        dueAt: assessments.dueAt,
        durationMinutes: assessments.durationMinutes,
        passingScore: assessments.passingScore,
        isPractice: assessments.isPractice,
      })
      .from(assessments),
    db
      .select({
        id: questions.id,
        subjectId: questions.subjectId,
        prompt: questions.prompt,
        skillTag: questions.skillTag,
        difficulty: questions.difficulty,
      })
      .from(questions),
    db
      .select({
        id: attempts.id,
        assessmentId: attempts.assessmentId,
        studentId: attempts.studentId,
        percentage: attempts.percentage,
        passed: attempts.passed,
        status: attempts.status,
        gradingDetailsJson: attempts.gradingDetailsJson,
        submittedAt: attempts.submittedAt,
      })
      .from(attempts),
  ]);

  const gradeById = new Map(allGrades.map((g) => [g.id, g]));
  const subjectById = new Map(allSubjects.map((s) => [s.id, s]));
  const matchedGradeIds = resolveGradeIdsByQuery(allGrades, gradeQuery);

  const filteredAssessments = allAssessments.filter((asm) => {
    const subj = subjectById.get(asm.subjectId);
    if (matchedGradeIds !== null) {
      if (!subj) return false;
      const gOk = subj.gradeLevelId
        ? matchedGradeIds.includes(subj.gradeLevelId)
        : matchesArabicFilter(subj.gradeLevel, gradeQuery);
      if (!gOk) return false;
    }
    if (subjectQuery) {
      if (!subj || !matchesArabicFilter(subj.title, subjectQuery)) return false;
    }
    return true;
  });

  const assessmentIdsInScope = new Set(filteredAssessments.map((a) => a.id));
  const assessmentById = new Map(filteredAssessments.map((a) => [a.id, a]));

  const scopedAttempts = dedupeByKey(
    allAttempts.filter(
      (att) =>
        assessmentIdsInScope.has(att.assessmentId) &&
        (att.status === 'graded' || att.status === 'submitted') &&
        isDateInRange(att.submittedAt, range)
    ),
    (a) => String(a.id)
  );

  const pcts = scopedAttempts.map((a) => Number(a.percentage || 0));
  const avgScorePct = pcts.length > 0 ? Math.round(pcts.reduce((s, v) => s + v, 0) / pcts.length) : null;
  const highestScorePct = pcts.length > 0 ? Math.max(...pcts) : null;
  const lowestScorePct = pcts.length > 0 ? Math.min(...pcts) : null;
  const passRatePct =
    scopedAttempts.length > 0
      ? Math.round((scopedAttempts.filter((a) => a.passed).length / scopedAttempts.length) * 100)
      : null;

  const byAssessment = filteredAssessments
    .map((asm) => {
      const subj = subjectById.get(asm.subjectId);
      const gradeName =
        (subj?.gradeLevelId ? gradeById.get(subj.gradeLevelId)?.name : null) ||
        subj?.gradeLevel ||
        'غير محدد';
      const atts = scopedAttempts.filter((a) => a.assessmentId === asm.id);
      const avg =
        atts.length > 0
          ? Math.round(atts.reduce((s, a) => s + Number(a.percentage || 0), 0) / atts.length)
          : null;
      const passRate =
        atts.length > 0
          ? Math.round((atts.filter((a) => a.passed).length / atts.length) * 100)
          : null;
      return {
        assessmentId: asm.id,
        title: asm.title,
        status: asm.status,
        subjectTitle: subj?.title || 'مادة',
        gradeName,
        dueAt: asm.dueAt ? new Date(asm.dueAt).toISOString() : null,
        attemptsCount: atts.length,
        averageScorePct: avg,
        passRatePct: passRate,
      };
    })
    .sort((a, b) => b.attemptsCount - a.attemptsCount);

  const hardest = analyzeHardestQuestions({
    attempts: scopedAttempts,
    questionsById: new Map(allQuestions.map((q) => [q.id, q])),
    subjectsById: new Map(allSubjects.map((s) => [s.id, { title: s.title }])),
    assessmentsById: new Map(
      filteredAssessments.map((a) => [a.id, { title: a.title, subjectId: a.subjectId }])
    ),
  });

  const publishedAssessments = filteredAssessments.filter((a) => a.status === 'published');
  const upcomingWithDueDate = includeUpcoming
    ? publishedAssessments
        .filter((a) => a.dueAt && new Date(a.dueAt).getTime() >= now.getTime())
        .sort((a, b) => new Date(a.dueAt!).getTime() - new Date(b.dueAt!).getTime())
        .map((a) => {
          const subj = subjectById.get(a.subjectId);
          const gradeName =
            (subj?.gradeLevelId ? gradeById.get(subj.gradeLevelId)?.name : null) ||
            subj?.gradeLevel ||
            'غير محدد';
          return {
            assessmentId: a.id,
            title: a.title,
            subjectTitle: subj?.title || 'مادة',
            gradeName,
            dueAt: a.dueAt ? new Date(a.dueAt).toISOString() : null,
            durationMinutes: a.durationMinutes,
            isPractice: a.isPractice,
          };
        })
    : [];

  const publishedOpenWithoutDueDateCount = publishedAssessments.filter((a) => !a.dueAt).length;

  return {
    toolName: 'get_exam_analytics_and_hardest_questions',
    periodLabel: range.labelAr,
    dataSource: 'جدول الاختبارات، بنك الأسئلة، ومحاولات التصحيح الفعلية (attempts & grading_details_json)',
    generatedAt: now.toISOString(),
    payload: {
      periodLabel: range.labelAr,
      appliedFilters: {
        gradeQuery: gradeQuery || null,
        subjectQuery: subjectQuery || null,
      },
      assessmentsCounts: {
        totalInScope: filteredAssessments.length,
        publishedInScope: publishedAssessments.length,
        draftOrUnpublishedInScope: filteredAssessments.length - publishedAssessments.length,
      },
      resultsSummary: {
        hasAttemptsData: scopedAttempts.length > 0,
        totalAttempts: scopedAttempts.length,
        averageScorePct: avgScorePct,
        highestScorePct,
        lowestScorePct,
        passRatePct,
        scoreDistribution: computeScoreDistribution(pcts),
      },
      byAssessment: byAssessment.slice(0, 20),
      hardestQuestionsAnalysis: {
        hasQuestionAnswerData: hardest.hasAnswerData,
        topHardestQuestions: hardest.items.slice(0, 10),
      },
      upcomingExams: {
        upcomingWithScheduledDueDateCount: upcomingWithDueDate.length,
        upcomingWithDueDate: upcomingWithDueDate.slice(0, 15),
        publishedAvailableWithoutDueDateCount: publishedOpenWithoutDueDateCount,
      },
      assessmentLookupCount: assessmentById.size,
    },
  };
}

/**
 * Tool 4: Curriculum completeness, grades with fewest published lessons, and subjects needing content completion.
 */
async function toolGetCurriculumAndContentGaps(
  args: Record<string, unknown>
): Promise<AdminToolExecutionResult> {
  const gradeQuery = typeof args.gradeQuery === 'string' ? args.gradeQuery.trim() : '';
  const subjectQuery = typeof args.subjectQuery === 'string' ? args.subjectQuery.trim() : '';

  const [allGrades, allTerms, allSubjects, allUnits, allLessons, allBooks, allAssessments] =
    await Promise.all([
      db
        .select({
          id: gradeLevels.id,
          name: gradeLevels.name,
          orderIndex: gradeLevels.orderIndex,
          stage: gradeLevels.stage,
        })
        .from(gradeLevels),
      db.select({ id: academicTerms.id, name: academicTerms.shortName }).from(academicTerms),
      db
        .select({
          id: subjects.id,
          title: subjects.title,
          gradeLevelId: subjects.gradeLevelId,
          academicTermId: subjects.academicTermId,
          gradeLevel: subjects.gradeLevel,
          status: subjects.status,
        })
        .from(subjects),
      db.select({ id: units.id, subjectId: units.subjectId }).from(units),
      db
        .select({
          id: lessons.id,
          subjectId: lessons.subjectId,
          status: lessons.status,
        })
        .from(lessons),
      db.select({ id: books.id, subjectId: books.subjectId, status: books.status }).from(books),
      db
        .select({
          id: assessments.id,
          subjectId: assessments.subjectId,
          status: assessments.status,
        })
        .from(assessments),
    ]);

  const gradeById = new Map(allGrades.map((g) => [g.id, g]));
  const termById = new Map(allTerms.map((t) => [t.id, t.name]));
  const matchedGradeIds = resolveGradeIdsByQuery(allGrades, gradeQuery);

  const gradesInScope = allGrades
    .filter((g) => matchedGradeIds === null || matchedGradeIds.includes(g.id))
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const gradeStats = gradesInScope.map((g) => {
    const gSubjects = allSubjects.filter((s) => s.gradeLevelId === g.id);
    const gSubjectIds = new Set(gSubjects.map((s) => s.id));
    const gLessons = allLessons.filter((l) => gSubjectIds.has(l.subjectId));
    const publishedLessonsCount = gLessons.filter((l) => l.status === 'published').length;
    const draftLessonsCount = gLessons.filter(
      (l) => l.status !== 'published' && l.status !== 'archived'
    ).length;
    return {
      gradeId: g.id,
      gradeName: g.name,
      orderIndex: g.orderIndex,
      subjectsCount: gSubjects.length,
      publishedSubjectsCount: gSubjects.filter((s) => s.status === 'published').length,
      totalLessonsCount: gLessons.length,
      publishedLessonsCount,
      draftOrPendingLessonsCount: draftLessonsCount,
    };
  });

  const gradesRankedFewestPublishedLessons = [...gradeStats].sort((a, b) => {
    if (a.publishedLessonsCount !== b.publishedLessonsCount) {
      return a.publishedLessonsCount - b.publishedLessonsCount;
    }
    return a.orderIndex - b.orderIndex;
  });

  const subjectsInScope = allSubjects.filter((s) => {
    if (matchedGradeIds !== null && s.gradeLevelId && !matchedGradeIds.includes(s.gradeLevelId)) {
      return false;
    }
    if (subjectQuery && !matchesArabicFilter(s.title, subjectQuery)) return false;
    return true;
  });

  const subjectAudits = subjectsInScope.map((s) => {
    const sUnits = allUnits.filter((u) => u.subjectId === s.id);
    const sLessons = allLessons.filter((l) => l.subjectId === s.id);
    const sPublishedLessons = sLessons.filter((l) => l.status === 'published');
    const sDraftOrReviewLessons = sLessons.filter(
      (l) => l.status !== 'published' && l.status !== 'archived'
    );
    const sBooks = allBooks.filter((b) => b.subjectId === s.id);
    const sPublishedAssessments = allAssessments.filter(
      (a) => a.subjectId === s.id && a.status === 'published'
    );

    const gaps: string[] = [];
    if (s.status !== 'published') gaps.push(`حالة المادة لا تزال «${s.status}» وليست منشورة`);
    if (sUnits.length === 0) gaps.push('لا توجد وحدات دراسية مضافة');
    if (sLessons.length === 0) gaps.push('لا توجد دروس مضافة بعد');
    else if (sPublishedLessons.length === 0) gaps.push('لا توجد دروس منشورة للطلاب بعد');
    if (sDraftOrReviewLessons.length > 0) {
      gaps.push(`توجد ${sDraftOrReviewLessons.length} دروس مسودة أو بانتظار المراجعة`);
    }
    if (sBooks.length === 0) gaps.push('لم يُرفع كتاب دراسي مرتبط بالمادة');
    if (sPublishedAssessments.length === 0) gaps.push('لا توجد اختبارات منشورة للمادة');

    return {
      subjectId: s.id,
      subjectTitle: s.title,
      gradeName: (s.gradeLevelId ? gradeById.get(s.gradeLevelId)?.name : null) || s.gradeLevel || 'غير محدد',
      termName: (s.academicTermId ? termById.get(s.academicTermId) : null) || 'غير محدد',
      status: s.status,
      unitsCount: sUnits.length,
      totalLessonsCount: sLessons.length,
      publishedLessonsCount: sPublishedLessons.length,
      draftOrPendingLessonsCount: sDraftOrReviewLessons.length,
      booksCount: sBooks.length,
      publishedAssessmentsCount: sPublishedAssessments.length,
      needsCompletion: gaps.length > 0,
      gaps,
    };
  });

  const subjectsNeedingCompletion = subjectAudits
    .filter((s) => s.needsCompletion)
    .sort((a, b) => {
      if (a.publishedLessonsCount !== b.publishedLessonsCount) {
        return a.publishedLessonsCount - b.publishedLessonsCount;
      }
      return b.gaps.length - a.gaps.length;
    });

  return {
    toolName: 'get_curriculum_and_content_gaps',
    periodLabel: 'الوضع الحالي للمحتوى',
    dataSource: 'جداول الصفوف والفصول، المواد، الوحدات، الدروس، الكتب، والاختبارات',
    generatedAt: new Date().toISOString(),
    payload: {
      summary: {
        totalGradesEvaluated: gradeStats.length,
        gradesWithZeroPublishedLessonsCount: gradeStats.filter((g) => g.publishedLessonsCount === 0).length,
        totalSubjectsEvaluated: subjectAudits.length,
        subjectsNeedingCompletionCount: subjectsNeedingCompletion.length,
        totalPublishedLessons: allLessons.filter((l) => l.status === 'published').length,
        totalUnpublishedDraftOrReviewLessons: allLessons.filter(
          (l) => l.status !== 'published' && l.status !== 'archived'
        ).length,
      },
      gradesRankedFewestPublishedLessons,
      subjectsNeedingCompletion: subjectsNeedingCompletion.slice(0, 25),
    },
  };
}

/**
 * Tool 5: Performance trends over time (comparing current vs previous window), grade/subject comparisons, declining students.
 */
async function toolGetPerformanceTrendsAndComparisons(
  args: Record<string, unknown>
): Promise<AdminToolExecutionResult> {
  const periodPreset = normalizePeriodPreset(args.period, '30d');
  const currentRange = resolveReportDateRange({ range: periodPreset === 'all' ? '30d' : periodPreset });
  const previousRange = buildPreviousDateRange(currentRange);
  const gradeQuery = typeof args.gradeQuery === 'string' ? args.gradeQuery.trim() : '';

  const [allGrades, allSubjects, allAssessments, allStudents, allAttempts, allProgress] =
    await Promise.all([
      db.select({ id: gradeLevels.id, name: gradeLevels.name, orderIndex: gradeLevels.orderIndex }).from(gradeLevels),
      db
        .select({
          id: subjects.id,
          title: subjects.title,
          gradeLevelId: subjects.gradeLevelId,
          gradeLevel: subjects.gradeLevel,
        })
        .from(subjects),
      db.select({ id: assessments.id, subjectId: assessments.subjectId }).from(assessments),
      db
        .select({
          id: studentProfiles.id,
          displayName: studentProfiles.displayName,
          gradeLevelId: studentProfiles.gradeLevelId,
          gradeLevel: studentProfiles.gradeLevel,
        })
        .from(studentProfiles),
      db
        .select({
          id: attempts.id,
          assessmentId: attempts.assessmentId,
          studentId: attempts.studentId,
          percentage: attempts.percentage,
          passed: attempts.passed,
          status: attempts.status,
          submittedAt: attempts.submittedAt,
        })
        .from(attempts),
      db
        .select({
          studentId: learningProgress.studentId,
          status: learningProgress.status,
          completedAt: learningProgress.completedAt,
          updatedAt: learningProgress.updatedAt,
        })
        .from(learningProgress),
    ]);

  const gradeById = new Map(allGrades.map((g) => [g.id, g]));
  const subjectById = new Map(allSubjects.map((s) => [s.id, s]));
  const assessmentSubjectById = new Map(allAssessments.map((a) => [a.id, a.subjectId]));
  const studentById = new Map(allStudents.map((s) => [s.id, s]));
  const matchedGradeIds = resolveGradeIdsByQuery(allGrades, gradeQuery);

  const gradedAttempts = dedupeByKey(
    allAttempts.filter((a) => {
      if (a.status !== 'graded' && a.status !== 'submitted') return false;
      if (matchedGradeIds !== null) {
        const st = studentById.get(a.studentId);
        if (!st) return false;
        if (st.gradeLevelId && !matchedGradeIds.includes(st.gradeLevelId)) return false;
        if (!st.gradeLevelId && !matchesArabicFilter(st.gradeLevel, gradeQuery)) return false;
      }
      return true;
    }),
    (a) => String(a.id)
  );

  const currentAttempts = gradedAttempts
    .filter((a) => isDateInRange(a.submittedAt, currentRange))
    .sort((a, b) => new Date(a.submittedAt || 0).getTime() - new Date(b.submittedAt || 0).getTime());

  const previousAttempts = previousRange
    ? gradedAttempts.filter((a) => isDateInRange(a.submittedAt, previousRange))
    : [];

  const avgOf = (list: typeof gradedAttempts) =>
    list.length > 0
      ? Math.round(list.reduce((s, a) => s + Number(a.percentage || 0), 0) / list.length)
      : null;

  const currentAvg = avgOf(currentAttempts);
  const previousAvg = avgOf(previousAttempts);
  const periodDeltaPct =
    currentAvg !== null && previousAvg !== null ? currentAvg - previousAvg : null;

  const withinPeriodTrend = computePerformanceTrend(
    currentAttempts.map((a) => Number(a.percentage || 0))
  );

  const currentCompletions = allProgress.filter(
    (p) => p.status === 'completed' && isDateInRange(p.completedAt || p.updatedAt, currentRange)
  ).length;
  const previousCompletions = previousRange
    ? allProgress.filter(
        (p) => p.status === 'completed' && isDateInRange(p.completedAt || p.updatedAt, previousRange)
      ).length
    : 0;

  // Grade comparison in current period
  const gradeAgg = new Map<string, { attempts: number; sumPct: number; passed: number }>();
  for (const att of currentAttempts) {
    const st = studentById.get(att.studentId);
    const gName =
      (st?.gradeLevelId ? gradeById.get(st.gradeLevelId)?.name : null) || st?.gradeLevel || 'غير محدد';
    const cur = gradeAgg.get(gName) ?? { attempts: 0, sumPct: 0, passed: 0 };
    cur.attempts += 1;
    cur.sumPct += Number(att.percentage || 0);
    if (att.passed) cur.passed += 1;
    gradeAgg.set(gName, cur);
  }
  const gradeComparison = Array.from(gradeAgg.entries())
    .map(([gradeName, v]) => ({
      gradeName,
      attemptsCount: v.attempts,
      averageScorePct: Math.round(v.sumPct / v.attempts),
      passRatePct: Math.round((v.passed / v.attempts) * 100),
    }))
    .sort((a, b) => b.averageScorePct - a.averageScorePct);

  // Subject comparison in current period
  const subjAgg = new Map<number, { title: string; gradeName: string; attempts: number; sumPct: number; passed: number }>();
  for (const att of currentAttempts) {
    const subjId = assessmentSubjectById.get(att.assessmentId);
    if (!subjId) continue;
    const subj = subjectById.get(subjId);
    if (!subj) continue;
    const gName =
      (subj.gradeLevelId ? gradeById.get(subj.gradeLevelId)?.name : null) || subj.gradeLevel || 'غير محدد';
    const cur = subjAgg.get(subjId) ?? { title: subj.title, gradeName: gName, attempts: 0, sumPct: 0, passed: 0 };
    cur.attempts += 1;
    cur.sumPct += Number(att.percentage || 0);
    if (att.passed) cur.passed += 1;
    subjAgg.set(subjId, cur);
  }
  const subjectComparison = Array.from(subjAgg.values())
    .map((v) => ({
      subjectTitle: v.title,
      gradeName: v.gradeName,
      attemptsCount: v.attempts,
      averageScorePct: Math.round(v.sumPct / v.attempts),
      passRatePct: Math.round((v.passed / v.attempts) * 100),
    }))
    .sort((a, b) => b.averageScorePct - a.averageScorePct);

  // Declining students inside the period
  const decliningStudents: Array<{
    studentId: number;
    displayName: string;
    gradeName: string;
    attemptsCount: number;
    deltaPct: number;
    trendLabelAr: string;
  }> = [];

  for (const st of allStudents) {
    const stAtts = currentAttempts.filter((a) => a.studentId === st.id);
    if (stAtts.length < 2) continue;
    const t = computePerformanceTrend(stAtts.map((a) => Number(a.percentage || 0)));
    if (t.direction === 'declining' && t.deltaPct !== null) {
      decliningStudents.push({
        studentId: st.id,
        displayName: st.displayName,
        gradeName:
          (st.gradeLevelId ? gradeById.get(st.gradeLevelId)?.name : null) || st.gradeLevel || 'غير محدد',
        attemptsCount: stAtts.length,
        deltaPct: t.deltaPct,
        trendLabelAr: t.labelAr,
      });
    }
  }
  decliningStudents.sort((a, b) => a.deltaPct - b.deltaPct);

  return {
    toolName: 'get_performance_trends_and_comparisons',
    periodLabel: previousRange ? `${currentRange.labelAr} مقارنة بـ ${previousRange.labelAr}` : currentRange.labelAr,
    dataSource: 'محاولات الاختبارات المصححة وسجلات إكمال الدروس الفعلية عبر الفترات الزمنية',
    generatedAt: new Date().toISOString(),
    payload: {
      currentPeriod: {
        labelAr: currentRange.labelAr,
        fromIso: currentRange.fromIso,
        toIso: currentRange.toIso,
        attemptsCount: currentAttempts.length,
        averageScorePct: currentAvg,
        completedLessonsCount: currentCompletions,
        withinPeriodTrend,
      },
      previousPeriod: previousRange
        ? {
            labelAr: previousRange.labelAr,
            fromIso: previousRange.fromIso,
            toIso: previousRange.toIso,
            attemptsCount: previousAttempts.length,
            averageScorePct: previousAvg,
            completedLessonsCount: previousCompletions,
          }
        : null,
      comparisonSummary: {
        scoreDeltaPctVsPreviousPeriod: periodDeltaPct,
        completionsDeltaVsPreviousPeriod: currentCompletions - previousCompletions,
        hasEnoughDataForPeriodComparison: currentAttempts.length > 0 && previousAttempts.length > 0,
      },
      gradeComparison,
      subjectComparison: subjectComparison.slice(0, 20),
      decliningStudents: decliningStudents.slice(0, 15),
    },
  };
}

/**
 * Tool 6: Weekly class schedules, real attendance records, and aggregate guardian support statistics (NEVER private bodies).
 */
async function toolGetScheduleAttendanceAndSupportStats(
  args: Record<string, unknown>
): Promise<AdminToolExecutionResult> {
  const periodPreset = normalizePeriodPreset(args.period, '30d');
  const range = resolveReportDateRange({ range: periodPreset });
  const gradeQuery = typeof args.gradeQuery === 'string' ? args.gradeQuery.trim() : '';

  const [allGrades, allSchedules, allEntries, allSessions, allAttendance, allThreads, allThreadMsgs] =
    await Promise.all([
      db.select({ id: gradeLevels.id, name: gradeLevels.name, orderIndex: gradeLevels.orderIndex }).from(gradeLevels),
      db
        .select({
          id: classSchedules.id,
          gradeLevelId: classSchedules.gradeLevelId,
          title: classSchedules.title,
          status: classSchedules.status,
        })
        .from(classSchedules),
      db
        .select({
          id: classScheduleEntries.id,
          scheduleId: classScheduleEntries.scheduleId,
        })
        .from(classScheduleEntries),
      db
        .select({
          id: classSessions.id,
          status: classSessions.status,
          sessionDate: classSessions.sessionDate,
        })
        .from(classSessions),
      db
        .select({
          id: attendanceRecords.id,
          gradeLevelId: attendanceRecords.gradeLevelId,
          status: attendanceRecords.status,
          sessionDate: attendanceRecords.sessionDate,
        })
        .from(attendanceRecords),
      db
        .select({
          id: guardianSupportThreads.id,
          category: guardianSupportThreads.category,
          status: guardianSupportThreads.status,
          createdAt: guardianSupportThreads.createdAt,
          lastMessageAt: guardianSupportThreads.lastMessageAt,
        })
        .from(guardianSupportThreads),
      // Strictly select metadata ONLY (never body text!)
      db
        .select({
          threadId: guardianSupportMessages.threadId,
          senderRole: guardianSupportMessages.senderRole,
          createdAt: guardianSupportMessages.createdAt,
        })
        .from(guardianSupportMessages),
    ]);

  const matchedGradeIds = resolveGradeIdsByQuery(allGrades, gradeQuery);
  const activeSchedules = allSchedules.filter(
    (s) => s.status === 'active' && (matchedGradeIds === null || matchedGradeIds.includes(s.gradeLevelId))
  );
  const activeScheduleIds = new Set(activeSchedules.map((s) => s.id));
  const weeklySlotsCount = allEntries.filter((e) => activeScheduleIds.has(e.scheduleId)).length;

  const sessionsInPeriod = allSessions.filter((s) => isDateInRange(`${s.sessionDate}T12:00:00Z`, range));
  const attendanceInPeriod = allAttendance.filter((a) => {
    if (!isDateInRange(`${a.sessionDate}T12:00:00Z`, range)) return false;
    if (matchedGradeIds !== null && a.gradeLevelId && !matchedGradeIds.includes(a.gradeLevelId)) {
      return false;
    }
    return true;
  });
  const attendanceSummary = computeAttendanceMetrics(attendanceInPeriod);

  const threadsInPeriod = allThreads.filter((t) => isDateInRange(t.createdAt, range));
  const threadIds = new Set(threadsInPeriod.map((t) => t.id));
  const supportMetrics = computeGuardianMessagesMetrics({
    threads: threadsInPeriod,
    messages: allThreadMsgs.filter((m) => threadIds.has(m.threadId)),
  });

  return {
    toolName: 'get_schedule_attendance_and_support_stats',
    periodLabel: range.labelAr,
    dataSource: 'جداول الحصص الأسبوعية، سجلات الحضور الفعلية (attendance_records)، وإحصاءات تواصل أولياء الأمور (دون محتوى الرسائل)',
    generatedAt: new Date().toISOString(),
    payload: {
      periodLabel: range.labelAr,
      schedules: {
        activeWeeklyClassSchedulesCount: activeSchedules.length,
        totalWeeklyClassSlots: weeklySlotsCount,
        sessionsInPeriodTotal: sessionsInPeriod.length,
        completedSessions: sessionsInPeriod.filter((s) => s.status === 'completed').length,
        missedSessions: sessionsInPeriod.filter((s) => s.status === 'missed').length,
      },
      attendance: attendanceSummary,
      guardianSupportStats: {
        ...supportMetrics,
        privacyNote: 'تُعرض الإحصاءات التجميعية فقط دون كشف نصوص الرسائل الخاصة.',
      },
    },
  };
}

/**
 * Tool 7: Structured FAHEEM AI Platform Usage Guide (real workflows & pages).
 */
async function toolGetPlatformUsageGuide(
  args: Record<string, unknown>
): Promise<AdminToolExecutionResult> {
  const topicQuery = typeof args.topicQuery === 'string' ? args.topicQuery.trim() : '';
  const searchResult = searchPlatformGuide(topicQuery);

  return {
    toolName: 'get_platform_usage_guide',
    periodLabel: 'التوثيق الحالي لمنصة فهيم',
    dataSource: 'دليل استخدام منصة FAHEEM AI الموثق (الصفحات والوظائف الفعلية)',
    generatedAt: new Date().toISOString(),
    payload: {
      query: topicQuery || null,
      matchedGuides: searchResult.matched,
      availableTopics: searchResult.allTopics,
    },
  };
}

export async function executeAdminAssistantTool(
  toolName: string,
  rawArgs: Record<string, unknown> | undefined
): Promise<AdminToolExecutionResult> {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  switch (toolName) {
    case 'get_platform_overview':
      return toolGetPlatformOverview(args);
    case 'get_student_progress_and_at_risk':
      return toolGetStudentProgressAndAtRisk(args);
    case 'get_exam_analytics_and_hardest_questions':
      return toolGetExamAnalyticsAndHardestQuestions(args);
    case 'get_curriculum_and_content_gaps':
      return toolGetCurriculumAndContentGaps(args);
    case 'get_performance_trends_and_comparisons':
      return toolGetPerformanceTrendsAndComparisons(args);
    case 'get_schedule_attendance_and_support_stats':
      return toolGetScheduleAttendanceAndSupportStats(args);
    case 'get_platform_usage_guide':
      return toolGetPlatformUsageGuide(args);
    default:
      return {
        toolName,
        periodLabel: 'غير متاح',
        dataSource: 'أداة غير معروفة',
        generatedAt: new Date().toISOString(),
        payload: {
          error: `الأداة "${toolName}" غير مسجلة ضمن أدوات القراءة المصرح بها.`,
        },
      };
  }
}
