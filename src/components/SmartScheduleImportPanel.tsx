import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  Loader2,
  Plus,
  Save,
  Trash2,
  Users,
} from 'lucide-react';
import {
  apiFetch,
  downloadProtectedAsset,
  generateIdempotencyKey,
} from '../lib/api';
import type {
  ClassScheduleItem,
  ExtractedScheduleDraft,
  ExtractedScheduleSlot,
  GradeLevelItem,
  SmartImportJobItem,
  SubjectItem,
} from '../types';
import { SmartFileDropzone } from './SmartFileDropzone';

interface SmartScheduleImportPanelProps {
  grades: GradeLevelItem[];
  subjects: SubjectItem[];
  activeSchedules: ClassScheduleItem[];
  onScheduleApproved: (newScheduleId?: number) => Promise<void>;
}

const DAY_OPTIONS = [
  { value: 0, label: 'الأحد' },
  { value: 1, label: 'الإثنين' },
  { value: 2, label: 'الثلاثاء' },
  { value: 3, label: 'الأربعاء' },
  { value: 4, label: 'الخميس' },
  { value: 5, label: 'الجمعة' },
  { value: 6, label: 'السبت' },
];

export const SmartScheduleImportPanel: React.FC<SmartScheduleImportPanelProps> = ({
  grades,
  subjects,
  activeSchedules,
  onScheduleApproved,
}) => {
  const [jobs, setJobs] = useState<SmartImportJobItem[]>([]);
  const [activeJob, setActiveJob] = useState<SmartImportJobItem | null>(null);
  const [draft, setDraft] = useState<ExtractedScheduleDraft | null>(null);
  const [replaceExistingActive, setReplaceExistingActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    try {
      const res = await apiFetch<{ jobs: SmartImportJobItem[] }>(
        '/api/smart-imports?type=class_schedule'
      );
      setJobs(res.jobs || []);
    } catch {
      // ignore initial history load error
    }
  }, []);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const openJobForReview = (job: SmartImportJobItem) => {
    setError(null);
    setSuccess(null);
    setReplaceExistingActive(false);
    setActiveJob(job);
    const active = job.activeDraft as ExtractedScheduleDraft | null;
    if (active) {
      setDraft(JSON.parse(JSON.stringify(active)) as ExtractedScheduleDraft);
    } else {
      setDraft(null);
    }
  };

  const selectedGrade = useMemo(
    () => grades.find((g) => g.id === draft?.gradeLevelId) || null,
    [grades, draft?.gradeLevelId]
  );

  const existingActiveForClass = useMemo(() => {
    if (!draft?.gradeLevelId || !draft?.academicTermId) return null;
    return (
      activeSchedules.find(
        (s) =>
          s.gradeLevelId === draft.gradeLevelId &&
          s.academicTermId === draft.academicTermId
      ) || null
    );
  }, [activeSchedules, draft?.gradeLevelId, draft?.academicTermId]);

  const scopedSubjects = useMemo(() => {
    if (!draft?.gradeLevelId) return subjects;
    const byGrade = subjects.filter((s) => s.gradeLevelId === draft.gradeLevelId);
    return byGrade.length > 0 ? byGrade : subjects;
  }, [subjects, draft?.gradeLevelId]);

  const updateSlot = (
    idx: number,
    updater: (slot: ExtractedScheduleSlot) => ExtractedScheduleSlot
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        slots: prev.slots.map((s, i) => (i === idx ? updater(s) : s)),
      };
    });
  };

  const removeSlot = (idx: number) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        slots: prev.slots
          .filter((_, i) => i !== idx)
          .map((s, i) => ({ ...s, orderIndex: i + 1 })),
      };
    });
  };

  const addSlot = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next: ExtractedScheduleSlot = {
        orderIndex: prev.slots.length + 1,
        dayOfWeek: 0,
        dayNameRaw: 'الأحد',
        periodLabel: `الحصة ${prev.slots.length + 1}`,
        startTime: '08:00',
        endTime: '08:45',
        subjectNameRaw: '',
        subjectId: scopedSubjects[0]?.id ?? null,
        lessonNameRaw: '',
        lessonId: null,
        teacherName: '',
        notes: '',
        sourcePage: null,
        uncertainFields: [],
        reviewNote: '',
      };
      return { ...prev, slots: [...prev.slots, next] };
    });
  };

  const handleSaveDraft = async () => {
    if (!activeJob || !draft) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ job: SmartImportJobItem }>(
        `/api/smart-imports/${activeJob.id}/draft`,
        {
          method: 'PATCH',
          body: JSON.stringify({ draft }),
        }
      );
      setActiveJob(res.job);
      if (res.job.activeDraft) {
        setDraft(res.job.activeDraft as ExtractedScheduleDraft);
      }
      await loadJobs();
      setSuccess('تم حفظ التعديلات وإعادة فحص التعارضات الزمنية.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ مسودة الجدول.');
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async () => {
    if (!activeJob || !draft) return;
    if (existingActiveForClass && !replaceExistingActive) {
      setError(
        'يوجد جدول حصص نشط بالفعل لهذا الصف والفصل الدراسي. فعّل خيار «أرشفة الجدول النشط الحالي واستبداله» للمتابعة بدون تكرار.'
      );
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{
        schedule: { id: number; title: string };
        archivedScheduleId: number | null;
        job: SmartImportJobItem;
      }>(`/api/smart-imports/${activeJob.id}/approve`, {
        method: 'POST',
        idempotencyKey: generateIdempotencyKey(`approve_sched_${activeJob.id}`),
        body: JSON.stringify({ draft, replaceExistingActive }),
      });
      setActiveJob(res.job);
      setDraft(null);
      setReplaceExistingActive(false);
      await loadJobs();
      await onScheduleApproved(res.schedule.id);
      setSuccess(
        res.archivedScheduleId
          ? `تمت أرشفة الجدول السابق واعتماد «${res.schedule.title}» كجدول مشترك جديد لجميع طلاب الصف.`
          : `تم اعتماد وتفعيل «${res.schedule.title}» كجدول مشترك لجميع طلاب الصف بنجاح.`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر اعتماد جدول الحصص.');
    } finally {
      setBusy(false);
    }
  };

  const handleDiscard = async () => {
    if (!activeJob) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/smart-imports/${activeJob.id}`, { method: 'DELETE' });
      setActiveJob(null);
      setDraft(null);
      await loadJobs();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إلغاء المسودة.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="smart-schedule-import-panel">
      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
        <strong className="text-slate-900">شفافية الاستخراج والمراجعة البشرية الإلزامية:</strong>{' '}
        تُستخرج الحصص والأوقات من الملف عبر تحليل سحابي (يتطلب اتصالاً بالإنترنت) مع تنبيهك لأي تعارضات زمنية أو أسماء مواد غير مؤكدة، ولا ينعكس الجدول على حسابات الطلاب إلا بعد مراجعتك واعتمادك اليدوي.
      </div>
      <SmartFileDropzone
        importType="class_schedule"
        jobs={jobs}
        activeJobId={activeJob?.id ?? null}
        onJobAnalyzed={openJobForReview}
        onSelectJob={openJobForReview}
        onRefreshJobs={loadJobs}
      />

      {error && (
        <div
          role="alert"
          data-testid="smart-schedule-error"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div
          data-testid="smart-schedule-success"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{success}</span>
        </div>
      )}

      {activeJob && draft && activeJob.status !== 'approved' && (
        <div
          data-testid="smart-schedule-review-form"
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                مراجعة جدول الحصص المستورد قبل الاعتماد
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-teal-700" />
                <span>
                  يُعتمد جدول واحد فقط للفصل الدراسي المختار وينعكس تلقائيًا على حسابات جميع طلاب الصف.
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeJob.files.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() =>
                    downloadProtectedAsset(f.downloadUrl, f.originalFilename).catch(() => {})
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-teal-700" />
                  <span>صفحة {f.pageOrder}: {f.originalFilename}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Issues & Time Conflict Summary */}
          {draft.issues.length > 0 && (
            <div
              data-testid="smart-schedule-issues-box"
              className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>تنبيهات وفحص التعارضات ({draft.issues.length} ملاحظة)</span>
              </div>
              <ul className="space-y-1 text-xs text-amber-900 list-disc list-inside">
                {draft.issues.slice(0, 8).map((iss) => (
                  <li key={iss.id}>{iss.message}</li>
                ))}
                {draft.issues.length > 8 && (
                  <li>وملاحظات إضافية موضحة على صفوف الحصص أدناه.</li>
                )}
              </ul>
            </div>
          )}

          {/* Class Scope Header (Grade + Term + Title — NO individual student picker) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                الصف / المستوى الدراسي *
                {draft.gradeNameRaw && (
                  <span className="text-[11px] font-normal text-slate-500 mr-1">
                    (المستخرج: {draft.gradeNameRaw})
                  </span>
                )}
              </label>
              <select
                data-testid="smart-sched-grade-select"
                value={draft.gradeLevelId ?? 0}
                onChange={(e) => {
                  const nextGradeId = Number(e.target.value) || null;
                  const g = grades.find((item) => item.id === nextGradeId);
                  setDraft({
                    ...draft,
                    gradeLevelId: nextGradeId,
                    academicTermId: g?.terms[0]?.id ?? null,
                  });
                }}
                className={`w-full px-3 py-2 rounded-xl border text-xs ${
                  !draft.gradeLevelId
                    ? 'border-amber-400 bg-amber-50/50'
                    : 'border-slate-200 bg-[#F8FAFC]'
                }`}
              >
                <option value={0}>— اختر الصف الدراسي —</option>
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                الفصل الدراسي *
                {draft.termNameRaw && (
                  <span className="text-[11px] font-normal text-slate-500 mr-1">
                    (المستخرج: {draft.termNameRaw})
                  </span>
                )}
              </label>
              <select
                data-testid="smart-sched-term-select"
                value={draft.academicTermId ?? 0}
                onChange={(e) =>
                  setDraft({ ...draft, academicTermId: Number(e.target.value) || null })
                }
                className={`w-full px-3 py-2 rounded-xl border text-xs ${
                  !draft.academicTermId
                    ? 'border-amber-400 bg-amber-50/50'
                    : 'border-slate-200 bg-[#F8FAFC]'
                }`}
              >
                <option value={0}>— اختر الفصل الدراسي —</option>
                {(selectedGrade?.terms || []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                عنوان الجدول المشترك
              </label>
              <input
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="مثال: جدول حصص الصف الخامس — الفصل الأول"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              />
            </div>
          </div>

          {/* Existing Active Schedule Protection Banner (Zero Duplicate Active Schedules) */}
          {existingActiveForClass && (
            <div
              data-testid="smart-sched-existing-active-warning"
              className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-2.5"
            >
              <div className="flex items-start gap-2 text-xs text-amber-950">
                <Archive className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    يوجد جدول حصص نشط بالفعل لهذا الصف والفصل: «{existingActiveForClass.title}»
                  </div>
                  <div className="text-amber-900 mt-0.5">
                    يُمنع وجود أكثر من جدول نشط للفصل الدراسي نفسه. يمكنك أرشفة الجدول الحالي تلقائيًا والاحتفاظ به في الأرشيف ثم تفعيل هذا الجدول الجديد بدلاً منه.
                  </div>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-amber-950 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="smart-sched-replace-checkbox"
                  checked={replaceExistingActive}
                  onChange={(e) => setReplaceExistingActive(e.target.checked)}
                />
                <span>أرشفة الجدول النشط الحالي واستبداله بهذا الجدول المستورد عند الاعتماد</span>
              </label>
            </div>
          )}

          {/* Extracted Weekly Slots Editor */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 tabular-nums">
                الحصص الأسبوعية المستخرجة ({draft.slots.length})
              </h4>
              <button
                type="button"
                onClick={addSlot}
                className="px-3 py-1.5 rounded-lg bg-[#F8FAFC] border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-teal-800 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة حصة</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {draft.slots.map((slot, idx) => {
                const slotIssues = draft.issues.filter((i) => i.itemIndex === idx);
                const hasIssue = slotIssues.length > 0 || !slot.subjectId || !slot.startTime || !slot.endTime || slot.dayOfWeek === null;
                const subjObj = subjects.find((s) => s.id === slot.subjectId) || null;

                return (
                  <div
                    key={idx}
                    data-testid={`smart-sched-slot-${idx}`}
                    className={`p-3.5 rounded-xl border space-y-2.5 ${
                      hasIssue
                        ? 'bg-amber-50/40 border-amber-300'
                        : 'bg-[#F8FAFC] border-slate-200/80'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-bold text-slate-900 tabular-nums">
                          حصة #{idx + 1}
                        </span>
                        {slot.periodLabel && (
                          <span className="text-slate-500">({slot.periodLabel})</span>
                        )}
                        {!slot.subjectId && slot.subjectNameRaw && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-950 border border-amber-300 font-semibold">
                            المادة في الملف: {slot.subjectNameRaw} — اختر المطابق
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeSlot(idx)}
                        className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-rose-700 cursor-pointer"
                        aria-label="حذف الحصة"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {slotIssues.length > 0 && (
                      <div className="text-[11px] text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                        {slotIssues.map((si) => si.message).join(' · ')}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          اليوم
                        </label>
                        <select
                          value={slot.dayOfWeek ?? -1}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            updateSlot(idx, (cur) => ({
                              ...cur,
                              dayOfWeek: v >= 0 ? v : null,
                            }));
                          }}
                          className={`w-full px-2.5 py-1.5 rounded-lg border text-xs ${
                            slot.dayOfWeek === null
                              ? 'border-amber-400 bg-amber-50'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <option value={-1}>اختر اليوم</option>
                          {DAY_OPTIONS.map((d) => (
                            <option key={d.value} value={d.value}>
                              {d.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          المادة الدراسية
                        </label>
                        <select
                          value={slot.subjectId ?? 0}
                          onChange={(e) =>
                            updateSlot(idx, (cur) => ({
                              ...cur,
                              subjectId: Number(e.target.value) || null,
                              lessonId: null,
                            }))
                          }
                          className={`w-full px-2.5 py-1.5 rounded-lg border text-xs ${
                            !slot.subjectId
                              ? 'border-amber-400 bg-amber-50'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <option value={0}>— اختر المادة —</option>
                          {scopedSubjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.title}
                            </option>
                          ))}
                          {scopedSubjects.length < subjects.length && (
                            <optgroup label="مواد أخرى في المنصة">
                              {subjects
                                .filter((s) => !scopedSubjects.some((sc) => sc.id === s.id))
                                .map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.title} ({s.gradeName || s.gradeLevel})
                                  </option>
                                ))}
                            </optgroup>
                          )}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          من (البداية)
                        </label>
                        <input
                          type="time"
                          value={slot.startTime}
                          onChange={(e) =>
                            updateSlot(idx, (cur) => ({ ...cur, startTime: e.target.value }))
                          }
                          className={`w-full px-2.5 py-1.5 rounded-lg border text-xs tabular-nums ${
                            !slot.startTime
                              ? 'border-amber-400 bg-amber-50'
                              : 'border-slate-200 bg-white'
                          }`}
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          إلى (النهاية)
                        </label>
                        <input
                          type="time"
                          value={slot.endTime}
                          onChange={(e) =>
                            updateSlot(idx, (cur) => ({ ...cur, endTime: e.target.value }))
                          }
                          className={`w-full px-2.5 py-1.5 rounded-lg border text-xs tabular-nums ${
                            !slot.endTime
                              ? 'border-amber-400 bg-amber-50'
                              : 'border-slate-200 bg-white'
                          }`}
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          اسم المعلم (اختياري)
                        </label>
                        <input
                          type="text"
                          value={slot.teacherName}
                          onChange={(e) =>
                            updateSlot(idx, (cur) => ({ ...cur, teacherName: e.target.value }))
                          }
                          placeholder="أ. ..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <select
                          value={slot.lessonId ?? 0}
                          onChange={(e) =>
                            updateSlot(idx, (cur) => ({
                              ...cur,
                              lessonId: Number(e.target.value) || null,
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                        >
                          <option value={0}>
                            {slot.lessonNameRaw
                              ? `درس عام للمادة (المستخرج: ${slot.lessonNameRaw})`
                              : 'درس عام للمادة (اختياري)'}
                          </option>
                          {(subjObj?.lessons || []).map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <input
                        type="text"
                        value={slot.notes}
                        onChange={(e) =>
                          updateSlot(idx, (cur) => ({ ...cur, notes: e.target.value }))
                        }
                        placeholder="ملاحظات الحصة أو رقم القاعة (اختياري)"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Explicit Approval Bar */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveDraft}
                className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ التعديلات وفحص التعارضات</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDiscard}
                className="px-3.5 py-2.5 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                إلغاء المسودة
              </button>
            </div>

            <button
              type="button"
              disabled={busy}
              data-testid="smart-sched-approve-btn"
              onClick={handleApprove}
              className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>
                {existingActiveForClass && replaceExistingActive
                  ? 'أرشفة القديم واعتماد الجدول المشترك الجديد'
                  : 'اعتماد وتفعيل الجدول المشترك للفصل'}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
