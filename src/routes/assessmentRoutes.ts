import crypto from 'crypto';
import { Router } from 'express';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  achievements,
  assessmentQuestions,
  assessments,
  attempts,
  certificates,
  learningProgress,
  lessons,
  notifications,
  questions,
  skillMastery,
  studentProfiles,
  subjects,
} from '../db/schema.ts';
import {
  type AuthRequest,
  forbidGuardianOnlyLearningTools,
  requireAuth,
  requireRoles,
  writeAuditLog,
} from '../services/server/auth.ts';
import {
  canManageContent,
  sanitizeQuestionForLearner,
} from '../services/domain/access.ts';
import {
  gradeAssessmentAttempt,
  type GradableQuestion,
  type QuestionType,
} from '../services/domain/grading.ts';
import {
  getRecipientUserIdsForStudent,
  syncStudentNotifications,
} from '../services/server/notifications.ts';
import { getStudentAccessScope } from '../services/server/curriculumLibrary.ts';
import { canStudentAccessCurriculumItem } from '../services/domain/curriculum.ts';

function parseDueAt(raw: unknown): Date | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const d = new Date(String(raw));
  return Number.isNaN(d.getTime()) ? null : d;
}

const router = Router();

router.get(
  '/questions',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req, res) => {
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const rows = subjectId
      ? await db
          .select()
          .from(questions)
          .where(eq(questions.subjectId, subjectId))
          .orderBy(desc(questions.createdAt))
      : await db.select().from(questions).orderBy(desc(questions.createdAt));
    res.json({ questions: rows });
  }
);

router.post(
  '/questions',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const body = req.body || {};
      if (!body.subjectId || !body.prompt || body.correctAnswer === undefined) {
        return res.status(400).json({ error: 'بيانات السؤال غير مكتملة.' });
      }
      const inserted = await db
        .insert(questions)
        .values({
          subjectId: Number(body.subjectId),
          unitId: body.unitId ? Number(body.unitId) : null,
          lessonId: body.lessonId ? Number(body.lessonId) : null,
          type: String(body.type || 'mcq'),
          prompt: String(body.prompt).trim(),
          options: body.options ?? [],
          correctAnswer: body.correctAnswer,
          explanation: String(body.explanation || ''),
          skillTag: String(body.skillTag || 'فهم المفهوم'),
          difficulty: String(body.difficulty || 'medium'),
          marks: Number(body.marks || 1),
          sourceReference: body.sourceReference || null,
          status: String(body.status || 'approved'),
          createdBy: ctx.userId,
        })
        .returning();
      res.status(201).json({ question: inserted[0] });
    } catch (err) {
      console.error('POST /questions error:', err);
      res.status(500).json({ error: 'تعذر إنشاء السؤال.' });
    }
  }
);

router.get('/', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const isEditor = canManageContent(ctx.roles);

    const allAssessments = await db
      .select()
      .from(assessments)
      .orderBy(desc(assessments.createdAt));

    let visible = isEditor
      ? allAssessments
      : allAssessments.filter((a) => a.status === 'published');

    if (!isEditor && ctx.activeStudentId) {
      const [scope, allSubjs, learnerRows] = await Promise.all([
        getStudentAccessScope(ctx.activeStudentId),
        db
          .select({
            id: subjects.id,
            gradeLevelId: subjects.gradeLevelId,
            academicTermId: subjects.academicTermId,
            status: subjects.status,
          })
          .from(subjects),
        db
          .select({ id: studentProfiles.userId })
          .from(studentProfiles),
      ]);
      const studentOwnerIds = new Set(
        learnerRows.map((r) => r.id).filter((id): id is number => typeof id === 'number')
      );
      const subjectMap = new Map(allSubjs.map((s) => [s.id, s]));
      visible = visible.filter((asm) => {
        if (
          asm.isPractice &&
          asm.createdBy &&
          asm.createdBy !== ctx.userId &&
          studentOwnerIds.has(asm.createdBy)
        ) {
          return false;
        }
        if (!asm.subjectId) return true;
        const subj = subjectMap.get(asm.subjectId);
        if (!subj) return false;
        return canStudentAccessCurriculumItem({
          isEditor: false,
          studentGradeLevelId: scope.studentGradeLevelId,
          enrollments: scope.enrollments,
          item: {
            gradeLevelId: subj.gradeLevelId,
            academicTermId: subj.academicTermId,
            subjectId: subj.id,
            status: subj.status,
          },
        });
      });
    }

    const allLinks = await db
      .select()
      .from(assessmentQuestions)
      .orderBy(asc(assessmentQuestions.sortOrder));
    const allQuestions = await db.select().from(questions);

    const now = new Date();
    if (ctx.activeStudentId) {
      await syncStudentNotifications(ctx.activeStudentId, now, ctx.userId);
    }

    const enriched = visible.map((asm) => {
      const qLinks = allLinks.filter((l) => l.assessmentId === asm.id);
      const asmQuestions = qLinks
        .map((l) => {
          const q = allQuestions.find((item) => item.id === l.questionId);
          if (!q) return null;
          return sanitizeQuestionForLearner(
            {
              ...q,
              marks: l.marksOverride ?? q.marks,
            },
            isEditor // ONLY Admin / CM ever see answer keys before submission
          );
        })
        .filter(Boolean);

      return {
        ...asm,
        questions: asmQuestions,
      };
    });

    res.json({ assessments: enriched, serverNow: now.toISOString() });
  } catch (err) {
    console.error('GET /assessments error:', err);
    res.status(500).json({ error: 'تعذر تحميل الاختبارات.' });
  }
});

router.post(
  '/',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const {
        subjectId,
        unitId,
        lessonId,
        title,
        description,
        instructions,
        durationMinutes,
        maxAttempts,
        passingScore,
        dueAt,
        status,
        questionIds,
        inlineQuestions,
      } = req.body || {};

      if (!subjectId || !title) {
        return res.status(400).json({ error: 'المادة وعنوان الاختبار مطلوبان.' });
      }

      const initialStatus = status === 'published' ? 'published' : 'draft';
      const parsedDueAt = parseDueAt(dueAt);
      const inserted = await db
        .insert(assessments)
        .values({
          subjectId: Number(subjectId),
          unitId: unitId ? Number(unitId) : null,
          lessonId: lessonId ? Number(lessonId) : null,
          title: String(title).trim(),
          description: String(description || ''),
          instructions: String(instructions || ''),
          durationMinutes: Number(durationMinutes || 15),
          maxAttempts: Number(maxAttempts || 3),
          passingScore: Number(passingScore || 60),
          dueAt: parsedDueAt,
          status: initialStatus,
          createdBy: ctx.userId,
        })
        .returning();

      const asm = inserted[0];
      let order = 1;

      if (Array.isArray(questionIds)) {
        for (const qId of questionIds) {
          await db.insert(assessmentQuestions).values({
            assessmentId: asm.id,
            questionId: Number(qId),
            sortOrder: order++,
          });
        }
      }

      if (Array.isArray(inlineQuestions)) {
        for (const iq of inlineQuestions) {
          const createdQ = await db
            .insert(questions)
            .values({
              subjectId: Number(subjectId),
              unitId: unitId ? Number(unitId) : null,
              lessonId: lessonId ? Number(lessonId) : null,
              type: String(iq.type || 'mcq'),
              prompt: String(iq.prompt),
              options: iq.options ?? [],
              correctAnswer: iq.correctAnswer,
              explanation: String(iq.explanation || ''),
              skillTag: String(iq.skillTag || 'فهم المفهوم'),
              difficulty: String(iq.difficulty || 'medium'),
              marks: Number(iq.marks || 1),
              status: initialStatus === 'published' ? 'published' : 'approved',
              createdBy: ctx.userId,
            })
            .returning();
          await db.insert(assessmentQuestions).values({
            assessmentId: asm.id,
            questionId: createdQ[0].id,
            sortOrder: order++,
          });
        }
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'create_assessment',
        entityType: 'assessment',
        entityId: asm.id,
        details: { title: asm.title, status: asm.status },
      });

      res.status(201).json({ assessment: asm });
    } catch (err) {
      console.error('POST /assessments error:', err);
      res.status(500).json({ error: 'تعذر إنشاء الاختبار.' });
    }
  }
);

router.patch(
  '/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const id = Number(req.params.id);
      const existingRows = await db
        .select()
        .from(assessments)
        .where(eq(assessments.id, id))
        .limit(1);
      if (!existingRows[0]) {
        return res.status(404).json({ error: 'الاختبار غير موجود.' });
      }
      const existing = existingRows[0];
      const body = req.body || {};

      const updated = await db
        .update(assessments)
        .set({
          title: body.title ? String(body.title).trim() : existing.title,
          description: body.description !== undefined ? String(body.description) : existing.description,
          instructions: body.instructions !== undefined ? String(body.instructions) : existing.instructions,
          durationMinutes: body.durationMinutes ? Number(body.durationMinutes) : existing.durationMinutes,
          maxAttempts: body.maxAttempts ? Number(body.maxAttempts) : existing.maxAttempts,
          passingScore: body.passingScore ? Number(body.passingScore) : existing.passingScore,
          dueAt: body.dueAt !== undefined ? parseDueAt(body.dueAt) : existing.dueAt,
          status: body.status || existing.status,
        })
        .where(eq(assessments.id, id))
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_assessment',
        entityType: 'assessment',
        entityId: id,
        details: { status: updated[0].status },
      });

      res.json({ assessment: updated[0] });
    } catch (err) {
      console.error('PATCH /assessments/:id error:', err);
      res.status(500).json({ error: 'تعذر تحديث الاختبار.' });
    }
  }
);

router.post('/:id/submit', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const studentId = ctx.activeStudentId;
    if (!studentId) {
      return res.status(403).json({ error: 'يتطلب التسليم وجود ملف طالب نشط.' });
    }

    const assessmentId = Number(req.params.id);
    const asmRows = await db
      .select()
      .from(assessments)
      .where(eq(assessments.id, assessmentId))
      .limit(1);
    const asm = asmRows[0];
    if (!asm) {
      return res.status(404).json({ error: 'الاختبار غير موجود.' });
    }
    if (asm.status !== 'published' && !asm.isPractice) {
      return res.status(403).json({ error: 'الاختبار غير منشور.' });
    }
    if (!canManageContent(ctx.roles) && asm.subjectId) {
      const [scope, subjRows] = await Promise.all([
        getStudentAccessScope(studentId),
        db
          .select({
            id: subjects.id,
            gradeLevelId: subjects.gradeLevelId,
            academicTermId: subjects.academicTermId,
            status: subjects.status,
          })
          .from(subjects)
          .where(eq(subjects.id, asm.subjectId))
          .limit(1),
      ]);
      const subj = subjRows[0];
      if (
        subj &&
        !canStudentAccessCurriculumItem({
          isEditor: false,
          studentGradeLevelId: scope.studentGradeLevelId,
          enrollments: scope.enrollments,
          item: {
            gradeLevelId: subj.gradeLevelId,
            academicTermId: subj.academicTermId,
            subjectId: subj.id,
            status: subj.status,
          },
        })
      ) {
        return res.status(403).json({ error: 'غير مصرح بالوصول إلى اختبار خارج صفك الدراسي.' });
      }
    }
    if (asm.dueAt && new Date() > new Date(asm.dueAt)) {
      return res.status(400).json({ error: 'انتهى الموعد النهائي لتسليم هذا الاختبار.' });
    }

    // Check max attempts
    const prevAttempts = await db
      .select()
      .from(attempts)
      .where(
        and(
          eq(attempts.assessmentId, assessmentId),
          eq(attempts.studentId, studentId)
        )
      );
    if (prevAttempts.length >= asm.maxAttempts) {
      return res.status(400).json({
        error: `لقد استنفدت الحد الأقصى للمحاولات (${asm.maxAttempts}).`,
      });
    }

    const links = await db
      .select()
      .from(assessmentQuestions)
      .where(eq(assessmentQuestions.assessmentId, assessmentId))
      .orderBy(asc(assessmentQuestions.sortOrder));
    const qIds = links.map((l) => l.questionId);
    if (qIds.length === 0) {
      return res.status(400).json({ error: 'لا توجد أسئلة مرتبطة بهذا الاختبار.' });
    }

    const qRows = await db
      .select()
      .from(questions)
      .where(inArray(questions.id, qIds));

    const orderedQuestions: GradableQuestion[] = links
      .map((l): GradableQuestion | null => {
        const q = qRows.find((item) => item.id === l.questionId);
        if (!q) return null;
        return {
          id: q.id,
          type: q.type as QuestionType,
          prompt: q.prompt,
          options: q.options,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
          skillTag: q.skillTag,
          marks: l.marksOverride ?? q.marks,
        };
      })
      .filter((x): x is GradableQuestion => x !== null);

    const answers = (req.body?.answers || {}) as Record<string, unknown>;
    const summary = gradeAssessmentAttempt(
      orderedQuestions,
      answers,
      asm.passingScore
    );

    const insertedAttempt = await db
      .insert(attempts)
      .values({
        assessmentId,
        studentId,
        status: 'graded',
        score: summary.score,
        maxScore: summary.maxScore,
        percentage: summary.percentage,
        passed: summary.passed,
        answersJson: answers,
        gradingDetailsJson: summary.details as unknown as Array<Record<string, unknown>>,
        aiFeedback: summary.passed
          ? 'أحسنت! حققت درجة الاجتياز المطلوبة.'
          : 'تحتاج بعض المهارات إلى مراجعة إضافية. راجع تفسير الأخطاء واطلب من فهيم تبسيطها.',
        submittedAt: new Date(),
      })
      .returning();

    // Update skill mastery for each objective skill
    for (const sb of summary.skillBreakdown) {
      const existingSkill = await db
        .select()
        .from(skillMastery)
        .where(
          and(
            eq(skillMastery.studentId, studentId),
            eq(skillMastery.subjectId, asm.subjectId),
            eq(skillMastery.skillTag, sb.skillTag)
          )
        )
        .limit(1);

      if (existingSkill[0]) {
        const nextCorrect = existingSkill[0].correctCount + sb.correct;
        const nextTotal = existingSkill[0].totalCount + sb.total;
        const nextPct = nextTotal > 0 ? Math.round((nextCorrect / nextTotal) * 100) : 0;
        await db
          .update(skillMastery)
          .set({
            correctCount: nextCorrect,
            totalCount: nextTotal,
            masteryPct: nextPct,
            updatedAt: new Date(),
          })
          .where(eq(skillMastery.id, existingSkill[0].id));
      } else {
        await db.insert(skillMastery).values({
          studentId,
          subjectId: asm.subjectId,
          skillTag: sb.skillTag,
          correctCount: sb.correct,
          totalCount: sb.total,
          masteryPct: sb.masteryPct,
        });
      }
    }

    // Mark lesson completed if passed and tied to a lesson
    const awardedBadges: string[] = [];
    let issuedCertificate = null;

    if (summary.passed) {
      // Award points to student profile
      const spRows = await db
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.id, studentId))
        .limit(1);
      if (spRows[0]) {
        const earnedPoints = 20 + Math.round(summary.percentage / 5);
        await db
          .update(studentProfiles)
          .set({
            points: spRows[0].points + earnedPoints,
            streakDays: Math.max(1, spRows[0].streakDays),
          })
          .where(eq(studentProfiles.id, studentId));

        // First Pass Badge
        const existingAch = await db
          .select()
          .from(achievements)
          .where(eq(achievements.studentId, studentId));
        if (!existingAch.some((a) => a.badgeKey === 'first_pass')) {
          await db.insert(achievements).values({
            studentId,
            badgeKey: 'first_pass',
            title: 'أول اجتياز بنجاح',
            description: 'إتمام أول اختبار بدرجة النجاح المعتمدة',
            pointsAwarded: 25,
          });
          awardedBadges.push('أول اجتياز بنجاح');
        }
        if (
          summary.percentage >= 90 &&
          !existingAch.some((a) => a.badgeKey === 'excellence_90')
        ) {
          await db.insert(achievements).values({
            studentId,
            badgeKey: 'excellence_90',
            title: 'وسام التميز (90%+)',
            description: 'تحقيق نسبة 90% فأعلى في تقييم معتمد',
            pointsAwarded: 50,
          });
          awardedBadges.push('وسام التميز (90%+)');
        }
      }

      if (asm.lessonId) {
        await db
          .insert(learningProgress)
          .values({
            studentId,
            lessonId: asm.lessonId,
            status: 'completed',
            progressPct: 100,
            lastSection: 'assessment',
            completedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [learningProgress.studentId, learningProgress.lessonId],
            set: {
              status: 'completed',
              progressPct: 100,
              completedAt: new Date(),
              updatedAt: new Date(),
            },
          });
      }

      // Check if all published lessons in the subject are completed -> issue verified certificate
      const subjLessons = await db
        .select()
        .from(lessons)
        .where(and(eq(lessons.subjectId, asm.subjectId), eq(lessons.status, 'published')));
      const studentProg = await db
        .select()
        .from(learningProgress)
        .where(eq(learningProgress.studentId, studentId));
      const completedSet = new Set(
        studentProg.filter((p) => p.status === 'completed').map((p) => p.lessonId)
      );

      if (
        subjLessons.length > 0 &&
        subjLessons.every((l) => completedSet.has(l.id))
      ) {
        const existingCert = await db
          .select()
          .from(certificates)
          .where(
            and(
              eq(certificates.studentId, studentId),
              eq(certificates.subjectId, asm.subjectId)
            )
          )
          .limit(1);

        if (!existingCert[0]) {
          const sp = await db
            .select()
            .from(studentProfiles)
            .where(eq(studentProfiles.id, studentId))
            .limit(1);
          const subj = await db
            .select()
            .from(subjects)
            .where(eq(subjects.id, asm.subjectId))
            .limit(1);
          const code = `FAHEEM-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${studentId}`;
          const certRows = await db
            .insert(certificates)
            .values({
              verificationCode: code,
              studentId,
              subjectId: asm.subjectId,
              studentName: sp[0]?.displayName || 'طالب',
              subjectTitle: subj[0]?.title || 'مادة دراسية',
              scorePct: summary.percentage,
            })
            .returning();
          issuedCertificate = certRows[0];
        }
      }
    }

    // Notify student & linked guardians with clickable navigation metadata
    const recipientIds = await getRecipientUserIdsForStudent(studentId, ctx.userId);
    for (const uid of recipientIds) {
      await db.insert(notifications).values({
        userId: uid,
        studentId,
        title: `نتيجة تقييم: ${asm.title}`,
        body: `الدرجة: ${summary.score}/${summary.maxScore} (${summary.percentage}%) — ${summary.passed ? 'اجتياز' : 'يحتاج مراجعة'}`,
        type: 'assessment',
        dedupeKey: null,
        targetNav: 'assessments',
        targetEntityId: assessmentId,
      });
    }

    res.status(201).json({
      attempt: insertedAttempt[0],
      summary,
      awardedBadges,
      issuedCertificate,
    });
  } catch (err) {
    console.error('POST /assessments/:id/submit error:', err);
    res.status(500).json({ error: 'تعذر تصحيح الاختبار وحفظ النتيجة.' });
  }
});

router.get('/my-attempts', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  const ctx = req.authCtx!;
  const studentId = ctx.activeStudentId;
  if (!studentId) {
    return res.json({ attempts: [] });
  }
  const rows = await db
    .select()
    .from(attempts)
    .where(eq(attempts.studentId, studentId))
    .orderBy(desc(attempts.submittedAt));
  res.json({ attempts: rows });
});

router.get('/certificates/verify/:code', async (req, res) => {
  try {
    const code = String(req.params.code || '').trim().toUpperCase();
    const rows = await db
      .select()
      .from(certificates)
      .where(eq(certificates.verificationCode, code))
      .limit(1);
    if (!rows[0]) {
      return res.status(404).json({ valid: false, error: 'رمز الشهادة غير موجود.' });
    }
    res.json({ valid: true, certificate: rows[0] });
  } catch (err) {
    console.error('verify certificate error:', err);
    res.status(500).json({ valid: false, error: 'تعذر التحقق من الشهادة.' });
  }
});

export default router;
