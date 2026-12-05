import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileCheck2,
  Info,
  Lock,
  RefreshCw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, downloadProtectedAsset } from '../lib/api';
import { CertificatePdfPreviewModal } from './CertificatePdfPreviewModal';
import type {
  AcademicCertificateEntryItem,
  StudentCertificatesPayload,
} from '../types';

interface StudentCertificatesViewProps {
  syncVersion?: number;
  onOpenVerification?: (code: string) => void;
}

function formatArabicDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('ar-SA', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return iso;
  }
}

export const StudentCertificatesView: React.FC<StudentCertificatesViewProps> = ({
  syncVersion = 0,
  onOpenVerification,
}) => {
  const [data, setData] = useState<StudentCertificatesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Expanded academic years (default: first/current year expanded)
  const [expandedYears, setExpandedYears] = useState<Record<string, boolean>>({});

  // Name confirmation form state
  const [arabicNameInput, setArabicNameInput] = useState('');
  const [englishNameInput, setEnglishNameInput] = useState('');
  const [confirmAck, setConfirmAck] = useState(false);
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  // Post-confirmation correction request drawer
  const [correctionModalOpen, setCorrectionModalOpen] = useState(false);
  const [reqArabic, setReqArabic] = useState('');
  const [reqEnglish, setReqEnglish] = useState('');
  const [reqReason, setReqReason] = useState('');

  // PDF Preview Modal state
  const [previewCert, setPreviewCert] = useState<{
    id: number;
    title: string;
    certificateNumber: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const payload = await apiFetch<StudentCertificatesPayload>('/api/certificates/my');
      setData(payload);
      setArabicNameInput(payload.nameConfirmation.arabicFullName || payload.displayName || '');
      setEnglishNameInput(payload.nameConfirmation.englishFullName || '');
      setExpandedYears((prev) => {
        if (Object.keys(prev).length > 0) return prev;
        const next: Record<string, boolean> = {};
        if (payload.academicYears[0]) {
          next[payload.academicYears[0].academicYear] = true;
        }
        return next;
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الشهادات.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, syncVersion]);

  const handleSaveOrConfirmName = async (action: 'save' | 'confirm') => {
    setNameError(null);
    setFeedback(null);
    if (action === 'confirm' && !confirmAck) {
      setNameError('يرجى تفعيل إقرار صحة الاسم الكامل بالعربية والإنجليزية قبل الاعتماد النهائي.');
      return;
    }
    setNameSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/certificates/my/name-confirmation', {
        method: 'POST',
        body: JSON.stringify({
          action,
          arabicFullName: arabicNameInput,
          englishFullName: englishNameInput,
        }),
      });
      setFeedback(res.message);
      setConfirmAck(false);
      await loadData();
    } catch (err: unknown) {
      setNameError(err instanceof Error ? err.message : 'تعذر حفظ الاسم.');
    } finally {
      setNameSaving(false);
    }
  };

  const handleSubmitCorrectionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setNameError(null);
    setFeedback(null);
    setNameSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/certificates/my/name-confirmation', {
        method: 'POST',
        body: JSON.stringify({
          action: 'request_correction',
          arabicFullName: reqArabic,
          englishFullName: reqEnglish,
          correctionReason: reqReason,
        }),
      });
      setFeedback(res.message);
      setCorrectionModalOpen(false);
      setReqReason('');
      await loadData();
    } catch (err: unknown) {
      setNameError(err instanceof Error ? err.message : 'تعذر إرسال طلب التصحيح.');
    } finally {
      setNameSaving(false);
    }
  };

  const handlePreviewPdf = (entry: AcademicCertificateEntryItem) => {
    if (!entry.certificate) return;
    setPreviewCert({
      id: entry.certificate.id,
      title: `${entry.titleAr} — ${entry.certificate.academicYear}`,
      certificateNumber: entry.certificate.certificateNumber,
    });
  };

  const handleDownloadPdf = async (entry: AcademicCertificateEntryItem) => {
    if (!entry.certificate) return;
    setError(null);
    try {
      await downloadProtectedAsset(
        `/api/certificates/${entry.certificate.id}/pdf?download=1`,
        `${entry.certificate.certificateNumber}.pdf`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل ملف PDF للشهادة.');
    }
  };

  const buildFullVerifyUrl = (verificationPath: string) => {
    if (typeof window === 'undefined') return verificationPath;
    return `${window.location.origin}${verificationPath}`;
  };

  const handleCopyVerifyLink = async (entry: AcademicCertificateEntryItem) => {
    if (!entry.certificate) return;
    const url = buildFullVerifyUrl(entry.certificate.verificationPath);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(entry.certificate.certificateNumber);
      setFeedback(`تم نسخ رابط التحقق الرسمي للشهادة (${entry.certificate.certificateNumber}).`);
      setTimeout(() => setCopiedCode(null), 2500);
    } catch {
      setFeedback(`رابط التحقق: ${url}`);
    }
  };

  const handleShareCertificate = async (entry: AcademicCertificateEntryItem) => {
    if (!entry.certificate) return;
    const url = buildFullVerifyUrl(entry.certificate.verificationPath);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${entry.titleAr} — منصة فَهيم`,
          text: `شهادة رقمية موثّقة من منصة فَهيم التعليمية برقم ${entry.certificate.certificateNumber}`,
          url,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyVerifyLink(entry);
  };

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3" dir="rtl">
        <RefreshCw className="w-6 h-6 text-teal-700 animate-spin mx-auto" />
        <p className="text-sm text-slate-600 font-medium">جارٍ تحميل سجل شهاداتك الأكاديمية...</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-3" dir="rtl">
        <AlertCircle className="w-7 h-7 text-rose-600 mx-auto" />
        <p className="text-sm font-semibold text-rose-800">{error || 'تعذر تحميل صفحة شهاداتي.'}</p>
        <button
          type="button"
          onClick={() => void loadData()}
          className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const nc = data.nameConfirmation;
  const totalIssuedCount = data.academicYears.reduce(
    (acc, y) => acc + y.entries.filter((e) => e.certificate?.status === 'issued').length,
    0
  );

  return (
    <div className="space-y-6" dir="rtl" data-testid="student-certificates-view">
      {/* Page Header */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-teal-700 text-white flex items-center justify-center shrink-0">
            <Award className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-900">شهاداتي الأكاديمية</h1>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              الشهادات الفصلية والسنوية الصادرة من منصة فَهيم التعليمية بناءً على سجلك الدراسي الفعلي واعتماد الإدارة.
            </p>
            <div className="text-xs text-slate-500 mt-2 tabular-nums">
              رقم الطالب: <span className="font-mono-tabular font-semibold text-slate-700">{data.studentCode}</span>
              {' · '}
              الصف: <span className="font-semibold text-slate-700">{data.gradeName}</span>
              {' · '}
              الشهادات الصادرة: <span className="font-semibold text-teal-800">{totalIssuedCount}</span>
              {' · '}
              سياسة الاعتماد: <span className="font-mono-tabular">v{data.activePolicy.version}</span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث السجل</span>
        </button>
      </section>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-start gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          <span>{feedback}</span>
        </div>
      )}

      {/* SECTION 1: Bilingual Student Name Confirmation */}
      <section
        className={`bg-white border rounded-2xl p-6 space-y-4 ${
          nc.isConfirmed ? 'border-emerald-200' : 'border-amber-300'
        }`}
        data-testid="student-name-confirmation-card"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                nc.isConfirmed
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border border-amber-200'
              }`}
            >
              {nc.isConfirmed ? <Lock className="w-5 h-5" /> : <Edit3 className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                تأكيد الاسم الرسمي للشهادات (بالعربية والإنجليزية)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                {nc.isConfirmed
                  ? 'تم اعتماد اسمك الرسمي بنجاح وسيُطبع بدقة على جميع شهاداتك المستقبلية.'
                  : 'قبل إصدار أول شهادة لك، يرجى مراجعة اسمك الكامل باللغتين العربية والإنجليزية بدقة ثم اعتماده نهائياً. يُسمح بتصحيح واحد فقط قبل الاعتماد.'}
              </p>
            </div>
          </div>

          <div className="text-xs font-semibold">
            {nc.isConfirmed ? (
              <span className="text-emerald-700 flex items-center gap-1.5" data-testid="name-confirmed-badge">
                <CheckCircle2 className="w-4 h-4" />
                <span>الاسم معتمد ومقفل</span>
              </span>
            ) : (
              <span className="text-amber-800 flex items-center gap-1.5" data-testid="name-unconfirmed-badge">
                <Clock className="w-4 h-4" />
                <span>
                  بانتظار الاعتماد · فرص التعديل المتبقية: {nc.remainingPreConfirmCorrections}
                </span>
              </span>
            )}
          </div>
        </div>

        {nameError && (
          <div
            role="alert"
            data-testid="name-confirmation-error"
            className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{nameError}</span>
          </div>
        )}

        {nc.isConfirmed ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 border border-slate-200/80 rounded-xl p-4">
              <div>
                <div className="text-[11px] font-semibold text-slate-500">الاسم الكامل باللغة العربية</div>
                <div className="text-base font-bold text-slate-900 mt-1" data-testid="confirmed-arabic-name">
                  {nc.arabicFullName}
                </div>
              </div>
              <div dir="ltr" className="text-left">
                <div className="text-[11px] font-semibold text-slate-500">Full Name in English</div>
                <div className="text-base font-bold text-slate-900 mt-1 font-mono-tabular" data-testid="confirmed-english-name">
                  {nc.englishFullName}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
              <span>
                تاريخ الاعتماد: <strong className="text-slate-700">{formatArabicDate(nc.confirmedAt)}</strong>
                {' · '}
                التعديل المباشر غير متاح بعد الاعتماد حفاظاً على مصداقية الشهادات.
              </span>

              {nc.correctionRequestStatus === 'pending' ? (
                <span className="text-amber-800 font-semibold flex items-center gap-1.5" data-testid="correction-pending-status">
                  <Clock className="w-3.5 h-3.5" />
                  <span>طلب تصحيح الاسم قيد مراجعة مسؤول المنصة</span>
                </span>
              ) : (
                <button
                  type="button"
                  data-testid="request-name-correction-btn"
                  onClick={() => {
                    setReqArabic(nc.arabicFullName);
                    setReqEnglish(nc.englishFullName);
                    setReqReason('');
                    setNameError(null);
                    setCorrectionModalOpen(true);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                >
                  طلب تصحيح الاسم عبر الإدارة
                </button>
              )}
            </div>

            {nc.correctionRequestStatus === 'approved' && nc.correctionReviewNote && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                آخر طلب تصحيح: <strong>تمت الموافقة</strong> — {nc.correctionReviewNote}
              </div>
            )}
            {nc.correctionRequestStatus === 'rejected' && nc.correctionReviewNote && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
                آخر طلب تصحيح: <strong>مرفوض</strong> — {nc.correctionReviewNote}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="cert-arabic-name"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  الاسم الكامل باللغة العربية (كما سيظهر في الشهادة)
                </label>
                <input
                  id="cert-arabic-name"
                  data-testid="cert-arabic-name-input"
                  type="text"
                  value={arabicNameInput}
                  onChange={(e) => setArabicNameInput(e.target.value)}
                  placeholder="مثال: سارة عبدالله محمد الحربي"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                />
              </div>

              <div>
                <label
                  htmlFor="cert-english-name"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  الاسم الكامل باللغة الإنجليزية (Full Name in English)
                </label>
                <input
                  id="cert-english-name"
                  data-testid="cert-english-name-input"
                  type="text"
                  dir="ltr"
                  value={englishNameInput}
                  onChange={(e) => setEnglishNameInput(e.target.value)}
                  placeholder="Example: Sarah Abdullah Alharbi"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm text-slate-900 text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                data-testid="cert-name-confirm-checkbox"
                checked={confirmAck}
                onChange={(e) => setConfirmAck(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>
                أقر بأن اسمي الكامل باللغتين العربية والإنجليزية أعلاه مطابق تماماً لبياناتي الرسمية، وأتفهم أن التعديل بعد الاعتماد النهائي يتطلب موافقة مسؤول المنصة ولا يغير الشهادات الصادرة سابقاً.
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={nameSaving}
                data-testid="save-cert-name-btn"
                onClick={() => void handleSaveOrConfirmName('save')}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {nc.exists ? 'حفظ التعديل (الفرصة المتاحة)' : 'حفظ المسودة'}
              </button>
              <button
                type="button"
                disabled={nameSaving}
                data-testid="confirm-cert-name-btn"
                onClick={() => void handleSaveOrConfirmName('confirm')}
                className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{nameSaving ? 'جارٍ الاعتماد...' : 'اعتماد الاسم نهائياً'}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* SECTION 2: Academic Years -> 3 Independent Certificates Each */}
      <section className="space-y-4" aria-label="الشهادات حسب العام الدراسي">
        {data.academicYears.map((yearBlock) => {
          const isOpen = Boolean(expandedYears[yearBlock.academicYear]);
          const issuedInYear = yearBlock.entries.filter(
            (e) => e.certificate?.status === 'issued'
          ).length;

          return (
            <div
              key={yearBlock.academicYear}
              data-testid={`academic-year-group-${yearBlock.academicYear}`}
              className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
            >
              <button
                type="button"
                onClick={() =>
                  setExpandedYears((prev) => ({
                    ...prev,
                    [yearBlock.academicYear]: !prev[yearBlock.academicYear],
                  }))
                }
                className="w-full px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors cursor-pointer text-right"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200/80 text-teal-800 flex items-center justify-center font-bold text-xs shrink-0 font-mono-tabular">
                    {yearBlock.academicYear.slice(0, 4)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-base font-bold text-slate-900">
                      العام الدراسي {yearBlock.academicYear}
                      {yearBlock.isCurrentYear && (
                        <span className="mr-2 text-xs font-semibold text-teal-700">
                          · العام الحالي
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {yearBlock.gradeName} · {issuedInYear} من 3 شهادات صادرة
                    </div>
                  </div>
                </div>

                {isOpen ? (
                  <ChevronUp className="w-5 h-5 text-slate-400 shrink-0" />
                ) : (
                  <ChevronDown className="w-5 h-5 text-slate-400 shrink-0" />
                )}
              </button>

              {isOpen && (
                <div className="border-t border-slate-100 divide-y divide-slate-100">
                  {yearBlock.entries.map((entry) => {
                    const cert = entry.certificate;
                    const ev = entry.evaluation;
                    const isIssued = cert?.status === 'issued';
                    const isRevoked = cert?.status === 'revoked';

                    return (
                      <article
                        key={entry.certificateType}
                        data-testid={`cert-entry-${yearBlock.academicYear}-${entry.certificateType}`}
                        className="p-6 space-y-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <FileCheck2
                                className={`w-4 h-4 shrink-0 ${
                                  isIssued
                                    ? 'text-emerald-700'
                                    : isRevoked
                                      ? 'text-rose-600'
                                      : 'text-slate-400'
                                }`}
                              />
                              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                                {entry.titleAr}
                              </h3>
                            </div>
                            <div className="text-xs text-slate-500" dir="ltr">
                              {entry.titleEn}
                            </div>
                          </div>

                          {/* Actual Issuance / Eligibility Status (Never Fake Previews!) */}
                          <div className="text-xs font-bold shrink-0">
                            {isIssued ? (
                              <span className="text-emerald-700 flex items-center gap-1.5">
                                <ShieldCheck className="w-4 h-4" />
                                <span>صادرة وموثّقة</span>
                              </span>
                            ) : isRevoked ? (
                              <span className="text-rose-700 flex items-center gap-1.5">
                                <XCircle className="w-4 h-4" />
                                <span>ملغاة من الإدارة</span>
                              </span>
                            ) : ev.status === 'eligible' ? (
                              <span className="text-teal-800 flex items-center gap-1.5">
                                <CheckCircle2 className="w-4 h-4" />
                                <span>مؤهل للإصدار — بانتظار اعتماد الإدارة</span>
                              </span>
                            ) : ev.status === 'pending_completion' ? (
                              <span className="text-amber-800 flex items-center gap-1.5">
                                <Clock className="w-4 h-4" />
                                <span>قيد استكمال المتطلبات</span>
                              </span>
                            ) : (
                              <span className="text-rose-700 flex items-center gap-1.5">
                                <ShieldAlert className="w-4 h-4" />
                                <span>غير مستوفٍ للحد الأدنى حالياً</span>
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Issued Certificate Details & Actions */}
                        {isIssued && cert && (
                          <div className="bg-[#F8FAFC] border border-emerald-200/80 rounded-xl p-4 space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
                              <div>
                                <div className="text-slate-500">رقم الشهادة الفريد</div>
                                <div className="font-mono-tabular font-bold text-slate-900 mt-0.5">
                                  {cert.certificateNumber}
                                </div>
                              </div>
                              <div>
                                <div className="text-slate-500">الاسم المطبوع</div>
                                <div className="font-bold text-slate-900 mt-0.5">
                                  {cert.printedArabicName}
                                </div>
                                <div className="text-[11px] text-slate-500" dir="ltr">
                                  {cert.printedEnglishName}
                                </div>
                              </div>
                              <div>
                                <div className="text-slate-500">المعدل العام / الإنجاز</div>
                                <div className="font-bold text-teal-800 mt-0.5">
                                  {cert.overallAveragePct}% · إتمام {cert.lessonCompletionPct}%
                                </div>
                              </div>
                              <div>
                                <div className="text-slate-500">تاريخ الإصدار</div>
                                <div className="font-bold text-slate-900 mt-0.5">
                                  {formatArabicDate(cert.issuedAt)}
                                </div>
                                <div className="text-[11px] text-slate-400 font-mono-tabular">
                                  {cert.templateVersion} · Policy v{cert.policyVersion}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200/80">
                              <button
                                type="button"
                                data-testid={`preview-cert-btn-${cert.id}`}
                                onClick={() => handlePreviewPdf(entry)}
                                className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>معاينة الشهادة (PDF)</span>
                              </button>
                              <button
                                type="button"
                                data-testid={`download-cert-btn-${cert.id}`}
                                onClick={() => void handleDownloadPdf(entry)}
                                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>تحميل PDF</span>
                              </button>
                              <button
                                type="button"
                                data-testid={`copy-verify-btn-${cert.id}`}
                                onClick={() => void handleCopyVerifyLink(entry)}
                                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                <span>
                                  {copiedCode === cert.certificateNumber
                                    ? 'تم النسخ'
                                    : 'نسخ رابط التحقق'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleShareCertificate(entry)}
                                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                              >
                                <Share2 className="w-3.5 h-3.5" />
                                <span>مشاركة</span>
                              </button>
                              {onOpenVerification && (
                                <button
                                  type="button"
                                  data-testid={`open-verify-btn-${cert.id}`}
                                  onClick={() => onOpenVerification(cert.certificateNumber)}
                                  className="px-3 py-2 rounded-xl text-teal-800 hover:bg-teal-50 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  <span>صفحة التحقق</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Revoked Certificate Details */}
                        {isRevoked && cert && (
                          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1.5">
                            <div className="font-bold">
                              تم إلغاء الشهادة رقم ({cert.certificateNumber}) بتاريخ {formatArabicDate(cert.revokedAt)}
                            </div>
                            <div>سبب الإلغاء: {cert.revocationReason || 'غير محدد'}</div>
                          </div>
                        )}

                        {/* Unissued Certificate: Real Progress + Requirements (Never Fake Previews!) */}
                        {!cert && (
                          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 space-y-3">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                              <div>
                                <div className="text-slate-500">إتمام الدروس</div>
                                <div className="font-bold text-slate-900 mt-0.5">
                                  {ev.lessonCompletionPct !== null
                                    ? `${ev.lessonCompletionPct}% (${ev.completedLessons}/${ev.totalPublishedLessons})`
                                    : 'غير متوفر بعد'}
                                </div>
                              </div>
                              <div>
                                <div className="text-slate-500">المعدل العام</div>
                                <div className="font-bold text-slate-900 mt-0.5">
                                  {ev.overallAveragePct !== null
                                    ? `${ev.overallAveragePct}%`
                                    : 'غير متوفر بعد'}
                                </div>
                              </div>
                              <div>
                                <div className="text-slate-500">التقييمات الإلزامية</div>
                                <div className="font-bold text-slate-900 mt-0.5">
                                  {ev.mandatoryAssessmentsCount > 0
                                    ? `${ev.completedMandatoryAssessmentsCount}/${ev.mandatoryAssessmentsCount}`
                                    : 'لا توجد بعد'}
                                </div>
                              </div>
                              <div>
                                <div className="text-slate-500">المواد الأساسية المجتازة</div>
                                <div className="font-bold text-slate-900 mt-0.5">
                                  {ev.coreSubjectsTotalCount > 0
                                    ? `${ev.coreSubjectsPassedCount}/${ev.coreSubjectsTotalCount}`
                                    : 'غير متوفر بعد'}
                                </div>
                              </div>
                            </div>

                            {ev.status === 'eligible' ? (
                              <div className="text-xs text-teal-900 bg-teal-50/70 border border-teal-200 rounded-lg p-3">
                                {nc.isConfirmed
                                  ? 'أنت مستوفٍ لجميع المتطلبات الأكاديمية! ستظهر شهادتك هنا فور مراجعتها واعتمادها من مسؤول المنصة.'
                                  : 'أنت مستوفٍ للمتطلبات الأكاديمية. يرجى اعتماد اسمك الرسمي أعلاه حتى تتمكن الإدارة من إصدار شهادتك.'}
                              </div>
                            ) : (
                              <div className="space-y-1.5 pt-2 border-t border-slate-200/70">
                                <div className="text-[11px] font-bold text-slate-700">
                                  المتطلبات المتبقية أو غير المستوفاة:
                                </div>
                                <ul className="space-y-1 text-xs text-slate-600 list-disc pr-4">
                                  {[...ev.missingRequirements, ...ev.failedRequirements].map(
                                    (msg, idx) => (
                                      <li key={idx}>{msg}</li>
                                    )
                                  )}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Official Platform Verification vs Government Accreditation Notice */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 flex items-start gap-3 text-xs text-slate-600 leading-relaxed">
        <Info className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-bold text-slate-900">{data.notices.platformVerificationAr}</div>
          <div className="text-slate-600">{data.notices.governmentAccreditationAr}</div>
        </div>
      </section>

      {/* Post-Confirmation Name Correction Request Modal */}
      {correctionModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                طلب تصحيح الاسم الرسمي للشهادات
              </h3>
              <button
                type="button"
                onClick={() => setCorrectionModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              تتم مراجعة طلبات تصحيح الاسم بعد الاعتماد من قِبل مسؤول المنصة. عند الموافقة يُستخدم الاسم المصحح في الشهادات المستقبلية فقط مع الاحتفاظ بالاسم المطبوع على الشهادات الصادرة سابقاً.
            </p>
            <form onSubmit={handleSubmitCorrectionRequest} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  الاسم الصحيح باللغة العربية
                </label>
                <input
                  type="text"
                  required
                  value={reqArabic}
                  onChange={(e) => setReqArabic(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  الاسم الصحيح باللغة الإنجليزية
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={reqEnglish}
                  onChange={(e) => setReqEnglish(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm text-left"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  سبب طلب التصحيح
                </label>
                <textarea
                  required
                  rows={3}
                  value={reqReason}
                  onChange={(e) => setReqReason(e.target.value)}
                  placeholder="اذكر سبب التصحيح الإملائي أو المطابقة مع الهوية..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCorrectionModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={nameSaving}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {nameSaving ? 'جارٍ الإرسال...' : 'إرسال الطلب للإدارة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Universal Authenticated In-App PDF Canvas Preview Modal */}
      {previewCert && (
        <CertificatePdfPreviewModal
          certificateId={previewCert.id}
          certificateNumber={previewCert.certificateNumber}
          title={previewCert.title}
          onClose={() => setPreviewCert(null)}
        />
      )}
    </div>
  );
};
