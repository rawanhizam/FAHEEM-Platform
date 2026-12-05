import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  BookOpen,
  Layers,
  CreditCard,
  Activity,
  Sliders,
  Workflow,
  RefreshCw,
  ArrowLeft,
  CalendarDays,
  MessageSquare,
  CheckCircle2,
  Clock,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AdminOverviewPayload } from '../types';
import type { NavSection } from './SidebarAndHeader';
import {
  AUDIT_ACTION_LABELS,
  getWorkflowStatusMeta,
  ROLE_LABELS,
} from '../services/domain/workflowStatus';

interface AdminDashboardViewProps {
  syncVersion?: number;
  onNavigate: (nav: NavSection) => void;
  onOpenSubjectInPipeline: (subjectId: number) => void;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  syncVersion = 0,
  onNavigate,
  onOpenSubjectInPipeline,
}) => {
  const [data, setData] = useState<AdminOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<AdminOverviewPayload>('/api/admin/overview');
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل ملخص لوحة التحكم.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, syncVersion]);

  if (loading && !data) {
    return (
      <div className="space-y-5" data-testid="admin-dashboard-loading">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-white border border-slate-200 p-5 animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-2xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="bg-white border border-rose-200 rounded-2xl p-6 text-center space-y-3">
        <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
        <p className="text-sm font-semibold text-slate-900">{error}</p>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const kpis = data?.kpis;
  const lessonCounts = data?.lessonStatusCounts || {};

  return (
    <div className="space-y-6" data-testid="admin-dashboard-view">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">لوحة تحكم مسؤول المنصة</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            نظرة شاملة على الحسابات، الصفوف والمناهج، الاشتراكات، وآخر العمليات في فَهيم.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            data-testid="dashboard-open-assistant-btn"
            onClick={() => onNavigate('admin_assistant')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>المساعد الإداري الذكي</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('content_pipeline')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <Workflow className="w-4 h-4 text-teal-700" />
            <span>خط إنتاج المحتوى</span>
          </button>
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="font-bold underline cursor-pointer whitespace-nowrap"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('users')}
          className="text-right bg-white border border-slate-200 hover:border-teal-300 rounded-2xl p-5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">المستخدمون النشطون</span>
            <Users className="w-4 h-4 text-teal-700" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {kpis?.activeUsers ?? 0}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">
              من {kpis?.totalUsers ?? 0} حساب
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            {kpis?.totalStudents ?? 0} طالب · {data?.roleCounts.guardian ?? 0} ولي أمر
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('admin_curriculum')}
          className="text-right bg-white border border-slate-200 hover:border-teal-300 rounded-2xl p-5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">المواد والدروس المنشورة</span>
            <BookOpen className="w-4 h-4 text-teal-700" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {kpis?.publishedLessons ?? 0}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">
              من {kpis?.totalLessons ?? 0} درس
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            {kpis?.publishedSubjects ?? 0} مادة منشورة من {kpis?.totalSubjects ?? 0}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('admin_classes')}
          className="text-right bg-white border border-slate-200 hover:border-teal-300 rounded-2xl p-5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">الصفوف وجداول الحصص</span>
            <Layers className="w-4 h-4 text-teal-700" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {kpis?.totalGrades ?? 12}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">
              صف · {kpis?.activeTerms ?? 0} فصل نشط
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            {kpis?.activeSchedules ?? 0} جدول حصص نشط
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('admin_subscriptions')}
          className="text-right bg-white border border-slate-200 hover:border-teal-300 rounded-2xl p-5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">الاشتراكات والخطط</span>
            <CreditCard className="w-4 h-4 text-teal-700" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {kpis?.activeSubscriptions ?? 0}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">اشتراك نشط</span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            {kpis?.totalPlans ?? 0} خطة اشتراك متاحة
          </div>
        </button>
      </div>

      {/* Content Workflow Summary Bar */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">حالة المحتوى التعليمي حسب مرحلة الاعتماد</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              توزيع جميع الدروس المسجلة في قاعدة البيانات حسب حالتها التشغيلية الحالية.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('admin_curriculum')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
          >
            <span>إدارة المناهج والمواد</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {(['draft', 'processing', 'in_review', 'approved', 'published', 'archived'] as const).map(
            (st) => {
              const meta = getWorkflowStatusMeta(st);
              const count = lessonCounts[st] ?? 0;
              return (
                <div
                  key={st}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 flex flex-col gap-1"
                >
                  <div className="flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} />
                    <span className="text-xs font-semibold text-slate-700 truncate">{meta.label}</span>
                  </div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums">{count}</div>
                </div>
              );
            }
          )}
        </div>
      </section>

      {/* Two-Column Actionable Area: Pending Review Queue + Recent Audit Logs */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Pending Review & Draft Lessons */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-600" />
                <h2 className="text-sm font-bold text-slate-900">دروس بانتظار المراجعة أو النشر</h2>
              </div>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                {data?.pendingReviewLessons.length ?? 0}
              </span>
            </div>

            {!data?.pendingReviewLessons.length ? (
              <div className="py-8 text-center space-y-2 border border-dashed border-slate-200 rounded-xl">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                <p className="text-xs text-slate-600 font-medium">
                  جميع الدروس الحالية منشورة ولا توجد مسودات معلّقة.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.pendingReviewLessons.map((lesson) => {
                  const meta = getWorkflowStatusMeta(lesson.status);
                  return (
                    <div
                      key={lesson.id}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {lesson.title}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {lesson.subjectTitle} · {lesson.gradeName}
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className={`text-[11px] font-semibold ${meta.textClass}`}>
                          {meta.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenSubjectInPipeline(lesson.subjectId)}
                          className="text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer whitespace-nowrap"
                        >
                          مراجعة
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Operational Alerts Row */}
          <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs">
            <button
              type="button"
              onClick={() => onNavigate('admin_activity')}
              className="flex items-center justify-between px-3 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <MessageSquare className="w-3.5 h-3.5 text-teal-700" />
                رسائل مفتوحة
              </span>
              <span className="font-bold text-slate-900 tabular-nums">
                {kpis?.openSupportThreads ?? 0}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('admin_system')}
              className="flex items-center justify-between px-3 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <Sliders className="w-3.5 h-3.5 text-teal-700" />
                إعدادات النظام
              </span>
              <ArrowLeft className="w-3.5 h-3.5 text-slate-400" />
            </button>
          </div>
        </section>

        {/* Recent Platform Audit Activity */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-bold text-slate-900">أحدث العمليات المسجلة</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('admin_activity')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
            >
              <span>عرض السجل الكامل</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-bold text-slate-500">
                  <th className="py-2.5 px-2">العملية</th>
                  <th className="py-2.5 px-2">المنفّذ</th>
                  <th className="py-2.5 px-2">الدور</th>
                  <th className="py-2.5 px-2">التوقيت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {(data?.recentAuditLogs || []).slice(0, 8).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-2 font-semibold text-slate-900">
                      {AUDIT_ACTION_LABELS[log.action] || log.action}
                    </td>
                    <td className="py-2.5 px-2 text-slate-700">{log.actorName}</td>
                    <td className="py-2.5 px-2 text-slate-500">
                      {ROLE_LABELS[log.actorRole] || log.actorRole}
                    </td>
                    <td className="py-2.5 px-2 text-slate-500 tabular-nums whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('ar-SA', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                ))}
                {!data?.recentAuditLogs?.length && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      لا توجد عمليات مسجلة بعد.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Quick Access Directory to All 7 Admin Sections */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">الأقسام الرئيسية لإدارة المنصة</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[
            {
              nav: 'users' as NavSection,
              title: 'المستخدمون والأدوار والصلاحيات',
              desc: 'إنشاء الحسابات، تعديل الأدوار، تفعيل أو تعطيل الحسابات، وإدارة الاستثناءات.',
              icon: Users,
            },
            {
              nav: 'admin_classes' as NavSection,
              title: 'الصفوف والفصول وجداول الحصص',
              desc: 'متابعة 12 صفاً و24 فصلاً دراسياً وإدارة جدول الحصص الموحد لكل فصل.',
              icon: CalendarDays,
            },
            {
              nav: 'admin_curriculum' as NavSection,
              title: 'المناهج والمواد والاختبارات',
              desc: 'استعراض جميع المواد وحالات النشر، المكتبة التعليمية، وبنك الاختبارات.',
              icon: BookOpen,
            },
            {
              nav: 'admin_subscriptions' as NavSection,
              title: 'الاشتراكات والخطط',
              desc: 'إنشاء وتعديل خطط الاشتراك وتعيين اشتراكات المستخدمين وحالاتها.',
              icon: CreditCard,
            },
            {
              nav: 'admin_activity' as NavSection,
              title: 'نشاط المنصة وسجل العمليات',
              desc: 'تصفية سجل التدقيق الكامل، تحليلات الأداء، ورسائل أولياء الأمور.',
              icon: Activity,
            },
            {
              nav: 'admin_system' as NavSection,
              title: 'إعدادات النظام والتكاملات',
              desc: 'الإعدادات العامة للمنصة، حالة الذكاء الاصطناعي والتخزين، واختبار البريد.',
              icon: Sliders,
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.nav}
                type="button"
                onClick={() => onNavigate(card.nav)}
                className="text-right p-4 rounded-xl border border-slate-200 hover:border-teal-300 hover:bg-slate-50/50 transition-colors flex items-start gap-3 cursor-pointer"
              >
                <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900">{card.title}</div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">{card.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
