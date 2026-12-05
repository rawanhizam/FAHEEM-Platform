import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  HelpCircle,
  Printer,
  RefreshCw,
  Share2,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import { apiFetch, downloadProtectedPostFile } from '../lib/api';
import { LinkedStudent, PersonalReportPayload } from '../types';
import {
  ComparisonBarChart,
  PerformanceTrendChart,
  ScoreDistributionChart,
} from './ReportsCharts';
import { buildPersonalReportDocument } from '../services/domain/reportDocument';
import { copyTextReliably, generateAndDownloadArabicPdf } from '../lib/reportActions';
import { ReportPrintPreviewModal, ReportShareModal } from './ReportActionModals';

interface PersonalReportsViewProps {
  mode: 'student' | 'guardian';
  linkedStudents?: LinkedStudent[];
  selectedChildId?: number | null;
  onSelectChild?: (studentId: number) => void;
  syncVersion?: number;
}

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

export const PersonalReportsView: React.FC<PersonalReportsViewProps> = ({
  mode,
  linkedStudents = [],
  selectedChildId = null,
  onSelectChild,
  syncVersion = 0,
}) => {
  const [rawData, setRawData] = useState<PersonalReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showMethodology, setShowMethodology] = useState(false);

  const [periodMode, setPeriodMode] = useState<'weekly' | 'monthly' | 'custom'>('monthly');
  const [range, setRange] = useState<'7d' | '30d' | '90d' | 'all' | 'custom'>('30d');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [subjectId, setSubjectId] = useState('');

  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareModalData, setShareModalData] = useState<{ title: string; text: string } | null>(null);

  const reqSeqRef = useRef(0);

  const effectiveChildId = useMemo(() => {
    if (mode !== 'guardian') return null;
    if (selectedChildId && linkedStudents.some((s) => s.id === selectedChildId)) {
      return selectedChildId;
    }
    return linkedStudents[0]?.id ?? null;
  }, [mode, selectedChildId, linkedStudents]);

  useEffect(() => {
    if (mode === 'guardian' && effectiveChildId && effectiveChildId !== selectedChildId && onSelectChild) {
      onSelectChild(effectiveChildId);
    }
  }, [mode, effectiveChildId, selectedChildId, onSelectChild]);

  // Strict child isolation: never render previous child's report while switching
  const data = useMemo(() => {
    if (!rawData) return null;
    if (mode === 'guardian' && effectiveChildId && rawData.student.studentId !== effectiveChildId) {
      return null;
    }
    return rawData;
  }, [rawData, mode, effectiveChildId]);

  const queryParams = useMemo(() => {
    const p: Record<string, string> = { periodMode, range };
    if (range === 'custom' && fromDate && toDate) {
      p.from = fromDate;
      p.to = toDate;
    }
    if (subjectId) p.subjectId = subjectId;
    return p;
  }, [periodMode, range, fromDate, toDate, subjectId]);

  const loadReport = useCallback(async () => {
    if (mode === 'guardian' && !effectiveChildId) {
      setRawData(null);
      setLoading(false);
      return;
    }
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams(queryParams).toString();
      const endpoint =
        mode === 'guardian'
          ? `/api/reports/guardian/children/${effectiveChildId}?${qs}`
          : `/api/reports/student?${qs}`;
      const payload = await apiFetch<PersonalReportPayload>(endpoint);
      if (seq === reqSeqRef.current) {
        setRawData(payload);
      }
    } catch (err: unknown) {
      if (seq === reqSeqRef.current) {
        setError(err instanceof Error ? err.message : 'تعذر تحميل التقرير التعليمي.');
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [mode, effectiveChildId, queryParams]);

  useEffect(() => {
    void loadReport();
  }, [loadReport, syncVersion]);

  const handleSelectPeriodPreset = (preset: 'weekly' | 'monthly' | '90d' | 'all' | 'custom') => {
    if (preset === 'weekly') {
      setPeriodMode('weekly');
      setRange('7d');
    } else if (preset === 'monthly') {
      setPeriodMode('monthly');
      setRange('30d');
    } else if (preset === '90d') {
      setPeriodMode('monthly');
      setRange('90d');
    } else if (preset === 'all') {
      setPeriodMode('monthly');
      setRange('all');
    } else {
      setPeriodMode('custom');
      setRange('custom');
    }
  };

  const handleExportExcel = async () => {
    setExportingExcel(true);
    setError(null);
    setNotice(null);
    try {
      await downloadProtectedPostFile(
        '/api/reports/export/excel',
        {
          scope: mode === 'guardian' ? 'guardian' : 'student',
          studentId: effectiveChildId ?? undefined,
          ...queryParams,
        },
        `faheem-${mode}-report-${new Date().toISOString().slice(0, 10)}.xlsx`
      );
      setNotice('تم تنزيل ملف Excel بنجاح.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تصدير التقرير إلى Excel.');
    } finally {
      setExportingExcel(false);
    }
  };

  const reportDoc = useMemo(() => (data ? buildPersonalReportDocument(data) : null), [data]);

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
      const res = await apiFetch<{ title?: string; shareText: string }>('/api/reports/share', {
        method: 'POST',
        body: JSON.stringify({
          scope: mode === 'guardian' ? 'guardian' : 'student',
          studentId: effectiveChildId ?? undefined,
          ...queryParams,
        }),
      });
      setShareModalData({
        title: res.title || data?.meta.title || 'التقرير التعليمي التحليلي',
        text: res.shareText,
      });
      const copied = await copyTextReliably(res.shareText);
      if (copied) {
        setNotice('تم نسخ ملخص التقرير وفتح خيارات المشاركة.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تجهيز ملخص المشاركة.');
    } finally {
      setSharing(false);
    }
  };

  if (mode === 'guardian' && linkedStudents.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2" dir="rtl">
        <Users className="w-7 h-7 text-slate-400 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">لا يوجد أبناء مرتبطون بحسابك حالياً</h2>
        <p className="text-xs text-slate-500">
          أضف ملف ابن من قسم «أبنائي وبياناتهم» لعرض تقاريره وتحليلاته التعليمية هنا.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5" dir="rtl" data-testid={`${mode}-reports-view`}>
      {/* Header & Controls */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
              {mode === 'guardian' ? 'التقارير والتحليلات التعليمية للأبناء' : 'تقاريري وتحليلات أدائي'}
            </h1>
            <p className="text-xs text-slate-500">
              {data
                ? `${data.student.displayName} · ${data.student.gradeName} · ${data.student.stageLabel}`
                : 'متابعة ذكية للتقدم في الدروس والوحدات ونتائج الاختبارات والمهارات.'}
            </p>
            {data && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 pt-1">
                <span>
                  الفترة: <strong className="text-slate-700">{data.meta.periodLabelAr}</strong>
                </span>
                <span className="tabular-nums">
                  تاريخ الإنشاء:{' '}
                  <strong className="text-slate-700">{formatArabicDate(data.meta.generatedAt)}</strong>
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
              onClick={() => void loadReport()}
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
              data-testid="personal-export-excel-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              {exportingExcel ? 'جارٍ التصدير...' : 'Excel'}
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={exportingPdf || !data}
              data-testid="personal-export-pdf-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingPdf ? 'جارٍ الإنشاء...' : 'PDF'}
            </button>
            <button
              type="button"
              onClick={handleOpenPrintPreview}
              disabled={!data}
              data-testid="personal-print-report-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              طباعة
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              disabled={sharing || !data}
              data-testid="personal-share-report-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-700 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer disabled:opacity-50"
            >
              <Share2 className="w-3.5 h-3.5" />
              {sharing ? 'جارٍ التجهيز...' : 'مشاركة'}
            </button>
          </div>
        </div>

        {/* Guardian Multi-Child Switcher */}
        {mode === 'guardian' && linkedStudents.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 no-print">
            <span className="text-xs font-bold text-slate-600 ml-1">تقرير الطالب:</span>
            {linkedStudents.map((child) => {
              const selected = child.id === effectiveChildId;
              return (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => {
                    setSubjectId('');
                    onSelectChild?.(child.id);
                  }}
                  data-testid={`guardian-report-child-${child.id}`}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                    selected
                      ? 'border-teal-500 bg-teal-50 text-teal-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center text-[11px] font-bold ${
                      selected ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {child.displayName.charAt(0)}
                  </span>
                  <span>{child.displayName}</span>
                  <span className="text-[11px] text-slate-400">· {child.gradeLevel}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Period & Subject Filter Strip */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-slate-100 no-print">
          <div className="inline-flex items-center rounded-xl border border-slate-200 p-0.5 bg-slate-50">
            {[
              { id: 'weekly' as const, label: 'ملخص أسبوعي' },
              { id: 'monthly' as const, label: 'ملخص شهري' },
              { id: '90d' as const, label: 'آخر 90 يوماً' },
              { id: 'all' as const, label: 'كامل الفترة' },
              { id: 'custom' as const, label: 'مخصص' },
            ].map((opt) => {
              const isSelected =
                (opt.id === 'weekly' && range === '7d') ||
                (opt.id === 'monthly' && range === '30d') ||
                (opt.id === '90d' && range === '90d') ||
                (opt.id === 'all' && range === 'all') ||
                (opt.id === 'custom' && range === 'custom');
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectPeriodPreset(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    isSelected ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <select
            value={subjectId}
            onChange={(e) => setSubjectId(e.target.value)}
            aria-label="تصفية حسب المادة"
            className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800"
          >
            <option value="">جميع المواد المقررة</option>
            {(data?.filters.subjects ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>

          {range === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
              />
              <span className="text-xs text-slate-400">إلى</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
              />
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div
          data-testid="personal-reports-notice"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
        >
          {notice}
        </div>
      )}

      {loading && !data ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-xs text-slate-500">
          جارٍ تحميل التقرير التحليلي...
        </div>
      ) : data ? (
        <div className="space-y-5">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">إنجاز الدروس</div>
              <div className="text-2xl font-bold text-teal-700 mt-1 tabular-nums">
                {data.summary.completionRatePct !== null
                  ? `${data.summary.completionRatePct}%`
                  : 'لا توجد بيانات'}
              </div>
              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                {data.summary.completedLessons} مكتمل من {data.summary.totalAssignedLessons} درس
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">متوسط نتائج الاختبارات</div>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {data.summary.averageScorePct !== null
                  ? `${data.summary.averageScorePct}%`
                  : 'لم يُسجل بعد'}
              </div>
              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                {data.summary.attemptsCount} محاولة · أعلى درجة:{' '}
                {data.summary.bestScorePct !== null ? `${data.summary.bestScorePct}%` : '—'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">مسار التطور عبر الزمن</div>
              <div
                className={`text-lg font-bold mt-1.5 flex items-center gap-1.5 ${
                  data.summary.trendDirection === 'improving'
                    ? 'text-emerald-700'
                    : data.summary.trendDirection === 'declining'
                      ? 'text-rose-700'
                      : 'text-slate-700'
                }`}
              >
                {data.summary.trendDirection === 'improving' && <TrendingUp className="w-4 h-4" />}
                {data.summary.trendDirection === 'declining' && <TrendingDown className="w-4 h-4" />}
                <span>{data.summary.trendLabelAr}</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                النقاط: {data.student.points} · الأوسمة: {data.summary.achievementsCount}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">الاختبارات القادمة</div>
              <div className="text-2xl font-bold text-amber-600 mt-1 tabular-nums">
                {data.summary.upcomingExamsCount}
              </div>
              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                الشهادات المعتمدة: {data.summary.certificatesCount}
              </div>
            </div>
          </div>

          {/* Grounded Smart Insights & Study Recommendations */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 print-avoid-break">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0 mt-0.5">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    الملخص التحليلي والاقتراحات التعليمية
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">{data.insights.headline}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMethodology((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 cursor-pointer no-print"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                {showMethodology ? 'إخفاء طريقة الاحتساب' : 'طريقة الاحتساب'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-emerald-700">نقاط القوة</div>
                {data.insights.strengths.length === 0 ? (
                  <p className="text-xs text-slate-500">ستظهر نقاط القوة فور إكمال الدروس والاختبارات.</p>
                ) : (
                  <ul className="list-disc pr-4 space-y-1 text-xs text-slate-700">
                    {data.insights.strengths.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-amber-700">نقاط تحتاج إلى تحسين</div>
                {data.insights.concerns.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد نقاط ضعف مسجلة حالياً.</p>
                ) : (
                  <ul className="list-disc pr-4 space-y-1 text-xs text-slate-700">
                    {data.insights.concerns.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-teal-700">اقتراحات تعليمية لتحسين المستوى</div>
                {data.insights.recommendations.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {data.summary.attemptsCount === 0 && data.summary.completedLessons === 0
                      ? 'ستظهر اقتراحات تعليمية مخصصة فور بدء إكمال الدروس والاختبارات.'
                      : 'استمر على هذا الأداء المنتظم والمراجعة الدورية.'}
                  </p>
                ) : (
                  <ul className="list-disc pr-4 space-y-1 text-xs text-slate-700">
                    {data.insights.recommendations.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {showMethodology && (
              <ul className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 list-disc pr-6 space-y-1 text-[11px] text-slate-600">
                {data.insights.methodology.map((m, i) => (
                  <li key={i}>{m}</li>
                ))}
              </ul>
            )}
          </section>

          {/* Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 print-avoid-break">
              <h3 className="text-sm font-bold text-slate-900">تطور الأداء والإنجاز عبر الزمن</h3>
              <PerformanceTrendChart points={data.performanceTimeline} />
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 print-avoid-break">
              <h3 className="text-sm font-bold text-slate-900">توزيع درجات الاختبارات</h3>
              <ScoreDistributionChart
                buckets={data.scoreDistribution}
                totalAttempts={data.summary.attemptsCount}
              />
            </div>
          </div>

          {/* Progress in Subjects & Units */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 print-avoid-break">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-teal-700" />
              <h3 className="text-sm font-bold text-slate-900">التقدم في المواد والوحدات الدراسية</h3>
            </div>
            {data.subjectAndUnitProgress.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                لا توجد مواد مسجلة ضمن نطاق التصفية.
              </p>
            ) : (
              <div className="space-y-4">
                <ComparisonBarChart
                  items={data.subjectAndUnitProgress.map((s) => ({
                    label: s.subjectTitle,
                    sublabel: `${s.completedLessons} من ${s.totalLessons} درس`,
                    value: s.progressPct,
                    secondaryValue: s.averageScorePct,
                    secondaryLabel: 'متوسط الاختبارات',
                    tone: 'teal',
                  }))}
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                  {data.subjectAndUnitProgress
                    .filter((s) => s.units.length > 0)
                    .map((s) => (
                      <div
                        key={s.subjectId}
                        className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2"
                      >
                        <div className="text-xs font-bold text-slate-900">{s.subjectTitle}</div>
                        <div className="space-y-1.5">
                          {s.units.map((u) => (
                            <div key={u.unitId} className="flex items-center justify-between gap-2 text-xs">
                              <span className="text-slate-600 truncate">{u.unitTitle}</span>
                              <span className="font-semibold text-teal-700 tabular-nums shrink-0">
                                {u.completedLessons}/{u.totalLessons}{' '}
                                {u.progressPct !== null ? `(${u.progressPct}%)` : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </section>

          {/* Skills: Strengths vs Needs Improvement */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 print-avoid-break">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-emerald-700">
                <CheckCircle2 className="w-4 h-4" />
                <h3 className="text-sm font-bold text-slate-900">المهارات المتقنة ونقاط القوة</h3>
              </div>
              {data.skills.strengths.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">لا توجد مهارات متقنة مسجلة بعد.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.skills.strengths.map((sk, idx) => (
                    <div key={`${sk.skillTag}-${idx}`} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-slate-900">{sk.skillTag}</span>
                        <span className="text-slate-400 mr-1.5">· {sk.subjectTitle}</span>
                      </div>
                      <span className="font-bold text-emerald-700 tabular-nums">
                        {sk.masteryPct}% ({sk.correctCount}/{sk.totalCount})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-amber-600">
                <Award className="w-4 h-4" />
                <h3 className="text-sm font-bold text-slate-900">المهارات التي تحتاج إلى تحسين</h3>
              </div>
              {data.skills.needsImprovement.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">لا توجد مهارات متعثرة مسجلة حالياً.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.skills.needsImprovement.map((sk, idx) => (
                    <div key={`${sk.skillTag}-${idx}`} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-slate-900">{sk.skillTag}</span>
                        <span className="text-slate-400 mr-1.5">· {sk.subjectTitle}</span>
                      </div>
                      <span className="font-bold text-rose-700 tabular-nums">
                        {sk.masteryPct}% ({sk.correctCount}/{sk.totalCount})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Exam Results & Upcoming Exams */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">نتائج الاختبارات والدرجات</h3>
              {data.examResults.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  لم تُسجل محاولات اختبارات في هذه الفترة بعد.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 font-semibold">الاختبار</th>
                        <th className="py-2 font-semibold">المادة</th>
                        <th className="py-2 font-semibold">الدرجة</th>
                        <th className="py-2 font-semibold">النسبة</th>
                        <th className="py-2 font-semibold">التاريخ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.examResults.map((ex) => (
                        <tr key={ex.attemptId}>
                          <td className="py-2.5 font-bold text-slate-900">{ex.assessmentTitle}</td>
                          <td className="py-2.5 text-slate-600">{ex.subjectTitle}</td>
                          <td className="py-2.5 tabular-nums text-slate-700">
                            {ex.score} / {ex.maxScore}
                          </td>
                          <td
                            className={`py-2.5 tabular-nums font-bold ${
                              ex.passed ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {ex.percentage}%
                          </td>
                          <td className="py-2.5 tabular-nums text-slate-500">
                            {formatArabicDate(ex.submittedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-teal-700" />
                <h3 className="text-sm font-bold text-slate-900">الاختبارات القادمة</h3>
              </div>
              {data.upcomingExams.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  لا توجد اختبارات قادمة غير مكتملة حالياً.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.upcomingExams.map((ex) => (
                    <div key={ex.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{ex.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {ex.subjectTitle} · المدة {ex.durationMinutes} دقيقة
                        </div>
                      </div>
                      <div className="text-left shrink-0 tabular-nums">
                        <div className="font-semibold text-teal-700">{ex.timingLabelAr}</div>
                        <div className="text-[11px] text-slate-400">
                          {ex.dueAt ? formatArabicDate(ex.dueAt) : 'مفتوح'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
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
