import React, { useEffect, useState } from 'react';
import { Award, BarChart3, CheckCircle2, ShieldAlert, Sparkles } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { AuthUser } from '../types';

interface AnalyticsViewProps {
  user: AuthUser;
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  admin_claimed: 'تأسيس مسؤول المنصة',
  admin_created_user: 'إنشاء حساب مستخدم',
  update_user_roles: 'تعديل صلاحيات مستخدم',
  guardian_registered: 'تسجيل حساب ولي أمر',
  guardian_linked_student: 'ربط ملف طالب بولي أمر',
  create_subject: 'إنشاء مادة دراسية',
  update_subject: 'تحديث/نشر مادة',
  delete_subject: 'حذف مادة',
  create_unit: 'إضافة وحدة',
  create_lesson: 'إنشاء درس',
  update_lesson: 'تعديل/نشر درس',
  create_assessment: 'إنشاء اختبار',
  update_assessment: 'تحديث/نشر اختبار',
  create_weekly_schedule: 'إنشاء جدول حصص أسبوعي',
  update_session: 'تعديل حالة حصة',
  ai_commit_draft: 'اعتماد مسودة الوكيل الذكي',
};

const DonutGauge: React.FC<{ value: number; label: string; color: string }> = ({
  value,
  label,
  color,
}) => {
  const clamped = Math.max(0, Math.min(100, value));
  const r = 36;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;

  return (
    <div className="flex flex-col items-center justify-center p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200/70">
      <div className="relative w-24 h-24 flex items-center justify-center">
        <svg className="w-24 h-24 -rotate-90" viewBox="0 0 96 96">
          <circle
            cx="48"
            cy="48"
            r={r}
            fill="none"
            stroke="#E2E8F0"
            strokeWidth="8"
          />
          <circle
            cx="48"
            cy="48"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
          />
        </svg>
        <span className="absolute text-base font-bold text-slate-900 tabular-nums">
          {clamped}%
        </span>
      </div>
      <span className="text-xs font-semibold text-slate-700 mt-2">{label}</span>
    </div>
  );
};

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ user }) => {
  const isEditor =
    user.roles.includes('admin') || user.roles.includes('content_manager');

  const [adminData, setAdminData] = useState<{
    stats: {
      subjectsCount: number;
      publishedLessonsCount: number;
      draftReviewsCount: number;
      assessmentsCount: number;
      activeStudentsCount: number;
      avgScorePct: number;
      completionRatePct: number;
    };
    skillOverview: Array<{ skillTag: string; avgMasteryPct: number }>;
    studentSummaries: Array<{
      id: number;
      displayName: string;
      gradeLevel: string;
      points: number;
      completedLessons: number;
      avgScorePct: number;
    }>;
    auditLogs: Array<{
      id: number;
      actorRole: string;
      action: string;
      entityType: string;
      entityId: string;
      createdAt: string;
    }>;
  } | null>(null);

  const [learnerData, setLearnerData] = useState<{
    student: { displayName: string; gradeLevel: string; points: number; streakDays: number };
    completedLessonsCount: number;
    totalPublishedLessons: number;
    skillsMastered: Array<{ skillTag: string; masteryPct: number }>;
    skillsNeedingReview: Array<{ skillTag: string; masteryPct: number }>;
    achievements: Array<{ id: number; title: string; description: string; pointsAwarded: number }>;
    certificates: Array<{
      id: number;
      verificationCode: string;
      subjectTitle: string;
      scorePct: number;
      issuedAt: string;
    }>;
  } | null>(null);

  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    setLoadError(null);
    if (isEditor) {
      apiFetch<typeof adminData>('/api/analytics/admin')
        .then((res) => setAdminData(res))
        .catch((err) => setLoadError(err instanceof Error ? err.message : 'تعذر تحميل التحليلات.'));
    } else {
      apiFetch<typeof learnerData>('/api/analytics/learner')
        .then((res) => setLearnerData(res))
        .catch((err) => setLoadError(err instanceof Error ? err.message : 'تعذر تحميل التقدم.'));
    }
  }, [isEditor, user.activeStudentId]);

  if (loadError) {
    return (
      <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
        {loadError}
      </div>
    );
  }

  if (isEditor) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-slate-900">التحليلات وتقارير الأداء</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            مؤشرات الأداء الفعلية من قاعدة البيانات وسجل التدقيق للعمليات الحساسة.
          </p>
        </div>

        {adminData ? (
          <>
            {/* Top KPI Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-4">
                <div className="text-xs text-slate-500">المواد</div>
                <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                  {adminData.stats.subjectsCount}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4">
                <div className="text-xs text-slate-500">الدروس المنشورة</div>
                <div className="text-2xl font-bold text-teal-700 mt-1 tabular-nums">
                  {adminData.stats.publishedLessonsCount}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4">
                <div className="text-xs text-slate-500">مسودات بانتظار المراجعة</div>
                <div className="text-2xl font-bold text-amber-600 mt-1 tabular-nums">
                  {adminData.stats.draftReviewsCount}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4">
                <div className="text-xs text-slate-500">الطلاب النشطون</div>
                <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                  {adminData.stats.activeStudentsCount}
                </div>
              </div>
            </div>

            {/* Bottom-left inset style: Student List + Donut Gauges + Skill Bars */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">تقدم الطلاب</h3>
                {adminData.studentSummaries.length === 0 ? (
                  <p className="text-xs text-slate-500">لا يوجد طلاب مسجلون بعد.</p>
                ) : (
                  <div className="space-y-2.5">
                    {adminData.studentSummaries.map((st) => (
                      <div key={st.id} className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200/70">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                          <span>{st.displayName}</span>
                          <span className="text-teal-700 tabular-nums">{st.avgScorePct}%</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {st.gradeLevel} · {st.completedLessons} درس مكتمل · {st.points} نقطة
                        </div>
                        <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden mt-2">
                          <div
                            className="h-full bg-teal-600"
                            style={{ width: `${st.avgScorePct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
                <h3 className="text-sm font-bold text-slate-900">مؤشرات الإتقان والإكمال</h3>
                <div className="grid grid-cols-2 gap-4">
                  <DonutGauge
                    value={adminData.stats.completionRatePct}
                    label="نسبة إكمال الدروس"
                    color="#0F766E"
                  />
                  <DonutGauge
                    value={adminData.stats.avgScorePct}
                    label="متوسط نتائج التقييمات"
                    color="#0D9488"
                  />
                </div>

                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div className="text-xs font-bold text-slate-800">تحليل المهارات</div>
                  {adminData.skillOverview.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      تظهر المهارات هنا بعد حل الطلاب للاختبارات.
                    </p>
                  ) : (
                    adminData.skillOverview.map((sk) => (
                      <div key={sk.skillTag} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-700">{sk.skillTag}</span>
                          <span className="font-bold text-slate-900 tabular-nums">
                            {sk.avgMasteryPct}%
                          </span>
                        </div>
                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${
                              sk.avgMasteryPct >= 75 ? 'bg-emerald-600' : 'bg-amber-500'
                            }`}
                            style={{ width: `${sk.avgMasteryPct}%` }}
                          />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Audit Logs */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ShieldAlert className="w-4 h-4 text-teal-700" />
                <span>سجل التدقيق للعمليات الحساسة</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 px-3">العملية</th>
                      <th className="py-2 px-3">الدور</th>
                      <th className="py-2 px-3">الكيان</th>
                      <th className="py-2 px-3">التوقيت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {adminData.auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2 px-3 font-semibold text-slate-800">
                          {AUDIT_ACTION_LABELS[log.action] || log.action}
                        </td>
                        <td className="py-2 px-3 text-slate-600">{log.actorRole}</td>
                        <td className="py-2 px-3 text-slate-600 font-mono-tabular">
                          {log.entityType} #{log.entityId}
                        </td>
                        <td className="py-2 px-3 text-slate-500 tabular-nums">
                          {new Date(log.createdAt).toLocaleString('ar-SA')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : (
          <div className="p-8 bg-white border border-slate-200 rounded-2xl text-center text-xs text-slate-500">
            جارٍ تحميل التحليلات...
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">تقدمي وإنجازاتي وشهاداتي</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          تُحتسب النقاط والأوسمة والشهادات بناءً على نشاطك الفعلي واجتيازك للاختبارات.
        </p>
      </div>

      {learnerData?.student ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">النقاط المكتسبة</div>
              <div className="text-2xl font-bold text-teal-700 mt-1 tabular-nums">
                {learnerData.student.points}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">الدروس المكتملة</div>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {learnerData.completedLessonsCount} / {learnerData.totalPublishedLessons}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">الأوسمة</div>
              <div className="text-2xl font-bold text-amber-600 mt-1 tabular-nums">
                {learnerData.achievements.length}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">الشهادات المعتمدة</div>
              <div className="text-2xl font-bold text-violet-700 mt-1 tabular-nums">
                {learnerData.certificates.length}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Sparkles className="w-4 h-4 text-amber-600" />
                <span>الأوسمة المكتسبة</span>
              </div>
              {learnerData.achievements.length === 0 ? (
                <p className="text-xs text-slate-500">أكمل أول اختبار بنجاح لتحصل على وسامك الأول.</p>
              ) : (
                <div className="space-y-2">
                  {learnerData.achievements.map((a) => (
                    <div key={a.id} className="p-3 rounded-xl bg-[#FEF7E6] border border-amber-200/70">
                      <div className="text-xs font-bold text-amber-950">{a.title}</div>
                      <div className="text-[11px] text-amber-900 mt-0.5">{a.description}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Award className="w-4 h-4 text-teal-700" />
                <span>الشهادات القابلة للتحقق</span>
              </div>
              {learnerData.certificates.length === 0 ? (
                <p className="text-xs text-slate-500">
                  تُصدر الشهادة تلقائياً عند إتمام جميع الدروس المنشورة في المادة واجتياز تقييمها.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {learnerData.certificates.map((c) => (
                    <div key={c.id} className="p-3.5 rounded-xl bg-[#ECFDF5] border border-emerald-200 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-teal-950">{c.subjectTitle}</span>
                        <span className="text-xs font-bold text-emerald-700 tabular-nums">{c.scorePct}%</span>
                      </div>
                      <div className="text-[11px] text-teal-800 font-mono-tabular">
                        رمز التحقق: {c.verificationCode}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="p-8 bg-white border border-slate-200 rounded-2xl text-center text-xs text-slate-500">
          <BarChart3 className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          لا توجد بيانات تقدم للطالب حتى الآن.
        </div>
      )}
    </div>
  );
};
