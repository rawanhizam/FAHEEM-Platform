import { Router } from 'express';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicTerms,
  classScheduleEntries,
  classSchedules,
  classSessions,
  contentProgressEvents,
  gradeLevels,
  guardianStudentLinks,
  lessons,
  notifications,
  sessionContentItems,
  sessionProgress,
  studentEnrollments,
  studentProfiles,
  subjects,
  users,
} from '../db/schema.ts';
import {
  type AuthRequest,
  forbidGuardianOnlyLearningTools,
  requireAuth,
  requireRoles,
  writeAuditLog,
} from '../services/server/auth.ts';
import {
  canAccessStudentRecord,
  canManageContent,
} from '../services/domain/access.ts';
import { computeSessionProgress } from '../services/domain/progress.ts';
import {
  evaluateSessionStatus,
  validateClassScheduleSlot,
} from '../services/domain/schedule.ts';
import {
  getRecipientUserIdsForStudent,
  syncSessionStatusesInDb,
  syncStudentNotifications,
} from '../services/server/notifications.ts';

const router = Router();

const DAY_NAMES_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

async function getEnrolledStudentIdsForGrade(gradeLevelId: number): Promise<number[]> {
  const [directStudents, enrollmentRows] = await Promise.all([
    db
      .select({ id: studentProfiles.id })
      .from(studentProfiles)
      .where(
        and(
          eq(studentProfiles.gradeLevelId, gradeLevelId),
          eq(studentProfiles.status, 'active')
        )
      ),
    db
      .select({ studentId: studentEnrollments.studentId })
      .from(studentEnrollments)
      .where(
        and(
          eq(studentEnrollments.gradeLevelId, gradeLevelId),
          eq(studentEnrollments.status, 'active')
        )
      ),
  ]);

  const ids = new Set<number>();
  for (const s of directStudents) ids.add(s.id);
  for (const e of enrollmentRows) ids.add(e.studentId);
  return Array.from(ids);
}

async function notifyStudentsInClass(params: {
  gradeLevelId: number;
  title: string;
  body: string;
  scheduleId: number;
}): Promise<void> {
  try {
    const studentIds = await getEnrolledStudentIdsForGrade(params.gradeLevelId);
    if (studentIds.length === 0) return;

    const recipientSet = new Set<number>();
    const studentByRecipient = new Map<number, number>();
    for (const studentId of studentIds) {
      const recipients = await getRecipientUserIdsForStudent(studentId);
      for (const uid of recipients) {
        recipientSet.add(uid);
        if (!studentByRecipient.has(uid)) {
          studentByRecipient.set(uid, studentId);
        }
      }
    }

    const rows = Array.from(recipientSet).map((uid) => ({
      userId: uid,
      studentId: studentByRecipient.get(uid) ?? null,
      title: params.title,
      body: params.body,
      type: 'schedule',
      dedupeKey: null,
      targetNav: 'schedule',
      targetEntityId: params.scheduleId,
      isRead: false,
    }));

    if (rows.length > 0) {
      await db.insert(notifications).values(rows);
    }
  } catch (err) {
    console.error('notifyStudentsInClass warning:', err);
  }
}

async function enrichClassSchedules(
  scheduleRows: Array<typeof classSchedules.$inferSelect>
) {
  if (scheduleRows.length === 0) return [];

  const scheduleIds = scheduleRows.map((s) => s.id);
  const [
    allGrades,
    allTerms,
    allEntries,
    allSubjects,
    allLessons,
    allUsers,
    allStudents,
    allEnrollments,
  ] = await Promise.all([
    db.select().from(gradeLevels),
    db.select().from(academicTerms),
    db
      .select()
      .from(classScheduleEntries)
      .where(inArray(classScheduleEntries.scheduleId, scheduleIds))
      .orderBy(asc(classScheduleEntries.dayOfWeek), asc(classScheduleEntries.startTime)),
    db.select().from(subjects),
    db.select().from(lessons),
    db.select({ id: users.id, displayName: users.displayName }).from(users),
    db
      .select({
        id: studentProfiles.id,
        gradeLevelId: studentProfiles.gradeLevelId,
        status: studentProfiles.status,
      })
      .from(studentProfiles),
    db
      .select({
        studentId: studentEnrollments.studentId,
        gradeLevelId: studentEnrollments.gradeLevelId,
        status: studentEnrollments.status,
      })
      .from(studentEnrollments),
  ]);

  const gradeMap = new Map(allGrades.map((g) => [g.id, g]));
  const termMap = new Map(allTerms.map((t) => [t.id, t]));
  const subjectMap = new Map(allSubjects.map((s) => [s.id, s]));
  const lessonMap = new Map(allLessons.map((l) => [l.id, l]));
  const userMap = new Map(allUsers.map((u) => [u.id, u.displayName]));

  const studentsByGrade = new Map<number, Set<number>>();
  for (const st of allStudents) {
    if (st.status !== 'active' || !st.gradeLevelId) continue;
    if (!studentsByGrade.has(st.gradeLevelId)) studentsByGrade.set(st.gradeLevelId, new Set());
    studentsByGrade.get(st.gradeLevelId)!.add(st.id);
  }
  for (const en of allEnrollments) {
    if (en.status !== 'active') continue;
    if (!studentsByGrade.has(en.gradeLevelId)) studentsByGrade.set(en.gradeLevelId, new Set());
    studentsByGrade.get(en.gradeLevelId)!.add(en.studentId);
  }

  const entriesBySchedule = new Map<number, Array<typeof classScheduleEntries.$inferSelect>>();
  for (const entry of allEntries) {
    const list = entriesBySchedule.get(entry.scheduleId) ?? [];
    list.push(entry);
    entriesBySchedule.set(entry.scheduleId, list);
  }

  return scheduleRows.map((sched) => {
    const grade = gradeMap.get(sched.gradeLevelId);
    const term = termMap.get(sched.academicTermId);
    const rawEntries = entriesBySchedule.get(sched.id) ?? [];

    return {
      id: sched.id,
      gradeLevelId: sched.gradeLevelId,
      gradeName: grade?.name || 'صف دراسي',
      gradeOrderIndex: grade?.orderIndex ?? 0,
      academicTermId: sched.academicTermId,
      termNumber: term?.termNumber ?? 1,
      termName: term?.name || term?.shortName || 'فصل دراسي',
      title: sched.title,
      timezone: sched.timezone,
      status: sched.status as 'active' | 'archived',
      versionNumber: sched.versionNumber,
      archiveReason: sched.archiveReason || '',
      enrolledStudentsCount: studentsByGrade.get(sched.gradeLevelId)?.size ?? 0,
      createdByName: userMap.get(sched.createdBy) || 'الإدارة',
      archivedByName: sched.archivedBy ? userMap.get(sched.archivedBy) || 'الإدارة' : null,
      archivedAt: sched.archivedAt ? sched.archivedAt.toISOString() : null,
      createdAt: sched.createdAt.toISOString(),
      updatedAt: sched.updatedAt.toISOString(),
      entries: rawEntries.map((entry) => {
        const subj = subjectMap.get(entry.subjectId);
        const lesson = entry.lessonId ? lessonMap.get(entry.lessonId) : null;
        return {
          id: entry.id,
          scheduleId: entry.scheduleId,
          subjectId: entry.subjectId,
          subjectTitle: subj?.title || 'مادة دراسية',
          subjectColor: subj?.color || '#0F766E',
          lessonId: entry.lessonId,
          lessonTitle: lesson?.title || null,
          dayOfWeek: entry.dayOfWeek,
          startTime: entry.startTime,
          endTime: entry.endTime,
          teacherName: entry.teacherName || '',
          notes: entry.notes || '',
          sortOrder: entry.sortOrder,
          updatedAt: entry.updatedAt.toISOString(),
        };
      }),
    };
  });
}

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; cause?: { code?: string } };
  return e.code === '23505' || e.cause?.code === '23505';
}

// ---------------------------------------------------------------------------
// Class-Level Weekly Schedules (Shared per Grade & Academic Term)
// ---------------------------------------------------------------------------

router.get('/class-schedules', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const isEditor = canManageContent(ctx.roles);
    const statusParam = String(req.query.status || (isEditor ? 'all' : 'active'));
    const gradeFilter = req.query.gradeLevelId ? Number(req.query.gradeLevelId) : null;
    const termFilter = req.query.academicTermId ? Number(req.query.academicTermId) : null;
    const requestedStudentId = req.query.studentId ? Number(req.query.studentId) : null;

    let studentClassInfo: {
      studentId: number;
      studentName: string;
      gradeLevelId: number | null;
      gradeName: string;
    } | null = null;

    if (!isEditor) {
      let targetStudentId = ctx.activeStudentId;
      if (requestedStudentId) {
        const allowed = canAccessStudentRecord({
          actorRoles: ctx.roles,
          actorStudentProfileId: ctx.studentProfileId,
          linkedStudentIds: ctx.linkedStudentIds,
          targetStudentId: requestedStudentId,
        });
        if (!allowed) {
          return res.status(403).json({ error: 'غير مصرح بالوصول إلى جدول فصل طالب آخر.' });
        }
        targetStudentId = requestedStudentId;
      }

      if (!targetStudentId) {
        return res.json({
          schedules: [],
          studentClassInfo: null,
          serverNow: new Date().toISOString(),
        });
      }

      const [spRows, enrollRows, allGrades] = await Promise.all([
        db
          .select()
          .from(studentProfiles)
          .where(eq(studentProfiles.id, targetStudentId))
          .limit(1),
        db
          .select()
          .from(studentEnrollments)
          .where(
            and(
              eq(studentEnrollments.studentId, targetStudentId),
              eq(studentEnrollments.status, 'active')
            )
          ),
        db.select().from(gradeLevels),
      ]);

      const sp = spRows[0];
      if (!sp) {
        return res.json({
          schedules: [],
          studentClassInfo: null,
          serverNow: new Date().toISOString(),
        });
      }

      const allowedGradeIds = new Set<number>();
      if (sp.gradeLevelId) allowedGradeIds.add(sp.gradeLevelId);
      for (const en of enrollRows) {
        allowedGradeIds.add(en.gradeLevelId);
      }

      const gradeObj = sp.gradeLevelId
        ? allGrades.find((g) => g.id === sp.gradeLevelId)
        : null;
      studentClassInfo = {
        studentId: sp.id,
        studentName: sp.displayName,
        gradeLevelId: sp.gradeLevelId,
        gradeName: gradeObj?.name || sp.gradeLevel || 'غير محدد',
      };

      if (allowedGradeIds.size === 0) {
        return res.json({
          schedules: [],
          studentClassInfo,
          serverNow: new Date().toISOString(),
        });
      }

      // If learner requested a specific grade they are NOT enrolled in, reject with 403
      if (gradeFilter && !allowedGradeIds.has(gradeFilter)) {
        return res.status(403).json({
          error: 'غير مصرح بعرض جدول فصل دراسي غير مسجل فيه.',
        });
      }

      const conditions = [inArray(classSchedules.gradeLevelId, Array.from(allowedGradeIds))];
      if (statusParam === 'active' || statusParam === 'archived') {
        conditions.push(eq(classSchedules.status, statusParam));
      }
      if (gradeFilter) conditions.push(eq(classSchedules.gradeLevelId, gradeFilter));
      if (termFilter) conditions.push(eq(classSchedules.academicTermId, termFilter));

      const raw = await db
        .select()
        .from(classSchedules)
        .where(and(...conditions))
        .orderBy(desc(classSchedules.status), desc(classSchedules.updatedAt));

      const schedules = await enrichClassSchedules(raw);
      return res.json({
        schedules,
        studentClassInfo,
        serverNow: new Date().toISOString(),
      });
    }

    // Admin / Content Manager view across all classes
    const conditions = [];
    if (statusParam === 'active' || statusParam === 'archived') {
      conditions.push(eq(classSchedules.status, statusParam));
    }
    if (gradeFilter) conditions.push(eq(classSchedules.gradeLevelId, gradeFilter));
    if (termFilter) conditions.push(eq(classSchedules.academicTermId, termFilter));

    const raw =
      conditions.length > 0
        ? await db
            .select()
            .from(classSchedules)
            .where(and(...conditions))
            .orderBy(asc(classSchedules.gradeLevelId), asc(classSchedules.academicTermId), desc(classSchedules.versionNumber))
        : await db
            .select()
            .from(classSchedules)
            .orderBy(asc(classSchedules.gradeLevelId), asc(classSchedules.academicTermId), desc(classSchedules.versionNumber));

    const schedules = await enrichClassSchedules(raw);
    res.json({
      schedules,
      studentClassInfo: null,
      serverNow: new Date().toISOString(),
    });
  } catch (err) {
    console.error('GET /schedules/class-schedules error:', err);
    res.status(500).json({ error: 'تعذر تحميل جداول الحصص الدراسية.' });
  }
});

router.post(
  '/class-schedules',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const { gradeLevelId, academicTermId, title, timezone, entries } = req.body || {};

      const parsedGradeId = Number(gradeLevelId);
      const parsedTermId = Number(academicTermId);
      if (!Number.isInteger(parsedGradeId) || parsedGradeId <= 0 || !Number.isInteger(parsedTermId) || parsedTermId <= 0) {
        return res.status(400).json({
          error: 'يرجى تحديد الصف الدراسي والفصل الدراسي قبل إنشاء الجدول.',
        });
      }

      const [gradeRows, termRows] = await Promise.all([
        db.select().from(gradeLevels).where(eq(gradeLevels.id, parsedGradeId)).limit(1),
        db.select().from(academicTerms).where(eq(academicTerms.id, parsedTermId)).limit(1),
      ]);
      const grade = gradeRows[0];
      const term = termRows[0];
      if (!grade || !term || term.gradeLevelId !== grade.id) {
        return res.status(400).json({
          error: 'الفصل الدراسي المحدد لا يتبع الصف الدراسي المختار.',
        });
      }

      // Enforce single active schedule per Class (grade + term)
      const existingActive = await db
        .select({ id: classSchedules.id })
        .from(classSchedules)
        .where(
          and(
            eq(classSchedules.gradeLevelId, parsedGradeId),
            eq(classSchedules.academicTermId, parsedTermId),
            eq(classSchedules.status, 'active')
          )
        )
        .limit(1);

      if (existingActive.length > 0) {
        return res.status(409).json({
          error:
            'يوجد جدول حصص نشط بالفعل لهذا الصف والفصل الدراسي. يُمنع إنشاء جداول مكررة للفصل نفسه — يمكنك تعديل الجدول الحالي أو أرشفته أولاً.',
        });
      }

      // Validate initial entries if provided
      const incomingEntries = Array.isArray(entries) ? entries : [];
      const validatedSlots: Array<{
        subjectId: number;
        lessonId: number | null;
        dayOfWeek: number;
        startTime: string;
        endTime: string;
        notes: string;
      }> = [];

      if (incomingEntries.length > 0) {
        const [allSubjRows, allLessonRows] = await Promise.all([
          db.select({ id: subjects.id }).from(subjects),
          db.select({ id: lessons.id, subjectId: lessons.subjectId }).from(lessons),
        ]);
        const validSubjectIds = new Set(allSubjRows.map((s) => s.id));
        const lessonSubjectMap = new Map(allLessonRows.map((l) => [l.id, l.subjectId]));

        for (const item of incomingEntries) {
          const subjectId = Number(item?.subjectId);
          const lessonId = item?.lessonId ? Number(item.lessonId) : null;
          const dayOfWeek = Number(item?.dayOfWeek);
          const startTime = String(item?.startTime || '').trim();
          const endTime = String(item?.endTime || '').trim();
          const notes = String(item?.notes || '').trim();

          if (!validSubjectIds.has(subjectId)) {
            return res.status(400).json({ error: 'إحدى المواد المختارة في الحصص غير موجودة.' });
          }
          if (lessonId !== null && lessonSubjectMap.get(lessonId) !== subjectId) {
            return res.status(400).json({ error: 'الدرس المحدد لا ينتمي إلى المادة المختارة.' });
          }

          const check = validateClassScheduleSlot(
            { dayOfWeek, startTime, endTime, subjectId, lessonId },
            validatedSlots
          );
          if (!check.ok) {
            return res.status(400).json({ error: check.error });
          }
          validatedSlots.push({ subjectId, lessonId, dayOfWeek, startTime, endTime, notes });
        }
      }

      const maxVersionRows = await db
        .select({
          maxVer: sql<number>`COALESCE(MAX(${classSchedules.versionNumber}), 0)`,
        })
        .from(classSchedules)
        .where(
          and(
            eq(classSchedules.gradeLevelId, parsedGradeId),
            eq(classSchedules.academicTermId, parsedTermId)
          )
        );
      const nextVersion = Number(maxVersionRows[0]?.maxVer ?? 0) + 1;

      const scheduleTitle =
        String(title || '').trim() || `جدول ${grade.name} — ${term.shortName}`;
      const tz = String(timezone || 'Asia/Riyadh').trim() || 'Asia/Riyadh';

      const created = await db.transaction(async (tx) => {
        const inserted = await tx
          .insert(classSchedules)
          .values({
            gradeLevelId: parsedGradeId,
            academicTermId: parsedTermId,
            title: scheduleTitle,
            timezone: tz,
            status: 'active',
            versionNumber: nextVersion,
            archiveReason: '',
            createdBy: ctx.userId,
          })
          .returning();
        const sched = inserted[0];

        if (validatedSlots.length > 0) {
          await tx.insert(classScheduleEntries).values(
            validatedSlots.map((slot, idx) => ({
              scheduleId: sched.id,
              subjectId: slot.subjectId,
              lessonId: slot.lessonId,
              dayOfWeek: slot.dayOfWeek,
              startTime: slot.startTime,
              endTime: slot.endTime,
              notes: slot.notes,
              sortOrder: idx + 1,
            }))
          );
        }

        return sched;
      });

      await notifyStudentsInClass({
        gradeLevelId: parsedGradeId,
        title: `تم نشر جدول حصص ${grade.name}`,
        body: `تم اعتماد "${scheduleTitle}" (${term.shortName}) ويشمل ${validatedSlots.length} حصة أسبوعية لجميع طلاب الصف.`,
        scheduleId: created.id,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'create_class_schedule',
        entityType: 'class_schedule',
        entityId: created.id,
        details: {
          gradeLevelId: parsedGradeId,
          academicTermId: parsedTermId,
          versionNumber: nextVersion,
          entriesCount: validatedSlots.length,
        },
      });

      const enriched = await enrichClassSchedules([created]);
      res.status(201).json({ schedule: enriched[0] });
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        return res.status(409).json({
          error:
            'يوجد جدول حصص نشط بالفعل لهذا الصف والفصل الدراسي. يُمنع إنشاء جداول مكررة للفصل نفسه.',
        });
      }
      console.error('POST /schedules/class-schedules error:', err);
      res.status(500).json({ error: 'تعذر إنشاء جدول الحصص الدراسي.' });
    }
  }
);

router.patch(
  '/class-schedules/:id',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const scheduleId = Number(req.params.id);
      const { title, timezone } = req.body || {};

      const rows = await db
        .select()
        .from(classSchedules)
        .where(eq(classSchedules.id, scheduleId))
        .limit(1);
      const current = rows[0];
      if (!current) {
        return res.status(404).json({ error: 'جدول الحصص غير موجود.' });
      }
      if (current.status !== 'active') {
        return res.status(400).json({
          error: 'لا يمكن تعديل جدول مؤرشف. يمكنك استعادته أو إنشاء جدول نشط جديد.',
        });
      }

      const updatedRows = await db
        .update(classSchedules)
        .set({
          title: String(title || '').trim() || current.title,
          timezone: String(timezone || '').trim() || current.timezone,
          updatedAt: new Date(),
        })
        .where(eq(classSchedules.id, scheduleId))
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_class_schedule',
        entityType: 'class_schedule',
        entityId: scheduleId,
        details: { title: updatedRows[0].title, timezone: updatedRows[0].timezone },
      });

      const enriched = await enrichClassSchedules(updatedRows);
      res.json({ schedule: enriched[0] });
    } catch (err) {
      console.error('PATCH /schedules/class-schedules/:id error:', err);
      res.status(500).json({ error: 'تعذر تحديث بيانات الجدول.' });
    }
  }
);

router.post(
  '/class-schedules/:id/entries',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const scheduleId = Number(req.params.id);
      const { subjectId, lessonId, dayOfWeek, startTime, endTime, teacherName, notes } = req.body || {};

      const schedRows = await db
        .select()
        .from(classSchedules)
        .where(eq(classSchedules.id, scheduleId))
        .limit(1);
      const sched = schedRows[0];
      if (!sched) {
        return res.status(404).json({ error: 'جدول الحصص غير موجود.' });
      }
      if (sched.status !== 'active') {
        return res.status(400).json({
          error: 'لا يمكن إضافة حصص إلى جدول مؤرشف.',
        });
      }

      const parsedSubjectId = Number(subjectId);
      const parsedLessonId = lessonId ? Number(lessonId) : null;
      const parsedDay = Number(dayOfWeek);
      const cleanStart = String(startTime || '').trim();
      const cleanEnd = String(endTime || '').trim();
      const cleanTeacher = String(teacherName || '').trim();
      const cleanNotes = String(notes || '').trim();

      const [subjRows, lessonRows, existingEntries] = await Promise.all([
        db.select().from(subjects).where(eq(subjects.id, parsedSubjectId)).limit(1),
        parsedLessonId
          ? db.select().from(lessons).where(eq(lessons.id, parsedLessonId)).limit(1)
          : Promise.resolve([]),
        db
          .select()
          .from(classScheduleEntries)
          .where(eq(classScheduleEntries.scheduleId, scheduleId)),
      ]);

      if (!subjRows[0]) {
        return res.status(400).json({ error: 'المادة الدراسية المختارة غير موجودة.' });
      }
      if (parsedLessonId && (!lessonRows[0] || lessonRows[0].subjectId !== parsedSubjectId)) {
        return res.status(400).json({ error: 'الدرس المختار لا ينتمي إلى المادة المحددة.' });
      }

      const check = validateClassScheduleSlot(
        {
          dayOfWeek: parsedDay,
          startTime: cleanStart,
          endTime: cleanEnd,
          subjectId: parsedSubjectId,
          lessonId: parsedLessonId,
        },
        existingEntries
      );
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }

      const inserted = await db
        .insert(classScheduleEntries)
        .values({
          scheduleId,
          subjectId: parsedSubjectId,
          lessonId: parsedLessonId,
          dayOfWeek: parsedDay,
          startTime: cleanStart,
          endTime: cleanEnd,
          teacherName: cleanTeacher,
          notes: cleanNotes,
          sortOrder: existingEntries.length + 1,
        })
        .returning();

      await db
        .update(classSchedules)
        .set({ updatedAt: new Date() })
        .where(eq(classSchedules.id, scheduleId));

      await notifyStudentsInClass({
        gradeLevelId: sched.gradeLevelId,
        title: 'تحديث على جدول الحصص الدراسي',
        body: `أُضيفت حصة ${subjRows[0].title}${lessonRows[0] ? ` (${lessonRows[0].title})` : ''} يوم ${DAY_NAMES_AR[parsedDay]} من ${cleanStart} إلى ${cleanEnd}.`,
        scheduleId,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'add_class_schedule_entry',
        entityType: 'class_schedule_entry',
        entityId: inserted[0].id,
        details: {
          scheduleId,
          subjectId: parsedSubjectId,
          lessonId: parsedLessonId,
          dayOfWeek: parsedDay,
          startTime: cleanStart,
          endTime: cleanEnd,
        },
      });

      const refreshed = await db
        .select()
        .from(classSchedules)
        .where(eq(classSchedules.id, scheduleId))
        .limit(1);
      const enriched = await enrichClassSchedules(refreshed);
      res.status(201).json({ entry: inserted[0], schedule: enriched[0] });
    } catch (err) {
      console.error('POST /schedules/class-schedules/:id/entries error:', err);
      res.status(500).json({ error: 'تعذر إضافة الحصة إلى الجدول.' });
    }
  }
);

router.patch(
  '/class-schedules/:id/entries/:entryId',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const scheduleId = Number(req.params.id);
      const entryId = Number(req.params.entryId);
      const { subjectId, lessonId, dayOfWeek, startTime, endTime, teacherName, notes } = req.body || {};

      const [schedRows, existingEntries] = await Promise.all([
        db.select().from(classSchedules).where(eq(classSchedules.id, scheduleId)).limit(1),
        db
          .select()
          .from(classScheduleEntries)
          .where(eq(classScheduleEntries.scheduleId, scheduleId)),
      ]);

      const sched = schedRows[0];
      if (!sched) {
        return res.status(404).json({ error: 'جدول الحصص غير موجود.' });
      }
      if (sched.status !== 'active') {
        return res.status(400).json({ error: 'لا يمكن تعديل حصص في جدول مؤرشف.' });
      }

      const currentEntry = existingEntries.find((e) => e.id === entryId);
      if (!currentEntry) {
        return res.status(404).json({ error: 'الحصة المطلوبة غير موجودة في هذا الجدول.' });
      }

      const nextSubjectId = subjectId !== undefined ? Number(subjectId) : currentEntry.subjectId;
      const nextLessonId =
        lessonId !== undefined ? (lessonId ? Number(lessonId) : null) : currentEntry.lessonId;
      const nextDay = dayOfWeek !== undefined ? Number(dayOfWeek) : currentEntry.dayOfWeek;
      const nextStart =
        startTime !== undefined ? String(startTime).trim() : currentEntry.startTime;
      const nextEnd = endTime !== undefined ? String(endTime).trim() : currentEntry.endTime;
      const nextTeacher =
        teacherName !== undefined ? String(teacherName).trim() : currentEntry.teacherName;
      const nextNotes = notes !== undefined ? String(notes).trim() : currentEntry.notes;

      const [subjRows, lessonRows] = await Promise.all([
        db.select().from(subjects).where(eq(subjects.id, nextSubjectId)).limit(1),
        nextLessonId
          ? db.select().from(lessons).where(eq(lessons.id, nextLessonId)).limit(1)
          : Promise.resolve([]),
      ]);
      if (!subjRows[0]) {
        return res.status(400).json({ error: 'المادة الدراسية المختارة غير موجودة.' });
      }
      if (nextLessonId && (!lessonRows[0] || lessonRows[0].subjectId !== nextSubjectId)) {
        return res.status(400).json({ error: 'الدرس المختار لا ينتمي إلى المادة المحددة.' });
      }

      const check = validateClassScheduleSlot(
        {
          id: entryId,
          dayOfWeek: nextDay,
          startTime: nextStart,
          endTime: nextEnd,
          subjectId: nextSubjectId,
          lessonId: nextLessonId,
        },
        existingEntries
      );
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }

      await db
        .update(classScheduleEntries)
        .set({
          subjectId: nextSubjectId,
          lessonId: nextLessonId,
          dayOfWeek: nextDay,
          startTime: nextStart,
          endTime: nextEnd,
          teacherName: nextTeacher,
          notes: nextNotes,
          updatedAt: new Date(),
        })
        .where(eq(classScheduleEntries.id, entryId));

      await db
        .update(classSchedules)
        .set({ updatedAt: new Date() })
        .where(eq(classSchedules.id, scheduleId));

      await notifyStudentsInClass({
        gradeLevelId: sched.gradeLevelId,
        title: 'تم تعديل موعد حصة في جدول صفك',
        body: `تم تحديث حصة ${subjRows[0].title}${lessonRows[0] ? ` (${lessonRows[0].title})` : ''} إلى يوم ${DAY_NAMES_AR[nextDay]} من ${nextStart} إلى ${nextEnd}.`,
        scheduleId,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'update_class_schedule_entry',
        entityType: 'class_schedule_entry',
        entityId: entryId,
        details: {
          scheduleId,
          subjectId: nextSubjectId,
          lessonId: nextLessonId,
          dayOfWeek: nextDay,
          startTime: nextStart,
          endTime: nextEnd,
        },
      });

      const refreshed = await db
        .select()
        .from(classSchedules)
        .where(eq(classSchedules.id, scheduleId))
        .limit(1);
      const enriched = await enrichClassSchedules(refreshed);
      res.json({ schedule: enriched[0] });
    } catch (err) {
      console.error('PATCH /schedules/class-schedules/:id/entries/:entryId error:', err);
      res.status(500).json({ error: 'تعذر تعديل الحصة الدراسية.' });
    }
  }
);

router.delete(
  '/class-schedules/:id/entries/:entryId',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const scheduleId = Number(req.params.id);
      const entryId = Number(req.params.entryId);

      const schedRows = await db
        .select()
        .from(classSchedules)
        .where(eq(classSchedules.id, scheduleId))
        .limit(1);
      const sched = schedRows[0];
      if (!sched) {
        return res.status(404).json({ error: 'جدول الحصص غير موجود.' });
      }
      if (sched.status !== 'active') {
        return res.status(400).json({ error: 'لا يمكن حذف حصص من جدول مؤرشف.' });
      }

      const deleted = await db
        .delete(classScheduleEntries)
        .where(
          and(
            eq(classScheduleEntries.id, entryId),
            eq(classScheduleEntries.scheduleId, scheduleId)
          )
        )
        .returning();

      if (deleted.length === 0) {
        return res.status(404).json({ error: 'الحصة غير موجودة.' });
      }

      await db
        .update(classSchedules)
        .set({ updatedAt: new Date() })
        .where(eq(classSchedules.id, scheduleId));

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'delete_class_schedule_entry',
        entityType: 'class_schedule_entry',
        entityId: entryId,
        details: { scheduleId },
      });

      const refreshed = await db
        .select()
        .from(classSchedules)
        .where(eq(classSchedules.id, scheduleId))
        .limit(1);
      const enriched = await enrichClassSchedules(refreshed);
      res.json({ schedule: enriched[0] });
    } catch (err) {
      console.error('DELETE /schedules/class-schedules/:id/entries/:entryId error:', err);
      res.status(500).json({ error: 'تعذر حذف الحصة من الجدول.' });
    }
  }
);

router.post(
  '/class-schedules/:id/archive',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const scheduleId = Number(req.params.id);
      const archiveReason = String(req.body?.reason || '').trim();

      const rows = await db
        .select()
        .from(classSchedules)
        .where(eq(classSchedules.id, scheduleId))
        .limit(1);
      const sched = rows[0];
      if (!sched) {
        return res.status(404).json({ error: 'جدول الحصص غير موجود.' });
      }
      if (sched.status === 'archived') {
        return res.status(400).json({ error: 'هذا الجدول مؤرشف بالفعل.' });
      }

      const updated = await db
        .update(classSchedules)
        .set({
          status: 'archived',
          archiveReason: archiveReason || 'تمت الأرشفة للاحتفاظ بالنسخة السابقة',
          archivedBy: ctx.userId,
          archivedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(classSchedules.id, scheduleId))
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'archive_class_schedule',
        entityType: 'class_schedule',
        entityId: scheduleId,
        details: {
          gradeLevelId: sched.gradeLevelId,
          academicTermId: sched.academicTermId,
          reason: archiveReason,
        },
      });

      const enriched = await enrichClassSchedules(updated);
      res.json({ schedule: enriched[0] });
    } catch (err) {
      console.error('POST /schedules/class-schedules/:id/archive error:', err);
      res.status(500).json({ error: 'تعذر أرشفة جدول الحصص.' });
    }
  }
);

router.post(
  '/class-schedules/:id/restore',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const scheduleId = Number(req.params.id);

      const rows = await db
        .select()
        .from(classSchedules)
        .where(eq(classSchedules.id, scheduleId))
        .limit(1);
      const target = rows[0];
      if (!target) {
        return res.status(404).json({ error: 'الجدول المطلوب استعادته غير موجود.' });
      }
      if (target.status === 'active') {
        return res.status(400).json({ error: 'هذا الجدول نشط بالفعل.' });
      }

      const restored = await db.transaction(async (tx) => {
        // Archive any currently active schedule for the same class first
        await tx
          .update(classSchedules)
          .set({
            status: 'archived',
            archiveReason: 'أُرشف تلقائياً عند استعادة نسخة سابقة من الأرشيف',
            archivedBy: ctx.userId,
            archivedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(classSchedules.gradeLevelId, target.gradeLevelId),
              eq(classSchedules.academicTermId, target.academicTermId),
              eq(classSchedules.status, 'active')
            )
          );

        const updated = await tx
          .update(classSchedules)
          .set({
            status: 'active',
            archivedAt: null,
            archivedBy: null,
            archiveReason: '',
            updatedAt: new Date(),
          })
          .where(eq(classSchedules.id, scheduleId))
          .returning();

        return updated[0];
      });

      await notifyStudentsInClass({
        gradeLevelId: target.gradeLevelId,
        title: 'تم تحديث جدول حصص صفك الدراسي',
        body: `تم اعتماد جدول الحصص "${restored.title}" (الإصدار ${restored.versionNumber}) كجدول نشط لجميع طلاب الصف.`,
        scheduleId: restored.id,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'restore_class_schedule',
        entityType: 'class_schedule',
        entityId: scheduleId,
        details: {
          gradeLevelId: target.gradeLevelId,
          academicTermId: target.academicTermId,
        },
      });

      const enriched = await enrichClassSchedules([restored]);
      res.json({ schedule: enriched[0] });
    } catch (err) {
      console.error('POST /schedules/class-schedules/:id/restore error:', err);
      res.status(500).json({ error: 'تعذر استعادة الجدول من الأرشيف.' });
    }
  }
);

// ---------------------------------------------------------------------------
// Legacy Individual Rules Endpoint — Disabled (Class-Level Schedules Only)
// ---------------------------------------------------------------------------

router.post(
  '/rules',
  requireAuth,
  requireRoles(['admin', 'content_manager']),
  async (_req: AuthRequest, res) => {
    return res.status(400).json({
      error:
        'لا يتم إنشاء جدول حصص مستقل لكل طالب. يرجى إنشاء جدول موحّد للفصل الدراسي عبر جداول الفصول.',
    });
  }
);

// ---------------------------------------------------------------------------
// Historical / Session Tracking Endpoints (Preserved for Backward Compatibility)
// ---------------------------------------------------------------------------

router.get('/sessions', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const isEditor = canManageContent(ctx.roles);
    const requestedStudentId = req.query.studentId ? Number(req.query.studentId) : null;

    let targetStudentId = ctx.activeStudentId;
    if (requestedStudentId) {
      const allowed = canAccessStudentRecord({
        actorRoles: ctx.roles,
        actorStudentProfileId: ctx.studentProfileId,
        linkedStudentIds: ctx.linkedStudentIds,
        targetStudentId: requestedStudentId,
      });
      if (!allowed) {
        return res.status(403).json({ error: 'غير مصرح بالوصول إلى جدول طالب آخر.' });
      }
      targetStudentId = requestedStudentId;
    }

    const now = new Date();
    const rawSessions =
      isEditor && !targetStudentId
        ? await db
            .select()
            .from(classSessions)
            .orderBy(asc(classSessions.sessionDate), asc(classSessions.startTime))
        : targetStudentId
          ? await db
              .select()
              .from(classSessions)
              .where(eq(classSessions.studentId, targetStudentId))
              .orderBy(asc(classSessions.sessionDate), asc(classSessions.startTime))
          : [];

    const [allSubjects, allLessons, allStudents, allProgress] = await Promise.all([
      db.select().from(subjects),
      db.select().from(lessons),
      db.select().from(studentProfiles),
      db.select().from(sessionProgress),
    ]);

    const sessions = await syncSessionStatusesInDb(rawSessions, allProgress, now);
    if (targetStudentId) {
      await syncStudentNotifications(targetStudentId, now, ctx.userId);
    }

    const enriched = sessions.map((s) => {
      const subj = allSubjects.find((x) => x.id === s.subjectId);
      const lesson = s.lessonId ? allLessons.find((x) => x.id === s.lessonId) : null;
      const student = allStudents.find((x) => x.id === s.studentId);
      const prog = allProgress.find(
        (p) => p.sessionId === s.id && p.studentId === s.studentId
      );
      const progressStatus = (prog?.status || 'not_started') as
        | 'not_started'
        | 'previewed'
        | 'in_progress'
        | 'completed';

      const evalRes = evaluateSessionStatus({
        sessionDate: s.sessionDate,
        startTime: s.startTime,
        endTime: s.endTime,
        timezone: s.timezone,
        earlyAccessHours: s.earlyAccessHours,
        persistedStatus: s.status,
        progressStatus,
        now,
      });

      return {
        ...s,
        subjectTitle: subj?.title || 'مادة',
        lessonTitle: lesson?.title || s.title,
        studentName: student?.displayName || 'طالب',
        computedStatus: evalRes.status,
        canOpenContent: isEditor ? true : evalRes.canOpenContent,
        canStartSession: isEditor ? true : evalRes.canStartSession,
        progressPct: prog?.progressPct ?? 0,
        progressStatus,
      };
    });

    res.json({ sessions: enriched, serverNow: now.toISOString() });
  } catch (err) {
    console.error('GET /schedules/sessions error:', err);
    res.status(500).json({ error: 'تعذر تحميل الجدول الأسبوعي.' });
  }
});

router.get('/sessions/:id', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const id = Number(req.params.id);
    const rows = await db
      .select()
      .from(classSessions)
      .where(eq(classSessions.id, id))
      .limit(1);
    const session = rows[0];
    if (!session) {
      return res.status(404).json({ error: 'الحصة غير موجودة.' });
    }

    const allowed = canAccessStudentRecord({
      actorRoles: ctx.roles,
      actorStudentProfileId: ctx.studentProfileId,
      linkedStudentIds: ctx.linkedStudentIds,
      targetStudentId: session.studentId,
    });
    if (!allowed) {
      return res.status(403).json({ error: 'غير مصرح بالوصول إلى هذه الحصة.' });
    }

    const items = await db
      .select()
      .from(sessionContentItems)
      .where(eq(sessionContentItems.sessionId, session.id))
      .orderBy(asc(sessionContentItems.sortOrder));

    const progRows = await db
      .select()
      .from(sessionProgress)
      .where(
        and(
          eq(sessionProgress.sessionId, session.id),
          eq(sessionProgress.studentId, session.studentId)
        )
      )
      .limit(1);

    const events = await db
      .select()
      .from(contentProgressEvents)
      .where(
        and(
          eq(contentProgressEvents.sessionId, session.id),
          eq(contentProgressEvents.studentId, session.studentId)
        )
      )
      .orderBy(desc(contentProgressEvents.serverTimestamp))
      .limit(20);

    const now = new Date();
    const syncedSessions = await syncSessionStatusesInDb([session], progRows, now);
    const syncedSession = syncedSessions[0] ?? session;
    const prog = progRows[0] ?? null;
    const progressStatus = (prog?.status || 'not_started') as
      | 'not_started'
      | 'previewed'
      | 'in_progress'
      | 'completed';

    const evalRes = evaluateSessionStatus({
      sessionDate: syncedSession.sessionDate,
      startTime: syncedSession.startTime,
      endTime: syncedSession.endTime,
      timezone: syncedSession.timezone,
      earlyAccessHours: syncedSession.earlyAccessHours,
      persistedStatus: syncedSession.status,
      progressStatus,
      now,
    });

    if (!canManageContent(ctx.roles) && !evalRes.canOpenContent) {
      return res.status(403).json({
        error: `الحصة غير متاحة للفتح بعد. تفتح المعاينة قبل الموعد بـ ${syncedSession.earlyAccessHours} ساعة.`,
      });
    }

    const lessonRows = syncedSession.lessonId
      ? await db.select().from(lessons).where(eq(lessons.id, syncedSession.lessonId)).limit(1)
      : [];
    const subjRows = await db
      .select()
      .from(subjects)
      .where(eq(subjects.id, syncedSession.subjectId))
      .limit(1);

    res.json({
      session: {
        ...syncedSession,
        computedStatus: evalRes.status,
        canOpenContent: evalRes.canOpenContent,
        canStartSession: evalRes.canStartSession,
      },
      subject: subjRows[0] ?? null,
      lesson: lessonRows[0] ?? null,
      items,
      progress: prog ?? {
        completedItemIds: [],
        currentItemId: null,
        progressPct: 0,
        status: 'not_started',
      },
      events,
      serverNow: now.toISOString(),
    });
  } catch (err) {
    console.error('GET /schedules/sessions/:id error:', err);
    res.status(500).json({ error: 'تعذر تحميل تفاصيل الحصة.' });
  }
});

router.post('/sessions/:id/events', requireAuth, forbidGuardianOnlyLearningTools, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const sessionId = Number(req.params.id);
    const { eventType, itemId, metadata } = req.body || {};

    const sessRows = await db
      .select()
      .from(classSessions)
      .where(eq(classSessions.id, sessionId))
      .limit(1);
    const session = sessRows[0];
    if (!session) {
      return res.status(404).json({ error: 'الحصة غير موجودة.' });
    }

    const allowed = canAccessStudentRecord({
      actorRoles: ctx.roles,
      actorStudentProfileId: ctx.studentProfileId,
      linkedStudentIds: ctx.linkedStudentIds,
      targetStudentId: session.studentId,
    });
    if (!allowed) {
      return res.status(403).json({ error: 'غير مصرح بتحديث تقدم هذه الحصة.' });
    }

    const validEvents = new Set([
      'preview_open',
      'session_start',
      'item_complete',
      'pause',
      'resume',
      'assessment_submit',
    ]);
    if (!validEvents.has(String(eventType))) {
      return res.status(400).json({ error: 'نوع الحدث غير مدعوم.' });
    }

    await db.insert(contentProgressEvents).values({
      sessionId,
      studentId: session.studentId,
      itemId: itemId ? Number(itemId) : null,
      eventType: String(eventType),
      metadata: metadata || {},
    });

    const items = await db
      .select()
      .from(sessionContentItems)
      .where(eq(sessionContentItems.sessionId, sessionId))
      .orderBy(asc(sessionContentItems.sortOrder));

    const existingProg = await db
      .select()
      .from(sessionProgress)
      .where(
        and(
          eq(sessionProgress.sessionId, sessionId),
          eq(sessionProgress.studentId, session.studentId)
        )
      )
      .limit(1);

    const prevCompleted = new Set<number>(existingProg[0]?.completedItemIds ?? []);
    if (
      (eventType === 'item_complete' || eventType === 'assessment_submit') &&
      itemId
    ) {
      prevCompleted.add(Number(itemId));
    }

    const allEvents = await db
      .select()
      .from(contentProgressEvents)
      .where(
        and(
          eq(contentProgressEvents.sessionId, sessionId),
          eq(contentProgressEvents.studentId, session.studentId)
        )
      );

    const hasPreviewOpened =
      eventType === 'preview_open' ||
      allEvents.some((e) => e.eventType === 'preview_open');
    const hasStarted =
      eventType === 'session_start' ||
      allEvents.some((e) => e.eventType === 'session_start');

    const computed = computeSessionProgress({
      items: items.map((i) => ({
        id: i.id,
        itemType: i.itemType as 'reading' | 'example' | 'activity' | 'assessment',
        weight: i.weight,
        isMandatory: i.isMandatory,
      })),
      completedItemIds: Array.from(prevCompleted),
      hasPreviewOpened,
      hasStarted,
    });

    const savedProg = await db
      .insert(sessionProgress)
      .values({
        sessionId,
        studentId: session.studentId,
        completedItemIds: Array.from(prevCompleted),
        currentItemId: itemId ? Number(itemId) : existingProg[0]?.currentItemId ?? null,
        progressPct: computed.progressPct,
        status: computed.status,
        lastSyncedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [sessionProgress.sessionId, sessionProgress.studentId],
        set: {
          completedItemIds: Array.from(prevCompleted),
          currentItemId: itemId ? Number(itemId) : existingProg[0]?.currentItemId ?? null,
          progressPct: computed.progressPct,
          status: computed.status,
          lastSyncedAt: new Date(),
        },
      })
      .returning();

    if (computed.canMarkCompleted) {
      await db
        .update(classSessions)
        .set({ status: 'completed' })
        .where(eq(classSessions.id, sessionId));

      const links = await db
        .select()
        .from(guardianStudentLinks)
        .where(eq(guardianStudentLinks.studentId, session.studentId));
      for (const link of links) {
        if (link.status === 'active') {
          const sp = await db
            .select()
            .from(studentProfiles)
            .where(eq(studentProfiles.id, session.studentId))
            .limit(1);
          await db.insert(notifications).values({
            userId: ctx.userId,
            studentId: session.studentId,
            title: 'اكتمال حصة دراسية',
            body: `أتم ${sp[0]?.displayName || 'الطالب'} متطلبات حصة "${session.title}" بنسبة 100%.`,
            type: 'schedule',
          });
        }
      }
    } else if (eventType === 'session_start' && session.status === 'upcoming') {
      await db
        .update(classSessions)
        .set({ status: 'started' })
        .where(eq(classSessions.id, sessionId));
    }

    res.json({
      progress: savedProg[0],
      computation: computed,
    });
  } catch (err) {
    console.error('POST /schedules/sessions/:id/events error:', err);
    res.status(500).json({ error: 'تعذر حفظ تقدم الحصة.' });
  }
});

export default router;
