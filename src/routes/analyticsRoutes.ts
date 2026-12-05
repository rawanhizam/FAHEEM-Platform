import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  achievements,
  aiRuns,
  assessments,
  attempts,
  auditLogs,
  certificates,
  classSessions,
  guardianProfiles,
  guardianStudentLinks,
  learningProgress,
  lessons,
  notifications,
  sessionProgress,
  skillMastery,
  studentProfiles,
  subjects,
} from '../db/schema.ts';
import {
  type AuthRequest,
  forbidGuardianOnlyLearningTools,
  requireAuth,
  requireRoles,
} from '../services/server/auth.ts';
import { canAccessStudentRecord } from '../services/domain/access.ts';
import { canStudentAccessCurriculumItem } from '../services/domain/curriculum.ts';
import { evaluateSessionStatus } from '../services/domain/schedule.ts';
import { getStudentAccessScope } from '../services/server/curriculumLibrary.ts';
import {
  getNotificationsForAuthContext,
  syncSessionStatusesInDb,
  syncStudentNotifications,
} from '../services/server/notifications.ts';

const router = Router();

router.get(
  '/admin',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (_req, res) => {
    try {
      const [
        allSubjects,
        allLessons,
        allAssessments,
        allStudents,
        allAttempts,
        allProgress,
        allSkills,
        pendingRuns,
        logs,
      ] = await Promise.all([
        db.select().from(subjects),
        db.select().from(lessons),
        db.select().from(assessments),
        db.select().from(studentProfiles),
        db.select().from(attempts),
        db.select().from(learningProgress),
        db.select().from(skillMastery),
        db
          .select()
          .from(aiRuns)
          .where(eq(aiRuns.status, 'draft'))
          .orderBy(desc(aiRuns.createdAt))
          .limit(10),
        db
          .select()
          .from(auditLogs)
          .orderBy(desc(auditLogs.createdAt))
          .limit(20),
      ]);

      const publishedLessonsCount = allLessons.filter((l) => l.status === 'published').length;
      const draftLessonsCount = allLessons.filter((l) => l.status !== 'published').length;
      const avgScorePct =
        allAttempts.length > 0
          ? Math.round(allAttempts.reduce((s, a) => s + a.percentage, 0) / allAttempts.length)
          : 0;

      const completedLessonsTotal = allProgress.filter((p) => p.status === 'completed').length;
      const completionRatePct =
        allStudents.length > 0 && publishedLessonsCount > 0
          ? Math.min(
              100,
              Math.round((completedLessonsTotal / (allStudents.length * publishedLessonsCount)) * 100)
            )
          : 0;

      // Weak skills aggregated
      const skillAgg = new Map<string, { sum: number; count: number }>();
      for (const sk of allSkills) {
        const entry = skillAgg.get(sk.skillTag) ?? { sum: 0, count: 0 };
        entry.sum += sk.masteryPct;
        entry.count += 1;
        skillAgg.set(sk.skillTag, entry);
      }
      const skillOverview = Array.from(skillAgg.entries()).map(([skillTag, v]) => ({
        skillTag,
        avgMasteryPct: Math.round(v.sum / v.count),
      }));

      const studentSummaries = allStudents.map((st) => {
        const stAttempts = allAttempts.filter((a) => a.studentId === st.id);
        const stCompleted = allProgress.filter(
          (p) => p.studentId === st.id && p.status === 'completed'
        ).length;
        const stAvg =
          stAttempts.length > 0
            ? Math.round(stAttempts.reduce((s, a) => s + a.percentage, 0) / stAttempts.length)
            : 0;
        return {
          id: st.id,
          displayName: st.displayName,
          gradeLevel: st.gradeLevel,
          points: st.points,
          completedLessons: stCompleted,
          avgScorePct: stAvg,
        };
      });

      const lastEditedLesson = allLessons.sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      )[0] ?? null;

      res.json({
        stats: {
          subjectsCount: allSubjects.length,
          publishedLessonsCount,
          draftReviewsCount: draftLessonsCount + pendingRuns.length,
          assessmentsCount: allAssessments.length,
          activeStudentsCount: allStudents.length,
          avgScorePct,
          completionRatePct,
        },
        lastEditedLesson,
        pendingRuns,
        skillOverview,
        studentSummaries,
        auditLogs: logs,
      });
    } catch (err) {
      console.error('GET /analytics/admin error:', err);
      res.status(500).json({ error: 'تعذر تحميل تحليلات الإدارة.' });
    }
  }
);

router.get('/learner', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const studentId = ctx.activeStudentId;
    if (!studentId) {
      return res.json({ empty: true });
    }

    const [spRows, progRows, attemptRows, skills, badges, certs, pubLessons, allSubjects, scope] =
      await Promise.all([
        db.select().from(studentProfiles).where(eq(studentProfiles.id, studentId)).limit(1),
        db.select().from(learningProgress).where(eq(learningProgress.studentId, studentId)),
        db.select().from(attempts).where(eq(attempts.studentId, studentId)).orderBy(desc(attempts.submittedAt)),
        db.select().from(skillMastery).where(eq(skillMastery.studentId, studentId)),
        db.select().from(achievements).where(eq(achievements.studentId, studentId)).orderBy(desc(achievements.earnedAt)),
        db.select().from(certificates).where(eq(certificates.studentId, studentId)).orderBy(desc(certificates.issuedAt)),
        db.select().from(lessons).where(eq(lessons.status, 'published')),
        db.select().from(subjects),
        getStudentAccessScope(studentId),
      ]);
    const student = spRows[0];
    if (!student) {
      return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
    }

    const accessibleSubjectIds = new Set(
      allSubjects
        .filter((s) =>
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
        )
        .map((s) => s.id)
    );

    const gradePubLessons = pubLessons.filter((l) => accessibleSubjectIds.has(l.subjectId));

    const completedLessonIds = new Set(
      progRows
        .filter((p) => p.status === 'completed')
        .map((p) => p.lessonId)
    );
    const nextLesson =
      gradePubLessons.find(
        (l) =>
          !completedLessonIds.has(l.id) &&
          (!l.prerequisiteLessonId || completedLessonIds.has(l.prerequisiteLessonId))
      ) ?? null;

    res.json({
      student,
      completedLessonsCount: gradePubLessons.filter((l) => completedLessonIds.has(l.id)).length,
      totalPublishedLessons: gradePubLessons.length,
      attempts: attemptRows,
      skillsMastered: skills.filter((s) => s.masteryPct >= 75),
      skillsNeedingReview: skills.filter((s) => s.masteryPct < 75),
      achievements: badges,
      certificates: certs,
      continueLesson: nextLesson,
    });
  } catch (err) {
    console.error('GET /analytics/learner error:', err);
    res.status(500).json({ error: 'تعذر تحميل بيانات الطالب.' });
  }
});

// Explicitly verify server-side student isolation when accessing by studentId
router.get('/students/:studentId', requireAuth, async (req: AuthRequest, res) => {
  const ctx = req.authCtx!;
  const targetId = Number(req.params.studentId);
  const allowed = canAccessStudentRecord({
    actorRoles: ctx.roles,
    actorStudentProfileId: ctx.studentProfileId,
    linkedStudentIds: ctx.linkedStudentIds,
    targetStudentId: targetId,
  });
  if (!allowed) {
    return res.status(403).json({
      error: 'ممنوع: لا يمكنك الاطلاع على بيانات طالب آخر.',
    });
  }

  const sp = await db
    .select()
    .from(studentProfiles)
    .where(eq(studentProfiles.id, targetId))
    .limit(1);
  if (!sp[0]) {
    return res.status(404).json({ error: 'الطالب غير موجود.' });
  }

  const prog = await db
    .select()
    .from(learningProgress)
    .where(eq(learningProgress.studentId, targetId));
  const studentAttempts = await db
    .select()
    .from(attempts)
    .where(eq(attempts.studentId, targetId));
  res.json({ student: sp[0], progress: prog, attempts: studentAttempts });
});

router.get(
  '/guardian',
  requireAuth,
  requireRoles(['guardian']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      if (!ctx.guardianProfileId) {
        return res.status(404).json({ error: 'ملف ولي الأمر غير موجود.' });
      }

      const [gRows, links, allSubjects, allLessons, allAssessments] = await Promise.all([
        db
          .select()
          .from(guardianProfiles)
          .where(eq(guardianProfiles.id, ctx.guardianProfileId))
          .limit(1),
        db
          .select()
          .from(guardianStudentLinks)
          .where(eq(guardianStudentLinks.guardianId, ctx.guardianProfileId)),
        db.select().from(subjects),
        db.select().from(lessons),
        db.select().from(assessments),
      ]);

      const children = [];
      for (const link of links) {
        if (link.status !== 'active') continue;
        const spRows = await db
          .select()
          .from(studentProfiles)
          .where(eq(studentProfiles.id, link.studentId))
          .limit(1);
        const sp = spRows[0];
        if (!sp) continue;

        const prog = await db
          .select()
          .from(learningProgress)
          .where(eq(learningProgress.studentId, sp.id));
        const stAttempts = await db
          .select()
          .from(attempts)
          .where(eq(attempts.studentId, sp.id))
          .orderBy(desc(attempts.submittedAt))
          .limit(5);
        const rawChildSessions = await db
          .select()
          .from(classSessions)
          .where(eq(classSessions.studentId, sp.id));
        const sessProgs = await db
          .select()
          .from(sessionProgress)
          .where(eq(sessionProgress.studentId, sp.id));

        const now = new Date();
        const sessions = await syncSessionStatusesInDb(rawChildSessions, sessProgs, now);
        await syncStudentNotifications(sp.id, now, ctx.userId);

        const formattedSessions = sessions.map((s) => {
          const spg = sessProgs.find((p) => p.sessionId === s.id);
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
          const subj = allSubjects.find((x) => x.id === s.subjectId);
          return {
            id: s.id,
            title: s.title,
            subjectTitle: subj?.title || '',
            sessionDate: s.sessionDate,
            startTime: s.startTime,
            endTime: s.endTime,
            computedStatus: evalRes.status,
            progressPct: spg?.progressPct ?? 0,
          };
        });

        const childScope = await getStudentAccessScope(sp.id);
        const childAccessibleSubjIds = new Set(
          allSubjects
            .filter((subj) =>
              canStudentAccessCurriculumItem({
                isEditor: false,
                studentGradeLevelId: childScope.studentGradeLevelId,
                enrollments: childScope.enrollments,
                item: {
                  gradeLevelId: subj.gradeLevelId,
                  academicTermId: subj.academicTermId,
                  subjectId: subj.id,
                  status: subj.status,
                },
              })
            )
            .map((subj) => subj.id)
        );
        const childPubLessons = allLessons.filter(
          (l) => l.status === 'published' && childAccessibleSubjIds.has(l.subjectId)
        );
        const childPubIds = new Set(childPubLessons.map((l) => l.id));
        const completedLessons = prog.filter(
          (p) => p.status === 'completed' && childPubIds.has(p.lessonId)
        ).length;
        const pubCount = childPubLessons.length;

        children.push({
          studentId: sp.id,
          displayName: sp.displayName,
          gradeLevel: sp.gradeLevel,
          gradeLevelId: sp.gradeLevelId,
          points: sp.points,
          relationship: link.relationship,
          completedLessonsCount: completedLessons,
          totalPublishedLessons: pubCount,
          recentAttempts: stAttempts.map((a) => ({
            id: a.id,
            assessmentTitle:
              allAssessments.find((x) => x.id === a.assessmentId)?.title || 'اختبار',
            percentage: a.percentage,
            passed: a.passed,
            submittedAt: a.submittedAt,
          })),
          sessions: formattedSessions,
          // Private studentConversations are intentionally omitted for child privacy
        });
      }

      const notifs = await getNotificationsForAuthContext(ctx);

      res.json({
        guardianProfile: gRows[0],
        children,
        notifications: notifs,
      });
    } catch (err) {
      console.error('GET /analytics/guardian error:', err);
      res.status(500).json({ error: 'تعذر تحميل لوحة ولي الأمر.' });
    }
  }
);

router.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const now = new Date();
    const list = await getNotificationsForAuthContext(ctx, now);
    res.json({ notifications: list, serverNow: now.toISOString() });
  } catch (err) {
    console.error('GET /analytics/notifications error:', err);
    res.status(500).json({ error: 'تعذر تحميل الإشعارات.' });
  }
});

router.post('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const id = Number(req.params.id);
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, ctx.userId)));
    const updated = await getNotificationsForAuthContext(ctx);
    res.json({ notifications: updated });
  } catch (err) {
    console.error('POST /analytics/notifications/:id/read error:', err);
    res.status(500).json({ error: 'تعذر تحديث حالة الإشعار.' });
  }
});

router.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const condition =
      ctx.guardianProfileId && ctx.activeStudentId
        ? and(
            eq(notifications.userId, ctx.userId),
            eq(notifications.studentId, ctx.activeStudentId)
          )
        : eq(notifications.userId, ctx.userId);
    await db.update(notifications).set({ isRead: true }).where(condition);
    const updated = await getNotificationsForAuthContext(ctx);
    res.json({ notifications: updated });
  } catch (err) {
    console.error('POST /analytics/notifications/read-all error:', err);
    res.status(500).json({ error: 'تعذر تحديد جميع الإشعارات كمقروءة.' });
  }
});

export default router;
