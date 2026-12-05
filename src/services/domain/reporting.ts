export type ReportRangePreset = '7d' | '30d' | '90d' | 'all' | 'custom';
export type TrendDirection = 'improving' | 'declining' | 'stable' | 'insufficient_data';
export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export interface ResolvedDateRange {
  preset: ReportRangePreset;
  start: Date | null;
  end: Date;
  fromIso: string | null;
  toIso: string;
  labelAr: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseSafeDateParam(raw: unknown): Date | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!ISO_DATE_RE.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function resolveReportDateRange(params: {
  range?: unknown;
  from?: unknown;
  to?: unknown;
  now?: Date;
}): ResolvedDateRange {
  const now = params.now ?? new Date();
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  const rawRange = String(params.range || '30d').trim().toLowerCase();
  if (rawRange === 'all') {
    return {
      preset: 'all',
      start: null,
      end: endOfToday,
      fromIso: null,
      toIso: endOfToday.toISOString().slice(0, 10),
      labelAr: 'كامل الفترة المسجلة',
    };
  }

  if (rawRange === 'custom') {
    const startParsed = parseSafeDateParam(params.from);
    const endParsed = parseSafeDateParam(params.to);
    if (startParsed && endParsed && startParsed.getTime() <= endParsed.getTime()) {
      const endBound = new Date(endParsed);
      endBound.setUTCHours(23, 59, 59, 999);
      return {
        preset: 'custom',
        start: startParsed,
        end: endBound,
        fromIso: startParsed.toISOString().slice(0, 10),
        toIso: endParsed.toISOString().slice(0, 10),
        labelAr: `من ${startParsed.toISOString().slice(0, 10)} إلى ${endParsed.toISOString().slice(0, 10)}`,
      };
    }
  }

  const days = rawRange === '7d' ? 7 : rawRange === '90d' ? 90 : 30;
  const preset: ReportRangePreset = rawRange === '7d' ? '7d' : rawRange === '90d' ? '90d' : '30d';
  const start = new Date(endOfToday.getTime() - (days - 1) * 86_400_000);
  start.setHours(0, 0, 0, 0);

  const labelAr =
    preset === '7d' ? 'آخر 7 أيام' : preset === '90d' ? 'آخر 90 يوماً' : 'آخر 30 يوماً';

  return {
    preset,
    start,
    end: endOfToday,
    fromIso: start.toISOString().slice(0, 10),
    toIso: endOfToday.toISOString().slice(0, 10),
    labelAr,
  };
}

export function isDateInRange(
  dateInput: Date | string | null | undefined,
  range: ResolvedDateRange
): boolean {
  if (!dateInput) return range.start === null;
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return false;
  if (range.start && d.getTime() < range.start.getTime()) return false;
  if (d.getTime() > range.end.getTime()) return false;
  return true;
}

export function dedupeByKey<T>(items: readonly T[], keyFn: (item: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = keyFn(item);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

export interface TrendSummary {
  direction: TrendDirection;
  deltaPct: number | null;
  labelAr: string;
}

/**
 * Compares earlier vs recent half of chronologically sorted score points.
 * Requires at least 2 real data points to avoid guessing trends from a single record.
 */
export function computePerformanceTrend(
  sortedScoresAsc: readonly number[]
): TrendSummary {
  if (sortedScoresAsc.length < 2) {
    return {
      direction: 'insufficient_data',
      deltaPct: null,
      labelAr: 'بيانات غير كافية للمقارنة',
    };
  }
  const mid = Math.floor(sortedScoresAsc.length / 2);
  const earlier = sortedScoresAsc.slice(0, mid);
  const recent = sortedScoresAsc.slice(mid);
  const earlierAvg = earlier.reduce((s, v) => s + v, 0) / earlier.length;
  const recentAvg = recent.reduce((s, v) => s + v, 0) / recent.length;
  const delta = Math.round(recentAvg - earlierAvg);

  if (delta >= 5) {
    return {
      direction: 'improving',
      deltaPct: delta,
      labelAr: `تحسّن (+${delta}%)`,
    };
  }
  if (delta <= -5) {
    return {
      direction: 'declining',
      deltaPct: delta,
      labelAr: `تراجع (${delta}%)`,
    };
  }
  return {
    direction: 'stable',
    deltaPct: delta,
    labelAr: 'مستقر',
  };
}

export interface ScoreDistributionBucket {
  key: string;
  labelAr: string;
  min: number;
  max: number;
  count: number;
  percentage: number;
  tone: 'emerald' | 'teal' | 'sky' | 'amber' | 'rose';
}

export function computeScoreDistribution(
  percentages: readonly number[]
): ScoreDistributionBucket[] {
  const defs: Array<{
    key: string;
    labelAr: string;
    min: number;
    max: number;
    tone: ScoreDistributionBucket['tone'];
  }> = [
    { key: '90_100', labelAr: '90% - 100% (ممتاز)', min: 90, max: 100, tone: 'emerald' },
    { key: '80_89', labelAr: '80% - 89% (جيد جداً)', min: 80, max: 89, tone: 'teal' },
    { key: '70_79', labelAr: '70% - 79% (جيد)', min: 70, max: 79, tone: 'sky' },
    { key: '60_69', labelAr: '60% - 69% (مقبول)', min: 60, max: 69, tone: 'amber' },
    { key: 'below_60', labelAr: 'أقل من 60% (يحتاج دعم)', min: 0, max: 59, tone: 'rose' },
  ];

  const total = percentages.length;
  return defs.map((d) => {
    const count = percentages.filter((p) => p >= d.min && p <= d.max).length;
    return {
      ...d,
      count,
      percentage: total > 0 ? Math.round((count / total) * 100) : 0,
    };
  });
}

export interface HardestQuestionItem {
  questionId: number;
  prompt: string;
  skillTag: string;
  difficulty: string;
  subjectTitle: string;
  assessmentTitle: string;
  totalAnswers: number;
  wrongAnswers: number;
  errorRatePct: number;
  correctRatePct: number;
}

export function analyzeHardestQuestions(params: {
  attempts: ReadonlyArray<{
    id: number;
    assessmentId: number;
    gradingDetailsJson: unknown;
  }>;
  questionsById: ReadonlyMap<
    number,
    { id: number; prompt: string; skillTag: string; difficulty: string; subjectId: number }
  >;
  subjectsById: ReadonlyMap<number, { title: string }>;
  assessmentsById: ReadonlyMap<number, { title: string; subjectId: number }>;
}): { hasAnswerData: boolean; items: HardestQuestionItem[] } {
  const agg = new Map<
    number,
    { total: number; wrong: number; assessmentId: number; skillTag: string }
  >();

  const uniqueAttempts = dedupeByKey(params.attempts, (a) => String(a.id));

  for (const att of uniqueAttempts) {
    if (!Array.isArray(att.gradingDetailsJson)) continue;
    for (const rawDetail of att.gradingDetailsJson) {
      if (!rawDetail || typeof rawDetail !== 'object') continue;
      const d = rawDetail as Record<string, unknown>;
      const qId = Number(d.questionId);
      if (!Number.isInteger(qId) || qId <= 0) continue;
      if (d.requiresManualReview === true) continue;
      if (typeof d.isCorrect !== 'boolean') continue;

      const cur = agg.get(qId) ?? {
        total: 0,
        wrong: 0,
        assessmentId: att.assessmentId,
        skillTag: typeof d.skillTag === 'string' ? d.skillTag : '',
      };
      cur.total += 1;
      if (!d.isCorrect) cur.wrong += 1;
      agg.set(qId, cur);
    }
  }

  if (agg.size === 0) {
    return { hasAnswerData: false, items: [] };
  }

  const items: HardestQuestionItem[] = [];
  for (const [questionId, stats] of agg.entries()) {
    const q = params.questionsById.get(questionId);
    const asm = params.assessmentsById.get(stats.assessmentId);
    const subjId = q?.subjectId ?? asm?.subjectId ?? 0;
    const errorRatePct = Math.round((stats.wrong / stats.total) * 100);
    items.push({
      questionId,
      prompt: q?.prompt || `سؤال رقم #${questionId}`,
      skillTag: q?.skillTag || stats.skillTag || 'مهارة عامة',
      difficulty: q?.difficulty || 'medium',
      subjectTitle: params.subjectsById.get(subjId)?.title || 'مادة دراسية',
      assessmentTitle: asm?.title || 'اختبار',
      totalAnswers: stats.total,
      wrongAnswers: stats.wrong,
      errorRatePct,
      correctRatePct: 100 - errorRatePct,
    });
  }

  items.sort((a, b) => {
    if (b.errorRatePct !== a.errorRatePct) return b.errorRatePct - a.errorRatePct;
    return b.wrongAnswers - a.wrongAnswers;
  });

  return { hasAnswerData: true, items };
}

export interface AtRiskStudentInput {
  studentId: number;
  displayName: string;
  gradeName: string;
  attemptsCount: number;
  averageScorePct: number | null;
  completedLessonsCount: number;
  totalAssignedLessons: number;
  completionRatePct: number | null;
  trend: TrendSummary;
  missedSessionsCount: number;
  absentCount: number;
}

export interface AtRiskStudentEntry {
  studentId: number;
  displayName: string;
  gradeName: string;
  priority: 'high' | 'medium';
  priorityLabelAr: string;
  averageScorePct: number | null;
  completionRatePct: number | null;
  trendLabelAr: string;
  reasons: string[];
}

export function detectAtRiskStudents(
  students: readonly AtRiskStudentInput[]
): AtRiskStudentEntry[] {
  const flagged: AtRiskStudentEntry[] = [];

  for (const st of students) {
    const reasons: string[] = [];
    let severityScore = 0;

    if (st.attemptsCount > 0 && st.averageScorePct !== null && st.averageScorePct < 60) {
      reasons.push(
        `انخفاض متوسط درجات الاختبارات إلى ${st.averageScorePct}% (من ${st.attemptsCount} محاولة)`
      );
      severityScore += st.averageScorePct < 45 ? 3 : 2;
    }

    if (st.trend.direction === 'declining' && st.trend.deltaPct !== null && st.trend.deltaPct <= -10) {
      reasons.push(
        `تراجع ملحوظ في الأداء بمقدار ${Math.abs(st.trend.deltaPct)}% مقارنة بالفترة السابقة`
      );
      severityScore += 2;
    }

    if (
      st.totalAssignedLessons >= 2 &&
      st.completionRatePct !== null &&
      st.completionRatePct < 40
    ) {
      reasons.push(
        `تأخر في إنجاز الدروس المقررة (${st.completedLessonsCount} من ${st.totalAssignedLessons} درس — ${st.completionRatePct}%)`
      );
      severityScore += 1;
    }

    if (st.missedSessionsCount >= 2) {
      reasons.push(`فوات ${st.missedSessionsCount} حصص دراسية مجدولة`);
      severityScore += 2;
    }

    if (st.absentCount >= 2) {
      reasons.push(`تسجيل ${st.absentCount} حالات غياب فعلية خلال الفترة`);
      severityScore += 2;
    }

    if (reasons.length > 0) {
      const priority: 'high' | 'medium' = severityScore >= 3 ? 'high' : 'medium';
      flagged.push({
        studentId: st.studentId,
        displayName: st.displayName,
        gradeName: st.gradeName,
        priority,
        priorityLabelAr: priority === 'high' ? 'أولوية عاجلة' : 'تحتاج متابعة',
        averageScorePct: st.averageScorePct,
        completionRatePct: st.completionRatePct,
        trendLabelAr: st.trend.labelAr,
        reasons,
      });
    }
  }

  flagged.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority === 'high' ? -1 : 1;
    return b.reasons.length - a.reasons.length;
  });

  return flagged;
}

export interface AttendanceAggregation {
  hasAttendanceData: boolean;
  totalRecords: number;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  excusedCount: number;
  attendanceRatePct: number | null;
}

export function computeAttendanceMetrics(
  records: ReadonlyArray<{ id?: number; status: string }>
): AttendanceAggregation {
  if (records.length === 0) {
    return {
      hasAttendanceData: false,
      totalRecords: 0,
      presentCount: 0,
      absentCount: 0,
      lateCount: 0,
      excusedCount: 0,
      attendanceRatePct: null,
    };
  }

  let presentCount = 0;
  let absentCount = 0;
  let lateCount = 0;
  let excusedCount = 0;

  for (const r of records) {
    if (r.status === 'present') presentCount += 1;
    else if (r.status === 'absent') absentCount += 1;
    else if (r.status === 'late') lateCount += 1;
    else if (r.status === 'excused') excusedCount += 1;
  }

  const totalRecords = records.length;
  // Present + late count as attended for attendance rate
  const attendanceRatePct = Math.round(((presentCount + lateCount) / totalRecords) * 100);

  return {
    hasAttendanceData: true,
    totalRecords,
    presentCount,
    absentCount,
    lateCount,
    excusedCount,
    attendanceRatePct,
  };
}

export interface GuardianMessagesMetrics {
  totalThreads: number;
  openThreads: number;
  repliedThreads: number;
  closedThreads: number;
  overdueThreads: number;
  avgFirstResponseHours: number | null;
  byCategory: Array<{ category: string; labelAr: string; count: number }>;
}

const CATEGORY_LABELS_AR: Record<string, string> = {
  general: 'استفسارات عامة',
  academic: 'أكاديمي ودراسي',
  schedule: 'الجداول والحصص',
  technical: 'دعم تقني',
};

export function computeGuardianMessagesMetrics(params: {
  threads: ReadonlyArray<{
    id: number;
    category: string;
    status: string;
    createdAt: Date | string;
    lastMessageAt: Date | string;
  }>;
  messages: ReadonlyArray<{
    threadId: number;
    senderRole: string;
    createdAt: Date | string;
  }>;
  now?: Date;
  overdueThresholdHours?: number;
}): GuardianMessagesMetrics {
  const now = params.now ?? new Date();
  const overdueMs = (params.overdueThresholdHours ?? 24) * 3_600_000;

  const uniqueThreads = dedupeByKey(params.threads, (t) => String(t.id));
  const msgsByThread = new Map<number, Array<{ senderRole: string; ts: number }>>();
  for (const m of params.messages) {
    const ts = new Date(m.createdAt).getTime();
    if (Number.isNaN(ts)) continue;
    const list = msgsByThread.get(m.threadId) ?? [];
    list.push({ senderRole: m.senderRole, ts });
    msgsByThread.set(m.threadId, list);
  }

  let openThreads = 0;
  let repliedThreads = 0;
  let closedThreads = 0;
  let overdueThreads = 0;
  const responseHoursList: number[] = [];
  const catCounts = new Map<string, number>();

  for (const t of uniqueThreads) {
    if (t.status === 'open') openThreads += 1;
    else if (t.status === 'replied') repliedThreads += 1;
    else if (t.status === 'closed') closedThreads += 1;

    catCounts.set(t.category, (catCounts.get(t.category) ?? 0) + 1);

    const threadMsgs = (msgsByThread.get(t.id) ?? []).sort((a, b) => a.ts - b.ts);
    const firstGuardianMsg = threadMsgs.find((m) => m.senderRole === 'guardian');
    const firstStaffReply = firstGuardianMsg
      ? threadMsgs.find((m) => m.senderRole !== 'guardian' && m.ts >= firstGuardianMsg.ts)
      : threadMsgs.find((m) => m.senderRole !== 'guardian');

    if (firstGuardianMsg && firstStaffReply) {
      const diffHours = Math.max(0, (firstStaffReply.ts - firstGuardianMsg.ts) / 3_600_000);
      responseHoursList.push(diffHours);
    }

    if (t.status === 'open') {
      const refTime = new Date(t.lastMessageAt || t.createdAt).getTime();
      if (!Number.isNaN(refTime) && now.getTime() - refTime > overdueMs) {
        overdueThreads += 1;
      }
    }
  }

  const avgFirstResponseHours =
    responseHoursList.length > 0
      ? Math.round(
          (responseHoursList.reduce((s, h) => s + h, 0) / responseHoursList.length) * 10
        ) / 10
      : null;

  const byCategory = Array.from(catCounts.entries())
    .map(([category, count]) => ({
      category,
      labelAr: CATEGORY_LABELS_AR[category] || category,
      count,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    totalThreads: uniqueThreads.length,
    openThreads,
    repliedThreads,
    closedThreads,
    overdueThreads,
    avgFirstResponseHours,
    byCategory,
  };
}

export interface SmartInsightsPayload {
  headline: string;
  strengths: string[];
  concerns: string[];
  recommendations: string[];
  methodology: string[];
}

export function buildAdminSmartInsights(params: {
  totalStudents: number;
  publishedLessons: number;
  completedLessonsCount: number;
  attemptsCount: number;
  averageScorePct: number | null;
  passRatePct: number | null;
  atRiskCount: number;
  hardestQuestion?: HardestQuestionItem | null;
  overdueGuardianThreads: number;
  hasAttendanceData: boolean;
  attendanceRatePct: number | null;
}): SmartInsightsPayload {
  const strengths: string[] = [];
  const concerns: string[] = [];
  const recommendations: string[] = [];

  if (params.attemptsCount > 0 && params.averageScorePct !== null) {
    if (params.averageScorePct >= 80) {
      strengths.push(
        `متوسط نتائج الاختبارات قوي (${params.averageScorePct}%) بنسبة نجاح ${params.passRatePct ?? 0}% عبر ${params.attemptsCount} محاولة.`
      );
    } else if (params.averageScorePct < 65) {
      concerns.push(
        `متوسط درجات الاختبارات منخفض (${params.averageScorePct}%) عبر ${params.attemptsCount} محاولة.`
      );
      recommendations.push(
        'مراجعة الدروس المرتبطة بالاختبارات ذات المتوسط المنخفض وتقديم حصص تقوية مركّزة.'
      );
    } else {
      strengths.push(
        `متوسط الأداء في الاختبارات مستقر عند ${params.averageScorePct}% من إجمالي ${params.attemptsCount} محاولة.`
      );
    }
  } else {
    concerns.push('لم تُسجل محاولات اختبارات كافية خلال الفترة المحددة لتحليل متوسط الدرجات.');
  }

  if (params.completedLessonsCount > 0) {
    strengths.push(
      `تم تسجيل ${params.completedLessonsCount} حالة إكمال للدروس من إجمالي ${params.publishedLessons} درس منشور.`
    );
  } else if (params.publishedLessons > 0) {
    concerns.push('لم تُسجل دروس مكتملة خلال الفترة المحددة رغم توفر دروس منشورة.');
    recommendations.push('متابعة تفعيل جدول الحصص وتنبيه الطلاب لإكمال الدروس المقررة.');
  }

  if (params.atRiskCount > 0) {
    concerns.push(
      `تم رصد ${params.atRiskCount} طالب/طلاب يحتاجون إلى متابعة بناءً على الدرجات أو نسب الإنجاز المسجلة.`
    );
    recommendations.push(
      'مراجعة تبويب «طلاب يحتاجون متابعة» والتواصل مع أولياء أمورهم لوضع خطة دعم مبكرة.'
    );
  }

  if (params.hardestQuestion && params.hardestQuestion.errorRatePct >= 40) {
    concerns.push(
      `أعلى نسبة أخطاء مسجلة كانت في مهارة «${params.hardestQuestion.skillTag}» بنسبة خطأ ${params.hardestQuestion.errorRatePct}% (${params.hardestQuestion.wrongAnswers} من ${params.hardestQuestion.totalAnswers} إجابة).`
    );
    recommendations.push(
      `تعزيز الشرح والأمثلة التطبيقية لمهارة «${params.hardestQuestion.skillTag}» في مادة ${params.hardestQuestion.subjectTitle}.`
    );
  }

  if (params.overdueGuardianThreads > 0) {
    concerns.push(
      `توجد ${params.overdueGuardianThreads} محادثة مفتوحة لأولياء الأمور تجاوزت 24 ساعة دون رد.`
    );
    recommendations.push('إعطاء أولوية للرد على رسائل أولياء الأمور المتأخرة لتحسين سرعة الاستجابة.');
  }

  if (params.hasAttendanceData && params.attendanceRatePct !== null) {
    if (params.attendanceRatePct >= 85) {
      strengths.push(`نسبة الحضور المسجلة مرتفعة (${params.attendanceRatePct}%).`);
    } else {
      concerns.push(`نسبة الحضور المسجلة تبلغ ${params.attendanceRatePct}% وتحتاج متابعة.`);
      recommendations.push('مراجعة حالات الغياب والتأخر حسب الصف والطالب في تقرير الحضور.');
    }
  } else {
    recommendations.push(
      'استخدم أداة «تسجيل حضور حصة» داخل تبويب الحضور والجدول لتفعيل مؤشرات الحضور والغياب الفعلية.'
    );
  }

  const headline =
    params.totalStudents === 0
      ? 'لا توجد بيانات طلاب كافية ضمن نطاق التصفية الحالي.'
      : params.attemptsCount > 0 && params.averageScorePct !== null
        ? `يشمل التحليل ${params.totalStudents} طالباً بمتوسط اختبارات ${params.averageScorePct}% و${params.completedLessonsCount} درساً مكتملاً ضمن الفترة المحددة.`
        : `يشمل التحليل ${params.totalStudents} طالباً و${params.publishedLessons} درساً منشوراً دون محاولات اختبار مسجلة في هذه الفترة.`;

  return {
    headline,
    strengths,
    concerns,
    recommendations,
    methodology: [
      'متوسط الدرجات = مجموع النسب المئوية لجميع المحاولات المصحّحة الفعلية ÷ عدد المحاولات (بعد إزالة أي تكرار).',
      'نسبة النجاح = (عدد المحاولات التي حققت درجة الاجتياز ÷ إجمالي المحاولات المصحّحة) × 100.',
      'نسبة إكمال الدروس لكل طالب = (عدد الدروس المكتملة الفريدة ÷ إجمالي الدروس المنشورة المتاحة لصفه) × 100.',
      'نسبة الحضور تُحسب فقط من سجلات الحضور الفعلية (الحضور + التأخر ÷ إجمالي السجلات)، وتُعرض كغير متوفرة عند غياب السجلات.',
      'تحليل الأسئلة الأكثر خطأً يعتمد حصراً على تفاصيل تصحيح إجابات الطلاب الفعلية (grading_details_json).',
    ],
  };
}

export function buildStudentSmartInsights(params: {
  studentName: string;
  completedLessonsCount: number;
  totalAssignedLessons: number;
  completionRatePct: number | null;
  attemptsCount: number;
  averageScorePct: number | null;
  trend: TrendSummary;
  strongSkills: ReadonlyArray<{ skillTag: string; masteryPct: number }>;
  weakSkills: ReadonlyArray<{ skillTag: string; masteryPct: number }>;
  upcomingExamsCount: number;
}): SmartInsightsPayload {
  const strengths: string[] = [];
  const concerns: string[] = [];
  const recommendations: string[] = [];

  if (params.attemptsCount > 0 && params.averageScorePct !== null) {
    if (params.averageScorePct >= 85) {
      strengths.push(
        `أداء متميز في الاختبارات بمتوسط ${params.averageScorePct}% عبر ${params.attemptsCount} محاولة.`
      );
    } else if (params.averageScorePct >= 70) {
      strengths.push(
        `مستوى جيد في الاختبارات بمتوسط ${params.averageScorePct}% عبر ${params.attemptsCount} محاولة.`
      );
    } else {
      concerns.push(
        `متوسط درجات الاختبارات (${params.averageScorePct}%) يحتاج إلى مراجعة وتدريب إضافي.`
      );
      recommendations.push(
        'التركيز على مراجعة الدروس المرتبطة بالاختبارات السابقة وحل تدريبات إضافية قبل الاختبار القادم.'
      );
    }
  } else {
    concerns.push('لم تُسجل محاولات اختبار خلال الفترة المحددة بعد.');
  }

  if (params.strongSkills.length > 0) {
    const top = params.strongSkills
      .slice(0, 2)
      .map((s) => `${s.skillTag} (${s.masteryPct}%)`)
      .join('، ');
    strengths.push(`أقوى المهارات المتقنة: ${top}.`);
  }

  if (params.weakSkills.length > 0) {
    const weak = params.weakSkills
      .slice(0, 2)
      .map((s) => `${s.skillTag} (${s.masteryPct}%)`)
      .join('، ');
    concerns.push(`مهارات تحتاج إلى تحسين: ${weak}.`);
    recommendations.push(`تخصيص وقت مراجعة مركّز لمهارات: ${weak}.`);
  }

  if (params.totalAssignedLessons > 0 && params.completionRatePct !== null) {
    if (params.completionRatePct >= 75) {
      strengths.push(
        `إنجاز مرتفع للدروس المقررة (${params.completedLessonsCount} من ${params.totalAssignedLessons} درس — ${params.completionRatePct}%).`
      );
    } else {
      const remaining = Math.max(0, params.totalAssignedLessons - params.completedLessonsCount);
      recommendations.push(
        `إكمال ${remaining} درساً متبقياً لرفع نسبة الإنجاز من ${params.completionRatePct}% إلى أكثر من 80%.`
      );
    }
  }

  if (params.upcomingExamsCount > 0) {
    recommendations.push(
      `الاستعداد لـ ${params.upcomingExamsCount} اختبار/اختبارات قادمة عبر مراجعة الملخصات والمهارات الأقل إتقاناً.`
    );
  }

  if (params.trend.direction === 'improving' && params.trend.deltaPct !== null) {
    strengths.push(`مسار الأداء في تحسّن مستمر بمقدار +${params.trend.deltaPct}%.`);
  } else if (params.trend.direction === 'declining' && params.trend.deltaPct !== null) {
    concerns.push(`تراجع الأداء بمقدار ${Math.abs(params.trend.deltaPct)}% مقارنة بالمحاولات الأسبق.`);
  }

  if (params.attemptsCount === 0 && params.completedLessonsCount === 0 && recommendations.length === 0) {
    recommendations.push(
      'ابدأ بإكمال الدروس المقررة وتجربة اختبار تدريبي لتظهر مؤشرات أدائك ونقاط قوتك هنا.'
    );
  }

  const headline =
    params.attemptsCount === 0 && params.completedLessonsCount === 0
      ? `لا توجد أنشطة مكتملة أو اختبارات مسجلة لـ ${params.studentName} في هذه الفترة بعد.`
      : `أكمل ${params.studentName} ${params.completedLessonsCount} درساً${
          params.averageScorePct !== null
            ? ` وحقق متوسط اختبارات ${params.averageScorePct}%`
            : ''
        } ضمن الفترة المحددة.`;

  return {
    headline,
    strengths,
    concerns,
    recommendations,
    methodology: [
      'نسبة الإنجاز = (عدد الدروس المكتملة الفريدة ÷ إجمالي الدروس المنشورة في نطاق التصفية) × 100.',
      'متوسط الاختبارات = مجموع نسب المحاولات المصحّحة ضمن الفترة ÷ عدد المحاولات.',
      'مؤشر التحسّن/التراجع يقارن متوسط النصف الأحدث من المحاولات بالنصف الأسبق عند توفر محاولتين على الأقل.',
    ],
  };
}
