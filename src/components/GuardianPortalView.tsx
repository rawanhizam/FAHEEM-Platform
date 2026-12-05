import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  KeyRound,
  ListChecks,
  MailCheck,
  MessageSquare,
  Phone,
  Printer,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { apiFetch, downloadProtectedAsset } from '../lib/api';
import {
  AppNotification,
  AuthUser,
  GradeLevelItem,
  GuardianChildReportPayload,
  GuardianChildSummary,
  GuardianOverviewPayload,
  GuardianProfile,
} from '../types';
import type { NavSection } from './SidebarAndHeader';
import type { StructuredReportDocument } from '../services/domain/reportDocument';
import {
  validateAndNormalizeUsername,
  validateQuadrupleStudentName,
  validateStudentPasswordCreation,
} from '../services/domain/studentAuth';
import { generateAndDownloadArabicPdf } from '../lib/reportActions';
import { ReportPrintPreviewModal } from './ReportActionModals';

export type GuardianSectionId =
  | 'guardian'
  | 'guardian_schedule'
  | 'guardian_exams'
  | 'guardian_grades'
  | 'guardian_evaluations'
  | 'guardian_progress'
  | 'guardian_reports';

interface GuardianPortalViewProps {
  user: AuthUser;
  activeSection: GuardianSectionId;
  grades: GradeLevelItem[];
  selectedChildId: number | null;
  onSelectChild: (studentId: number) => void;
  onNavigateSection: (nav: NavSection) => void;
  onRefreshMe: () => Promise<void>;
  notifications: AppNotification[];
  onMarkNotificationRead: (id: number) => void;
  onMarkAllNotificationsRead: () => void;
  syncVersion?: number;
}

const DAY_LABELS_AR: Array<{ dayOfWeek: number; label: string }> = [
  { dayOfWeek: 0, label: 'الأحد' },
  { dayOfWeek: 1, label: 'الإثنين' },
  { dayOfWeek: 2, label: 'الثلاثاء' },
  { dayOfWeek: 3, label: 'الأربعاء' },
  { dayOfWeek: 4, label: 'الخميس' },
  { dayOfWeek: 5, label: 'الجمعة' },
  { dayOfWeek: 6, label: 'السبت' },
];

const SESSION_STATUS_LABELS: Record<string, string> = {
  upcoming: 'قادمة',
  preview_available: 'جاهزة للمعاينة',
  started: 'بدأت',
  in_progress: 'جارية الآن',
  completed: 'مكتملة',
  missed: 'فائتة',
  cancelled: 'ملغاة',
};

function formatArabicDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('ar-SA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatArabicDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ar-SA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function levelTextColor(tone: string): string {
  if (tone === 'emerald') return 'text-emerald-700';
  if (tone === 'teal') return 'text-teal-700';
  if (tone === 'amber') return 'text-amber-700';
  if (tone === 'rose') return 'text-rose-700';
  return 'text-slate-600';
}

export const GuardianPortalView: React.FC<GuardianPortalViewProps> = ({
  user,
  activeSection,
  grades,
  selectedChildId,
  onSelectChild,
  onNavigateSection,
  onRefreshMe,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  syncVersion = 0,
}) => {
  const [overview, setOverview] = useState<GuardianOverviewPayload | null>(null);
  const [rawReport, setRawReport] = useState<GuardianChildReportPayload | null>(null);
  const reportCacheRef = useRef<Record<number, GuardianChildReportPayload>>({});
  const reportReqSeqRef = useRef(0);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Account management & Add Child collapsible controls
  const [showAddChild, setShowAddChild] = useState(false);
  const [showAccountTools, setShowAccountTools] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [childName, setChildName] = useState('');
  const [childUsername, setChildUsername] = useState('');
  const [childPassword, setChildPassword] = useState('');
  const [childConfirmPassword, setChildConfirmPassword] = useState('');
  const [showChildPassword, setShowChildPassword] = useState(false);
  const [childGradeId, setChildGradeId] = useState<number>(grades[4]?.id || grades[0]?.id || 0);
  const [childRelationship, setChildRelationship] = useState('ولي أمر');
  const [credentialSetupStudentId, setCredentialSetupStudentId] = useState<number | null>(null);
  const [setupUsername, setSetupUsername] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);
  const [savingAction, setSavingAction] = useState(false);

  // Filters for Exams, Grades, Progress & Notifications
  const [examFilter, setExamFilter] = useState<'all' | 'upcoming' | 'completed' | 'overdue'>('all');
  const [examSearch, setExamSearch] = useState('');
  const [progressSubjectFilter, setProgressSubjectFilter] = useState<number | 'all'>('all');
  const [notifScope, setNotifScope] = useState<'child' | 'all'>('child');

  useEffect(() => {
    if (grades.length > 0 && !childGradeId) {
      setChildGradeId(grades[4]?.id || grades[0]?.id || 0);
    }
  }, [grades, childGradeId]);

  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [exportingReportPdf, setExportingReportPdf] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    setError(null);
    try {
      const data = await apiFetch<GuardianOverviewPayload>('/api/guardian/overview');
      setOverview(data);
      setPhoneInput(data.guardianProfile?.phone || '');
      if (data.children.length > 0) {
        const exists = data.children.some((c) => c.studentId === selectedChildId);
        if (!selectedChildId || !exists) {
          onSelectChild(data.children[0].studentId);
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات متابعة الأبناء.');
    } finally {
      setLoadingOverview(false);
    }
  }, [selectedChildId, onSelectChild]);

  const loadChildReport = useCallback(async (studentId: number, forceFresh = false) => {
    const seq = ++reportReqSeqRef.current;
    const cached = !forceFresh ? reportCacheRef.current[studentId] : undefined;
    if (cached) {
      setRawReport(cached);
    } else {
      setRawReport(null);
      setLoadingReport(true);
    }
    try {
      const data = await apiFetch<GuardianChildReportPayload>(
        `/api/guardian/children/${studentId}/report`
      );
      reportCacheRef.current[studentId] = data;
      if (seq === reportReqSeqRef.current) {
        setRawReport(data);
      }
    } catch (err: unknown) {
      if (seq === reportReqSeqRef.current) {
        setError(err instanceof Error ? err.message : 'تعذر تحميل التقرير الدراسي للطالب.');
      }
    } finally {
      if (seq === reportReqSeqRef.current) {
        setLoadingReport(false);
      }
    }
  }, []);

  useEffect(() => {
    reportCacheRef.current = {};
    void loadOverview();
  }, [user.userId, syncVersion]);

  useEffect(() => {
    if (selectedChildId) {
      void loadChildReport(selectedChildId, syncVersion > 0);
    } else {
      setRawReport(null);
    }
  }, [selectedChildId, syncVersion, loadChildReport]);

  const childrenList: GuardianChildSummary[] = overview?.children ?? [];
  const guardianProfile: GuardianProfile | null = overview?.guardianProfile ?? null;
  const activeChild: GuardianChildSummary | null =
    childrenList.find((c) => c.studentId === selectedChildId) ?? childrenList[0] ?? null;
  const report: GuardianChildReportPayload | null =
    rawReport && activeChild && rawReport.child.studentId === activeChild.studentId
      ? rawReport
      : null;

  // Family-level aggregated KPIs
  const familyStats = useMemo(() => {
    if (childrenList.length === 0) {
      return {
        childrenCount: 0,
        avgScore: 0,
        avgCompletion: 0,
        upcomingExams: 0,
      };
    }
    const graded = childrenList.filter((c) => c.attemptsCount > 0);
    const avgScore =
      graded.length > 0
        ? Math.round(graded.reduce((s, c) => s + c.averageScorePct, 0) / graded.length)
        : 0;
    const avgCompletion = Math.round(
      childrenList.reduce((s, c) => s + c.completionRatePct, 0) / childrenList.length
    );
    const upcomingExams = childrenList.reduce((s, c) => s + c.upcomingExamsCount, 0);
    return {
      childrenCount: childrenList.length,
      avgScore,
      avgCompletion,
      upcomingExams,
    };
  }, [childrenList]);

  const handleSavePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSavingAction(true);
    try {
      const res = await apiFetch<{ guardianProfile: GuardianProfile; message: string }>(
        '/api/auth/guardian/profile',
        {
          method: 'PATCH',
          body: JSON.stringify({ phone: phoneInput }),
        }
      );
      setSuccess(res.message);
      await loadOverview();
      await onRefreshMe();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ رقم الهاتف.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleResendVerification = async () => {
    setError(null);
    setSuccess(null);
    setSavingAction(true);
    try {
      const res = await apiFetch<{ message: string; emailStatus: string }>(
        '/api/auth/resend-verification-link',
        { method: 'POST' }
      );
      if (res.emailStatus === 'send_failed') {
        setError(res.message);
      } else {
        setSuccess(res.message);
      }
      await loadOverview();
      await onRefreshMe();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إعادة إرسال رابط التحقق.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleAddChild = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const nameCheck = validateQuadrupleStudentName(childName);
    if (!nameCheck.valid) {
      setError(nameCheck.error);
      return;
    }
    const usernameCheck = validateAndNormalizeUsername(childUsername);
    if (!usernameCheck.valid) {
      setError(usernameCheck.error);
      return;
    }
    const passwordCheck = validateStudentPasswordCreation(childPassword, childConfirmPassword);
    if (!passwordCheck.valid) {
      setError(passwordCheck.error);
      return;
    }

    setSavingAction(true);
    try {
      const selectedGrade = grades.find((g) => g.id === childGradeId);
      const created = await apiFetch<{
        student: { id: number; displayName: string; username?: string | null };
      }>('/api/auth/guardian/students', {
        method: 'POST',
        body: JSON.stringify({
          displayName: nameCheck.value,
          username: usernameCheck.value,
          password: childPassword,
          confirmPassword: childConfirmPassword,
          gradeLevelId: childGradeId || undefined,
          gradeLevel: selectedGrade?.name || 'الصف الخامس',
          relationship: childRelationship.trim() || 'ولي أمر',
        }),
      });
      setChildName('');
      setChildUsername('');
      setChildPassword('');
      setChildConfirmPassword('');
      setShowChildPassword(false);
      setShowAddChild(false);
      setSuccess(
        `تم إنشاء حساب الطالب المستقل "${created.student.displayName}" باسم المستخدم "${created.student.username || usernameCheck.value}" وربطه بحساب المتابعة بنجاح.`
      );
      await onRefreshMe();
      await loadOverview();
      onSelectChild(created.student.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة الطالب.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleOpenCredentialSetup = (studentId: number) => {
    setError(null);
    setSuccess(null);
    if (credentialSetupStudentId === studentId) {
      setCredentialSetupStudentId(null);
      return;
    }
    setCredentialSetupStudentId(studentId);
    setSetupUsername('');
    setSetupPassword('');
    setSetupConfirmPassword('');
    setShowSetupPassword(false);
  };

  const handleSetupLegacyCredentials = async (e: React.FormEvent, studentId: number) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const usernameCheck = validateAndNormalizeUsername(setupUsername);
    if (!usernameCheck.valid) {
      setError(usernameCheck.error);
      return;
    }
    const passwordCheck = validateStudentPasswordCreation(setupPassword, setupConfirmPassword);
    if (!passwordCheck.valid) {
      setError(passwordCheck.error);
      return;
    }

    setSavingAction(true);
    try {
      const res = await apiFetch<{
        student: { id: number; displayName: string; username: string };
        message: string;
      }>(`/api/auth/guardian/students/${studentId}/credentials`, {
        method: 'POST',
        body: JSON.stringify({
          username: usernameCheck.value,
          password: setupPassword,
          confirmPassword: setupConfirmPassword,
        }),
      });
      setCredentialSetupStudentId(null);
      setSetupUsername('');
      setSetupPassword('');
      setSetupConfirmPassword('');
      setShowSetupPassword(false);
      setSuccess(res.message);
      await loadOverview();
      if (selectedChildId === studentId) {
        await loadChildReport(studentId, true);
      }
      await onRefreshMe();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ بيانات الدخول للطالب.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleUpdateChildGrade = async (studentId: number, newGradeLevelId: number) => {
    setError(null);
    setSuccess(null);
    setSavingAction(true);
    try {
      const res = await apiFetch<{ gradeLevel: string }>(
        `/api/library/students/${studentId}/grade`,
        {
          method: 'PATCH',
          body: JSON.stringify({ gradeLevelId: newGradeLevelId }),
        }
      );
      setSuccess(`تم تحديث الصف الدراسي للطالب إلى ${res.gradeLevel}.`);
      await loadOverview();
      if (selectedChildId === studentId) {
        await loadChildReport(studentId);
      }
      await onRefreshMe();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الصف الدراسي.');
    } finally {
      setSavingAction(false);
    }
  };

  const filteredExams = useMemo(() => {
    const list = report?.examSchedule ?? [];
    const q = examSearch.trim().toLowerCase();
    return list.filter((exam) => {
      if (examFilter !== 'all' && exam.timingStatus !== examFilter) return false;
      if (q) {
        const hay = `${exam.title} ${exam.subjectTitle} ${exam.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [report?.examSchedule, examFilter, examSearch]);

  const filteredLessonsProgress = useMemo(() => {
    const list = report?.homeworkAndProgress.lessonProgressItems ?? [];
    if (progressSubjectFilter === 'all') return list;
    return list.filter((item) => item.subjectId === progressSubjectFilter);
  }, [report?.homeworkAndProgress.lessonProgressItems, progressSubjectFilter]);

  const activeNotifications = useMemo(() => {
    const allList = overview?.notifications ?? notifications;
    if (notifScope === 'all' || !activeChild) return allList;
    return allList.filter(
      (n) => n.studentId === activeChild.studentId || n.studentId === null
    );
  }, [overview?.notifications, notifications, notifScope, activeChild]);

  const sectionHeading: Record<GuardianSectionId, { title: string; subtitle: string }> = {
    guardian: {
      title: 'أبنائي وبياناتهم الدراسية',
      subtitle: 'متابعة شاملة للحسابات الدراسية المرتبطة بك ومستوى تقدم كل طالب بشكل مستقل للقراءة فقط.',
    },
    guardian_schedule: {
      title: 'الجداول الدراسية للأبناء',
      subtitle: 'عرض الجدول الأسبوعي المعتمد للصف الدراسي ومواعيد الحصص المجدولة للطالب.',
    },
    guardian_exams: {
      title: 'مواعيد الاختبارات والتقييمات',
      subtitle: 'متابعة مواعيد الاختبارات القادمة والمكتملة ومواعيد التسليم النهائية.',
    },
    guardian_grades: {
      title: 'الدرجات والنتائج',
      subtitle: 'سجل الدرجات الرسمية ونسب الاجتياز والملاحظات التقييمية لجميع المحاولات.',
    },
    guardian_evaluations: {
      title: 'التقييمات والمستوى الدراسي',
      subtitle: 'تحليل مستوى الإتقان في المهارات ونقاط القوة والجوانب التي تحتاج إلى متابعة.',
    },
    guardian_progress: {
      title: 'الواجبات والإنجاز',
      subtitle: 'نسب إنجاز الدروس والأنشطة والحصص والأوسمة والشهادات المعتمدة.',
    },
    guardian_reports: {
      title: 'تقارير التقدم والإشعارات',
      subtitle: 'تقرير دوري شامل قابل للطباعة إلى جانب سجل إشعارات الاختبارات والحصص.',
    },
  };

  return (
    <div className="space-y-5" data-testid="guardian-portal-root">
      {/* Section Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-slate-900">
            {sectionHeading[activeSection].title}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            {sectionHeading[activeSection].subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
          <button
            type="button"
            onClick={() => {
              void loadOverview();
              if (selectedChildId) void loadChildReport(selectedChildId);
            }}
            data-testid="guardian-refresh-btn"
            className="px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview || loadingReport ? 'animate-spin' : ''}`} />
            <span>تحديث البيانات</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddChild((v) => !v)}
            data-testid="guardian-toggle-add-child"
            className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>إضافة ابن للمتابعة</span>
          </button>
        </div>
      </div>

      {/* Feedback Alerts */}
      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* Persistent Multi-Child Switcher Bar */}
      {childrenList.length > 0 && (
        <section
          aria-label="اختيار الابن للمتابعة"
          data-testid="guardian-child-switcher"
          className="bg-white border border-slate-200 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 print:hidden"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-xs font-bold text-slate-500 pl-1 whitespace-nowrap">
              متابعة الطالب:
            </span>
            {childrenList.map((child) => {
              const selected = activeChild?.studentId === child.studentId;
              return (
                <button
                  key={child.studentId}
                  type="button"
                  data-testid={`guardian-child-tab-${child.studentId}`}
                  aria-pressed={selected}
                  onClick={() => onSelectChild(child.studentId)}
                  className={`px-3.5 py-2 rounded-xl border text-xs transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                    selected
                      ? 'bg-teal-50 border-teal-300 text-teal-950 font-bold'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 font-medium'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-bold shrink-0 ${
                      selected ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {child.displayName.charAt(0)}
                  </span>
                  <span>{child.displayName}</span>
                  <span className="text-[11px] text-slate-500 font-normal">
                    · {child.gradeLevel}
                  </span>
                </button>
              );
            })}
          </div>
          {activeChild && (
            <div className="text-xs text-slate-600 flex items-center gap-3 tabular-nums">
              <span>
                المستوى:{' '}
                <strong className={levelTextColor(activeChild.academicLevel.tone)}>
                  {activeChild.academicLevel.labelAr}
                </strong>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                المعدل: <strong className="text-slate-900">{activeChild.averageScorePct}%</strong>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                الإنجاز: <strong className="text-slate-900">{activeChild.completionRatePct}%</strong>
              </span>
            </div>
          )}
        </section>
      )}

      {/* Collapsible Add Child Form */}
      {showAddChild && (
        <form
          onSubmit={handleAddChild}
          data-testid="guardian-add-child-form"
          className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 print:hidden"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <UserPlus className="w-4 h-4 text-teal-700" />
              <span>إضافة طالب جديد وربطه بحساب ولي الأمر</span>
            </div>
            <button
              type="button"
              onClick={() => setShowAddChild(false)}
              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              إغلاق
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="guardian-child-name" className="block text-[11px] font-semibold text-slate-600 mb-1">
                الاسم الرباعي للطالب <span className="text-rose-600">*</span>
              </label>
              <input
                id="guardian-child-name"
                type="text"
                required
                value={childName}
                onChange={(e) => setChildName(e.target.value)}
                placeholder="مثال: ياسين أحمد محمد السالم"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              />
            </div>
            <div>
              <label htmlFor="guardian-child-grade" className="block text-[11px] font-semibold text-slate-600 mb-1">
                الصف الدراسي
              </label>
              <select
                id="guardian-child-grade"
                required
                value={childGradeId}
                onChange={(e) => setChildGradeId(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              >
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="guardian-child-rel" className="block text-[11px] font-semibold text-slate-600 mb-1">
                صلة القرابة
              </label>
              <input
                id="guardian-child-rel"
                type="text"
                value={childRelationship}
                onChange={(e) => setChildRelationship(e.target.value)}
                placeholder="أب / أم / ولي أمر"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="guardian-child-username" className="block text-[11px] font-semibold text-slate-600 mb-1">
                اسم المستخدم (Username) <span className="text-rose-600">*</span>
              </label>
              <input
                id="guardian-child-username"
                type="text"
                required
                dir="ltr"
                autoComplete="off"
                value={childUsername}
                onChange={(e) => setChildUsername(e.target.value)}
                placeholder="yassin_2026"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs text-right"
              />
            </div>
            <div>
              <label htmlFor="guardian-child-password" className="block text-[11px] font-semibold text-slate-600 mb-1">
                كلمة المرور <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <input
                  id="guardian-child-password"
                  type={showChildPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={childPassword}
                  onChange={(e) => setChildPassword(e.target.value)}
                  placeholder="6 أحرف أو أرقام على الأقل"
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowChildPassword((v) => !v)}
                  aria-label={showChildPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showChildPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="guardian-child-password-confirm" className="block text-[11px] font-semibold text-slate-600 mb-1">
                تأكيد كلمة المرور <span className="text-rose-600">*</span>
              </label>
              <input
                id="guardian-child-password-confirm"
                type={showChildPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={childConfirmPassword}
                onChange={(e) => setChildConfirmPassword(e.target.value)}
                placeholder="أعد إدخال كلمة المرور"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={savingAction}
                data-testid="guardian-add-child-submit"
                className="w-full px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {savingAction ? 'جارٍ الإنشاء والربط...' : 'حفظ وربط الطالب'}
              </button>
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            يتم إنشاء حساب دخول مستقل للطالب تلقائياً، ويمكنه تسجيل الدخول من صفحة الدخول الرئيسية باستخدام اسم المستخدم وكلمة المرور المحددين.
          </p>
        </form>
      )}

      {/* Initial Loading State */}
      {loadingOverview && !overview ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
          جارٍ تحميل بيانات متابعة الأبناء...
        </div>
      ) : childrenList.length === 0 ? (
        /* Empty State: No Linked Children Yet */
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
          <Users className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-900">لا يوجد أبناء مرتبطون بحسابك بعد</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              أضف بيانات ابنك لبدء متابعة جدوله الدراسي، مواعيد اختباراته، درجاته، تقييماته، وتقارير تقدمه أولاً بأول.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddChild(true)}
            className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>إضافة أول طالب للمتابعة</span>
          </button>
        </div>
      ) : (
        <>
          {/* =================================================================
              SECTION 1: أبنائي وبياناتهم الدراسية (guardian)
             ================================================================= */}
          {activeSection === 'guardian' && (
            <div className="space-y-5">
              {/* Family Overview KPI Row */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">الأبناء المرتبطون</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    {familyStats.childrenCount}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">حسابات دراسية نشطة</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">متوسط الدرجات</div>
                  <div className="text-2xl font-bold text-teal-800 mt-1 tabular-nums">
                    {familyStats.avgScore}%
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">في الاختبارات المنجزة</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">متوسط الإنجاز</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    {familyStats.avgCompletion}%
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">إتمام الدروس المقررة</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">اختبارات قادمة</div>
                  <div className="text-2xl font-bold text-amber-700 mt-1 tabular-nums">
                    {familyStats.upcomingExams}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">تحتاج متابعة الموعد</div>
                </div>
              </div>

              {/* Linked Children Directory Cards */}
              <section aria-label="قائمة الأبناء" className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {childrenList.map((child) => {
                  const isSelected = activeChild?.studentId === child.studentId;
                  return (
                    <div
                      key={child.studentId}
                      data-testid={`guardian-child-card-${child.studentId}`}
                      className={`bg-white rounded-2xl p-5 space-y-4 border transition-colors ${
                        isSelected ? 'border-teal-400' : 'border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-xl bg-teal-700 text-white flex items-center justify-center font-bold text-base shrink-0">
                            {child.displayName.charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-base font-bold text-slate-900 truncate">
                              {child.displayName}
                            </h3>
                            <div className="text-xs text-slate-500 mt-0.5 truncate">
                              {child.gradeLevel} · {child.stageLabel} · {child.relationship}
                            </div>
                          </div>
                        </div>
                        <span className={`text-xs font-bold shrink-0 ${levelTextColor(child.academicLevel.tone)}`}>
                          {child.academicLevel.labelAr}
                        </span>
                      </div>

                      <div className="grid grid-cols-4 gap-2 pt-3 border-t border-slate-100 text-center tabular-nums">
                        <div>
                          <div className="text-[11px] text-slate-400">المواد</div>
                          <div className="text-sm font-bold text-slate-900 mt-0.5">
                            {child.enrolledSubjectsCount}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-400">الإنجاز</div>
                          <div className="text-sm font-bold text-slate-900 mt-0.5">
                            {child.completionRatePct}%
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-400">المعدل</div>
                          <div className="text-sm font-bold text-teal-800 mt-0.5">
                            {child.averageScorePct}%
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-400">اختبارات قادمة</div>
                          <div className="text-sm font-bold text-amber-700 mt-0.5">
                            {child.upcomingExamsCount}
                          </div>
                        </div>
                      </div>

                      {/* Independent Student Account Status & Legacy Credentials Setup */}
                      <div className="pt-3 border-t border-slate-100 space-y-2.5">
                        {child.hasLoginCredentials ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 border border-emerald-200/70 text-[11px]">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
                              <KeyRound className="w-3.5 h-3.5 shrink-0" />
                              <span>حساب الدخول المستقل: مفعّل</span>
                            </span>
                            {child.username ? (
                              <span
                                className="font-mono-tabular font-semibold text-slate-700"
                                dir="ltr"
                                data-testid={`child-username-${child.studentId}`}
                              >
                                @{child.username}
                              </span>
                            ) : (
                              <span className="text-slate-500">بيانات الدخول السابقة محفوظة</span>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px]">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-900">
                                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                                <span>لم تُعدّ بيانات دخول لهذا الملف بعد</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleOpenCredentialSetup(child.studentId)}
                                data-testid={`setup-credentials-btn-${child.studentId}`}
                                className="px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold cursor-pointer"
                              >
                                {credentialSetupStudentId === child.studentId
                                  ? 'إلغاء'
                                  : 'إعداد بيانات الدخول'}
                              </button>
                            </div>

                            {credentialSetupStudentId === child.studentId && (
                              <form
                                onSubmit={(e) => handleSetupLegacyCredentials(e, child.studentId)}
                                data-testid={`setup-credentials-form-${child.studentId}`}
                                className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2.5"
                              >
                                <div className="text-[11px] font-bold text-slate-800">
                                  ربط بيانات دخول بملف «{child.displayName}» الحالي دون تكرار بياناته:
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  <div>
                                    <label
                                      htmlFor={`setup-username-${child.studentId}`}
                                      className="block text-[11px] font-semibold text-slate-600 mb-1"
                                    >
                                      اسم المستخدم
                                    </label>
                                    <input
                                      id={`setup-username-${child.studentId}`}
                                      type="text"
                                      required
                                      dir="ltr"
                                      autoComplete="off"
                                      value={setupUsername}
                                      onChange={(e) => setSetupUsername(e.target.value)}
                                      placeholder="student_username"
                                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-right"
                                    />
                                  </div>
                                  <div>
                                    <label
                                      htmlFor={`setup-password-${child.studentId}`}
                                      className="block text-[11px] font-semibold text-slate-600 mb-1"
                                    >
                                      كلمة المرور
                                    </label>
                                    <div className="relative">
                                      <input
                                        id={`setup-password-${child.studentId}`}
                                        type={showSetupPassword ? 'text' : 'password'}
                                        required
                                        minLength={6}
                                        autoComplete="new-password"
                                        value={setupPassword}
                                        onChange={(e) => setSetupPassword(e.target.value)}
                                        placeholder="6 أحرف على الأقل"
                                        className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => setShowSetupPassword((v) => !v)}
                                        aria-label={showSetupPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                                        className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                                      >
                                        {showSetupPassword ? (
                                          <EyeOff className="w-3.5 h-3.5" />
                                        ) : (
                                          <Eye className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                  <div>
                                    <label
                                      htmlFor={`setup-confirm-${child.studentId}`}
                                      className="block text-[11px] font-semibold text-slate-600 mb-1"
                                    >
                                      تأكيد كلمة المرور
                                    </label>
                                    <input
                                      id={`setup-confirm-${child.studentId}`}
                                      type={showSetupPassword ? 'text' : 'password'}
                                      required
                                      minLength={6}
                                      autoComplete="new-password"
                                      value={setupConfirmPassword}
                                      onChange={(e) => setSetupConfirmPassword(e.target.value)}
                                      placeholder="أعد كلمة المرور"
                                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                                    />
                                  </div>
                                </div>
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setCredentialSetupStudentId(null)}
                                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                                  >
                                    إلغاء
                                  </button>
                                  <button
                                    type="submit"
                                    disabled={savingAction}
                                    data-testid={`setup-credentials-submit-${child.studentId}`}
                                    className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                                  >
                                    {savingAction ? 'جارٍ الحفظ...' : 'حفظ بيانات الدخول'}
                                  </button>
                                </div>
                              </form>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Grade Level Quick Update + Monitoring Links (Strictly Read-Only Student Profile) */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                        {grades.length > 0 && (
                          <div className="flex items-center gap-2">
                            <label
                              htmlFor={`grade-select-${child.studentId}`}
                              className="text-[11px] font-semibold text-slate-500"
                            >
                              الصف:
                            </label>
                            <select
                              id={`grade-select-${child.studentId}`}
                              value={child.gradeLevelId || ''}
                              disabled={savingAction}
                              onChange={(e) =>
                                handleUpdateChildGrade(child.studentId, Number(e.target.value))
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-[#F8FAFC] text-xs font-medium text-slate-800"
                            >
                              {grades.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectChild(child.studentId)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                              isSelected
                                ? 'bg-teal-50 text-teal-900 border border-teal-200'
                                : 'bg-teal-700 hover:bg-teal-800 text-white'
                            }`}
                          >
                            {isSelected ? 'الملف المعروض حالياً' : 'عرض الملف الدراسي'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectChild(child.studentId);
                              onNavigateSection('guardian_reports');
                            }}
                            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                          >
                            التقرير
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </section>

              {/* Selected Child Read-Only Academic Profile */}
              {activeChild && (
                <section
                  aria-label="الملف الدراسي للطالب المحدد"
                  data-testid="guardian-child-academic-profile"
                  className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                    <div>
                      <div className="text-xs font-semibold text-teal-700">
                        الملف الدراسي (للمتابعة والقراءة فقط)
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                        {activeChild.displayName}
                      </h3>
                      <div className="text-xs text-slate-500 mt-1 tabular-nums">
                        {activeChild.gradeLevel} · {activeChild.stageLabel} · تاريخ التسجيل:{' '}
                        {formatArabicDate(activeChild.joinedAt)} · النقاط: {activeChild.points} ·
                        الأوسمة: {activeChild.achievementsCount} · الشهادات:{' '}
                        {activeChild.certificatesCount}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigateSection('guardian_schedule')}
                        className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        الجدول الدراسي
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigateSection('guardian_exams')}
                        className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        مواعيد الاختبارات
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigateSection('guardian_grades')}
                        className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        الدرجات والنتائج
                      </button>
                    </div>
                  </div>

                  {/* Enrolled Subjects Read-Only Summary Table */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                        <BookOpen className="w-4 h-4 text-teal-700" />
                        <span>المواد المسجل بها ومؤشرات التقدم</span>
                      </h4>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {report?.subjectsSummary.length ?? activeChild.enrolledSubjectsCount} مواد
                      </span>
                    </div>

                    {loadingReport && !report ? (
                      <div className="py-6 text-center text-xs text-slate-400">
                        جارٍ تحميل تفاصيل المواد المسجلة...
                      </div>
                    ) : !report || report.subjectsSummary.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500 bg-[#F8FAFC] rounded-xl border border-slate-100">
                        لا توجد مواد منشورة مرتبطة بصف الطالب حالياً.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-right text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-500">
                              <th className="py-2.5 px-3 font-semibold">المادة الدراسية</th>
                              <th className="py-2.5 px-3 font-semibold">الفصل</th>
                              <th className="py-2.5 px-3 font-semibold">إنجاز الدروس</th>
                              <th className="py-2.5 px-3 font-semibold">نسبة الإتمام</th>
                              <th className="py-2.5 px-3 font-semibold">الاختبارات</th>
                              <th className="py-2.5 px-3 font-semibold">متوسط الدرجة</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 tabular-nums">
                            {report.subjectsSummary.map((subj) => (
                              <tr key={subj.id} className="hover:bg-slate-50/70">
                                <td className="py-3 px-3 font-bold text-slate-900">{subj.title}</td>
                                <td className="py-3 px-3 text-slate-600">{subj.termName}</td>
                                <td className="py-3 px-3 text-slate-700">
                                  {subj.completedLessons} / {subj.totalLessons}
                                </td>
                                <td className="py-3 px-3">
                                  <div className="flex items-center gap-2 min-w-[110px]">
                                    <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                      <div
                                        className="h-full bg-teal-600 rounded-full"
                                        style={{ width: `${subj.progressPct}%` }}
                                      />
                                    </div>
                                    <span className="font-semibold text-slate-800 w-9">
                                      {subj.progressPct}%
                                    </span>
                                  </div>
                                </td>
                                <td className="py-3 px-3 text-slate-700">{subj.assessmentsTaken}</td>
                                <td className="py-3 px-3 font-bold text-teal-800">
                                  {subj.averageScorePct !== null ? `${subj.averageScorePct}%` : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* Guardian Account Verification & Contact Details (Collapsible) */}
              {guardianProfile && (
                <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-teal-700" />
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          بيانات التواصل وتوثيق حساب ولي الأمر
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          {guardianProfile.email} · الهاتف: {guardianProfile.phone || 'غير مسجل'} ·{' '}
                          <span
                            className={
                              guardianProfile.emailStatus === 'verified'
                                ? 'text-emerald-700 font-semibold'
                                : 'text-amber-700 font-semibold'
                            }
                          >
                            {guardianProfile.emailStatus === 'verified'
                              ? 'البريد موثق'
                              : 'بانتظار توثيق البريد'}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigateSection('support')}
                        className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-teal-700" />
                        <span>التواصل مع الإدارة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAccountTools((v) => !v)}
                        className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-xs font-semibold text-slate-800 cursor-pointer"
                      >
                        {showAccountTools ? 'إخفاء التفاصيل' : 'تحديث بيانات التواصل'}
                      </button>
                    </div>
                  </div>

                  {showAccountTools && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-4 border-t border-slate-100">
                      <div className="space-y-3">
                        <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                          <MailCheck className="w-4 h-4 text-teal-700" />
                          <span>توثيق البريد الإلكتروني</span>
                        </div>
                        {guardianProfile.sendError && (
                          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                            {guardianProfile.sendError}
                          </div>
                        )}
                        {guardianProfile.emailStatus !== 'verified' ? (
                          <button
                            type="button"
                            disabled={savingAction}
                            onClick={handleResendVerification}
                            className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>إرسال رابط التوثيق</span>
                          </button>
                        ) : (
                          <p className="text-xs text-emerald-700 font-medium">
                            بريدك الإلكتروني موثق وجاهز لاستقبال الإشعارات والتقارير.
                          </p>
                        )}
                      </div>

                      <form onSubmit={handleSavePhone} className="space-y-2.5">
                        <label
                          htmlFor="guardian-phone-input"
                          className="flex items-center gap-2 text-xs font-bold text-slate-800"
                        >
                          <Phone className="w-4 h-4 text-teal-700" />
                          <span>رقم هاتف ولي الأمر</span>
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            id="guardian-phone-input"
                            type="tel"
                            required
                            value={phoneInput}
                            onChange={(e) => setPhoneInput(e.target.value)}
                            placeholder="0501234567"
                            dir="ltr"
                            className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-mono-tabular text-right"
                          />
                          <button
                            type="submit"
                            disabled={savingAction}
                            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>حفظ</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* =================================================================
              SECTION 2: الجداول الدراسية (guardian_schedule)
             ================================================================= */}
          {activeSection === 'guardian_schedule' && activeChild && (
            <div className="space-y-5">
              {loadingReport && !report ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
                  جارٍ تحميل الجدول الدراسي للطالب {activeChild.displayName}...
                </div>
              ) : (
                <>
                  {/* Weekly Class Schedule */}
                  <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <CalendarDays className="w-4 h-4 text-teal-700" />
                        <h3 className="text-sm font-bold text-slate-900">
                          الجدول الأسبوعي المعتمد — {activeChild.displayName} ({activeChild.gradeLevel})
                        </h3>
                      </div>
                      <span className="text-[11px] text-slate-500">عرض للمتابعة فقط</span>
                    </div>

                    {!report || report.classSchedules.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-500">
                        لا يوجد جدول حصص أسبوعي نشط منشور لهذا الصف حالياً.
                      </div>
                    ) : (
                      report.classSchedules.map((sched) => {
                        const usedDays = DAY_LABELS_AR.filter((d) =>
                          sched.entries.some((e) => e.dayOfWeek === d.dayOfWeek)
                        );
                        const daysToRender =
                          usedDays.length > 0 ? usedDays : DAY_LABELS_AR.slice(0, 5);

                        return (
                          <div key={sched.id} className="space-y-3">
                            <div className="text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">
                                {sched.title} · {sched.termName}
                              </span>
                              <span className="text-[11px] text-slate-400 tabular-nums">
                                آخر تحديث: {formatArabicDate(sched.updatedAt)}
                              </span>
                            </div>

                            {sched.entries.length === 0 ? (
                              <p className="text-xs text-slate-400 py-4">
                                لم تُضف حصص أسبوعية في هذا الجدول بعد.
                              </p>
                            ) : (
                              <div className="overflow-x-auto">
                                <table className="w-full text-right text-xs">
                                  <thead>
                                    <tr className="border-b border-slate-200 text-slate-500">
                                      <th className="py-2.5 px-3 font-semibold">اليوم</th>
                                      <th className="py-2.5 px-3 font-semibold">الوقت</th>
                                      <th className="py-2.5 px-3 font-semibold">المادة</th>
                                      <th className="py-2.5 px-3 font-semibold">موضوع الحصة / الدرس</th>
                                      <th className="py-2.5 px-3 font-semibold">المعلم / ملاحظات</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 tabular-nums">
                                    {daysToRender.flatMap((day) => {
                                      const dayEntries = sched.entries.filter(
                                        (e) => e.dayOfWeek === day.dayOfWeek
                                      );
                                      return dayEntries.map((entry, idx) => (
                                        <tr key={entry.id} className="hover:bg-slate-50/70">
                                          <td className="py-3 px-3 font-bold text-slate-900 whitespace-nowrap">
                                            {idx === 0 ? day.label : ''}
                                          </td>
                                          <td className="py-3 px-3 text-slate-700 font-mono-tabular whitespace-nowrap">
                                            {entry.startTime} - {entry.endTime}
                                          </td>
                                          <td className="py-3 px-3 font-bold text-teal-800">
                                            {entry.subjectTitle}
                                          </td>
                                          <td className="py-3 px-3 text-slate-700">
                                            {entry.lessonTitle || 'حصة دراسية مجدولة'}
                                          </td>
                                          <td className="py-3 px-3 text-slate-500">
                                            {[entry.teacherName, entry.notes]
                                              .filter(Boolean)
                                              .join(' · ') || '—'}
                                          </td>
                                        </tr>
                                      ));
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </section>

                  {/* Scheduled Sessions Attendance / Progress */}
                  <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                    <h3 className="text-sm font-bold text-slate-900">
                      سجل متابعة الحصص الفردية ({report?.homeworkAndProgress.sessionTasks.length ?? 0})
                    </h3>
                    {!report || report.homeworkAndProgress.sessionTasks.length === 0 ? (
                      <p className="text-xs text-slate-500 py-4">
                        لا توجد حصص فردية مسجلة حالياً لهذا الطالب.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-right text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-500">
                              <th className="py-2.5 px-3 font-semibold">الحصة</th>
                              <th className="py-2.5 px-3 font-semibold">المادة</th>
                              <th className="py-2.5 px-3 font-semibold">التاريخ والوقت</th>
                              <th className="py-2.5 px-3 font-semibold">الحالة</th>
                              <th className="py-2.5 px-3 font-semibold">نسبة الإنجاز</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 tabular-nums">
                            {report.homeworkAndProgress.sessionTasks.map((sess) => (
                              <tr key={sess.id} className="hover:bg-slate-50/70">
                                <td className="py-3 px-3 font-bold text-slate-900">{sess.title}</td>
                                <td className="py-3 px-3 text-slate-700">{sess.subjectTitle}</td>
                                <td className="py-3 px-3 text-slate-600 font-mono-tabular whitespace-nowrap">
                                  {sess.sessionDate} · {sess.startTime} - {sess.endTime}
                                </td>
                                <td className="py-3 px-3 font-semibold text-slate-700">
                                  {SESSION_STATUS_LABELS[sess.computedStatus] || sess.computedStatus}
                                </td>
                                <td className="py-3 px-3 font-bold text-teal-800">
                                  {sess.progressPct}%
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </>
              )}
            </div>
          )}

          {/* =================================================================
              SECTION 3: مواعيد الاختبارات (guardian_exams)
             ================================================================= */}
          {activeSection === 'guardian_exams' && activeChild && (
            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'الكل' },
                      { id: 'upcoming', label: 'قادمة' },
                      { id: 'completed', label: 'مكتملة' },
                      { id: 'overdue', label: 'انتهى الموعد' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setExamFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                        examFilter === tab.id
                          ? 'bg-teal-700 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <div className="relative min-w-[220px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={examSearch}
                    onChange={(e) => setExamSearch(e.target.value)}
                    placeholder="ابحث باسم الاختبار أو المادة..."
                    aria-label="ابحث في مواعيد الاختبارات"
                    className="w-full pr-8 pl-3 py-1.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                  />
                </div>
              </div>

              {loadingReport && !report ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  جارٍ تحميل مواعيد الاختبارات...
                </div>
              ) : filteredExams.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  لا توجد اختبارات مطابقة للتصفية المحددة للطالب {activeChild.displayName}.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2.5 px-3 font-semibold">الاختبار</th>
                        <th className="py-2.5 px-3 font-semibold">المادة</th>
                        <th className="py-2.5 px-3 font-semibold">موعد التسليم / الاختبار</th>
                        <th className="py-2.5 px-3 font-semibold">المدة ودرجة النجاح</th>
                        <th className="py-2.5 px-3 font-semibold">المحاولات</th>
                        <th className="py-2.5 px-3 font-semibold">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {filteredExams.map((exam) => (
                        <tr key={exam.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-900">{exam.title}</div>
                            {exam.isPractice && (
                              <div className="text-[11px] text-slate-400">تدريب إضافي</div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-slate-700">{exam.subjectTitle}</td>
                          <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                            {exam.dueAt ? formatArabicDateTime(exam.dueAt) : 'متاح دائماً'}
                            {exam.daysRemaining !== null && exam.timingStatus === 'upcoming' && (
                              <span className="block text-[11px] text-amber-700 font-semibold">
                                متبقي {exam.daysRemaining} يوم
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-slate-600">
                            {exam.durationMinutes} دقيقة · اجتياز {exam.passingScore}%
                          </td>
                          <td className="py-3 px-3 text-slate-700">
                            {exam.attemptsUsed} / {exam.maxAttempts}
                            {exam.bestPercentage !== null && (
                              <span className="block text-[11px] text-teal-800 font-bold">
                                أعلى درجة: {exam.bestPercentage}%
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 font-bold ${
                                exam.timingStatus === 'completed'
                                  ? 'text-emerald-700'
                                  : exam.timingStatus === 'overdue'
                                    ? 'text-rose-700'
                                    : exam.timingStatus === 'upcoming'
                                      ? 'text-amber-700'
                                      : 'text-slate-600'
                              }`}
                            >
                              {exam.timingStatus === 'completed' ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : exam.timingStatus === 'overdue' ? (
                                <XCircle className="w-3.5 h-3.5" />
                              ) : (
                                <Clock className="w-3.5 h-3.5" />
                              )}
                              <span>{exam.timingLabelAr}</span>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* =================================================================
              SECTION 4: الدرجات والنتائج (guardian_grades)
             ================================================================= */}
          {activeSection === 'guardian_grades' && activeChild && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 tabular-nums">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">المعدل العام</div>
                  <div className="text-2xl font-bold text-teal-800 mt-1">
                    {activeChild.averageScorePct}%
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">إجمالي المحاولات</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1">
                    {activeChild.attemptsCount}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">الاختبارات المجتازة</div>
                  <div className="text-2xl font-bold text-emerald-700 mt-1">
                    {activeChild.passedAssessmentsCount}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">أعلى درجة مسجلة</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1">
                    {report && report.gradesAndResults.length > 0
                      ? `${Math.max(...report.gradesAndResults.map((g) => g.percentage))}%`
                      : '—'}
                  </div>
                </div>
              </div>

              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Award className="w-4 h-4 text-teal-700" />
                  <span>سجل الدرجات والنتائج — {activeChild.displayName}</span>
                </h3>

                {loadingReport && !report ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    جارٍ تحميل سجل الدرجات...
                  </div>
                ) : !report || report.gradesAndResults.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    لم يقم الطالب بتقديم اختبارات حتى الآن.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2.5 px-3 font-semibold">الاختبار</th>
                          <th className="py-2.5 px-3 font-semibold">المادة</th>
                          <th className="py-2.5 px-3 font-semibold">الدرجة</th>
                          <th className="py-2.5 px-3 font-semibold">النسبة</th>
                          <th className="py-2.5 px-3 font-semibold">النتيجة</th>
                          <th className="py-2.5 px-3 font-semibold">تاريخ التسليم</th>
                          <th className="py-2.5 px-3 font-semibold">الملاحظات التقييمية</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {report.gradesAndResults.map((item) => (
                          <tr key={item.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-3 font-bold text-slate-900">
                              {item.assessmentTitle}
                            </td>
                            <td className="py-3 px-3 text-slate-700">{item.subjectTitle}</td>
                            <td className="py-3 px-3 text-slate-700">
                              {item.score} / {item.maxScore}
                            </td>
                            <td className="py-3 px-3 font-bold text-slate-900">
                              {item.percentage}%
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 font-bold ${
                                  item.passed ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {item.passed ? (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                ) : (
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                )}
                                <span>{item.passed ? 'اجتياز' : 'يحتاج مراجعة'}</span>
                              </span>
                            </td>
                            <td className="py-3 px-3 text-slate-500 whitespace-nowrap">
                              {formatArabicDateTime(item.submittedAt)}
                            </td>
                            <td className="py-3 px-3 text-slate-600 max-w-xs">
                              {item.aiFeedback || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* =================================================================
              SECTION 5: التقييمات والمستوى الدراسي (guardian_evaluations)
             ================================================================= */}
          {activeSection === 'guardian_evaluations' && activeChild && (
            <div className="space-y-5">
              {/* Academic Level Standing Card */}
              <section className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs text-slate-500">المستوى الأكاديمي العام للطالب</div>
                  <div className="flex items-center gap-2.5">
                    <GraduationCap className="w-6 h-6 text-teal-700" />
                    <span
                      className={`text-2xl font-bold ${levelTextColor(
                        activeChild.academicLevel.tone
                      )}`}
                    >
                      {activeChild.academicLevel.labelAr}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
                    {activeChild.academicLevel.descriptionAr}
                  </p>
                </div>
                <div className="flex items-center gap-5 tabular-nums text-center">
                  <div>
                    <div className="text-[11px] text-slate-400">متوسط الاختبارات</div>
                    <div className="text-xl font-bold text-slate-900">
                      {activeChild.averageScorePct}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">إتمام الدروس</div>
                    <div className="text-xl font-bold text-teal-800">
                      {activeChild.completionRatePct}%
                    </div>
                  </div>
                </div>
              </section>

              {/* Strengths vs Needs Support */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-emerald-600" />
                    <span>نقاط القوة والمهارات المتقنة</span>
                  </h3>
                  {!report || report.evaluations.strengths.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      لم تُسجل مهارات متقنة بعد (ستتحدث تلقائياً بعد إتمام التقييمات).
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-xs tabular-nums">
                      {report.evaluations.strengths.map((s, idx) => (
                        <li
                          key={`${s.skillTag}-${idx}`}
                          className="py-2.5 flex items-center justify-between gap-2"
                        >
                          <div>
                            <span className="font-bold text-slate-900">{s.skillTag}</span>
                            <span className="text-slate-400 mr-2">· {s.subjectTitle}</span>
                          </div>
                          <span className="font-bold text-emerald-700">{s.masteryPct}%</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    <span>مهارات تحتاج متابعة إضافية</span>
                  </h3>
                  {!report || report.evaluations.needsSupport.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      لا توجد مهارات متعثرة مسجلة حالياً.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-xs tabular-nums">
                      {report.evaluations.needsSupport.map((s, idx) => (
                        <li
                          key={`${s.skillTag}-${idx}`}
                          className="py-2.5 flex items-center justify-between gap-2"
                        >
                          <div>
                            <span className="font-bold text-slate-900">{s.skillTag}</span>
                            <span className="text-slate-400 mr-2">· {s.subjectTitle}</span>
                          </div>
                          <span className="font-bold text-amber-700">{s.masteryPct}%</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {/* Full Skill Mastery Table */}
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">
                  سجل تقييم المهارات التفصيلي
                </h3>
                {!report || report.evaluations.skills.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    لا توجد بيانات تقييم مهارات حتى الآن لهذا الطالب.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2.5 px-3 font-semibold">المهارة</th>
                          <th className="py-2.5 px-3 font-semibold">المادة</th>
                          <th className="py-2.5 px-3 font-semibold">الإجابات الصحيحة</th>
                          <th className="py-2.5 px-3 font-semibold">نسبة الإتقان</th>
                          <th className="py-2.5 px-3 font-semibold">التقييم</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {report.evaluations.skills.map((sk) => (
                          <tr key={sk.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-3 font-bold text-slate-900">{sk.skillTag}</td>
                            <td className="py-3 px-3 text-slate-700">{sk.subjectTitle}</td>
                            <td className="py-3 px-3 text-slate-600">
                              {sk.correctCount} / {sk.totalCount}
                            </td>
                            <td className="py-3 px-3 font-bold text-slate-900">{sk.masteryPct}%</td>
                            <td className="py-3 px-3 font-bold">
                              <span
                                className={
                                  sk.tier === 'mastered'
                                    ? 'text-emerald-700'
                                    : sk.tier === 'developing'
                                      ? 'text-amber-700'
                                      : 'text-rose-700'
                                }
                              >
                                {sk.tierLabelAr}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* =================================================================
              SECTION 6: الواجبات والإنجاز (guardian_progress)
             ================================================================= */}
          {activeSection === 'guardian_progress' && activeChild && (
            <div className="space-y-5">
              {/* Lessons & Homework Progress Table */}
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <ListChecks className="w-4 h-4 text-teal-700" />
                    <span>
                      متابعة إنجاز الدروس والأنشطة ({activeChild.completedLessonsCount} /{' '}
                      {activeChild.totalPublishedLessons})
                    </span>
                  </h3>
                  {report && report.subjectsSummary.length > 0 && (
                    <select
                      aria-label="تصفية الإنجاز حسب المادة"
                      value={progressSubjectFilter}
                      onChange={(e) =>
                        setProgressSubjectFilter(
                          e.target.value === 'all' ? 'all' : Number(e.target.value)
                        )
                      }
                      className="px-3 py-1.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-medium"
                    >
                      <option value="all">جميع المواد</option>
                      {report.subjectsSummary.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {filteredLessonsProgress.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    لا توجد دروس أو أنشطة مسجلة ضمن هذا التحديد.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2.5 px-3 font-semibold">الدرس / النشاط</th>
                          <th className="py-2.5 px-3 font-semibold">المادة</th>
                          <th className="py-2.5 px-3 font-semibold">الأنشطة</th>
                          <th className="py-2.5 px-3 font-semibold">الحالة</th>
                          <th className="py-2.5 px-3 font-semibold">نسبة الإنجاز</th>
                          <th className="py-2.5 px-3 font-semibold">تاريخ الإتمام</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {filteredLessonsProgress.map((item) => (
                          <tr key={item.lessonId} className="hover:bg-slate-50/70">
                            <td className="py-3 px-3 font-bold text-slate-900">
                              {item.lessonTitle}
                            </td>
                            <td className="py-3 px-3 text-slate-700">{item.subjectTitle}</td>
                            <td className="py-3 px-3 text-slate-600">{item.activitiesCount}</td>
                            <td className="py-3 px-3 font-bold whitespace-nowrap">
                              <span
                                className={
                                  item.status === 'completed'
                                    ? 'text-emerald-700'
                                    : item.status === 'in_progress'
                                      ? 'text-amber-700'
                                      : 'text-slate-500'
                                }
                              >
                                {item.status === 'completed'
                                  ? 'مكتمل'
                                  : item.status === 'in_progress'
                                    ? 'قيد الإنجاز'
                                    : 'لم يبدأ بعد'}
                              </span>
                            </td>
                            <td className="py-3 px-3 font-semibold text-slate-900">
                              {item.progressPct}%
                            </td>
                            <td className="py-3 px-3 text-slate-500 whitespace-nowrap">
                              {formatArabicDate(item.completedAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Achievements & Verified Certificates */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Award className="w-4 h-4 text-amber-600" />
                    <span>الأوسمة والإنجازات ({report?.homeworkAndProgress.achievements.length ?? 0})</span>
                  </h3>
                  {!report || report.homeworkAndProgress.achievements.length === 0 ? (
                    <p className="text-xs text-slate-500">لم يحصل الطالب على أوسمة بعد.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-xs tabular-nums">
                      {report.homeworkAndProgress.achievements.map((a) => (
                        <li key={a.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold text-slate-900">{a.title}</div>
                            <div className="text-[11px] text-slate-500">{a.description}</div>
                          </div>
                          <span className="font-bold text-teal-800 whitespace-nowrap">
                            +{a.pointsAwarded} نقطة
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3" data-testid="guardian-certificates-card">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-teal-700" />
                    <span>
                      الشهادات المعتمدة (
                      {(report?.homeworkAndProgress.academicCertificates?.length ?? 0) +
                        (report?.homeworkAndProgress.certificates.length ?? 0)}
                      )
                    </span>
                  </h3>
                  {!report ||
                  ((report.homeworkAndProgress.academicCertificates?.length ?? 0) === 0 &&
                    report.homeworkAndProgress.certificates.length === 0) ? (
                    <p className="text-xs text-slate-500">
                      لا توجد شهادات أكاديمية صادرة بعد. تظهر الشهادات هنا فور استيفاء المتطلبات واعتمادها من إدارة المنصة.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-xs tabular-nums">
                      {(report.homeworkAndProgress.academicCertificates ?? []).map((ac) => (
                        <li
                          key={`ac-${ac.id}`}
                          data-testid={`guardian-academic-cert-${ac.certificateNumber}`}
                          className="py-3 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900">
                              {ac.titleAr} — {ac.academicYear}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono-tabular">
                              رقم الشهادة: {ac.certificateNumber} · {ac.gradeName} ·{' '}
                              {formatArabicDate(ac.issuedAt)}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-bold text-emerald-700">
                              {ac.overallAveragePct}%
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                void downloadProtectedAsset(
                                  `/api/certificates/${ac.id}/pdf?download=1`,
                                  `${ac.certificateNumber}.pdf`
                                )
                              }
                              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-teal-800 flex items-center gap-1 cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              <span>PDF</span>
                            </button>
                          </div>
                        </li>
                      ))}
                      {report.homeworkAndProgress.certificates.map((c) => (
                        <li key={c.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold text-slate-900">{c.subjectTitle}</div>
                            <div className="text-[11px] text-slate-500 font-mono-tabular">
                              رمز التحقق: {c.verificationCode} · {formatArabicDate(c.issuedAt)}
                            </div>
                          </div>
                          <span className="font-bold text-emerald-700">{c.scorePct}%</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 7: تقارير التقدم والإشعارات (guardian_reports)
             ================================================================= */}
          {activeSection === 'guardian_reports' && activeChild && (
            <div className="space-y-5">
              {/* Printable Comprehensive Progress Report */}
              <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                  <div>
                    <div className="text-xs font-semibold text-teal-700">تقرير التقدم الدوري</div>
                    <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                      التقرير الأكاديمي الشامل — {activeChild.displayName}
                    </h3>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {activeChild.gradeLevel} · {activeChild.stageLabel} · تاريخ التقرير:{' '}
                      {formatArabicDate(report?.generatedAt || overview?.serverNow)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 print:hidden">
                    <button
                      type="button"
                      disabled={exportingReportPdf}
                      onClick={async () => {
                        setExportingReportPdf(true);
                        try {
                          const gDoc: StructuredReportDocument = {
                            title: `التقرير الأكاديمي الشامل — ${activeChild.displayName}`,
                            subtitle: `${activeChild.gradeLevel} · ${activeChild.stageLabel}`,
                            periodLabel: 'التقرير الدوري الشامل',
                            generatedAtLabel: formatArabicDate(report?.generatedAt || overview?.serverNow),
                            dataSource: 'سجلات التعلم والاختبارات الفعلية في منصة فَهيم',
                            filenameBase: `faheem-guardian-periodic-${activeChild.studentId}-${new Date().toISOString().slice(0, 10)}`,
                            kpis: [
                              { label: 'المستوى العام', value: activeChild.academicLevel.labelAr },
                              {
                                label: 'نسبة إتمام الدروس',
                                value: `${activeChild.completionRatePct}%`,
                                sub: `${activeChild.completedLessonsCount} من ${activeChild.totalPublishedLessons} درس`,
                              },
                              {
                                label: 'متوسط الاختبارات',
                                value: `${activeChild.averageScorePct}%`,
                                sub: `${activeChild.attemptsCount} محاولة`,
                              },
                              {
                                label: 'النقاط والأوسمة',
                                value: `${activeChild.points} نقطة`,
                                sub: `${activeChild.achievementsCount} وسام`,
                              },
                            ],
                            insights: {
                              headline: activeChild.academicLevel.descriptionAr,
                              strengths: (report?.evaluations?.skills ?? [])
                                .filter((s) => s.masteryPct >= 75)
                                .slice(0, 4)
                                .map((s) => `${s.skillTag} (${s.masteryPct}%)`),
                              concerns: (report?.evaluations?.skills ?? [])
                                .filter((s) => s.masteryPct < 60)
                                .slice(0, 4)
                                .map((s) => `${s.skillTag} (${s.masteryPct}%)`),
                              recommendations: [activeChild.academicLevel.descriptionAr],
                            },
                            tables: [
                              {
                                title: 'أحدث نتائج الاختبارات',
                                columns: ['الاختبار', 'المادة', 'الدرجة', 'النسبة', 'الحالة'],
                                rows: (report?.gradesAndResults ?? []).slice(0, 15).map((a) => [
                                  a.assessmentTitle,
                                  a.subjectTitle,
                                  `${a.score}/${a.maxScore}`,
                                  `${a.percentage}%`,
                                  a.passed ? 'اجتياز' : 'يحتاج مراجعة',
                                ]),
                              },
                            ],
                          };
                          await generateAndDownloadArabicPdf(gDoc);
                          setSuccess('تم تنزيل التقرير الأكاديمي بصيغة PDF بنجاح.');
                        } catch (err: unknown) {
                          setError(err instanceof Error ? err.message : 'تعذر تنزيل ملف PDF.');
                        } finally {
                          setExportingReportPdf(false);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5 text-teal-700" />
                      <span>{exportingReportPdf ? 'جارٍ الإنشاء...' : 'تنزيل PDF'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrintPreviewOpen(true)}
                      className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>طباعة التقرير</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                  <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/70">
                    <div className="text-[11px] text-slate-500">المستوى العام</div>
                    <div
                      className={`text-base font-bold mt-1 ${levelTextColor(
                        activeChild.academicLevel.tone
                      )}`}
                    >
                      {activeChild.academicLevel.labelAr}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/70">
                    <div className="text-[11px] text-slate-500">نسبة إتمام الدروس</div>
                    <div className="text-base font-bold text-slate-900 mt-1">
                      {activeChild.completionRatePct}% ({activeChild.completedLessonsCount}/
                      {activeChild.totalPublishedLessons})
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/70">
                    <div className="text-[11px] text-slate-500">متوسط الاختبارات</div>
                    <div className="text-base font-bold text-teal-800 mt-1">
                      {activeChild.averageScorePct}% ({activeChild.attemptsCount} محاولة)
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/70">
                    <div className="text-[11px] text-slate-500">النقاط والأوسمة</div>
                    <div className="text-base font-bold text-slate-900 mt-1">
                      {activeChild.points} نقطة · {activeChild.achievementsCount} وسام
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200/70 space-y-1.5">
                  <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-teal-700" />
                    <span>ملخص التوصية لولي الأمر</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {activeChild.academicLevel.descriptionAr}{' '}
                    {activeChild.upcomingExamsCount > 0
                      ? `يوجد حالياً ${activeChild.upcomingExamsCount} اختبار قادم يتطلب المتابعة.`
                      : 'لا توجد اختبارات متأخرة حالياً.'}
                  </p>
                </div>
              </section>

              {/* Guardian Notifications Feed */}
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 print:hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-teal-700" />
                    <h3 className="text-sm font-bold text-slate-900">
                      سجل الإشعارات والتنبيهات ({activeNotifications.length})
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setNotifScope('child')}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                        notifScope === 'child'
                          ? 'bg-teal-700 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {activeChild.displayName}
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotifScope('all')}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                        notifScope === 'all'
                          ? 'bg-teal-700 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      كل الأبناء
                    </button>
                    {activeNotifications.some((n) => !n.isRead) && (
                      <button
                        type="button"
                        onClick={onMarkAllNotificationsRead}
                        className="text-xs font-semibold text-teal-700 hover:text-teal-900 mr-2 cursor-pointer"
                      >
                        تحديد الكل كمقروء
                      </button>
                    )}
                  </div>
                </div>

                {activeNotifications.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    لا توجد إشعارات مسجلة حالياً.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {activeNotifications.map((n) => (
                      <div
                        key={n.id}
                        className={`py-3 flex flex-wrap items-start justify-between gap-3 ${
                          n.isRead ? 'opacity-75' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-bold text-slate-900">{n.title}</span>
                            {typeof (n as { studentName?: unknown }).studentName === 'string' &&
                              Boolean((n as { studentName?: string }).studentName) && (
                                <span className="text-[11px] text-teal-700 font-semibold">
                                  · {(n as { studentName?: string }).studentName}
                                </span>
                              )}
                          </div>
                          <p className="text-xs text-slate-600 leading-relaxed">{n.body}</p>
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            {formatArabicDateTime(n.createdAt)}
                          </div>
                        </div>
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={() => onMarkNotificationRead(n.id)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                          >
                            تمت القراءة
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </>
      )}

      {activeChild && (
        <ReportPrintPreviewModal
          open={printPreviewOpen}
          doc={{
            title: `التقرير الأكاديمي الشامل — ${activeChild.displayName}`,
            subtitle: `${activeChild.gradeLevel} · ${activeChild.stageLabel}`,
            periodLabel: 'التقرير الدوري الشامل',
            generatedAtLabel: formatArabicDate(report?.generatedAt || overview?.serverNow),
            dataSource: 'سجلات التعلم والاختبارات الفعلية في منصة فَهيم',
            filenameBase: `faheem-guardian-periodic-${activeChild.studentId}-${new Date().toISOString().slice(0, 10)}`,
            kpis: [
              { label: 'المستوى العام', value: activeChild.academicLevel.labelAr },
              {
                label: 'نسبة إتمام الدروس',
                value: `${activeChild.completionRatePct}%`,
                sub: `${activeChild.completedLessonsCount} من ${activeChild.totalPublishedLessons} درس`,
              },
              {
                label: 'متوسط الاختبارات',
                value: `${activeChild.averageScorePct}%`,
                sub: `${activeChild.attemptsCount} محاولة`,
              },
              {
                label: 'النقاط والأوسمة',
                value: `${activeChild.points} نقطة`,
                sub: `${activeChild.achievementsCount} وسام`,
              },
            ],
            insights: {
              headline: activeChild.academicLevel.descriptionAr,
              strengths: (report?.evaluations?.skills ?? [])
                .filter((s) => s.masteryPct >= 75)
                .slice(0, 4)
                .map((s) => `${s.skillTag} (${s.masteryPct}%)`),
              concerns: (report?.evaluations?.skills ?? [])
                .filter((s) => s.masteryPct < 60)
                .slice(0, 4)
                .map((s) => `${s.skillTag} (${s.masteryPct}%)`),
              recommendations: [activeChild.academicLevel.descriptionAr],
            },
            tables: [
              {
                title: 'أحدث نتائج الاختبارات',
                columns: ['الاختبار', 'المادة', 'الدرجة', 'النسبة', 'الحالة'],
                rows: (report?.gradesAndResults ?? []).slice(0, 15).map((a) => [
                  a.assessmentTitle,
                  a.subjectTitle,
                  `${a.score}/${a.maxScore}`,
                  `${a.percentage}%`,
                  a.passed ? 'اجتياز' : 'يحتاج مراجعة',
                ]),
              },
            ],
          }}
          onClose={() => setPrintPreviewOpen(false)}
        />
      )}
    </div>
  );
};
