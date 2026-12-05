import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  MailCheck,
  Phone,
  UserPlus,
} from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import { hasCompletedOnboarding } from '../services/domain/entryFlow';
import { validatePasswordConfirmation } from '../services/domain/preferences';
import { AuthUser } from '../types';
import { BrandLogo } from './BrandLogo';

interface RegisterScreenProps {
  smtpConfigured: boolean;
  emailConfigured: boolean;
  onAuthenticated: (user: AuthUser) => void;
  onBackHome: () => void;
  onGoToLogin: () => void;
}

export const RegisterScreen: React.FC<RegisterScreenProps> = ({
  smtpConfigured,
  emailConfigured,
  onAuthenticated,
  onBackHome,
  onGoToLogin,
}) => {
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const mailReady = emailConfigured || smtpConfigured;
  const confirmMismatch =
    confirmPassword.length > 0 && password !== confirmPassword
      ? 'كلمتا المرور غير متطابقتين.'
      : null;

  const handleGuardianRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);

    const passwordCheck = validatePasswordConfirmation(password, confirmPassword);
    if (!passwordCheck.valid) {
      setError(passwordCheck.error || 'يرجى التأكد من تطابق كلمة المرور.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{
        token: string;
        user: AuthUser;
        verification: { emailStatus: string; message: string };
      }>('/api/auth/register-guardian', {
        method: 'POST',
        body: JSON.stringify({
          email,
          displayName,
          phone,
          password,
          confirmPassword,
          onboardingCompleted: hasCompletedOnboarding(),
        }),
      });
      setAuthToken(res.token);
      setInfoMsg(res.verification.message);
      onAuthenticated(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل تسجيل الحساب الجديد.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-[#F6F8FB] text-slate-900 flex flex-col"
      dir="rtl"
      data-testid="register-screen"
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

      {/* Main Centered Registration Card */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-6 sm:py-12">
        <div className="w-full max-w-xl bg-white border border-slate-200 rounded-3xl p-5 sm:p-10">
          <div className="mb-7">
            <div className="flex items-center gap-3.5 mb-4">
              <BrandLogo size="lg" />
              <div>
                <p className="text-xs font-semibold text-teal-700 mb-1">
                  حساب عائلي جديد في فَهيم
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 leading-tight">
                  إنشاء حساب جديد
                </h1>
              </div>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              أنشئ حساب ولي الأمر لإضافة حسابات أبنائك، وتحديد الصف الدراسي لكل طالب، ومتابعة تقدمهم
              الدراسي والتواصل مع إدارة المنصة.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              data-testid="register-error"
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

          <form onSubmit={handleGuardianRegister} className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200 text-xs text-slate-700 flex items-start gap-3">
              <MailCheck className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
              <div>
                <span className="font-semibold block text-slate-900 mb-0.5">
                  تأكيد البريد الإلكتروني عبر رابط تحقق آمن
                </span>
                <span>
                  {mailReady
                    ? 'سيُرسل رابط تحقق آمن إلى بريدك الإلكتروني فور التسجيل؛ اضغط عليه لتأكيد حسابك تلقائياً دون الحاجة لإدخال رموز رقمية.'
                    : 'يمكنك إنشاء الحساب الآن والدخول مباشرة إلى لوحة ولي الأمر، وإرسال رابط التوثيق للبريد في أي وقت من لوحة التحكم أو الإعدادات.'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="register-name"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  الاسم الكامل (ولي الأمر)
                </label>
                <input
                  id="register-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="مثال: خالد العتيبي"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                />
              </div>
              <div>
                <label
                  htmlFor="register-phone"
                  className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1"
                >
                  <Phone className="w-3.5 h-3.5 text-teal-700" />
                  <span>رقم الهاتف</span>
                </label>
                <input
                  id="register-phone"
                  type="tel"
                  required
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0501234567"
                  dir="ltr"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm font-mono-tabular text-right focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="register-email"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                البريد الإلكتروني
              </label>
              <input
                id="register-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="parent@example.com"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="register-password"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  كلمة المرور (6 أحرف فأكثر)
                </label>
                <div className="relative">
                  <input
                    id="register-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    data-testid="toggle-register-password"
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="register-confirm-password"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  تأكيد كلمة المرور
                </label>
                <div className="relative">
                  <input
                    id="register-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="أعد إدخال كلمة المرور"
                    data-testid="register-confirm-password"
                    className={`w-full pl-10 pr-4 py-2.5 rounded-xl border bg-[#F8FAFC] text-sm focus:outline-none focus:ring-2 ${
                      confirmMismatch
                        ? 'border-rose-400 focus:ring-rose-500/20 focus:border-rose-500'
                        : 'border-slate-200 focus:ring-teal-600/20 focus:border-teal-600'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={
                      showConfirmPassword ? 'إخفاء تأكيد كلمة المرور' : 'إظهار تأكيد كلمة المرور'
                    }
                    data-testid="toggle-register-confirm-password"
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {confirmMismatch && (
                  <p
                    className="text-xs text-rose-700 mt-1"
                    data-testid="password-mismatch-error"
                  >
                    {confirmMismatch}
                  </p>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || Boolean(confirmMismatch)}
              data-testid="register-submit-button"
              className="w-full py-3 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>{loading ? 'جارٍ إنشاء الحساب...' : 'إنشاء حساب ولي أمر'}</span>
            </button>
          </form>

          {/* Switch to separate Login screen */}
          <div className="mt-7 pt-6 border-t border-slate-100 flex items-center justify-center gap-2 text-sm text-slate-600">
            <span>لديك حساب بالفعل؟</span>
            <button
              type="button"
              onClick={onGoToLogin}
              data-testid="switch-to-login"
              className="font-semibold text-teal-700 hover:text-teal-900 hover:underline whitespace-nowrap cursor-pointer"
            >
              تسجيل الدخول
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};
