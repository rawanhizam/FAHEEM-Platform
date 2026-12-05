import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Send,
  Upload,
  Sparkles,
  CheckCircle2,
  XCircle,
  RefreshCw,
  FileText,
  AlertCircle,
  X,
} from 'lucide-react';
import { apiFetch, generateIdempotencyKey } from '../lib/api';
import type { AiRunItem } from '../types';
import { getWorkflowStatusMeta } from '../services/domain/workflowStatus';
import { ConfirmDialog } from './ConfirmDialog';

interface AdminAiAgentViewProps {
  onRefreshData: () => Promise<void>;
}

export const AdminAiAgentView: React.FC<AdminAiAgentViewProps> = ({ onRefreshData }) => {
  const [runs, setRuns] = useState<AiRunItem[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(true);
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);
  const [editedDraftJson, setEditedDraftJson] = useState('');

  // Command input
  const [prompt, setPrompt] = useState('');
  const [runningPrompt, setRunningPrompt] = useState(false);

  // Source upload / paste input
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [sourceFilename, setSourceFilename] = useState('محتوى-منهج.txt');
  const [sourceInstruction, setSourceInstruction] = useState('');
  const [analyzingSource, setAnalyzingSource] = useState(false);

  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [confirmCommit, setConfirmCommit] = useState<{
    mode: 'save_draft' | 'approve' | 'publish' | 'reject';
    title: string;
    description: string;
    confirmLabel: string;
    danger?: boolean;
  } | null>(null);

  const loadRuns = useCallback(async () => {
    setLoadingRuns(true);
    try {
      const res = await apiFetch<{ runs: AiRunItem[] }>('/api/ai/admin/runs');
      const list = res.runs || [];
      setRuns(list);
      setSelectedRunId((prev) => prev ?? list[0]?.id ?? null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل سجل جلسات الوكيل الذكي.');
    } finally {
      setLoadingRuns(false);
    }
  }, []);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const selectedRun = runs.find((r) => r.id === selectedRunId) || null;

  useEffect(() => {
    if (selectedRun?.resultDraft) {
      setEditedDraftJson(JSON.stringify(selectedRun.resultDraft, null, 2));
    } else {
      setEditedDraftJson('');
    }
  }, [selectedRun?.id, selectedRun?.resultDraft]);

  const handleRunCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setRunningPrompt(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{ run: AiRunItem }>('/api/ai/admin/orchestrate', {
        method: 'POST',
        body: JSON.stringify({ prompt: prompt.trim() }),
      });
      setPrompt('');
      setSuccessMsg('تم توليد المسودة بنجاح. راجع التفاصيل أدناه قبل الاعتماد أو النشر.');
      await loadRuns();
      setSelectedRunId(res.run.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ الأمر عبر الوكيل الذكي.');
    } finally {
      setRunningPrompt(false);
    }
  };

  const handleAnalyzeSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pastedText.trim()) return;
    setAnalyzingSource(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const uploadRes = await apiFetch<{ source: { id: number } }>('/api/content/sources/upload', {
        method: 'POST',
        body: JSON.stringify({
          filename: sourceFilename.trim() || 'محتوى-منهج.txt',
          mimeType: 'text/plain',
          pastedText: pastedText.trim(),
        }),
      });
      const analyzeRes = await apiFetch<{ run: AiRunItem }>('/api/ai/admin/analyze-source', {
        method: 'POST',
        body: JSON.stringify({
          sourceId: uploadRes.source.id,
          instruction: sourceInstruction.trim() || undefined,
        }),
      });
      setPastedText('');
      setSourceInstruction('');
      setSourceModalOpen(false);
      setSuccessMsg('تم تحليل النص واستخراج مسودة المنهج والأسئلة للمراجعة.');
      await loadRuns();
      setSelectedRunId(analyzeRes.run.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحليل المصدر التعليمي.');
    } finally {
      setAnalyzingSource(false);
    }
  };

  const handleFileUploadForSource = async (file: File) => {
    setAnalyzingSource(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const base64 = btoa(binary);

      const uploadRes = await apiFetch<{ source: { id: number } }>('/api/content/sources/upload', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileBase64: base64,
        }),
      });
      const analyzeRes = await apiFetch<{ run: AiRunItem }>('/api/ai/admin/analyze-source', {
        method: 'POST',
        body: JSON.stringify({
          sourceId: uploadRes.source.id,
          instruction: sourceInstruction.trim() || undefined,
        }),
      });
      setSourceModalOpen(false);
      setSuccessMsg('تم رفع الملف وتحليله إلى مسودة جاهزة للمراجعة.');
      await loadRuns();
      setSelectedRunId(analyzeRes.run.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحليل الملف المرفوع.');
    } finally {
      setAnalyzingSource(false);
    }
  };

  const executeCommit = async () => {
    if (!selectedRun || !confirmCommit) return;
    setCommitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      let parsedDraft: unknown = undefined;
      if (confirmCommit.mode !== 'reject' && editedDraftJson.trim()) {
        try {
          parsedDraft = JSON.parse(editedDraftJson);
        } catch {
          setError('تنسيق المسودة المعدّلة غير صالح. يرجى التأكد من صحة بنية JSON.');
          setCommitting(false);
          setConfirmCommit(null);
          return;
        }
      }
      await apiFetch(`/api/ai/admin/runs/${selectedRun.id}/commit`, {
        method: 'POST',
        idempotencyKey: generateIdempotencyKey(`commit_${selectedRun.id}_${confirmCommit.mode}`),
        body: JSON.stringify({
          actionMode: confirmCommit.mode,
          editedDraft: parsedDraft,
        }),
      });
      setConfirmCommit(null);
      setSuccessMsg(
        confirmCommit.mode === 'publish'
          ? 'تم اعتماد ونشر مخرجات الوكيل الذكي ومزامنتها في المنصة.'
          : confirmCommit.mode === 'approve'
            ? 'تم اعتماد المسودة وحفظها بنجاح.'
            : confirmCommit.mode === 'reject'
              ? 'تم رفض المسودة وأرشفتها.'
              : 'تم حفظ المسودة بنجاح.'
      );
      await Promise.all([loadRuns(), onRefreshData()]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ إجراء الاعتماد.');
      setConfirmCommit(null);
    } finally {
      setCommitting(false);
    }
  };

  const isAlreadyCommitted =
    selectedRun?.status === 'published' ||
    selectedRun?.status === 'approved' ||
    selectedRun?.status === 'rejected';

  return (
    <div className="space-y-5" data-testid="admin-ai-agent-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">وكيل الإدارة والمحتوى الذكي</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            توليد مسودات الدروس وبنوك الأسئلة وتحليل المصادر التعليمية مع مراجعة بشرية كاملة قبل الحفظ أو النشر.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSourceModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-teal-700" />
            <span>تحليل ملف أو نص منهجي</span>
          </button>
          <button
            type="button"
            onClick={() => void loadRuns()}
            disabled={loadingRuns}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingRuns ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-800">
          <span className="inline-flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-xs text-emerald-800">
          {successMsg}
        </div>
      )}

      {/* Command Input Card */}
      <form
        onSubmit={handleRunCommand}
        className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center gap-3"
      >
        <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
          <Bot className="w-4 h-4" />
        </div>
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="اكتب أمراً للوكيل: مثال «أنشئ مسودة درس عن دورة الماء للصف الخامس مع 5 أسئلة تقييم»..."
          className="flex-1 min-w-[240px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs"
        />
        <button
          type="submit"
          disabled={runningPrompt || !prompt.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{runningPrompt ? 'قيد المعالجة...' : 'توليد مسودة'}</span>
        </button>
      </form>

      {/* Two-Column Runs List + Selected Draft Review */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section className="xl:col-span-4 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-xs font-bold text-slate-900">
            سجل المسودات والجلسات ({runs.length})
          </div>
          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            {runs.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                لا توجد جلسات سابقة للوكيل الإداري.
              </div>
            ) : (
              runs.map((run) => {
                const meta = getWorkflowStatusMeta(run.status);
                const active = run.id === selectedRunId;
                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => setSelectedRunId(run.id)}
                    className={`w-full text-right p-3.5 transition-colors cursor-pointer ${
                      active ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[11px] font-semibold ${meta.textClass}`}>
                        {run.status === 'rejected' ? 'مرفوضة' : meta.label}
                      </span>
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {new Date(run.createdAt).toLocaleDateString('ar-SA')}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-slate-900 mt-1 line-clamp-2">
                      {run.prompt}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                      {run.planSummary}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        <section className="xl:col-span-8 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          {!selectedRun ? (
            <div className="py-16 text-center text-xs text-slate-500 space-y-2">
              <FileText className="w-7 h-7 text-slate-300 mx-auto" />
              <p>اختر مسودة من القائمة لمراجعتها وتعديلها قبل الاعتماد أو النشر.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-slate-900">{selectedRun.prompt}</h2>
                  <p className="text-xs text-slate-500">{selectedRun.planSummary}</p>
                </div>
                <span
                  className={`text-xs font-bold ${
                    selectedRun.status === 'rejected'
                      ? 'text-rose-700'
                      : getWorkflowStatusMeta(selectedRun.status).textClass
                  }`}
                >
                  الحالة:{' '}
                  {selectedRun.status === 'rejected'
                    ? 'مرفوضة'
                    : getWorkflowStatusMeta(selectedRun.status).label}
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  محتوى المسودة (قابل للتعديل قبل الحفظ أو النشر)
                </label>
                <textarea
                  rows={14}
                  dir="ltr"
                  disabled={isAlreadyCommitted}
                  value={editedDraftJson}
                  onChange={(e) => setEditedDraftJson(e.target.value)}
                  className="w-full p-3.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-xs leading-relaxed disabled:opacity-70"
                />
              </div>

              {isAlreadyCommitted ? (
                <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
                  تم إغلاق هذه المسودة مسبقاً بحالة "{selectedRun.status === 'rejected' ? 'مرفوضة' : getWorkflowStatusMeta(selectedRun.status).label}" لحماية قاعدة البيانات من التكرار.
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={committing}
                    onClick={() =>
                      setConfirmCommit({
                        mode: 'reject',
                        title: 'تأكيد رفض المسودة',
                        description: 'سيتم وسم المسودة كمرفوضة دون حفظ أي بيانات منها في المناهج.',
                        confirmLabel: 'رفض المسودة',
                        danger: true,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>رفض</span>
                  </button>
                  <button
                    type="button"
                    disabled={committing}
                    onClick={() =>
                      setConfirmCommit({
                        mode: 'approve',
                        title: 'تأكيد اعتماد المسودة',
                        description: 'سيتم حفظ مخرجات المسودة كعناصر معتمدة دون نشرها للطلاب بعد.',
                        confirmLabel: 'اعتماد وحفظ',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>اعتماد بدون نشر</span>
                  </button>
                  <button
                    type="button"
                    disabled={committing}
                    onClick={() =>
                      setConfirmCommit({
                        mode: 'publish',
                        title: 'تأكيد اعتماد ونشر مخرجات الوكيل',
                        description: 'سيتم حفظ ونشر المحتوى الناتج ليصبح متاحاً للطلاب فوراً.',
                        confirmLabel: 'اعتماد ونشر الآن',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>اعتماد ونشر للطلاب</span>
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Modal: Upload or Paste Educational Source */}
      {sourceModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          dir="rtl"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">تحليل مصدر تعليمي بالذكاء الاصطناعي</h2>
              <button
                type="button"
                onClick={() => setSourceModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 pb-3 border-b border-slate-100">
              <label className="text-xs font-semibold text-slate-700 block">
                رفع ملف مباشرة (PDF / DOCX / TXT)
              </label>
              <input
                type="file"
                accept=".pdf,.txt,.docx,.md"
                disabled={analyzingSource}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileUploadForSource(file);
                }}
                className="text-xs text-slate-600"
              />
            </div>

            <form onSubmit={handleAnalyzeSource} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">أو لصق نص تعليمي</label>
                <input
                  type="text"
                  value={sourceFilename}
                  onChange={(e) => setSourceFilename(e.target.value)}
                  placeholder="اسم المصدر"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                />
              </div>
              <textarea
                rows={5}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="الصق هنا نص الدرس أو الوحدة التعليمية..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
              />
              <input
                type="text"
                value={sourceInstruction}
                onChange={(e) => setSourceInstruction(e.target.value)}
                placeholder="توجيهات إضافية (اختياري): الصف المستهدف أو عدد الأسئلة..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
              />
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSourceModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={analyzingSource || !pastedText.trim()}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {analyzingSource ? 'جارٍ التحليل...' : 'تحليل النص'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmCommit)}
        title={confirmCommit?.title || ''}
        description={confirmCommit?.description || ''}
        confirmLabel={confirmCommit?.confirmLabel || 'تأكيد'}
        danger={confirmCommit?.danger}
        loading={committing}
        onConfirm={executeCommit}
        onCancel={() => setConfirmCommit(null)}
      />
    </div>
  );
};
