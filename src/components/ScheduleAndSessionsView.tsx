import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Archive,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  AuthUser,
  ClassScheduleEntryItem,
  ClassScheduleItem,
  GradeLevelItem,
  SubjectItem,
} from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { SmartScheduleImportPanel } from './SmartScheduleImportPanel';

interface ScheduleAndSessionsViewProps {
  user: AuthUser;
  grades: GradeLevelItem[];
  subjects: SubjectItem[];
  onOpenLesson?: (subjectId: number, lessonId?: number | null) => void;
  onScheduleChanged?: () => Promise<void>;
}

const DAY_LABELS = [
  'الأحد',
  'الإثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
];

const SCHOOL_WEEK_DAYS = [0, 1, 2, 3, 4];

interface DraftSlot {
  tempId: string;
  dayOfWeek: number;
  subjectId: number;
  lessonId: number;
  startTime: string;
  endTime: string;
  notes: string;
}

interface StudentClassInfo {
  studentId: number;
  studentName: string;
  gradeLevelId: number | null;
  gradeName: string;
}

export const ScheduleAndSessionsView: React.FC<ScheduleAndSessionsViewProps> = ({
  user,
  grades,
  subjects,
  onOpenLesson,
  onScheduleChanged,
}) => {
  const isEditor =
    user.roles.includes('admin') || user.roles.includes('content_manager');

  const [schedules, setSchedules] = useState<ClassScheduleItem[]>([]);
  const [studentClassInfo, setStudentClassInfo] = useState<StudentClassInfo | null>(null);
  const [serverNow, setServerNow] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // View Mode & Filters
  const [activeTab, setActiveTab] = useState<'active' | 'archived'>('active');
  const [filterGradeId, setFilterGradeId] = useState<number>(0);
  const [selectedScheduleId, setSelectedScheduleId] = useState<number | null>(null);

  // Admin Create New Class Schedule Form & Smart AI Import Panel
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showSmartImport, setShowSmartImport] = useState(false);
  const [createGradeId, setCreateGradeId] = useState<number>(0);
  const [createTermId, setCreateTermId] = useState<number>(0);
  const [createTitle, setCreateTitle] = useState('');
  const [createTimezone, setCreateTimezone] = useState(user.timezone || 'Asia/Riyadh');
  const [draftSlots, setDraftSlots] = useState<DraftSlot[]>([]);

  // Inline Add Period Form (on an active schedule)
  const [showAddEntryForm, setShowAddEntryForm] = useState(false);
  const [newDayOfWeek, setNewDayOfWeek] = useState<number>(0);
  const [newSubjectId, setNewSubjectId] = useState<number>(0);
  const [newLessonId, setNewLessonId] = useState<number>(0);
  const [newStartTime, setNewStartTime] = useState('08:00');
  const [newEndTime, setNewEndTime] = useState('08:45');
  const [newNotes, setNewNotes] = useState('');

  // Inline Edit Period State
  const [editingEntryId, setEditingEntryId] = useState<number | null>(null);
  const [editDayOfWeek, setEditDayOfWeek] = useState<number>(0);
  const [editSubjectId, setEditSubjectId] = useState<number>(0);
  const [editLessonId, setEditLessonId] = useState<number>(0);
  const [editStartTime, setEditStartTime] = useState('08:00');
  const [editEndTime, setEditEndTime] = useState('08:45');
  const [editNotes, setEditNotes] = useState('');

  // Archive & Restore Dialogs
  const [archiveModalSchedule, setArchiveModalSchedule] = useState<ClassScheduleItem | null>(null);
  const [archiveReason, setArchiveReason] = useState('');
  const [restoreConfirmSchedule, setRestoreConfirmSchedule] = useState<ClassScheduleItem | null>(
    null
  );
  const [deleteEntryTarget, setDeleteEntryTarget] = useState<{
    scheduleId: number;
    entry: ClassScheduleEntryItem;
  } | null>(null);

  const loadSchedules = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiFetch<{
        schedules: ClassScheduleItem[];
        studentClassInfo: StudentClassInfo | null;
        serverNow?: string;
      }>('/api/schedules/class-schedules?status=all');
      setSchedules(res.schedules || []);
      setStudentClassInfo(res.studentClassInfo ?? null);
      if (res.serverNow) setServerNow(res.serverNow);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل جداول الحصص الدراسية.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSchedules();
  }, [loadSchedules, user.activeStudentId]);

  // Initialize Create Form grade & term defaults once grades load
  useEffect(() => {
    if (grades.length > 0 && !createGradeId) {
      const firstGrade = grades[0];
      setCreateGradeId(firstGrade.id);
      if (firstGrade.terms[0]) {
        setCreateTermId(firstGrade.terms[0].id);
      }
    }
  }, [grades, createGradeId]);

  const selectedCreateGrade = useMemo(
    () => grades.find((g) => g.id === createGradeId) || null,
    [grades, createGradeId]
  );

  // Sync term selection when grade changes in create form
  useEffect(() => {
    if (!selectedCreateGrade) return;
    const validTerm = selectedCreateGrade.terms.some((t) => t.id === createTermId);
    if (!validTerm && selectedCreateGrade.terms[0]) {
      setCreateTermId(selectedCreateGrade.terms[0].id);
    }
  }, [selectedCreateGrade, createTermId]);

  const activeSchedules = useMemo(
    () => schedules.filter((s) => s.status === 'active'),
    [schedules]
  );
  const archivedSchedules = useMemo(
    () => schedules.filter((s) => s.status === 'archived'),
    [schedules]
  );

  const visibleSchedules = useMemo(() => {
    const base = activeTab === 'active' ? activeSchedules : archivedSchedules;
    if (!filterGradeId) return base;
    return base.filter((s) => s.gradeLevelId === filterGradeId);
  }, [activeTab, activeSchedules, archivedSchedules, filterGradeId]);

  // Keep selected schedule valid when tab/filter/data updates
  useEffect(() => {
    if (visibleSchedules.length === 0) {
      setSelectedScheduleId(null);
      return;
    }
    const stillVisible = visibleSchedules.some((s) => s.id === selectedScheduleId);
    if (!stillVisible) {
      setSelectedScheduleId(visibleSchedules[0].id);
    }
  }, [visibleSchedules, selectedScheduleId]);

  const selectedSchedule = useMemo(
    () => visibleSchedules.find((s) => s.id === selectedScheduleId) || null,
    [visibleSchedules, selectedScheduleId]
  );

  // Check if an active schedule already exists for the grade + term chosen in Create Form
  const existingDuplicateSchedule = useMemo(
    () =>
      activeSchedules.find(
        (s) => s.gradeLevelId === createGradeId && s.academicTermId === createTermId
      ) || null,
    [activeSchedules, createGradeId, createTermId]
  );

  // Subjects matching a specific grade (falls back to all subjects if grade has none yet)
  const getSubjectsForGrade = useCallback(
    (gradeLevelId: number, academicTermId?: number) => {
      const exactTermMatches = subjects.filter(
        (s) =>
          s.gradeLevelId === gradeLevelId &&
          (!academicTermId || !s.academicTermId || s.academicTermId === academicTermId)
      );
      if (exactTermMatches.length > 0) return exactTermMatches;
      const gradeMatches = subjects.filter((s) => s.gradeLevelId === gradeLevelId);
      if (gradeMatches.length > 0) return gradeMatches;
      return subjects;
    },
    [subjects]
  );

  const createAvailableSubjects = useMemo(
    () => getSubjectsForGrade(createGradeId, createTermId),
    [getSubjectsForGrade, createGradeId, createTermId]
  );

  const activeAvailableSubjects = useMemo(() => {
    if (!selectedSchedule) return subjects;
    return getSubjectsForGrade(selectedSchedule.gradeLevelId, selectedSchedule.academicTermId);
  }, [getSubjectsForGrade, selectedSchedule, subjects]);

  useEffect(() => {
    if (activeAvailableSubjects.length > 0) {
      const valid = activeAvailableSubjects.some((s) => s.id === newSubjectId);
      if (!valid) {
        setNewSubjectId(activeAvailableSubjects[0].id);
        setNewLessonId(0);
      }
    }
  }, [activeAvailableSubjects, newSubjectId]);

  const handleAddDraftSlot = () => {
    const defaultSubj = createAvailableSubjects[0];
    setDraftSlots((prev) => [
      ...prev,
      {
        tempId: `slot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        dayOfWeek: prev.length % 5,
        subjectId: defaultSubj?.id ?? 0,
        lessonId: 0,
        startTime: prev.length === 0 ? '08:00' : '09:00',
        endTime: prev.length === 0 ? '08:45' : '09:45',
        notes: '',
      },
    ]);
  };

  const handleUpdateDraftSlot = (tempId: string, patch: Partial<DraftSlot>) => {
    setDraftSlots((prev) =>
      prev.map((slot) => (slot.tempId === tempId ? { ...slot, ...patch } : slot))
    );
  };

  const handleRemoveDraftSlot = (tempId: string) => {
    setDraftSlots((prev) => prev.filter((slot) => slot.tempId !== tempId));
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!createGradeId || !createTermId) {
      setError('يرجى اختيار الصف الدراسي والفصل الدراسي أولاً.');
      return;
    }
    if (existingDuplicateSchedule) {
      setError(
        'يوجد جدول حصص نشط بالفعل لهذا الصف والفصل الدراسي. يُمنع إنشاء جداول مكررة للفصل نفسه.'
      );
      return;
    }

    setBusy(true);
    try {
      const res = await apiFetch<{ schedule: ClassScheduleItem }>(
        '/api/schedules/class-schedules',
        {
          method: 'POST',
          body: JSON.stringify({
            gradeLevelId: createGradeId,
            academicTermId: createTermId,
            title: createTitle.trim(),
            timezone: createTimezone,
            entries: draftSlots.map((s) => ({
              dayOfWeek: s.dayOfWeek,
              subjectId: s.subjectId,
              lessonId: s.lessonId || null,
              startTime: s.startTime,
              endTime: s.endTime,
              notes: s.notes.trim(),
            })),
          }),
        }
      );

      setShowCreateForm(false);
      setCreateTitle('');
      setDraftSlots([]);
      setActiveTab('active');
      setFilterGradeId(0);
      await loadSchedules();
      setSelectedScheduleId(res.schedule.id);
      setSuccess(
        `تم إنشاء "${res.schedule.title}" بنجاح وربطه بالفصل الدراسي (مشترك بين جميع طلاب الصف).`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء جدول الحصص الدراسي.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchedule) return;
    setError(null);
    setSuccess(null);

    if (!newSubjectId) {
      setError('يرجى اختيار المادة الدراسية للحصة.');
      return;
    }

    setBusy(true);
    try {
      await apiFetch(`/api/schedules/class-schedules/${selectedSchedule.id}/entries`, {
        method: 'POST',
        body: JSON.stringify({
          dayOfWeek: newDayOfWeek,
          subjectId: newSubjectId,
          lessonId: newLessonId || null,
          startTime: newStartTime,
          endTime: newEndTime,
          notes: newNotes.trim(),
        }),
      });
      setShowAddEntryForm(false);
      setNewNotes('');
      setNewLessonId(0);
      await loadSchedules();
      setSuccess('تمت إضافة الحصة وانعكست تلقائياً على جدول جميع طلاب الفصل.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة الحصة.');
    } finally {
      setBusy(false);
    }
  };

  const startEditingEntry = (entry: ClassScheduleEntryItem) => {
    setEditingEntryId(entry.id);
    setEditDayOfWeek(entry.dayOfWeek);
    setEditSubjectId(entry.subjectId);
    setEditLessonId(entry.lessonId ?? 0);
    setEditStartTime(entry.startTime);
    setEditEndTime(entry.endTime);
    setEditNotes(entry.notes || '');
    setError(null);
    setSuccess(null);
  };

  const handleSaveEntryEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchedule || !editingEntryId) return;
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await apiFetch(
        `/api/schedules/class-schedules/${selectedSchedule.id}/entries/${editingEntryId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            dayOfWeek: editDayOfWeek,
            subjectId: editSubjectId,
            lessonId: editLessonId || null,
            startTime: editStartTime,
            endTime: editEndTime,
            notes: editNotes.trim(),
          }),
        }
      );
      setEditingEntryId(null);
      await loadSchedules();
      setSuccess('تم تحديث موعد ومادة الحصة وانعكس التعديل تلقائياً على جميع طلاب الفصل.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ تعديل الحصة.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteEntry = async () => {
    if (!deleteEntryTarget) return;
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await apiFetch(
        `/api/schedules/class-schedules/${deleteEntryTarget.scheduleId}/entries/${deleteEntryTarget.entry.id}`,
        { method: 'DELETE' }
      );
      setDeleteEntryTarget(null);
      await loadSchedules();
      setSuccess('تم حذف الحصة من جدول الفصل الدراسي.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الحصة.');
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!archiveModalSchedule) return;
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await apiFetch(`/api/schedules/class-schedules/${archiveModalSchedule.id}/archive`, {
        method: 'POST',
        body: JSON.stringify({ reason: archiveReason.trim() }),
      });
      const archivedTitle = archiveModalSchedule.title;
      setArchiveModalSchedule(null);
      setArchiveReason('');
      await loadSchedules();
      setSuccess(
        `تمت أرشفة "${archivedTitle}" بنجاح والاحتفاظ به في الأرشيف. يمكنك الآن إنشاء جدول جديد لهذا الفصل.`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر أرشفة الجدول.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreConfirmSchedule) return;
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ schedule: ClassScheduleItem }>(
        `/api/schedules/class-schedules/${restoreConfirmSchedule.id}/restore`,
        { method: 'POST' }
      );
      setRestoreConfirmSchedule(null);
      setActiveTab('active');
      await loadSchedules();
      setSelectedScheduleId(res.schedule.id);
      setSuccess(`تمت استعادة "${res.schedule.title}" كجدول نشط للفصل الدراسي بنجاح.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر استعادة الجدول.');
    } finally {
      setBusy(false);
    }
  };

  const daysToDisplay = useMemo(() => {
    if (!selectedSchedule) return SCHOOL_WEEK_DAYS;
    const usedExtraDays = [5, 6].filter((d) =>
      selectedSchedule.entries.some((e) => e.dayOfWeek === d)
    );
    return [...SCHOOL_WEEK_DAYS, ...usedExtraDays];
  }, [selectedSchedule]);

  const newEntrySubjectObj = useMemo(
    () => subjects.find((s) => s.id === newSubjectId) || null,
    [subjects, newSubjectId]
  );

  const editEntrySubjectObj = useMemo(
    () => subjects.find((s) => s.id === editSubjectId) || null,
    [subjects, editSubjectId]
  );

  return (
    <div className="space-y-6" data-testid="class-schedule-view">
      {/* Top Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {isEditor ? 'إدارة جداول الحصص للفصول الدراسية' : 'جدول الحصص الأسبوعي لفصلك الدراسي'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-2xl">
            {isEditor
              ? 'يُنشأ جدول حصص واحد مشترك لكل صف وفصل دراسي، وينعكس أي تعديل تلقائياً على جميع طلاب الفصل مع حفظ الجداول السابقة في الأرشيف.'
              : studentClassInfo
                ? `جدول الحصص المشترك لجميع طلاب ${studentClassInfo.gradeName} — يتحدث تلقائياً عند أي تعديل من الإدارة.`
                : 'جدول الحصص الموحّد لفصلك الدراسي.'}
          </p>
          {serverNow && (
            <div className="text-[11px] text-teal-700 font-semibold mt-1.5 tabular-nums">
              آخر مزامنة مع الخادم:{' '}
              {new Date(serverNow).toLocaleTimeString('ar-SA', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Active vs Archived Tabs */}
          <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1">
            <button
              type="button"
              data-testid="tab-active-schedules"
              onClick={() => setActiveTab('active')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'active'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              الجداول النشطة ({activeSchedules.length})
            </button>
            <button
              type="button"
              data-testid="tab-archived-schedules"
              onClick={() => setActiveTab('archived')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'archived'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>الأرشيف ({archivedSchedules.length})</span>
            </button>
          </div>

          {isEditor && (
            <>
              <button
                type="button"
                data-testid="open-smart-schedule-import-btn"
                onClick={() => {
                  setShowSmartImport((v) => !v);
                  setShowCreateForm(false);
                  setError(null);
                  setSuccess(null);
                }}
                className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer border ${
                  showSmartImport
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-teal-600 text-teal-800 hover:bg-[#ECFDF5]'
                }`}
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {showSmartImport ? 'إغلاق الاستيراد الذكي' : 'استيراد ذكي من ملف / صور'}
                </span>
              </button>
              <button
                type="button"
                data-testid="open-create-class-schedule-btn"
                onClick={() => {
                  setShowCreateForm((v) => !v);
                  setShowSmartImport(false);
                  setError(null);
                  setSuccess(null);
                }}
                className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{showCreateForm ? 'إغلاق نموذج الإنشاء' : 'إنشاء جدول فصل جديد'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Feedback Alerts */}
      {error && (
        <div
          role="alert"
          data-testid="schedule-error-banner"
          className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div
          data-testid="schedule-success-banner"
          className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{success}</span>
        </div>
      )}

      {/* Smart AI Schedule Importer Panel */}
      {isEditor && showSmartImport && (
        <SmartScheduleImportPanel
          grades={grades}
          subjects={subjects}
          activeSchedules={activeSchedules}
          onScheduleApproved={async (newId) => {
            await loadSchedules();
            if (newId) {
              setActiveTab('active');
              setSelectedScheduleId(newId);
            }
            if (onScheduleChanged) await onScheduleChanged();
          }}
        />
      )}

      {/* Admin Create Class Schedule Form (Strict Class/Grade+Term Scope — NO individual student picker) */}
      {isEditor && showCreateForm && (
        <form
          onSubmit={handleCreateSchedule}
          data-testid="create-class-schedule-form"
          className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5"
        >
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                إنشاء جدول حصص مشترك لفصل دراسي
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                حدد الصف الدراسي والفصل الدراسي ثم أضف الحصص الأسبوعية. سيظهر هذا الجدول تلقائياً
                لجميع طلاب الصف.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                الصف / المستوى الدراسي *
              </label>
              <select
                data-testid="create-schedule-grade-select"
                value={createGradeId}
                onChange={(e) => setCreateGradeId(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-medium"
                required
              >
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                الفصل الدراسي *
              </label>
              <select
                data-testid="create-schedule-term-select"
                value={createTermId}
                onChange={(e) => setCreateTermId(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-medium"
                required
              >
                {(selectedCreateGrade?.terms || []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                عنوان الجدول (اختياري)
              </label>
              <input
                type="text"
                data-testid="create-schedule-title-input"
                value={createTitle}
                onChange={(e) => setCreateTitle(e.target.value)}
                placeholder={
                  selectedCreateGrade
                    ? `جدول ${selectedCreateGrade.name} — ${
                        selectedCreateGrade.terms.find((t) => t.id === createTermId)?.shortName ||
                        'الفصل الأول'
                      }`
                    : 'جدول الفصل الدراسي'
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                المنطقة الزمنية
              </label>
              <select
                value={createTimezone}
                onChange={(e) => setCreateTimezone(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              >
                <option value="Asia/Riyadh">توقيت الرياض (Asia/Riyadh)</option>
                <option value="Asia/Dubai">توقيت دبي (Asia/Dubai)</option>
                <option value="Africa/Cairo">توقيت القاهرة (Africa/Cairo)</option>
                <option value="UTC">التوقيت العالمي (UTC)</option>
              </select>
            </div>
          </div>

          {/* Duplicate Prevention Notice */}
          {existingDuplicateSchedule && (
            <div
              data-testid="duplicate-schedule-warning"
              className="p-4 rounded-2xl bg-[#FEF7E6] border border-amber-300/80 text-amber-950 text-xs flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    يوجد جدول حصص نشط بالفعل لهذا الصف والفصل الدراسي
                  </div>
                  <p className="text-[11px] opacity-90 mt-0.5">
                    يمنع النظام إنشاء جدول مكرر للفصل نفسه. يمكنك تعديل الجدول الحالي مباشرةً أو
                    أرشفته أولاً لإنشاء نسخة جديدة.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowCreateForm(false);
                  setActiveTab('active');
                  setFilterGradeId(0);
                  setSelectedScheduleId(existingDuplicateSchedule.id);
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                عرض الجدول الحالي
              </button>
            </div>
          )}

          {/* Initial Weekly Slots Builder */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  الحصص الأسبوعية ({draftSlots.length})
                </div>
                <p className="text-[11px] text-slate-500">
                  أضف حصص الأسبوع الآن (المادة، الدرس، اليوم، وقت البداية والنهاية) أو أضفها لاحقاً
                  من شاشة الجدول.
                </p>
              </div>
              <button
                type="button"
                data-testid="add-draft-slot-btn"
                onClick={handleAddDraftSlot}
                disabled={Boolean(existingDuplicateSchedule)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة حصة</span>
              </button>
            </div>

            {draftSlots.length > 0 && (
              <div className="space-y-2.5">
                {draftSlots.map((slot) => {
                  const slotSubj =
                    createAvailableSubjects.find((s) => s.id === slot.subjectId) ||
                    subjects.find((s) => s.id === slot.subjectId);
                  return (
                    <div
                      key={slot.tempId}
                      className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
                    >
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          اليوم
                        </label>
                        <select
                          value={slot.dayOfWeek}
                          onChange={(e) =>
                            handleUpdateDraftSlot(slot.tempId, {
                              dayOfWeek: Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                        >
                          {DAY_LABELS.map((label, idx) => (
                            <option key={idx} value={idx}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          المادة الدراسية
                        </label>
                        <select
                          value={slot.subjectId}
                          onChange={(e) =>
                            handleUpdateDraftSlot(slot.tempId, {
                              subjectId: Number(e.target.value),
                              lessonId: 0,
                            })
                          }
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                        >
                          <option value={0}>اختر المادة</option>
                          {createAvailableSubjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          الدرس
                        </label>
                        <select
                          value={slot.lessonId}
                          onChange={(e) =>
                            handleUpdateDraftSlot(slot.tempId, {
                              lessonId: Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                        >
                          <option value={0}>عام للمادة (أو اختر درساً)</option>
                          {(slotSubj?.lessons || []).map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3 grid grid-cols-2 gap-1.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            البداية
                          </label>
                          <input
                            type="time"
                            value={slot.startTime}
                            onChange={(e) =>
                              handleUpdateDraftSlot(slot.tempId, { startTime: e.target.value })
                            }
                            className="w-full px-2 py-2 rounded-xl border border-slate-200 bg-white text-xs tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            النهاية
                          </label>
                          <input
                            type="time"
                            value={slot.endTime}
                            onChange={(e) =>
                              handleUpdateDraftSlot(slot.tempId, { endTime: e.target.value })
                            }
                            className="w-full px-2 py-2 rounded-xl border border-slate-200 bg-white text-xs tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleRemoveDraftSlot(slot.tempId)}
                          aria-label="حذف الحصة"
                          className="p-2 rounded-xl text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              data-testid="submit-create-class-schedule-btn"
              disabled={busy || Boolean(existingDuplicateSchedule)}
              className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'جارٍ الحفظ...' : 'اعتماد ونشر جدول الفصل'}
            </button>
          </div>
        </form>
      )}

      {/* Main Content Layout: Class Schedule Selector + Full Weekly Timetable */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center text-sm text-slate-500">
          جارٍ تحميل جداول الحصص الدراسية...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left/Right Column: List of Class Schedules */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                {activeTab === 'active' ? 'جداول الفصول النشطة' : 'أرشيف الجداول السابقة'} (
                {visibleSchedules.length})
              </h3>
            </div>

            {isEditor && (
              <div>
                <select
                  aria-label="تصفية حسب الصف الدراسي"
                  value={filterGradeId}
                  onChange={(e) => setFilterGradeId(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  <option value={0}>جميع الصفوف الدراسية</option>
                  {grades.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {visibleSchedules.length === 0 ? (
              <div className="py-10 text-center space-y-2.5">
                <CalendarDays className="w-9 h-9 text-slate-300 mx-auto" />
                <div className="text-xs font-semibold text-slate-700">
                  {activeTab === 'active'
                    ? isEditor
                      ? 'لا توجد جداول فصول نشطة بعد.'
                      : 'لم يُنشر جدول حصص نشط لفصلك الدراسي بعد.'
                    : 'لا توجد جداول مؤرشفة حتى الآن.'}
                </div>
                {isEditor && activeTab === 'active' && (
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(true)}
                    className="mt-1 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    إنشاء أول جدول فصل
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[580px] overflow-y-auto">
                {visibleSchedules.map((sched) => {
                  const selected = selectedSchedule?.id === sched.id;
                  return (
                    <button
                      key={sched.id}
                      type="button"
                      data-testid={`class-schedule-card-${sched.id}`}
                      onClick={() => {
                        setSelectedScheduleId(sched.id);
                        setEditingEntryId(null);
                        setShowAddEntryForm(false);
                      }}
                      className={`w-full text-right p-4 rounded-2xl border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#ECFDF5] border-teal-600'
                          : 'bg-[#F8FAFC] border-slate-200/80 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">
                            {sched.gradeName}
                          </div>
                          <div className="text-[11px] font-medium text-teal-800 mt-0.5 truncate">
                            {sched.termName}
                          </div>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-lg shrink-0 ${
                            sched.status === 'active'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {sched.status === 'active' ? 'نشط' : 'مؤرشف'} · v{sched.versionNumber}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-600 mt-2 truncate">{sched.title}</div>

                      <div className="flex items-center justify-between gap-2 mt-2.5 pt-2 border-t border-slate-200/60 text-[11px] text-slate-500 tabular-nums">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-teal-700" />
                          {sched.entries.length} حصة أسبوعياً
                        </span>
                        <span className="flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          {sched.enrolledStudentsCount} طالب
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Detail Column: Shared Weekly Timetable Grid */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-3xl p-6 space-y-5 min-h-[460px]">
            {!selectedSchedule ? (
              <div className="py-20 text-center space-y-2.5">
                <CalendarDays className="w-10 h-10 text-slate-300 mx-auto" />
                <div className="text-sm font-bold text-slate-800">
                  {activeTab === 'active'
                    ? 'اختر فصلاً دراسياً لعرض جدوله الأسبوعي'
                    : 'اختر جدولاً مؤرشفاً للاطلاع على تفاصيله السابقة'}
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  يرتبط كل جدول حصص بالصف والفصل الدراسي مباشرةً ويظهر لجميع الطلاب المسجلين فيه.
                </p>
              </div>
            ) : (
              <>
                {/* Selected Schedule Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold text-slate-900">{selectedSchedule.title}</h3>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg ${
                          selectedSchedule.status === 'active'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {selectedSchedule.status === 'active'
                          ? `الجدول النشط · الإصدار ${selectedSchedule.versionNumber}`
                          : `مؤرشف · الإصدار ${selectedSchedule.versionNumber}`}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 mt-1.5">
                      <span className="font-semibold text-teal-800">
                        {selectedSchedule.gradeName} · {selectedSchedule.termName}
                      </span>
                      <span className="tabular-nums">
                        مشترك بين {selectedSchedule.enrolledStudentsCount} طالب مسجل في الصف
                      </span>
                      <span className="tabular-nums">التوقيت: {selectedSchedule.timezone}</span>
                    </div>
                  </div>

                  {isEditor && (
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedSchedule.status === 'active' ? (
                        <>
                          <button
                            type="button"
                            data-testid="open-add-entry-btn"
                            onClick={() => {
                              setShowAddEntryForm((v) => !v);
                              setEditingEntryId(null);
                              setError(null);
                            }}
                            className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>إضافة حصة</span>
                          </button>
                          <button
                            type="button"
                            data-testid="open-archive-schedule-btn"
                            onClick={() => {
                              setArchiveModalSchedule(selectedSchedule);
                              setArchiveReason('');
                            }}
                            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5 text-amber-700" />
                            <span>أرشفة الجدول</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          data-testid="restore-schedule-btn"
                          onClick={() => setRestoreConfirmSchedule(selectedSchedule)}
                          className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>استعادة كجدول نشط</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Archive Info Banner (for archived schedules) */}
                {selectedSchedule.status === 'archived' && (
                  <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900">سجل أرشيف (للقراءة فقط): </span>
                      <span>
                        {selectedSchedule.archiveReason || 'تم حفظ هذا الجدول كنسخة سابقة للرجوع إليها.'}
                      </span>
                    </div>
                    {selectedSchedule.archivedAt && (
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        تاريخ الأرشفة:{' '}
                        {new Date(selectedSchedule.archivedAt).toLocaleDateString('ar-SA')}
                      </span>
                    )}
                  </div>
                )}

                {/* Inline Add Period Form (Admin / Active Only) */}
                {isEditor && selectedSchedule.status === 'active' && showAddEntryForm && (
                  <form
                    onSubmit={handleAddEntry}
                    data-testid="add-entry-form"
                    className="p-4 rounded-2xl bg-[#F8FAFC] border border-teal-200 space-y-3.5"
                  >
                    <div className="flex items-center justify-between">
                      <div className="text-xs font-bold text-teal-900">
                        إضافة حصة أسبوعية جديدة لجدول {selectedSchedule.gradeName}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowAddEntryForm(false)}
                        className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          اليوم
                        </label>
                        <select
                          data-testid="entry-day-select"
                          value={newDayOfWeek}
                          onChange={(e) => setNewDayOfWeek(Number(e.target.value))}
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                        >
                          {DAY_LABELS.map((label, idx) => (
                            <option key={idx} value={idx}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          المادة الدراسية
                        </label>
                        <select
                          data-testid="entry-subject-select"
                          value={newSubjectId}
                          onChange={(e) => {
                            setNewSubjectId(Number(e.target.value));
                            setNewLessonId(0);
                          }}
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                        >
                          <option value={0}>اختر المادة</option>
                          {activeAvailableSubjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          الدرس
                        </label>
                        <select
                          data-testid="entry-lesson-select"
                          value={newLessonId}
                          onChange={(e) => setNewLessonId(Number(e.target.value))}
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                        >
                          <option value={0}>عام للمادة</option>
                          {(newEntrySubjectObj?.lessons || []).map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          وقت البداية
                        </label>
                        <input
                          type="time"
                          data-testid="entry-start-input"
                          value={newStartTime}
                          onChange={(e) => setNewStartTime(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs tabular-nums"
                          required
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          وقت النهاية
                        </label>
                        <input
                          type="time"
                          data-testid="entry-end-input"
                          value={newEndTime}
                          onChange={(e) => setNewEndTime(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs tabular-nums"
                          required
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        type="text"
                        value={newNotes}
                        onChange={(e) => setNewNotes(e.target.value)}
                        placeholder="ملاحظات اختيارية للحصة (مثال: مراجعة الفصل أو نشاط عملي)"
                        className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                      />
                      <button
                        type="submit"
                        data-testid="submit-entry-btn"
                        disabled={busy}
                        className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
                      >
                        {busy ? 'جارٍ الإضافة...' : 'حفظ الحصة لجميع طلاب الصف'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Weekly Timetable Days Grid */}
                {selectedSchedule.entries.length === 0 ? (
                  <div className="py-14 text-center space-y-2 border border-dashed border-slate-200 rounded-2xl">
                    <Clock className="w-8 h-8 text-slate-300 mx-auto" />
                    <div className="text-xs font-bold text-slate-700">
                      لا توجد حصص مضافة في هذا الجدول بعد
                    </div>
                    {isEditor && selectedSchedule.status === 'active' && (
                      <p className="text-[11px] text-slate-500">
                        اضغط على «إضافة حصة» لتوزيع المواد والدروس على أيام الأسبوع.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {daysToDisplay.map((dayIdx) => {
                      const dayEntries = selectedSchedule.entries.filter(
                        (e) => e.dayOfWeek === dayIdx
                      );
                      return (
                        <div
                          key={dayIdx}
                          className="rounded-2xl border border-slate-200/80 overflow-hidden"
                        >
                          <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-slate-200/70 flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-900">
                              {DAY_LABELS[dayIdx]}
                            </span>
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              {dayEntries.length === 0
                                ? 'لا توجد حصص'
                                : `${dayEntries.length} ${
                                    dayEntries.length === 1 ? 'حصة' : 'حصص'
                                  }`}
                            </span>
                          </div>

                          {dayEntries.length > 0 && (
                            <div className="divide-y divide-slate-100">
                              {dayEntries.map((entry) => {
                                const isEditingThis = editingEntryId === entry.id;
                                if (isEditingThis && isEditor) {
                                  return (
                                    <form
                                      key={entry.id}
                                      onSubmit={handleSaveEntryEdit}
                                      data-testid={`edit-entry-form-${entry.id}`}
                                      className="p-4 bg-[#FEF7E6]/60 space-y-3"
                                    >
                                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                                        <select
                                          value={editDayOfWeek}
                                          onChange={(e) =>
                                            setEditDayOfWeek(Number(e.target.value))
                                          }
                                          className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                                        >
                                          {DAY_LABELS.map((label, idx) => (
                                            <option key={idx} value={idx}>
                                              {label}
                                            </option>
                                          ))}
                                        </select>
                                        <select
                                          value={editSubjectId}
                                          onChange={(e) => {
                                            setEditSubjectId(Number(e.target.value));
                                            setEditLessonId(0);
                                          }}
                                          className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                                        >
                                          {activeAvailableSubjects.map((s) => (
                                            <option key={s.id} value={s.id}>
                                              {s.title}
                                            </option>
                                          ))}
                                        </select>
                                        <select
                                          value={editLessonId}
                                          onChange={(e) => setEditLessonId(Number(e.target.value))}
                                          className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                                        >
                                          <option value={0}>عام للمادة</option>
                                          {(editEntrySubjectObj?.lessons || []).map((l) => (
                                            <option key={l.id} value={l.id}>
                                              {l.title}
                                            </option>
                                          ))}
                                        </select>
                                        <input
                                          type="time"
                                          data-testid="edit-entry-start-input"
                                          value={editStartTime}
                                          onChange={(e) => setEditStartTime(e.target.value)}
                                          className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs tabular-nums"
                                          required
                                        />
                                        <input
                                          type="time"
                                          data-testid="edit-entry-end-input"
                                          value={editEndTime}
                                          onChange={(e) => setEditEndTime(e.target.value)}
                                          className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs tabular-nums"
                                          required
                                        />
                                      </div>

                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <input
                                          type="text"
                                          value={editNotes}
                                          onChange={(e) => setEditNotes(e.target.value)}
                                          placeholder="ملاحظات الحصة"
                                          className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                                        />
                                        <div className="flex items-center gap-2">
                                          <button
                                            type="button"
                                            onClick={() => setEditingEntryId(null)}
                                            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-600 cursor-pointer"
                                          >
                                            إلغاء
                                          </button>
                                          <button
                                            type="submit"
                                            data-testid="save-entry-edit-btn"
                                            disabled={busy}
                                            className="px-3.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                                          >
                                            <Save className="w-3.5 h-3.5" />
                                            <span>حفظ التعديل</span>
                                          </button>
                                        </div>
                                      </div>
                                    </form>
                                  );
                                }

                                return (
                                  <div
                                    key={entry.id}
                                    data-testid={`schedule-entry-${entry.id}`}
                                    className="p-3.5 sm:px-4 flex flex-wrap items-center justify-between gap-3 bg-white hover:bg-slate-50/70 transition-colors"
                                  >
                                    <div className="flex items-center gap-3 min-w-0">
                                      <span
                                        className="w-1.5 h-10 rounded-full shrink-0"
                                        style={{
                                          backgroundColor: entry.subjectColor || '#0F766E',
                                        }}
                                      />
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="text-sm font-bold text-slate-900">
                                            {entry.subjectTitle}
                                          </span>
                                          {entry.lessonTitle && (
                                            <span className="text-xs text-slate-600">
                                              — {entry.lessonTitle}
                                            </span>
                                          )}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-0.5 tabular-nums">
                                          <span className="font-mono-tabular font-semibold text-teal-800">
                                            {entry.startTime} – {entry.endTime}
                                          </span>
                                          {entry.teacherName && (
                                            <span className="text-slate-600 font-medium">
                                              · المعلم: {entry.teacherName}
                                            </span>
                                          )}
                                          {entry.notes && (
                                            <span className="text-slate-500">· {entry.notes}</span>
                                          )}
                                        </div>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                      {!isEditor && onOpenLesson && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onOpenLesson(entry.subjectId, entry.lessonId)
                                          }
                                          className="px-3 py-1.5 rounded-xl bg-[#ECFDF5] hover:bg-teal-100 text-teal-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                                        >
                                          <BookOpen className="w-3.5 h-3.5" />
                                          <span>فتح المادة</span>
                                        </button>
                                      )}

                                      {isEditor && selectedSchedule.status === 'active' && (
                                        <>
                                          <button
                                            type="button"
                                            data-testid={`edit-entry-btn-${entry.id}`}
                                            onClick={() => startEditingEntry(entry)}
                                            className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-teal-800 cursor-pointer"
                                            title="تعديل موعد أو مادة الحصة"
                                            aria-label="تعديل الحصة"
                                          >
                                            <Edit3 className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            data-testid={`delete-entry-btn-${entry.id}`}
                                            onClick={() =>
                                              setDeleteEntryTarget({
                                                scheduleId: selectedSchedule.id,
                                                entry,
                                              })
                                            }
                                            className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-700 cursor-pointer"
                                            title="حذف الحصة"
                                            aria-label="حذف الحصة"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Archive Schedule Modal */}
      {archiveModalSchedule && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          dir="rtl"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleArchiveSchedule}
            className="w-full max-w-md rounded-3xl bg-white border border-slate-200 shadow-xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">أرشفة جدول الفصل الدراسي</h3>
                <p className="text-xs text-slate-500 mt-1">
                  سيُحفظ «{archiveModalSchedule.title}» بجميع حصصه في الأرشيف للرجوع إليه لاحقاً،
                  وستتمكن بعد ذلك من إنشاء جدول نشط جديد لهذا الفصل.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setArchiveModalSchedule(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                سبب الأرشفة (اختياري)
              </label>
              <input
                type="text"
                data-testid="archive-reason-input"
                value={archiveReason}
                onChange={(e) => setArchiveReason(e.target.value)}
                placeholder="مثال: تحديث مواعيد منتصف الفصل الدراسي"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setArchiveModalSchedule(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                data-testid="confirm-archive-schedule-btn"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'جارٍ الأرشفة...' : 'تأكيد الأرشفة'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Restore Archived Schedule */}
      <ConfirmDialog
        open={Boolean(restoreConfirmSchedule)}
        title="استعادة جدول من الأرشيف"
        description={
          restoreConfirmSchedule
            ? `سيتم تفعيل «${restoreConfirmSchedule.title}» كجدول نشط لجميع طلاب ${restoreConfirmSchedule.gradeName}. إذا كان هناك جدول نشط حالياً لنفس الفصل فسيُؤرشف تلقائياً دون فقدان أي بيانات.`
            : ''
        }
        confirmLabel="استعادة وتفعيل"
        cancelLabel="إلغاء"
        loading={busy}
        onCancel={() => setRestoreConfirmSchedule(null)}
        onConfirm={handleConfirmRestore}
      />

      {/* Confirm Delete Entry */}
      <ConfirmDialog
        open={Boolean(deleteEntryTarget)}
        title="حذف الحصة من جدول الفصل"
        description={
          deleteEntryTarget
            ? `هل تريد حذف حصة ${deleteEntryTarget.entry.subjectTitle} (${
                DAY_LABELS[deleteEntryTarget.entry.dayOfWeek]
              } ${deleteEntryTarget.entry.startTime}–${
                deleteEntryTarget.entry.endTime
              })؟ سيُزال الموعد تلقائياً من جدول جميع طلاب الفصل.`
            : ''
        }
        confirmLabel="حذف الحصة"
        cancelLabel="إلغاء"
        danger
        loading={busy}
        onCancel={() => setDeleteEntryTarget(null)}
        onConfirm={handleConfirmDeleteEntry}
      />
    </div>
  );
};
