import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  Ban,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  History,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, downloadProtectedAsset } from '../lib/api';
import { CertificatePdfPreviewModal } from './CertificatePdfPreviewModal';
import type {
  AcademicCertificateEntryItem,
  AcademicCertificateType,
  AdminCertificatesOverviewPayload,
} from '../types';

interface AdminCertificatesViewProps {
  syncVersion?: number;
  onDataChanged?: () => void;
  onOpenVerification?: (code: string) => void;
}

type AdminCertTab = 'eligibility' | 'issued' | 'name_corrections' | 'policies';

function formatArabicDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar-SA', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  certificate_issued: 'إصدار شهادة أكاديمية',
  certificate_revoked: 'إلغاء شهادة أكاديمية',
  certificate_policy_updated: 'تحديث سياسة الشهادات (إصدار جديد)',
  certificate_name_saved: 'حفظ مسودة اسم طالب',
  certificate_name_confirmed: 'اعتماد اسم طالب نهائياً',
  certificate_name_correction_requested: 'طلب تصحيح اسم بعد الاعتماد',
  certificate_name_correction_approved: 'الموافقة على تصحيح اسم',
  certificate_name_correction_rejected: 'رفض طلب تصحيح اسم',
};

export const AdminCertificatesView: React.FC<AdminCertificatesViewProps> = ({
  syncVersion = 0,
  onDataChanged,
  onOpenVerification,
}) => {
  const [data, setData] = useState<AdminCertificatesOverviewPayload | null>(null);
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [activeTab, setActiveTab] = useState<AdminCertTab>('eligibility');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'issued' | 'revoked'>('all');

  // Issue & Details drawer/modal
  const [inspectStudentId, setInspectStudentId] = useState<number | null>(null);
  const [issuingKey, setIssuingKey] = useState<string | null>(null);
  const [approvedNote, setApprovedNote] = useState('');

  // Revoke modal
  const [revokeTarget, setRevokeTarget] = useState<{
    id: number;
    certificateNumber: string;
    printedArabicName: string;
  } | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revoking, setRevoking] = useState(false);

  // Policy form
  const [policyMinLesson, setPolicyMinLesson] = useState(80);
  const [policyMinAvg, setPolicyMinAvg] = useState(60);
  const [policyMinCore, setPolicyMinCore] = useState(50);
  const [policyRequireMandatory, setPolicyRequireMandatory] = useState(true);
  const [policyAcademicYear, setPolicyAcademicYear] = useState('2025-2026');
  const [policyKeywordsText, setPolicyKeywordsText] = useState('');
  const [policyNotes, setPolicyNotes] = useState('');
  const [policySaving, setPolicySaving] = useState(false);

  // PDF preview modal
  const [previewPdf, setPreviewPdf] = useState<{
    id: number;
    certificateNumber: string;
    title: string;
  } | null>(null);

  const loadOverview = useCallback(
    async (yearOverride?: string) => {
      setLoading(true);
      setError(null);
      try {
        const y = yearOverride ?? selectedYear;
        const qs = y ? `?academicYear=${encodeURIComponent(y)}` : '';
        const res = await apiFetch<AdminCertificatesOverviewPayload>(
          `/api/certificates/admin/overview${qs}`
        );
        setData(res);
        if (!y) setSelectedYear(res.selectedAcademicYear);
        setPolicyMinLesson(res.activePolicy.minLessonCompletionPct);
        setPolicyMinAvg(res.activePolicy.minOverallAveragePct);
        setPolicyMinCore(res.activePolicy.minCoreSubjectPct);
        setPolicyRequireMandatory(res.activePolicy.requireMandatoryAssessments);
        setPolicyAcademicYear(res.activePolicy.currentAcademicYear);
        setPolicyKeywordsText((res.activePolicy.coreSubjectKeywords || []).join('، '));
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات إدارة الشهادات.');
      } finally {
        setLoading(false);
      }
    },
    [selectedYear]
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, syncVersion]);

  const handleIssueCertificate = async (
    studentId: number,
    certificateType: AcademicCertificateType
  ) => {
    if (!data) return;
    const key = `${studentId}-${certificateType}`;
    setIssuingKey(key);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/certificates/admin/issue', {
        method: 'POST',
        body: JSON.stringify({
          studentId,
          academicYear: data.selectedAcademicYear,
          certificateType,
          approvedNote,
        }),
      });
      setFeedback(res.message);
      setApprovedNote('');
      await loadOverview(data.selectedAcademicYear);
      onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إصدار الشهادة.');
    } finally {
      setIssuingKey(null);
    }
  };

  const handleRevokeCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeTarget) return;
    setRevoking(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/certificates/admin/${revokeTarget.id}/revoke`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: revokeReason }),
        }
      );
      setFeedback(res.message);
      setRevokeTarget(null);
      setRevokeReason('');
      await loadOverview(data?.selectedAcademicYear);
      onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إلغاء الشهادة.');
    } finally {
      setRevoking(false);
    }
  };

  const handleReviewNameCorrection = async (
    studentId: number,
    decision: 'approve' | 'reject'
  ) => {
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/certificates/admin/name-corrections/${studentId}/review`,
        {
          method: 'POST',
          body: JSON.stringify({ decision }),
        }
      );
      setFeedback(res.message);
      await loadOverview(data?.selectedAcademicYear);
      onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ قرار مراجعة الاسم.');
    }
  };

  const handleSaveNewPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setPolicySaving(true);
    setError(null);
    setFeedback(null);
    try {
      const keywords = policyKeywordsText
        .split(/[,،\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiFetch<{ message: string }>('/api/certificates/admin/policies', {
        method: 'POST',
        body: JSON.stringify({
          minLessonCompletionPct: policyMinLesson,
          minOverallAveragePct: policyMinAvg,
          minCoreSubjectPct: policyMinCore,
          requireMandatoryAssessments: policyRequireMandatory,
          currentAcademicYear: policyAcademicYear,
          coreSubjectKeywords: keywords,
          notes: policyNotes,
        }),
      });
      setFeedback(res.message);
      setPolicyNotes('');
      setSelectedYear(policyAcademicYear);
      await loadOverview(policyAcademicYear);
      onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ إصدار السياسة الجديد.');
    } finally {
      setPolicySaving(false);
    }
  };

  const openPdfPreview = (id: number, certificateNumber: string, title: string) => {
    setPreviewPdf({ id, certificateNumber, title });
  };

  const filteredStudents = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data.students;
    return data.students.filter(
      (s) =>
        s.displayName.toLowerCase().includes(q) ||
        s.studentCode.toLowerCase().includes(q) ||
        (s.username || '').toLowerCase().includes(q) ||
        s.gradeName.toLowerCase().includes(q)
    );
  }, [data, searchQuery]);

  const filteredCertificates = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.certificates.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.certificateNumber.toLowerCase().includes(q) ||
        c.printedArabicName.toLowerCase().includes(q) ||
        c.printedEnglishName.toLowerCase().includes(q) ||
        c.studentCodeSnapshot.toLowerCase().includes(q) ||
        c.academicYear.includes(q)
      );
    });
  }, [data, searchQuery, statusFilter]);

  const inspectedStudent = useMemo(
    () => data?.students.find((s) => s.studentId === inspectStudentId) ?? null,
    [data, inspectStudentId]
  );

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3" dir="rtl">
        <RefreshCw className="w-6 h-6 text-teal-700 animate-spin mx-auto" />
        <p className="text-sm text-slate-600 font-medium">جارٍ تحميل إدارة الشهادات الأكاديمية...</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-3" dir="rtl">
        <AlertCircle className="w-7 h-7 text-rose-600 mx-auto" />
        <p className="text-sm font-semibold text-rose-800">{error || 'تعذر تحميل إدارة الشهادات.'}</p>
      </div>
    );
  }

  const issuedCount = data.certificates.filter((c) => c.status === 'issued').length;
  const revokedCount = data.certificates.filter((c) => c.status === 'revoked').length;
  const eligiblePendingIssue = data.students.reduce(
    (sum, st) =>
      sum +
      st.entries.filter((e) => !e.certificate && e.evaluation.status === 'eligible').length,
    0
  );

  return (
    <div className="space-y-5" dir="rtl" data-testid="admin-certificates-view">
      {/* Header & KPI Strip */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <Award className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">إدارة الشهادات الأكاديمية</h1>
              <p className="text-xs text-slate-500 mt-1">
                مراجعة الأهلية من السجلات الفعلية · اعتماد وإصدار شهادات PDF الموثّقة · إدارة الإلغاء وطلبات تصحيح الأسماء والسياسات المؤرّخة
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="العام الدراسي"
              value={data.selectedAcademicYear}
              onChange={(e) => {
                setSelectedYear(e.target.value);
                void loadOverview(e.target.value);
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-800 font-mono-tabular"
            >
              {data.availableAcademicYears.map((yr) => (
                <option key={yr} value={yr}>
                  العام الدراسي {yr}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void loadOverview(data.selectedAcademicYear)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-slate-100 tabular-nums">
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/80">
            <div className="text-[11px] font-semibold text-slate-500">الشهادات السارية</div>
            <div className="text-xl font-bold text-emerald-700 mt-1">{issuedCount}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/80">
            <div className="text-[11px] font-semibold text-slate-500">مؤهل بانتظار الإصدار</div>
            <div className="text-xl font-bold text-teal-800 mt-1">{eligiblePendingIssue}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/80">
            <div className="text-[11px] font-semibold text-slate-500">طلبات تصحيح الأسماء</div>
            <div className="text-xl font-bold text-amber-700 mt-1">
              {data.pendingNameCorrections.length}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/80">
            <div className="text-[11px] font-semibold text-slate-500">السياسة النشطة / الملغاة</div>
            <div className="text-xl font-bold text-slate-900 mt-1 font-mono-tabular">
              v{data.activePolicy.version} <span className="text-xs font-normal text-slate-400">· ملغاة: {revokedCount}</span>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div role="status" className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'eligibility' as const, label: 'الأهلية والإصدار', icon: ClipboardList },
          { id: 'issued' as const, label: `الشهادات الصادرة والملغاة (${data.certificates.length})`, icon: FileCheck2 },
          {
            id: 'name_corrections' as const,
            label: `طلبات تصحيح الأسماء (${data.pendingNameCorrections.length})`,
            icon: UserCheck,
          },
          { id: 'policies' as const, label: 'السياسات وسجل التدقيق', icon: Settings2 },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`admin-cert-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                active
                  ? 'bg-teal-700 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: ELIGIBILITY & ISSUANCE */}
      {activeTab === 'eligibility' && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث باسم الطالب أو الرمز أو الصف..."
                className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              />
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              الحدود الحالية (v{data.activePolicy.version}): دروس ≥ {data.activePolicy.minLessonCompletionPct}% · معدل ≥{' '}
              {data.activePolicy.minOverallAveragePct}% · أساسي ≥ {data.activePolicy.minCoreSubjectPct}%
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-bold">الطالب والصف</th>
                  <th className="py-3 px-4 font-bold">اعتماد الاسم</th>
                  <th className="py-3 px-4 font-bold">الفصل الأول</th>
                  <th className="py-3 px-4 font-bold">الفصل الثاني</th>
                  <th className="py-3 px-4 font-bold">العام الكامل</th>
                  <th className="py-3 px-4 font-bold">مراجعة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      لا يوجد طلاب مطابقون للبحث.
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((st) => (
                    <tr key={st.studentId} className="hover:bg-slate-50/60">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{st.displayName}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {st.gradeName} · <span className="font-mono-tabular">{st.studentCode}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        {st.nameConfirmation.isConfirmed ? (
                          <div className="text-emerald-700 font-semibold">
                            معتمد
                            <div className="text-[11px] text-slate-500 font-normal" dir="ltr">
                              {st.nameConfirmation.englishFullName}
                            </div>
                          </div>
                        ) : (
                          <span className="text-amber-700 font-semibold">غير معتمد بعد</span>
                        )}
                      </td>
                      {st.entries.map((entry) => {
                        const cert = entry.certificate;
                        const ev = entry.evaluation;
                        const btnKey = `${st.studentId}-${entry.certificateType}`;
                        return (
                          <td key={entry.certificateType} className="py-3.5 px-4">
                            {cert ? (
                              <div className="space-y-1">
                                <span
                                  className={`font-bold ${
                                    cert.status === 'issued' ? 'text-emerald-700' : 'text-rose-700'
                                  }`}
                                >
                                  {cert.status === 'issued' ? 'صادرة' : 'ملغاة'}
                                </span>
                                <div className="text-[10px] font-mono-tabular text-slate-500">
                                  {cert.certificateNumber}
                                </div>
                              </div>
                            ) : ev.status === 'eligible' ? (
                              <button
                                type="button"
                                data-testid={`admin-issue-btn-${st.studentId}-${entry.certificateType}`}
                                disabled={!st.nameConfirmation.isConfirmed || issuingKey === btnKey}
                                title={
                                  st.nameConfirmation.isConfirmed
                                    ? 'اعتماد وإصدار الشهادة الآن'
                                    : 'بانتظار اعتماد الطالب لاسمه أولاً'
                                }
                                onClick={() =>
                                  void handleIssueCertificate(st.studentId, entry.certificateType)
                                }
                                className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                              >
                                {issuingKey === btnKey ? 'جارٍ الإصدار...' : 'اعتماد وإصدار'}
                              </button>
                            ) : (
                              <div className="space-y-0.5 tabular-nums">
                                <span
                                  className={`font-semibold ${
                                    ev.status === 'pending_completion'
                                      ? 'text-amber-700'
                                      : 'text-rose-700'
                                  }`}
                                >
                                  {ev.status === 'pending_completion' ? 'قيد الاستكمال' : 'غير مؤهل'}
                                </span>
                                <div className="text-[11px] text-slate-500">
                                  دروس: {ev.lessonCompletionPct !== null ? `${ev.lessonCompletionPct}%` : '—'} · معدل:{' '}
                                  {ev.overallAveragePct !== null ? `${ev.overallAveragePct}%` : '—'}
                                </div>
                              </div>
                            )}
                          </td>
                        );
                      })}
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          data-testid={`inspect-student-cert-${st.studentId}`}
                          onClick={() => setInspectStudentId(st.studentId)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer whitespace-nowrap"
                        >
                          تفاصيل الأهلية
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 2: ISSUED & REVOKED CERTIFICATES */}
      {activeTab === 'issued' && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث برقم الشهادة أو اسم الطالب..."
                className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {(['all', 'issued', 'revoked'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    statusFilter === st
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st === 'all' ? 'الكل' : st === 'issued' ? 'سارية' : 'ملغاة'}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredCertificates.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                لا توجد شهادات مسجلة في هذا التصنيف.
              </div>
            ) : (
              filteredCertificates.map((cert) => (
                <div
                  key={cert.id}
                  data-testid={`admin-cert-row-${cert.certificateNumber}`}
                  className="p-5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/50"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tabular text-xs font-bold text-slate-900">
                        {cert.certificateNumber}
                      </span>
                      <span className="text-xs text-slate-400">·</span>
                      <span
                        className={`text-xs font-bold ${
                          cert.status === 'issued' ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {cert.status === 'issued' ? 'سارية وموثّقة' : 'ملغاة'}
                      </span>
                      <span className="text-xs text-slate-400">·</span>
                      <span className="text-xs text-slate-600">{cert.titleAr}</span>
                    </div>
                    <div className="text-sm font-bold text-slate-900">
                      {cert.printedArabicName}{' '}
                      <span className="text-xs font-normal text-slate-500" dir="ltr">
                        ({cert.printedEnglishName})
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {cert.gradeName} · العام {cert.academicYear} · المعدل {cert.overallAveragePct}% · الإصدار{' '}
                      {formatArabicDateTime(cert.issuedAt)} · {cert.templateVersion} · Policy v{cert.policyVersion}
                    </div>
                    {cert.status === 'revoked' && cert.revocationReason && (
                      <div className="text-xs text-rose-700 font-medium">
                        سبب الإلغاء: {cert.revocationReason} ({formatArabicDateTime(cert.revokedAt)})
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void openPdfPreview(
                          cert.id,
                          cert.certificateNumber,
                          `${cert.titleAr} — ${cert.printedArabicName}`
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>معاينة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void downloadProtectedAsset(
                          `/api/certificates/${cert.id}/pdf?download=1`,
                          `${cert.certificateNumber}.pdf`
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const url = `${window.location.origin}${cert.verificationPath}`;
                        try {
                          await navigator.clipboard.writeText(url);
                          setFeedback(`تم نسخ رابط التحقق: ${url}`);
                        } catch {
                          setFeedback(`رابط التحقق: ${url}`);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>نسخ الرابط</span>
                    </button>
                    {onOpenVerification && (
                      <button
                        type="button"
                        onClick={() => onOpenVerification(cert.certificateNumber)}
                        className="px-2.5 py-1.5 rounded-lg text-teal-800 hover:bg-teal-50 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>التحقق</span>
                      </button>
                    )}
                    {cert.status === 'issued' && (
                      <button
                        type="button"
                        data-testid={`admin-revoke-btn-${cert.id}`}
                        onClick={() => {
                          setRevokeTarget({
                            id: cert.id,
                            certificateNumber: cert.certificateNumber,
                            printedArabicName: cert.printedArabicName,
                          });
                          setRevokeReason('');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>إلغاء</span>
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* TAB 3: POST-CONFIRMATION NAME CORRECTION REQUESTS */}
      {activeTab === 'name_corrections' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
            تُطبق الموافقة على تصحيح الاسم على الشهادات المستقبلية فقط، بينما تحتفظ الشهادات الصادرة سابقاً بالاسم الذي طُبع وقت إصدارها دون أي تغيير.
          </div>

          {data.pendingNameCorrections.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              لا توجد طلبات تصحيح أسماء بانتظار المراجعة حالياً.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.pendingNameCorrections.map((reqItem) => (
                <div
                  key={reqItem.studentId}
                  className="py-4 flex flex-wrap items-start justify-between gap-4"
                >
                  <div className="space-y-2 text-xs">
                    <div className="font-bold text-slate-900">
                      {reqItem.displayName} · <span className="font-mono-tabular">{reqItem.studentCode}</span> · {reqItem.gradeName}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200/70 rounded-xl p-3">
                      <div>
                        <div className="text-slate-500">الاسم الحالي المعتمد</div>
                        <div className="font-semibold text-slate-800">{reqItem.currentArabicFullName}</div>
                        <div className="text-slate-500" dir="ltr">{reqItem.currentEnglishFullName}</div>
                      </div>
                      <div>
                        <div className="text-teal-700 font-semibold">الاسم المطلوب الجديد</div>
                        <div className="font-bold text-slate-900">{reqItem.pendingArabicFullName}</div>
                        <div className="text-slate-700 font-medium" dir="ltr">{reqItem.pendingEnglishFullName}</div>
                      </div>
                    </div>
                    <div className="text-slate-600">
                      <strong>سبب الطالب:</strong> {reqItem.reason}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleReviewNameCorrection(reqItem.studentId, 'approve')}
                      className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>اعتماد للشهادات المستقبلية</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReviewNameCorrection(reqItem.studentId, 'reject')}
                      className="px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>رفض</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: VERSIONED POLICIES & AUDIT LOG */}
      {activeTab === 'policies' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Policy Editor (Always Creates New Version) */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                سياسة الأهلية والإصدار (الإصدار النشط: v{data.activePolicy.version})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                أي تعديل يُحفظ كإصدار جديد (v{data.activePolicy.version + 1}) ولا يؤثر مطلقاً على الشهادات التاريخية الصادرة سابقاً.
              </p>
            </div>

            <form onSubmit={handleSaveNewPolicy} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    الحد الأدنى لإتمام الدروس (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={policyMinLesson}
                    onChange={(e) => setPolicyMinLesson(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    الحد الأدنى للمعدل العام (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={policyMinAvg}
                    onChange={(e) => setPolicyMinAvg(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    الحد الأدنى للمواد الأساسية (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={policyMinCore}
                    onChange={(e) => setPolicyMinCore(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] font-mono-tabular"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    العام الدراسي النشط
                  </label>
                  <input
                    type="text"
                    value={policyAcademicYear}
                    onChange={(e) => setPolicyAcademicYear(e.target.value)}
                    placeholder="2025-2026"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] font-mono-tabular"
                  />
                </div>
                <label className="flex items-center gap-2 pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={policyRequireMandatory}
                    onChange={(e) => setPolicyRequireMandatory(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span className="font-semibold text-slate-700">
                    اشتراط إتمام جميع الاختبارات والواجبات الإلزامية
                  </span>
                </label>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  الكلمات الدالة للمواد الأساسية (مفصولة بفاصلة)
                </label>
                <input
                  type="text"
                  value={policyKeywordsText}
                  onChange={(e) => setPolicyKeywordsText(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC]"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">ملاحظة الإصدار</label>
                <input
                  type="text"
                  value={policyNotes}
                  onChange={(e) => setPolicyNotes(e.target.value)}
                  placeholder="سبب تحديث السياسة..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC]"
                />
              </div>

              <button
                type="submit"
                disabled={policySaving}
                className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {policySaving
                  ? 'جارٍ الحفظ...'
                  : `اعتماد إصدار السياسة الجديد (v${data.activePolicy.version + 1})`}
              </button>
            </form>

            {/* Policy History */}
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-teal-700" />
                <span>سجل إصدارات السياسة</span>
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {data.policyHistory.map((p) => (
                  <div
                    key={p.id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-[11px] flex items-center justify-between gap-2 tabular-nums"
                  >
                    <div>
                      <span className="font-mono-tabular font-bold text-slate-900">v{p.version}</span>
                      {p.isActive && <span className="mr-1.5 text-emerald-700 font-bold">· نشطة</span>}
                      <span className="mx-1.5 text-slate-400">|</span>
                      <span>
                        دروس ≥ {p.minLessonCompletionPct}% · معدل ≥ {p.minOverallAveragePct}% · أساسي ≥ {p.minCoreSubjectPct}%
                      </span>
                    </div>
                    <span className="text-slate-400 whitespace-nowrap">{p.currentAcademicYear}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Audit Log */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-700" />
              <span>سجل تدقيق الشهادات</span>
            </h2>
            {data.auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500">لا توجد عمليات مسجلة في سجل التدقيق بعد.</p>
            ) : (
              <ul className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto text-xs">
                {data.auditLogs.map((log) => (
                  <li key={log.id} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        {AUDIT_ACTION_LABELS[log.action] || log.action}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {formatArabicDateTime(log.createdAt)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      بواسطة: {log.actorName} ({log.actorRole})
                      {typeof log.details?.certificateNumber === 'string' && (
                        <>
                          {' · '}
                          <span className="font-mono-tabular text-slate-700">
                            {log.details.certificateNumber}
                          </span>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* Detailed Student Eligibility Drawer / Modal */}
      {inspectedStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  مراجعة الأهلية الأكاديمية — {inspectedStudent.displayName}
                </h3>
                <div className="text-xs text-slate-500 tabular-nums">
                  {inspectedStudent.gradeName} · {inspectedStudent.studentCode} · العام {data.selectedAcademicYear}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectStudentId(null)}
                className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-slate-500">الاسم المعتمد للشهادة: </span>
                  {inspectedStudent.nameConfirmation.isConfirmed ? (
                    <strong className="text-slate-900">
                      {inspectedStudent.nameConfirmation.arabicFullName} /{' '}
                      <span dir="ltr">{inspectedStudent.nameConfirmation.englishFullName}</span>
                    </strong>
                  ) : (
                    <strong className="text-amber-700">لم يعتمد الطالب اسمه الرسمي بعد</strong>
                  )}
                </div>
              </div>

              {inspectedStudent.entries.map((entry: AcademicCertificateEntryItem) => (
                <div key={entry.certificateType} className="border border-slate-200 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-sm text-slate-900">{entry.titleAr}</div>
                    {entry.certificate ? (
                      <span className="text-xs font-bold text-emerald-700 font-mono-tabular">
                        {entry.certificate.status === 'issued' ? 'صادرة' : 'ملغاة'} · {entry.certificate.certificateNumber}
                      </span>
                    ) : entry.evaluation.status === 'eligible' ? (
                      <button
                        type="button"
                        disabled={!inspectedStudent.nameConfirmation.isConfirmed}
                        onClick={() =>
                          void handleIssueCertificate(
                            inspectedStudent.studentId,
                            entry.certificateType
                          )
                        }
                        className="px-3.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        اعتماد وإصدار الشهادة
                      </button>
                    ) : (
                      <span className="text-xs font-semibold text-amber-700">
                        {entry.evaluation.status === 'pending_completion' ? 'قيد الاستكمال' : 'غير مؤهل'}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
                    <div className="bg-slate-50 rounded-lg p-2.5">
                      <div className="text-slate-500">إتمام الدروس</div>
                      <div className="font-bold text-slate-900">
                        {entry.evaluation.lessonCompletionPct !== null
                          ? `${entry.evaluation.lessonCompletionPct}% (${entry.evaluation.completedLessons}/${entry.evaluation.totalPublishedLessons})`
                          : 'غير متوفر'}
                      </div>
                    </div>
                    <div className="bg-slate-50 rounded-lg p-2.5">
                      <div className="text-slate-500">المعدل العام</div>
                      <div className="font-bold text-slate-900">
                        {entry.evaluation.overallAveragePct !== null
                          ? `${entry.evaluation.overallAveragePct}%`
                          : 'غير متوفر'}
                      </div>
                    </div>
                    <div className="bg-slate-50 rounded-lg p-2.5">
                      <div className="text-slate-500">التقييمات الإلزامية</div>
                      <div className="font-bold text-slate-900">
                        {entry.evaluation.completedMandatoryAssessmentsCount}/{entry.evaluation.mandatoryAssessmentsCount}
                      </div>
                    </div>
                    <div className="bg-slate-50 rounded-lg p-2.5">
                      <div className="text-slate-500">المواد الأساسية</div>
                      <div className="font-bold text-slate-900">
                        {entry.evaluation.coreSubjectsPassedCount}/{entry.evaluation.coreSubjectsTotalCount}
                      </div>
                    </div>
                  </div>

                  {entry.evaluation.subjects.length > 0 && (
                    <div className="text-xs divide-y divide-slate-100 border border-slate-100 rounded-lg">
                      {entry.evaluation.subjects.map((sub) => (
                        <div
                          key={sub.subjectId}
                          className="px-3 py-2 flex items-center justify-between gap-2 tabular-nums"
                        >
                          <div>
                            <span className="font-semibold text-slate-800">{sub.title}</span>
                            {sub.isCore && <span className="mr-1.5 text-[10px] text-teal-700 font-semibold">· أساسية</span>}
                          </div>
                          <div className="text-slate-600">
                            دروس {sub.completedLessonsCount}/{sub.publishedLessonsCount} · الدرجة:{' '}
                            <strong>{sub.scorePct !== null ? `${sub.scorePct}%` : 'غير متوفر'}</strong>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {(entry.evaluation.missingRequirements.length > 0 ||
                    entry.evaluation.failedRequirements.length > 0) && (
                    <ul className="list-disc pr-4 text-xs text-rose-700 space-y-1">
                      {[...entry.evaluation.missingRequirements, ...entry.evaluation.failedRequirements].map(
                        (msg, i) => (
                          <li key={i}>{msg}</li>
                        )
                      )}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Revoke Certificate Modal */}
      {revokeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-rose-800">تأكيد إلغاء الشهادة</h3>
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              سيتم تغيير حالة الشهادة رقم <strong className="font-mono-tabular">{revokeTarget.certificateNumber}</strong>{' '}
              الخاصة بالطالب <strong>{revokeTarget.printedArabicName}</strong> إلى <strong>ملغاة</strong> في صفحة التحقق العامة ولن يُعاد استخدام رقمها أبداً.
            </p>
            <form onSubmit={handleRevokeCertificate} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  سبب الإلغاء الرسمي (إلزامي)
                </label>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  placeholder="اذكر سبب إلغاء الشهادة بوضوح..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRevokeTarget(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  تراجع
                </button>
                <button
                  type="submit"
                  disabled={revoking}
                  className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {revoking ? 'جارٍ الإلغاء...' : 'تأكيد الإلغاء'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Universal Authenticated PDF Canvas Preview Modal */}
      {previewPdf && (
        <CertificatePdfPreviewModal
          certificateId={previewPdf.id}
          certificateNumber={previewPdf.certificateNumber}
          title={previewPdf.title}
          onClose={() => setPreviewPdf(null)}
        />
      )}
    </div>
  );
};
