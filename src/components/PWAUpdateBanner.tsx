import React from 'react';
import { Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import { usePWAUpdate } from '../hooks/usePWAUpdate';

export const PWAUpdateBanner: React.FC = () => {
  const {
    updateAvailable,
    isApplying,
    deferredByUser,
    isUserBusy,
    autoApplyCountdownSec,
    applyUpdate,
    deferUpdate,
  } = usePWAUpdate();

  if (!updateAvailable || deferredByUser) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      dir="rtl"
      data-testid="pwa-update-banner"
      data-pwa-banner="true"
      className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:right-6 sm:max-w-md z-50 rounded-2xl bg-slate-900 dark:bg-slate-800 text-white border border-teal-500/40 shadow-2xl px-4 py-3.5 flex items-start gap-3"
    >
      <div className="w-9 h-9 rounded-xl bg-teal-600/25 border border-teal-400/30 text-teal-300 flex items-center justify-center shrink-0 mt-0.5">
        {isApplying ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Sparkles className="w-4 h-4" />
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-bold text-white leading-snug">
            {isApplying
              ? 'جارٍ تطبيق التحديث الجديد...'
              : 'يتوفر تحديث جديد لمنصة فهيم'}
          </p>
          {!isApplying && (
            <button
              type="button"
              onClick={deferUpdate}
              data-testid="pwa-update-dismiss-btn"
              aria-label="تأجيل التحديث"
              className="p-1 -mt-0.5 -ml-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <p className="text-xs text-slate-300 mt-1 leading-relaxed">
          {isApplying
            ? 'يتم الآن تحميل أحدث إصدار مع الحفاظ على جلستك وبياناتك.'
            : isUserBusy
              ? 'لن يتم مقاطعة عملك الحالي أو فقدان مدخلاتك. اضغط «تحديث الآن» عند الانتهاء.'
              : autoApplyCountdownSec !== null
                ? `سيتم تطبيق التحديث تلقائياً خلال ${autoApplyCountdownSec} ثوانٍ دون فقدان بياناتك.`
                : 'إصدار أحدث جاهز الآن ويضم أحدث الميزات والتحسينات.'}
        </p>

        {!isApplying && (
          <div className="flex items-center gap-2 mt-3">
            <button
              type="button"
              onClick={() => void applyUpdate()}
              data-testid="pwa-update-apply-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold px-3.5 py-2 transition-colors shadow-sm"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تحديث الآن
            </button>
            <button
              type="button"
              onClick={deferUpdate}
              data-testid="pwa-update-later-btn"
              className="inline-flex items-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium px-3 py-2 border border-slate-700 transition-colors"
            >
              لاحقاً
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
