import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Layers,
  CalendarDays,
  RefreshCw,
  Search,
  Archive,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  AdminClassSummaryGrade,
  AdminClassSummaryTerm,
  AuthUser,
  GradeLevelItem,
  SubjectItem,
} from '../types';
import { STAGE_LABELS } from '../services/domain/workflowStatus';
import { ScheduleAndSessionsView } from './ScheduleAndSessionsView';
import { ConfirmDialog } from './ConfirmDialog';

interface AdminClassesViewProps {
  user: AuthUser;
  grades: GradeLevelItem[];
  subjects: SubjectItem[];
  syncVersion?: number;
  onDataChanged?: () => Promise<void> | void;
  onOpenLesson: (subjectId: number, lessonId?: number | null) => void;
}

export const AdminClassesView: React.FC<AdminClassesViewProps> = ({
  user,
  grades,
  subjects,
  syncVersion = 0,
  onDataChanged,
  onOpenLesson,
}) => {
  const [activeTab, setActiveTab] = useState<'structure' | 'schedules'>('structure');
  const [summary, setSummary] = useState<AdminClassSummaryGrade[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stageFilter, setStageFilter] = useState<'all' | 'elementary' | 'middle' | 'high'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmTerm, setConfirmTerm] = useState<{
    gradeName: string;
    term: AdminClassSummaryTerm;
    nextStatus: 'active' | 'archived';
  } | null>(null);
  const [updatingTerm, setUpdatingTerm] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ grades: AdminClassSummaryGrade[] }>('/api/admin/classes-summary');
      setSummary(res.grades || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الصفوف والفصول الدراسية.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, syncVersion]);

  const filteredGrades = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summary.filter((g) => {
      if (stageFilter !== 'all' && g.stage !== stageFilter) return false;
      if (q && !g.name.toLowerCase().includes(q) && !g.shortName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [summary, stageFilter, searchQuery]);

  const handleConfirmToggleTerm = async () => {
    if (!confirmTerm) return;
    setUpdatingTerm(true);
    setError(null);
    try {
      await apiFetch(`/api/library/terms/${confirmTerm.term.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: confirmTerm.nextStatus }),
      });
      setConfirmTerm(null);
      await loadSummary();
      await onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة الفصل الدراسي.');
      setConfirmTerm(null);
    } finally {
      setUpdatingTerm(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="admin-classes-view">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">إدارة الصفوف والفصول الدراسية</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            تنظيم 12 صفاً دراسياً و24 فصلاً دراسياً مع متابعة أعداد الطلاب والمواد وجداول الحصص الموحدة.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSummary()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث</span>
        </button>
      </div>

      {/* Tabs: Structure vs Weekly Class Schedules */}
      <div className="flex items-center gap-1 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('structure')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
            activeTab === 'structure'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>الصفوف والفصول الدراسية ({summary.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('schedules')}
          data-testid="classes-schedules-tab"
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
            activeTab === 'schedules'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <CalendarDays className="w-3.5 h-3.5" />
          <span>جداول الحصص الأسبوعية للفصول</span>
        </button>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-800">
          <span className="inline-flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => void loadSummary()}
            className="font-bold underline cursor-pointer"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {activeTab === 'structure' ? (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث عن صف دراسي..."
                className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: 'كل المراحل' },
                  { id: 'elementary', label: 'الابتدائية' },
                  { id: 'middle', label: 'المتوسطة' },
                  { id: 'high', label: 'الثانوية' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStageFilter(st.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    stageFilter === st.id
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-500">
                  <th className="py-3 px-4">الصف الدراسي</th>
                  <th className="py-3 px-3">المرحلة</th>
                  <th className="py-3 px-3">الطلاب</th>
                  <th className="py-3 px-3">الفصل الدراسي</th>
                  <th className="py-3 px-3">المواد / الدروس</th>
                  <th className="py-3 px-3">جدول الحصص</th>
                  <th className="py-3 px-3">حالة الفصل</th>
                  <th className="py-3 px-4 text-left">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading && summary.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      جارٍ تحميل الصفوف والفصول...
                    </td>
                  </tr>
                ) : (
                  filteredGrades.flatMap((grade) =>
                    grade.terms.map((term, termIdx) => {
                      const isActive = term.status === 'active';
                      return (
                        <tr key={term.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-bold text-slate-900">
                            {termIdx === 0 ? grade.name : <span className="text-slate-400">↳ {grade.shortName}</span>}
                          </td>
                          <td className="py-3 px-3 text-slate-600">
                            {STAGE_LABELS[grade.stage]}
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-900 tabular-nums">
                            {termIdx === 0 ? grade.studentsCount : '—'}
                          </td>
                          <td className="py-3 px-3 text-slate-800 font-medium">{term.shortName}</td>
                          <td className="py-3 px-3 text-slate-700 tabular-nums">
                            {term.subjectsCount} مادة · {term.publishedLessonsCount}/{term.lessonsCount} درس منشور
                          </td>
                          <td className="py-3 px-3">
                            {term.activeScheduleId ? (
                              <button
                                type="button"
                                onClick={() => setActiveTab('schedules')}
                                className="text-teal-700 hover:text-teal-900 font-semibold cursor-pointer"
                              >
                                جدول نشط
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setActiveTab('schedules')}
                                className="text-slate-400 hover:text-teal-700 cursor-pointer"
                              >
                                غير منشأ
                              </button>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-flex items-center gap-1.5 font-semibold ${
                                isActive ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  isActive ? 'bg-emerald-600' : 'bg-slate-400'
                                }`}
                              />
                              {isActive ? 'نشط' : 'مؤرشف'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-left">
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmTerm({
                                  gradeName: grade.name,
                                  term,
                                  nextStatus: isActive ? 'archived' : 'active',
                                })
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-semibold whitespace-nowrap cursor-pointer ${
                                isActive
                                  ? 'border-slate-200 text-slate-700 hover:bg-slate-100'
                                  : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                              }`}
                            >
                              {isActive ? (
                                <>
                                  <Archive className="w-3.5 h-3.5" />
                                  <span>أرشفة</span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>تفعيل</span>
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <ScheduleAndSessionsView
          user={user}
          grades={grades}
          subjects={subjects}
          onOpenLesson={onOpenLesson}
        />
      )}

      <ConfirmDialog
        open={Boolean(confirmTerm)}
        title={
          confirmTerm?.nextStatus === 'archived'
            ? 'تأكيد أرشفة الفصل الدراسي'
            : 'تأكيد تفعيل الفصل الدراسي'
        }
        description={
          confirmTerm
            ? `هل تريد تغيير حالة "${confirmTerm.term.shortName}" في "${confirmTerm.gradeName}" إلى ${
                confirmTerm.nextStatus === 'archived' ? 'مؤرشف' : 'نشط'
              }؟`
            : ''
        }
        confirmLabel={confirmTerm?.nextStatus === 'archived' ? 'أرشفة الفصل' : 'تفعيل الفصل'}
        loading={updatingTerm}
        onConfirm={handleConfirmToggleTerm}
        onCancel={() => setConfirmTerm(null)}
      />
    </div>
  );
};
