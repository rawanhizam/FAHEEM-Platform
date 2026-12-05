import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  HelpCircle,
  MessageSquare,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import { apiFetch, downloadProtectedPostFile } from '../lib/api';
import { AdminReportsPayload } from '../types';
import {
  ComparisonBarChart,
  DailyUsageChart,
  PerformanceTrendChart,
  ScoreDistributionChart,
} from './ReportsCharts';
import { buildAdminReportDocument } from '../services/domain/reportDocument';
import { copyTextReliably, generateAndDownloadArabicPdf } from '../lib/reportActions';
import { ReportPrintPreviewModal, ReportShareModal } from './ReportActionModals';

type AdminReportTab =
  | 'overview'
  | 'students'
  | 'exams'
  | 'curriculum'
  | 'attendance'
  | 'at_risk'
  | 'usage'
  | 'messages';

interface AdminReportsViewProps {
  syncVersion?: number;
}

const ADMIN_TABS: Array<{
  id: AdminReportTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'ملخص الأداء العام', icon: BarChart3 },
  { id: 'students', label: 'أداء الطلاب', icon: Users },
  { id: 'exams', label: 'نتائج الاختبارات', icon: ClipboardCheck },
  { id: 'curriculum', label: 'تغطية المناهج', icon: BookOpen },
  { id: 'attendance', label: 'الحضور والجدول', icon: CalendarDays },
  { id: 'at_risk', label: 'طلاب يحتاجون متابعة', icon: AlertTriangle },
  { id: 'usage', label: 'استخدام المنصة', icon: Activity },
  { id: 'messages', label: 'رسائل أولياء الأمور', icon: MessageSquare },
];

const ATTENDANCE_STATUS_LABELS: Record<string, string> = {
  present: 'حاضر',
  absent: 'غائب',
  late: 'متأخر',
  excused: 'غياب بعذر',
};

function formatDateTimeAr(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ar-SA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminReportsView: React.FC<AdminReportsViewProps> = ({ syncVersion = 0 }) => {
  const [activeTab, setActiveTab] = useState<AdminReportTab>('overview');
  const [data, setData] = useState<AdminReportsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showMethodology, setShowMethodology] = useState(false);

  // Interactive Filters
  const [range, setRange] = useState<'7d' | '30d' | '90d' | 'all' | 'custom'>('30d');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [gradeLevelId, setGradeLevelId] = useState<string>('');
  const [academicTermId, setAcademicTermId] = useState<string>('');
  const [subjectId, setSubjectId] = useState<string>('');
  const [studentId, setStudentId] = useState<string>('');
  const [assessmentId, setAssessmentId] = useState<string>('');
  const [teacherName, setTeacherName] = useState<string>('');
  const [studentSearch, setStudentSearch] = useState('');

  // Export, Print & Share states
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareModalData, setShareModalData] = useState<{ title: string; text: string } | null>(null);

  // Real Attendance Recording Form
  const [showAttendanceForm, setShowAttendanceForm] = useState(false);
  const [attStudentId, setAttStudentId] = useState('');
  const [attSubjectId, setAttSubjectId] = useState('');
  const [attDate, setAttDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attStatus, setAttStatus] = useState<'present' | 'absent' | 'late' | 'excused'>('present');
  const [attTeacher, setAttTeacher] = useState('');
  const [attNotes, setAttNotes] = useState('');
  const [savingAttendance, setSavingAttendance] = useState(false);

  const reqSeqRef = useRef(0);

  const filterParams = useMemo(() => {
    const p: Record<string, string> = { range };
    if (range === 'custom' && fromDate && toDate) {
      p.from = fromDate;
      p.to = toDate;
    }
    if (gradeLevelId) p.gradeLevelId = gradeLevelId;
    if (academicTermId) p.academicTermId = academicTermId;
    if (subjectId) p.subjectId = subjectId;
    if (studentId) p.studentId = studentId;
    if (assessmentId) p.assessmentId = assessmentId;
    if (teacherName) p.teacherName = teacherName;
    return p;
  }, [range, fromDate, toDate, gradeLevelId, academicTermId, subjectId, studentId, assessmentId, teacherName]);

  const loadReports = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams(filterParams).toString();
      const payload = await apiFetch<AdminReportsPayload>(`/api/reports/admin?${qs}`);
      if (seq === reqSeqRef.current) {
        setData(payload);
      }
    } catch (err: unknown) {
      if (seq === reqSeqRef.current) {
        setError(err instanceof Error ? err.message : 'تعذر تحميل التقارير التحليلية.');
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [filterParams]);

  useEffect(() => {
    void loadReports();
  }, [loadReports, syncVersion]);

  const resetFilters = () => {
    setRange('30d');
    setFromDate('');
    setToDate('');
    setGradeLevelId('');
    setAcademicTermId('');
    setSubjectId('');
    setStudentId('');
    setAssessmentId('');
    setTeacherName('');
    setStudentSearch('');
  };

  const handleExportExcel = async () => {
    setExportingExcel(true);
    setError(null);
    setNotice(null);
    try {
      await downloadProtectedPostFile(
        '/api/reports/export/excel',
        { scope: 'admin', ...filterParams },
        `faheem-admin-report-${new Date().toISOString().slice(0, 10)}.xlsx`
      );
      setNotice('تم تنزيل ملف Excel بنجاح متضمناً البيانات المفلترة ومصدر البيانات.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تصدير ملف Excel.');
    } finally {
      setExportingExcel(false);
    }
  };

  const reportDoc = useMemo(() => (data ? buildAdminReportDocument(data) : null), [data]);

  const handleDownloadPdf = async () => {
    if (!reportDoc) return;
    setExportingPdf(true);
    setError(null);
    setNotice(null);
    try {
      const res = await generateAndDownloadArabicPdf(reportDoc);
      setNotice(`تم تنزيل ملف PDF بنجاح (${res.filename} · ${res.pageCount} صفحة).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء وتنزيل ملف PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleOpenPrintPreview = () => {
    if (!reportDoc) return;
    setError(null);
    setPrintPreviewOpen(true);
  };

  const handleShare = async () => {
    setSharing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ title: string; shareText: string }>('/api/reports/share', {
        method: 'POST',
        body: JSON.stringify({ scope: 'admin', ...filterParams }),
      });
      setShareModalData({
        title: res.title || data?.meta.title || 'التقرير التحليلي الشامل — إدارة منصة فَهيم',
        text: res.shareText,
      });
      const copied = await copyTextReliably(res.shareText);
      if (copied) {
        setNotice('تم نسخ ملخص التقرير الآمن وفتح خيارات المشاركة.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تجهيز ملخص المشاركة.');
    } finally {
      setSharing(false);
    }
  };

  const handleRecordAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attStudentId || !attDate) {
      setError('يرجى اختيار الطالب وتحديد تاريخ الحصة.');
      return;
    }
    setSavingAttendance(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/reports/admin/attendance', {
        method: 'POST',
        body: JSON.stringify({
          studentId: Number(attStudentId),
          subjectId: attSubjectId ? Number(attSubjectId) : null,
          sessionDate: attDate,
          status: attStatus,
          teacherName: attTeacher,
          notes: attNotes,
        }),
      });
      setNotice(res.message);
      setAttNotes('');
      setShowAttendanceForm(false);
      await loadReports();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ سجل الحضور.');
    } finally {
      setSavingAttendance(false);
    }
  };

  const filteredStudentsTable = useMemo(() => {
    const list = data?.studentPerformance ?? [];
    const q = studentSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (s) =>
        s.displayName.toLowerCase().includes(q) || s.gradeName.toLowerCase().includes(q)
    );
  }, [data?.studentPerformance, studentSearch]);

  const subjectsForSelect = useMemo(() => {
    const list = data?.filters.subjects ?? [];
    return list.filter((s) => {
      if (gradeLevelId && s.gradeLevelId !== Number(gradeLevelId)) return false;
      if (academicTermId && s.academicTermId !== Number(academicTermId)) return false;
      return true;
    });
  }, [data?.filters.subjects, gradeLevelId, academicTermId]);

  return (
    <div className="space-y-5" dir="rtl" data-testid="admin-reports-view">
      {/* Header & Export Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
              التقارير والتحليلات الذكية
            </h1>
            <p className="text-xs text-slate-500">
              {data?.meta.title || 'تحليلات الأداء الشاملة المعتمدة على قاعدة بيانات منصة فَهيم المباشرة.'}
            </p>
            {data && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 pt-1">
                <span>
                  الفترة: <strong className="text-slate-700">{data.meta.periodLabelAr}</strong>
                </span>
                <span className="tabular-nums">
                  تاريخ الإنشاء: <strong className="text-slate-700">{formatDateTimeAr(data.meta.generatedAt)}</strong>
                </span>
                <span>
                  المصدر: <strong className="text-slate-700">{data.meta.dataSource}</strong>
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => void loadReports()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              تحديث
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exportingExcel || !data}
              data-testid="export-excel-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              {exportingExcel ? 'جارٍ التصدير...' : 'تصدير Excel'}
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={exportingPdf || !data}
              data-testid="export-pdf-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingPdf ? 'جارٍ إنشاء PDF...' : 'تنزيل PDF'}
            </button>
            <button
              type="button"
              onClick={handleOpenPrintPreview}
              disabled={!data}
              data-testid="print-report-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              طباعة
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              disabled={sharing || !data}
              data-testid="share-report-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-700 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer disabled:opacity-50"
            >
              <Share2 className="w-3.5 h-3.5" />
              {sharing ? 'جارٍ التجهيز...' : 'مشاركة'}
            </button>
          </div>
        </div>

        {/* Live Interactive Filter Bar */}
        <div className="pt-3 border-t border-slate-100 space-y-3 no-print">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Filter className="w-3.5 h-3.5 text-teal-700" />
              تصفية التقارير والرسوم البيانية مباشرة
            </div>
            <button
              type="button"
              onClick={resetFilters}
              className="text-[11px] font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
            >
              إعادة ضبط الفلاتر
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <select
              value={range}
              onChange={(e) => setRange(e.target.value as typeof range)}
              aria-label="الفترة الزمنية"
              data-testid="filter-range"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800 font-medium"
            >
              <option value="7d">آخر 7 أيام</option>
              <option value="30d">آخر 30 يوماً</option>
              <option value="90d">آخر 90 يوماً</option>
              <option value="all">كامل الفترة المسجلة</option>
              <option value="custom">فترة مخصصة</option>
            </select>

            <select
              value={gradeLevelId}
              onChange={(e) => {
                setGradeLevelId(e.target.value);
                setSubjectId('');
              }}
              aria-label="الصف الدراسي"
              data-testid="filter-grade"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800 font-medium"
            >
              <option value="">جميع الصفوف</option>
              {(data?.filters.grades ?? []).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>

            <select
              value={academicTermId}
              onChange={(e) => {
                setAcademicTermId(e.target.value);
                setSubjectId('');
              }}
              aria-label="الفصل الدراسي"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800 font-medium"
            >
              <option value="">جميع الفصول</option>
              {(data?.filters.terms ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>

            <select
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setAssessmentId('');
              }}
              aria-label="المادة الدراسية"
              data-testid="filter-subject"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800 font-medium"
            >
              <option value="">جميع المواد</option>
              {subjectsForSelect.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>

            <select
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              aria-label="الطالب"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800 font-medium"
            >
              <option value="">جميع الطلاب</option>
              {(data?.filters.students ?? []).map((st) => (
                <option key={st.id} value={st.id}>
                  {st.displayName} ({st.gradeName})
                </option>
              ))}
            </select>

            <select
              value={assessmentId}
              onChange={(e) => setAssessmentId(e.target.value)}
              aria-label="الاختبار"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800 font-medium"
            >
              <option value="">جميع الاختبارات</option>
              {(data?.filters.assessments ?? [])
                .filter((a) => !subjectId || a.subjectId === Number(subjectId))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
            </select>

            <select
              value={teacherName}
              onChange={(e) => setTeacherName(e.target.value)}
              aria-label="المعلم"
              disabled={(data?.filters.teachers.length ?? 0) === 0}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800 font-medium disabled:opacity-60"
            >
              <option value="">
                {(data?.filters.teachers.length ?? 0) > 0
                  ? 'جميع المعلمين المسجلين'
                  : 'المعلم (غير مسجل بعد)'}
              </option>
              {(data?.filters.teachers ?? []).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          {range === 'custom' && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <span>من:</span>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <span>إلى:</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                />
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Feedback alerts */}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div
          data-testid="admin-reports-notice"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
        >
          {notice}
        </div>
      )}

      {/* 8-Tab Navigation Strip */}
      <div className="bg-white border border-slate-200 rounded-2xl p-2 overflow-x-auto no-print">
        <div className="flex items-center gap-1 min-w-max">
          {ADMIN_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            const badge =
              tab.id === 'at_risk' && data && data.atRiskStudents.length > 0
                ? data.atRiskStudents.length
                : tab.id === 'messages' && data && data.guardianMessages.overdueThreads > 0
                  ? data.guardianMessages.overdueThreads
                  : null;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                data-testid={`admin-report-tab-${tab.id}`}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
                {badge !== null && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading skeleton */}
      {loading && !data ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-xs text-slate-500">
          جارٍ احتساب وتحليل التقارير من قاعدة البيانات المباشرة...
        </div>
      ) : data ? (
        <div className="space-y-5">
          {/* Smart Analytical Summary Banner (Always grounded in real data) */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 print-avoid-break">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0 mt-0.5">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">الملخص التحليلي الذكي</h2>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    {data.insights.headline}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMethodology((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer no-print"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                {showMethodology ? 'إخفاء طريقة الاحتساب' : 'طريقة احتساب المؤشرات'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-emerald-700">نقاط القوة المرصودة</div>
                {data.insights.strengths.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد بيانات كافية لتحديد نقاط القوة بعد.</p>
                ) : (
                  <ul className="space-y-1 text-xs text-slate-700 list-disc pr-4">
                    {data.insights.strengths.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-rose-700">جوانب تحتاج إلى انتباه</div>
                {data.insights.concerns.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد مشكلات حرجة مرصودة في النطاق الحالي.</p>
                ) : (
                  <ul className="space-y-1 text-xs text-slate-700 list-disc pr-4">
                    {data.insights.concerns.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-teal-700">توصيات مبنية على البيانات</div>
                {data.insights.recommendations.length === 0 ? (
                  <p className="text-xs text-slate-500">البيانات الحالية مستقرة ولا تتطلب إجراءً عاجلاً.</p>
                ) : (
                  <ul className="space-y-1 text-xs text-slate-700 list-disc pr-4">
                    {data.insights.recommendations.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {showMethodology && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-slate-800">
                  شفافية الاحتساب ومنع التكرار
                </div>
                <ul className="space-y-1 text-[11px] text-slate-600 list-disc pr-4">
                  {data.insights.methodology.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* TAB 1: Overview */}
          {activeTab === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">الطلاب / إجمالي المستخدمين</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    {data.overview.totalStudents}
                    <span className="text-xs font-normal text-slate-400 mr-1.5">
                      / {data.overview.totalUsers} مستخدم
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                    {data.overview.totalGuardians} ولي أمر · {data.overview.totalStaff} إدارة ومحتوى
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">الدروس المنشورة والمكتملة</div>
                  <div className="text-2xl font-bold text-teal-700 mt-1 tabular-nums">
                    {data.overview.publishedLessons}
                    <span className="text-xs font-normal text-slate-400 mr-1.5">منشور</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {data.overview.completedLessonsEvents} إكمال مسجل في الفترة · {data.overview.draftLessons} مسودة
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">متوسط أداء الاختبارات</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    {data.overview.averageScorePct !== null
                      ? `${data.overview.averageScorePct}%`
                      : 'لا توجد بيانات كافية'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {data.overview.attemptsCount} محاولة · نسبة النجاح:{' '}
                    {data.overview.passRatePct !== null ? `${data.overview.passRatePct}%` : '—'}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">الاختبارات المنشورة والمتابعة</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    {data.overview.publishedAssessments}
                  </div>
                  <div className="text-[11px] text-rose-700 mt-1 tabular-nums">
                    {data.atRiskStudents.length} طالب بحاجة متابعة حالياً
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 print-avoid-break">
                  <h3 className="text-sm font-bold text-slate-900">تطور الأداء وإكمال الدروس عبر الزمن</h3>
                  <PerformanceTrendChart points={data.overview.performanceTimeline} />
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 print-avoid-break">
                  <h3 className="text-sm font-bold text-slate-900">تقدم الصفوف الدراسية (نسبة الإكمال ومتوسط الدرجات)</h3>
                  <ComparisonBarChart
                    items={data.overview.gradeProgressBars.map((g) => ({
                      label: g.gradeName,
                      sublabel: `${g.studentsCount} طالب`,
                      value: g.completionRatePct,
                      secondaryValue: g.avgScorePct,
                      secondaryLabel: 'متوسط الاختبارات',
                      tone: 'teal',
                    }))}
                    emptyMessage="لا توجد صفوف بها بيانات طلابية في نطاق التصفية."
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Student Performance */}
          {activeTab === 'students' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    تقرير أداء الطلاب ({filteredStudentsTable.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    التقدم الفعلي لكل طالب، الدروس المكتملة والمتبقية، درجات الاختبارات، ومؤشر التحسّن أو التراجع.
                  </p>
                </div>
                <div className="relative w-full sm:w-64 no-print">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="ابحث باسم الطالب أو الصف..."
                    className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                  />
                </div>
              </div>

              {filteredStudentsTable.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  لا توجد بيانات طلاب مطابقة للتصفية الحالية.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2.5 font-semibold">الطالب</th>
                        <th className="py-2.5 font-semibold">الصف</th>
                        <th className="py-2.5 font-semibold">الدروس (مكتمل / متبقي)</th>
                        <th className="py-2.5 font-semibold">نسبة الإنجاز</th>
                        <th className="py-2.5 font-semibold">الاختبارات</th>
                        <th className="py-2.5 font-semibold">متوسط الدرجات</th>
                        <th className="py-2.5 font-semibold">النقاط</th>
                        <th className="py-2.5 font-semibold">التطور عبر الزمن</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredStudentsTable.map((st) => (
                        <tr key={st.studentId} className="hover:bg-slate-50/70">
                          <td className="py-3 font-bold text-slate-900">{st.displayName}</td>
                          <td className="py-3 text-slate-600">{st.gradeName}</td>
                          <td className="py-3 tabular-nums text-slate-700">
                            {st.completedLessons} مكتمل · {st.remainingLessons} متبقي
                          </td>
                          <td className="py-3 tabular-nums font-semibold text-teal-700">
                            {st.completionRatePct !== null ? `${st.completionRatePct}%` : 'لا توجد بيانات'}
                          </td>
                          <td className="py-3 tabular-nums text-slate-700">{st.attemptsCount}</td>
                          <td className="py-3 tabular-nums font-bold text-slate-900">
                            {st.averageScorePct !== null ? `${st.averageScorePct}%` : 'لم يُسجل بعد'}
                          </td>
                          <td className="py-3 tabular-nums text-slate-700">{st.points}</td>
                          <td className="py-3">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                st.trendDirection === 'improving'
                                  ? 'text-emerald-700'
                                  : st.trendDirection === 'declining'
                                    ? 'text-rose-700'
                                    : 'text-slate-500'
                              }`}
                            >
                              {st.trendDirection === 'improving' && <TrendingUp className="w-3.5 h-3.5" />}
                              {st.trendDirection === 'declining' && <TrendingDown className="w-3.5 h-3.5" />}
                              {st.trendLabelAr}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Exam Results */}
          {activeTab === 'exams' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">إجمالي المحاولات</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    {data.examResults.totalAttempts}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">متوسط الدرجات</div>
                  <div className="text-2xl font-bold text-teal-700 mt-1 tabular-nums">
                    {data.examResults.averageScorePct !== null
                      ? `${data.examResults.averageScorePct}%`
                      : 'لم يُسجل بعد'}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">أعلى درجة</div>
                  <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                    {data.examResults.highestScorePct !== null
                      ? `${data.examResults.highestScorePct}%`
                      : '—'}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">أقل درجة</div>
                  <div className="text-2xl font-bold text-rose-700 mt-1 tabular-nums">
                    {data.examResults.lowestScorePct !== null
                      ? `${data.examResults.lowestScorePct}%`
                      : '—'}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">نسبة النجاح</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    {data.examResults.passRatePct !== null
                      ? `${data.examResults.passRatePct}%`
                      : 'لا توجد بيانات'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 print-avoid-break">
                  <h3 className="text-sm font-bold text-slate-900">توزيع درجات الطلاب</h3>
                  <ScoreDistributionChart
                    buckets={data.examResults.scoreDistribution}
                    totalAttempts={data.examResults.totalAttempts}
                  />
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 print-avoid-break">
                  <h3 className="text-sm font-bold text-slate-900">مقارنة نتائج الاختبارات حسب المادة</h3>
                  <ComparisonBarChart
                    items={data.examResults.bySubject.map((s) => ({
                      label: s.subjectTitle,
                      sublabel: `${s.gradeName} · ${s.attemptsCount} محاولة`,
                      value: s.averageScorePct,
                      secondaryValue: s.passRatePct,
                      secondaryLabel: 'نجاح',
                      tone: 'sky',
                    }))}
                    emptyMessage="لا توجد نتائج اختبارات مصحّحة حسب المادة ضمن الفترة."
                  />
                </div>
              </div>

              {/* By Assessment Table */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">النتائج التفصيلية حسب الاختبار</h3>
                {data.examResults.byAssessment.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    لا توجد اختبارات في نطاق التصفية الحالي.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 font-semibold">الاختبار</th>
                          <th className="py-2 font-semibold">المادة</th>
                          <th className="py-2 font-semibold">الصف</th>
                          <th className="py-2 font-semibold">المحاولات</th>
                          <th className="py-2 font-semibold">المتوسط</th>
                          <th className="py-2 font-semibold">الأعلى / الأدنى</th>
                          <th className="py-2 font-semibold">نسبة النجاح</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.examResults.byAssessment.map((ex) => (
                          <tr key={ex.assessmentId}>
                            <td className="py-2.5 font-bold text-slate-900">{ex.title}</td>
                            <td className="py-2.5 text-slate-600">{ex.subjectTitle}</td>
                            <td className="py-2.5 text-slate-600">{ex.gradeName}</td>
                            <td className="py-2.5 tabular-nums">{ex.attemptsCount}</td>
                            <td className="py-2.5 tabular-nums font-bold text-teal-700">
                              {ex.averageScorePct !== null ? `${ex.averageScorePct}%` : 'لم يُسجل بعد'}
                            </td>
                            <td className="py-2.5 tabular-nums text-slate-600">
                              {ex.highestScorePct !== null
                                ? `${ex.highestScorePct}% / ${ex.lowestScorePct}%`
                                : '—'}
                            </td>
                            <td className="py-2.5 tabular-nums font-semibold">
                              {ex.passRatePct !== null ? `${ex.passRatePct}%` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Hardest Questions (Strictly requires real gradingDetailsJson data) */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">
                  الأسئلة الأكثر إجابةً بشكل خاطئ
                </h3>
                {!data.examResults.hasQuestionAnswerData ? (
                  <p className="text-xs text-slate-500 py-6 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
                    لا توجد بيانات إجابات طلاب مصحّحة كافية لتحليل صعوبة الأسئلة حالياً.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 font-semibold">نص السؤال</th>
                          <th className="py-2 font-semibold">المهارة</th>
                          <th className="py-2 font-semibold">المادة والاختبار</th>
                          <th className="py-2 font-semibold">الإجابات الخاطئة</th>
                          <th className="py-2 font-semibold">نسبة الخطأ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.examResults.hardestQuestions.map((q) => (
                          <tr key={q.questionId}>
                            <td className="py-2.5 font-medium text-slate-900 max-w-md">{q.prompt}</td>
                            <td className="py-2.5 text-slate-600">{q.skillTag}</td>
                            <td className="py-2.5 text-slate-500">
                              {q.subjectTitle} · {q.assessmentTitle}
                            </td>
                            <td className="py-2.5 tabular-nums text-slate-700">
                              {q.wrongAnswers} / {q.totalAnswers}
                            </td>
                            <td className="py-2.5 tabular-nums font-bold text-rose-700">
                              {q.errorRatePct}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: Curriculum Coverage */}
          {activeTab === 'curriculum' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">إجمالي الوحدات</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    {data.curriculumCoverage.summary.totalUnits}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">الدروس المنشورة</div>
                  <div className="text-2xl font-bold text-teal-700 mt-1 tabular-nums">
                    {data.curriculumCoverage.summary.publishedLessons}
                    <span className="text-xs font-normal text-slate-400 mr-1.5">
                      / {data.curriculumCoverage.summary.totalLessons}
                    </span>
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">دروس متبقية (غير منشورة)</div>
                  <div className="text-2xl font-bold text-amber-600 mt-1 tabular-nums">
                    {data.curriculumCoverage.summary.draftLessons}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">تغطية الدروس المنشورة فعلياً</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    {data.curriculumCoverage.summary.coverageRatePct !== null
                      ? `${data.curriculumCoverage.summary.coverageRatePct}%`
                      : 'لا توجد بيانات'}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">
                  تغطية المناهج حسب الصف والمادة والفصل الدراسي
                </h3>
                {data.curriculumCoverage.rows.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">
                    لا توجد مواد دراسية مطابقة للتصفية.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 font-semibold">المادة</th>
                          <th className="py-2 font-semibold">الصف</th>
                          <th className="py-2 font-semibold">الفصل</th>
                          <th className="py-2 font-semibold">الوحدات</th>
                          <th className="py-2 font-semibold">المنشور / المسودات</th>
                          <th className="py-2 font-semibold">إكمالات الطلاب</th>
                          <th className="py-2 font-semibold">متوسط إنجاز الصف</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.curriculumCoverage.rows.map((row) => (
                          <tr key={row.subjectId}>
                            <td className="py-2.5 font-bold text-slate-900">{row.subjectTitle}</td>
                            <td className="py-2.5 text-slate-600">{row.gradeName}</td>
                            <td className="py-2.5 text-slate-600">{row.termName}</td>
                            <td className="py-2.5 tabular-nums">{row.unitsCount}</td>
                            <td className="py-2.5 tabular-nums">
                              <span className="font-semibold text-teal-700">{row.publishedLessons}</span>
                              <span className="text-slate-400"> / {row.remainingDraftLessons}</span>
                            </td>
                            <td className="py-2.5 tabular-nums text-slate-700">
                              {row.completedLessonInstances} ({row.studentsCompletedAny} طالب)
                            </td>
                            <td className="py-2.5 tabular-nums font-bold text-slate-900">
                              {row.avgStudentCompletionPct !== null
                                ? `${row.avgStudentCompletionPct}%`
                                : 'لا توجد بيانات'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 5: Schedule & Attendance (with real attendance recording mechanism) */}
          {activeTab === 'attendance' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">جداول الفصول النشطة</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    {data.scheduleAndAttendance.sessionsSummary.activeWeeklyClassSchedules}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                    {data.scheduleAndAttendance.sessionsSummary.weeklySlotsCount} حصة أسبوعية مجدولة
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">الحصص الفردية (مجدولة / منفذة / ملغاة)</div>
                  <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
                    {data.scheduleAndAttendance.sessionsSummary.scheduledCount} /{' '}
                    <span className="text-emerald-700">
                      {data.scheduleAndAttendance.sessionsSummary.completedCount}
                    </span>{' '}
                    /{' '}
                    <span className="text-rose-700">
                      {data.scheduleAndAttendance.sessionsSummary.cancelledCount}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                    فائتة: {data.scheduleAndAttendance.sessionsSummary.missedCount}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">نسبة الحضور الفعلية</div>
                  <div className="text-2xl font-bold text-teal-700 mt-1 tabular-nums">
                    {data.scheduleAndAttendance.attendanceSummary.attendanceRatePct !== null
                      ? `${data.scheduleAndAttendance.attendanceSummary.attendanceRatePct}%`
                      : 'لم يُسجل بعد'}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                    إجمالي السجلات: {data.scheduleAndAttendance.attendanceSummary.totalRecords}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">توزيع السجلات (حاضر / غائب / متأخر)</div>
                  <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
                    {data.scheduleAndAttendance.attendanceSummary.hasAttendanceData ? (
                      <>
                        <span className="text-emerald-700">
                          {data.scheduleAndAttendance.attendanceSummary.presentCount}
                        </span>{' '}
                        /{' '}
                        <span className="text-rose-700">
                          {data.scheduleAndAttendance.attendanceSummary.absentCount}
                        </span>{' '}
                        /{' '}
                        <span className="text-amber-600">
                          {data.scheduleAndAttendance.attendanceSummary.lateCount}
                        </span>
                      </>
                    ) : (
                      <span className="text-sm font-medium text-slate-400">لا توجد سجلات</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Record Real Attendance Panel */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 no-print">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">سجل الحضور والغياب الفعلي</h3>
                    <p className="text-xs text-slate-500">
                      لا يتم احتساب أي نسبة حضور افتراضية إلا من سجلات الحضور الموثقة فعلياً في قاعدة البيانات.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAttendanceForm((v) => !v)}
                    data-testid="toggle-attendance-form-btn"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {showAttendanceForm ? 'إغلاق نموذج التسجيل' : 'تسجيل حضور حصة'}
                  </button>
                </div>

                {showAttendanceForm && (
                  <form
                    onSubmit={handleRecordAttendance}
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-3 border-t border-slate-100"
                    data-testid="record-attendance-form"
                  >
                    <select
                      value={attStudentId}
                      onChange={(e) => setAttStudentId(e.target.value)}
                      required
                      aria-label="اختيار الطالب"
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                    >
                      <option value="">اختر الطالب *</option>
                      {data.filters.students.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.displayName} ({st.gradeName})
                        </option>
                      ))}
                    </select>

                    <select
                      value={attSubjectId}
                      onChange={(e) => setAttSubjectId(e.target.value)}
                      aria-label="اختيار المادة"
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                    >
                      <option value="">المادة (اختياري)</option>
                      {data.filters.subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>

                    <input
                      type="date"
                      value={attDate}
                      onChange={(e) => setAttDate(e.target.value)}
                      required
                      aria-label="تاريخ الحصة"
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs tabular-nums"
                    />

                    <select
                      value={attStatus}
                      onChange={(e) => setAttStatus(e.target.value as typeof attStatus)}
                      aria-label="حالة الحضور"
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                    >
                      <option value="present">حاضر</option>
                      <option value="absent">غائب</option>
                      <option value="late">متأخر</option>
                      <option value="excused">غياب بعذر</option>
                    </select>

                    <input
                      type="text"
                      value={attTeacher}
                      onChange={(e) => setAttTeacher(e.target.value)}
                      placeholder="اسم المعلم (اختياري)"
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                    />

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={attNotes}
                        onChange={(e) => setAttNotes(e.target.value)}
                        placeholder="ملاحظة (اختياري)"
                        className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={savingAttendance}
                        className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer disabled:opacity-50"
                      >
                        {savingAttendance ? 'حفظ...' : 'حفظ'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {!data.scheduleAndAttendance.attendanceSummary.hasAttendanceData ? (
                <div className="bg-white border border-dashed border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
                  لم تُسجل بيانات حضور فعلية في الفترة المحددة بعد. يمكنك تسجيل الحضور عبر زر «تسجيل حضور حصة» أعلاه لتفعيل إحصاءات الحضور والغياب حسب الصف والطالب والمعلم.
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                      <h3 className="text-sm font-bold text-slate-900">الحضور حسب الصف الدراسي</h3>
                      <ComparisonBarChart
                        items={data.scheduleAndAttendance.attendanceByGrade.map((g) => ({
                          label: g.gradeName,
                          sublabel: `حاضر ${g.present} · متأخر ${g.late} · غائب ${g.absent}`,
                          value: g.attendanceRatePct,
                          tone: 'emerald',
                        }))}
                      />
                    </div>
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                      <h3 className="text-sm font-bold text-slate-900">الحضور حسب المعلم</h3>
                      <ComparisonBarChart
                        items={data.scheduleAndAttendance.attendanceByTeacher.map((t) => ({
                          label: t.teacherName,
                          sublabel: `حاضر ${t.present} · غائب ${t.absent}`,
                          value: t.attendanceRatePct,
                          tone: 'teal',
                        }))}
                        emptyMessage="لم يُحدد اسم معلم في سجلات الحضور المسجلة."
                      />
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                    <h3 className="text-sm font-bold text-slate-900">أحدث سجلات الحضور المسجلة</h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-right text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2 font-semibold">التاريخ</th>
                            <th className="py-2 font-semibold">الطالب</th>
                            <th className="py-2 font-semibold">الصف</th>
                            <th className="py-2 font-semibold">المادة</th>
                            <th className="py-2 font-semibold">المعلم</th>
                            <th className="py-2 font-semibold">الحالة</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.scheduleAndAttendance.recentAttendanceRecords.map((r) => (
                            <tr key={r.id}>
                              <td className="py-2.5 tabular-nums text-slate-600">{r.sessionDate}</td>
                              <td className="py-2.5 font-bold text-slate-900">{r.studentName}</td>
                              <td className="py-2.5 text-slate-600">{r.gradeName}</td>
                              <td className="py-2.5 text-slate-600">{r.subjectTitle}</td>
                              <td className="py-2.5 text-slate-600">{r.teacherName}</td>
                              <td className="py-2.5 font-semibold">
                                <span
                                  className={
                                    r.status === 'present'
                                      ? 'text-emerald-700'
                                      : r.status === 'absent'
                                        ? 'text-rose-700'
                                        : r.status === 'late'
                                          ? 'text-amber-600'
                                          : 'text-sky-700'
                                  }
                                >
                                  {ATTENDANCE_STATUS_LABELS[r.status] || r.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: At-Risk Students */}
          {activeTab === 'at_risk' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  الطلاب الذين يحتاجون إلى متابعة ({data.atRiskStudents.length})
                </h3>
                <p className="text-xs text-slate-500">
                  يظهر الطالب هنا حصراً عند تحقق مؤشر فعلي (انخفاض متوسط الدرجات، تراجع في الأداء، تأخر في إنجاز الدروس، أو تكرار الغياب/الحصص الفائتة).
                </p>
              </div>

              {data.atRiskStudents.length === 0 ? (
                <div className="py-10 text-center text-xs text-emerald-700 bg-emerald-50/60 border border-emerald-200 rounded-xl flex items-center justify-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  لا توجد حالات تعثر مرصودة ضمن نطاق التصفية الحالي.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.atRiskStudents.map((st) => (
                    <div key={st.studentId} className="py-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="font-bold text-sm text-slate-900">{st.displayName}</span>
                          <span className="text-xs text-slate-500">· {st.gradeName}</span>
                        </div>
                        <span
                          className={`text-xs font-bold ${
                            st.priority === 'high' ? 'text-rose-700' : 'text-amber-700'
                          }`}
                        >
                          {st.priorityLabelAr}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-4 text-[11px] text-slate-600 tabular-nums">
                        <span>
                          متوسط الاختبارات:{' '}
                          <strong>{st.averageScorePct !== null ? `${st.averageScorePct}%` : 'لم يُسجل'}</strong>
                        </span>
                        <span>
                          نسبة الإكمال:{' '}
                          <strong>{st.completionRatePct !== null ? `${st.completionRatePct}%` : '—'}</strong>
                        </span>
                        <span>
                          الاتجاه: <strong>{st.trendLabelAr}</strong>
                        </span>
                      </div>
                      <ul className="list-disc pr-5 space-y-1 text-xs text-slate-700">
                        {st.reasons.map((reason, idx) => (
                          <li key={idx}>{reason}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 7: Platform Usage */}
          {activeTab === 'usage' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">المستخدمون النشطون في الفترة</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    {data.platformUsage.activeUsersInPeriod}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">الدروس المفتوحة / المكتملة</div>
                  <div className="text-2xl font-bold text-teal-700 mt-1 tabular-nums">
                    {data.platformUsage.lessonsOpenedCount}{' '}
                    <span className="text-xs font-normal text-slate-400">
                      / {data.platformUsage.lessonsCompletedCount} مكتمل
                    </span>
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">الاختبارات المنجزة والتفاعلات الذكية</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    {data.platformUsage.assessmentsSubmittedCount}{' '}
                    <span className="text-xs font-normal text-slate-400">
                      اختبار · {data.platformUsage.aiInteractionsCount} تفاعل ذكي
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 print-avoid-break">
                <h3 className="text-sm font-bold text-slate-900">النشاط اليومي على المنصة</h3>
                <DailyUsageChart days={data.platformUsage.dailyActivity} />
              </div>
            </div>
          )}

          {/* TAB 8: Guardian Messages (Privacy-Preserving) */}
          {activeTab === 'messages' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-teal-200 bg-teal-50/60 px-4 py-3 text-xs text-teal-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 text-teal-700" />
                <span>{data.guardianMessages.privacyNote}</span>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">إجمالي المحادثات</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    {data.guardianMessages.totalThreads}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">المفتوحة حالياً</div>
                  <div className="text-2xl font-bold text-amber-600 mt-1 tabular-nums">
                    {data.guardianMessages.openThreads}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">متأخرة (+24 ساعة)</div>
                  <div className="text-2xl font-bold text-rose-700 mt-1 tabular-nums">
                    {data.guardianMessages.overdueThreads}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">تم الرد / مغلقة</div>
                  <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                    {data.guardianMessages.repliedThreads + data.guardianMessages.closedThreads}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-xs text-slate-500">متوسط سرعة الرد</div>
                  <div className="text-2xl font-bold text-teal-700 mt-1 tabular-nums">
                    {data.guardianMessages.avgFirstResponseHours !== null
                      ? `${data.guardianMessages.avgFirstResponseHours} س`
                      : 'لا توجد ردود بعد'}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">توزيع الاستفسارات حسب التصنيف</h3>
                <ComparisonBarChart
                  items={data.guardianMessages.byCategory.map((c) => ({
                    label: c.labelAr,
                    value: c.count,
                    maxValue: Math.max(1, data.guardianMessages.totalThreads),
                    unit: ' محادثة',
                    tone: 'teal',
                  }))}
                  emptyMessage="لا توجد رسائل لأولياء الأمور ضمن الفترة المحددة."
                />
              </div>
            </div>
          )}
        </div>
      ) : null}

      <ReportPrintPreviewModal
        open={printPreviewOpen}
        doc={reportDoc}
        onClose={() => setPrintPreviewOpen(false)}
      />

      <ReportShareModal
        open={shareModalData !== null}
        title={shareModalData?.title || ''}
        shareText={shareModalData?.text || ''}
        doc={reportDoc}
        onClose={() => setShareModalData(null)}
      />
    </div>
  );
};
