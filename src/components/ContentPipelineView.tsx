import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Layers,
  BookOpen,
  FileText,
  Upload,
  Sparkles,
  Scissors,
  ClipboardCheck,
  CheckCircle2,
  Plus,
  Edit3,
  Trash2,
  Eye,
  Download,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  X,
  AlertCircle,
  Send,
  Archive,
} from 'lucide-react';
import {
  ApiError,
  apiFetch,
  downloadProtectedAsset,
  fetchProtectedBlobUrl,
  generateIdempotencyKey,
} from '../lib/api';
import type {
  AuthUser,
  BreadcrumbItem,
  GradeLevelItem,
  LessonDetail,
  LessonSummary,
  SubjectItem,
  TextbookWorkspacePayload,
} from '../types';
import {
  ALLOWED_WORKFLOW_STATUSES,
  getWorkflowStatusMeta,
  STAGE_LABELS,
} from '../services/domain/workflowStatus';
import {
  isVerifiedBookUploadWorkspace,
  MAX_TEXTBOOK_PDF_BYTES,
  unwrapTextbookWorkspaceResponse,
} from '../services/domain/textbookPersistence';
import { AssessmentsView } from './AssessmentsView';
import { ConfirmDialog } from './ConfirmDialog';

interface ContentPipelineViewProps {
  user: AuthUser;
  grades: GradeLevelItem[];
  subjects: SubjectItem[];
  initialSubjectId?: number | null;
  initialStage?: number;
  onRefresh: () => Promise<void>;
  onBreadcrumbsChange?: (crumbs: BreadcrumbItem[]) => void;
}

const PIPELINE_STAGES = [
  { id: 1, title: 'الصف والفصل', fullTitle: '1. اختيار الصف الدراسي والفصل الدراسي', icon: Layers },
  { id: 2, title: 'المادة التعليمية', fullTitle: '2. اختيار المادة التعليمية', icon: BookOpen },
  { id: 3, title: 'الوحدات والدروس', fullTitle: '3. إدارة الوحدات والدروس', icon: FileText },
  { id: 4, title: 'الكتب والملفات', fullTitle: '4. رفع الكتب والملفات', icon: Upload },
  { id: 5, title: 'تحليل PDF', fullTitle: '5. تحليل ملفات PDF واستخراج المحتوى', icon: Sparkles },
  { id: 6, title: 'تقسيم الدروس', fullTitle: '6. تقسيم الدروس ومراجعة محتواها', icon: Scissors },
  { id: 7, title: 'الاختبارات', fullTitle: '7. إنشاء الاختبارات والتدريبات', icon: ClipboardCheck },
  { id: 8, title: 'المراجعة والنشر', fullTitle: '8. مراجعة المحتوى واعتماده ونشره', icon: CheckCircle2 },
] as const;

interface EditableStructureRow {
  id?: number;
  unitTitle: string;
  title: string;
  description: string;
  startPage: number;
  endPage: number;
  estimatedMinutes: number;
}

export const ContentPipelineView: React.FC<ContentPipelineViewProps> = ({
  user,
  grades,
  subjects,
  initialSubjectId,
  initialStage = 1,
  onRefresh,
  onBreadcrumbsChange,
}) => {
  const [stage, setStage] = useState<number>(initialStage);
  const [selectedGradeId, setSelectedGradeId] = useState<number>(0);
  const [selectedTermId, setSelectedTermId] = useState<number>(0);
  const [selectedSubjectId, setSelectedSubjectId] = useState<number>(initialSubjectId || 0);
  const [stageFilter, setStageFilter] = useState<'all' | 'elementary' | 'middle' | 'high'>('all');

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Create Subject Modal (Stage 2)
  const [createSubjOpen, setCreateSubjOpen] = useState(false);
  const [newSubjTitle, setNewSubjTitle] = useState('');
  const [newSubjDesc, setNewSubjDesc] = useState('');
  const [savingSubj, setSavingSubj] = useState(false);

  // Units & Lessons (Stage 3)
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [editingUnitId, setEditingUnitId] = useState<number | null>(null);
  const [unitTitle, setUnitTitle] = useState('');
  const [unitObj, setUnitObj] = useState('');
  const [savingUnit, setSavingUnit] = useState(false);

  const [lessonModalOpen, setLessonModalOpen] = useState(false);
  const [editingLesson, setEditingLesson] = useState<LessonDetail | null>(null);
  const [lessonUnitId, setLessonUnitId] = useState<number>(0);
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonObjectivesText, setLessonObjectivesText] = useState('');
  const [lessonExplanation, setLessonExplanation] = useState('');
  const [lessonMinutes, setLessonMinutes] = useState(20);
  const [lessonStatus, setLessonStatus] = useState('draft');
  const [savingLesson, setSavingLesson] = useState(false);
  const [loadingLessonDetail, setLoadingLessonDetail] = useState(false);

  // Textbook Workspace (Stages 4, 5, 6, 8)
  const [workspace, setWorkspace] = useState<TextbookWorkspacePayload | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [analyzingPdf, setAnalyzingPdf] = useState(false);
  const [splittingPdf, setSplittingPdf] = useState(false);
  const [savingStructure, setSavingStructure] = useState(false);
  const [approvingStructure, setApprovingStructure] = useState(false);
  const [publishingSubject, setPublishingSubject] = useState(false);
  const [aiNotes, setAiNotes] = useState('');
  const [structureRows, setStructureRows] = useState<EditableStructureRow[]>([]);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState<string>('');
  const pdfFileInputRef = useRef<HTMLInputElement | null>(null);
  const extraAssetInputRef = useRef<HTMLInputElement | null>(null);
  const [extraAssetKind, setExtraAssetKind] = useState('summary');
  const [extraAssetTitle, setExtraAssetTitle] = useState('');
  const [uploadingExtraAsset, setUploadingExtraAsset] = useState(false);

  // Confirmations
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Initialize from initialSubjectId or first grade/term
  useEffect(() => {
    if (initialSubjectId) {
      const found = subjects.find((s) => s.id === initialSubjectId);
      if (found) {
        if (found.gradeLevelId) setSelectedGradeId(found.gradeLevelId);
        if (found.academicTermId) setSelectedTermId(found.academicTermId);
        setSelectedSubjectId(found.id);
        setStage(initialStage >= 3 ? initialStage : 3);
        return;
      }
    }
    if (!selectedGradeId && grades.length > 0) {
      setSelectedGradeId(grades[0].id);
      if (grades[0].terms?.[0]) setSelectedTermId(grades[0].terms[0].id);
    }
  }, [initialSubjectId, initialStage, grades, subjects, selectedGradeId]);

  const selectedGrade = useMemo(
    () => grades.find((g) => g.id === selectedGradeId) || null,
    [grades, selectedGradeId]
  );

  const selectedTerm = useMemo(
    () => selectedGrade?.terms.find((t) => t.id === selectedTermId) || null,
    [selectedGrade, selectedTermId]
  );

  const termSubjects = useMemo(
    () =>
      subjects.filter(
        (s) =>
          (!selectedGradeId || s.gradeLevelId === selectedGradeId) &&
          (!selectedTermId || s.academicTermId === selectedTermId)
      ),
    [subjects, selectedGradeId, selectedTermId]
  );

  const selectedSubject = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId) || null,
    [subjects, selectedSubjectId]
  );

  // Propagate live contextual breadcrumbs
  useEffect(() => {
    if (!onBreadcrumbsChange) return;
    const crumbs: BreadcrumbItem[] = [
      { label: 'خط إنتاج المحتوى', onClick: () => setStage(1) },
    ];
    if (selectedGrade) {
      crumbs.push({
        label: selectedTerm ? `${selectedGrade.name} · ${selectedTerm.shortName}` : selectedGrade.name,
        onClick: () => setStage(2),
      });
    }
    if (selectedSubject) {
      crumbs.push({ label: selectedSubject.title, onClick: () => setStage(3) });
    }
    const activeStageObj = PIPELINE_STAGES.find((s) => s.id === stage);
    if (activeStageObj) {
      crumbs.push({ label: activeStageObj.title });
    }
    onBreadcrumbsChange(crumbs);
  }, [onBreadcrumbsChange, selectedGrade, selectedTerm, selectedSubject, stage]);

  const applyWorkspacePayload = useCallback((raw: unknown): TextbookWorkspacePayload | null => {
    const unwrapped = unwrapTextbookWorkspaceResponse<TextbookWorkspacePayload>(raw);
    if (!unwrapped) return null;
    setWorkspace(unwrapped);
    setStructureRows(
      (unwrapped.lessons || []).map((l) => ({
        id: l.id,
        unitTitle: l.unitTitle || 'الوحدة الأولى',
        title: l.title,
        description: l.description || '',
        startPage: l.startPage || 1,
        endPage: l.endPage || l.startPage || 1,
        estimatedMinutes: l.estimatedMinutes || 20,
      }))
    );
    return unwrapped;
  }, []);

  // Load textbook workspace when subject is selected and stage >= 4
  const loadTextbookWorkspace = useCallback(async (subjId: number) => {
    if (!subjId) return;
    setLoadingWorkspace(true);
    try {
      const raw = await apiFetch<{ workspace: TextbookWorkspacePayload }>(
        `/api/textbook/subjects/${subjId}/workspace`
      );
      const unwrapped = applyWorkspacePayload(raw);
      if (!unwrapped) {
        setError('تعذر قراءة بيانات كتاب المادة من الخادم.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل مساحة عمل الكتاب.');
    } finally {
      setLoadingWorkspace(false);
    }
  }, [applyWorkspacePayload]);

  useEffect(() => {
    if (selectedSubjectId && stage >= 4) {
      void loadTextbookWorkspace(selectedSubjectId);
    }
  }, [selectedSubjectId, stage, loadTextbookWorkspace]);

  // Clean up blob preview URL on unmount
  useEffect(() => {
    return () => {
      if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
    };
  }, [previewBlobUrl]);

  const handleOpenPreview = async (url: string, title: string) => {
    setError(null);
    try {
      if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
      const blobUrl = await fetchProtectedBlobUrl(`${url}?inline=1`);
      setPreviewBlobUrl(blobUrl);
      setPreviewTitle(title);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر معاينة ملف PDF.');
    }
  };

  // Stage 2: Create Subject
  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubjTitle.trim() || !selectedGradeId || !selectedTermId) return;
    setSavingSubj(true);
    setError(null);
    try {
      const res = await apiFetch<{ subject: { id: number } }>('/api/content/subjects', {
        method: 'POST',
        idempotencyKey: generateIdempotencyKey('pipeline_subj'),
        body: JSON.stringify({
          title: newSubjTitle.trim(),
          description: newSubjDesc.trim(),
          gradeLevelId: selectedGradeId,
          academicTermId: selectedTermId,
          status: 'draft',
        }),
      });
      setNewSubjTitle('');
      setNewSubjDesc('');
      setCreateSubjOpen(false);
      await onRefresh();
      setSelectedSubjectId(res.subject.id);
      setSuccessMsg('تم إنشاء المادة بنجاح كمسودة.');
      setStage(3);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء المادة.');
    } finally {
      setSavingSubj(false);
    }
  };

  // Stage 3: Units CRUD
  const openCreateUnit = () => {
    setEditingUnitId(null);
    setUnitTitle('');
    setUnitObj('');
    setUnitModalOpen(true);
  };

  const openEditUnit = (u: { id: number; title: string; generalObjective: string }) => {
    setEditingUnitId(u.id);
    setUnitTitle(u.title);
    setUnitObj(u.generalObjective || '');
    setUnitModalOpen(true);
  };

  const handleSaveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSubject || !unitTitle.trim()) return;
    setSavingUnit(true);
    setError(null);
    try {
      if (editingUnitId) {
        await apiFetch(`/api/content/units/${editingUnitId}`, {
          method: 'PATCH',
          body: JSON.stringify({ title: unitTitle.trim(), generalObjective: unitObj.trim() }),
        });
        setSuccessMsg('تم تحديث الوحدة الدراسية بنجاح.');
      } else {
        await apiFetch('/api/content/units', {
          method: 'POST',
          idempotencyKey: generateIdempotencyKey('unit'),
          body: JSON.stringify({
            subjectId: selectedSubject.id,
            academicTermId: selectedSubject.academicTermId,
            title: unitTitle.trim(),
            generalObjective: unitObj.trim(),
            sortOrder: (selectedSubject.units?.length || 0) + 1,
          }),
        });
        setSuccessMsg('تم إضافة الوحدة الدراسية بنجاح.');
      }
      setUnitModalOpen(false);
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الوحدة.');
    } finally {
      setSavingUnit(false);
    }
  };

  // Stage 3: Lessons CRUD with Optimistic Concurrency
  const openCreateLesson = (unitId?: number) => {
    setEditingLesson(null);
    setLessonUnitId(unitId || selectedSubject?.units?.[0]?.id || 0);
    setLessonTitle('');
    setLessonObjectivesText('');
    setLessonExplanation('');
    setLessonMinutes(20);
    setLessonStatus('draft');
    setLessonModalOpen(true);
  };

  const openEditLesson = async (summary: LessonSummary) => {
    setLoadingLessonDetail(true);
    setError(null);
    try {
      const res = await apiFetch<{ lesson: LessonDetail }>(`/api/content/lessons/${summary.id}`);
      const d = res.lesson;
      setEditingLesson(d);
      setLessonUnitId(d.unitId);
      setLessonTitle(d.title);
      setLessonObjectivesText((d.objectives || []).join('\n'));
      setLessonExplanation(d.explanation || '');
      setLessonMinutes(d.estimatedMinutes || 20);
      setLessonStatus(d.status || 'draft');
      setLessonModalOpen(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل تفاصيل الدرس.');
    } finally {
      setLoadingLessonDetail(false);
    }
  };

  const handleSaveLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSubject || !lessonTitle.trim()) return;
    setSavingLesson(true);
    setError(null);
    const objectives = lessonObjectivesText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    try {
      if (editingLesson) {
        await apiFetch(`/api/content/lessons/${editingLesson.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: lessonTitle.trim(),
            objectives,
            explanation: lessonExplanation,
            estimatedMinutes: lessonMinutes,
            status: lessonStatus,
            expectedVersion: editingLesson.version,
          }),
        });
        setSuccessMsg('تم حفظ تعديلات الدرس بنجاح.');
      } else {
        if (!lessonUnitId) {
          setError('يرجى إنشاء وحدة دراسية أولاً قبل إضافة الدرس.');
          setSavingLesson(false);
          return;
        }
        await apiFetch('/api/content/lessons', {
          method: 'POST',
          idempotencyKey: generateIdempotencyKey('lesson'),
          body: JSON.stringify({
            subjectId: selectedSubject.id,
            unitId: lessonUnitId,
            title: lessonTitle.trim(),
            objectives,
            explanation: lessonExplanation,
            estimatedMinutes: lessonMinutes,
            status: lessonStatus,
          }),
        });
        setSuccessMsg('تم إضافة الدرس وحفظه في قاعدة البيانات بنجاح.');
      }
      setLessonModalOpen(false);
      await onRefresh();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        setError(err.message);
        await onRefresh();
      } else {
        setError(err instanceof Error ? err.message : 'تعذر حفظ الدرس.');
      }
    } finally {
      setSavingLesson(false);
    }
  };

  const handleQuickLessonStatus = async (lesson: LessonSummary, nextStatus: string) => {
    setError(null);
    try {
      await apiFetch(`/api/content/lessons/${lesson.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, expectedVersion: lesson.version }),
      });
      setSuccessMsg(`تم تحديث حالة الدرس إلى "${getWorkflowStatusMeta(nextStatus).label}".`);
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة الدرس.');
      await onRefresh();
    }
  };

  // Stage 4: Upload / Replace Full Subject Textbook PDF
  const handleUploadTextbookPdf = async (file: File) => {
    if (!selectedSubject) return;
    setError(null);
    setSuccessMsg(null);

    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setError('نوع الملف غير مدعوم. يجب اختيار كتاب مدرسي بصيغة PDF فقط.');
      return;
    }
    if (file.size === 0) {
      setError('الملف المختار فارغ ولا يمكن رفعه.');
      return;
    }
    if (file.size > MAX_TEXTBOOK_PDF_BYTES) {
      setError('حجم ملف PDF يتجاوز الحد الأقصى المسموح به (50 ميجابايت).');
      return;
    }

    setUploadingPdf(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch<{
        workspace?: TextbookWorkspacePayload;
        verification?: {
          persisted?: boolean;
          totalPages?: number | null;
          deduplicated?: boolean;
        };
      }>(`/api/textbook/subjects/${selectedSubject.id}/upload-pdf`, {
        method: 'POST',
        body: fd,
      });

      const unwrapped = applyWorkspacePayload(res);
      if (!isVerifiedBookUploadWorkspace(unwrapped) || res.verification?.persisted !== true) {
        setError('لم يكتمل التحقق من حفظ ملف الكتاب في قاعدة البيانات والتخزين. يرجى المحاولة مجدداً.');
        await loadTextbookWorkspace(selectedSubject.id);
        return;
      }

      const pagesHint = unwrapped?.book?.totalPages
        ? ` (${unwrapped.book.totalPages} صفحة)`
        : '';
      setSuccessMsg(
        res.verification?.deduplicated
          ? `تم التحقق من أن هذا الكتاب محفوظ ومربوط بالمادة مسبقاً${pagesHint}.`
          : `تم رفع وحفظ كتاب المادة الرسمي والتحقق من تخزينه بنجاح${pagesHint}.`
      );
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر رفع ملف الكتاب.');
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleUploadExtraAsset = async (file: File) => {
    if (!selectedSubject) return;
    setUploadingExtraAsset(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('subjectId', String(selectedSubject.id));
      if (selectedSubject.gradeLevelId) fd.append('gradeLevelId', String(selectedSubject.gradeLevelId));
      if (selectedSubject.academicTermId) {
        fd.append('academicTermId', String(selectedSubject.academicTermId));
      }
      fd.append('assetKind', extraAssetKind);
      fd.append('title', extraAssetTitle.trim() || file.name);
      fd.append('status', 'published');
      const res = await apiFetch<{
        asset?: { id: number };
        verification?: { persisted?: boolean };
      }>('/api/library/assets/upload', { method: 'POST', body: fd });
      if (!res.asset?.id || res.verification?.persisted !== true) {
        setError('لم يكتمل التحقق من حفظ الملف الإضافي في التخزين الدائم.');
        return;
      }
      setExtraAssetTitle('');
      setSuccessMsg('تم رفع الملف الإضافي وحفظه والتحقق منه في مكتبة المادة.');
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر رفع الملف الإضافي.');
    } finally {
      setUploadingExtraAsset(false);
    }
  };

  // Stage 5: Analyze Textbook PDF with AI
  const handleAnalyzeTextbook = async () => {
    if (!selectedSubject) return;
    setAnalyzingPdf(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{
        workspace?: TextbookWorkspacePayload;
        warnings?: string[];
        usedOcrMode?: boolean;
      }>(`/api/textbook/subjects/${selectedSubject.id}/analyze`, {
        method: 'POST',
        body: JSON.stringify({ instructions: aiNotes.trim() }),
      });
      const unwrapped = applyWorkspacePayload(res);
      const count = unwrapped?.lessons?.length ?? 0;
      setSuccessMsg(
        `اكتمل تحليل الكتاب واستخراج ${count} درساً للمراجعة اليدوية قبل الاعتماد${
          res.usedOcrMode ? ' (وضع OCR البصري)' : ''
        }.`
      );
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحليل ملف PDF بالذكاء الاصطناعي.');
    } finally {
      setAnalyzingPdf(false);
    }
  };

  // Stage 6: Save Structure + Approve + Split PDF
  const handleSaveStructure = async () => {
    if (!selectedSubject || structureRows.length === 0) return;
    setSavingStructure(true);
    setError(null);
    try {
      const res = await apiFetch<{ workspace?: TextbookWorkspacePayload }>(
        `/api/textbook/subjects/${selectedSubject.id}/lessons/structure`,
        {
          method: 'PUT',
          body: JSON.stringify({ lessons: structureRows }),
        }
      );
      applyWorkspacePayload(res);
      setSuccessMsg('تم حفظ تعديلات هيكل الدروس ونطاق الصفحات بنجاح.');
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ هيكل الدروس.');
    } finally {
      setSavingStructure(false);
    }
  };

  const handleApproveStructure = async () => {
    if (!selectedSubject) return;
    setApprovingStructure(true);
    setError(null);
    try {
      const res = await apiFetch<{ workspace?: TextbookWorkspacePayload }>(
        `/api/textbook/subjects/${selectedSubject.id}/approve-structure`,
        {
          method: 'POST',
          body: JSON.stringify({ lessons: structureRows }),
        }
      );
      applyWorkspacePayload(res);
      setSuccessMsg('تم اعتماد هيكل الدروس رسمياً. يمكنك الآن توليد ملفات PDF المستقلة لكل درس.');
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر اعتماد هيكل الدروس.');
    } finally {
      setApprovingStructure(false);
    }
  };

  const handleSplitLessons = async () => {
    if (!selectedSubject) return;
    setSplittingPdf(true);
    setError(null);
    try {
      const res = await apiFetch<{
        workspace?: TextbookWorkspacePayload;
        splitCount?: number;
        failedCount?: number;
      }>(`/api/textbook/subjects/${selectedSubject.id}/split-lessons`, {
        method: 'POST',
      });
      applyWorkspacePayload(res);
      setSuccessMsg(
        res.failedCount
          ? `تم تقسيم ${res.splitCount ?? 0} درس بنجاح، وتعذر تقسيم ${res.failedCount} درس — راجع أرقام الصفحات.`
          : `تم تقسيم ملف الكتاب وتوليد ملف PDF مستقل لـ ${res.splitCount ?? 0} درس بنجاح.`
      );
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تقسيم ملفات الدروس.');
    } finally {
      setSplittingPdf(false);
    }
  };

  // Stage 8: Publish Subject & Approved Lessons
  const handlePublishSubject = async () => {
    if (!selectedSubject) return;
    setPublishingSubject(true);
    setError(null);
    try {
      const res = await apiFetch<{ workspace?: TextbookWorkspacePayload }>(
        `/api/textbook/subjects/${selectedSubject.id}/publish`,
        {
          method: 'POST',
        }
      );
      applyWorkspacePayload(res);
      setSuccessMsg('تم نشر المادة وكتابها الرسمي ودروسها المعتمدة وأصبحت متاحة فوراً لطلاب الصف.');
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر نشر المادة.');
    } finally {
      setPublishingSubject(false);
    }
  };

  const handleSetSubjectStatus = async (nextStatus: string) => {
    if (!selectedSubject) return;
    setError(null);
    try {
      await apiFetch(`/api/content/subjects/${selectedSubject.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          expectedUpdatedAt: selectedSubject.updatedAt,
        }),
      });
      setSuccessMsg(`تم تحديث حالة المادة إلى "${getWorkflowStatusMeta(nextStatus).label}".`);
      await Promise.all([onRefresh(), loadTextbookWorkspace(selectedSubject.id)]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة المادة.');
    }
  };

  const canEnterStage = (targetStage: number): boolean => {
    if (targetStage === 1) return true;
    if (targetStage === 2) return Boolean(selectedGradeId && selectedTermId);
    return Boolean(selectedSubjectId);
  };

  const filteredGrades = grades.filter((g) => stageFilter === 'all' || g.stage === stageFilter);

  const runConfirm = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const activeStageMeta = PIPELINE_STAGES.find((s) => s.id === stage) || PIPELINE_STAGES[0];
  const selectedSubjectStatusMeta = selectedSubject
    ? getWorkflowStatusMeta(selectedSubject.status)
    : null;

  return (
    <div className="space-y-5" data-testid="content-pipeline-view">
      {/* Persistent Context Bar: Grade -> Term -> Subject + Current Status */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900">خط إنتاج المحتوى التعليمي</h1>
            <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
              <span>{selectedGrade ? selectedGrade.name : 'اختر الصف الدراسي'}</span>
              <span>·</span>
              <span>{selectedTerm ? selectedTerm.shortName : 'اختر الفصل'}</span>
              {selectedSubject && (
                <>
                  <span>·</span>
                  <span className="font-bold text-slate-900">{selectedSubject.title}</span>
                  {selectedSubjectStatusMeta && (
                    <span className={`font-semibold ${selectedSubjectStatusMeta.textClass}`}>
                      ({selectedSubjectStatusMeta.label})
                    </span>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={stage <= 1}
              onClick={() => setStage((s) => Math.max(1, s - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
              <span>السابق</span>
            </button>
            <button
              type="button"
              disabled={stage >= 8 || !canEnterStage(stage + 1)}
              onClick={() => setStage((s) => Math.min(8, s + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              <span>المرحلة التالية</span>
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 8-Stage Horizontal Stepper */}
        <div
          className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2"
          role="tablist"
          aria-label="مراحل إنتاج المحتوى"
        >
          {PIPELINE_STAGES.map((st) => {
            const Icon = st.icon;
            const active = stage === st.id;
            const unlocked = canEnterStage(st.id);
            const completed = st.id < stage && unlocked;
            return (
              <button
                key={st.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`pipeline-stage-${st.id}`}
                disabled={!unlocked}
                onClick={() => unlocked && setStage(st.id)}
                className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-right transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  active
                    ? 'bg-teal-700 border-teal-700 text-white font-bold'
                    : completed
                      ? 'bg-teal-50/70 border-teal-200 text-teal-900 font-semibold hover:bg-teal-50'
                      : 'bg-slate-50/70 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-lg text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums ${
                    active
                      ? 'bg-white/20 text-white'
                      : completed
                        ? 'bg-teal-700 text-white'
                        : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  {st.id}
                </span>
                <Icon className="w-3.5 h-3.5 shrink-0 hidden 2xl:block" />
                <span className="text-[11px] truncate">{st.title}</span>
              </button>
            );
          })}
        </div>
      </section>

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
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-800">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Stage Workspace Body */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-900">{activeStageMeta.fullTitle}</h2>
          {selectedSubject && stage >= 4 && (
            <button
              type="button"
              onClick={() => void loadTextbookWorkspace(selectedSubject.id)}
              disabled={loadingWorkspace}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingWorkspace ? 'animate-spin' : ''}`} />
              <span>مزامنة بيانات المادة</span>
            </button>
          )}
        </div>

        {/* STAGE 1: Choose Grade & Academic Term */}
        {stage === 1 && (
          <div className="space-y-4">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: 'كل المراحل (12 صفاً)' },
                  { id: 'elementary', label: STAGE_LABELS.elementary },
                  { id: 'middle', label: STAGE_LABELS.middle },
                  { id: 'high', label: STAGE_LABELS.high },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStageFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    stageFilter === tab.id
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredGrades.map((g) => {
                const isSelectedGrade = g.id === selectedGradeId;
                return (
                  <div
                    key={g.id}
                    className={`rounded-xl border p-4 space-y-3 ${
                      isSelectedGrade ? 'border-teal-400 bg-teal-50/30' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-slate-900">{g.name}</span>
                      <span className="text-[11px] text-slate-500">{STAGE_LABELS[g.stage]}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {g.terms.map((t) => {
                        const subjCount = subjects.filter(
                          (s) => s.gradeLevelId === g.id && s.academicTermId === t.id
                        ).length;
                        const activeTerm = isSelectedGrade && selectedTermId === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setSelectedGradeId(g.id);
                              setSelectedTermId(t.id);
                              setSelectedSubjectId(0);
                              setStage(2);
                            }}
                            className={`text-right px-3 py-2 rounded-xl border text-xs transition-colors cursor-pointer ${
                              activeTerm
                                ? 'bg-teal-700 border-teal-700 text-white font-bold'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-teal-300'
                            }`}
                          >
                            <div>{t.shortName}</div>
                            <div
                              className={`text-[10px] mt-0.5 tabular-nums ${
                                activeTerm ? 'text-teal-100' : 'text-slate-400'
                              }`}
                            >
                              {subjCount} مادة
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* STAGE 2: Choose or Create Subject */}
        {stage === 2 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600">
                اختر مادة تعليمية لمتابعة إعدادها ضمن{' '}
                <strong className="text-slate-900">
                  {selectedGrade?.name} — {selectedTerm?.shortName}
                </strong>
                ، أو أنشئ مادة جديدة.
              </p>
              <button
                type="button"
                onClick={() => setCreateSubjOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>إنشاء مادة جديدة</span>
              </button>
            </div>

            {termSubjects.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-slate-200 rounded-xl space-y-3">
                <p className="text-xs text-slate-500">
                  لا توجد مواد مضافة بعد لهذا الصف والفصل الدراسي.
                </p>
                <button
                  type="button"
                  onClick={() => setCreateSubjOpen(true)}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                >
                  إنشاء أول مادة في هذا الفصل
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-500">
                      <th className="py-3 px-4">المادة</th>
                      <th className="py-3 px-3">الوحدات / الدروس</th>
                      <th className="py-3 px-3">الكتب</th>
                      <th className="py-3 px-3">الحالة</th>
                      <th className="py-3 px-4 text-left">اختيار</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {termSubjects.map((s) => {
                      const meta = getWorkflowStatusMeta(s.status);
                      const isPicked = s.id === selectedSubjectId;
                      return (
                        <tr
                          key={s.id}
                          className={isPicked ? 'bg-teal-50/40' : 'hover:bg-slate-50/70'}
                        >
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900">{s.title}</div>
                            {s.description && (
                              <div className="text-[11px] text-slate-500 truncate max-w-md">
                                {s.description}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-slate-700 tabular-nums">
                            {s.units.length} وحدة · {s.lessons.length} درس
                          </td>
                          <td className="py-3 px-3 text-slate-600 tabular-nums">
                            {s.books?.length || 0} كتاب
                          </td>
                          <td className="py-3 px-3">
                            <span className={`font-semibold ${meta.textClass}`}>{meta.label}</span>
                          </td>
                          <td className="py-3 px-4 text-left">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSubjectId(s.id);
                                setStage(3);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              إدارة المحتوى ←
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* STAGE 3: Units & Lessons Management */}
        {stage === 3 && selectedSubject && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600 tabular-nums">
                {selectedSubject.units.length} وحدة دراسية · {selectedSubject.lessons.length} درس مسجل
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openCreateUnit}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة وحدة</span>
                </button>
                <button
                  type="button"
                  disabled={selectedSubject.units.length === 0}
                  onClick={() => openCreateLesson()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة درس جديد</span>
                </button>
              </div>
            </div>

            {selectedSubject.units.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-slate-200 rounded-xl space-y-2.5">
                <p className="text-xs text-slate-500">
                  أضف وحدة دراسية أولاً، أو انتقل إلى المرحلة 4 لرفع كتاب PDF وتقسيمه آلياً بالذكاء الاصطناعي.
                </p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={openCreateUnit}
                    className="px-3.5 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    إضافة وحدة يدوياً
                  </button>
                  <button
                    type="button"
                    onClick={() => setStage(4)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    رفع كتاب PDF ←
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {selectedSubject.units.map((unit) => {
                  const unitLessons = selectedSubject.lessons.filter((l) => l.unitId === unit.id);
                  return (
                    <div
                      key={unit.id}
                      className="border border-slate-200 rounded-xl overflow-hidden"
                    >
                      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-slate-900">{unit.title}</div>
                          {unit.generalObjective && (
                            <div className="text-[11px] text-slate-500">{unit.generalObjective}</div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openCreateLesson(unit.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-teal-800 cursor-pointer"
                          >
                            + درس
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditUnit(unit)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
                            title="تعديل الوحدة"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({
                                title: 'تأكيد حذف الوحدة الدراسية',
                                description: `سيتم حذف وحدة "${unit.title}" وجميع الدروس المرتبطة بها.`,
                                confirmLabel: 'حذف الوحدة',
                                danger: true,
                                onConfirm: async () => {
                                  await apiFetch(`/api/content/units/${unit.id}`, {
                                    method: 'DELETE',
                                  });
                                  setSuccessMsg('تم حذف الوحدة الدراسية بنجاح.');
                                  await onRefresh();
                                },
                              })
                            }
                            className="p-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 cursor-pointer"
                            title="حذف الوحدة"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {unitLessons.length === 0 ? (
                        <div className="p-4 text-xs text-slate-500">لا توجد دروس في هذه الوحدة بعد.</div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-right border-collapse">
                            <tbody className="divide-y divide-slate-100 text-xs">
                              {unitLessons.map((lesson) => {
                                const lMeta = getWorkflowStatusMeta(lesson.status);
                                return (
                                  <tr key={lesson.id} className="hover:bg-slate-50/70">
                                    <td className="py-2.5 px-4 font-semibold text-slate-900">
                                      {lesson.title}
                                      {lesson.startPage && lesson.endPage && (
                                        <span className="text-[11px] text-slate-400 font-normal mr-2 tabular-nums">
                                          (ص {lesson.startPage}–{lesson.endPage})
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 text-slate-500 tabular-nums whitespace-nowrap">
                                      {lesson.estimatedMinutes} دقيقة · v{lesson.version}
                                    </td>
                                    <td className="py-2.5 px-3">
                                      <select
                                        value={lesson.status}
                                        onChange={(e) =>
                                          void handleQuickLessonStatus(lesson, e.target.value)
                                        }
                                        aria-label={`حالة الدرس ${lesson.title}`}
                                        className={`px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold ${lMeta.textClass}`}
                                      >
                                        {ALLOWED_WORKFLOW_STATUSES.map((st) => (
                                          <option key={st} value={st}>
                                            {getWorkflowStatusMeta(st).label}
                                          </option>
                                        ))}
                                      </select>
                                    </td>
                                    <td className="py-2.5 px-4">
                                      <div className="flex items-center justify-end gap-1.5">
                                        <button
                                          type="button"
                                          disabled={loadingLessonDetail}
                                          onClick={() => void openEditLesson(lesson)}
                                          className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                                        >
                                          تعديل
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setConfirmState({
                                              title: 'تأكيد حذف الدرس',
                                              description: `هل تريد حذف درس "${lesson.title}" نهائياً؟`,
                                              confirmLabel: 'حذف الدرس',
                                              danger: true,
                                              onConfirm: async () => {
                                                await apiFetch(`/api/content/lessons/${lesson.id}`, {
                                                  method: 'DELETE',
                                                });
                                                setSuccessMsg('تم حذف الدرس بنجاح.');
                                                await onRefresh();
                                              },
                                            })
                                          }
                                          className="p-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                                          title="حذف الدرس"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* STAGE 4: Upload Textbook PDF & Supporting Files */}
        {stage === 4 && selectedSubject && (
          <div className="space-y-5">
            {/* Official Subject Textbook PDF */}
            <div className="border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    الكتاب الرسمي للمادة (PDF)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    ارفع كتاب المادة الكامل بصيغة PDF أو استبدله دون فقدان بيانات الدروس الحالية.
                  </p>
                </div>
                <input
                  ref={pdfFileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUploadTextbookPdf(file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingPdf}
                  onClick={() => pdfFileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  <Upload className="w-4 h-4" />
                  <span>
                    {uploadingPdf
                      ? 'جارٍ الرفع والحفظ...'
                      : workspace?.fullBookAsset
                        ? 'استبدال ملف الكتاب PDF'
                        : 'رفع كتاب المادة PDF'}
                  </span>
                </button>
              </div>

              {workspace?.fullBookAsset ? (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-slate-900">
                      {workspace.fullBookAsset.originalFilename}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {workspace.book?.totalPages ? `${workspace.book.totalPages} صفحة · ` : ''}
                      {(workspace.fullBookAsset.sizeBytes / (1024 * 1024)).toFixed(2)} ميجابايت ·
                      الإصدار v{workspace.fullBookAsset.version}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleOpenPreview(
                          workspace.fullBookAsset!.downloadUrl,
                          workspace.fullBookAsset!.originalFilename
                        )
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>معاينة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void downloadProtectedAsset(
                          workspace.fullBookAsset!.downloadUrl,
                          workspace.fullBookAsset!.originalFilename
                        )
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تنزيل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStage(5)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                    >
                      <span>تحليل PDF ←</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-xl p-6 text-center">
                  لم يتم رفع ملف كتاب PDF رسمي لهذه المادة بعد.
                </div>
              )}
            </div>

            {/* Additional Supporting Files */}
            <div className="border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">ملفات إضافية ومرفقات المادة</h3>
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="text"
                  value={extraAssetTitle}
                  onChange={(e) => setExtraAssetTitle(e.target.value)}
                  placeholder="عنوان الملف (ملخص، ورقة عمل، تمارين...)"
                  className="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                />
                <select
                  value={extraAssetKind}
                  onChange={(e) => setExtraAssetKind(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                >
                  <option value="summary">ملخص</option>
                  <option value="worksheet">ورقة عمل</option>
                  <option value="exercise">تمارين</option>
                  <option value="lesson_file">ملف درس</option>
                </select>
                <input
                  ref={extraAssetInputRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUploadExtraAsset(file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingExtraAsset}
                  onClick={() => extraAssetInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  {uploadingExtraAsset ? 'جارٍ الرفع...' : 'رفع مرفق'}
                </button>
              </div>
              {(selectedSubject.mediaAssets || []).length > 0 && (
                <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
                  {(selectedSubject.mediaAssets || []).map((a) => (
                    <div key={a.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-800 truncate">{a.title}</span>
                      <button
                        type="button"
                        onClick={() => void downloadProtectedAsset(a.downloadUrl, a.originalFilename)}
                        className="text-teal-700 hover:text-teal-900 font-semibold cursor-pointer whitespace-nowrap"
                      >
                        تنزيل
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* STAGE 5: AI PDF Analysis & Content Extraction */}
        {stage === 5 && selectedSubject && (
          <div className="space-y-4">
            {!workspace?.fullBookAsset ? (
              <div className="py-10 text-center border border-dashed border-slate-200 rounded-xl space-y-3">
                <p className="text-xs text-slate-600">
                  يتطلب تحليل الكتاب رفع ملف PDF رسمي للمادة أولاً في المرحلة 4.
                </p>
                <button
                  type="button"
                  onClick={() => setStage(4)}
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                >
                  العودة إلى المرحلة 4 لرفع الكتاب
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      الكتاب الجاهز للتحليل: {workspace.fullBookAsset.originalFilename}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      عدد الصفحات: {workspace.book?.totalPages || 'غير محدد'} · حالة التحليل:{' '}
                      <strong>
                        {analyzingPdf
                          ? 'قيد المعالجة'
                          : workspace.book?.aiAnalysisStatus === 'split_completed'
                            ? 'تم التقسيم'
                            : workspace.book?.aiAnalysisStatus === 'approved'
                              ? 'معتمد'
                              : workspace.book?.aiAnalysisStatus === 'analyzed'
                                ? 'بانتظار المراجعة'
                                : 'لم يُحلل بعد'}
                      </strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={analyzingPdf}
                    onClick={() => void handleAnalyzeTextbook()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {analyzingPdf ? 'قيد المعالجة والتحليل...' : 'تحليل الكتاب واستخراج الدروس'}
                    </span>
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">
                    توجيهات إضافية لوكيل التحليل (اختياري)
                  </label>
                  <textarea
                    rows={2}
                    value={aiNotes}
                    onChange={(e) => setAiNotes(e.target.value)}
                    placeholder="مثال: استبعد الفهرس والمقدمة، واجعل كل درس ضمن وحدته المعتمدة..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                  />
                </div>

                {structureRows.length > 0 && (
                  <div className="pt-2 flex items-center justify-between border-t border-slate-100">
                    <span className="text-xs text-emerald-700 font-semibold tabular-nums">
                      تم استخراج {structureRows.length} درس جاهز للمراجعة والتعديل.
                    </span>
                    <button
                      type="button"
                      onClick={() => setStage(6)}
                      className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                    >
                      الانتقال لمراجعة التقسيم ←
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* STAGE 6: Lesson Splitting & Structure Review */}
        {stage === 6 && selectedSubject && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <p className="text-xs text-slate-600">
                راجع عناوين الدروس ونطاق صفحات كل درس، ثم احفظ الهيكل واعتمده لتوليد ملف PDF مستقل لكل درس.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={savingStructure || structureRows.length === 0}
                  onClick={() => void handleSaveStructure()}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
                >
                  {savingStructure ? 'جارٍ الحفظ...' : 'حفظ الهيكل'}
                </button>
                <button
                  type="button"
                  disabled={approvingStructure || structureRows.length === 0}
                  onClick={() => void handleApproveStructure()}
                  className="px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-xs font-semibold text-indigo-800 cursor-pointer disabled:opacity-50"
                >
                  {approvingStructure ? 'جارٍ الاعتماد...' : 'اعتماد التقسيم'}
                </button>
                <button
                  type="button"
                  disabled={splittingPdf || !workspace?.fullBookAsset || structureRows.length === 0}
                  onClick={() => void handleSplitLessons()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>{splittingPdf ? 'جارٍ التقسيم...' : 'توليد ملفات PDF للدروس'}</span>
                </button>
              </div>
            </div>

            {structureRows.length === 0 ? (
              <div className="py-8 text-center border border-dashed border-slate-200 rounded-xl text-xs text-slate-500">
                لا توجد دروس مقسمة بعد. شغّل التحليل في المرحلة 5 أو أضف دروساً في المرحلة 3.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-500">
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">الوحدة</th>
                      <th className="py-2.5 px-3">عنوان الدرس</th>
                      <th className="py-2.5 px-2">من ص</th>
                      <th className="py-2.5 px-2">إلى ص</th>
                      <th className="py-2.5 px-3">ملف الدرس</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {structureRows.map((row, idx) => {
                      const matchedLesson = workspace?.lessons?.find((l) => l.id === row.id);
                      return (
                        <tr key={row.id ?? idx}>
                          <td className="py-2 px-3 text-slate-400 tabular-nums">{idx + 1}</td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={row.unitTitle}
                              onChange={(e) =>
                                setStructureRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, unitTitle: e.target.value } : r
                                  )
                                )
                              }
                              className="w-full min-w-[120px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={row.title}
                              onChange={(e) =>
                                setStructureRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, title: e.target.value } : r
                                  )
                                )
                              }
                              className="w-full min-w-[180px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                            />
                            {matchedLesson?.needsReview && (
                              <div className="mt-1 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-0.5">
                                يحتاج مراجعة يدوية{matchedLesson.reviewNote ? `: ${matchedLesson.reviewNote}` : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={1}
                              value={row.startPage}
                              onChange={(e) =>
                                setStructureRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, startPage: Number(e.target.value) } : r
                                  )
                                )
                              }
                              className="w-16 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={1}
                              value={row.endPage}
                              onChange={(e) =>
                                setStructureRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, endPage: Number(e.target.value) } : r
                                  )
                                )
                              }
                              className="w-16 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                            />
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {matchedLesson?.lessonPdfAsset ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleOpenPreview(
                                    matchedLesson.lessonPdfAsset!.downloadUrl,
                                    matchedLesson.title
                                  )
                                }
                                className="text-teal-700 hover:text-teal-900 font-semibold cursor-pointer"
                              >
                                معاينة PDF
                              </button>
                            ) : (
                              <span className="text-slate-400">غير مقسم</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* STAGE 7: Assessments & Practice */}
        {stage === 7 && selectedSubject && (
          <AssessmentsView
            user={user}
            subjects={[selectedSubject]}
            initialAssessment={null}
            onAttemptCompleted={onRefresh}
          />
        )}

        {/* STAGE 8: Final Review, Approval & Publishing */}
        {stage === 8 && selectedSubject && (
          <div className="space-y-5">
            {/* Readiness Checklist */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                {
                  label: 'الصف والفصل المحدد',
                  ok: Boolean(selectedSubject.gradeLevelId && selectedSubject.academicTermId),
                  detail: `${selectedSubject.gradeName || selectedSubject.gradeLevel} · ${selectedSubject.termName || ''}`,
                },
                {
                  label: 'الوحدات والدروس',
                  ok: selectedSubject.lessons.length > 0,
                  detail: `${selectedSubject.units.length} وحدة · ${selectedSubject.lessons.length} درس`,
                },
                {
                  label: 'ملف الكتاب الرسمي PDF',
                  ok: Boolean(workspace?.fullBookAsset),
                  detail: workspace?.fullBookAsset ? 'مرفوع ومحفوظ' : 'اختياري / غير مرفوع',
                },
                {
                  label: 'حالة المادة الحالية',
                  ok: selectedSubject.status === 'published',
                  detail: getWorkflowStatusMeta(selectedSubject.status).label,
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">{item.label}</span>
                    <span
                      className={`w-2 h-2 rounded-full ${
                        item.ok ? 'bg-emerald-600' : 'bg-amber-500'
                      }`}
                    />
                  </div>
                  <div className="text-[11px] text-slate-600">{item.detail}</div>
                </div>
              ))}
            </div>

            {/* Workflow Status Actions */}
            <div className="border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">اعتماد ونشر المحتوى للطلاب</h3>
                <p className="text-xs text-slate-500">
                  عند النشر، ستظهر المادة وجميع دروسها المعتمدة فوراً لطلاب الصف مع إشعارهم تلقائياً.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSetSubjectStatus('in_review')}
                  className="px-3.5 py-2 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold cursor-pointer"
                >
                  إرسال للمراجعة
                </button>
                <button
                  type="button"
                  onClick={() => void handleSetSubjectStatus('approved')}
                  className="px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold cursor-pointer"
                >
                  اعتماد بدون نشر
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmState({
                      title: 'تأكيد أرشفة المادة',
                      description: `سيتم أرشفة مادة "${selectedSubject.title}" وإخفاؤها عن الطلاب مع حفظ جميع بياناتها.`,
                      confirmLabel: 'أرشفة المادة',
                      onConfirm: () => handleSetSubjectStatus('archived'),
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>أرشفة</span>
                </button>
                <button
                  type="button"
                  disabled={publishingSubject}
                  data-testid="pipeline-publish-subject-btn"
                  onClick={() =>
                    setConfirmState({
                      title: 'تأكيد نشر المادة والدروس للطلاب',
                      description: `سيتم نشر مادة "${selectedSubject.title}" (${selectedSubject.lessons.length} درس) لتصبح متاحة فوراً لطلاب ${selectedSubject.gradeName || selectedSubject.gradeLevel}.`,
                      confirmLabel: 'نعم، نشر الآن',
                      onConfirm: handlePublishSubject,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{publishingSubject ? 'جارٍ النشر...' : 'اعتماد ونشر للطلاب'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Modal: Create Subject */}
      {createSubjOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          dir="rtl"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">إنشاء مادة تعليمية جديدة</h2>
              <button
                type="button"
                onClick={() => setCreateSubjOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSubject} className="space-y-3">
              <div className="text-xs text-slate-500">
                الصف: <strong className="text-slate-900">{selectedGrade?.name}</strong> ·{' '}
                <strong className="text-slate-900">{selectedTerm?.shortName}</strong>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">اسم المادة</label>
                <input
                  type="text"
                  required
                  value={newSubjTitle}
                  onChange={(e) => setNewSubjTitle(e.target.value)}
                  placeholder="مثال: الرياضيات"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">الوصف</label>
                <textarea
                  rows={2}
                  value={newSubjDesc}
                  onChange={(e) => setNewSubjDesc(e.target.value)}
                  placeholder="وصف مختصر لأهداف المادة..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCreateSubjOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingSubj}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingSubj ? 'جارٍ الحفظ...' : 'إنشاء المادة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Create/Edit Unit */}
      {unitModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          dir="rtl"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {editingUnitId ? 'تعديل الوحدة الدراسية' : 'إضافة وحدة دراسية جديدة'}
              </h2>
              <button
                type="button"
                onClick={() => setUnitModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveUnit} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">اسم الوحدة</label>
                <input
                  type="text"
                  required
                  value={unitTitle}
                  onChange={(e) => setUnitTitle(e.target.value)}
                  placeholder="مثال: الوحدة الأولى: المادة وخصائصها"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">الهدف العام (اختياري)</label>
                <textarea
                  rows={2}
                  value={unitObj}
                  onChange={(e) => setUnitObj(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setUnitModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingUnit}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingUnit ? 'جارٍ الحفظ...' : 'حفظ الوحدة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Create/Edit Lesson */}
      {lessonModalOpen && selectedSubject && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          dir="rtl"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {editingLesson ? `تعديل الدرس (v${editingLesson.version})` : 'إضافة درس جديد'}
              </h2>
              <button
                type="button"
                onClick={() => setLessonModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveLesson} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">عنوان الدرس</label>
                  <input
                    type="text"
                    required
                    value={lessonTitle}
                    onChange={(e) => setLessonTitle(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">الوحدة</label>
                  <select
                    disabled={Boolean(editingLesson)}
                    value={lessonUnitId}
                    onChange={(e) => setLessonUnitId(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs disabled:opacity-60"
                  >
                    {selectedSubject.units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">حالة الاعتماد</label>
                  <select
                    value={lessonStatus}
                    onChange={(e) => setLessonStatus(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                  >
                    {ALLOWED_WORKFLOW_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {getWorkflowStatusMeta(st).label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">المدة التقديرية (دقيقة)</label>
                  <input
                    type="number"
                    min={5}
                    max={180}
                    value={lessonMinutes}
                    onChange={(e) => setLessonMinutes(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">
                  أهداف التعلم (سطر لكل هدف)
                </label>
                <textarea
                  rows={3}
                  value={lessonObjectivesText}
                  onChange={(e) => setLessonObjectivesText(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">الشرح التعليمي للدرس</label>
                <textarea
                  rows={6}
                  value={lessonExplanation}
                  onChange={(e) => setLessonExplanation(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm leading-relaxed"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setLessonModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingLesson}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingLesson ? 'جارٍ الحفظ...' : 'حفظ الدرس'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: PDF Preview */}
      {previewBlobUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          dir="rtl"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-5xl w-full h-[85vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 truncate">{previewTitle}</span>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewBlobUrl);
                  setPreviewBlobUrl(null);
                }}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <iframe
              src={previewBlobUrl}
              title={previewTitle}
              className="flex-1 w-full border-0"
            />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'تأكيد'}
        danger={confirmState?.danger}
        loading={confirmBusy}
        onConfirm={runConfirm}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
};
