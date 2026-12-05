import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Ban,
  Building2,
  CheckCircle2,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { PublicCertificateVerificationResponse } from '../types';
import { BrandLogo } from './BrandLogo';

interface VerifyCertificateScreenProps {
  initialCode?: string | null;
  backLabel?: string;
  onBackHome: () => void;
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

export const VerifyCertificateScreen: React.FC<VerifyCertificateScreenProps> = ({
  initialCode,
  backLabel = 'العودة إلى الرئيسية',
  onBackHome,
}) => {
  const [certCode, setCertCode] = useState(initialCode || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicCertificateVerificationResponse | null>(null);

  const runVerify = async (codeToCheck: string) => {
    const trimmed = codeToCheck.trim();
    if (!trimmed) return;
    setError(null);
    setResult(null);
    setLoading(true);
    try {
      const res = await apiFetch<PublicCertificateVerificationResponse>(
        `/api/certificates/public/verify/${encodeURIComponent(trimmed)}`
      );
      setResult(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر التحقق من رقم الشهادة حالياً.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCode && initialCode.trim()) {
      setCertCode(initialCode.trim());
      void runVerify(initialCode.trim());
    }
  }, [initialCode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runVerify(certCode);
  };

  const cert = result?.certificate ?? null;

  return (
    <div
      className="min-h-screen bg-[#F6F8FB] text-slate-900 flex flex-col"
      dir="rtl"
      data-testid="verify-cert-screen"
    >
      {/* Top Bar */}
      <header className="w-full max-w-6xl mx-auto px-6 sm:px-10 h-16 flex items-center justify-between gap-6">
        <button
          type="button"
          onClick={onBackHome}
          className="flex items-center gap-3 text-slate-900 font-bold text-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          <BrandLogo size="md" />
          <span>فَهيم | FAHEEM AI</span>
        </button>

        <button
          type="button"
          onClick={onBackHome}
          data-testid="back-to-home-button"
          className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>{backLabel}</span>
        </button>
      </header>

      {/* Main Verification Card */}
      <main className="flex-1 flex items-center justify-center px-6 py-8 sm:py-10">
        <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-3xl p-7 sm:p-10 space-y-6">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <Award className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                التحقق الرقمي من شهادات منصة فَهيم
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                أدخل رقم الشهادة الفريد أو امسح رمز QR للتأكد من صحة الشهادة الصادرة من سجلات المنصة
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="verify-cert-code"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                رقم الشهادة الفريد
              </label>
              <div className="flex gap-2">
                <input
                  id="verify-cert-code"
                  data-testid="verify-cert-input"
                  type="text"
                  required
                  dir="ltr"
                  value={certCode}
                  onChange={(e) => setCertCode(e.target.value)}
                  placeholder="FHM-2026-S1-000001-XXXX"
                  className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm text-left font-mono-tabular focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                />
                <button
                  type="submit"
                  data-testid="verify-cert-submit"
                  disabled={loading}
                  className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  <Search className="w-4 h-4" />
                  <span>{loading ? 'جارٍ التحقق...' : 'تحقق الآن'}</span>
                </button>
              </div>
            </div>
          </form>

          {/* VALID CERTIFICATE */}
          {result?.status === 'valid' && cert && (
            <div
              data-testid="verify-result-valid"
              className="p-6 rounded-2xl bg-[#ECFDF5] border border-emerald-200 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-emerald-200/80">
                <div className="flex items-center gap-2 text-emerald-800 font-bold text-base">
                  <CheckCircle2 className="w-5 h-5" />
                  <span>شهادة صالحة وموثّقة عبر منصة فَهيم</span>
                </div>
                <span className="text-xs font-mono-tabular font-bold text-emerald-900">
                  {cert.certificateNumber}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs tabular-nums">
                <div>
                  <div className="text-slate-500">اسم الطالب (بالعربية)</div>
                  <div className="text-base font-bold text-slate-900 mt-0.5">
                    {cert.printedArabicName}
                  </div>
                </div>
                {cert.printedEnglishName && (
                  <div dir="ltr" className="text-left">
                    <div className="text-slate-500">Student Full Name</div>
                    <div className="text-base font-bold text-slate-900 mt-0.5 font-mono-tabular">
                      {cert.printedEnglishName}
                    </div>
                  </div>
                )}
                <div>
                  <div className="text-slate-500">نوع الشهادة</div>
                  <div className="font-bold text-slate-900 mt-0.5">{cert.titleAr}</div>
                  <div className="text-[11px] text-slate-500" dir="ltr">
                    {cert.titleEn}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">الصف والعام الدراسي</div>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {cert.gradeName} · {cert.academicYear}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono-tabular">
                    رقم الطالب: {cert.studentCode}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">المعدل العام</div>
                  <div className="font-bold text-teal-800 text-sm mt-0.5">
                    {cert.overallAveragePct}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">تاريخ الإصدار والإصدار المرجعي</div>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {formatArabicDate(cert.issuedAt)}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono-tabular">
                    {cert.templateVersion} · Policy v{cert.policyVersion}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* REVOKED CERTIFICATE */}
          {result?.status === 'revoked' && cert && (
            <div
              data-testid="verify-result-revoked"
              className="p-6 rounded-2xl bg-rose-50 border border-rose-200 space-y-3"
            >
              <div className="flex items-center gap-2 text-rose-800 font-bold text-base">
                <Ban className="w-5 h-5" />
                <span>شهادة ملغاة وغير سارية المفعول</span>
              </div>
              <div className="text-xs text-slate-800 space-y-1.5">
                <div>
                  رقم الشهادة: <strong className="font-mono-tabular">{cert.certificateNumber}</strong>
                </div>
                <div>
                  الطالب: <strong>{cert.printedArabicName}</strong>
                  {cert.printedEnglishName ? ` (${cert.printedEnglishName})` : ''}
                </div>
                <div>
                  نوع الشهادة: <strong>{cert.titleAr}</strong> — العام الدراسي {cert.academicYear}
                </div>
                <div>
                  تاريخ الإلغاء: <strong>{formatArabicDate(cert.revokedAt)}</strong>
                </div>
                <div className="p-3 rounded-xl bg-white border border-rose-200 text-rose-900 font-medium">
                  سبب الإلغاء المسجل: {cert.revocationReason}
                </div>
              </div>
            </div>
          )}

          {/* NOT FOUND */}
          {result?.status === 'not_found' && (
            <div
              data-testid="verify-result-not-found"
              className="p-5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 space-y-1.5"
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                <ShieldAlert className="w-5 h-5 text-amber-700" />
                <span>لم يتم العثور على شهادة بهذا الرقم</span>
              </div>
              <p className="text-xs text-amber-900 leading-relaxed">
                الرقم المدخل غير مسجل في سجلات منصة فَهيم التعليمية. يرجى التأكد من كتابة الرقم كاملاً بشكل صحيح أو مسح رمز QR المطبوع على الشهادة.
              </p>
            </div>
          )}

          {/* Explicit Distinction: Platform Verification vs Ministry of Education Accreditation */}
          <section
            data-testid="accreditation-distinction-box"
            className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-slate-100 text-xs"
          >
            <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-teal-900">
                <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                <span>التحقق الرقمي عبر منصة فَهيم</span>
              </div>
              <p className="text-slate-600 leading-relaxed">
                {result?.platformVerification.labelAr ||
                  'تُثبت هذه الصفحة صحة صدور الشهادة الرقمية من سجلات منصة فَهيم التعليمية (FAHEEM AI) فقط.'}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200/80 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-amber-950">
                <Building2 className="w-4 h-4 text-amber-700 shrink-0" />
                <span>الاعتماد الرسمي من وزارة التعليم: غير متاح حالياً</span>
              </div>
              <p className="text-amber-900 leading-relaxed">
                {result?.governmentAccreditation.labelAr ||
                  'تنويه رسمي: التحقق الرقمي خاص بمنصة فَهيم التعليمية (FAHEEM AI) فقط. الاعتماد الرسمي من وزارة التعليم غير متاح حالياً.'}
              </p>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
