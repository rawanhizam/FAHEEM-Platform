import React, { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, RefreshCw, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  getOfflineSummaryForUser,
  subscribeOfflineStore,
} from '../services/offlineStore';
import { formatOfflineStorageArabic } from '../services/domain/offlineLearning';

interface OfflineIndicatorProps {
  userId?: number | null;
  onOpenOfflineLessons?: () => void;
  syncedNotice?: string | null;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  userId,
  onOpenOfflineLessons,
  syncedNotice,
}) => {
  const isOnline = useOnlineStatus();
  const [savedCount, setSavedCount] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);

  useEffect(() => {
    if (!userId) {
      setSavedCount(0);
      setTotalBytes(0);
      setPendingSyncCount(0);
      return;
    }

    let mounted = true;
    const refresh = () => {
      getOfflineSummaryForUser(userId)
        .then((summary) => {
          if (!mounted) return;
          setSavedCount(summary.lessonCount);
          setTotalBytes(summary.totalBytes);
          setPendingSyncCount(summary.pendingSyncCount);
        })
        .catch(() => {});
    };

    refresh();
    const unsub = subscribeOfflineStore(refresh);
    return () => {
      mounted = false;
      unsub();
    };
  }, [userId, isOnline]);

  if (isOnline && syncedNotice) {
    return (
      <div
        role="status"
        aria-live="polite"
        dir="rtl"
        data-testid="offline-sync-toast"
        className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:left-6 sm:max-w-md z-50 rounded-2xl bg-emerald-950 text-emerald-50 border border-emerald-700 shadow-lg px-4 py-3 flex items-center gap-3"
      >
        <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
        <div className="text-xs leading-relaxed font-medium">{syncedNotice}</div>
      </div>
    );
  }

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      dir="rtl"
      data-testid="offline-indicator-banner"
      className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:left-6 sm:max-w-md z-50 rounded-2xl bg-amber-950 text-amber-50 border border-amber-700 shadow-lg px-4 py-3.5 space-y-2.5"
    >
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-xl bg-amber-800/80 text-amber-200 flex items-center justify-center shrink-0">
          <WifiOff className="w-4 h-4" />
        </div>
        <div className="text-xs leading-relaxed flex-1">
          <div className="font-bold text-white mb-0.5">
            أنت غير متصل بالإنترنت حالياً
          </div>
          {savedCount > 0 ? (
            <div className="text-amber-100/95">
              يتوفر لديك <span className="font-bold text-white">{savedCount}</span>{' '}
              {savedCount === 1 ? 'درس محفوظ' : 'دروس محفوظة'} للدراسة دون اتصال (
              {formatOfflineStorageArabic(totalBytes)}).
              {pendingSyncCount > 0 && (
                <span className="inline-flex items-center gap-1 mr-1 text-amber-200 font-semibold">
                  <RefreshCw className="w-3 h-3 inline" />
                  <span>{pendingSyncCount} تحديث تقدم بانتظار المزامنة.</span>
                </span>
              )}
            </div>
          ) : (
            <div className="text-amber-100/90">
              لم تقم بحفظ دروس للدراسة دون اتصال بعد. عند عودة الإنترنت يمكنك الضغط على «حفظ دون
              اتصال» داخل أي درس منشور.
            </div>
          )}
          <div className="text-[11px] text-amber-200/80 mt-1">
            ملاحظة: الذكاء الاصطناعي، الاختبارات المعتمدة، المزامنة الفورية، الإشعارات، والدروس غير
            المحفوظة تتطلب اتصالاً بالإنترنت.
          </div>
        </div>
      </div>

      {savedCount > 0 && onOpenOfflineLessons && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onOpenOfflineLessons}
            data-testid="offline-open-lessons-btn"
            className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-amber-950 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>فتح الدروس المحفوظة</span>
          </button>
        </div>
      )}
    </div>
  );
};
