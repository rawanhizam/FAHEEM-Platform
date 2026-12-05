import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  Copy,
  HardDriveDownload,
  Info,
  Loader2,
  LogOut,
  MailCheck,
  Monitor,
  Moon,
  RefreshCw,
  RotateCcw,
  Send,
  Share2,
  ShieldCheck,
  Sun,
  Trash2,
  User,
  WifiOff,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  FAHEEM_APP_VERSION,
  resolveShareAppUrl,
  type ThemeMode,
} from '../services/domain/preferences';
import {
  formatOfflineStorageArabic,
  OFFLINE_CAPABILITIES_SUMMARY,
  type OfflineLessonPack,
} from '../services/domain/offlineLearning';
import {
  deleteOfflineLessonForUser,
  downloadLessonForOffline,
  getOfflineSummaryForUser,
  subscribeOfflineStore,
  syncPendingOfflineProgress,
  wipeAllOfflineLearningData,
} from '../services/offlineStore';
import { AuthUser } from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { BrandLogo } from './BrandLogo';

interface SettingsViewProps {
  user: AuthUser;
  themeMode: ThemeMode;
  notificationsEnabled: boolean;
  productionUrl: string;
  onChangeThemeMode: (mode: ThemeMode) => Promise<void>;
  onToggleNotifications: (enabled: boolean) => Promise<void>;
  onReplayOnboarding: () => void;
  onRequestLogout: () => Promise<void>;
  onOpenStudentProfile?: () => void;
  onOpenOfflineLesson?: (subjectId: number, lessonId: number) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  themeMode,
  notificationsEnabled,
  productionUrl,
  onChangeThemeMode,
  onToggleNotifications,
  onReplayOnboarding,
  onRequestLogout,
  onOpenStudentProfile,
  onOpenOfflineLesson,
}) => {
  const [savingTheme, setSavingTheme] = useState(false);
  const [savingNotif, setSavingNotif] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [offlinePacks, setOfflinePacks] = useState<OfflineLessonPack[]>([]);
  const [offlineTotalBytes, setOfflineTotalBytes] = useState(0);
  const [offlineLastUpdatedAt, setOfflineLastUpdatedAt] = useState<string | null>(null);
  const [offlinePendingCount, setOfflinePendingCount] = useState(0);
  const [offlineBusyId, setOfflineBusyId] = useState<number | 'all' | 'sync' | null>(null);

  const loadOfflineSummary = useCallback(async () => {
    try {
      const summary = await getOfflineSummaryForUser(user.userId);
      setOfflinePacks(summary.packs);
      setOfflineTotalBytes(summary.totalBytes);
      setOfflineLastUpdatedAt(summary.lastProgressSyncedAt || summary.lastUpdatedAt);
      setOfflinePendingCount(summary.pendingSyncCount);
    } catch {
      // ignore IndexedDB unavailability
    }
  }, [user.userId]);

  useEffect(() => {
    void loadOfflineSummary();
    return subscribeOfflineStore(() => {
      void loadOfflineSummary();
    });
  }, [loadOfflineSummary]);

  const handleSyncOfflineNow = async () => {
    setFeedback(null);
    setOfflineBusyId('sync');
    try {
      const res = await syncPendingOfflineProgress(user.userId);
      await loadOfflineSummary();
      if (res.syncedCount > 0) {
        setFeedback({
          type: 'success',
          text: `تمت مزامنة ${res.syncedCount} من تحديثات التقدم المحفوظة دون اتصال بنجاح.`,
        });
      } else if (res.failedCount > 0) {
        setFeedback({
          type: 'error',
          text: 'تعذرت مزامنة بعض التحديثات حالياً. تأكد من اتصالك بالإنترنت وأعد المحاولة.',
        });
      } else {
        setFeedback({ type: 'success', text: 'جميع بيانات التعلم متزامنة بالفعل.' });
      }
    } finally {
      setOfflineBusyId(null);
    }
  };

  const handleRedownloadOfflinePack = async (pack: OfflineLessonPack) => {
    setFeedback(null);
    setOfflineBusyId(pack.lessonId);
    try {
      await downloadLessonForOffline({
        userId: user.userId,
        lessonId: pack.lessonId,
        subjectTitle: pack.subjectTitle,
        gradeName: pack.gradeName,
        allowUnpublishedForEditor:
          user.roles.includes('admin') || user.roles.includes('content_manager'),
      });
      await loadOfflineSummary();
      setFeedback({ type: 'success', text: `تم تحديث النسخة المحلية لدرس «${pack.title}» بنجاح.` });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر إعادة تنزيل الدرس حالياً.',
      });
    } finally {
      setOfflineBusyId(null);
    }
  };

  const handleDeleteOfflinePack = async (pack: OfflineLessonPack) => {
    setFeedback(null);
    setOfflineBusyId(pack.lessonId);
    try {
      await deleteOfflineLessonForUser(user.userId, pack.lessonId);
      await loadOfflineSummary();
      setFeedback({ type: 'success', text: `تم حذف درس «${pack.title}» من التخزين المحلي.` });
    } finally {
      setOfflineBusyId(null);
    }
  };

  const handleClearAllOffline = async () => {
    setFeedback(null);
    setOfflineBusyId('all');
    try {
      await wipeAllOfflineLearningData();
      await loadOfflineSummary();
      setFeedback({
        type: 'success',
        text: 'تم مسح جميع الدروس والملفات المحفوظة محلياً بأمان دون التأثير على بياناتك السحابية.',
      });
    } finally {
      setOfflineBusyId(null);
    }
  };

  const shareUrl = resolveShareAppUrl({
    productionUrl,
    currentOrigin: typeof window !== 'undefined' ? window.location.origin : '',
  });

  const roleLabel = user.roles.includes('admin')
    ? 'مسؤول المنصة'
    : user.roles.includes('content_manager')
      ? 'مدير المحتوى'
      : user.roles.includes('guardian')
        ? 'ولي أمر'
        : 'طالب';

  const handleSelectTheme = async (mode: ThemeMode) => {
    setFeedback(null);
    setSavingTheme(true);
    try {
      await onChangeThemeMode(mode);
      const label =
        mode === 'light' ? 'الوضع الفاتح' : mode === 'dark' ? 'الوضع الداكن' : 'تلقائي حسب النظام';
      setFeedback({ type: 'success', text: `تم حفظ المظهر المختار (${label}) بنجاح.` });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر حفظ تفضيل المظهر.',
      });
    } finally {
      setSavingTheme(false);
    }
  };

  const handleToggleNotif = async () => {
    setFeedback(null);
    setSavingNotif(true);
    const next = !notificationsEnabled;
    try {
      await onToggleNotifications(next);
      setFeedback({
        type: 'success',
        text: next ? 'تم تفعيل الإشعارات بنجاح.' : 'تم إيقاف الإشعارات وحفظ التفضيل بنجاح.',
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر تحديث إعداد الإشعارات.',
      });
    } finally {
      setSavingNotif(false);
    }
  };

  const handleResendVerification = async () => {
    setFeedback(null);
    setResendingEmail(true);
    try {
      const res = await apiFetch<{ emailStatus: string; message: string }>(
        '/api/auth/resend-verification-link',
        { method: 'POST' }
      );
      setFeedback({
        type: res.emailStatus === 'send_failed' ? 'error' : 'success',
        text: res.message,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر إرسال رابط التوثيق حالياً.',
      });
    } finally {
      setResendingEmail(false);
    }
  };

  const copyShareUrl = async () => {
    setFeedback(null);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = shareUrl;
        textarea.setAttribute('readonly', 'true');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedShare(true);
      setFeedback({ type: 'success', text: 'تم نسخ رابط منصة فَهيم بنجاح.' });
      setTimeout(() => setCopiedShare(false), 2500);
    } catch {
      setFeedback({
        type: 'error',
        text: 'تعذر نسخ الرابط تلقائياً. يمكنك نسخه من الحقل الظاهر أدناه.',
      });
    }
  };

  const handleNativeShare = async () => {
    setFeedback(null);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'فَهيم | FAHEEM AI',
          text: 'تعلّم بطريقتك، وتقدّم بثقة مع منصة فَهيم التعليمية الذكية.',
          url: shareUrl,
        });
        setFeedback({ type: 'success', text: 'تمت مشاركة رابط المنصة بنجاح.' });
        return;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }
    await copyShareUrl();
  };

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    try {
      await onRequestLogout();
    } finally {
      setLoggingOut(false);
      setLogoutConfirmOpen(false);
    }
  };

  const themeOptions: Array<{
    id: ThemeMode;
    label: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'light',
      label: 'فاتح',
      description: 'مظهر نهاري مريح للقراءة',
      icon: Sun,
    },
    {
      id: 'dark',
      label: 'داكن',
      description: 'مظهر ليلي مريح للعين',
      icon: Moon,
    },
    {
      id: 'system',
      label: 'حسب النظام',
      description: 'يطابق إعداد جهازك تلقائياً',
      icon: Monitor,
    },
  ];

  return (
    <div className="space-y-6 max-w-5xl mx-auto" data-testid="settings-screen">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">الإعدادات والتفضيلات</h2>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          تحكّم في الإشعارات، والمظهر، وتوثيق الحساب، ومشاركة المنصة. تُحفظ جميع تفضيلاتك وتُزامَن
          تلقائياً عبر أجهزتك.
        </p>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          data-testid="settings-feedback"
          className={`p-3.5 rounded-xl text-xs sm:text-sm flex items-start gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Account Summary & Email Verification Link */}
      <section className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-teal-700 text-white flex items-center justify-center font-bold text-lg shrink-0">
              {user.displayName.charAt(0) || 'ف'}
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">{user.displayName}</h3>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                <span>{roleLabel}</span>
                {user.email && !user.email.endsWith('@student.faheem.local') && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span dir="ltr" className="font-mono-tabular">
                      {user.email}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenStudentProfile && user.activeStudentId !== null && (
              <button
                type="button"
                onClick={onOpenStudentProfile}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <User className="w-3.5 h-3.5 text-teal-700" />
                <span>فتح ملف الطالب</span>
              </button>
            )}
          </div>
        </div>

        {user.email && !user.email.endsWith('@student.faheem.local') && (
          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <MailCheck
                className={`w-4 h-4 shrink-0 ${
                  user.emailVerified ? 'text-emerald-600' : 'text-amber-600'
                }`}
              />
              <div>
                <div className="font-semibold text-slate-900">
                  {user.emailVerified
                    ? 'البريد الإلكتروني موثّق عبر رابط التحقق'
                    : 'البريد الإلكتروني بانتظار التأكيد عبر رابط التوثيق'}
                </div>
                {!user.emailVerified && (
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    اضغط الزر لإرسال رابط تأكيد آمن إلى بريدك الإلكتروني.
                  </p>
                )}
              </div>
            </div>

            {!user.emailVerified && (
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={resendingEmail}
                data-testid="settings-resend-verification-btn"
                className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {resendingEmail ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{resendingEmail ? 'جارٍ الإرسال...' : 'إرسال رابط التحقق'}</span>
              </button>
            )}
          </div>
        )}
      </section>

      {/* Notifications Preference */}
      <section className="bg-white border border-slate-200 rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 max-w-xl">
          <div className="w-10 h-10 rounded-xl bg-[#ECFDF5] text-teal-700 flex items-center justify-center shrink-0">
            {notificationsEnabled ? <Bell className="w-5 h-5" /> : <BellOff className="w-5 h-5" />}
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">الإشعارات والتنبيهات</h3>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              تفعيل أو إيقاف تنبيهات الحصص الدراسية ومواعيد الاختبارات ورسائل الإدارة. يُحفظ اختيارك
              على حسابك عبر جميع الأجهزة.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={notificationsEnabled}
          aria-label="تفعيل الإشعارات"
          disabled={savingNotif}
          onClick={handleToggleNotif}
          data-testid="settings-notifications-toggle"
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60 ${
            notificationsEnabled
              ? 'bg-teal-700 hover:bg-teal-800 text-white'
              : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
          }`}
        >
          {savingNotif && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{notificationsEnabled ? 'الإشعارات مفعّلة' : 'الإشعارات متوقفة'}</span>
        </button>
      </section>

      {/* Appearance / Theme Selector */}
      <section className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">المظهر</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              اختر الوضع الفاتح أو الداكن أو المطابقة التلقائية لإعدادات جهازك.
            </p>
          </div>
          {savingTheme && <Loader2 className="w-4 h-4 animate-spin text-teal-700" />}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="radiogroup" aria-label="اختيار المظهر">
          {themeOptions.map((opt) => {
            const Icon = opt.icon;
            const active = themeMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={savingTheme}
                onClick={() => void handleSelectTheme(opt.id)}
                data-testid={`theme-option-${opt.id}`}
                className={`p-4 rounded-2xl border text-right transition-colors flex items-start gap-3 cursor-pointer disabled:opacity-60 ${
                  active
                    ? 'border-teal-700 bg-[#ECFDF5] text-teal-900'
                    : 'border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-slate-800'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    active ? 'bg-teal-700 text-white' : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold">{opt.label}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{opt.description}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Replay Onboarding */}
      <section className="bg-white border border-slate-200 rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 max-w-xl">
          <div className="w-10 h-10 rounded-xl bg-[#FEF7E6] text-amber-700 flex items-center justify-center shrink-0">
            <RotateCcw className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">الجولة التعريفية للمنصة</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              أعد عرض الشاشات التعريفية لمنصة فَهيم وميزاتها في أي وقت دون التأثير على حسابك.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onReplayOnboarding}
          data-testid="replay-onboarding-btn"
          className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5 text-teal-700" />
          <span>إعادة عرض الجولة التعريفية</span>
        </button>
      </section>

      {/* Share App (Production URL) */}
      <section className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[#ECFDF5] text-teal-700 flex items-center justify-center shrink-0">
            <Share2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">مشاركة تطبيق فَهيم</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              شارك الرابط الرسمي للمنصة مع الطلاب وأولياء الأمور والمعلمين.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            readOnly
            dir="ltr"
            aria-label="رابط منصة فَهيم الرسمي"
            value={shareUrl}
            data-testid="share-app-url-input"
            className="flex-1 min-w-[220px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-mono-tabular text-slate-700"
          />
          <button
            type="button"
            onClick={handleNativeShare}
            data-testid="share-app-btn"
            className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>مشاركة التطبيق</span>
          </button>
          <button
            type="button"
            onClick={copyShareUrl}
            data-testid="copy-app-url-btn"
            className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {copiedShare ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedShare ? 'تم النسخ' : 'نسخ الرابط'}</span>
          </button>
        </div>
      </section>

      {/* About FAHEEM AI */}
      <section className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
        <div className="flex items-start gap-4">
          <BrandLogo size="lg" />
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-slate-900">فَهيم | FAHEEM AI</h3>
              <span
                dir="ltr"
                className="text-xs font-mono-tabular text-teal-800 font-semibold"
              >
                v{FAHEEM_APP_VERSION}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              منصة تعليمية عربية ذكية تنظّم الرحلة الدراسية عبر 12 صفاً دراسياً و24 فصلاً مستقلاً،
              وتجمع بين المساعد الذكي المرتبط بالمناهج المعتمدة، والمختبر العلمي ثلاثي الأبعاد،
              والتقييمات الموضوعية، ومتابعة ولي الأمر.
            </p>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 pt-1">
              <Info className="w-3.5 h-3.5" />
              <span>تعلّم بطريقتك، وتقدّم بثقة</span>
            </div>
          </div>
        </div>
      </section>

      {/* Optional Offline Learning Management (PWA + IndexedDB) */}
      <section
        data-testid="offline-settings-card"
        className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <HardDriveDownload className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                وضع التعلم دون اتصال (التخزين المحلي الاختياري)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                يمكنك حفظ الدروس المصرّح لك بدراستها لقراءتها لاحقاً دون إنترنت، ثم مزامنة تقدمك
                تلقائياً فور عودة الاتصال.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {offlinePendingCount > 0 && (
              <button
                type="button"
                disabled={offlineBusyId !== null}
                onClick={handleSyncOfflineNow}
                data-testid="offline-sync-now-btn"
                className="px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${offlineBusyId === 'sync' ? 'animate-spin' : ''}`}
                />
                <span>مزامنة التقدم ({offlinePendingCount})</span>
              </button>
            )}
            {offlinePacks.length > 0 && (
              <button
                type="button"
                disabled={offlineBusyId !== null}
                onClick={handleClearAllOffline}
                data-testid="offline-clear-all-btn"
                className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>مسح الكل</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
            <div className="text-slate-500 text-[11px]">الدروس المحفوظة محلياً</div>
            <div className="text-base font-bold text-slate-900 mt-0.5 tabular-nums">
              {offlinePacks.length} {offlinePacks.length === 1 ? 'درس' : 'دروس'}
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
            <div className="text-slate-500 text-[11px]">المساحة المستخدمة على الجهاز</div>
            <div className="text-base font-bold text-slate-900 mt-0.5 tabular-nums">
              {formatOfflineStorageArabic(offlineTotalBytes)}
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
            <div className="text-slate-500 text-[11px]">آخر حفظ أو مزامنة</div>
            <div className="text-xs font-bold text-slate-900 mt-1 tabular-nums">
              {offlineLastUpdatedAt
                ? new Date(offlineLastUpdatedAt).toLocaleString('ar-SA')
                : 'لا توجد بيانات محلية بعد'}
            </div>
          </div>
        </div>

        {offlinePacks.length > 0 && (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
            {offlinePacks.map((pack) => (
              <div
                key={pack.lessonId}
                data-testid={`offline-pack-row-${pack.lessonId}`}
                className="p-3.5 bg-white flex flex-wrap items-center justify-between gap-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-slate-900 truncate">{pack.title}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {pack.subjectTitle}
                    {pack.hasPdfBlob ? ' · يشمل ملف PDF' : ''} ·{' '}
                    {formatOfflineStorageArabic(pack.totalSizeBytes)} · حُفظ{' '}
                    {new Date(pack.downloadedAt).toLocaleDateString('ar-SA')}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {onOpenOfflineLesson && (
                    <button
                      type="button"
                      onClick={() => onOpenOfflineLesson(pack.subjectId, pack.lessonId)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-[11px] font-semibold cursor-pointer"
                    >
                      فتح
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={offlineBusyId !== null}
                    onClick={() => void handleRedownloadOfflinePack(pack)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-teal-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${offlineBusyId === pack.lessonId ? 'animate-spin' : ''}`}
                    />
                    <span>تحديث</span>
                  </button>
                  <button
                    type="button"
                    disabled={offlineBusyId !== null}
                    onClick={() => void handleDeleteOfflinePack(pack)}
                    aria-label={`حذف ${pack.title} من التخزين المحلي`}
                    className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                  >
                    حذف
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] leading-relaxed">
          <div className="p-3.5 rounded-2xl bg-emerald-50/60 border border-emerald-200/80 space-y-1">
            <div className="font-bold text-emerald-950 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
              <span>يعمل دون إنترنت (بعد التنزيل الاختياري):</span>
            </div>
            <ul className="list-disc pr-4 text-emerald-900/90 space-y-0.5">
              {OFFLINE_CAPABILITIES_SUMMARY.availableOffline.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/80 space-y-1">
            <div className="font-bold text-amber-950 flex items-center gap-1.5">
              <WifiOff className="w-3.5 h-3.5 text-amber-700" />
              <span>يتطلب اتصالاً بالإنترنت دائماً:</span>
            </div>
            <ul className="list-disc pr-4 text-amber-900/90 space-y-0.5">
              {OFFLINE_CAPABILITIES_SUMMARY.requiresInternet.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex items-start gap-2 text-[11px] text-slate-600 bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2.5">
          <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <span>
            أمان الخصوصية: لا تُخزّن كلمات المرور أو رموز الجلسة أو بيانات المستخدمين الآخرين محلياً،
            وتُحذف جميع الدروس المحفوظة على هذا الجهاز تلقائياً فور تسجيل الخروج.
          </span>
        </div>
      </section>

      {/* Secure Logout Section */}
      <section className="bg-white border border-rose-200/80 rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900">تسجيل الخروج</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            إنهاء الجلسة الحالية بأمان والعودة إلى شاشة الدخول. تُمسح نسخة الدراسة المحلية على هذا
            الجهاز تلقائياً، بينما تبقى جميع بياناتك وتقدمك الدراسي محفوظة بالكامل على الخادم.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setLogoutConfirmOpen(true)}
          data-testid="settings-logout-btn"
          className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>تسجيل الخروج</span>
        </button>
      </section>

      <ConfirmDialog
        open={logoutConfirmOpen}
        title="تأكيد تسجيل الخروج"
        description="هل تريد إنهاء جلستك الحالية؟ ستبقى جميع بياناتك ومحادثاتك وتقدمك الدراسي محفوظة بأمان ويمكنك العودة في أي وقت."
        confirmLabel="نعم، تسجيل الخروج"
        cancelLabel="البقاء في المنصة"
        danger
        loading={loggingOut}
        onConfirm={handleConfirmLogout}
        onCancel={() => setLogoutConfirmOpen(false)}
      />
    </div>
  );
};
