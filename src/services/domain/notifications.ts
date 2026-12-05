import { evaluateSessionStatus, getSessionTimingInfo } from './schedule.ts';

export interface NotificationSessionInput {
  id: number;
  title: string;
  subjectTitle: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  timezone: string;
  earlyAccessHours: number;
  persistedStatus: string;
  progressStatus: 'not_started' | 'previewed' | 'in_progress' | 'completed';
}

export interface NotificationAssessmentInput {
  id: number;
  title: string;
  subjectTitle: string;
  dueAt: string | Date | null;
  status: string;
  maxAttempts: number;
}

export interface GeneratedNotificationCandidate {
  dedupeKey: string;
  studentId: number;
  title: string;
  body: string;
  type: 'schedule' | 'assessment';
  targetNav: 'schedule' | 'assessments';
  targetEntityId: number;
}

export function computeStudentReminderNotifications(params: {
  studentId: number;
  now?: Date;
  sessions: NotificationSessionInput[];
  assessments: NotificationAssessmentInput[];
  attemptCountsByAssessmentId: Record<number, number>;
}): GeneratedNotificationCandidate[] {
  const {
    studentId,
    now = new Date(),
    sessions,
    assessments,
    attemptCountsByAssessmentId,
  } = params;

  const candidates: GeneratedNotificationCandidate[] = [];

  for (const s of sessions) {
    const evalRes = evaluateSessionStatus({
      sessionDate: s.sessionDate,
      startTime: s.startTime,
      endTime: s.endTime,
      timezone: s.timezone,
      earlyAccessHours: s.earlyAccessHours,
      persistedStatus: s.persistedStatus,
      progressStatus: s.progressStatus,
      now,
    });

    if (
      evalRes.status === 'cancelled' ||
      evalRes.status === 'completed' ||
      evalRes.status === 'missed'
    ) {
      continue;
    }

    const timing = getSessionTimingInfo({
      sessionDate: s.sessionDate,
      startTime: s.startTime,
      endTime: s.endTime,
      timezone: s.timezone,
      now,
    });

    // Live session happening right now
    if (timing.minutesUntilStart <= 0 && timing.minutesUntilEnd >= 0) {
      candidates.push({
        dedupeKey: `session_live:${s.id}:s${studentId}`,
        studentId,
        title: `الحصة جارية الآن: ${s.title}`,
        body: `بدأت حصة ${s.subjectTitle} (${s.startTime}–${s.endTime}). يمكنك الدخول الآن لمتابعة الدرس.`,
        type: 'schedule',
        targetNav: 'schedule',
        targetEntityId: s.id,
      });
      continue;
    }

    // Starting within 60 minutes
    if (timing.minutesUntilStart > 0 && timing.minutesUntilStart <= 60) {
      const mins = Math.max(1, Math.ceil(timing.minutesUntilStart));
      candidates.push({
        dedupeKey: `session_soon_60m:${s.id}:s${studentId}`,
        studentId,
        title: `حصة تبدأ قريباً: ${s.title}`,
        body: `تبدأ حصة ${s.subjectTitle} خلال ${mins} دقيقة (${s.startTime}).`,
        type: 'schedule',
        targetNav: 'schedule',
        targetEntityId: s.id,
      });
      continue;
    }

    // Upcoming within 24 hours
    if (timing.minutesUntilStart > 60 && timing.minutesUntilStart <= 24 * 60) {
      candidates.push({
        dedupeKey: `session_upcoming_24h:${s.id}:s${studentId}`,
        studentId,
        title: `الحصة القادمة: ${s.title}`,
        body: `لديك حصة ${s.subjectTitle} بتاريخ ${s.sessionDate} الساعة ${s.startTime}.`,
        type: 'schedule',
        targetNav: 'schedule',
        targetEntityId: s.id,
      });
    }
  }

  for (const asm of assessments) {
    if (asm.status !== 'published' || !asm.dueAt) continue;
    const usedAttempts = attemptCountsByAssessmentId[asm.id] ?? 0;
    if (usedAttempts > 0) continue; // Already submitted at least once

    const dueMs = new Date(asm.dueAt).getTime();
    if (Number.isNaN(dueMs)) continue;

    const hoursRemaining = (dueMs - now.getTime()) / (60 * 60 * 1000);
    if (hoursRemaining <= 0) continue;

    if (hoursRemaining <= 6) {
      const hrs = Math.max(1, Math.ceil(hoursRemaining));
      candidates.push({
        dedupeKey: `assessment_due_6h:${asm.id}:s${studentId}`,
        studentId,
        title: `موعد نهائي عاجل: ${asm.title}`,
        body: `تبقى نحو ${hrs} ساعة على إغلاق اختبار ${asm.subjectTitle}. بادر بالتسليم قبل انتهاء الوقت.`,
        type: 'assessment',
        targetNav: 'assessments',
        targetEntityId: asm.id,
      });
    } else if (hoursRemaining <= 48) {
      const hrs = Math.ceil(hoursRemaining);
      candidates.push({
        dedupeKey: `assessment_due_48h:${asm.id}:s${studentId}`,
        studentId,
        title: `موعد نهائي قريب لاختبار: ${asm.title}`,
        body: `يتبقى ${hrs} ساعة على الموعد النهائي لتسليم اختبار ${asm.subjectTitle}.`,
        type: 'assessment',
        targetNav: 'assessments',
        targetEntityId: asm.id,
      });
    }
  }

  return candidates;
}
