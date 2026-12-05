import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  Loader2,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import {
  apiFetch,
  downloadProtectedAsset,
  generateIdempotencyKey,
} from '../lib/api';
import type {
  ExtractedAssessmentDraft,
  ExtractedAssessmentQuestion,
  SmartImportJobItem,
  SubjectItem,
} from '../types';
import { SmartFileDropzone } from './SmartFileDropzone';

interface SmartAssessmentImportPanelProps {
  subjects: SubjectItem[];
  onAssessmentApproved: () => Promise<void>;
}

const QUESTION_TYPE_LABELS: Record<ExtractedAssessmentQuestion['type'], string> = {
  mcq: 'اختيار من متعدد',
  true_false: 'صح / خطأ',
  short_answer: 'إجابة قصيرة',
  ordering: 'ترتيب',
  matching: 'مطابقة',
  open_ended: 'مقالي / مفتوح',
};

export const SmartAssessmentImportPanel: React.FC<SmartAssessmentImportPanelProps> = ({
  subjects,
  onAssessmentApproved,
}) => {
  const [jobs, setJobs] = useState<SmartImportJobItem[]>([]);
  const [activeJob, setActiveJob] = useState<SmartImportJobItem | null>(null);
  const [draft, setDraft] = useState<ExtractedAssessmentDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    try {
      const res = await apiFetch<{ jobs: SmartImportJobItem[] }>(
        '/api/smart-imports?type=assessment'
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
    setActiveJob(job);
    const active = job.activeDraft as ExtractedAssessmentDraft | null;
    if (active) {
      setDraft(JSON.parse(JSON.stringify(active)) as ExtractedAssessmentDraft);
    } else {
      setDraft(null);
    }
  };

  const updateQuestion = (
    idx: number,
    updater: (q: ExtractedAssessmentQuestion) => ExtractedAssessmentQuestion
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        questions: prev.questions.map((q, i) => (i === idx ? updater(q) : q)),
      };
    });
  };

  const moveQuestion = (idx: number, dir: -1 | 1) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.questions.length) return prev;
      const copy = [...prev.questions];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return {
        ...prev,
        questions: copy.map((q, i) => ({ ...q, orderIndex: i + 1 })),
      };
    });
  };

  const removeQuestion = (idx: number) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        questions: prev.questions
          .filter((_, i) => i !== idx)
          .map((q, i) => ({ ...q, orderIndex: i + 1 })),
      };
    });
  };

  const addManualQuestion = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next: ExtractedAssessmentQuestion = {
        orderIndex: prev.questions.length + 1,
        type: 'mcq',
        prompt: '',
        options: ['الخيار الأول', 'الخيار الثاني', 'الخيار الثالث'],
        correctAnswer: null,
        hasExplicitAnswerInFile: false,
        marks: 1,
        skillTag: 'فهم المفهوم',
        difficulty: 'medium',
        explanation: '',
        sourcePage: null,
        uncertainFields: [],
        reviewNote: '',
      };
      return { ...prev, questions: [...prev.questions, next] };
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
        setDraft(res.job.activeDraft as ExtractedAssessmentDraft);
      }
      await loadJobs();
      setSuccess('تم حفظ تعديلاتك على المسودة بنجاح.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ المسودة.');
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async (publishStatus: 'draft' | 'published') => {
    if (!activeJob || !draft) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{
        assessment: { id: number; title: string };
        job: SmartImportJobItem;
      }>(`/api/smart-imports/${activeJob.id}/approve`, {
        method: 'POST',
        idempotencyKey: generateIdempotencyKey(`approve_asm_${activeJob.id}`),
        body: JSON.stringify({ draft, publishStatus }),
      });
      setActiveJob(res.job);
      setDraft(null);
      await loadJobs();
      await onAssessmentApproved();
      setSuccess(
        publishStatus === 'published'
          ? `تم اعتماد الاختبار «${res.assessment.title}» ونشره للطلاب بنجاح.`
          : `تم اعتماد الاختبار «${res.assessment.title}» وحفظه كمسودة في بنك الاختبارات.`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر اعتماد الاختبار.');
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

  const selectedSubject = subjects.find((s) => s.id === draft?.subjectId) || null;
  const missingAnswersCount = (draft?.questions || []).filter(
    (q) => q.type !== 'open_ended' && (q.correctAnswer === null || q.correctAnswer === '')
  ).length;

  return (
    <div className="space-y-5" data-testid="smart-assessment-import-panel">
      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
        <strong className="text-slate-900">شفافية الاستخراج والمراجعة البشرية الإلزامية:</strong>{' '}
        يستخرج النظام الأسئلة من الملفات المرفوعة عبر معالجة سحابية (يتطلب اتصالاً بالإنترنت) ويميّز الحقول غير المؤكدة أو التي لم ترد إجابتها صراحةً في الملف، ولا يُحفظ أو يُنشر أي اختبار للطلاب قبل مراجعتك البشرية واعتمادك الصريح.
      </div>
      <SmartFileDropzone
        importType="assessment"
        jobs={jobs}
        activeJobId={activeJob?.id ?? null}
        onJobAnalyzed={openJobForReview}
        onSelectJob={openJobForReview}
        onRefreshJobs={loadJobs}
      />

      {error && (
        <div
          role="alert"
          data-testid="smart-assessment-error"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div
          data-testid="smart-assessment-success"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{success}</span>
        </div>
      )}

      {activeJob && draft && activeJob.status !== 'approved' && (
        <div
          data-testid="smart-assessment-review-form"
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                مراجعة الاختبار المستورد قبل الاعتماد
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                لن يتم نشر الاختبار أو إظهاره للطلاب إلا بعد مراجعتك للأسئلة والإجابات والضغط على الاعتماد.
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

          {/* Issues & Anti-Hallucination Review Summary */}
          {(draft.issues.length > 0 || missingAnswersCount > 0) && (
            <div
              data-testid="smart-assessment-issues-box"
              className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  تنبيهات المراجعة البشرية ({draft.issues.length} ملاحظة
                  {missingAnswersCount > 0
                    ? ` · ${missingAnswersCount} سؤال بحاجة لتحديد الإجابة الصحيحة يدويًا`
                    : ''}
                  )
                </span>
              </div>
              <ul className="space-y-1 text-xs text-amber-900 list-disc list-inside">
                {draft.issues.slice(0, 8).map((iss) => (
                  <li key={iss.id}>{iss.message}</li>
                ))}
                {draft.issues.length > 8 && (
                  <li>وملاحظات إضافية موضحة على بطاقات الأسئلة أدناه.</li>
                )}
              </ul>
            </div>
          )}

          {/* Extracted Metadata Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2 lg:col-span-1">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                عنوان الاختبار *
              </label>
              <input
                type="text"
                data-testid="smart-asm-title-input"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="أدخل عنوان الاختبار"
                className={`w-full px-3 py-2 rounded-xl border text-xs ${
                  !draft.title.trim()
                    ? 'border-rose-300 bg-rose-50/40'
                    : 'border-slate-200 bg-[#F8FAFC]'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                المادة الدراسية *
                {draft.subjectNameRaw && (
                  <span className="text-[11px] font-normal text-slate-500 mr-1">
                    (المستخرجة: {draft.subjectNameRaw})
                  </span>
                )}
              </label>
              <select
                data-testid="smart-asm-subject-select"
                value={draft.subjectId ?? 0}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    subjectId: Number(e.target.value) || null,
                    lessonId: null,
                  })
                }
                className={`w-full px-3 py-2 rounded-xl border text-xs ${
                  !draft.subjectId
                    ? 'border-amber-400 bg-amber-50/50'
                    : 'border-slate-200 bg-[#F8FAFC]'
                }`}
              >
                <option value={0}>— اختر المادة الدراسية —</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.gradeName || s.gradeLevel})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                الدرس المرتبط (اختياري)
              </label>
              <select
                value={draft.lessonId ?? 0}
                onChange={(e) =>
                  setDraft({ ...draft, lessonId: Number(e.target.value) || null })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              >
                <option value={0}>اختبار عام للمادة</option>
                {(selectedSubject?.lessons || []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Detected Grade / Term raw info + Numeric settings */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                المدة (دقيقة)
              </label>
              <input
                type="number"
                min={5}
                value={draft.durationMinutes ?? 15}
                onChange={(e) =>
                  setDraft({ ...draft, durationMinutes: Number(e.target.value) || 15 })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                درجة النجاح %
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={draft.passingScore}
                onChange={(e) =>
                  setDraft({ ...draft, passingScore: Number(e.target.value) || 60 })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                المحاولات
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={draft.maxAttempts}
                onChange={(e) =>
                  setDraft({ ...draft, maxAttempts: Number(e.target.value) || 3 })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                الصف والفصل (من الملف)
              </label>
              <div className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600 truncate">
                {[draft.gradeNameRaw, draft.termNameRaw].filter(Boolean).join(' · ') || 'غير مذكور'}
              </div>
            </div>
          </div>

          {/* Instructions */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              تعليمات الاختبار (تظهر للطالب قبل البدء)
            </label>
            <textarea
              rows={2}
              value={draft.instructions}
              onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
              placeholder="مثال: أجب عن جميع الأسئلة التالية بعناية..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
            />
          </div>

          {/* Extracted Ordered Questions */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 tabular-nums">
                الأسئلة المستخرجة بالترتيب ({draft.questions.length})
              </h4>
              <button
                type="button"
                onClick={addManualQuestion}
                className="px-3 py-1.5 rounded-lg bg-[#F8FAFC] border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-teal-800 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة سؤال جديد</span>
              </button>
            </div>

            {draft.questions.map((q, idx) => {
              const needsAnswer =
                q.type !== 'open_ended' &&
                (q.correctAnswer === null || String(q.correctAnswer).trim() === '');
              const hasWarning = needsAnswer || q.uncertainFields.length > 0 || Boolean(q.reviewNote);

              return (
                <div
                  key={idx}
                  data-testid={`smart-asm-question-${idx}`}
                  className={`p-4 rounded-2xl border space-y-3 ${
                    hasWarning
                      ? 'bg-amber-50/30 border-amber-300'
                      : 'bg-[#F8FAFC] border-slate-200/80'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-xs font-bold text-slate-900 tabular-nums">
                        سؤال {idx + 1}
                      </span>
                      {q.sourcePage && (
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          صفحة {q.sourcePage}
                        </span>
                      )}
                      {needsAnswer && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-amber-100 text-amber-950 border border-amber-300">
                          الإجابة غير موجودة في الملف — حددها يدويًا
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveQuestion(idx, -1)}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40 cursor-pointer"
                        aria-label="تحريك السؤال للأعلى"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draft.questions.length - 1}
                        onClick={() => moveQuestion(idx, 1)}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40 cursor-pointer"
                        aria-label="تحريك السؤال للأسفل"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeQuestion(idx)}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-rose-700 cursor-pointer"
                        aria-label="حذف السؤال"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {q.reviewNote && (
                    <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                      ملاحظة الذكاء الاصطناعي: {q.reviewNote}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <select
                      value={q.type}
                      onChange={(e) =>
                        updateQuestion(idx, (cur) => ({
                          ...cur,
                          type: e.target.value as ExtractedAssessmentQuestion['type'],
                        }))
                      }
                      className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                    >
                      {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={q.marks ?? 1}
                      onChange={(e) =>
                        updateQuestion(idx, (cur) => ({
                          ...cur,
                          marks: Number(e.target.value) || 1,
                        }))
                      }
                      placeholder="الدرجة"
                      className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs tabular-nums"
                    />
                    <input
                      type="text"
                      value={q.skillTag}
                      onChange={(e) =>
                        updateQuestion(idx, (cur) => ({ ...cur, skillTag: e.target.value }))
                      }
                      placeholder="المهارة المقاسة"
                      className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      نص السؤال
                    </label>
                    <textarea
                      rows={2}
                      value={q.prompt}
                      onChange={(e) =>
                        updateQuestion(idx, (cur) => ({ ...cur, prompt: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                    />
                  </div>

                  {q.type === 'mcq' && (
                    <div className="space-y-2">
                      <label className="block text-[11px] font-semibold text-slate-600">
                        خيارات الإجابة (اختر الدائرة بجانب الإجابة الصحيحة)
                      </label>
                      {q.options.map((opt, optIdx) => {
                        const isCorrect =
                          q.correctAnswer !== null && String(q.correctAnswer).trim() === opt.trim();
                        return (
                          <div key={optIdx} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`smart_q_ans_${idx}`}
                              checked={isCorrect}
                              onChange={() =>
                                updateQuestion(idx, (cur) => ({
                                  ...cur,
                                  correctAnswer: opt,
                                  hasExplicitAnswerInFile: true,
                                  uncertainFields: cur.uncertainFields.filter(
                                    (f) => f !== 'correctAnswer'
                                  ),
                                }))
                              }
                              aria-label={`تحديد الخيار ${optIdx + 1} كإجابة صحيحة`}
                            />
                            <input
                              type="text"
                              value={opt}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateQuestion(idx, (cur) => {
                                  const nextOpts = cur.options.map((o, oi) =>
                                    oi === optIdx ? val : o
                                  );
                                  const nextAns =
                                    cur.correctAnswer === opt ? val : cur.correctAnswer;
                                  return { ...cur, options: nextOpts, correctAnswer: nextAns };
                                });
                              }}
                              className={`flex-1 px-3 py-1.5 rounded-lg border text-xs ${
                                isCorrect
                                  ? 'border-emerald-400 bg-emerald-50/60 font-semibold'
                                  : 'border-slate-200 bg-white'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateQuestion(idx, (cur) => ({
                                  ...cur,
                                  options: cur.options.filter((_, oi) => oi !== optIdx),
                                }))
                              }
                              className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                              aria-label="حذف خيار"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() =>
                          updateQuestion(idx, (cur) => ({
                            ...cur,
                            options: [...cur.options, `خيار ${cur.options.length + 1}`],
                          }))
                        }
                        className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                      >
                        + إضافة خيار
                      </button>
                    </div>
                  )}

                  {q.type === 'true_false' && (
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] font-semibold text-slate-600">
                        الإجابة الصحيحة:
                      </span>
                      {[
                        { label: 'صح', val: true },
                        { label: 'خطأ', val: false },
                      ].map((choice) => {
                        const selected =
                          q.correctAnswer === choice.val ||
                          String(q.correctAnswer) === String(choice.val);
                        return (
                          <button
                            key={choice.label}
                            type="button"
                            onClick={() =>
                              updateQuestion(idx, (cur) => ({
                                ...cur,
                                correctAnswer: choice.val,
                                hasExplicitAnswerInFile: true,
                                uncertainFields: cur.uncertainFields.filter(
                                  (f) => f !== 'correctAnswer'
                                ),
                              }))
                            }
                            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                              selected
                                ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                                : 'bg-white border-slate-200 text-slate-700'
                            }`}
                          >
                            {choice.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {q.type !== 'mcq' && q.type !== 'true_false' && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {q.type === 'open_ended'
                          ? 'نموذج الإجابة الاسترشادي (اختياري للمقالي)'
                          : 'الإجابة الصحيحة'}
                      </label>
                      <input
                        type="text"
                        value={q.correctAnswer === null ? '' : String(q.correctAnswer)}
                        onChange={(e) =>
                          updateQuestion(idx, (cur) => ({
                            ...cur,
                            correctAnswer: e.target.value || null,
                            hasExplicitAnswerInFile: Boolean(e.target.value.trim()),
                          }))
                        }
                        placeholder="أدخل الإجابة الصحيحة"
                        className={`w-full px-3 py-1.5 rounded-lg border text-xs ${
                          needsAnswer
                            ? 'border-amber-400 bg-amber-50/40'
                            : 'border-slate-200 bg-white'
                        }`}
                      />
                    </div>
                  )}
                </div>
              );
            })}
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
                <span>حفظ التعديلات مؤقتًا</span>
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

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                data-testid="smart-asm-approve-draft-btn"
                onClick={() => handleApprove('draft')}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>اعتماد وحفظ كمسودة</span>
              </button>
              <button
                type="button"
                disabled={busy}
                data-testid="smart-asm-approve-publish-btn"
                onClick={() => handleApprove('published')}
                className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>اعتماد ونشر الاختبار للطلاب</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
