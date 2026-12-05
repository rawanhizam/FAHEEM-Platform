import React, { useCallback, useEffect, useState } from 'react';
import {
  Sliders,
  Server,
  Mail,
  Save,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Send,
  UserCog,
  Download,
  ShieldCheck,
  Database,
} from 'lucide-react';
import { ApiError, apiFetch } from '../lib/api';
import type {
  AuthUser,
  PlatformSettingsPayload,
  PlatformSettingsValues,
  ThemeMode,
} from '../types';
import { SettingsView } from './SettingsView';

interface AdminSystemSettingsViewProps {
  user: AuthUser;
  themeMode: ThemeMode;
  notificationsEnabled: boolean;
  productionUrl?: string;
  onChangeThemeMode: (mode: ThemeMode) => Promise<void>;
  onToggleNotifications: (enabled: boolean) => Promise<void>;
  onReplayOnboarding: () => void;
  onRequestLogout: () => Promise<void> | void;
  onDataChanged?: () => Promise<void> | void;
}

export const AdminSystemSettingsView: React.FC<AdminSystemSettingsViewProps> = ({
  user,
  themeMode,
  notificationsEnabled,
  productionUrl,
  onChangeThemeMode,
  onToggleNotifications,
  onReplayOnboarding,
  onRequestLogout,
  onDataChanged,
}) => {
  const [activeTab, setActiveTab] = useState<'platform' | 'integrations' | 'personal'>('platform');
  const [payload, setPayload] = useState<PlatformSettingsPayload | null>(null);
  const [form, setForm] = useState<PlatformSettingsValues | null>(null);
  const [version, setVersion] = useState<number>(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Email delivery test
  const [testEmailTo, setTestEmailTo] = useState(user.email || '');
  const [testingEmail, setTestingEmail] = useState(false);
  const [emailTestResult, setEmailTestResult] = useState<{ ok: boolean; message: string } | null>(
    null
  );

  // Backup snapshot & dry-run verification
  const [backupBusy, setBackupBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [lastBackupSnapshot, setLastBackupSnapshot] = useState<{
    checksumSha256: string;
    exportedAt: string;
    totalRows: number;
    tableCounts: Record<string, number>;
    raw: Record<string, unknown>;
  } | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{ ok: boolean; message: string } | null>(
    null
  );

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<PlatformSettingsPayload>('/api/admin/settings');
      setPayload(res);
      setForm(res.settings);
      setVersion(res.version);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل إعدادات النظام.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{
        settings: PlatformSettingsValues;
        version: number;
        message?: string;
      }>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          settings: form,
          expectedVersion: version,
        }),
      });
      setForm(res.settings);
      setVersion(res.version);
      setSuccessMsg(res.message || 'تم حفظ إعدادات النظام بنجاح.');
      await onDataChanged?.();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        setError(err.message);
        await loadSettings();
      } else {
        setError(err instanceof Error ? err.message : 'تعذر حفظ إعدادات النظام.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestingEmail(true);
    setEmailTestResult(null);
    try {
      const res = await apiFetch<{ sent?: boolean; message?: string }>('/api/auth/admin/test-email', {
        method: 'POST',
        body: JSON.stringify({ to: testEmailTo }),
      });
      setEmailTestResult({
        ok: true,
        message: res.message || 'تم إرسال رسالة الاختبار بنجاح.',
      });
    } catch (err: unknown) {
      setEmailTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'تعذر إرسال رسالة الاختبار.',
      });
    } finally {
      setTestingEmail(false);
    }
  };

  const handleExportBackupSnapshot = async () => {
    setBackupBusy(true);
    setBackupFeedback(null);
    try {
      const res = await apiFetch<{
        snapshot: Record<string, unknown> & {
          sha256: string;
          generatedAt: string;
          counts: Record<string, number>;
        };
      }>('/api/admin/backup/snapshot', { timeoutMs: 60_000 });
      const snap = res.snapshot;
      const totalRows = Object.values(snap.counts || {}).reduce(
        (acc, n) => acc + (typeof n === 'number' ? n : 0),
        0
      );
      setLastBackupSnapshot({
        checksumSha256: snap.sha256,
        exportedAt: snap.generatedAt,
        totalRows,
        tableCounts: snap.counts || {},
        raw: snap,
      });

      const blob = new Blob([JSON.stringify(snap, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `faheem-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);

      setBackupFeedback({
        ok: true,
        message: `تم تصدير نسخة احتياطية منطقية موقّعة (${totalRows} سجل بدون كلمات مرور). بصمة SHA-256: ${snap.sha256.slice(0, 16)}...`,
      });
    } catch (err: unknown) {
      setBackupFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'تعذر تصدير النسخة الاحتياطية.',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleVerifyBackupSnapshot = async () => {
    if (!lastBackupSnapshot) return;
    setVerifyBusy(true);
    setBackupFeedback(null);
    try {
      const res = await apiFetch<{
        valid: boolean;
        checksumMatches: boolean;
        totalRows: number;
        message: string;
      }>('/api/admin/backup/verify', {
        method: 'POST',
        body: JSON.stringify({ snapshot: lastBackupSnapshot.raw }),
      });
      setBackupFeedback({
        ok: Boolean(res.valid),
        message: res.message,
      });
    } catch (err: unknown) {
      setBackupFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'تعذر التحقق من سلامة النسخة الاحتياطية.',
      });
    } finally {
      setVerifyBusy(false);
    }
  };

  const integrations = payload?.integrations;

  return (
    <div className="space-y-5" data-testid="admin-system-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">إعدادات النظام وإدارة التكاملات</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            ضبط السياسات التشغيلية للمنصة، التحقق من حالة التكاملات السحابية، وإدارة تفضيلات حسابك.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSettings()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث الحالة</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('platform')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'platform'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>الإعدادات العامة للمنصة</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('integrations')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'integrations'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Server className="w-3.5 h-3.5" />
          <span>التكاملات والخدمات والبريد</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('personal')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'personal'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <UserCog className="w-3.5 h-3.5" />
          <span>تفضيلات حسابي</span>
        </button>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-800">
          <span className="inline-flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={() => void loadSettings()} className="font-bold underline cursor-pointer">
            إعادة المحاولة
          </button>
        </div>
      )}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-xs text-emerald-800">
          {successMsg}
        </div>
      )}

      {activeTab === 'platform' && form && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">الاسم الرسمي للمنصة</label>
              <input
                type="text"
                required
                value={form.platformName}
                onChange={(e) => setForm({ ...form, platformName: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">العام الدراسي الافتراضي</label>
              <input
                type="text"
                value={form.defaultAcademicYear}
                onChange={(e) => setForm({ ...form, defaultAcademicYear: e.target.value })}
                placeholder="2026-2027"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">بريد الدعم والتواصل</label>
              <input
                type="email"
                value={form.supportEmail}
                onChange={(e) => setForm({ ...form, supportEmail: e.target.value })}
                placeholder="support@faheem.ai"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">هاتف الدعم الفني</label>
              <input
                type="tel"
                value={form.supportPhone}
                onChange={(e) => setForm({ ...form, supportPhone: e.target.value })}
                placeholder="+966 5X XXX XXXX"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">
                فترة المزامنة التلقائية (بالثواني)
              </label>
              <input
                type="number"
                min={10}
                max={300}
                value={form.autoSyncIntervalSeconds}
                onChange={(e) =>
                  setForm({ ...form, autoSyncIntervalSeconds: Number(e.target.value) })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">
                الحصة الافتراضية اليومية لطلبات المساعد الذكي
              </label>
              <input
                type="number"
                min={5}
                max={10000}
                value={form.defaultAiQuotaDaily}
                onChange={(e) =>
                  setForm({ ...form, defaultAiQuotaDaily: Number(e.target.value) })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <label className="flex items-center justify-between gap-4 p-3 rounded-xl border border-slate-200 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-slate-900">السماح بالتسجيل الذاتي لأولياء الأمور</div>
                <div className="text-[11px] text-slate-500">
                  تمكين الزوار الجدد من إنشاء حسابات أولياء أمور مباشرة من الصفحة الرئيسية.
                </div>
              </div>
              <input
                type="checkbox"
                checked={form.allowSelfRegistration}
                onChange={(e) => setForm({ ...form, allowSelfRegistration: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-teal-700"
              />
            </label>

            <label className="flex items-center justify-between gap-4 p-3 rounded-xl border border-slate-200 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  اعتماد المراجعة قبل النشر للطلاب
                </div>
                <div className="text-[11px] text-slate-500">
                  تبقى جميع المواد والدروس الجديدة كمسودة أو قيد المراجعة حتى اعتمادها ونشرها رسمياً.
                </div>
              </div>
              <input
                type="checkbox"
                checked={form.requireContentReviewBeforePublish}
                onChange={(e) =>
                  setForm({ ...form, requireContentReviewBeforePublish: e.target.checked })
                }
                className="w-4 h-4 rounded border-slate-300 text-teal-700"
              />
            </label>

            <label className="flex items-center justify-between gap-4 p-3 rounded-xl border border-slate-200 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  السماح بالمعالجة السحابية للذكاء الاصطناعي
                </div>
                <div className="text-[11px] text-slate-500">
                  يتيح إرسال الاستفسارات التعليمية وتحليل المناهج والنماذج ثلاثية الأبعاد إلى مزوّد الذكاء الاصطناعي السحابي عند الطلب فقط. عند الإيقاف، تستمر الدروس والاختبارات والتخزين المحلي بدون خدمات AI.
                </div>
              </div>
              <input
                type="checkbox"
                data-testid="toggle-external-ai-checkbox"
                checked={form.allowExternalAiProcessing !== false}
                onChange={(e) =>
                  setForm({ ...form, allowExternalAiProcessing: e.target.checked })
                }
                className="w-4 h-4 rounded border-slate-300 text-teal-700"
              />
            </label>

            <label className="flex items-center justify-between gap-4 p-3 rounded-xl border border-slate-200 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-slate-900">وضع الصيانة المؤقت</div>
                <div className="text-[11px] text-slate-500">
                  يستخدم عند إجراء تحديثات إدارية كبيرة مع إبقاء الوصول متاحاً لمسؤول المنصة.
                </div>
              </div>
              <input
                type="checkbox"
                checked={form.maintenanceMode}
                onChange={(e) => setForm({ ...form, maintenanceMode: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-teal-700"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <span className="text-[11px] text-slate-400 tabular-nums">
              الإصدار المحفوظ: v{version}
            </span>
            <button
              type="submit"
              disabled={saving}
              data-testid="save-platform-settings-btn"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'جارٍ الحفظ...' : 'حفظ إعدادات النظام'}</span>
            </button>
          </div>
        </form>
      )}

      {activeTab === 'integrations' && (
        <div className="space-y-5">
          {/* Live Integrations Status */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">حالة الخدمات والتكاملات المرتبطة</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                {
                  label: 'قاعدة البيانات الرئيسية',
                  ok: integrations?.database === 'connected',
                  detail: integrations?.database === 'connected' ? 'متصلة وتعمل بانتظام' : 'غير متصلة',
                },
                {
                  label: 'الذكاء الاصطناعي وتقسيم الكتب',
                  ok: Boolean(integrations?.geminiConfigured),
                  detail: integrations?.geminiConfigured ? 'مفعّل وجاهز للتشغيل' : 'غير مهيّأ',
                },
                {
                  label: 'التخزين الدائم للملفات والكتب',
                  ok: Boolean(integrations?.storageMode),
                  detail: integrations?.storageDetail || 'تخزين دائم',
                },
                {
                  label: 'خدمة البريد الإلكتروني',
                  ok: Boolean(integrations?.email?.configured),
                  detail: integrations?.email?.configured
                    ? `المزوّد النشط: ${integrations.email.activeProvider}`
                    : 'غير مهيّأ حالياً',
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">{item.label}</span>
                    {item.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                    )}
                  </div>
                  <div className="text-[11px] text-slate-600">{item.detail}</div>
                </div>
              ))}
            </div>
          </section>

          {/* Email Delivery Test Card */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-bold text-slate-900">اختبار إرسال البريد الإلكتروني</h2>
            </div>
            <p className="text-xs text-slate-500">
              أرسل رسالة تحقق تجريبية للتأكد من وصول رموز الدخول وروابط التفعيل للمستخدمين.
            </p>
            <form onSubmit={handleTestEmail} className="flex flex-wrap items-center gap-2.5 max-w-xl">
              <input
                type="email"
                required
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
                placeholder="admin@example.com"
                className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs"
              />
              <button
                type="submit"
                disabled={testingEmail}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{testingEmail ? 'جارٍ الإرسال...' : 'إرسال رسالة اختبار'}</span>
              </button>
            </form>
            {emailTestResult && (
              <div
                className={`text-xs rounded-xl px-3.5 py-2.5 border ${
                  emailTestResult.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {emailTestResult.message}
              </div>
            )}
          </section>

          {/* Logical Backup Export & Dry-Run Integrity Verification */}
          <section
            className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
            data-testid="admin-backup-section"
          >
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-bold text-slate-900">
                النسخ الاحتياطي والتحقق من سلامة البيانات
              </h2>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              تصدير نسخة منطقية موقّعة ببصمة SHA-256 لبيانات المناهج والصفوف والطلاب والدرجات (تُستثنى كلمات المرور ورموز الدخول تلقائياً)، مع إمكانية فحص سلامتها بدون التأثير على قاعدة البيانات الحية.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={backupBusy}
                data-testid="export-backup-snapshot-btn"
                onClick={() => void handleExportBackupSnapshot()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{backupBusy ? 'جارٍ التصدير...' : 'تصدير نسخة احتياطية موقّعة (JSON)'}</span>
              </button>
              {lastBackupSnapshot && (
                <button
                  type="button"
                  disabled={verifyBusy}
                  data-testid="verify-backup-snapshot-btn"
                  onClick={() => void handleVerifyBackupSnapshot()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                  <span>{verifyBusy ? 'جارٍ التحقق...' : 'فحص سلامة النسخة (اختبار تجريبي)'}</span>
                </button>
              )}
            </div>
            {backupFeedback && (
              <div
                data-testid="backup-feedback-banner"
                className={`text-xs rounded-xl px-3.5 py-2.5 border ${
                  backupFeedback.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {backupFeedback.message}
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'personal' && (
        <SettingsView
          user={user}
          themeMode={themeMode}
          notificationsEnabled={notificationsEnabled}
          productionUrl={productionUrl || ''}
          onChangeThemeMode={onChangeThemeMode}
          onToggleNotifications={onToggleNotifications}
          onReplayOnboarding={onReplayOnboarding}
          onRequestLogout={async () => {
            await onRequestLogout();
          }}
        />
      )}
    </div>
  );
};
