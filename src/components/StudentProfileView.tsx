import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Flame,
  GraduationCap,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Star,
  User,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { AuthUser, StudentProfilePayload } from '../types';

interface StudentProfileViewProps {
  user: AuthUser;
  onProfileUpdated?: () => Promise<void>;
  onOpenSubjects?: () => void;
}

export const StudentProfileView: React.FC<StudentProfileViewProps> = ({
  user,
  onProfileUpdated,
  onOpenSubjects,
}) => {
  const [profile, setProfile] = useState<StudentProfilePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ profile: StudentProfilePayload }>(
        '/api/auth/student-profile'
      );
      setProfile(res.profile);
      setNameInput(res.profile.personal.displayName);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'تعذر تحميل بيانات الملف الشخصي للطالب.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile, user.userId, user.activeStudentId]);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingName(true);
    try {
      const res = await apiFetch<{
        profile: StudentProfilePayload;
        message: string;
      }>('/api/auth/student-profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName: nameInput }),
      });
      setProfile(res.profile);
      setNameInput(res.profile.personal.displayName);
      setEditingName(false);
      setFeedback({ type: 'success', text: res.message });
      if (onProfileUpdated) {
        await onProfileUpdated();
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر تحديث الاسم حالياً.',
      });
    } finally {
      setSavingName(false);
    }
  };

  if (loading) {
    return (
      <div
        className="bg-white border border-slate-200 rounded-3xl p-12 flex flex-col items-center justify-center gap-3 text-slate-600"
        data-testid="student-profile-loading"
      >
        <Loader2 className="w-7 h-7 animate-spin text-teal-700" />
        <p className="text-sm font-medium">جارٍ تحميل الملف الشخصي للطالب...</p>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div
        className="bg-white border border-slate-200 rounded-3xl p-8 text-center space-y-4"
        data-testid="student-profile-error"
      >
        <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-700 flex items-center justify-center mx-auto">
          <AlertCircle className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-bold text-slate-900">تعذر عرض ملف الطالب</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            {error || 'لا يوجد ملف طالب نشط مرتبط بهذا الحساب حالياً.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadProfile()}
          className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>إعادة المحاولة</span>
        </button>
      </div>
    );
  }

  const { personal, academic } = profile;

  return (
    <div className="space-y-6" data-testid="student-profile-screen">
      {/* Header & Personal Identity Card */}
      <section className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-16 h-16 rounded-2xl bg-teal-700 text-white flex items-center justify-center text-2xl font-bold shrink-0">
              {personal.displayName.charAt(0) || 'ط'}
            </div>
            <div className="min-w-0 space-y-1.5">
              {editingName ? (
                <form onSubmit={handleSaveName} className="flex flex-wrap items-center gap-2">
                  <label htmlFor="student-display-name" className="sr-only">
                    اسم الطالب
                  </label>
                  <input
                    id="student-display-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 bg-[#F8FAFC] text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                  />
                  <button
                    type="submit"
                    disabled={savingName}
                    data-testid="save-student-name-btn"
                    className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingName ? 'جارٍ الحفظ...' : 'حفظ'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingName(false);
                      setNameInput(personal.displayName);
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                  >
                    إلغاء
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2
                    className="text-xl sm:text-2xl font-bold text-slate-900"
                    data-testid="student-profile-name"
                  >
                    {personal.displayName}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setFeedback(null);
                      setEditingName(true);
                    }}
                    data-testid="edit-student-name-btn"
                    className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 hover:text-teal-800 hover:bg-slate-50 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>تعديل الاسم</span>
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-semibold text-teal-800">
                  <GraduationCap className="w-4 h-4" />
                  <span data-testid="student-profile-grade">{personal.gradeLevel}</span>
                </span>
                <span aria-hidden="true">·</span>
                <span>{personal.stageLabel}</span>
                {personal.email && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span dir="ltr" className="font-mono-tabular text-xs">
                      {personal.email}
                    </span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>
                    تاريخ الانضمام:{' '}
                    {new Date(personal.joinedAt).toLocaleDateString('ar-SA', {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                    })}
                  </span>
                </span>
                {personal.guardianName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3.5 h-3.5" />
                      <span>ولي الأمر: {personal.guardianName}</span>
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{personal.status === 'active' ? 'حساب نشط ومحمي' : 'حساب غير نشط'}</span>
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadProfile()}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>تحديث البيانات</span>
          </button>
        </div>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`mt-4 p-3 rounded-xl text-xs flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border border-rose-200 text-rose-800'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </section>

      {/* Academic KPI Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4" aria-label="ملخص الأداء الأكاديمي">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>النقاط المكتسبة</span>
            <Star className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            {academic.points}
          </div>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            سلسلة التعلم: {academic.streakDays} يوم
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>إنجاز الدروس</span>
            <BookOpen className="w-4 h-4 text-teal-700" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            {academic.completionRatePct}%
          </div>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {academic.completedLessonsCount} من {academic.totalPublishedLessons} درس مكتمل
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>متوسط الاختبارات</span>
            <ClipboardCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            {academic.averageScorePct}%
          </div>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {academic.passedAssessmentsCount} ناجح من {academic.attemptsCount} محاولة
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>الشهادات والأوسمة</span>
            <Award className="w-4 h-4 text-teal-700" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            {academic.certificatesCount + academic.achievementsCount}
          </div>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {academic.certificatesCount} شهادة · {academic.achievementsCount} وسام
          </p>
        </div>
      </section>

      {/* Enrolled Subjects Progress */}
      <section className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">المواد الدراسية المسجّلة</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              المواد المخصصة لصفك الدراسي ({personal.gradeLevel}) ونسبة إتقانك في كل مادة
            </p>
          </div>
          {onOpenSubjects && (
            <button
              type="button"
              onClick={onOpenSubjects}
              className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
            >
              الانتقال إلى المواد والدروس
            </button>
          )}
        </div>

        {profile.enrolledSubjects.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[#F8FAFC] border border-slate-200/70 text-center space-y-2">
            <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">
              لا توجد مواد منشورة لصفك الدراسي حالياً
            </p>
            <p className="text-xs text-slate-500">
              ستظهر المواد هنا فور نشرها من إدارة المناهج لصف {personal.gradeLevel}.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {profile.enrolledSubjects.map((subj) => (
              <div
                key={subj.id}
                className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-sm text-slate-900 truncate">{subj.title}</div>
                  <span className="text-xs font-bold text-teal-800 tabular-nums shrink-0">
                    {subj.progressPct}%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-teal-700 transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, subj.progressPct))}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {subj.completedLessons} من {subj.totalLessons} درس مكتمل
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent Assessments & Achievements Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ClipboardCheck className="w-4 h-4 text-teal-700" />
            <span>أحدث نتائج الاختبارات</span>
          </div>
          {profile.recentAttempts.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#F8FAFC] text-center space-y-1">
              <p className="text-xs font-semibold text-slate-700">لا توجد محاولات اختبار بعد</p>
              <p className="text-[11px] text-slate-500">
                عند إتمام أول اختبار لك، ستظهر درجاتك التفصيلية هنا.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {profile.recentAttempts.map((a) => (
                <div key={a.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {a.assessmentTitle}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      الدرجة: {a.score}/{a.maxScore}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-bold tabular-nums shrink-0 ${
                      a.passed ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {a.percentage}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Flame className="w-4 h-4 text-amber-600" />
            <span>الشهادات والأوسمة</span>
          </div>
          {profile.recentCertificates.length === 0 && profile.recentAchievements.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#F8FAFC] text-center space-y-1">
              <p className="text-xs font-semibold text-slate-700">لا توجد شهادات أو أوسمة بعد</p>
              <p className="text-[11px] text-slate-500">
                أكمل الدروس واجتز الاختبارات لكسب النقاط والشهادات الموثّقة.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {profile.recentCertificates.map((c) => (
                <div
                  key={c.id}
                  className="p-3.5 rounded-2xl bg-[#ECFDF5] border border-emerald-200/70 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-bold text-teal-900">شهادة إتمام: {c.subjectTitle}</div>
                    <div className="text-[11px] text-teal-800 font-mono-tabular mt-0.5">
                      {c.verificationCode}
                    </div>
                  </div>
                  <span className="text-xs font-bold text-teal-900 tabular-nums">{c.scorePct}%</span>
                </div>
              ))}
              {profile.recentAchievements.map((b) => (
                <div
                  key={b.id}
                  className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-slate-200/70 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900">{b.title}</div>
                    {b.description && (
                      <div className="text-[11px] text-slate-500 mt-0.5">{b.description}</div>
                    )}
                  </div>
                  <span className="text-xs font-bold text-amber-700 tabular-nums">
                    +{b.pointsAwarded}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
