import { Router } from 'express';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicCertificates,
  academicTerms,
  achievements,
  assessmentQuestions,
  assessments,
  attempts,
  certificates,
  classScheduleEntries,
  classSchedules,
  classSessions,
  gradeLevels,
  guardianProfiles,
  guardianStudentLinks,
  learningProgress,
  lessons,
  sessionProgress,
  skillMastery,
  studentProfiles,
  subjects,
  users,
} from '../db/schema.ts';
import {
  type AuthRequest,
  requireAuth,
  requireRoles,
  verifyActiveGuardianChildLinkInDb,
} from '../services/server/auth.ts';
import { canStudentAccessCurriculumItem } from '../services/domain/curriculum.ts';
import {
  classifyAcademicLevel,
  classifyExamTiming,
  classifySkillMasteryTier,
} from '../services/domain/guardianMonitoring.ts';
import { evaluateSessionStatus } from '../services/domain/schedule.ts';
import {
  ensureGradesTermsAndBackfill,
  getStudentAccessScope,
} from '../services/server/curriculumLibrary.ts';
import {
  getNotificationsForAuthContext,
  syncSessionStatusesInDb,
  syncStudentNotifications,
} from '../services/server/notifications.ts';
import {
  ACADEMIC_CERTIFICATE_TYPES,
  CERTIFICATE_TYPE_META,
  buildPublicVerificationPath,
  type AcademicCertificateType,
} from '../services/domain/certificates.ts';

const router = Router();

function getStageLabelAr(stage?: string | null): string {
  if (stage === 'high') return 'المرحلة الثانوية';
  if (stage === 'middle') return 'المرحلة المتوسطة';
  return 'المرحلة الابتدائية';
}

async function computeChildMonitoringBundle(params: {
  studentId: number;
  relationship: string;
  viewerUserId: number;
  now: Date;
  summaryOnly?: boolean;
  sharedData?: {
    allGrades: Array<typeof gradeLevels.$inferSelect>;
    allTerms: Array<typeof academicTerms.$inferSelect>;
    allSubjects: Array<typeof subjects.$inferSelect>;
    pubLessons: Array<typeof lessons.$inferSelect>;
    pubAssessments: Array<typeof assessments.$inferSelect>;
    allAssessmentQuestions: Array<typeof assessmentQuestions.$inferSelect>;
  };
}) {
  const { studentId, relationship, viewerUserId, now, summaryOnly = false } = params;

  const shared =
    params.sharedData ??
    (await (async () => {
      let allGrades = await db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex));
      if (allGrades.length === 0) {
        await ensureGradesTermsAndBackfill();
        allGrades = await db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex));
      }
      const [allTerms, allSubjects, pubLessons, pubAssessments, allAssessmentQuestions] =
        await Promise.all([
          db.select().from(academicTerms),
          db.select().from(subjects).orderBy(asc(subjects.sortOrder), asc(subjects.id)),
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
          db.select().from(assessmentQuestions),
        ]);
      return {
        allGrades,
        allTerms,
        allSubjects,
        pubLessons,
        pubAssessments,
        allAssessmentQuestions,
      };
    })());

  const [
    spRows,
    scope,
    progRows,
    attemptRows,
    skillRows,
    badgeRows,
    certRows,
    academicCertRows,
    rawSessions,
    sessProgRows,
  ] = await Promise.all([
    db.select().from(studentProfiles).where(eq(studentProfiles.id, studentId)).limit(1),
    getStudentAccessScope(studentId),
    db.select().from(learningProgress).where(eq(learningProgress.studentId, studentId)),
    db
      .select()
      .from(attempts)
      .where(eq(attempts.studentId, studentId))
      .orderBy(desc(attempts.submittedAt)),
    db
      .select()
      .from(skillMastery)
      .where(eq(skillMastery.studentId, studentId))
      .orderBy(desc(skillMastery.updatedAt)),
    db
      .select()
      .from(achievements)
      .where(eq(achievements.studentId, studentId))
      .orderBy(desc(achievements.earnedAt)),
    db
      .select()
      .from(certificates)
      .where(eq(certificates.studentId, studentId))
      .orderBy(desc(certificates.issuedAt)),
    db
      .select()
      .from(academicCertificates)
      .where(
        and(
          eq(academicCertificates.studentId, studentId),
          eq(academicCertificates.status, 'issued')
        )
      )
      .orderBy(desc(academicCertificates.academicYear), desc(academicCertificates.issuedAt)),
    db
      .select()
      .from(classSessions)
      .where(eq(classSessions.studentId, studentId))
      .orderBy(desc(classSessions.sessionDate), asc(classSessions.startTime)),
    db.select().from(sessionProgress).where(eq(sessionProgress.studentId, studentId)),
  ]);

  const sp = spRows[0];
  if (!sp) return null;

  const userRows = await db
    .select({
      username: users.username,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(users.id, sp.userId))
    .limit(1);
  const studentUser = userRows[0];
  const hasPasswordHash = Boolean(studentUser?.passwordHash);
  const hasLegacyPin = Boolean(sp.accessPinHash);
  const hasLoginCredentials = hasPasswordHash || hasLegacyPin;
  const credentialType: 'username_password' | 'legacy_pin' | 'none' = hasPasswordHash
    ? 'username_password'
    : hasLegacyPin
      ? 'legacy_pin'
      : 'none';

  const syncedSessions = await syncSessionStatusesInDb(rawSessions, sessProgRows, now);
  if (!summaryOnly) {
    await syncStudentNotifications(sp.id, now, viewerUserId);
  }

  const gradeMap = new Map(shared.allGrades.map((g) => [g.id, g]));
  const termMap = new Map(shared.allTerms.map((t) => [t.id, t]));
  const subjectMap = new Map(shared.allSubjects.map((s) => [s.id, s]));

  const matchedGrade =
    (sp.gradeLevelId ? gradeMap.get(sp.gradeLevelId) : null) ??
    shared.allGrades.find((g) => g.name === sp.gradeLevel) ??
    null;

  const accessibleSubjects = shared.allSubjects.filter((s) =>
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
  const accessibleSubjectIds = new Set(accessibleSubjects.map((s) => s.id));

  const accessibleLessons = shared.pubLessons.filter((l) =>
    accessibleSubjectIds.has(l.subjectId)
  );
  const progressByLesson = new Map(progRows.map((p) => [p.lessonId, p]));

  const completedLessonsCount = accessibleLessons.filter(
    (l) => progressByLesson.get(l.id)?.status === 'completed'
  ).length;
  const totalPublishedLessons = accessibleLessons.length;
  const completionRatePct =
    totalPublishedLessons > 0
      ? Math.round((completedLessonsCount / totalPublishedLessons) * 100)
      : 0;

  // Scope published assessments to the child's accessible subjects
  const childAssessments = shared.pubAssessments.filter((a) =>
    accessibleSubjectIds.has(a.subjectId)
  );
  const assessmentMap = new Map(shared.pubAssessments.map((a) => [a.id, a]));

  const qCountByAssessment = new Map<number, number>();
  for (const aq of shared.allAssessmentQuestions) {
    qCountByAssessment.set(aq.assessmentId, (qCountByAssessment.get(aq.assessmentId) ?? 0) + 1);
  }

  const attemptsByAssessment = new Map<number, Array<typeof attempts.$inferSelect>>();
  for (const att of attemptRows) {
    const list = attemptsByAssessment.get(att.assessmentId) ?? [];
    list.push(att);
    attemptsByAssessment.set(att.assessmentId, list);
  }

  const examSchedule = childAssessments
    .map((asm) => {
      const asmAttempts = attemptsByAssessment.get(asm.id) ?? [];
      const bestPercentage =
        asmAttempts.length > 0
          ? Math.max(...asmAttempts.map((a) => a.percentage))
          : null;
      const passed = asmAttempts.some((a) => a.passed);
      const timing = classifyExamTiming({
        dueAt: asm.dueAt,
        now,
        attemptsCount: asmAttempts.length,
        maxAttempts: asm.maxAttempts,
        passed,
      });

      return {
        id: asm.id,
        title: asm.title,
        description: asm.description || '',
        subjectId: asm.subjectId,
        subjectTitle: subjectMap.get(asm.subjectId)?.title || 'مادة دراسية',
        dueAt: asm.dueAt ? asm.dueAt.toISOString() : null,
        durationMinutes: asm.durationMinutes,
        passingScore: asm.passingScore,
        maxAttempts: asm.maxAttempts,
        isPractice: asm.isPractice,
        questionsCount: qCountByAssessment.get(asm.id) ?? 0,
        attemptsUsed: asmAttempts.length,
        bestPercentage,
        passed,
        timingStatus: timing.status,
        timingLabelAr: timing.labelAr,
        daysRemaining: timing.daysRemaining,
      };
    })
    .sort((a, b) => {
      const rank = { upcoming: 0, overdue: 1, available: 2, completed: 3 };
      const diff = rank[a.timingStatus] - rank[b.timingStatus];
      if (diff !== 0) return diff;
      if (a.dueAt && b.dueAt) {
        return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
      }
      return 0;
    });

  const averageScorePct =
    attemptRows.length > 0
      ? Math.round(
          attemptRows.reduce((acc, item) => acc + item.percentage, 0) / attemptRows.length
        )
      : 0;
  const passedAssessmentsCount = attemptRows.filter((a) => a.passed).length;
  const upcomingExamsCount = examSchedule.filter(
    (e) => e.timingStatus === 'upcoming' || e.timingStatus === 'overdue'
  ).length;
  const pendingTasksCount = accessibleLessons.filter(
    (l) => progressByLesson.get(l.id)?.status !== 'completed'
  ).length;

  const academicLevel = classifyAcademicLevel({
    averageScorePct,
    completionRatePct,
    attemptsCount: attemptRows.length,
  });

  // Enrolled subjects summary (strictly read-only metadata, zero lesson bodies or file links)
  const subjectsSummary = accessibleSubjects.map((subj) => {
    const subjLessons = accessibleLessons.filter((l) => l.subjectId === subj.id);
    const subjCompleted = subjLessons.filter(
      (l) => progressByLesson.get(l.id)?.status === 'completed'
    ).length;
    const subjProgressPct =
      subjLessons.length > 0 ? Math.round((subjCompleted / subjLessons.length) * 100) : 0;

    const subjAttempts = attemptRows.filter(
      (att) => assessmentMap.get(att.assessmentId)?.subjectId === subj.id
    );
    const subjAvg =
      subjAttempts.length > 0
        ? Math.round(
            subjAttempts.reduce((sum, item) => sum + item.percentage, 0) / subjAttempts.length
          )
        : null;

    return {
      id: subj.id,
      title: subj.title,
      color: subj.color || '#0F766E',
      gradeName: (subj.gradeLevelId ? gradeMap.get(subj.gradeLevelId)?.name : null) || subj.gradeLevel,
      termName:
        (subj.academicTermId ? termMap.get(subj.academicTermId)?.shortName : null) || 'الفصل الدراسي',
      completedLessons: subjCompleted,
      totalLessons: subjLessons.length,
      progressPct: subjProgressPct,
      assessmentsTaken: subjAttempts.length,
      averageScorePct: subjAvg,
    };
  });

  // Class weekly schedules for the child's grade (strictly read-only)
  const targetGradeId = scope.studentGradeLevelId ?? matchedGrade?.id ?? null;
  let formattedSchedules: Array<{
    id: number;
    title: string;
    gradeName: string;
    termName: string;
    timezone: string;
    updatedAt: string;
    entries: Array<{
      id: number;
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      subjectId: number;
      subjectTitle: string;
      subjectColor: string;
      lessonTitle: string | null;
      teacherName: string;
      notes: string;
    }>;
  }> = [];

  if (targetGradeId && !summaryOnly) {
    const activeScheds = await db
      .select()
      .from(classSchedules)
      .where(
        and(
          eq(classSchedules.gradeLevelId, targetGradeId),
          eq(classSchedules.status, 'active')
        )
      )
      .orderBy(desc(classSchedules.updatedAt));

    if (activeScheds.length > 0) {
      const schedIds = activeScheds.map((s) => s.id);
      const entries = await db
        .select()
        .from(classScheduleEntries)
        .where(inArray(classScheduleEntries.scheduleId, schedIds))
        .orderBy(asc(classScheduleEntries.dayOfWeek), asc(classScheduleEntries.startTime));

      const lessonTitleMap = new Map(shared.pubLessons.map((l) => [l.id, l.title]));

      formattedSchedules = activeScheds.map((sched) => ({
        id: sched.id,
        title: sched.title,
        gradeName: gradeMap.get(sched.gradeLevelId)?.name || sp.gradeLevel,
        termName:
          termMap.get(sched.academicTermId)?.name ||
          termMap.get(sched.academicTermId)?.shortName ||
          'الفصل الدراسي',
        timezone: sched.timezone,
        updatedAt: sched.updatedAt.toISOString(),
        entries: entries
          .filter((e) => e.scheduleId === sched.id)
          .map((e) => {
            const subj = subjectMap.get(e.subjectId);
            return {
              id: e.id,
              dayOfWeek: e.dayOfWeek,
              startTime: e.startTime,
              endTime: e.endTime,
              subjectId: e.subjectId,
              subjectTitle: subj?.title || 'مادة دراسية',
              subjectColor: subj?.color || '#0F766E',
              lessonTitle: e.lessonId ? lessonTitleMap.get(e.lessonId) ?? null : null,
              teacherName: e.teacherName || '',
              notes: e.notes || '',
            };
          }),
      }));
    }
  }

  // Session tasks (attendance & progress — read-only)
  const sessionTasks = syncedSessions.map((s) => {
    const spg = sessProgRows.find((p) => p.sessionId === s.id);
    const evalRes = evaluateSessionStatus({
      sessionDate: s.sessionDate,
      startTime: s.startTime,
      endTime: s.endTime,
      timezone: s.timezone,
      earlyAccessHours: s.earlyAccessHours,
      persistedStatus: s.status,
      progressStatus: (spg?.status || 'not_started') as
        | 'not_started'
        | 'previewed'
        | 'in_progress'
        | 'completed',
      now,
    });
    return {
      id: s.id,
      title: s.title,
      subjectTitle: subjectMap.get(s.subjectId)?.title || 'مادة دراسية',
      sessionDate: s.sessionDate,
      startTime: s.startTime,
      endTime: s.endTime,
      computedStatus: evalRes.status,
      progressPct: spg?.progressPct ?? 0,
      progressStatus: spg?.status ?? 'not_started',
    };
  });

  // Grades & Results (no question bank / no raw answer keys)
  const gradesAndResults = attemptRows.map((att) => {
    const asm = assessmentMap.get(att.assessmentId);
    const subjTitle = asm ? subjectMap.get(asm.subjectId)?.title || 'مادة دراسية' : 'مادة دراسية';
    return {
      id: att.id,
      assessmentId: att.assessmentId,
      assessmentTitle: asm?.title || 'اختبار دراسي',
      subjectTitle: subjTitle,
      isPractice: Boolean(asm?.isPractice),
      score: att.score,
      maxScore: att.maxScore,
      percentage: att.percentage,
      passed: att.passed,
      aiFeedback: att.aiFeedback || '',
      submittedAt: (att.submittedAt ?? att.startedAt).toISOString(),
    };
  });

  // Skill evaluations & mastery breakdown
  const formattedSkills = skillRows.map((sk) => {
    const tier = classifySkillMasteryTier(sk.masteryPct);
    return {
      id: sk.id,
      subjectId: sk.subjectId,
      subjectTitle: subjectMap.get(sk.subjectId)?.title || 'مادة دراسية',
      skillTag: sk.skillTag,
      correctCount: sk.correctCount,
      totalCount: sk.totalCount,
      masteryPct: sk.masteryPct,
      tier: tier.tier,
      tierLabelAr: tier.labelAr,
      updatedAt: sk.updatedAt.toISOString(),
    };
  });

  const strengths = formattedSkills
    .filter((s) => s.masteryPct >= 75)
    .sort((a, b) => b.masteryPct - a.masteryPct)
    .slice(0, 6)
    .map((s) => ({
      skillTag: s.skillTag,
      subjectTitle: s.subjectTitle,
      masteryPct: s.masteryPct,
    }));

  const needsSupport = formattedSkills
    .filter((s) => s.masteryPct < 75)
    .sort((a, b) => a.masteryPct - b.masteryPct)
    .slice(0, 6)
    .map((s) => ({
      skillTag: s.skillTag,
      subjectTitle: s.subjectTitle,
      masteryPct: s.masteryPct,
    }));

  // Lesson & activity completion log (strictly status metadata, zero study content)
  const lessonProgressItems = accessibleLessons.map((lesson) => {
    const p = progressByLesson.get(lesson.id);
    const status = (p?.status || 'not_started') as 'completed' | 'in_progress' | 'not_started';
    return {
      lessonId: lesson.id,
      lessonTitle: lesson.title,
      subjectId: lesson.subjectId,
      subjectTitle: subjectMap.get(lesson.subjectId)?.title || 'مادة دراسية',
      estimatedMinutes: lesson.estimatedMinutes,
      activitiesCount: Array.isArray(lesson.activities) ? lesson.activities.length : 0,
      status,
      progressPct: p?.progressPct ?? (status === 'completed' ? 100 : 0),
      completedAt: p?.completedAt ? p.completedAt.toISOString() : null,
    };
  });

  const summary = {
    studentId: sp.id,
    userId: sp.userId,
    displayName: sp.displayName,
    username: studentUser?.username ?? null,
    hasLoginCredentials,
    credentialType,
    gradeLevel: matchedGrade?.name || sp.gradeLevel,
    gradeLevelId: matchedGrade?.id ?? sp.gradeLevelId,
    stageLabel: getStageLabelAr(matchedGrade?.stage),
    relationship,
    status: sp.status,
    joinedAt: sp.createdAt.toISOString(),
    points: sp.points,
    streakDays: sp.streakDays,
    enrolledSubjectsCount: accessibleSubjects.length,
    completedLessonsCount,
    totalPublishedLessons,
    completionRatePct,
    attemptsCount: attemptRows.length,
    averageScorePct,
    passedAssessmentsCount,
    upcomingExamsCount,
    pendingTasksCount,
    achievementsCount: badgeRows.length,
    certificatesCount: certRows.length + academicCertRows.length,
    unreadNotificationsCount: 0,
    academicLevel,
  };

  return {
    summary,
    subjectsSummary,
    classSchedules: formattedSchedules,
    examSchedule,
    gradesAndResults,
    evaluations: {
      academicLevel,
      skills: formattedSkills,
      strengths,
      needsSupport,
    },
    homeworkAndProgress: {
      lessonProgressItems,
      sessionTasks,
      achievements: badgeRows.map((b) => ({
        id: b.id,
        title: b.title,
        description: b.description || '',
        pointsAwarded: b.pointsAwarded,
        earnedAt: b.earnedAt.toISOString(),
      })),
      certificates: certRows.map((c) => ({
        id: c.id,
        verificationCode: c.verificationCode,
        subjectTitle: c.subjectTitle,
        scorePct: c.scorePct,
        issuedAt: c.issuedAt.toISOString(),
      })),
      academicCertificates: academicCertRows.map((c) => {
        const typeKey = (
          ACADEMIC_CERTIFICATE_TYPES.includes(c.certificateType as AcademicCertificateType)
            ? c.certificateType
            : 'semester_1'
        ) as AcademicCertificateType;
        return {
          id: c.id,
          certificateNumber: c.certificateNumber,
          certificateType: typeKey,
          titleAr: CERTIFICATE_TYPE_META[typeKey].titleAr,
          titleEn: CERTIFICATE_TYPE_META[typeKey].titleEn,
          academicYear: c.academicYear,
          gradeName: c.gradeName,
          printedArabicName: c.printedArabicName,
          printedEnglishName: c.printedEnglishName,
          overallAveragePct: c.overallAveragePct,
          issuedAt: c.issuedAt.toISOString(),
          verificationPath: buildPublicVerificationPath(c.certificateNumber),
        };
      }),
    },
  };
}

// ---------------------------------------------------------------------------
// GET /api/guardian/overview — Guardian profile + all linked children summaries
// ---------------------------------------------------------------------------
router.get(
  '/overview',
  requireAuth,
  requireRoles(['guardian']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      if (!ctx.guardianProfileId) {
        return res.status(404).json({ error: 'ملف ولي الأمر غير موجود.' });
      }

      const now = new Date();

      let allGrades = await db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex));
      if (allGrades.length === 0) {
        await ensureGradesTermsAndBackfill();
        allGrades = await db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex));
      }

      const [
        gRows,
        links,
        allTerms,
        allSubjects,
        pubLessons,
        pubAssessments,
        allAssessmentQuestions,
      ] = await Promise.all([
        db
          .select()
          .from(guardianProfiles)
          .where(eq(guardianProfiles.id, ctx.guardianProfileId))
          .limit(1),
        db
          .select()
          .from(guardianStudentLinks)
          .where(
            and(
              eq(guardianStudentLinks.guardianId, ctx.guardianProfileId),
              eq(guardianStudentLinks.status, 'active'),
              eq(guardianStudentLinks.canViewProgress, true)
            )
          ),
        db.select().from(academicTerms),
        db.select().from(subjects).orderBy(asc(subjects.sortOrder), asc(subjects.id)),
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
        db.select().from(assessmentQuestions),
      ]);

      const sharedData = {
        allGrades,
        allTerms,
        allSubjects,
        pubLessons,
        pubAssessments,
        allAssessmentQuestions,
      };

      const bundles = await Promise.all(
        links.map((link) =>
          computeChildMonitoringBundle({
            studentId: link.studentId,
            relationship: link.relationship,
            viewerUserId: ctx.userId,
            now,
            summaryOnly: true,
            sharedData,
          })
        )
      );
      const childrenSummaries = bundles
        .filter((b): b is NonNullable<typeof b> => b !== null)
        .map((b) => b.summary);

      const rawNotifs = await getNotificationsForAuthContext(ctx, now);
      const childNameById = new Map(childrenSummaries.map((c) => [c.studentId, c.displayName]));

      // Attach per-child unread count
      for (const child of childrenSummaries) {
        child.unreadNotificationsCount = rawNotifs.filter(
          (n) => !n.isRead && n.studentId === child.studentId
        ).length;
      }

      const enrichedNotifs = rawNotifs.map((n) => ({
        ...n,
        createdAt:
          n.createdAt instanceof Date ? n.createdAt.toISOString() : String(n.createdAt),
        studentName: n.studentId ? childNameById.get(n.studentId) ?? null : null,
      }));

      res.json({
        guardianProfile: gRows[0] ?? null,
        children: childrenSummaries,
        notifications: enrichedNotifs,
        serverNow: now.toISOString(),
      });
    } catch (err) {
      console.error('GET /api/guardian/overview error:', err);
      res.status(500).json({ error: 'تعذر تحميل لوحة متابعة ولي الأمر.' });
    }
  }
);

// ---------------------------------------------------------------------------
// GET /api/guardian/children/:studentId/report — Full read-only report for 1 linked child
// ---------------------------------------------------------------------------
router.get(
  '/children/:studentId/report',
  requireAuth,
  requireRoles(['guardian']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const studentId = Number(req.params.studentId);
      if (!Number.isInteger(studentId) || studentId <= 0) {
        return res.status(400).json({ error: 'معرّف الطالب غير صالح.' });
      }

      // Live DB-level ownership verification against guardian_student_links
      const activeLink = await verifyActiveGuardianChildLinkInDb(
        ctx.guardianProfileId,
        studentId
      );
      if (!activeLink) {
        return res.status(403).json({
          error: 'غير مصرح لك بالاطلاع على بيانات هذا الطالب. يمكنك متابعة أبنائك المرتبطين بحسابك فقط.',
        });
      }

      const now = new Date();
      const bundle = await computeChildMonitoringBundle({
        studentId,
        relationship: activeLink.relationship,
        viewerUserId: ctx.userId,
        now,
      });

      if (!bundle) {
        return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
      }

      const rawNotifs = await getNotificationsForAuthContext(ctx, now);
      const childNotifs = rawNotifs
        .filter((n) => n.studentId === studentId || n.studentId === null)
        .map((n) => ({
          ...n,
          createdAt:
            n.createdAt instanceof Date ? n.createdAt.toISOString() : String(n.createdAt),
          studentName: n.studentId === studentId ? bundle.summary.displayName : null,
        }));

      bundle.summary.unreadNotificationsCount = childNotifs.filter(
        (n) => !n.isRead && n.studentId === studentId
      ).length;

      res.json({
        child: bundle.summary,
        subjectsSummary: bundle.subjectsSummary,
        classSchedules: bundle.classSchedules,
        examSchedule: bundle.examSchedule,
        gradesAndResults: bundle.gradesAndResults,
        evaluations: bundle.evaluations,
        homeworkAndProgress: bundle.homeworkAndProgress,
        notifications: childNotifs,
        generatedAt: now.toISOString(),
      });
    } catch (err) {
      console.error('GET /api/guardian/children/:studentId/report error:', err);
      res.status(500).json({ error: 'تعذر تحميل التقرير الدراسي للطالب.' });
    }
  }
);

export default router;
