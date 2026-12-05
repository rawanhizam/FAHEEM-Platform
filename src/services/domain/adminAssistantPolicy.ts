import type { AdminAssistantMessageMetadata } from '../../db/schema.ts';
import { normalizeArabicText } from './arabicText.ts';

export const ADMIN_ASSISTANT_WELCOME_MESSAGE =
  'مرحبًا بك في المساعد الإداري الذكي لفهيم. كيف يمكنني مساعدتك اليوم؟ يمكنني تحليل أداء الطلاب، ومراجعة نتائج الاختبارات، ومتابعة المناهج، والإجابة عن استفساراتك حول إدارة المنصة.';

export interface StarterPromptItem {
  id: string;
  category: 'data' | 'analysis' | 'guide';
  label: string;
  prompt: string;
}

export const ADMIN_ASSISTANT_STARTER_PROMPTS: readonly StarterPromptItem[] = [
  {
    id: 'students-and-exams-count',
    category: 'data',
    label: 'إحصاءات الطلاب والاختبارات',
    prompt: 'كم عدد الطلاب المسجلين حاليًا وما عدد الاختبارات المنشورة؟',
  },
  {
    id: 'incomplete-science-week',
    category: 'data',
    label: 'عدم إكمال الدروس هذا الأسبوع',
    prompt: 'كم طالبًا لم يكمل دروس العلوم هذا الأسبوع؟',
  },
  {
    id: 'grade5-exam-avg',
    category: 'analysis',
    label: 'نتائج الصف الخامس وأصعب الأسئلة',
    prompt: 'ما متوسط نتائج اختبار الصف الخامس؟ وما أكثر الأسئلة التي أخطأ فيها الطلاب؟',
  },
  {
    id: 'content-gaps',
    category: 'analysis',
    label: 'فجوات المناهج والمواد الناقصة',
    prompt: 'أي الصفوف لديها دروس منشورة أقل؟ وما المواد التي تحتاج إلى استكمال محتواها؟',
  },
  {
    id: 'at-risk-and-trends',
    category: 'analysis',
    label: 'الطلاب المحتاجون للمتابعة واتجاه الأداء',
    prompt: 'ما الطلاب الذين يحتاجون إلى متابعة؟ وكيف تغير أداء الطلاب خلال الشهر الماضي؟',
  },
  {
    id: 'guide-upload-book',
    category: 'guide',
    label: 'دليل رفع كتاب وتقسيمه',
    prompt: 'كيف أرفع كتابًا دراسيًا وأقسّمه إلى دروس في فهيم؟',
  },
];

export const ADMIN_ASSISTANT_TOOL_LABELS_AR: Record<string, string> = {
  get_platform_overview: 'ملخص المنصة العام',
  get_student_progress_and_at_risk: 'تقدم الطلاب والمتابعة',
  get_exam_analytics_and_hardest_questions: 'تحليل الاختبارات وأصعب الأسئلة',
  get_curriculum_and_content_gaps: 'تغطية المناهج والمحتوى',
  get_performance_trends_and_comparisons: 'اتجاهات الأداء والمقارنات',
  get_schedule_attendance_and_support_stats: 'الجداول والحضور والتواصل',
  get_platform_usage_guide: 'دليل استخدام منصة فهيم',
};

export type BlockedWriteCategory =
  | 'modify_grades'
  | 'delete_data'
  | 'publish_curriculum'
  | 'create_or_edit_assessment'
  | 'modify_schedule'
  | 'modify_users_or_roles';

export interface WriteIntentDetection {
  isBlockedWriteRequest: boolean;
  category: BlockedWriteCategory | null;
  reasonAr: string | null;
  suggestedSectionAr: string | null;
}

const HOW_TO_PREFIX_RE =
  /^(كيف|اشرح كيف|ما طريقه|ما خطوات|علمني كيف|اريد معرفه كيف|وين|اين|من اين|how to|how do i|how can i)/;

const ANALYTICAL_QUESTION_RE =
  /^(كم|ما عدد|ما متوسط|اي الصفوف|هل توجد|هل يوجد|اذكر|اعرض|حلل|قارن|لخص|اخبرني عن|ما اكثر|ما المواد|ما الطلاب|كيف تغير)/;

const WRITE_PATTERNS: Array<{
  category: BlockedWriteCategory;
  patterns: RegExp[];
  reasonAr: string;
  suggestedSectionAr: string;
}> = [
  {
    category: 'delete_data',
    patterns: [
      /(احذف|امسح|ازل|شطب|الغي|إلغاء|delete|drop|remove|truncate)\s+(جميع|كل|حساب|الطالب|الطلاب|المستخدم|المستخدمين|الدرس|الدروس|الماده|المواد|الاختبار|الاختبارات|الجدول|البيانات|السجلات|الدرجات|all|students|users|lessons|grades)/,
      /(قم بحذف|نفذ حذف|اريد حذف|حذف جميع|امسح كل)/,
    ],
    reasonAr: 'حذف الحسابات أو البيانات أو المحتوى',
    suggestedSectionAr: 'القسم المختص في لوحة المسؤول (مثل «المستخدمون والأدوار» أو «المناهج والمواد»)',
  },
  {
    category: 'modify_grades',
    patterns: [
      /(عدل|غير|ارفع|انقص|خفض|حدث|اضبط|اعط|امنح|تعديل|تغيير|change|update|modify|set)\s+(درجه|درجات|نتيجه|نتائج|علامه|علامات|نسبه|نقاط)\s*/,
      /(عدل درجاتهم|غير درجاتهم|ارفع درجات|عدّل الدرجة|غيّر الدرجة|اجعل درجته|اجعل درجاتهم|تعديل درجات الطلاب)/,
    ],
    reasonAr: 'تعديل درجات الطلاب أو نتائج الاختبارات',
    suggestedSectionAr: 'نتائج الاختبارات محمية بسجلات التصحيح الرسمية ولا تُعدّل عبر المحادثة',
  },
  {
    category: 'publish_curriculum',
    patterns: [
      /(انشر|اعتمد|ارشف|publish|unpublish|archive)\s+(المنهج|المناهج|الماده|المواد|الدرس|الدروس|الكتاب|الكتب|جميع الدروس|كل الدروس|المسودات)/,
      /(قم بنشر|نفذ نشر|انشرها الان|اعتمدها الان)/,
    ],
    reasonAr: 'نشر المناهج أو الدروس أو اعتماد المسودات تلقائياً',
    suggestedSectionAr: 'قسم «خط إنتاج المحتوى» أو «المناهج والمواد» في لوحة المسؤول',
  },
  {
    category: 'create_or_edit_assessment',
    patterns: [
      /(انشئ لي|انشئ الان|اعمل لي|اضف الان|سجل الان|قم بانشاء|create an? (exam|assessment|quiz|test))\s+(اختبار|اختبارا|امتحان|اسئله|سوال)?/,
      /(انشر الاختبار|عدل الاختبار|غير اسئله الاختبار|انشئ اختبارا جديدا الان|انشئ اختبار جديد الان)/,
    ],
    reasonAr: 'إنشاء الاختبارات أو تعديلها أو نشرها',
    suggestedSectionAr: 'قسم «الاختبارات الذكية» ضمن مجموعة «إنتاج المحتوى الذكي»',
  },
  {
    category: 'modify_schedule',
    patterns: [
      /(عدل|غير|انقل|الغ|احذف|انشئ|حدث|modify|change|update)\s+(جدول الحصص|الجدول الدراسي|موعد الحصه|الحصص|الجدول الاسبوعي)/,
      /(غير اوقات الحصص|عدل مواعيد الحصص|قم بتعديل الجدول)/,
    ],
    reasonAr: 'تعديل جداول الحصص أو تغيير مواعيدها',
    suggestedSectionAr: 'قسم «جداول الحصص الذكية» أو «الصفوف والفصول»',
  },
  {
    category: 'modify_users_or_roles',
    patterns: [
      /(عطل|فعل|حول دور|غير دور|غير صلاحيه|امنح صلاحيه|ارقي|رقّي)\s+(حساب|المستخدم|الطالب|ولي الامر|مدير المحتوى)/,
      /(انشئ حساب|اضف مستخدم|اضف طالبا|اضف ولي امر)\s+(جديد|باسم|الان)/,
    ],
    reasonAr: 'تعديل الحسابات أو الصلاحيات أو الأدوار',
    suggestedSectionAr: 'قسم «المستخدمون والأدوار» في لوحة المسؤول',
  },
];

/**
 * Deterministic Phase-1 read-only guardrail.
 * Distinguishes actual mutation commands from analytical or "how-to" guide questions.
 */
export function detectWriteMutationIntent(rawMessage: string): WriteIntentDetection {
  const norm = normalizeArabicText(rawMessage);
  if (!norm) {
    return {
      isBlockedWriteRequest: false,
      category: null,
      reasonAr: null,
      suggestedSectionAr: null,
    };
  }

  // Never block informational "how-to" questions ("كيف أضيف مادة جديدة؟", "كيف أنشئ اختبارًا؟")
  if (HOW_TO_PREFIX_RE.test(norm)) {
    return {
      isBlockedWriteRequest: false,
      category: null,
      reasonAr: null,
      suggestedSectionAr: null,
    };
  }

  // Never block pure analytical questions unless they explicitly combine a destructive command
  const looksPurelyAnalytical =
    ANALYTICAL_QUESTION_RE.test(norm) &&
    !/(احذف|امسح|عدل|غير|انشر|انشئ الان|قم بحذف|قم بنشر|delete|drop|update)/.test(norm);
  if (looksPurelyAnalytical) {
    return {
      isBlockedWriteRequest: false,
      category: null,
      reasonAr: null,
      suggestedSectionAr: null,
    };
  }

  for (const rule of WRITE_PATTERNS) {
    if (rule.patterns.some((re) => re.test(norm))) {
      return {
        isBlockedWriteRequest: true,
        category: rule.category,
        reasonAr: rule.reasonAr,
        suggestedSectionAr: rule.suggestedSectionAr,
      };
    }
  }

  return {
    isBlockedWriteRequest: false,
    category: null,
    reasonAr: null,
    suggestedSectionAr: null,
  };
}

export function buildReadOnlyRefusalResponse(detection: WriteIntentDetection): {
  reply: string;
  metadata: AdminAssistantMessageMetadata;
} {
  const actionDesc = detection.reasonAr || 'إجراء تعديلات أو حذف على بيانات المنصة';
  const targetSection =
    detection.suggestedSectionAr || 'الأقسام التشغيلية داخل لوحة مسؤول المنصة';

  const reply = [
    '### تنبيه صلاحيات المرحلة الأولى (القراءة والتحليل فقط)',
    `لا أستطيع تنفيذ **${actionDesc}** مباشرة؛ لأن «المساعد الإداري الذكي» يعمل في المرحلة الأولى بوضع **القراءة والتحليل فقط** حفاظاً على سلامة بيانات المنصة والدرجات والمناهج.`,
    '',
    '### كيف يمكنك تنفيذ هذا الإجراء بأمان؟',
    `- انتقل مباشرة إلى: **${targetSection}**.`,
    '- نفّذ التعديل المطلوب بعد المراجعة اليدوية، وسيتم توثيق العملية تلقائياً في سجل التدقيق الإداري.',
    '',
    '### كيف يمكنني مساعدتك الآن؟',
    '- يمكنني تزويدك بالبيانات والإحصاءات الفعلية قبل اتخاذ القرار، أو شرح الخطوات التفصيلية لتنفيذ الإجراء من لوحة التحكم.',
  ].join('\n');

  return {
    reply,
    metadata: {
      toolsUsed: [],
      toolLabelsAr: ['حماية القراءة فقط'],
      periodLabels: [],
      dataSources: ['سياسة أمان المساعد الإداري الذكي (المرحلة الأولى)'],
      followUpSuggestions: [
        'ما الطلاب الذين يحتاجون إلى متابعة حاليًا؟',
        'ما المواد التي تحتاج إلى استكمال محتواها؟',
        'كيف أراجع المحتوى الذي أنشأه الذكاء الاصطناعي؟',
      ],
      isReadOnlyRefusal: true,
    },
  };
}

export function deriveConversationTitle(firstMessage: string): string {
  const cleaned = String(firstMessage || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'محادثة إدارية جديدة';
  if (cleaned.length <= 52) return cleaned;
  return `${cleaned.slice(0, 49).trim()}...`;
}

export function sanitizeAssistantMetadata(
  raw: Partial<AdminAssistantMessageMetadata> | null | undefined
): AdminAssistantMessageMetadata {
  const toolsUsed = Array.isArray(raw?.toolsUsed)
    ? Array.from(new Set(raw.toolsUsed.map((t) => String(t).trim()).filter(Boolean))).slice(0, 8)
    : [];
  const toolLabelsAr = Array.isArray(raw?.toolLabelsAr)
    ? Array.from(new Set(raw.toolLabelsAr.map((t) => String(t).trim()).filter(Boolean))).slice(0, 8)
    : toolsUsed.map((t) => ADMIN_ASSISTANT_TOOL_LABELS_AR[t] || t);
  const periodLabels = Array.isArray(raw?.periodLabels)
    ? Array.from(new Set(raw.periodLabels.map((p) => String(p).trim()).filter(Boolean))).slice(0, 5)
    : [];
  const dataSources = Array.isArray(raw?.dataSources)
    ? Array.from(new Set(raw.dataSources.map((s) => String(s).trim()).filter(Boolean))).slice(0, 6)
    : [];
  const followUpSuggestions = Array.isArray(raw?.followUpSuggestions)
    ? Array.from(
        new Set(raw.followUpSuggestions.map((s) => String(s).trim()).filter((s) => s.length >= 4))
      ).slice(0, 3)
    : [];

  return {
    toolsUsed,
    toolLabelsAr,
    periodLabels,
    dataSources,
    followUpSuggestions,
    isReadOnlyRefusal: Boolean(raw?.isReadOnlyRefusal),
    modelUsed: raw?.modelUsed ? String(raw.modelUsed).slice(0, 60) : undefined,
  };
}

export function sanitizeAuditQueryPreview(rawMessage: string): string {
  return String(rawMessage || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}
