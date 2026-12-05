import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  LogIn,
  MailCheck,
  Send,
} from 'lucide-react';
import { apiFetch, getAuthToken, setAuthToken } from '../lib/api';
import { AuthUser } from '../types';
import { BrandLogo } from './BrandLogo';

interface EmailVerificationScreenProps {
  token: string | null;
  onVerifiedAuthenticated: (user: AuthUser) => void;
  onGoToLogin: () => void;
  onBackHome: () => void;
}

type VerifyState = 'verifying' | 'verified' | 'expired' | 'already_used' | 'invalid';

export const EmailVerificationScreen: React.FC<EmailVerificationScreenProps> = ({
  token,
  onVerifiedAuthenticated,
  onGoToLogin,
  onBackHome,
}) => {
  const [status, setStatus] = useState<VerifyState>(token ? 'verifying' : 'invalid');
  const [message, setMessage] = useState<string>(
    token
      ? 'جارٍ التحقق من رابط تأكيد البريد الإلكتروني...'
      : 'رابط التوثيق غير مكتمل أو مفقود. يرجى فتح الرابط الكامل من بريدك الإلكتروني.'
  );
  const [verifiedUser, setVerifiedUser] = useState<AuthUser | null>(null);
  const [resending, setResending] = useState(false);
  const [resendFeedback, setResendFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!token) {
      setStatus('invalid');
      setMessage('رابط التوثيق غير صالح أو غير مكتمل. يرجى طلب رابط تحقق جديد.');
      return;
    }

    let cancelled = false;
    let redirectTimer: ReturnType<typeof setTimeout> | null = null;

    const runVerification = async () => {
      setStatus('verifying');
      try {
        const res = await fetch('/api/auth/verify-email-link', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          status?: VerifyState;
          message?: string;
          error?: string;
          token?: string;
          user?: AuthUser;
        };

        if (cancelled) return;

        if (res.ok && data.ok && data.user) {
          if (data.token) {
            setAuthToken(data.token);
          }
          setStatus('verified');
          setVerifiedUser(data.user);
          setMessage(
            data.message || 'تم تأكيد بريدك الإلكتروني بنجاح! جارٍ تحويلك إلى لوحتك...'
          );
          redirectTimer = setTimeout(() => {
            if (!cancelled && data.user) {
              onVerifiedAuthenticated(data.user);
            }
          }, 1400);
          return;
        }

        const resolvedState: VerifyState =
          data.status === 'expired'
            ? 'expired'
            : data.status === 'already_used'
              ? 'already_used'
              : 'invalid';
        setStatus(resolvedState);
        setMessage(
          data.error ||
            (resolvedState === 'expired'
              ? 'انتهت صلاحية رابط التوثيق. يمكنك تسجيل الدخول وطلب رابط جديد.'
              : resolvedState === 'already_used'
                ? 'تم استخدام رابط التوثيق هذا مسبقاً، وحسابك موثّق بالفعل.'
                : 'رابط التوثيق غير صالح. يرجى طلب رابط تحقق جديد.')
        );
      } catch {
        if (!cancelled) {
          setStatus('invalid');
          setMessage('تعذر الاتصال بالخادم للتحقق من الرابط. يرجى المحاولة مجدداً.');
        }
      }
    };

    void runVerification();
    return () => {
      cancelled = true;
      if (redirectTimer) clearTimeout(redirectTimer);
    };
  }, [token, onVerifiedAuthenticated]);

  const handleResend = async () => {
    setResendFeedback(null);
    setResending(true);
    try {
      const res = await apiFetch<{ emailStatus: string; message: string }>(
        '/api/auth/resend-verification-link',
        { method: 'POST' }
      );
      setResendFeedback({
        type: res.emailStatus === 'send_failed' ? 'error' : 'success',
        text: res.message,
      });
    } catch (err: unknown) {
      setResendFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'يرجى تسجيل الدخول أولاً لإعادة إرسال رابط التوثيق.',
      });
    } finally {
      setResending(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-[#F6F8FB] text-slate-900 flex flex-col"
      dir="rtl"
      data-testid="verify-email-screen"
    >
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
          className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة إلى الرئيسية</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-3xl p-8 sm:p-10 text-center space-y-6">
          <div className="flex justify-center">
            {status === 'verifying' && (
              <div className="w-16 h-16 rounded-2xl bg-[#ECFDF5] text-teal-700 flex items-center justify-center">
                <Loader2 className="w-8 h-8 animate-spin" />
              </div>
            )}
            {status === 'verified' && (
              <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <CheckCircle2 className="w-8 h-8" />
              </div>
            )}
            {status === 'already_used' && (
              <div className="w-16 h-16 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center">
                <MailCheck className="w-8 h-8" />
              </div>
            )}
            {status === 'expired' && (
              <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center">
                <Clock className="w-8 h-8" />
              </div>
            )}
            {status === 'invalid' && (
              <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-700 flex items-center justify-center">
                <AlertCircle className="w-8 h-8" />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-bold text-slate-900">
              {status === 'verifying'
                ? 'جارٍ التحقق من البريد الإلكتروني'
                : status === 'verified'
                  ? 'تم توثيق بريدك الإلكتروني بنجاح'
                  : status === 'already_used'
                    ? 'تم التوثيق مسبقاً'
                    : status === 'expired'
                      ? 'انتهت صلاحية رابط التحقق'
                      : 'رابط التحقق غير صالح'}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed" data-testid="verify-email-message">
              {message}
            </p>
          </div>

          {resendFeedback && (
            <div
              role={resendFeedback.type === 'error' ? 'alert' : 'status'}
              className={`p-3.5 rounded-xl text-xs text-right ${
                resendFeedback.type === 'success'
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border border-rose-200 text-rose-800'
              }`}
            >
              {resendFeedback.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {status === 'verified' && verifiedUser && (
              <button
                type="button"
                onClick={() => onVerifiedAuthenticated(verifiedUser)}
                className="px-6 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold cursor-pointer"
              >
                المتابعة إلى لوحتي الآن
              </button>
            )}

            {(status === 'expired' || status === 'invalid') && getAuthToken() && (
              <button
                type="button"
                onClick={handleResend}
                disabled={resending}
                className="px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Send className="w-4 h-4" />
                <span>{resending ? 'جارٍ الإرسال...' : 'إعادة إرسال رابط التحقق'}</span>
              </button>
            )}

            {status !== 'verifying' && status !== 'verified' && (
              <button
                type="button"
                onClick={onGoToLogin}
                className="px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>تسجيل الدخول</span>
              </button>
            )}

            {status !== 'verifying' && (
              <button
                type="button"
                onClick={onBackHome}
                className="px-5 py-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
              >
                العودة إلى الرئيسية
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
