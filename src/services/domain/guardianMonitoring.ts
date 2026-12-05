import type { NavSection } from '../../components/SidebarAndHeader.tsx';

export type GuardianNavSection =
  | 'guardian'
  | 'guardian_schedule'
  | 'guardian_exams'
  | 'guardian_grades'
  | 'guardian_evaluations'
  | 'guardian_progress'
  | 'guardian_reports'
  | 'guardian_analytics'
  | 'support'
  | 'settings';

export const ALLOWED_GUARDIAN_NAV_SECTIONS: ReadonlySet<NavSection> = new Set<NavSection>([
  'guardian',
  'guardian_schedule',
  'guardian_exams',
  'guardian_grades',
  'guardian_evaluations',
  'guardian_progress',
  'guardian_reports',
  'guardian_analytics',
  'support',
  'settings',
]);

export function resolveGuardianSafeNav(requested: NavSection | string): GuardianNavSection {
  if (ALLOWED_GUARDIAN_NAV_SECTIONS.has(requested as NavSection)) {
    return requested as GuardianNavSection;
  }
  return 'guardian';
}

export function mapNotificationToGuardianNav(
  notifType: string,
  targetNav?: string | null
): GuardianNavSection {
  if (notifType === 'schedule' || targetNav === 'schedule') {
    return 'guardian_schedule';
  }
  if (notifType === 'assessment' || targetNav === 'assessments') {
    return 'guardian_exams';
  }
  if (notifType === 'support' || targetNav === 'support') {
    return 'support';
  }
  return 'guardian_reports';
}

export interface AcademicLevelSummary {
  levelKey: 'excellent' | 'very_good' | 'good' | 'needs_support' | 'new_student';
  labelAr: string;
  descriptionAr: string;
  tone: 'emerald' | 'teal' | 'amber' | 'rose' | 'slate';
}

export function classifyAcademicLevel(params: {
  averageScorePct: number;
  completionRatePct: number;
  attemptsCount: number;
}): AcademicLevelSummary {
  const { averageScorePct, completionRatePct, attemptsCount } = params;

  if (attemptsCount === 0 && completionRatePct === 0) {
    return {
      levelKey: 'new_student',
      labelAr: 'بداية المسار',
      descriptionAr: 'لم تُسجّل اختبارات أو دروس مكتملة بعد. ستظهر المؤشرات فور بدء النشاط الدراسي.',
      tone: 'slate',
    };
  }

  const weighted =
    attemptsCount > 0
      ? Math.round(averageScorePct * 0.7 + completionRatePct * 0.3)
      : completionRatePct;

  if (weighted >= 88) {
    return {
      levelKey: 'excellent',
      labelAr: 'ممتاز',
      descriptionAr: 'أداء أكاديمي متميز وثبات واضح في إتقان المهارات والواجبات.',
      tone: 'emerald',
    };
  }
  if (weighted >= 75) {
    return {
      levelKey: 'very_good',
      labelAr: 'جيد جداً',
      descriptionAr: 'تقدم دراسي مستقر ونتائج إيجابية مع إمكانية الوصول إلى التميز.',
      tone: 'teal',
    };
  }
  if (weighted >= 60) {
    return {
      levelKey: 'good',
      labelAr: 'جيد',
      descriptionAr: 'مستوى مقبول، ويُوصى بمتابعة المراجعة المنتظمة قبل مواعيد الاختبارات.',
      tone: 'amber',
    };
  }
  return {
    levelKey: 'needs_support',
    labelAr: 'يحتاج دعم إضافي',
    descriptionAr: 'يحتاج الطالب إلى متابعة مركّزة في المهارات الأساسية وإتمام الدروس المتأخرة.',
    tone: 'rose',
  };
}

export type ExamTimingStatus = 'completed' | 'upcoming' | 'overdue' | 'available';

export interface ExamTimingSummary {
  status: ExamTimingStatus;
  labelAr: string;
  daysRemaining: number | null;
}

export function classifyExamTiming(params: {
  dueAt: string | Date | null | undefined;
  now: Date;
  attemptsCount: number;
  maxAttempts: number;
  passed: boolean;
}): ExamTimingSummary {
  if (params.passed || (params.attemptsCount > 0 && params.attemptsCount >= params.maxAttempts)) {
    return {
      status: 'completed',
      labelAr: params.passed ? 'مكتمل (اجتياز)' : 'مكتمل',
      daysRemaining: null,
    };
  }

  if (!params.dueAt) {
    return {
      status: 'available',
      labelAr: 'متاح بدون موعد نهائي',
      daysRemaining: null,
    };
  }

  const dueDate = params.dueAt instanceof Date ? params.dueAt : new Date(params.dueAt);
  if (Number.isNaN(dueDate.getTime())) {
    return {
      status: 'available',
      labelAr: 'متاح',
      daysRemaining: null,
    };
  }

  const diffMs = dueDate.getTime() - params.now.getTime();
  if (diffMs < 0) {
    return {
      status: 'overdue',
      labelAr: 'انتهى الموعد',
      daysRemaining: 0,
    };
  }

  const daysRemaining = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  return {
    status: 'upcoming',
    labelAr: daysRemaining <= 1 ? 'قريب جداً' : 'قادم',
    daysRemaining,
  };
}

export function classifySkillMasteryTier(masteryPct: number): {
  tier: 'mastered' | 'developing' | 'needs_support';
  labelAr: string;
} {
  if (masteryPct >= 80) {
    return { tier: 'mastered', labelAr: 'متقن' };
  }
  if (masteryPct >= 60) {
    return { tier: 'developing', labelAr: 'قيد التطور' };
  }
  return { tier: 'needs_support', labelAr: 'يحتاج دعم' };
}
