import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Workflow,
  BookOpen,
  FileText,
  Scissors,
  Bot,
  CheckCircle2,
  Clock,
  ArrowLeft,
  RefreshCw,
  Library,
  ClipboardCheck,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AiRunItem, GradeLevelItem, SubjectItem } from '../types';
import type { NavSection } from './SidebarAndHeader';
import { getWorkflowStatusMeta } from '../services/domain/workflowStatus';

interface ContentManagerDashboardViewProps {
  grades: GradeLevelItem[];
  subjects: SubjectItem[];
  syncVersion?: number;
  onRefresh: () => Promise<void>;
  onNavigate: (nav: NavSection) => void;
  onOpenSubjectInPipeline: (subjectId: number, stage?: number) => void;
}

export const ContentManagerDashboardView: React.FC<ContentManagerDashboardViewProps> = ({
  grades,
  subjects,
  syncVersion = 0,
  onRefresh,
  onNavigate,
  onOpenSubjectInPipeline,
}) => {
  const [aiRuns, setAiRuns] = useState<AiRunItem[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadRuns = useCallback(async () => {
    setLoadingRuns(true);
    try {
      const res = await apiFetch<{ runs: AiRunItem[] }>('/api/ai/admin/runs');
      setAiRuns(res.runs || []);
    } catch {
      // keep existing runs on transient failure
    } finally {
      setLoadingRuns(false);
    }
  }, []);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns, syncVersion]);

  const stats = useMemo(() => {
    const allLessons = subjects.flatMap((s) => s.lessons || []);
    const counts = {
      draft: 0,
      processing: 0,
      in_review: 0,
      approved: 0,
      published: 0,
      archived: 0,
    };
    for (const l of allLessons) {
      if (l.status in counts) {
        counts[l.status as keyof typeof counts] += 1;
      } else {
        counts.draft += 1;
      }
    }
    const booksCount = subjects.reduce((sum, s) => sum + (s.books?.length || 0), 0);
    const assetsCount = subjects.reduce((sum, s) => sum + (s.mediaAssets?.length || 0), 0);
    const pendingAi = aiRuns.filter((r) => r.status === 'draft' || r.status === 'in_review').length;

    return {
      totalSubjects: subjects.length,
      publishedSubjects: subjects.filter((s) => s.status === 'published').length,
      totalLessons: allLessons.length,
      booksCount,
      assetsCount,
      pendingAi,
      counts,
    };
  }, [subjects, aiRuns]);

  const subjectsNeedingWork = useMemo(() => {
    return subjects
      .filter((s) => s.status !== 'published' || s.lessons.some((l) => l.status !== 'published'))
      .slice(0, 8);
  }, [subjects]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([onRefresh(), loadRuns()]);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="content-dashboard-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">لوحة تحكم مدير المحتوى التعليمي</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            إدارة المناهج والمواد وفق مسار إنتاج متسلسل من اختيار الصف حتى المراجعة والاعتماد والنشر.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            data-testid="start-content-pipeline-btn"
            onClick={() => onNavigate('content_pipeline')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Workflow className="w-4 h-4" />
            <span>بدء العمل في خط الإنتاج</span>
          </button>
          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">المواد التعليمية</span>
            <BookOpen className="w-4 h-4 text-teal-700" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {stats.totalSubjects}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">
              ({stats.publishedSubjects} منشورة)
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            موزعة على {grades.length} صفاً دراسياً
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">إجمالي الدروس</span>
            <FileText className="w-4 h-4 text-teal-700" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {stats.totalLessons}
            </span>
            <span className="text-xs text-emerald-700 font-semibold tabular-nums">
              {stats.counts.published} منشور
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            {stats.counts.draft + stats.counts.in_review} مسودة أو بانتظار المراجعة
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">الكتب والملفات المرفوعة</span>
            <Library className="w-4 h-4 text-teal-700" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {stats.booksCount}
            </span>
            <span className="text-xs text-slate-400">كتاب رسمي</span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            {stats.assetsCount} ملف محفوظ في المكتبة
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('ai_agent')}
          className="text-right bg-white border border-slate-200 hover:border-teal-300 rounded-2xl p-5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">مسودات الوكيل الذكي</span>
            <Bot className="w-4 h-4 text-teal-700" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {loadingRuns ? '—' : stats.pendingAi}
            </span>
            <span className="text-xs text-slate-400">بانتظار الاعتماد</span>
          </div>
          <div className="mt-2 text-xs text-teal-700 font-semibold">
            فتح مساحة وكيل الإدارة الذكي ←
          </div>
        </button>
      </div>

      {/* Workflow Status Breakdown */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">توزيع الدروس حسب حالة الاعتماد والنشر</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {(['draft', 'processing', 'in_review', 'approved', 'published', 'archived'] as const).map(
            (st) => {
              const meta = getWorkflowStatusMeta(st);
              return (
                <div
                  key={st}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 space-y-1"
                >
                  <div className="flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
                    <span className="text-xs font-semibold text-slate-700">{meta.label}</span>
                  </div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums">
                    {stats.counts[st]}
                  </div>
                </div>
              );
            }
          )}
        </div>
      </section>

      {/* Two-Column Action Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Subjects in Progress */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              <h2 className="text-sm font-bold text-slate-900">مواد قيد الإعداد أو المراجعة</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('content_pipeline')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
            >
              <span>عرض كل المواد</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          {subjectsNeedingWork.length === 0 ? (
            <div className="py-8 text-center border border-dashed border-slate-200 rounded-xl space-y-2">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
              <p className="text-xs text-slate-600 font-medium">
                جميع المواد والدروس الحالية منشورة ومكتملة.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-bold text-slate-500">
                    <th className="py-2.5 px-2">المادة</th>
                    <th className="py-2.5 px-2">الصف</th>
                    <th className="py-2.5 px-2">الدروس</th>
                    <th className="py-2.5 px-2">الحالة</th>
                    <th className="py-2.5 px-2 text-left">متابعة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {subjectsNeedingWork.map((s) => {
                    const meta = getWorkflowStatusMeta(s.status);
                    const pubCount = s.lessons.filter((l) => l.status === 'published').length;
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-2 font-bold text-slate-900">{s.title}</td>
                        <td className="py-2.5 px-2 text-slate-600">{s.gradeName || s.gradeLevel}</td>
                        <td className="py-2.5 px-2 text-slate-700 tabular-nums">
                          {pubCount}/{s.lessons.length}
                        </td>
                        <td className="py-2.5 px-2">
                          <span className={`font-semibold ${meta.textClass}`}>{meta.label}</span>
                        </td>
                        <td className="py-2.5 px-2 text-left">
                          <button
                            type="button"
                            onClick={() => onOpenSubjectInPipeline(s.id, 3)}
                            className="text-teal-700 hover:text-teal-900 font-semibold cursor-pointer whitespace-nowrap"
                          >
                            استكمال ←
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Quick Tools */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900">أدوات إدارة المحتوى السريعة</h2>
          <div className="space-y-2.5">
            {[
              {
                nav: 'content_pipeline' as NavSection,
                title: 'خط إنتاج المحتوى (8 مراحل منظمة)',
                desc: 'العمل المتسلسل من اختيار الصف والفصل حتى رفع الكتب وتقسيمها واعتمادها ونشرها.',
                icon: Workflow,
              },
              {
                nav: 'textbook_studio' as NavSection,
                title: 'استوديو تقسيم الكتب الذكي',
                desc: 'رفع ملفات PDF للكتب وتحليل الفهرس وتقسيم الدروس إلى ملفات مستقلة.',
                icon: Scissors,
              },
              {
                nav: 'assessments' as NavSection,
                title: 'الاختبارات وبنك الأسئلة',
                desc: 'إنشاء أسئلة واختبارات مقننة وربطها بالدروس ونشرها للطلاب.',
                icon: ClipboardCheck,
              },
              {
                nav: 'ai_agent' as NavSection,
                title: 'وكيل الإدارة الذكي',
                desc: 'تحليل الملفات وتوليد مسودات الدروس والأسئلة عبر أوامر طبيعية مع مراجعة بشرية.',
                icon: Bot,
              },
            ].map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.nav}
                  type="button"
                  onClick={() => onNavigate(tool.nav)}
                  className="w-full text-right p-3.5 rounded-xl border border-slate-200 hover:border-teal-300 hover:bg-slate-50/50 transition-colors flex items-start gap-3 cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900">{tool.title}</div>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">{tool.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
