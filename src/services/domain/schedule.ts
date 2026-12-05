export type ComputedSessionStatus =
  | 'upcoming'
  | 'preview_available'
  | 'started'
  | 'in_progress'
  | 'completed'
  | 'missed'
  | 'cancelled';

export interface WeeklyRuleInput {
  daysOfWeek: number[]; // 0=Sun..6=Sat
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
}

export function generateSessionDatesForRule(rule: WeeklyRuleInput): string[] {
  const daySet = new Set(rule.daysOfWeek);
  const start = new Date(`${rule.startDate}T00:00:00Z`);
  const end = new Date(`${rule.endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return [];
  }

  const dates: string[] = [];
  const cursor = new Date(start);
  let safetyCounter = 0;
  while (cursor <= end && safetyCounter < 180) {
    safetyCounter += 1;
    if (daySet.has(cursor.getUTCDay())) {
      dates.push(cursor.toISOString().slice(0, 10));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export function getDateTimeInTimezoneMs(
  dateStr: string,
  timeStr: string
): number {
  // Both session date/time and timezone-converted server now are mapped onto
  // UTC wall-clock milliseconds so OS local timezone / DST never skews comparisons.
  const iso = `${dateStr}T${timeStr}:00Z`;
  return new Date(iso).getTime();
}

export function getNowDatePartsInTimezone(
  now: Date,
  timezone: string
): { date: string; time: string; timestampMs: number } {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Asia/Riyadh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const map = new Map(parts.map((p) => [p.type, p.value]));
    const date = `${map.get('year')}-${map.get('month')}-${map.get('day')}`;
    const hour = map.get('hour') === '24' ? '00' : map.get('hour') || '00';
    const minute = map.get('minute') || '00';
    const time = `${hour}:${minute}`;
    return {
      date,
      time,
      timestampMs: new Date(`${date}T${time}:00Z`).getTime(),
    };
  } catch {
    const date = now.toISOString().slice(0, 10);
    const time = now.toISOString().slice(11, 16);
    return { date, time, timestampMs: new Date(`${date}T${time}:00Z`).getTime() };
  }
}

export function getSessionTimingInfo(params: {
  sessionDate: string;
  startTime: string;
  endTime: string;
  timezone: string;
  now?: Date;
}): { minutesUntilStart: number; minutesUntilEnd: number } {
  const { sessionDate, startTime, endTime, timezone, now = new Date() } = params;
  const tzNow = getNowDatePartsInTimezone(now, timezone);
  const startMs = getDateTimeInTimezoneMs(sessionDate, startTime);
  const endMs = getDateTimeInTimezoneMs(sessionDate, endTime);
  return {
    minutesUntilStart: (startMs - tzNow.timestampMs) / 60000,
    minutesUntilEnd: (endMs - tzNow.timestampMs) / 60000,
  };
}

export function evaluateSessionStatus(params: {
  sessionDate: string;
  startTime: string;
  endTime: string;
  timezone: string;
  earlyAccessHours: number;
  persistedStatus: string;
  progressStatus: 'not_started' | 'previewed' | 'in_progress' | 'completed';
  now?: Date;
}): { status: ComputedSessionStatus; canOpenContent: boolean; canStartSession: boolean } {
  const {
    sessionDate,
    startTime,
    endTime,
    timezone,
    earlyAccessHours,
    persistedStatus,
    progressStatus,
    now = new Date(),
  } = params;

  if (persistedStatus === 'cancelled') {
    return { status: 'cancelled', canOpenContent: false, canStartSession: false };
  }
  if (progressStatus === 'completed' || persistedStatus === 'completed') {
    return { status: 'completed', canOpenContent: true, canStartSession: true };
  }

  const tzNow = getNowDatePartsInTimezone(now, timezone);
  const startMs = getDateTimeInTimezoneMs(sessionDate, startTime);
  const endMs = getDateTimeInTimezoneMs(sessionDate, endTime);
  const earlyMs = startMs - Math.max(0, earlyAccessHours) * 60 * 60 * 1000;

  if (progressStatus === 'in_progress') {
    return {
      status: 'in_progress',
      canOpenContent: true,
      canStartSession: tzNow.timestampMs >= earlyMs,
    };
  }

  if (tzNow.timestampMs > endMs) {
    return { status: 'missed', canOpenContent: true, canStartSession: false };
  }

  if (tzNow.timestampMs >= startMs && tzNow.timestampMs <= endMs) {
    return {
      status: 'started',
      canOpenContent: true,
      canStartSession: true,
    };
  }

  if (tzNow.timestampMs >= earlyMs) {
    return {
      status: 'preview_available',
      canOpenContent: true,
      canStartSession: true,
    };
  }

  return {
    status: 'upcoming',
    canOpenContent: false,
    canStartSession: false,
  };
}

export const SCHEDULE_TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseTimeToMinutes(timeStr: string): number | null {
  if (!SCHEDULE_TIME_REGEX.test(timeStr)) return null;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

export interface ClassScheduleSlotInput {
  id?: number;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  subjectId: number;
  lessonId?: number | null;
}

export function validateClassScheduleSlot(
  slot: ClassScheduleSlotInput,
  existingSlotsOnSameSchedule: Array<{
    id?: number;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
  }> = []
): { ok: true } | { ok: false; error: string } {
  const day = Number(slot.dayOfWeek);
  if (!Number.isInteger(day) || day < 0 || day > 6) {
    return { ok: false, error: 'اليوم المحدد غير صالح. يرجى اختيار يوم بين الأحد والسبت.' };
  }
  if (!Number.isInteger(Number(slot.subjectId)) || Number(slot.subjectId) <= 0) {
    return { ok: false, error: 'يرجى اختيار المادة الدراسية للحصة.' };
  }
  const startMin = parseTimeToMinutes(String(slot.startTime || '').trim());
  const endMin = parseTimeToMinutes(String(slot.endTime || '').trim());
  if (startMin === null || endMin === null) {
    return { ok: false, error: 'صيغة الوقت غير صحيحة. يجب أن تكون بصيغة HH:MM.' };
  }
  if (endMin <= startMin) {
    return { ok: false, error: 'يجب أن يكون وقت نهاية الحصة بعد وقت البداية.' };
  }

  for (const existing of existingSlotsOnSameSchedule) {
    if (slot.id && existing.id && slot.id === existing.id) continue;
    if (Number(existing.dayOfWeek) !== day) continue;
    const exStart = parseTimeToMinutes(existing.startTime);
    const exEnd = parseTimeToMinutes(existing.endTime);
    if (exStart === null || exEnd === null) continue;
    // Overlap check: [startMin, endMin) intersects [exStart, exEnd)
    if (startMin < exEnd && exStart < endMin) {
      return {
        ok: false,
        error: `يوجد تعارض في التوقيت مع حصة أخرى في نفس اليوم (${existing.startTime}–${existing.endTime}).`,
      };
    }
  }

  return { ok: true };
}

