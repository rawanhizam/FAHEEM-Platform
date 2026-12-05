export type ContentWorkflowStatus =
  | 'draft'
  | 'processing'
  | 'in_review'
  | 'approved'
  | 'published'
  | 'archived';

export interface WorkflowStatusMeta {
  code: ContentWorkflowStatus;
  label: string;
  shortLabel: string;
  textClass: string;
  surfaceClass: string;
  dotClass: string;
}

export const WORKFLOW_STATUS_META: Record<ContentWorkflowStatus, WorkflowStatusMeta> = {
  draft: {
    code: 'draft',
    label: 'مسودة',
    shortLabel: 'مسودة',
    textClass: 'text-slate-700',
    surfaceClass: 'bg-slate-100 border-slate-200 text-slate-700',
    dotClass: 'bg-slate-400',
  },
  processing: {
    code: 'processing',
    label: 'قيد المعالجة',
    shortLabel: 'قيد المعالجة',
    textClass: 'text-sky-700',
    surfaceClass: 'bg-sky-50 border-sky-200 text-sky-800',
    dotClass: 'bg-sky-500',
  },
  in_review: {
    code: 'in_review',
    label: 'بانتظار المراجعة',
    shortLabel: 'بانتظار المراجعة',
    textClass: 'text-amber-800',
    surfaceClass: 'bg-amber-50 border-amber-200 text-amber-900',
    dotClass: 'bg-amber-500',
  },
  approved: {
    code: 'approved',
    label: 'معتمد',
    shortLabel: 'معتمد',
    textClass: 'text-indigo-800',
    surfaceClass: 'bg-indigo-50 border-indigo-200 text-indigo-800',
    dotClass: 'bg-indigo-600',
  },
  published: {
    code: 'published',
    label: 'منشور',
    shortLabel: 'منشور',
    textClass: 'text-emerald-800',
    surfaceClass: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    dotClass: 'bg-emerald-600',
  },
  archived: {
    code: 'archived',
    label: 'مؤرشف',
    shortLabel: 'مؤرشف',
    textClass: 'text-slate-500',
    surfaceClass: 'bg-slate-50 border-slate-200 text-slate-500',
    dotClass: 'bg-slate-400',
  },
};

export function normalizeWorkflowStatus(raw: string | null | undefined): ContentWorkflowStatus {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'processing') return 'processing';
  if (val === 'in_review' || val === 'pending_review') return 'in_review';
  if (val === 'approved') return 'approved';
  if (val === 'published') return 'published';
  if (val === 'archived') return 'archived';
  return 'draft';
}

export function getWorkflowStatusMeta(raw: string | null | undefined): WorkflowStatusMeta {
  return WORKFLOW_STATUS_META[normalizeWorkflowStatus(raw)];
}

export const ALLOWED_WORKFLOW_STATUSES: ContentWorkflowStatus[] = [
  'draft',
  'processing',
  'in_review',
  'approved',
  'published',
  'archived',
];

export const STAGE_LABELS: Record<'elementary' | 'middle' | 'high', string> = {
  elementary: 'المرحلة الابتدائية',
  middle: 'المرحلة المتوسطة',
  high: 'المرحلة الثانوية',
};

export const ROLE_LABELS: Record<string, string> = {
  admin: 'مسؤول المنصة',
  content_manager: 'مدير المحتوى',
  learner: 'طالب',
  guardian: 'ولي أمر',
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  admin_claimed: 'تأسيس مسؤول المنصة',
  admin_created_user: 'إنشاء حساب مستخدم',
  admin_updated_roles: 'تعديل أدوار مستخدم',
  admin_updated_user_status: 'تغيير حالة حساب مستخدم',
  admin_sent_user_login_otp: 'إرسال رمز دخول بالبريد',
  admin_tested_email_delivery: 'اختبار خدمة البريد الإلكتروني',
  update_user_roles: 'تعديل صلاحيات مستخدم',
  guardian_registered: 'تسجيل حساب ولي أمر',
  email_verified_via_link: 'تفعيل البريد الإلكتروني عبر الرابط',
  guardian_linked_student: 'ربط ملف طالب بولي أمر',
  create_subject: 'إنشاء مادة دراسية',
  update_subject: 'تحديث/نشر مادة',
  delete_subject: 'حذف مادة',
  create_textbook_subject: 'إنشاء مادة ورفع كتاب PDF',
  upload_replace_textbook_pdf: 'رفع/استبدال كتاب PDF',
  ai_analyze_divide_textbook: 'تحليل وتقسيم كتاب بالذكاء الاصطناعي',
  update_textbook_lesson_structure: 'تعديل هيكل تقسيم الدروس',
  approve_textbook_structure: 'اعتماد تقسيم الدروس',
  split_textbook_lessons_pdf: 'توليد ملفات PDF للدروس',
  publish_textbook_subject: 'نشر المادة ودروسها للطلاب',
  create_unit: 'إضافة وحدة دراسية',
  update_unit: 'تعديل وحدة دراسية',
  delete_unit: 'حذف وحدة دراسية',
  create_lesson: 'إنشاء درس',
  update_lesson: 'تعديل/نشر درس',
  delete_lesson: 'حذف درس',
  create_book: 'إضافة كتاب دراسي',
  update_book: 'تحديث كتاب دراسي',
  delete_book: 'حذف كتاب دراسي',
  upload_library_asset: 'رفع ملف إلى المكتبة',
  replace_library_asset: 'استبدال ملف في المكتبة',
  update_library_asset: 'تحديث ملف في المكتبة',
  delete_library_asset: 'حذف ملف من المكتبة',
  create_learning_resource: 'إضافة مصدر تعليمي',
  update_learning_resource: 'تحديث مصدر تعليمي',
  create_assessment: 'إنشاء اختبار',
  update_assessment: 'تحديث/نشر اختبار',
  create_class_schedule: 'إنشاء جدول حصص فصل دراسي',
  update_class_schedule: 'تحديث جدول حصص فصل',
  add_class_schedule_entry: 'إضافة حصة إلى جدول الفصل',
  update_class_schedule_entry: 'تعديل حصة في جدول الفصل',
  delete_class_schedule_entry: 'حذف حصة من جدول الفصل',
  archive_class_schedule: 'أرشفة جدول حصص',
  restore_class_schedule: 'استعادة جدول حصص من الأرشيف',
  update_term_status: 'تحديث حالة فصل دراسي',
  create_subscription_plan: 'إنشاء خطة اشتراك',
  update_subscription_plan: 'تعديل خطة اشتراك',
  delete_subscription_plan: 'حذف خطة اشتراك',
  create_user_subscription: 'تعيين اشتراك لمستخدم',
  update_user_subscription: 'تحديث اشتراك مستخدم',
  delete_user_subscription: 'إلغاء/حذف اشتراك مستخدم',
  update_platform_settings: 'تحديث إعدادات النظام',
  ai_analyze_source: 'تحليل مصدر عبر الوكيل الذكي',
  ai_admin_orchestrate: 'تشغيل أمر وكيل الإدارة الذكي',
  ai_commit_draft: 'حفظ مسودة الوكيل الذكي',
  ai_commit_approved: 'اعتماد مسودة الوكيل الذكي',
  ai_commit_published: 'نشر مخرجات الوكيل الذكي',
  smart_import_analyzed_assessment: 'تحليل ملف اختبار بالذكاء الاصطناعي',
  smart_import_analyzed_schedule: 'تحليل ملف جدول حصص بالذكاء الاصطناعي',
  smart_import_updated_draft: 'تعديل مسودة الاستيراد الذكي',
  smart_import_approved_assessment: 'اعتماد اختبار مستورد بالذكاء الاصطناعي',
  smart_import_approved_schedule: 'اعتماد جدول حصص مستورد بالذكاء الاصطناعي',
  smart_import_discarded: 'إلغاء مسودة استيراد ذكي',
  admin_assistant_query: 'استعلام عبر المساعد الإداري الذكي',
};
