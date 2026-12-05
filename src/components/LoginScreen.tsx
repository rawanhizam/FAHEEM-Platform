import React, { useEffect, useState } from 'react';
import {
  isSignInWithEmailLink,
  sendPasswordResetEmail,
  sendSignInLinkToEmail,
  signInWithEmailLink,
  signInWithPopup,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  LogIn,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiFetch, setAuthToken } from '../lib/api';
import { sanitizeUserErrorMessage } from '../services/domain/errorHandling';
import { AuthUser } from '../types';
import { BrandLogo } from './BrandLogo';

interface LoginScreenProps {
  hasAdmin: boolean;
  smtpConfigured: boolean;
  emailConfigured: boolean;
  sessionNotice?: string | null;
  onAuthenticated: (user: AuthUser) => void;
  onBackHome: () => void;
  onGoToRegister: () => void;
}

function mapFirebaseAuthError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (/popup-closed-by-user|cancelled-popup-request/i.test(raw)) {
    return 'تم إلغاء نافذة تسجيل الدخول عبر Google. يمكنك المحاولة مجدداً في أي وقت.';
  }
  if (/network-request-failed/i.test(raw)) {
    return 'تعذر الاتصال بالإنترنت. يرجى التحقق من الشبكة ثم إعادة المحاولة.';
  }
  if (/invalid-email/i.test(raw)) {
    return 'صيغة البريد الإلكتروني غير صحيحة.';
  }
  if (/user-not-found/i.test(raw)) {
    return 'لم نجد حساباً مرتبطاً بهذا البريد الإلكتروني.';
  }
  if (/too-many-requests/i.test(raw)) {
    return 'تم تجاوز عدد المحاولات المسموح به مؤقتاً. يرجى الانتظار قليلاً ثم المحاولة.';
  }
  if (/Firebase:\s*Error|auth\//i.test(raw)) {
    return fallback;
  }
  return sanitizeUserErrorMessage(raw) || fallback;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  hasAdmin,
  smtpConfigured,
  emailConfigured,
  sessionNotice,
  onAuthenticated,
  onBackHome,
  onGoToRegister,
}) => {
  const [loginMethod, setLoginMethod] = useState<'password' | 'otp' | 'reset'>('password');
  const [claimAdminMode, setClaimAdminMode] = useState(!hasAdmin);

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [pendingEmailLink, setPendingEmailLink] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const mailReady = emailConfigured || smtpConfigured;

  useEffect(() => {
    setClaimAdminMode(!hasAdmin);
  }, [hasAdmin]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isSignInWithEmailLink(auth, window.location.href)) {
      setClaimAdminMode(false);
      setLoginMethod('otp');
      setPendingEmailLink(true);
      setInfoMsg('أدخل بريدك الإلكتروني لإكمال تسجيل الدخول عبر رابط المصادقة.');
    }
  }, []);

  const handleCompleteFirebaseEmailLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const cred = await signInWithEmailLink(
        auth,
        email.trim().toLowerCase(),
        window.location.href
      );
      const idToken = await cred.user.getIdToken();
      setAuthToken(idToken);
      const me = await apiFetch<{ user: AuthUser }>('/api/auth/me');
      window.history.replaceState({}, document.title, window.location.pathname);
      setPendingEmailLink(false);
      onAuthenticated(me.user);
    } catch (err: unknown) {
      setError(
        mapFirebaseAuthError(
          err,
          'تعذر إكمال تسجيل الدخول بالرابط. تأكد من إدخال نفس البريد الإلكتروني.'
        )
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();
      setAuthToken(idToken);
      const me = await apiFetch<{ user: AuthUser }>('/api/auth/me');
      onAuthenticated(me.user);
    } catch (err: unknown) {
      setError(
        mapFirebaseAuthError(
          err,
          'تعذر تسجيل الدخول عبر Google. يمكنك استخدام الدخول بالبريد الإلكتروني.'
        )
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSendFirebasePasswordReset = async () => {
    setError(null);
    setInfoMsg(null);
    if (!email.trim()) {
      setError('يرجى إدخال البريد الإلكتروني أولاً.');
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email.trim().toLowerCase());
      setInfoMsg(
        'إذا كان البريد مسجلاً عبر المصادقة السحابية، فقد تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.'
      );
    } catch (err: unknown) {
      setError(
        mapFirebaseAuthError(
          err,
          'تعذر إرسال رابط الاستعادة حالياً. يمكنك استخدام رمز الاستعادة أدناه أو التواصل مع الإدارة.'
        )
      );
    } finally {
      setLoading(false);
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/claim-admin', {
        method: 'POST',
        body: JSON.stringify({ email, displayName, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل إعداد حساب المسؤول.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const cleanIdentifier = email.trim();
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: cleanIdentifier, email: cleanIdentifier, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'بيانات الدخول غير صحيحة.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestEmailOtp = async (purpose: 'login' | 'reset_password') => {
    setError(null);
    setInfoMsg(null);
    if (!email.trim()) {
      setError('يرجى إدخال البريد الإلكتروني أولاً.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ sent: boolean; message: string }>(
        '/api/auth/email-otp/request',
        {
          method: 'POST',
          body: JSON.stringify({ email, purpose }),
        }
      );
      setOtpRequested(true);
      setInfoMsg(res.message);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر إرسال رمز المصادقة إلى البريد الإلكتروني.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSendFirebaseEmailLink = async () => {
    setError(null);
    setInfoMsg(null);
    if (!email.trim()) {
      setError('يرجى إدخال البريد الإلكتروني أولاً.');
      return;
    }
    setLoading(true);
    try {
      await sendSignInLinkToEmail(auth, email.trim().toLowerCase(), {
        url: window.location.origin,
        handleCodeInApp: true,
      });
      setInfoMsg(
        'تم إرسال رابط الدخول إلى بريدك الإلكتروني عبر Firebase. افتح الرابط من البريد لإتمام الدخول.'
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر إرسال رابط المصادقة عبر Firebase. استخدم رمز البريد المؤقت أو كلمة المرور.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailOtp = async (
    e: React.FormEvent,
    purpose: 'login' | 'reset_password'
  ) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        token?: string;
        user?: AuthUser;
        ok?: boolean;
        message?: string;
      }>('/api/auth/email-otp/verify', {
        method: 'POST',
        body: JSON.stringify({
          email,
          purpose,
          code: otpCode,
          newPassword: purpose === 'reset_password' ? newPassword : undefined,
        }),
      });
      if (purpose === 'login' && res.token && res.user) {
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else {
        setInfoMsg(res.message || 'تم تحديث كلمة المرور بنجاح.');
        setOtpCode('');
        setNewPassword('');
        setOtpRequested(false);
        setLoginMethod('password');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'رمز المصادقة غير صحيح.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-[#F6F8FB] text-slate-900 flex flex-col"
      dir="rtl"
      data-testid="login-screen"
    >
      {/* Top Bar */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-10 h-16 flex items-center justify-between gap-2 sm:gap-6">
        <button
          type="button"
          onClick={onBackHome}
          className="flex items-center gap-2 sm:gap-3 text-slate-900 font-bold text-sm sm:text-lg min-w-0 cursor-pointer"
        >
          <BrandLogo size="md" />
          <span className="truncate">فَهيم | FAHEEM AI</span>
        </button>

        <button
          type="button"
          onClick={onBackHome}
          data-testid="back-to-home-button"
          className="px-3 sm:px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors flex items-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ArrowRight className="w-4 h-4 shrink-0" />
          <span>
            <span className="hidden sm:inline">العودة إلى </span>الرئيسية
          </span>
        </button>
      </header>

      {/* Main Centered Login Card */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-6 sm:py-12">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-3xl p-5 sm:p-10">
          <div className="mb-7">
            <div className="flex items-center gap-3.5 mb-4">
              <BrandLogo size="lg" />
              <div>
                <p className="text-xs font-semibold text-teal-700 mb-1">
                  {claimAdminMode && !hasAdmin ? 'التشغيل الأول للمنصة' : 'بوابة الدخول الموحدة'}
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 leading-tight">
                  {claimAdminMode && !hasAdmin ? 'إعداد حساب مسؤول المنصة' : 'تسجيل الدخول'}
                </h1>
              </div>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              {claimAdminMode && !hasAdmin
                ? 'أنشئ حساب المسؤول الأول لبدء تنظيم المناهج الدراسية وإدارة الصلاحيات.'
                : 'أدخل بيانات حسابك للانتقال مباشرة إلى لوحتك التعليمية حسب دورك في المنصة.'}
            </p>
          </div>

          {!hasAdmin && (
            <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-xl mb-6">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setInfoMsg(null);
                  setClaimAdminMode(true);
                }}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  claimAdminMode
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                إعداد المسؤول الأول
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setInfoMsg(null);
                  setClaimAdminMode(false);
                }}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  !claimAdminMode
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                تسجيل الدخول
              </button>
            </div>
          )}

          {sessionNotice && !error && (
            <div
              role="status"
              data-testid="session-expired-notice"
              className="mb-5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex items-start gap-2.5"
            >
              <Info className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{sessionNotice}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {infoMsg && (
            <div
              role="status"
              className="mb-5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{infoMsg}</span>
            </div>
          )}

          {claimAdminMode && !hasAdmin ? (
            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-teal-50/70 border border-teal-200/70 text-xs text-teal-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                <span>التشغيل الأول: أنشئ حساب مسؤول المنصة لبدء بناء المواد وإدارة الصلاحيات.</span>
              </div>
              <div>
                <label htmlFor="claim-admin-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  الاسم الكامل
                </label>
                <input
                  id="claim-admin-name"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="مثال: أ. سارة المنصور"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                />
              </div>
              <div>
                <label htmlFor="claim-admin-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  البريد الإلكتروني
                </label>
                <input
                  id="claim-admin-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@school.edu"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                />
              </div>
              <div>
                <label htmlFor="claim-admin-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  كلمة المرور (6 أحرف فأكثر)
                </label>
                <div className="relative">
                  <input
                    id="claim-admin-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{loading ? 'جارٍ التأسيس...' : 'إنشاء حساب المسؤول والبدء'}</span>
              </button>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Login Method Tabs */}
              <div className="flex flex-wrap gap-1.5 border-b border-slate-100 pb-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setInfoMsg(null);
                    setLoginMethod('password');
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    loginMethod === 'password'
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  كلمة المرور
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setInfoMsg(null);
                    setOtpRequested(false);
                    setLoginMethod('otp');
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    loginMethod === 'otp'
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  رمز البريد المؤقت (OTP)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setInfoMsg(null);
                    setOtpRequested(false);
                    setLoginMethod('reset');
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    loginMethod === 'reset'
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  استعادة كلمة المرور
                </button>
              </div>

              {loginMethod === 'password' && (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      البريد الإلكتروني أو اسم المستخدم للطالب
                    </label>
                    <input
                      id="login-email"
                      type="text"
                      required
                      autoComplete="username"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com أو اسم الطالب"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                    />
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      للطلاب: أدخل اسم المستخدم وكلمة المرور التي أنشأها ولي الأمر للدخول المباشر إلى حسابك.
                    </p>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">
                        كلمة المرور
                      </label>
                      <button
                        type="button"
                        data-testid="forgot-password-link"
                        onClick={() => {
                          setError(null);
                          setInfoMsg(null);
                          setOtpRequested(false);
                          setLoginMethod('reset');
                        }}
                        className="text-xs font-semibold text-teal-700 hover:text-teal-900 hover:underline cursor-pointer"
                      >
                        نسيت كلمة المرور؟
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                        data-testid="toggle-login-password"
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    data-testid="login-submit-button"
                    className="w-full py-3 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>{loading ? 'جارٍ الدخول...' : 'دخول إلى المنصة'}</span>
                  </button>
                </form>
              )}

              {loginMethod === 'otp' && (
                <div className="space-y-4">
                  {pendingEmailLink ? (
                    <form onSubmit={handleCompleteFirebaseEmailLink} className="space-y-3">
                      <div>
                        <label htmlFor="link-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          أكد بريدك الإلكتروني لإكمال الدخول بالرابط
                        </label>
                        <input
                          id="link-email"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="name@example.com"
                          className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full py-3 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold cursor-pointer"
                      >
                        تأكيد الدخول بالرابط
                      </button>
                    </form>
                  ) : (
                    <>
                      {!mailReady && (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                          ملاحظة: خدمة إرسال البريد غير مهيأة حالياً. يمكنك استخدام رابط Firebase أدناه أو تسجيل الدخول بكلمة المرور أو Google.
                        </div>
                      )}
                      <div>
                        <label htmlFor="otp-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          البريد الإلكتروني
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <input
                            id="otp-email"
                            type="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="name@example.com"
                            className="flex-1 min-w-[200px] px-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm"
                          />
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => handleRequestEmailOtp('login')}
                            className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>إرسال رمز الدخول</span>
                          </button>
                        </div>
                      </div>

                      <form onSubmit={(e) => handleVerifyEmailOtp(e, 'login')} className="space-y-3">
                        <div>
                          <label htmlFor="otp-code" className="block text-xs font-semibold text-slate-700 mb-1.5">
                            كلمة سر مؤقتة من البريد (OTP)
                          </label>
                          <input
                            id="otp-code"
                            type="text"
                            required
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value)}
                            placeholder="أدخل الرمز المكون من 6 أرقام"
                            className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm font-mono-tabular"
                          />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="submit"
                            disabled={loading}
                            className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                          >
                            <KeyRound className="w-4 h-4" />
                            <span>تحقق وتسجيل الدخول</span>
                          </button>
                          <button
                            type="button"
                            disabled={loading}
                            onClick={handleSendFirebaseEmailLink}
                            className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            رابط دخول عبر Firebase
                          </button>
                        </div>
                        {otpRequested && (
                          <p className="text-xs text-slate-500">
                            الرمز صالح لمدة 15 دقيقة. تحقق من البريد الوارد أو الرسائل غير المرغوب فيها.
                          </p>
                        )}
                      </form>
                    </>
                  )}
                </div>
              )}

              {loginMethod === 'reset' && (
                <div className="space-y-4">
                  {!mailReady && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      لإرسال رمز الاستعادة للبريد يلزم تهيئة خدمة البريد في إعدادات المنصة.
                    </div>
                  )}
                  <div>
                    <label htmlFor="reset-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      البريد الإلكتروني للحساب
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <input
                        id="reset-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com"
                        className="flex-1 min-w-[200px] px-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm"
                      />
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleRequestEmailOtp('reset_password')}
                        className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        إرسال رمز الاستعادة
                      </button>
                    </div>
                  </div>
                  <form onSubmit={(e) => handleVerifyEmailOtp(e, 'reset_password')} className="space-y-3">
                    <div>
                      <label htmlFor="reset-code" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        رمز الاستعادة المرسل للبريد
                      </label>
                      <input
                        id="reset-code"
                        type="text"
                        required
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value)}
                        placeholder="000000"
                        className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm font-mono-tabular"
                      />
                    </div>
                    <div>
                      <label htmlFor="reset-new-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        كلمة المرور الجديدة (6 أحرف فأكثر)
                      </label>
                      <div className="relative">
                        <input
                          id="reset-new-password"
                          type={showNewPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword((v) => !v)}
                          aria-label={
                            showNewPassword
                              ? 'إخفاء كلمة المرور الجديدة'
                              : 'إظهار كلمة المرور الجديدة'
                          }
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          {showNewPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={loading}
                        className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        {otpRequested ? 'حفظ كلمة المرور الجديدة' : 'تحقق وتعيين كلمة المرور'}
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={handleSendFirebasePasswordReset}
                        className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        رابط استعادة عبر Firebase
                      </button>
                    </div>
                  </form>
                </div>
              )}

              <div className="relative py-1">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="px-3 bg-white text-slate-500">أو عبر المصادقة السحابية</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>تسجيل الدخول بحساب Google</span>
              </button>
            </div>
          )}

          {/* Switch to separate Registration screen */}
          <div className="mt-7 pt-6 border-t border-slate-100 flex items-center justify-center gap-2 text-sm text-slate-600">
            <span>ليس لديك حساب بعد؟</span>
            <button
              type="button"
              onClick={onGoToRegister}
              data-testid="switch-to-register"
              className="font-semibold text-teal-700 hover:text-teal-900 hover:underline whitespace-nowrap cursor-pointer"
            >
              إنشاء حساب
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};
