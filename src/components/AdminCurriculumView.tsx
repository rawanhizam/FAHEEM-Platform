import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Library,
  ClipboardCheck,
  Search,
  Workflow,
  Trash2,
  CheckCircle2,
  Archive,
  Plus,
  X,
} from 'lucide-react';
import { apiFetch, generateIdempotencyKey } from '../lib/api';
import type { AuthUser, GradeLevelItem, SubjectItem } from '../types';
import { getWorkflowStatusMeta } from '../services/domain/workflowStatus';
import { LibraryManagementView } from './LibraryManagementView';
import { AssessmentsView } from './AssessmentsView';
import { ConfirmDialog } from './ConfirmDialog';

interface AdminCurriculumViewProps {
  user: AuthUser;
  grades: GradeLevelItem[];
  subjects: SubjectItem[];
  onRefresh: () => Promise<void>;
  onOpenInPipeline: (subjectId: number) => void;
}

export const AdminCurriculumView: React.FC<AdminCurriculumViewProps> = ({
  user,
  grades,
  subjects,
  onRefresh,
  onOpenInPipeline,
}) => {
  const [activeTab, setActiveTab] = useState<'subjects' | 'library' | 'assessments'>('subjects');
  const [searchQuery, setSearchQuery] = useState('');
  const [gradeFilter, setGradeFilter] = useState<number>(0);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Quick Add Subject Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newGradeId, setNewGradeId] = useState<number>(grades[0]?.id || 0);
  const [newTermId, setNewTermId] = useState<number>(grades[0]?.terms?.[0]?.id || 0);
  const [savingNew, setSavingNew] = useState(false);

  // Confirmations
  const [confirmAction, setConfirmAction] = useState<{
    type: 'publish' | 'archive' | 'delete';
    subject: SubjectItem;
  } | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const selectedGradeForCreate = grades.find((g) => g.id === newGradeId) || grades[0];

  const filteredSubjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subjects.filter((s) => {
      if (gradeFilter && s.gradeLevelId !== gradeFilter) return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (q) {
        const hay = `${s.title} ${s.description || ''} ${s.gradeName || s.gradeLevel} ${s.termName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [subjects, searchQuery, gradeFilter, statusFilter]);

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setSavingNew(true);
    setError(null);
    try {
      await apiFetch('/api/content/subjects', {
        method: 'POST',
        idempotencyKey: generateIdempotencyKey('create_subj'),
        body: JSON.stringify({
          title: newTitle.trim(),
          description: newDesc.trim(),
          gradeLevelId: selectedGradeForCreate?.id,
          academicTermId: newTermId || selectedGradeForCreate?.terms?.[0]?.id,
          status: 'draft',
        }),
      });
      setNewTitle('');
      setNewDesc('');
      setCreateOpen(false);
      setSuccessMsg('تم إنشاء المادة كمسودة. يمكنك استكمال محتواها في خط إنتاج المحتوى.');
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء المادة.');
    } finally {
      setSavingNew(false);
    }
  };

  const handleConfirmSubjectAction = async () => {
    if (!confirmAction) return;
    setBusyAction(true);
    setError(null);
    try {
      if (confirmAction.type === 'delete') {
        await apiFetch(`/api/content/subjects/${confirmAction.subject.id}`, {
          method: 'DELETE',
        });
        setSuccessMsg('تم حذف المادة الدراسية بنجاح.');
      } else {
        const nextStatus = confirmAction.type === 'publish' ? 'published' : 'archived';
        await apiFetch(`/api/content/subjects/${confirmAction.subject.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: nextStatus,
            expectedUpdatedAt: confirmAction.subject.updatedAt,
          }),
        });
        setSuccessMsg(
          nextStatus === 'published'
            ? 'تم نشر المادة وأصبحت متاحة لطلاب الصف.'
            : 'تمت أرشفة المادة وإخفاؤها عن الطلاب.'
        );
      }
      setConfirmAction(null);
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ الإجراء.');
      setConfirmAction(null);
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="admin-curriculum-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">إدارة المناهج والمواد التعليمية</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            استعراض المواد والكتب والاختبارات والتحكم بحالات الاعتماد والنشر عبر جميع الصفوف.
          </p>
        </div>
        {activeTab === 'subjects' && (
          <button
            type="button"
            onClick={() => {
              const g = grades[0];
              if (g && !newGradeId) {
                setNewGradeId(g.id);
                setNewTermId(g.terms?.[0]?.id || 0);
              }
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة مادة جديدة</span>
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('subjects')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'subjects'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>المواد الدراسية ({subjects.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('library')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'library'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Library className="w-3.5 h-3.5" />
          <span>المكتبة المركزية والكتب</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('assessments')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'assessments'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <ClipboardCheck className="w-3.5 h-3.5" />
          <span>الاختبارات وبنك الأسئلة</span>
        </button>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 text-xs text-rose-800 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-xs text-emerald-800 flex items-center justify-between">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeTab === 'subjects' && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث باسم المادة أو الصف..."
                className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={gradeFilter}
                onChange={(e) => setGradeFilter(Number(e.target.value))}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
              >
                <option value={0}>كل الصفوف</option>
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
              >
                <option value="all">كل الحالات</option>
                <option value="draft">مسودة</option>
                <option value="processing">قيد المعالجة</option>
                <option value="in_review">بانتظار المراجعة</option>
                <option value="approved">معتمد</option>
                <option value="published">منشور</option>
                <option value="archived">مؤرشف</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-500">
                  <th className="py-3 px-4">المادة الدراسية</th>
                  <th className="py-3 px-3">الصف والفصل</th>
                  <th className="py-3 px-3">الوحدات / الدروس</th>
                  <th className="py-3 px-3">الكتب والملفات</th>
                  <th className="py-3 px-3">الحالة</th>
                  <th className="py-3 px-4 text-left">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredSubjects.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      لا توجد مواد مطابقة لمعايير التصفية.
                    </td>
                  </tr>
                ) : (
                  filteredSubjects.map((subj) => {
                    const meta = getWorkflowStatusMeta(subj.status);
                    const pubLessons = subj.lessons.filter((l) => l.status === 'published').length;
                    const booksCount = subj.books?.length ?? 0;
                    const assetsCount = subj.mediaAssets?.length ?? 0;
                    return (
                      <tr key={subj.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{subj.title}</div>
                          {subj.description && (
                            <div className="text-[11px] text-slate-500 truncate max-w-xs mt-0.5">
                              {subj.description}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-700">
                          <div>{subj.gradeName || subj.gradeLevel}</div>
                          <div className="text-[11px] text-slate-500">
                            {subj.termName || `الفصل ${subj.termNumber || 1}`}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-700 tabular-nums">
                          {subj.units.length} وحدة · {pubLessons}/{subj.lessons.length} درس منشور
                        </td>
                        <td className="py-3 px-3 text-slate-600 tabular-nums">
                          {booksCount} كتاب · {assetsCount} ملف
                        </td>
                        <td className="py-3 px-3">
                          <span className={`inline-flex items-center gap-1.5 font-semibold ${meta.textClass}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenInPipeline(subj.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 font-semibold whitespace-nowrap cursor-pointer"
                            >
                              <Workflow className="w-3.5 h-3.5" />
                              <span>خط الإنتاج</span>
                            </button>
                            {subj.status !== 'published' ? (
                              <button
                                type="button"
                                onClick={() => setConfirmAction({ type: 'publish', subject: subj })}
                                title="نشر المادة"
                                className="p-1.5 rounded-lg border border-emerald-200 text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmAction({ type: 'archive', subject: subj })}
                                title="أرشفة المادة"
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setConfirmAction({ type: 'delete', subject: subj })}
                              title="حذف المادة"
                              className="p-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'library' && (
        <LibraryManagementView
          user={user}
          grades={grades}
          subjects={subjects}
          onRefresh={onRefresh}
        />
      )}

      {activeTab === 'assessments' && (
        <AssessmentsView
          user={user}
          subjects={subjects}
          initialAssessment={null}
          onAttemptCompleted={onRefresh}
        />
      )}

      {/* Create Subject Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          dir="rtl"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">إضافة مادة دراسية جديدة</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSubject} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">اسم المادة</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="مثال: العلوم"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">الصف الدراسي</label>
                  <select
                    value={selectedGradeForCreate?.id || ''}
                    onChange={(e) => {
                      const gid = Number(e.target.value);
                      setNewGradeId(gid);
                      const found = grades.find((g) => g.id === gid);
                      setNewTermId(found?.terms?.[0]?.id || 0);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                  >
                    {grades.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">الفصل الدراسي</label>
                  <select
                    value={newTermId || selectedGradeForCreate?.terms?.[0]?.id || ''}
                    onChange={(e) => setNewTermId(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                  >
                    {(selectedGradeForCreate?.terms || []).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.shortName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">وصف مختصر</label>
                <textarea
                  rows={2}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="وصف أهداف المادة ومحتواها..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingNew}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingNew ? 'جارٍ الحفظ...' : 'حفظ كمسودة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'delete'
            ? 'تأكيد حذف المادة الدراسية'
            : confirmAction?.type === 'publish'
              ? 'تأكيد نشر المادة للطلاب'
              : 'تأكيد أرشفة المادة'
        }
        description={
          confirmAction?.type === 'delete'
            ? `سيتم حذف مادة "${confirmAction.subject.title}" وجميع وحداتها ودروسها نهائياً.`
            : confirmAction?.type === 'publish'
              ? `ستظهر مادة "${confirmAction?.subject.title}" لطلاب الصف المرتبط بها.`
              : `سيتم إخفاء مادة "${confirmAction?.subject.title}" عن الطلاب مع الاحتفاظ بجميع بياناتها.`
        }
        confirmLabel={
          confirmAction?.type === 'delete'
            ? 'نعم، حذف المادة'
            : confirmAction?.type === 'publish'
              ? 'نشر المادة'
              : 'أرشفة المادة'
        }
        danger={confirmAction?.type === 'delete'}
        loading={busyAction}
        onConfirm={handleConfirmSubjectAction}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
};
