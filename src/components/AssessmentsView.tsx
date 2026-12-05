import React, { useEffect, useState } from 'react';
import {
  ClipboardCheck,
  Plus,
  CheckCircle2,
  XCircle,
  Award,
  Sparkles,
  Clock,
} from 'lucide-react';
import { apiFetch, getAuthToken } from '../lib/api';
import { AssessmentItem, AuthUser, SubjectItem } from '../types';
import { SmartAssessmentImportPanel } from './SmartAssessmentImportPanel';

interface AssessmentsViewProps {
  user: AuthUser;
  subjects: SubjectItem[];
  initialAssessment?: AssessmentItem | null;
  onAttemptCompleted?: () => Promise<void>;
}

function getDeadlineStatus(dueAt?: string | null, referenceIso?: string | null) {
  if (!dueAt) return null;
  const dueMs = new Date(dueAt).getTime();
  if (Number.isNaN(dueMs)) return null;
  const nowMs = referenceIso ? new Date(referenceIso).getTime() : Date.now();
  const diffHours = (dueMs - nowMs) / (60 * 60 * 1000);
  const formatted = new Date(dueAt).toLocaleString('ar-SA', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  if (diffHours <= 0) {
    return { expired: true, urgent: false, label: `انتهى الموعد: ${formatted}` };
  }
  if (diffHours <= 6) {
    const hrs = Math.max(1, Math.ceil(diffHours));
    return {
      expired: false,
      urgent: true,
      label: `عاجل: يتبقى ${hrs} ساعة (${formatted})`,
    };
  }
  return { expired: false, urgent: false, label: `الموعد النهائي: ${formatted}` };
}

export const AssessmentsView: React.FC<AssessmentsViewProps> = ({
  user,
  subjects,
  initialAssessment,
  onAttemptCompleted,
}) => {
  const isEditor =
    user.roles.includes('admin') || user.roles.includes('content_manager');

  const [assessments, setAssessments] = useState<AssessmentItem[]>([]);
  const [selectedAssessment, setSelectedAssessment] =
    useState<AssessmentItem | null>(initialAssessment ?? null);
  const [myAttempts, setMyAttempts] = useState<
    Array<{
      id: number;
      assessmentId: number;
      score: number;
      maxScore: number;
      percentage: number;
      passed: boolean;
      submittedAt: string;
    }>
  >([]);

  // Admin Builder State (matching top-left reference layout)
  const [builderSubjectId, setBuilderSubjectId] = useState<number>(
    subjects[0]?.id ?? 0
  );
  const [builderLessonId, setBuilderLessonId] = useState<number>(0);
  const [builderTitle, setBuilderTitle] = useState('');
  const [builderDuration, setBuilderDuration] = useState(15);
  const [builderPassing, setBuilderPassing] = useState(60);
  const [builderAttempts, setBuilderAttempts] = useState(3);
  const [builderDueAt, setBuilderDueAt] = useState('');
  const [serverNow, setServerNow] = useState<string | null>(null);

  const [draftQuestions, setDraftQuestions] = useState<
    Array<{
      type: 'mcq' | 'true_false' | 'matching' | 'ordering' | 'short_answer' | 'open_ended';
      prompt: string;
      optionsText: string;
      correctAnswerText: string;
      explanation: string;
      skillTag: string;
      marks: number;
    }>
  >([
    {
      type: 'mcq',
      prompt: '',
      optionsText: 'الخيار الأول\nالخيار الثاني\nالخيار الثالث',
      correctAnswerText: 'الخيار الأول',
      explanation: '',
      skillTag: 'فهم المفهوم',
      marks: 1,
    },
  ]);

  // Learner Runner State
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [submissionResult, setSubmissionResult] = useState<{
    summary: {
      score: number;
      maxScore: number;
      percentage: number;
      passed: boolean;
      hasOpenEnded: boolean;
      details: Array<{
        questionId: number;
        isCorrect: boolean;
        requiresManualReview: boolean;
        earnedMarks: number;
        maxMarks: number;
        correctAnswer: unknown;
        explanation: string;
      }>;
    };
    awardedBadges: string[];
    issuedCertificate: { verificationCode: string; subjectTitle: string } | null;
  } | null>(null);

  const [editorMode, setEditorMode] = useState<'smart' | 'manual'>('smart');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = async () => {
    if (!getAuthToken()) return;
    try {
      const res = await apiFetch<{ assessments: AssessmentItem[]; serverNow?: string }>('/api/assessments');
      setAssessments(res.assessments);
      if (res.serverNow) setServerNow(res.serverNow);
      if (!selectedAssessment && res.assessments.length > 0 && !isEditor) {
        setSelectedAssessment(res.assessments[0]);
      }
      if (!isEditor) {
        const attRes = await apiFetch<{
          attempts: Array<{
            id: number;
            assessmentId: number;
            score: number;
            maxScore: number;
            percentage: number;
            passed: boolean;
            submittedAt: string;
          }>;
        }>('/api/assessments/my-attempts');
        setMyAttempts(attRes.attempts);
      }
    } catch {
      // handled cleanly
    }
  };

  useEffect(() => {
    loadData();
  }, [user.activeStudentId]);

  useEffect(() => {
    if (subjects.length > 0 && !builderSubjectId) {
      setBuilderSubjectId(subjects[0].id);
    }
  }, [subjects, builderSubjectId]);

  const handleAddDraftQuestion = () => {
    setDraftQuestions((prev) => [
      ...prev,
      {
        type: 'mcq',
        prompt: '',
        optionsText: 'الخيار أ\nالخيار ب\nالخيار ج',
        correctAnswerText: 'الخيار أ',
        explanation: '',
        skillTag: 'التطبيق',
        marks: 1,
      },
    ]);
  };

  const handleSaveAssessment = async (publishNow: boolean) => {
    setError(null);
    setSuccess(null);
    if (!builderSubjectId || !builderTitle.trim()) {
      setError('اختر المادة واكتب عنوان الاختبار.');
      return;
    }

    const formattedQuestions = draftQuestions
      .filter((q) => q.prompt.trim().length > 0)
      .map((q) => {
        let options: unknown = [];
        let correctAnswer: unknown = q.correctAnswerText.trim();

        if (q.type === 'mcq') {
          options = q.optionsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);
        } else if (q.type === 'true_false') {
          options = ['صح', 'خطأ'];
        } else if (q.type === 'ordering') {
          const items = q.optionsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);
          options = items;
          correctAnswer = q.correctAnswerText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);
        } else if (q.type === 'matching') {
          const pairs: Record<string, string> = {};
          const lefts: string[] = [];
          const rights: string[] = [];
          q.optionsText.split('\n').forEach((line) => {
            const [l, r] = line.split('=').map((s) => s.trim());
            if (l && r) {
              pairs[l] = r;
              lefts.push(l);
              rights.push(r);
            }
          });
          options = { lefts, rights };
          correctAnswer = pairs;
        } else if (q.type === 'short_answer') {
          correctAnswer = q.correctAnswerText
            .split('|')
            .map((s) => s.trim())
            .filter(Boolean);
        }

        return {
          type: q.type,
          prompt: q.prompt.trim(),
          options,
          correctAnswer,
          explanation: q.explanation,
          skillTag: q.skillTag || 'فهم المفهوم',
          marks: q.marks || 1,
        };
      });

    if (formattedQuestions.length === 0) {
      setError('أضف سؤالاً واحداً على الأقل.');
      return;
    }

    setLoading(true);
    try {
      await apiFetch('/api/assessments', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: builderSubjectId,
          lessonId: builderLessonId || null,
          title: builderTitle.trim(),
          durationMinutes: builderDuration,
          maxAttempts: builderAttempts,
          passingScore: builderPassing,
          dueAt: builderDueAt ? new Date(builderDueAt).toISOString() : null,
          status: publishNow ? 'published' : 'draft',
          inlineQuestions: formattedQuestions,
        }),
      });
      setBuilderTitle('');
      setBuilderDueAt('');
      setSuccess(
        publishNow
          ? 'تم اعتماد الاختبار ونشره للطلاب!'
          : 'تم حفظ الاختبار كمسودة.'
      );
      if (onAttemptCompleted) await onAttemptCompleted();
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الاختبار.');
    } finally {
      setLoading(false);
    }
  };

  const handlePublishExisting = async (id: number) => {
    setLoading(true);
    try {
      await apiFetch(`/api/assessments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'published' }),
      });
      await loadData();
      setSuccess('تم نشر الاختبار بنجاح.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر النشر.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitAttempt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAssessment) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        summary: {
          score: number;
          maxScore: number;
          percentage: number;
          passed: boolean;
          hasOpenEnded: boolean;
          details: Array<{
            questionId: number;
            isCorrect: boolean;
            requiresManualReview: boolean;
            earnedMarks: number;
            maxMarks: number;
            correctAnswer: unknown;
            explanation: string;
          }>;
        };
        awardedBadges: string[];
        issuedCertificate: { verificationCode: string; subjectTitle: string } | null;
      }>(`/api/assessments/${selectedAssessment.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers }),
      });
      setSubmissionResult(res);
      await loadData();
      if (onAttemptCompleted) await onAttemptCompleted();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تسليم الاختبار.');
    } finally {
      setLoading(false);
    }
  };

  const selectedSubj = subjects.find((s) => s.id === builderSubjectId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {isEditor ? 'نظام الاختبارات الذكي وبناء النماذج التفاعلية' : 'الاختبارات والتقييمات'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isEditor
              ? 'ارفع ملفات أو صور الاختبار لتحليلها بالذكاء الاصطناعي ومراجعتها قبل الاعتماد، أو أنشئ نموذجًا يدويًا.'
              : 'التصحيح الموضوعي يتم بقواعد ثابتة على الخادم مع تفسير فوري للأخطاء.'}
          </p>
        </div>

        {isEditor && (
          <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1">
            <button
              type="button"
              data-testid="tab-assessment-smart-import"
              onClick={() => setEditorMode('smart')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                editorMode === 'smart'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>الاستيراد الذكي (ملف / صور)</span>
            </button>
            <button
              type="button"
              data-testid="tab-assessment-manual-builder"
              onClick={() => setEditorMode('manual')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                editorMode === 'manual'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              الإنشاء اليدوي ({assessments.length})
            </button>
          </div>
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

      {isEditor && editorMode === 'smart' ? (
        <div className="space-y-6">
          <SmartAssessmentImportPanel
            subjects={subjects}
            onAssessmentApproved={async () => {
              await loadData();
              if (onAttemptCompleted) await onAttemptCompleted();
            }}
          />
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              الاختبارات المعتمدة والمسجلة ({assessments.length})
            </h3>
            {assessments.length === 0 ? (
              <p className="text-xs text-slate-500">لا توجد اختبارات بعد.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {assessments.map((asm) => (
                  <div
                    key={asm.id}
                    className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/70 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">{asm.title}</div>
                      <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                        {asm.questions.length} أسئلة · {asm.durationMinutes} د · النجاح {asm.passingScore}% ·{' '}
                        {asm.status === 'published' ? 'منشور للطلاب' : 'مسودة'}
                      </div>
                    </div>
                    {asm.status !== 'published' && (
                      <button
                        type="button"
                        onClick={() => handlePublishExisting(asm.id)}
                        className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        نشر
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : isEditor ? (
        /* Admin 2-Column Generator & Live Preview matching top-left inset of reference */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Builder Controls */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">إعداد نموذج اختبار جديد</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">المادة</label>
                <select
                  value={builderSubjectId}
                  onChange={(e) => setBuilderSubjectId(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  <option value={0}>اختر المادة</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">الدرس (اختياري)</label>
                <select
                  value={builderLessonId}
                  onChange={(e) => setBuilderLessonId(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  <option value={0}>اختبار عام للمادة</option>
                  {(selectedSubj?.lessons || []).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">عنوان الاختبار</label>
              <input
                type="text"
                value={builderTitle}
                onChange={(e) => setBuilderTitle(e.target.value)}
                placeholder="مثال: اختبار الوحدة الأولى القصير"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">المدة (دقيقة)</label>
                <input
                  type="number"
                  min={5}
                  value={builderDuration}
                  onChange={(e) => setBuilderDuration(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">درجة النجاح %</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={builderPassing}
                  onChange={(e) => setBuilderPassing(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">المحاولات</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={builderAttempts}
                  onChange={(e) => setBuilderAttempts(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs tabular-nums"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="assessment-due-at"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                الموعد النهائي للتسليم (اختياري — يُرسل تنبيهاً للطلاب)
              </label>
              <input
                id="assessment-due-at"
                type="datetime-local"
                value={builderDueAt}
                onChange={(e) => setBuilderDueAt(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs tabular-nums"
              />
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">الأسئلة ({draftQuestions.length})</span>
                <button
                  type="button"
                  onClick={handleAddDraftQuestion}
                  className="text-xs font-semibold text-teal-700 hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة سؤال
                </button>
              </div>

              {draftQuestions.map((dq, idx) => (
                <div key={idx} className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/80 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={dq.type}
                      onChange={(e) => {
                        const val = e.target.value as typeof dq.type;
                        setDraftQuestions((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, type: val } : item))
                        );
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="mcq">اختيار من متعدد</option>
                      <option value="true_false">صح / خطأ</option>
                      <option value="short_answer">إجابة قصيرة</option>
                      <option value="ordering">ترتيب</option>
                      <option value="matching">مطابقة (أ=ب)</option>
                      <option value="open_ended">مقالي / تعبير</option>
                    </select>
                    <input
                      type="text"
                      value={dq.skillTag}
                      onChange={(e) =>
                        setDraftQuestions((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, skillTag: e.target.value } : item
                          )
                        )
                      }
                      placeholder="المهارة المقاسة"
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                  </div>
                  <input
                    type="text"
                    value={dq.prompt}
                    onChange={(e) =>
                      setDraftQuestions((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, prompt: e.target.value } : item
                        )
                      )
                    }
                    placeholder={`نص السؤال ${idx + 1}`}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                  {(dq.type === 'mcq' || dq.type === 'ordering' || dq.type === 'matching') && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {dq.type === 'matching'
                          ? 'أزواج المطابقة (أ=ب في كل سطر)'
                          : 'الخيارات (خيار في كل سطر)'}
                      </label>
                      <textarea
                        rows={2}
                        value={dq.optionsText}
                        onChange={(e) =>
                          setDraftQuestions((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, optionsText: e.target.value } : item
                            )
                          )
                        }
                        placeholder={
                          dq.type === 'matching'
                            ? 'كل مطابقة في سطر: القلب=ضخ الدم'
                            : 'خيار في كل سطر'
                        }
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      الإجابة الصحيحة (للتصحيح الآلي)
                    </label>
                    <input
                      type="text"
                      value={dq.correctAnswerText}
                      onChange={(e) =>
                        setDraftQuestions((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, correctAnswerText: e.target.value } : item
                          )
                        )
                      }
                      placeholder={
                        dq.type === 'true_false'
                          ? 'صح أو خطأ'
                          : dq.type === 'short_answer'
                            ? 'الإجابات المقبولة مفصولة بـ |'
                            : 'الإجابة الصحيحة'
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleSaveAssessment(false)}
                className="flex-1 py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold"
              >
                حفظ كمسودة
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleSaveAssessment(true)}
                className="flex-1 py-2.5 px-4 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold"
              >
                اعتماد ونشر الاختبار
              </button>
            </div>
          </div>

          {/* Live Interactive Preview & Existing Assessments */}
          <div className="lg:col-span-6 space-y-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    معاينة مباشرة: {builderTitle || 'نموذج اختبار جديد'}
                  </h3>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {builderDuration} دقيقة · درجة النجاح {builderPassing}%
                  </div>
                </div>
                <span className="text-xs font-semibold text-violet-700">معاينة المعلم</span>
              </div>

              <div className="space-y-3">
                {draftQuestions.map((dq, idx) => (
                  <div key={idx} className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/70 space-y-2">
                    <div className="text-xs font-bold text-slate-900">
                      {idx + 1}. {dq.prompt || 'اكتب نص السؤال لعرض المعاينة...'}
                    </div>
                    {dq.type === 'mcq' &&
                      dq.optionsText
                        .split('\n')
                        .filter(Boolean)
                        .map((opt, oi) => (
                          <div
                            key={oi}
                            className={`text-xs px-3 py-1.5 rounded-lg border ${
                              opt.trim() === dq.correctAnswerText.trim()
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold'
                                : 'bg-white border-slate-200 text-slate-700'
                            }`}
                          >
                            {opt}
                          </div>
                        ))}
                    {dq.type === 'true_false' && (
                      <div className="flex gap-2">
                        {['صح', 'خطأ'].map((opt) => (
                          <span
                            key={opt}
                            className={`text-xs px-3 py-1 rounded-lg border ${
                              opt === dq.correctAnswerText.trim()
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold'
                                : 'bg-white border-slate-200 text-slate-700'
                            }`}
                          >
                            {opt}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Existing Assessments List */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                الاختبارات المسجلة ({assessments.length})
              </h3>
              {assessments.length === 0 ? (
                <p className="text-xs text-slate-500">لا توجد اختبارات بعد.</p>
              ) : (
                <div className="space-y-2">
                  {assessments.map((asm) => (
                    <div
                      key={asm.id}
                      className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200/70 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="text-xs font-bold text-slate-900">{asm.title}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {asm.questions.length} أسئلة · النجاح {asm.passingScore}% ·{' '}
                          {asm.status === 'published' ? 'منشور' : 'مسودة'}
                          {asm.dueAt
                            ? ` · ينتهي ${new Date(asm.dueAt).toLocaleString('ar-SA', {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })}`
                            : ''}
                        </div>
                      </div>
                      {asm.status !== 'published' && (
                        <button
                          type="button"
                          onClick={() => handlePublishExisting(asm.id)}
                          className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-[11px] font-semibold"
                        >
                          نشر
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Learner Assessment Runner */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 space-y-3">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">الاختبارات المتاحة</h3>
              {assessments.length === 0 ? (
                <p className="text-xs text-slate-500">
                  لا توجد اختبارات منشورة حالياً.
                </p>
              ) : (
                assessments.map((asm) => {
                  const dl = getDeadlineStatus(asm.dueAt, serverNow);
                  return (
                    <button
                      key={asm.id}
                      type="button"
                      onClick={() => {
                        setSelectedAssessment(asm);
                        setAnswers({});
                        setSubmissionResult(null);
                        setError(null);
                      }}
                      className={`w-full text-right p-3.5 rounded-xl border transition-colors ${
                        selectedAssessment?.id === asm.id
                          ? 'bg-[#ECFDF5] border-teal-500 text-teal-950'
                          : 'bg-[#F8FAFC] border-slate-200/70 hover:bg-slate-100'
                      }`}
                    >
                      <div className="text-xs font-bold">{asm.title}</div>
                      <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-2 tabular-nums">
                        <Clock className="w-3 h-3" />
                        <span>{asm.durationMinutes} د</span>
                        <span>·</span>
                        <span>{asm.questions.length} سؤال</span>
                        <span>·</span>
                        <span>النجاح {asm.passingScore}%</span>
                      </div>
                      {dl && (
                        <div
                          className={`text-[11px] mt-1 font-semibold tabular-nums ${
                            dl.expired
                              ? 'text-rose-700'
                              : dl.urgent
                                ? 'text-amber-800'
                                : 'text-teal-700'
                          }`}
                        >
                          {dl.label}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {myAttempts.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2.5">
                <h3 className="text-sm font-bold text-slate-900">محاولاتي السابقة</h3>
                {myAttempts.slice(0, 5).map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-[#F8FAFC] tabular-nums"
                  >
                    <span>محاولة #{att.id}</span>
                    <span className={att.passed ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                      {att.score}/{att.maxScore} ({att.percentage}%)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-6">
            {!selectedAssessment ? (
              <div className="py-16 text-center space-y-2">
                <ClipboardCheck className="w-9 h-9 text-slate-300 mx-auto" />
                <div className="text-sm font-bold text-slate-800">اختر اختباراً للبدء</div>
              </div>
            ) : submissionResult ? (
              <div className="space-y-5">
                <div
                  className={`p-5 rounded-2xl border ${
                    submissionResult.summary.passed
                      ? 'bg-[#ECFDF5] border-emerald-200'
                      : 'bg-amber-50 border-amber-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-base font-bold text-slate-900">
                        {submissionResult.summary.passed
                          ? 'مبارك! اجتزت التقييم بنجاح'
                          : 'النتيجة: تحتاج إلى مراجعة إضافية'}
                      </div>
                      <div className="text-xs text-slate-700 mt-1 tabular-nums">
                        الدرجة الرسمية: {submissionResult.summary.score} من{' '}
                        {submissionResult.summary.maxScore} ({submissionResult.summary.percentage}%)
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSubmissionResult(null);
                        setAnswers({});
                      }}
                      className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                    >
                      محاولة أخرى
                    </button>
                  </div>
                </div>

                {submissionResult.awardedBadges.length > 0 && (
                  <div className="p-4 rounded-2xl bg-[#FEF7E6] border border-amber-200 flex items-center gap-3">
                    <Sparkles className="w-5 h-5 text-amber-600 shrink-0" />
                    <div className="text-xs font-semibold text-amber-950">
                      أوسمة جديدة مكتسبة: {submissionResult.awardedBadges.join(' · ')}
                    </div>
                  </div>
                )}

                {submissionResult.issuedCertificate && (
                  <div className="p-4 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Award className="w-5 h-5 text-teal-700" />
                      <div>
                        <div className="text-xs font-bold text-teal-950">
                          صدرت لك شهادة إتمام لمادة {submissionResult.issuedCertificate.subjectTitle}
                        </div>
                        <div className="text-[11px] text-teal-800 font-mono-tabular">
                          رمز التحقق: {submissionResult.issuedCertificate.verificationCode}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-900">تفاصيل التصحيح والتفسير</h4>
                  {submissionResult.summary.details.map((d, idx) => (
                    <div
                      key={d.questionId}
                      className="p-4 rounded-xl border border-slate-200 bg-[#F8FAFC] space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-900">سؤال {idx + 1}</span>
                        {d.requiresManualReview ? (
                          <span className="text-amber-700 font-semibold">بانتظار مراجعة المعلم (مقالي)</span>
                        ) : d.isCorrect ? (
                          <span className="text-emerald-700 font-semibold flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> إجابة صحيحة (+{d.earnedMarks})
                          </span>
                        ) : (
                          <span className="text-rose-700 font-semibold flex items-center gap-1">
                            <XCircle className="w-3.5 h-3.5" /> غير صحيحة (الصحيح: {String(d.correctAnswer)})
                          </span>
                        )}
                      </div>
                      {d.explanation && (
                        <p className="text-xs text-slate-600">{d.explanation}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitAttempt} className="space-y-5">
                <div className="pb-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{selectedAssessment.title}</h3>
                    <p className="text-xs text-slate-500">{selectedAssessment.description}</p>
                    {(() => {
                      const dl = getDeadlineStatus(selectedAssessment.dueAt, serverNow);
                      if (!dl) return null;
                      return (
                        <div
                          className={`text-[11px] font-semibold mt-1 tabular-nums ${
                            dl.expired
                              ? 'text-rose-700'
                              : dl.urgent
                                ? 'text-amber-800'
                                : 'text-teal-700'
                          }`}
                        >
                          {dl.label}
                        </div>
                      );
                    })()}
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums">
                    درجة النجاح: {selectedAssessment.passingScore}%
                  </span>
                </div>

                {selectedAssessment.instructions && selectedAssessment.instructions.trim() && (
                  <div className="p-3.5 rounded-xl bg-teal-50/70 border border-teal-200 text-xs text-teal-950 space-y-1">
                    <div className="font-bold">تعليمات الاختبار</div>
                    <p className="leading-relaxed whitespace-pre-line">
                      {selectedAssessment.instructions}
                    </p>
                  </div>
                )}

                {selectedAssessment.questions.map((q, idx) => (
                  <div key={q.id} className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3">
                    <div className="text-sm font-bold text-slate-900">
                      {idx + 1}. {q.prompt}
                    </div>

                    {(q.type === 'mcq' || q.type === 'true_false') && (
                      <div className="space-y-2">
                        {(Array.isArray(q.options) && q.options.length > 0
                          ? q.options
                          : q.type === 'true_false'
                            ? ['صح', 'خطأ']
                            : []
                        ).map((opt) => (
                          <label
                            key={String(opt)}
                            className={`flex items-center gap-2.5 p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                              answers[String(q.id)] === String(opt)
                                ? 'bg-[#ECFDF5] border-teal-600 text-teal-950 font-semibold'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`q_${q.id}`}
                              value={String(opt)}
                              checked={answers[String(q.id)] === String(opt)}
                              onChange={(e) =>
                                setAnswers((prev) => ({
                                  ...prev,
                                  [String(q.id)]: e.target.value,
                                }))
                              }
                            />
                            <span>{String(opt)}</span>
                          </label>
                        ))}
                      </div>
                    )}

                    {(q.type === 'short_answer' || q.type === 'open_ended') && (
                      <textarea
                        rows={q.type === 'open_ended' ? 3 : 1}
                        value={String(answers[String(q.id)] || '')}
                        onChange={(e) =>
                          setAnswers((prev) => ({
                            ...prev,
                            [String(q.id)]: e.target.value,
                          }))
                        }
                        placeholder="اكتب إجابتك هنا..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                      />
                    )}

                    {q.type === 'ordering' && Array.isArray(q.options) && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] text-slate-500">
                          اكتب العناصر مرتبة مفصولة بفاصلة: {(q.options as string[]).join(' ، ')}
                        </div>
                        <input
                          type="text"
                          onChange={(e) =>
                            setAnswers((prev) => ({
                              ...prev,
                              [String(q.id)]: e.target.value
                                .split(/[،,]/)
                                .map((s) => s.trim())
                                .filter(Boolean),
                            }))
                          }
                          placeholder="العنصر الأول، العنصر الثاني..."
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                        />
                      </div>
                    )}

                    {q.type === 'matching' &&
                      Boolean(q.options) &&
                      typeof q.options === 'object' &&
                      'lefts' in (q.options as Record<string, unknown>) && (
                        <div className="space-y-2">
                          {((q.options as { lefts: string[]; rights: string[] }).lefts || []).map(
                            (leftItem) => (
                              <div key={leftItem} className="flex items-center gap-2 text-xs">
                                <span className="font-semibold w-32">{leftItem}</span>
                                <select
                                  onChange={(e) =>
                                    setAnswers((prev) => ({
                                      ...prev,
                                      [String(q.id)]: {
                                        ...((prev[String(q.id)] as Record<string, string>) || {}),
                                        [leftItem]: e.target.value,
                                      },
                                    }))
                                  }
                                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white"
                                >
                                  <option value="">اختر المطابق</option>
                                  {((q.options as { lefts: string[]; rights: string[] }).rights || []).map(
                                    (r) => (
                                      <option key={r} value={r}>
                                        {r}
                                      </option>
                                    )
                                  )}
                                </select>
                              </div>
                            )
                          )}
                        </div>
                      )}
                  </div>
                ))}

                <button
                  type="submit"
                  disabled={
                    loading ||
                    Boolean(getDeadlineStatus(selectedAssessment.dueAt, serverNow)?.expired)
                  }
                  className="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors disabled:opacity-60"
                >
                  {getDeadlineStatus(selectedAssessment.dueAt, serverNow)?.expired
                    ? 'انتهى الموعد النهائي للتسليم'
                    : loading
                      ? 'جارٍ التصحيح على الخادم...'
                      : 'إرسال الإجابات والتصحيح'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
