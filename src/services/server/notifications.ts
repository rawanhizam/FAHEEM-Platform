import { desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  assessments,
  attempts,
  classSessions,
  enrollments,
  guardianProfiles,
  guardianStudentLinks,
  notifications,
  sessionProgress,
  studentProfiles,
  subjects,
} from '../../db/schema.ts';
import { computeStudentReminderNotifications } from '../domain/notifications.ts';
import { evaluateSessionStatus } from '../domain/schedule.ts';
import type { AuthenticatedContext } from './auth.ts';

type ClassSessionRow = typeof classSessions.$inferSelect;
type SessionProgressRow = typeof sessionProgress.$inferSelect;

export async function syncSessionStatusesInDb(
  sessionRows: ClassSessionRow[],
  progressRows: SessionProgressRow[],
  now: Date = new Date()
): Promise<ClassSessionRow[]> {
  const progressMap = new Map<string, SessionProgressRow>();
  for (const p of progressRows) {
    progressMap.set(`${p.sessionId}:${p.studentId}`, p);
  }

  const updates: Array<{ id: number; status: string }> = [];
  const result = sessionRows.map((s) => {
    if (s.status === 'cancelled' || s.status === 'completed') {
      return s;
    }
    const prog = progressMap.get(`${s.id}:${s.studentId}`);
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

    if (evalRes.status !== s.status) {
      updates.push({ id: s.id, status: evalRes.status });
      return { ...s, status: evalRes.status };
    }
    return s;
  });

  if (updates.length > 0) {
    await Promise.all(
      updates.map((u) =>
        db
          .update(classSessions)
          .set({ status: u.status })
          .where(eq(classSessions.id, u.id))
      )
    );
  }

  return result;
}

export async function getRecipientUserIdsForStudent(
  studentId: number,
  extraUserId?: number
): Promise<number[]> {
  const [spRows, links] = await Promise.all([
    db
      .select({ userId: studentProfiles.userId })
      .from(studentProfiles)
      .where(eq(studentProfiles.id, studentId))
      .limit(1),
    db
      .select({ guardianId: guardianStudentLinks.guardianId, status: guardianStudentLinks.status })
      .from(guardianStudentLinks)
      .where(eq(guardianStudentLinks.studentId, studentId)),
  ]);

  const userIds = new Set<number>();
  if (spRows[0]) userIds.add(spRows[0].userId);
  if (extraUserId) userIds.add(extraUserId);

  const activeGuardianIds = links.filter((l) => l.status === 'active').map((l) => l.guardianId);
  if (activeGuardianIds.length > 0) {
    const guardians = await db.select().from(guardianProfiles);
    for (const g of guardians) {
      if (activeGuardianIds.includes(g.id)) {
        userIds.add(g.userId);
      }
    }
  }

  return Array.from(userIds);
}

export async function syncStudentNotifications(
  studentId: number,
  now: Date = new Date(),
  viewerUserId?: number
): Promise<void> {
  const [
    spRows,
    rawSessions,
    progRows,
    enrollmentRows,
    publishedAssessments,
    allSubjects,
    studentAttempts,
  ] = await Promise.all([
    db.select().from(studentProfiles).where(eq(studentProfiles.id, studentId)).limit(1),
    db.select().from(classSessions).where(eq(classSessions.studentId, studentId)),
    db.select().from(sessionProgress).where(eq(sessionProgress.studentId, studentId)),
    db.select().from(enrollments).where(eq(enrollments.studentId, studentId)),
    db.select().from(assessments).where(eq(assessments.status, 'published')),
    db.select().from(subjects),
    db.select().from(attempts).where(eq(attempts.studentId, studentId)),
  ]);

  const student = spRows[0];
  if (!student) return;

  const syncedSessions = await syncSessionStatusesInDb(rawSessions, progRows, now);
  const subjectTitleMap = new Map(allSubjects.map((s) => [s.id, s.title]));
  const enrolledSubjectIds = new Set(enrollmentRows.map((e) => e.subjectId));

  const sessionInputs = syncedSessions.map((s) => {
    const prog = progRows.find((p) => p.sessionId === s.id);
    return {
      id: s.id,
      title: s.title,
      subjectTitle: subjectTitleMap.get(s.subjectId) || 'مادة',
      sessionDate: s.sessionDate,
      startTime: s.startTime,
      endTime: s.endTime,
      timezone: s.timezone,
      earlyAccessHours: s.earlyAccessHours,
      persistedStatus: s.status,
      progressStatus: (prog?.status || 'not_started') as
        | 'not_started'
        | 'previewed'
        | 'in_progress'
        | 'completed',
    };
  });

  const relevantAssessments = publishedAssessments
    .filter(
      (a) =>
        a.dueAt !== null &&
        (enrolledSubjectIds.size === 0 || enrolledSubjectIds.has(a.subjectId))
    )
    .map((a) => ({
      id: a.id,
      title: a.title,
      subjectTitle: subjectTitleMap.get(a.subjectId) || 'مادة',
      dueAt: a.dueAt,
      status: a.status,
      maxAttempts: a.maxAttempts,
    }));

  const attemptCountsByAssessmentId: Record<number, number> = {};
  for (const att of studentAttempts) {
    attemptCountsByAssessmentId[att.assessmentId] =
      (attemptCountsByAssessmentId[att.assessmentId] ?? 0) + 1;
  }

  const candidates = computeStudentReminderNotifications({
    studentId,
    now,
    sessions: sessionInputs,
    assessments: relevantAssessments,
    attemptCountsByAssessmentId,
  });

  if (candidates.length === 0) return;

  const recipientUserIds = await getRecipientUserIdsForStudent(studentId, viewerUserId);
  const rowsToInsert = recipientUserIds.flatMap((recipientUserId) =>
    candidates.map((c) => ({
      userId: recipientUserId,
      studentId: c.studentId,
      title: c.title,
      body: c.body,
      type: c.type,
      dedupeKey: c.dedupeKey,
      targetNav: c.targetNav,
      targetEntityId: c.targetEntityId,
      isRead: false,
    }))
  );

  if (rowsToInsert.length > 0) {
    await db
      .insert(notifications)
      .values(rowsToInsert)
      .onConflictDoNothing({
        target: [notifications.userId, notifications.dedupeKey],
      });
  }
}

export async function getNotificationsForAuthContext(
  ctx: AuthenticatedContext,
  now: Date = new Date()
) {
  if (ctx.notificationsEnabled === false) {
    return [];
  }

  if (ctx.activeStudentId) {
    await syncStudentNotifications(ctx.activeStudentId, now, ctx.userId);
  }

  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, ctx.userId))
    .orderBy(desc(notifications.createdAt))
    .limit(25);

  if (ctx.guardianProfileId && ctx.activeStudentId) {
    return rows.filter(
      (n) => n.studentId === ctx.activeStudentId || n.studentId === null
    );
  }

  return rows;
}
