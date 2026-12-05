import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Combine,
  Download,
  Eye,
  FileText,
  FolderPlus,
  Layers,
  Plus,
  RefreshCw,
  Scissors,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  apiFetch,
  downloadProtectedAsset,
  fetchProtectedBlobUrl,
} from '../lib/api';
import { formatFileSizeArabic } from '../services/domain/curriculum';
import {
  mergeDraftLessons,
  normalizeAndValidateDivisionDraft,
  reorderDraftLesson,
  splitDraftLesson,
  type DraftLessonNode,
} from '../services/domain/textbookDivision';
import {
  isVerifiedBookUploadWorkspace,
  MAX_TEXTBOOK_PDF_BYTES,
} from '../services/domain/textbookPersistence';
import type {
  GradeLevelItem,
  TextbookSubjectOverview,
  TextbookWorkspacePayload,
} from '../types';

interface TextbookStudioViewProps {
  grades: GradeLevelItem[];
  onRefreshGlobal: () => Promise<void>;
}

const ANALYSIS_STATUS_LABELS: Record<string, string> = {
  none: 'بانتظار تحليل الكتاب',
  analyzed: 'تم استخراج هيكل الدروس (مسودة)',
  approved: 'تم اعتماد تقسيم الدروس',
  split_completed: 'تم تقسيم ملفات الدروس بنجاح',
};

export const TextbookStudioView: React.FC<TextbookStudioViewProps> = ({
  grades,
  onRefreshGlobal,
}) => {
  const [subjectsList, setSubjectsList] = useState<TextbookSubjectOverview[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(null);
  const [workspace, setWorkspace] = useState<TextbookWorkspacePayload | null>(null);
  const [draftLessons, setDraftLessons] = useState<DraftLessonNode[]>([]);
  const [dirty, setDirty] = useState(false);

  // New subject + textbook PDF form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newGradeId, setNewGradeId] = useState<number>(grades[0]?.id || 0);
  const [newTermId, setNewTermId] = useState<number>(grades[0]?.terms[0]?.id || 0);
  const [newBookTitle, setNewBookTitle] = useState('');
  const [newPdfFile, setNewPdfFile] = useState<File | null>(null);

  // Split popover per lesson index
  const [splitIndex, setSplitIndex] = useState<number | null>(null);
  const [splitAfterPage, setSplitAfterPage] = useState<number>(1);

  // Inline PDF Preview Modal
  const [previewModal, setPreviewModal] = useState<{
    title: string;
    subtitle: string;
    blobUrl: string;
  } | null>(null);

  // Busy states & feedback
  const [loadingList, setLoadingList] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (grades.length > 0 && !newGradeId) {
      const def = grades[4] || grades[0];
      setNewGradeId(def.id);
      setNewTermId(def.terms[0]?.id || 0);
    }
  }, [grades, newGradeId]);

  const selectedGradeObj = useMemo(
    () => grades.find((g) => g.id === newGradeId) || null,
    [grades, newGradeId]
  );

  const syncWorkspaceState = useCallback((ws: TextbookWorkspacePayload) => {
    setWorkspace(ws);
    setDraftLessons(
      ws.lessons.map((l, idx) => ({
        id: l.id,
        unitId: l.unitId,
        unitTitle: l.unitTitle || 'الوحدة الأولى',
        title: l.title,
        description: l.description || '',
        objectives: Array.isArray(l.objectives) ? l.objectives : [],
        startPage: l.startPage ?? 1,
        endPage: l.endPage ?? ws.book?.totalPages ?? 1,
        estimatedMinutes: l.estimatedMinutes || 20,
        sortOrder: idx + 1,
        status: l.status,
        pdfAssetId: l.pdfAssetId ?? l.lessonPdfAsset?.id ?? null,
        splitError: l.splitError ?? null,
      }))
    );
    setDirty(false);
  }, []);

  const loadSubjectsList = useCallback(async (preferredId?: number | null) => {
    setLoadingList(true);
    try {
      const res = await apiFetch<{ subjects: TextbookSubjectOverview[] }>(
        '/api/textbook/subjects'
      );
      setSubjectsList(res.subjects || []);
      const targetId =
        preferredId ??
        selectedSubjectId ??
        res.subjects[0]?.id ??
        null;
      if (targetId && res.subjects.some((s) => s.id === targetId)) {
        setSelectedSubjectId(targetId);
      } else if (res.subjects[0]) {
        setSelectedSubjectId(res.subjects[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل قائمة الكتب.');
    } finally {
      setLoadingList(false);
    }
  }, [selectedSubjectId]);

  const loadWorkspace = useCallback(
    async (subjectId: number) => {
      try {
        const res = await apiFetch<{ workspace: TextbookWorkspacePayload }>(
          `/api/textbook/subjects/${subjectId}/workspace`
        );
        syncWorkspaceState(res.workspace);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر تحميل تفاصيل الكتاب.');
      }
    },
    [syncWorkspaceState]
  );

  useEffect(() => {
    loadSubjectsList();
  }, []);

  useEffect(() => {
    if (selectedSubjectId) {
      loadWorkspace(selectedSubjectId);
    } else {
      setWorkspace(null);
      setDraftLessons([]);
    }
  }, [selectedSubjectId, loadWorkspace]);

  useEffect(() => {
    return () => {
      if (previewModal?.blobUrl) {
        URL.revokeObjectURL(previewModal.blobUrl);
      }
    };
  }, [previewModal]);

  const liveValidation = useMemo(
    () =>
      normalizeAndValidateDivisionDraft(
        draftLessons,
        workspace?.book?.totalPages ?? null
      ),
    [draftLessons, workspace?.book?.totalPages]
  );

  const openPdfPreview = async (url: string, title: string, subtitle: string, page?: number | null) => {
    setError(null);
    setBusyAction('preview');
    try {
      const rawBlobUrl = await fetchProtectedBlobUrl(url);
      const finalUrl = page && page > 0 ? `${rawBlobUrl}#page=${page}` : rawBlobUrl;
      if (previewModal?.blobUrl) {
        URL.revokeObjectURL(previewModal.blobUrl);
      }
      setPreviewModal({ title, subtitle, blobUrl: finalUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر فتح معاينة PDF.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateSubjectAndUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newGradeId || !newTermId) return;
    setError(null);
    setSuccess(null);
    setBusyAction('create_subject');
    try {
      const form = new FormData();
      form.append('title', newTitle.trim());
      form.append('description', newDesc.trim());
      form.append('gradeLevelId', String(newGradeId));
      form.append('academicTermId', String(newTermId));
      if (newBookTitle.trim()) form.append('bookTitle', newBookTitle.trim());
      if (newPdfFile) form.append('file', newPdfFile);

      const res = await apiFetch<{
        workspace: TextbookWorkspacePayload;
        verification?: { persisted?: boolean; totalPages?: number | null };
      }>(
        '/api/textbook/subjects',
        { method: 'POST', body: form }
      );
      if (newPdfFile && (!isVerifiedBookUploadWorkspace(res.workspace) || res.verification?.persisted !== true)) {
        setError('تم إنشاء المادة لكن لم يكتمل التحقق من حفظ ملف PDF. يرجى إعادة رفع الملف.');
        setSelectedSubjectId(res.workspace.subject.id);
        syncWorkspaceState(res.workspace);
        await loadSubjectsList(res.workspace.subject.id);
        await onRefreshGlobal();
        return;
      }
      setNewTitle('');
      setNewDesc('');
      setNewBookTitle('');
      setNewPdfFile(null);
      setShowCreateForm(false);
      setSelectedSubjectId(res.workspace.subject.id);
      syncWorkspaceState(res.workspace);
      await loadSubjectsList(res.workspace.subject.id);
      await onRefreshGlobal();
      setSuccess(
        res.workspace.fullBookAsset
          ? 'تم إنشاء المادة ورفع الكتاب الرسمي بصيغة PDF والتحقق من حفظه بنجاح.'
          : 'تم إنشاء المادة بنجاح. يمكنك الآن رفع ملف الكتاب PDF.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء المادة ورفع الكتاب.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUploadOrReplaceBookPdf = async (file: File | null) => {
    if (!file || !workspace) return;
    setError(null);
    setSuccess(null);
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setError('نوع الملف غير مدعوم. يجب اختيار ملف بصيغة PDF فقط.');
      return;
    }
    if (file.size === 0 || file.size > MAX_TEXTBOOK_PDF_BYTES) {
      setError('حجم ملف PDF غير صالح (يجب أن يكون أكبر من 0 وألا يتجاوز 50 ميجابايت).');
      return;
    }
    setBusyAction('upload_pdf');
    try {
      const form = new FormData();
      form.append('file', file);
      if (workspace.book?.title) form.append('bookTitle', workspace.book.title);
      const res = await apiFetch<{
        workspace: TextbookWorkspacePayload;
        verification?: { persisted?: boolean; deduplicated?: boolean; totalPages?: number | null };
      }>(
        `/api/textbook/subjects/${workspace.subject.id}/upload-pdf`,
        { method: 'POST', body: form }
      );
      if (!isVerifiedBookUploadWorkspace(res.workspace) || res.verification?.persisted !== true) {
        setError('لم يكتمل التحقق من حفظ ملف الكتاب في التخزين الدائم وقاعدة البيانات.');
        return;
      }
      syncWorkspaceState(res.workspace);
      await loadSubjectsList(workspace.subject.id);
      await onRefreshGlobal();
      setSuccess(
        res.verification?.deduplicated
          ? 'تم التحقق من أن هذا الكتاب محفوظ ومربوط بالمادة مسبقاً.'
          : 'تم حفظ كتاب المادة في التخزين الدائم والتحقق من سلامته بنجاح.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع ملف الكتاب PDF.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAnalyzeBookWithAi = async () => {
    if (!workspace) return;
    setError(null);
    setSuccess(null);
    setWarnings([]);
    setBusyAction('analyze_ai');
    try {
      const res = await apiFetch<{
        workspace: TextbookWorkspacePayload;
        warnings?: string[];
        usedOcrMode?: boolean;
      }>(`/api/textbook/subjects/${workspace.subject.id}/analyze`, {
        method: 'POST',
      });
      syncWorkspaceState(res.workspace);
      setWarnings(res.warnings || []);
      await loadSubjectsList(workspace.subject.id);
      setSuccess(
        `تم تحليل الكتاب واقتراح ${res.workspace.lessons.length} درساً مرتباً${
          res.usedOcrMode ? ' عبر القراءة البصرية OCR' : ''
        }. راجع البنية وعدّلها قبل الاعتماد.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحليل الكتاب بالذكاء الاصطناعي.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveStructure = async (): Promise<boolean> => {
    if (!workspace) return false;
    setError(null);
    setSuccess(null);
    if (!liveValidation.valid) {
      setError(liveValidation.errors[0] || 'يرجى تصحيح أخطاء نطاقات الصفحات والعناوين.');
      return false;
    }
    setBusyAction('save_structure');
    try {
      const res = await apiFetch<{
        workspace: TextbookWorkspacePayload;
        warnings?: string[];
      }>(`/api/textbook/subjects/${workspace.subject.id}/lessons/structure`, {
        method: 'PUT',
        body: JSON.stringify({ lessons: liveValidation.lessons }),
      });
      syncWorkspaceState(res.workspace);
      setWarnings(res.warnings || []);
      await loadSubjectsList(workspace.subject.id);
      setSuccess('تم حفظ تعديلات هيكل الدروس بنجاح.');
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ هيكل الدروس.');
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleApproveStructure = async () => {
    if (!workspace) return;
    if (dirty) {
      const saved = await handleSaveStructure();
      if (!saved) return;
    }
    setError(null);
    setSuccess(null);
    setBusyAction('approve');
    try {
      const res = await apiFetch<{
        workspace: TextbookWorkspacePayload;
        warnings?: string[];
      }>(`/api/textbook/subjects/${workspace.subject.id}/approve-structure`, {
        method: 'POST',
      });
      syncWorkspaceState(res.workspace);
      setWarnings(res.warnings || []);
      await loadSubjectsList(workspace.subject.id);
      setSuccess('تم اعتماد هيكل الدروس الكامل. يمكنك الآن تقسيم ملفات الدروس إلى PDF مستقل.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر اعتماد البنية.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSplitAllLessons = async () => {
    if (!workspace) return;
    if (dirty) {
      const saved = await handleSaveStructure();
      if (!saved) return;
    }
    setError(null);
    setSuccess(null);
    setBusyAction('split_all');
    try {
      const res = await apiFetch<{
        workspace: TextbookWorkspacePayload;
        splitCount: number;
        failedCount: number;
      }>(`/api/textbook/subjects/${workspace.subject.id}/split-lessons`, {
        method: 'POST',
      });
      syncWorkspaceState(res.workspace);
      await loadSubjectsList(workspace.subject.id);
      await onRefreshGlobal();
      if (res.failedCount > 0) {
        setError(
          `تم إنشاء ${res.splitCount} ملفاً وتعذر تقسيم ${res.failedCount} درساً. راجع ملاحظات كل درس أو ارفع ملفه يدوياً.`
        );
      } else {
        setSuccess(
          `تم استخراج ${res.splitCount} ملف PDF مستقل لكل درس مع بقاء الكتاب الأصلي الكامل محفوظاً.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تقسيم ملفات الدروس.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResplitSingleLesson = async (lessonId: number) => {
    if (!workspace) return;
    if (dirty) {
      const saved = await handleSaveStructure();
      if (!saved) return;
    }
    setError(null);
    setSuccess(null);
    setBusyAction(`split_${lessonId}`);
    try {
      const res = await apiFetch<{ workspace: TextbookWorkspacePayload }>(
        `/api/textbook/lessons/${lessonId}/split-pdf`,
        { method: 'POST' }
      );
      syncWorkspaceState(res.workspace);
      await loadSubjectsList(workspace.subject.id);
      setSuccess('تم إنشاء ملف PDF المستقل للدرس بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء ملف الدرس.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleManualLessonPdfUpload = async (lessonId: number, file: File | null) => {
    if (!file || !workspace) return;
    setError(null);
    setSuccess(null);
    setBusyAction(`upload_lesson_${lessonId}`);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await apiFetch<{ workspace: TextbookWorkspacePayload }>(
        `/api/textbook/lessons/${lessonId}/upload-pdf`,
        { method: 'POST', body: form }
      );
      syncWorkspaceState(res.workspace);
      await loadSubjectsList(workspace.subject.id);
      await onRefreshGlobal();
      setSuccess('تم رفع ملف PDF اليدوي وربطه بالدرس بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع ملف الدرس.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublishSubject = async () => {
    if (!workspace) return;
    if (dirty) {
      const saved = await handleSaveStructure();
      if (!saved) return;
    }
    setError(null);
    setSuccess(null);
    setBusyAction('publish');
    try {
      const res = await apiFetch<{ workspace: TextbookWorkspacePayload }>(
        `/api/textbook/subjects/${workspace.subject.id}/publish`,
        { method: 'POST' }
      );
      syncWorkspaceState(res.workspace);
      await loadSubjectsList(workspace.subject.id);
      await onRefreshGlobal();
      setSuccess('تم نشر المادة والدروس وملفات PDF للطلاب المعتمدين في هذا الصف بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر نشر المادة للطلاب.');
    } finally {
      setBusyAction(null);
    }
  };

  const updateLessonField = (
    index: number,
    patch: Partial<DraftLessonNode>
  ) => {
    setDraftLessons((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
    setDirty(true);
  };

  const addManualLesson = () => {
    const last = draftLessons[draftLessons.length - 1];
    const totalPages = workspace?.book?.totalPages || 999;
    const nextStart = last ? Math.min(totalPages, last.endPage + 1) : 1;
    setDraftLessons((prev) => [
      ...prev,
      {
        unitTitle: last?.unitTitle || 'الوحدة الأولى',
        title: `درس جديد ${prev.length + 1}`,
        description: '',
        objectives: [],
        startPage: nextStart,
        endPage: nextStart,
        estimatedMinutes: 20,
        sortOrder: prev.length + 1,
        status: 'draft',
      },
    ]);
    setDirty(true);
  };

  const handleDeleteDraftLesson = (index: number) => {
    setDraftLessons((prev) =>
      prev
        .filter((_, idx) => idx !== index)
        .map((item, idx) => ({ ...item, sortOrder: idx + 1 }))
    );
    setDirty(true);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            إدارة الكتب الدراسية وتقسيمها إلى دروس
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            أنشئ المادة، ارفع الكتاب الرسمي PDF، شغّل وكيل الذكاء الاصطناعي لتقسيم الدروس ومراجعتها، ثم أنشئ ملف PDF مستقل لكل درس وانشره للطلاب.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
        >
          <FolderPlus className="w-4 h-4" />
          <span>{showCreateForm ? 'إغلاق نموذج الإنشاء' : 'إنشاء مادة ورفع كتاب PDF'}</span>
        </button>
      </div>

      {/* Feedback banners */}
      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs leading-relaxed"
        >
          {error}
        </div>
      )}
      {warnings.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
          <div className="font-bold">تنبيهات مراجعة نطاق الصفحات:</div>
          {warnings.map((w, i) => (
            <div key={i}>• {w}</div>
          ))}
        </div>
      )}
      {success && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs leading-relaxed"
        >
          {success}
        </div>
      )}

      {/* Subject + Textbook PDF Creation Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateSubjectAndUpload}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900">
              إنشاء مادة جديدة ورفع الكتاب الرسمي (PDF)
            </h3>
            <span className="text-[11px] text-slate-500">
              الحد الأقصى لحجم الملف 50 ميجابايت · يُحفظ في التخزين الدائم
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label
                htmlFor="tb-grade-select"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                الصف الدراسي (من 12 صفاً)
              </label>
              <select
                id="tb-grade-select"
                required
                value={newGradeId}
                onChange={(e) => {
                  const gid = Number(e.target.value);
                  setNewGradeId(gid);
                  const g = grades.find((x) => x.id === gid);
                  setNewTermId(g?.terms[0]?.id || 0);
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-medium text-slate-900"
              >
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="tb-term-select"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                الفصل الدراسي
              </label>
              <select
                id="tb-term-select"
                required
                value={newTermId}
                onChange={(e) => setNewTermId(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-medium text-slate-900"
              >
                {(selectedGradeObj?.terms || []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="tb-subject-title"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                اسم المادة الدراسية
              </label>
              <input
                id="tb-subject-title"
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="مثال: العلوم العامة"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs text-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="tb-book-title"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                اسم الكتاب (اختياري)
              </label>
              <input
                id="tb-book-title"
                type="text"
                value={newBookTitle}
                onChange={(e) => setNewBookTitle(e.target.value)}
                placeholder="مثال: كتاب الطالب — الفصل الأول"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <div>
              <label
                htmlFor="tb-subject-desc"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                وصف المادة
              </label>
              <input
                id="tb-subject-desc"
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="وصف مختصر يظهر للطلاب عند تصفح المادة"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs text-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="tb-pdf-file"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                ملف الكتاب الرسمي (PDF)
              </label>
              <input
                id="tb-pdf-file"
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => setNewPdfFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-700 file:ml-3 file:px-3 file:py-1.5 file:rounded-lg file:border file:border-slate-200 file:bg-[#F8FAFC] file:text-xs file:font-semibold"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 whitespace-nowrap"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={busyAction === 'create_subject'}
              className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-60"
            >
              {busyAction === 'create_subject' ? 'جارٍ الحفظ والرفع...' : 'حفظ المادة ورفع الكتاب'}
            </button>
          </div>
        </form>
      )}

      {/* Workspace Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Subjects Directory */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900">المواد والكتب المسجلة</h3>
            <span className="text-[11px] text-slate-500 tabular-nums">
              {subjectsList.length} مادة
            </span>
          </div>

          {loadingList ? (
            <div className="py-8 text-center text-xs text-slate-500">جارٍ التحميل...</div>
          ) : subjectsList.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              لا توجد مواد مسجلة بعد. ابدأ بإنشاء مادة ورفع كتاب PDF.
            </div>
          ) : (
            <div className="space-y-2 max-h-[640px] overflow-y-auto">
              {subjectsList.map((s) => {
                const selected = selectedSubjectId === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setSelectedSubjectId(s.id);
                      setError(null);
                      setSuccess(null);
                      setWarnings([]);
                    }}
                    className={`w-full text-right p-3.5 rounded-xl border transition-colors space-y-1.5 ${
                      selected
                        ? 'bg-[#ECFDF5] border-teal-500'
                        : 'bg-[#F8FAFC] border-slate-200/80 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 truncate">{s.title}</span>
                      <span className="text-[11px] font-semibold text-teal-800 whitespace-nowrap">
                        {s.status === 'published' ? 'منشورة' : 'مسودة'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {s.gradeName} · {s.termNumber === 2 ? 'الترم الثاني' : 'الترم الأول'}
                    </div>
                    <div className="text-[11px] text-slate-600 tabular-nums">
                      {s.hasTextbookPdf
                        ? `كتاب PDF (${s.totalPages || '؟'} صفحة)`
                        : 'بدون ملف PDF'}
                      {' · '}
                      {s.lessonsCount} درس ({s.splitLessonsCount} ملف PDF)
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Active Subject Textbook & AI Lesson Division Studio */}
        <div className="lg:col-span-8 space-y-5">
          {!workspace ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
              <BookOpen className="w-9 h-9 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-800">اختر مادة لإدارة كتابها ودروسها</div>
              <p className="text-xs text-slate-500">
                يمكنك رفع ملف الكتاب الرسمي، تشغيل وكيل التقسيم الذكي، تعديل الدروس، وإنشاء ملفات PDF فردية.
              </p>
            </div>
          ) : (
            <>
              {/* Textbook Overview & Actions */}
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-base font-bold text-slate-900">
                      {workspace.subject.title}
                    </h3>
                    <div className="text-xs text-slate-500">
                      {workspace.subject.gradeName} · {workspace.subject.termName} · الحالة:{' '}
                      <span className="font-semibold text-teal-800">
                        {workspace.subject.status === 'published' ? 'منشورة للطلاب' : 'مسودة إدارية'}
                      </span>
                    </div>
                    {workspace.subject.description && (
                      <p className="text-xs text-slate-600">{workspace.subject.description}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer flex items-center gap-1.5 whitespace-nowrap">
                      <Upload className="w-3.5 h-3.5 text-teal-700" />
                      <span>
                        {busyAction === 'upload_pdf'
                          ? 'جارٍ الرفع...'
                          : workspace.fullBookAsset
                            ? 'استبدال كتاب PDF'
                            : 'رفع كتاب PDF'}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,application/pdf"
                        className="sr-only"
                        disabled={Boolean(busyAction)}
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          e.target.value = '';
                          handleUploadOrReplaceBookPdf(file);
                        }}
                      />
                    </label>

                    {workspace.fullBookAsset && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            openPdfPreview(
                              `${workspace.fullBookAsset!.downloadUrl}?inline=1`,
                              workspace.book?.title || workspace.subject.title,
                              `${workspace.fullBookAsset!.originalFilename} · ${workspace.book?.totalPages || '؟'} صفحة`
                            )
                          }
                          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5 text-slate-600" />
                          <span>معاينة الكتاب</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            downloadProtectedAsset(
                              workspace.fullBookAsset!.downloadUrl,
                              workspace.fullBookAsset!.originalFilename
                            ).catch((err) =>
                              setError(err instanceof Error ? err.message : 'تعذر تنزيل الكتاب')
                            )
                          }
                          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5 text-slate-600" />
                          <span>تنزيل الكتاب الكامل</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Textbook File Metadata & AI Action */}
                <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200/80 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1 text-xs">
                    <div className="font-bold text-slate-900">
                      {workspace.book?.title || `كتاب ${workspace.subject.title}`}
                    </div>
                    {workspace.fullBookAsset ? (
                      <div className="text-slate-600 tabular-nums">
                        {workspace.fullBookAsset.originalFilename} ·{' '}
                        {formatFileSizeArabic(workspace.fullBookAsset.sizeBytes)} ·{' '}
                        {workspace.book?.totalPages || '؟'} صفحة ·{' '}
                        <span className="text-teal-800 font-semibold">
                          {ANALYSIS_STATUS_LABELS[workspace.book?.aiAnalysisStatus || 'none'] ||
                            workspace.book?.aiAnalysisStatus}
                        </span>
                      </div>
                    ) : (
                      <div className="text-amber-800">
                        لم يُرفع ملف الكتاب الرسمي (PDF) بعد. ارفعه أولاً لتفعيل التقسيم الذكي.
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={!workspace.fullBookAsset || Boolean(busyAction)}
                    onClick={handleAnalyzeBookWithAi}
                    className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {busyAction === 'analyze_ai'
                        ? 'جارٍ قراءة الكتاب وتقسيمه...'
                        : 'تحليل الكتاب وتقسيمه إلى دروس'}
                    </span>
                  </button>
                </div>

                {/* Extracted TOC summary if available */}
                {workspace.book?.aiTocSummary && workspace.book.aiTocSummary.length > 0 && (
                  <details className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
                    <summary className="font-semibold text-slate-800 cursor-pointer">
                      فهرس الكتاب المستخرج بالذكاء الاصطناعي ({workspace.book.aiTocSummary.length} قسم)
                    </summary>
                    <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                      {workspace.book.aiTocSummary.map((toc, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] text-[11px]"
                        >
                          <span className="text-slate-800 truncate">
                            {toc.unitTitle ? `${toc.unitTitle} — ` : ''}
                            {toc.title}
                          </span>
                          <span className="text-slate-500 tabular-nums shrink-0">
                            ص {toc.startPage}–{toc.endPage}
                          </span>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </section>

              {/* Lesson Structure Review & Splitting Workbench */}
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      مراجعة الدروس وتقسيم ملفات PDF الفردية
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {draftLessons.length} درس ·{' '}
                      {draftLessons.filter((l) => Boolean(l.pdfAssetId)).length} ملف PDF منفصل جاهز
                      {dirty ? ' · توجد تعديلات غير محفوظة' : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={addManualLesson}
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة درس يدوياً</span>
                    </button>

                    <button
                      type="button"
                      disabled={draftLessons.length === 0 || Boolean(busyAction)}
                      onClick={handleSaveStructure}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-xs font-semibold text-slate-900 whitespace-nowrap disabled:opacity-50"
                    >
                      {busyAction === 'save_structure' ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
                    </button>

                    <button
                      type="button"
                      disabled={draftLessons.length === 0 || Boolean(busyAction)}
                      onClick={handleApproveStructure}
                      className="px-3.5 py-2 rounded-xl bg-[#FEF7E6] border border-amber-200 hover:bg-amber-100 text-xs font-semibold text-amber-950 flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-amber-700" />
                      <span>{busyAction === 'approve' ? 'جارٍ الاعتماد...' : 'اعتماد التقسيم'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={
                        !workspace.fullBookAsset ||
                        draftLessons.length === 0 ||
                        Boolean(busyAction)
                      }
                      onClick={handleSplitAllLessons}
                      className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                      <span>
                        {busyAction === 'split_all'
                          ? 'جارٍ تقسيم الملفات...'
                          : 'تقسيم ملفات PDF للدروس'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={draftLessons.length === 0 || Boolean(busyAction)}
                      onClick={handlePublishSubject}
                      className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>{busyAction === 'publish' ? 'جارٍ النشر...' : 'نشر المادة للطلاب'}</span>
                    </button>
                  </div>
                </div>

                {!liveValidation.valid && draftLessons.length > 0 && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-1">
                    {liveValidation.errors.map((errMsg, idx) => (
                      <div key={idx}>• {errMsg}</div>
                    ))}
                  </div>
                )}

                {draftLessons.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    لا توجد دروس مقترحة بعد. ارفع كتاب PDF واضغط «تحليل الكتاب وتقسيمه إلى دروس» أو أضف درساً يدوياً.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {draftLessons.map((lesson, idx) => {
                      const serverLesson = lesson.id
                        ? workspace.lessons.find((x) => x.id === lesson.id)
                        : null;
                      const pdfAsset = serverLesson?.lessonPdfAsset ?? null;
                      const totalPages = workspace.book?.totalPages ?? undefined;

                      return (
                        <div
                          key={lesson.id ? `lesson-${lesson.id}` : `new-${idx}`}
                          className="p-4 rounded-xl border border-slate-200 bg-[#F8FAFC]/60 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="w-6 h-6 rounded-lg bg-teal-700 text-white font-bold flex items-center justify-center tabular-nums">
                                {idx + 1}
                              </span>
                              <span className="font-semibold text-slate-700">
                                الحالة:{' '}
                                {lesson.status === 'published'
                                  ? 'منشور'
                                  : lesson.status === 'approved'
                                    ? 'معتمد'
                                    : 'مسودة'}
                              </span>
                              <span className="text-slate-400">·</span>
                              {pdfAsset ? (
                                <span className="text-emerald-700 font-semibold tabular-nums">
                                  ملف PDF جاهز ({formatFileSizeArabic(pdfAsset.sizeBytes)})
                                </span>
                              ) : lesson.splitError ? (
                                <span className="text-rose-700 font-semibold">
                                  تعذر التقسيم: {lesson.splitError}
                                </span>
                              ) : (
                                <span className="text-slate-500">بانتظار تقسيم ملف PDF</span>
                              )}
                            </div>

                            {/* Lesson Order, Merge, Split, Preview & Delete Controls */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={idx === 0}
                                aria-label={`تحريك الدرس ${lesson.title} للأعلى`}
                                onClick={() => {
                                  setDraftLessons((prev) => reorderDraftLesson(prev, idx, 'up'));
                                  setDirty(true);
                                }}
                                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === draftLessons.length - 1}
                                aria-label={`تحريك الدرس ${lesson.title} للأسفل`}
                                onClick={() => {
                                  setDraftLessons((prev) => reorderDraftLesson(prev, idx, 'down'));
                                  setDirty(true);
                                }}
                                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              {idx < draftLessons.length - 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDraftLessons((prev) => mergeDraftLessons(prev, idx));
                                    setDirty(true);
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Combine className="w-3 h-3" />
                                  <span>دمج مع التالي</span>
                                </button>
                              )}
                              {lesson.endPage > lesson.startPage && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSplitIndex(splitIndex === idx ? null : idx);
                                    setSplitAfterPage(
                                      Math.floor((lesson.startPage + lesson.endPage) / 2)
                                    );
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Scissors className="w-3 h-3" />
                                  <span>تقسيم الدرس</span>
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label={`حذف الدرس ${lesson.title}`}
                                onClick={() => handleDeleteDraftLesson(idx)}
                                className="p-1.5 rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Editable Fields */}
                          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                            <div className="md:col-span-3">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                الوحدة / الفصل
                              </label>
                              <input
                                type="text"
                                value={lesson.unitTitle}
                                onChange={(e) =>
                                  updateLessonField(idx, { unitTitle: e.target.value })
                                }
                                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                              />
                            </div>
                            <div className="md:col-span-5">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                عنوان الدرس
                              </label>
                              <input
                                type="text"
                                value={lesson.title}
                                onChange={(e) =>
                                  updateLessonField(idx, { title: e.target.value })
                                }
                                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900"
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                من صفحة
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={totalPages}
                                value={lesson.startPage}
                                onChange={(e) =>
                                  updateLessonField(idx, {
                                    startPage: Math.max(1, Number(e.target.value) || 1),
                                  })
                                }
                                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 tabular-nums"
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                إلى صفحة
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={totalPages}
                                value={lesson.endPage}
                                onChange={(e) =>
                                  updateLessonField(idx, {
                                    endPage: Math.max(1, Number(e.target.value) || 1),
                                  })
                                }
                                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 tabular-nums"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                            <div className="md:col-span-7">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                وصف الدرس
                              </label>
                              <input
                                type="text"
                                value={lesson.description}
                                onChange={(e) =>
                                  updateLessonField(idx, { description: e.target.value })
                                }
                                placeholder="وصف تعليمي موجز لموضوع الدرس"
                                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                              />
                            </div>
                            <div className="md:col-span-5 flex flex-wrap items-center justify-end gap-2">
                              {(pdfAsset || workspace.fullBookAsset) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (pdfAsset) {
                                      openPdfPreview(
                                        `${pdfAsset.downloadUrl}?inline=1`,
                                        lesson.title,
                                        `صفحات ${lesson.startPage}–${lesson.endPage}`
                                      );
                                    } else if (workspace.fullBookAsset) {
                                      openPdfPreview(
                                        `${workspace.fullBookAsset.downloadUrl}?inline=1`,
                                        lesson.title,
                                        `معاينة من الكتاب الكامل · صفحة ${lesson.startPage}`,
                                        lesson.startPage
                                      );
                                    }
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>معاينة الدرس</span>
                                </button>
                              )}

                              {pdfAsset && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    downloadProtectedAsset(
                                      pdfAsset.downloadUrl,
                                      pdfAsset.originalFilename
                                    ).catch((err) =>
                                      setError(err instanceof Error ? err.message : 'تعذر التنزيل')
                                    )
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>تنزيل PDF</span>
                                </button>
                              )}

                              {lesson.id && workspace.fullBookAsset && (
                                <button
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() => handleResplitSingleLesson(lesson.id!)}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 flex items-center gap-1 whitespace-nowrap"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  <span>{pdfAsset ? 'إعادة التقسيم' : 'إنشاء PDF'}</span>
                                </button>
                              )}

                              {lesson.id && (
                                <label className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer flex items-center gap-1 whitespace-nowrap">
                                  <FileText className="w-3 h-3" />
                                  <span>رفع يدوي</span>
                                  <input
                                    type="file"
                                    accept=".pdf,application/pdf"
                                    className="sr-only"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0] || null;
                                      e.target.value = '';
                                      handleManualLessonPdfUpload(lesson.id!, f);
                                    }}
                                  />
                                </label>
                              )}
                            </div>
                          </div>

                          {/* Split Lesson Inline Control */}
                          {splitIndex === idx && (
                            <div className="p-3 rounded-lg bg-white border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="text-slate-700">
                                تقسيم «{lesson.title}» (ص {lesson.startPage}–{lesson.endPage}) بعد الصفحة رقم:
                              </span>
                              <div className="flex items-center gap-2">
                                <input
                                  type="number"
                                  min={lesson.startPage}
                                  max={lesson.endPage - 1}
                                  value={splitAfterPage}
                                  onChange={(e) => setSplitAfterPage(Number(e.target.value))}
                                  className="w-20 px-2.5 py-1 rounded-lg border border-slate-200 text-xs tabular-nums"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const res = splitDraftLesson(draftLessons, idx, splitAfterPage);
                                    if (!res.valid) {
                                      setError(res.error || 'نقطة التقسيم غير صالحة.');
                                      return;
                                    }
                                    setDraftLessons(res.lessons);
                                    setSplitIndex(null);
                                    setDirty(true);
                                  }}
                                  className="px-3 py-1 rounded-lg bg-teal-700 text-white text-xs font-semibold"
                                >
                                  تأكيد التقسيم
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      {/* Inline PDF Preview Modal */}
      {previewModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-5xl h-[86vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 truncate">{previewModal.title}</div>
                <div className="text-[11px] text-slate-500 truncate">{previewModal.subtitle}</div>
              </div>
              <button
                type="button"
                aria-label="إغلاق المعاينة"
                onClick={() => {
                  URL.revokeObjectURL(previewModal.blobUrl);
                  setPreviewModal(null);
                }}
                className="p-2 rounded-xl text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <iframe
              title={previewModal.title}
              src={previewModal.blobUrl}
              className="w-full flex-1 bg-slate-100"
            />
          </div>
        </div>
      )}
    </div>
  );
};
