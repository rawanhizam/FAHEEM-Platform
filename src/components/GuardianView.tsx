import React, { useEffect, useState } from 'react';
import {
  MailCheck,
  UserPlus,
  Users,
  CalendarDays,
  CheckCircle2,
  AlertTriangle,
  ArrowRightLeft,
  Phone,
  MessageSquare,
  Save,
  Send,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  validateAndNormalizeUsername,
  validateQuadrupleStudentName,
  validateStudentPasswordCreation,
} from '../services/domain/studentAuth';
import { AuthUser, GradeLevelItem, GuardianProfile } from '../types';

interface GuardianViewProps {
  user: AuthUser;
  grades: GradeLevelItem[];
  onSwitchStudent: (studentId: number, pin?: string) => Promise<void>;
  onRefreshMe: () => Promise<void>;
  onOpenSupport?: () => void;
}

export const GuardianView: React.FC<GuardianViewProps> = ({
  user,
  grades,
  onSwitchStudent,
  onRefreshMe,
  onOpenSupport,
}) => {
  const [guardianProfile, setGuardianProfile] = useState<GuardianProfile | null>(null);
  const [children, setChildren] = useState<
    Array<{
      studentId: number;
      displayName: string;
      gradeLevel: string;
      gradeLevelId?: number | null;
      points: number;
      relationship: string;
      completedLessonsCount: number;
      totalPublishedLessons: number;
      recentAttempts: Array<{
        id: number;
        assessmentTitle: string;
        percentage: number;
        passed: boolean;
      }>;
      sessions: Array<{
        id: number;
        title: string;
        subjectTitle: string;
        sessionDate: string;
        startTime: string;
        computedStatus: string;
        progressPct: number;
      }>;
    }>
  >([]);

  const [phoneInput, setPhoneInput] = useState('');
  const [childName, setChildName] = useState('');
  const [childUsername, setChildUsername] = useState('');
  const [childPassword, setChildPassword] = useState('');
  const [childConfirmPassword, setChildConfirmPassword] = useState('');
  const [childGradeId, setChildGradeId] = useState<number>(grades[4]?.id || grades[0]?.id || 0);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (grades.length > 0 && !childGradeId) {
      setChildGradeId(grades[4]?.id || grades[0]?.id || 0);
    }
  }, [grades, childGradeId]);

  const loadGuardianDashboard = async () => {
    setLoadingProfile(true);
    try {
      const res = await apiFetch<{
        guardianProfile: GuardianProfile;
        children: typeof children;
      }>('/api/analytics/guardian');
      setGuardianProfile(res.guardianProfile);
      setPhoneInput(res.guardianProfile?.phone || '');
      setChildren(res.children);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل لوحة ولي الأمر.');
    } finally {
      setLoadingProfile(false);
    }
  };

  useEffect(() => {
    loadGuardianDashboard();
  }, [user.userId]);

  const handleSavePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        guardianProfile: GuardianProfile;
        message: string;
      }>('/api/auth/guardian/profile', {
        method: 'PATCH',
        body: JSON.stringify({ phone: phoneInput }),
      });
      setGuardianProfile(res.guardianProfile);
      setPhoneInput(res.guardianProfile.phone || '');
      setSuccess(res.message);
      await onRefreshMe();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ رقم الهاتف.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerificationLink = async () => {
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string; emailStatus: string }>(
        '/api/auth/resend-verification-link',
        { method: 'POST' }
      );
      if (res.emailStatus === 'send_failed') {
        setError(res.message);
      } else {
        setSuccess(res.message);
      }
      await loadGuardianDashboard();
      await onRefreshMe();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إعادة إرسال رابط التحقق.');
    } finally {
      setLoading(false);
    }
  };

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const nameCheck = validateQuadrupleStudentName(childName);
    if (!nameCheck.valid) {
      setError(nameCheck.error);
      return;
    }
    const usernameCheck = validateAndNormalizeUsername(childUsername);
    if (!usernameCheck.valid) {
      setError(usernameCheck.error);
      return;
    }
    const passwordCheck = validateStudentPasswordCreation(childPassword, childConfirmPassword);
    if (!passwordCheck.valid) {
      setError(passwordCheck.error);
      return;
    }

    setLoading(true);
    try {
      const selectedGrade = grades.find((g) => g.id === childGradeId);
      await apiFetch('/api/auth/guardian/students', {
        method: 'POST',
        body: JSON.stringify({
          displayName: nameCheck.value,
          username: usernameCheck.value,
          password: childPassword,
          confirmPassword: childConfirmPassword,
          gradeLevelId: childGradeId || undefined,
          gradeLevel: selectedGrade?.name || 'الصف الخامس',
        }),
      });
      setChildName('');
      setChildUsername('');
      setChildPassword('');
      setChildConfirmPassword('');
      setSuccess('تم إنشاء حساب الطالب المستقل وربطه بحساب ولي الأمر بنجاح.');
      await loadGuardianDashboard();
      await onRefreshMe();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة الطالب.');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateChildGrade = async (studentId: number, newGradeLevelId: number) => {
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ gradeLevel: string }>(
        `/api/library/students/${studentId}/grade`,
        {
          method: 'PATCH',
          body: JSON.stringify({ gradeLevelId: newGradeLevelId }),
        }
      );
      setSuccess(`تم تحديث الصف الدراسي للطالب إلى ${res.gradeLevel}.`);
      await loadGuardianDashboard();
      await onRefreshMe();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الصف الدراسي.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">لوحة ولي الأمر وملفات الأبناء</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            ملفات طلاب مستقلة على الجهاز نفسه، مع حماية خصوصية المحادثات الخاصة لكل طالب.
          </p>
        </div>
        {onOpenSupport && (
          <button
            type="button"
            onClick={onOpenSupport}
            className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-2"
          >
            <MessageSquare className="w-4 h-4" />
            <span>التواصل مع إدارة المنصة</span>
          </button>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
          {success}
        </div>
      )}

      {/* Email Verification & Contact Card */}
      {loadingProfile && !guardianProfile ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 text-xs text-slate-500">
          جارٍ تحميل حالة توثيق البريد وبيانات التواصل...
        </div>
      ) : guardianProfile && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <MailCheck className="w-5 h-5 text-teal-700" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">حالة توثيق البريد الإلكتروني</h3>
                  <p className="text-xs text-slate-500">{guardianProfile.email}</p>
                </div>
              </div>
              <span
                className={`text-xs font-bold ${
                  guardianProfile.emailStatus === 'verified'
                    ? 'text-emerald-700'
                    : guardianProfile.emailStatus === 'send_failed'
                      ? 'text-rose-700'
                      : 'text-amber-700'
                }`}
              >
                {guardianProfile.emailStatus === 'verified'
                  ? 'موثق'
                  : guardianProfile.emailStatus === 'pending_verification'
                    ? 'بانتظار التحقق'
                    : guardianProfile.emailStatus === 'send_failed'
                      ? 'تعذر الإرسال (تحقق من إعدادات البريد)'
                      : 'غير موثق'}
              </span>
            </div>

            {guardianProfile.sendError && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{guardianProfile.sendError}</span>
              </div>
            )}

            {guardianProfile.emailStatus !== 'verified' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-600 leading-relaxed">
                  يتم تأكيد البريد الإلكتروني تلقائياً عبر رابط توثيق آمن يُرسل إلى بريدك الإلكتروني
                  (صالح لمدة 24 ساعة). افتح البريد واضغط على الرابط لإكمال التوثيق.
                </p>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleResendVerificationLink}
                  data-testid="guardian-resend-verification-link"
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{loading ? 'جارٍ الإرسال...' : 'إرسال / إعادة إرسال رابط التحقق'}</span>
                </button>
              </div>
            )}
          </div>

          <form
            onSubmit={handleSavePhone}
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Phone className="w-5 h-5 text-teal-700" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">رقم هاتف ولي الأمر</h3>
                  <p className="text-xs text-slate-500">يُستخدم للتنسيق والتواصل العاجل مع إدارة المنصة</p>
                </div>
              </div>
              {guardianProfile.phone && (
                <span className="text-xs font-mono-tabular font-bold text-teal-800" dir="ltr">
                  {guardianProfile.phone}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="tel"
                required
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="0501234567"
                dir="ltr"
                className="flex-1 min-w-[180px] px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-mono-tabular text-right"
              />
              <button
                type="submit"
                disabled={loading}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ رقم الهاتف</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Independent Student Profile */}
      <form
        onSubmit={handleAddStudent}
        className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <UserPlus className="w-4 h-4 text-teal-700" />
          <span>إضافة ملف طالب مستقل جديد</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            value={childName}
            onChange={(e) => setChildName(e.target.value)}
            placeholder="الاسم الرباعي للطالب (مثال: ياسين أحمد محمد السالم)"
            className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
          />
          <select
            aria-label="الصف الدراسي للطالب الجديد"
            required
            value={childGradeId}
            onChange={(e) => setChildGradeId(Number(e.target.value))}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
          >
            {grades.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            dir="ltr"
            autoComplete="off"
            value={childUsername}
            onChange={(e) => setChildUsername(e.target.value)}
            placeholder="اسم المستخدم (Username)"
            className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs text-right"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            value={childPassword}
            onChange={(e) => setChildPassword(e.target.value)}
            placeholder="كلمة المرور (6 أحرف على الأقل)"
            className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
          />
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            value={childConfirmPassword}
            onChange={(e) => setChildConfirmPassword(e.target.value)}
            placeholder="تأكيد كلمة المرور"
            className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            إضافة وربط الطالب
          </button>
        </div>
      </form>

      {/* Children Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {children.length === 0 ? (
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
            <Users className="w-9 h-9 text-slate-300 mx-auto" />
            <div className="text-sm font-bold text-slate-800">لا يوجد أبناء مرتبطون بعد</div>
            <p className="text-xs text-slate-500">
              أضف ملفاً مستقلاً لكل طالب لمتابعة جدوله وتقدمه ونتائجه دون خلط البيانات.
            </p>
          </div>
        ) : (
          children.map((ch) => (
            <div
              key={ch.studentId}
              className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{ch.displayName}</h3>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {ch.gradeLevel} · {ch.points} نقطة · الدروس المكتملة:{' '}
                    {ch.completedLessonsCount}/{ch.totalPublishedLessons}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSwitchStudent(ch.studentId)}
                  className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>فتح ملف الطالب</span>
                </button>
              </div>

              {grades.length > 0 && (
                <div className="flex items-center justify-between gap-2 bg-[#F8FAFC] border border-slate-200/70 rounded-xl px-3 py-2">
                  <label className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                    تحديد الصف الدراسي:
                  </label>
                  <select
                    aria-label={`تغيير صف ${ch.displayName}`}
                    value={
                      ch.gradeLevelId ||
                      grades.find((g) => g.name === ch.gradeLevel)?.id ||
                      grades[0]?.id ||
                      ''
                    }
                    disabled={loading}
                    onChange={(e) => handleUpdateChildGrade(ch.studentId, Number(e.target.value))}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                  >
                    {grades.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5 text-teal-700" />
                  <span>الجدول والحصص ({ch.sessions.length})</span>
                </div>
                {ch.sessions.length === 0 ? (
                  <p className="text-xs text-slate-400">لا توجد حصص مجدولة.</p>
                ) : (
                  <div className="space-y-1.5">
                    {ch.sessions.slice(0, 4).map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-[#F8FAFC] tabular-nums"
                      >
                        <span>
                          {s.subjectTitle} ({s.sessionDate} {s.startTime})
                        </span>
                        <span className="font-bold text-teal-800">{s.progressPct}%</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>أحدث نتائج التقييمات</span>
                </div>
                {ch.recentAttempts.length === 0 ? (
                  <p className="text-xs text-slate-400">لا توجد اختبارات محلولة بعد.</p>
                ) : (
                  <div className="space-y-1.5">
                    {ch.recentAttempts.map((a) => (
                      <div
                        key={a.id}
                        className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-[#F8FAFC] tabular-nums"
                      >
                        <span>{a.assessmentTitle}</span>
                        <span className={a.passed ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                          {a.percentage}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
