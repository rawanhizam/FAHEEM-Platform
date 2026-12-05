import React, { useState } from 'react';
import { Download, Monitor, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
}) => {
  const { isInstallable, isInstalled, platform, isEmbedded, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="تثبيت تطبيق فَهيم"
        className={
          variant === 'header'
            ? 'inline-flex items-center gap-1.5 h-10 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0'
            : 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-900 text-xs font-semibold transition-colors whitespace-nowrap'
        }
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className={variant === 'header' ? 'hidden sm:inline' : ''}>
          {isInstallable ? 'تثبيت التطبيق' : 'تثبيت فهيم'}
        </span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div className="w-full max-w-md rounded-3xl bg-white border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="أيقونة تطبيق فَهيم | FAHEEM AI"
                  className="w-14 h-14 rounded-2xl faheem-logo-frame object-contain p-0.5 shrink-0"
                />
                <div>
                  <h3
                    id="pwa-install-guide-title"
                    className="text-base font-bold text-slate-900"
                  >
                    تثبيت تطبيق فَهيم (FAHEEM AI)
                  </h3>
                  <p className="text-xs text-slate-500">
                    يعمل كتطبيق مستقل بدون شريط المتصفح
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="إغلاق نافذة التثبيت"
                className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isEmbedded && (
              <div className="p-3 rounded-2xl bg-[#FEF7E6] border border-amber-200 text-xs text-amber-950 leading-relaxed">
                عند فتح المنصة داخل إطار معاينة مضمّن قد لا يظهر زر التثبيت التلقائي. افتح رابط التطبيق مباشرة في نافذة متصفح مستقلة ليظهر التثبيت بنقرة واحدة.
              </div>
            )}

            {platform === 'ios' ? (
              <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-2 text-xs text-slate-700 leading-relaxed">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Share className="w-4 h-4 text-teal-700" />
                  <span>التثبيت على iPhone و iPad (Safari):</span>
                </div>
                <ol className="list-decimal list-inside space-y-1.5 pr-1">
                  <li>
                    اضغط على أيقونة <strong>المشاركة (Share)</strong> في شريط Safari.
                  </li>
                  <li>
                    مرّر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
                  </li>
                  <li>
                    اضغط <strong>إضافة (Add)</strong> ليظهر تطبيق فهيم على شاشتك الرئيسية.
                  </li>
                </ol>
              </div>
            ) : platform === 'android' ? (
              <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-2 text-xs text-slate-700 leading-relaxed">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Smartphone className="w-4 h-4 text-teal-700" />
                  <span>التثبيت على Android (Chrome / Edge):</span>
                </div>
                <ol className="list-decimal list-inside space-y-1.5 pr-1">
                  <li>
                    اضغط على قائمة المتصفح (<strong>⋮</strong>) في الزاوية العلوية.
                  </li>
                  <li>
                    اختر <strong>تثبيت التطبيق (Install app)</strong> أو <strong>الإضافة إلى الشاشة الرئيسية</strong>.
                  </li>
                  <li>أكّد التثبيت لتشغيل فهيم كتطبيق مستقل.</li>
                </ol>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-2 text-xs text-slate-700 leading-relaxed">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Monitor className="w-4 h-4 text-teal-700" />
                  <span>التثبيت على سطح المكتب (Chrome / Edge):</span>
                </div>
                <ol className="list-decimal list-inside space-y-1.5 pr-1">
                  <li>
                    انقر على أيقونة <strong>تثبيت التطبيق</strong> في شريط العنوان بالأعلى.
                  </li>
                  <li>
                    أو افتح قائمة المتصفح واختر <strong>حفظ ومشاركة ← تثبيت FAHEEM AI</strong>.
                  </li>
                  <li>سيُفتح التطبيق في نافذة مستقلة تماماً.</li>
                </ol>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              {isInstallable && (
                <button
                  type="button"
                  onClick={() => {
                    void install();
                    setShowGuide(false);
                  }}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
                >
                  تثبيت الآن
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
              >
                حسناً
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
