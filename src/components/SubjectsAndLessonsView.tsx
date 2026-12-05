import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Plus,
  Lock,
  CheckCircle2,
  Edit3,
  History,
  FileText,
  Sparkles,
  Trash2,
  Download,
  ExternalLink,
  Link2,
  Upload,
  Eye,
  Scissors,
  X,
  Box,
  Mic,
  HardDriveDownload,
  WifiOff,
  RotateCcw,
  Archive,
} from 'lucide-react';
import { apiFetch, downloadProtectedAsset, fetchProtectedBlobUrl } from '../lib/api';
import { formatFileSizeArabic } from '../services/domain/curriculum';
import { computeSubjectCompletionStats } from '../services/domain/textbookDivision';
import { formatOfflineStorageArabic } from '../services/domain/offlineLearning';
import {
  deleteOfflineLessonForUser,
  downloadLessonForOffline,
  enqueueOfflineLessonCompletion,
  getOfflineLessonForUser,
  listOfflineLessonsForUser,
  subscribeOfflineStore,
} from '../services/offlineStore';
import {
  AuthUser,
  BookItem,
  GradeLevelItem,
  LearningResourceItem,
  LearningResourceType,
  LessonDetail,
  Lesson3dModelsPayload,
  MediaAssetItem,
  Model3dItem,
  StudentEnrollmentItem,
  SubjectItem,
} from '../types';
import { Interactive3DModelViewer } from './Interactive3DModelViewer';

interface SubjectsAndLessonsViewProps {
  user: AuthUser;
  subjects: SubjectItem[];
  grades: GradeLevelItem[];
  studentGradeLevelId?: number | null;
  studentGradeName?: string | null;
  studentEnrollments?: StudentEnrollmentItem[];
  initialSubjectId?: number | null;
  initialLessonId?: number | null;
  onRefresh: () => Promise<void>;
  onAskTutorAboutLesson?: (lessonId?: number, mode?: 'chat' | '3d' | 'voice') => void;
  onRequestAi3dForLesson?: (params: { lessonId: number; subjectId: number; prompt: string }) => void;
  onOpenLibrary?: () => void;
  onOpenTextbookStudio?: () => void;
}

const RESOURCE_TYPE_LABELS: Record<LearningResourceType, string> = {
  video: 'فيديو تعليمي',
  explanation: 'شرح إضافي',
  website: 'موقع تعليمي موثوق',
  helper_file: 'ملف ومرجع مساعد',
  external_activity: 'تمارين وأنشطة خارجية',
};

const ASSET_KIND_LABELS: Record<string, string> = {
  full_book: 'الكتاب كاملاً',
  lesson_file: 'ملف الدرس / الحصة',
  summary: 'ملخص مساعد',
  worksheet: 'ورقة عمل',
  exercise: 'تمارين',
};

export const SubjectsAndLessonsView: React.FC<SubjectsAndLessonsViewProps> = ({
  user,
  subjects,
  grades,
  studentGradeLevelId,
  studentGradeName,
  studentEnrollments = [],
  initialSubjectId,
  initialLessonId,
  onRefresh,
  onAskTutorAboutLesson,
  onRequestAi3dForLesson,
  onOpenLibrary,
  onOpenTextbookStudio,
}) => {
  const isEditor =
    user.roles.includes('admin') || user.roles.includes('content_manager');

  const allowedStudentGradeIds = useMemo(() => {
    const ids = new Set<number>();
    if (studentGradeLevelId) ids.add(studentGradeLevelId);
    for (const enr of studentEnrollments) {
      if (enr.status === 'active' && enr.gradeLevelId) ids.add(enr.gradeLevelId);
    }
    return ids;
  }, [studentGradeLevelId, studentEnrollments]);

  const [selectedGradeId, setSelectedGradeId] = useState<number | 'all'>(() =>
    isEditor ? 'all' : studentGradeLevelId ?? 'all'
  );
  const [selectedTermNumber, setSelectedTermNumber] = useState<1 | 2 | 'all'>(1);
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(
    subjects[0]?.id ?? null
  );

  // Sync student's locked primary grade on load/switch
  useEffect(() => {
    if (!isEditor && studentGradeLevelId) {
      setSelectedGradeId(studentGradeLevelId);
    }
  }, [isEditor, studentGradeLevelId]);

  const filteredSubjects = useMemo(() => {
    return subjects.filter((s) => {
      if (selectedGradeId !== 'all' && s.gradeLevelId !== selectedGradeId) return false;
      if (selectedTermNumber !== 'all' && (s.termNumber ?? 1) !== selectedTermNumber) {
        return false;
      }
      return true;
    });
  }, [subjects, selectedGradeId, selectedTermNumber]);

  const activeSubject =
    filteredSubjects.find((s) => s.id === selectedSubjectId) ??
    filteredSubjects[0] ??
    null;

  const [activeLesson, setActiveLesson] = useState<LessonDetail | null>(null);
  const [lessonBook, setLessonBook] = useState<BookItem | null>(null);
  const [lessonAssets, setLessonAssets] = useState<MediaAssetItem[]>([]);
  const [lessonResources, setLessonResources] = useState<LearningResourceItem[]>([]);
  const [versions, setVersions] = useState<
    Array<{ id: number; version: number; changeNote: string; createdAt: string }>
  >([]);

  // Editor: Add Subject
  const [showAddSubject, setShowAddSubject] = useState(false);
  const [subjTitle, setSubjTitle] = useState('');
  const [subjDesc, setSubjDesc] = useState('');
  const [subjGradeId, setSubjGradeId] = useState<number>(grades[4]?.id || grades[0]?.id || 0);
  const [subjTermId, setSubjTermId] = useState<number>(0);

  // Editor: Add Book
  const [showAddBook, setShowAddBook] = useState(false);
  const [bookTitle, setBookTitle] = useState('');
  const [bookEdition, setBookEdition] = useState('');

  // Editor: Add Unit
  const [showAddUnit, setShowAddUnit] = useState(false);
  const [unitTitle, setUnitTitle] = useState('');
  const [unitObj, setUnitObj] = useState('');
  const [unitBookId, setUnitBookId] = useState<number | ''>('');

  // Editor: Add Lesson
  const [showAddLesson, setShowAddLesson] = useState(false);
  const [lessonUnitId, setLessonUnitId] = useState<number>(0);
  const [lessonBookId, setLessonBookId] = useState<number | ''>('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonObjectives, setLessonObjectives] = useState('');
  const [lessonExplanation, setLessonExplanation] = useState('');
  const [lessonExample, setLessonExample] = useState('');

  // Editor: Quick Upload File or Resource inside active lesson
  const [showLessonFileForm, setShowLessonFileForm] = useState(false);
  const [quickFile, setQuickFile] = useState<File | null>(null);
  const [quickFileTitle, setQuickFileTitle] = useState('');
  const [quickFileKind, setQuickFileKind] = useState<'lesson_file' | 'summary' | 'worksheet' | 'exercise'>('lesson_file');
  const [quickFileStatus, setQuickFileStatus] = useState<'draft' | 'published'>('published');

  const [showLessonResourceForm, setShowLessonResourceForm] = useState(false);
  const [quickResTitle, setQuickResTitle] = useState('');
  const [quickResType, setQuickResType] = useState<LearningResourceType>('video');
  const [quickResUrl, setQuickResUrl] = useState('');
  const [quickResDesc, setQuickResDesc] = useState('');

  const [editMode, setEditMode] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editExplanation, setEditExplanation] = useState('');
  const [editChangeNote, setEditChangeNote] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pdfPreview, setPdfPreview] = useState<{ title: string; blobUrl: string } | null>(null);

  // Optional Offline Learning State (IndexedDB, user-scoped, wiped on logout)
  const [offlineLessonIds, setOfflineLessonIds] = useState<Set<number>>(new Set());
  const [savingOfflineId, setSavingOfflineId] = useState<number | null>(null);
  const [viewingOfflineMeta, setViewingOfflineMeta] = useState<{
    downloadedAt: string;
    hasLocalPdf: boolean;
    localPdfBlob: Blob | null;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const syncOfflineIds = () => {
      listOfflineLessonsForUser(user.userId)
        .then((packs) => {
          if (!active) return;
          setOfflineLessonIds(new Set(packs.map((p) => p.lessonId)));
        })
        .catch(() => {});
    };
    syncOfflineIds();
    const unsub = subscribeOfflineStore(syncOfflineIds);
    return () => {
      active = false;
      unsub();
    };
  }, [user.userId]);

  useEffect(() => {
    return () => {
      if (pdfPreview?.blobUrl) {
        URL.revokeObjectURL(pdfPreview.blobUrl);
      }
    };
  }, [pdfPreview]);

  const handleSaveLessonOffline = async (lessonId: number) => {
    setError(null);
    setSuccess(null);
    setSavingOfflineId(lessonId);
    try {
      const pack = await downloadLessonForOffline({
        userId: user.userId,
        lessonId,
        subjectTitle: activeSubject?.title || 'مادة دراسية',
        gradeName: activeSubject?.gradeName || activeSubject?.gradeLevel || '',
        allowUnpublishedForEditor: isEditor,
      });
      setSuccess(
        `تم حفظ درس «${pack.title}» للدراسة دون اتصال (${formatOfflineStorageArabic(pack.totalSizeBytes)}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الدرس للدراسة دون اتصال.');
    } finally {
      setSavingOfflineId(null);
    }
  };

  const handleRemoveLessonOffline = async (lessonId: number) => {
    setError(null);
    setSavingOfflineId(lessonId);
    try {
      await deleteOfflineLessonForUser(user.userId, lessonId);
      setSuccess('تمت إزالة النسخة المحفوظة محلياً لهذا الدرس.');
    } finally {
      setSavingOfflineId(null);
    }
  };

  const handleArchiveSubject = async (subjectId: number, restore = false) => {
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ message?: string }>(`/api/content/subjects/${subjectId}/archive`, {
        method: 'POST',
        body: JSON.stringify({ restore }),
      });
      await onRefresh();
      setSuccess(
        res.message ||
          (restore ? 'تمت استعادة المادة إلى وضع المسودة.' : 'تمت أرشفة المادة وإخفاؤها عن الطلاب.')
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة أرشفة المادة.');
    } finally {
      setLoading(false);
    }
  };

  const handleRestoreLessonVersion = async (lessonId: number, versionNumber: number) => {
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ lesson: LessonDetail; message?: string }>(
        `/api/content/lessons/${lessonId}/restore-version`,
        {
          method: 'POST',
          body: JSON.stringify({ version: versionNumber }),
        }
      );
      await openLesson(lessonId);
      await onRefresh();
      setSuccess(res.message || `تمت استعادة الإصدار v${versionNumber} بنجاح.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر استعادة إصدار الدرس.');
    } finally {
      setLoading(false);
    }
  };

  const handlePreviewProtectedPdf = async (url: string, title: string, startPage?: number | null) => {
    setError(null);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine && viewingOfflineMeta?.localPdfBlob) {
        const blobUrl = URL.createObjectURL(viewingOfflineMeta.localPdfBlob);
        if (pdfPreview?.blobUrl) {
          URL.revokeObjectURL(pdfPreview.blobUrl.split('#')[0]);
        }
        setPdfPreview({ title, blobUrl });
        return;
      }
      const separator = url.includes('?') ? '&' : '?';
      const requestUrl = url.includes('inline=1') ? url : `${url}${separator}inline=1`;
      const blobUrl = await fetchProtectedBlobUrl(requestUrl);
      const finalBlobUrl =
        typeof startPage === 'number' && Number.isInteger(startPage) && startPage >= 1
          ? `${blobUrl}#page=${startPage}`
          : blobUrl;
      if (pdfPreview?.blobUrl) {
        URL.revokeObjectURL(pdfPreview.blobUrl.split('#')[0]);
      }
      setPdfPreview({ title, blobUrl: finalBlobUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر معاينة ملف PDF.');
    }
  };

  const handleToggleLessonComplete = async (lessonId: number, completed: boolean) => {
    setError(null);
    setLoading(true);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueOfflineLessonCompletion(user.userId, lessonId, completed);
        setActiveLesson((prev) => (prev ? { ...prev, completed } : prev));
        setSuccess(
          completed
            ? 'تم حفظ إكمال الدرس محلياً دون اتصال، وستتم مزامنته تلقائياً فور عودة الإنترنت.'
            : 'تم تحديث حالة الدرس محلياً وسيتمت مزامنتها فور عودة الإنترنت.'
        );
        return;
      }
      const res = await apiFetch<{ completed: boolean }>(
        `/api/content/lessons/${lessonId}/complete`,
        {
          method: 'POST',
          body: JSON.stringify({ completed }),
        }
      );
      setActiveLesson((prev) => (prev ? { ...prev, completed: res.completed } : prev));
      await onRefresh();
      setSuccess(res.completed ? 'تم تسجيل إكمال الدرس بنجاح.' : 'تم تحديث حالة الدرس.');
    } catch (err) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueOfflineLessonCompletion(user.userId, lessonId, completed);
        setActiveLesson((prev) => (prev ? { ...prev, completed } : prev));
        setSuccess('تم حفظ التقدم محلياً بانتظار عودة الإنترنت للمزامنة.');
      } else {
        setError(err instanceof Error ? err.message : 'تعذر تحديث حالة إكمال الدرس.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (grades.length > 0 && !subjGradeId) {
      const def = grades[4] || grades[0];
      setSubjGradeId(def.id);
      setSubjTermId(def.terms[0]?.id || 0);
    }
  }, [grades, subjGradeId]);

  const selectedAddGradeObj = grades.find((g) => g.id === subjGradeId) || null;

  const [lesson3dData, setLesson3dData] = useState<Lesson3dModelsPayload | null>(null);
  const [lesson3dLoading, setLesson3dLoading] = useState(false);
  const [activeLesson3dModel, setActiveLesson3dModel] = useState<Model3dItem | null>(null);

  const openLesson = async (lessonId: number) => {
    setError(null);
    setSuccess(null);
    setLoading(true);
    setActiveLesson3dModel(null);
    setLesson3dData(null);
    setViewingOfflineMeta(null);

    const loadFromOfflineFallback = async (): Promise<boolean> => {
      const local = await getOfflineLessonForUser(user.userId, lessonId);
      if (!local) return false;
      const { pack, pdfBlob } = local;
      setActiveLesson({
        id: pack.lessonId,
        subjectId: pack.subjectId,
        unitId: 0,
        title: pack.title,
        description: pack.description,
        objectives: pack.objectives,
        explanation: pack.explanation,
        definitions: pack.definitions,
        examples: pack.examples,
        activities: pack.activities,
        estimatedMinutes: pack.estimatedMinutes,
        prerequisiteLessonId: null,
        sortOrder: 0,
        sourceReference: null,
        unlocked: true,
        status: 'published',
        version: pack.version,
        completed: pack.completed,
        lessonPdfAsset: pack.pdfMeta
          ? {
              id: pack.pdfMeta.assetId,
              bookId: null,
              lessonId: pack.lessonId,
              title: pack.pdfMeta.title,
              assetKind: 'lesson_file',
              originalFilename: pack.pdfMeta.originalFilename,
              mimeType: pack.pdfMeta.mimeType,
              sizeBytes: pack.pdfMeta.sizeBytes,
              status: 'published',
              version: pack.version,
              downloadUrl: `/api/library/assets/${pack.pdfMeta.assetId}/download`,
            }
          : null,
      });
      setLessonBook(null);
      setLessonAssets([]);
      setLessonResources(
        pack.resources.map((r) => ({
          id: r.id,
          gradeLevelId: 0,
          academicTermId: 0,
          subjectId: pack.subjectId,
          bookId: null,
          unitId: null,
          lessonId: pack.lessonId,
          title: r.title,
          description: r.description,
          resourceType: r.resourceType as LearningResourceType,
          externalUrl: r.externalUrl,
          mediaAssetId: null,
          status: 'published',
          sortOrder: 1,
        }))
      );
      setViewingOfflineMeta({
        downloadedAt: pack.downloadedAt,
        hasLocalPdf: Boolean(pdfBlob),
        localPdfBlob: pdfBlob,
      });
      return true;
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const loaded = await loadFromOfflineFallback();
        if (!loaded) {
          setError('أنت غير متصل بالإنترنت ولم يتم تنزيل هذا الدرس مسبقاً للدراسة دون اتصال.');
        }
        return;
      }

      const res = await apiFetch<{
        lesson: LessonDetail;
        book?: BookItem | null;
        assets?: MediaAssetItem[];
        resources?: LearningResourceItem[];
      }>(`/api/content/lessons/${lessonId}`);
      setActiveLesson(res.lesson);
      setLessonBook(res.book ?? null);
      setLessonAssets(res.assets || []);
      setLessonResources(res.resources || []);
      setEditTitle(res.lesson.title);
      setEditExplanation(res.lesson.explanation);
      setEditMode(false);

      // Automatically query real 3D Library models associated with this lesson
      setLesson3dLoading(true);
      apiFetch<Lesson3dModelsPayload>(`/api/library-3d/lesson/${lessonId}`)
        .then((d) => setLesson3dData(d))
        .catch(() => setLesson3dData(null))
        .finally(() => setLesson3dLoading(false));

      if (isEditor) {
        const vRes = await apiFetch<{
          versions: Array<{ id: number; version: number; changeNote: string; createdAt: string }>;
        }>(`/api/content/lessons/${lessonId}/versions`);
        setVersions(vRes.versions);
      }
    } catch (err: unknown) {
      const loadedOffline = await loadFromOfflineFallback();
      if (!loadedOffline) {
        setError(err instanceof Error ? err.message : 'تعذر فتح الدرس.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const targetSubject =
      (initialSubjectId ? subjects.find((s) => s.id === initialSubjectId) : undefined) ||
      (initialLessonId
        ? subjects.find((s) => s.lessons.some((l) => l.id === initialLessonId))
        : undefined);

    if (targetSubject) {
      if (targetSubject.gradeLevelId && (isEditor || allowedStudentGradeIds.has(targetSubject.gradeLevelId))) {
        setSelectedGradeId(targetSubject.gradeLevelId);
      }
      const tNum = targetSubject.termNumber;
      if (tNum === 1 || tNum === 2) {
        setSelectedTermNumber(tNum);
      }
      setSelectedSubjectId(targetSubject.id);
    }

    if (initialLessonId) {
      void openLesson(initialLessonId);
    }
  }, [initialSubjectId, initialLessonId, subjects, isEditor, allowedStudentGradeIds]);

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const chosenGrade = grades.find((g) => g.id === subjGradeId);
      const chosenTermId = subjTermId || chosenGrade?.terms[0]?.id;
      const res = await apiFetch<{ subject: { id: number; gradeLevelId?: number; academicTermId?: number } }>(
        '/api/content/subjects',
        {
          method: 'POST',
          body: JSON.stringify({
            title: subjTitle,
            description: subjDesc,
            gradeLevelId: subjGradeId || undefined,
            academicTermId: chosenTermId || undefined,
            gradeLevel: chosenGrade?.name,
            status: 'draft',
          }),
        }
      );
      setSubjTitle('');
      setSubjDesc('');
      setShowAddSubject(false);
      if (res.subject.gradeLevelId) setSelectedGradeId(res.subject.gradeLevelId);
      const termNum = chosenGrade?.terms.find((t) => t.id === chosenTermId)?.termNumber;
      if (termNum === 1 || termNum === 2) setSelectedTermNumber(termNum);
      setSelectedSubjectId(res.subject.id);
      await onRefresh();
      setSuccess('تم إنشاء المادة وربطها بالصف والفصل الدراسي كمسودة.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل إنشاء المادة.');
    } finally {
      setLoading(false);
    }
  };

  const handlePublishSubject = async (subjectId: number, status: string) => {
    setLoading(true);
    try {
      await apiFetch(`/api/content/subjects/${subjectId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await onRefresh();
      setSuccess(status === 'published' ? 'تم نشر المادة للطلاب.' : 'تم تحديث حالة المادة.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل تحديث المادة.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteSubject = async (subjectId: number) => {
    setLoading(true);
    try {
      await apiFetch(`/api/content/subjects/${subjectId}`, { method: 'DELETE' });
      setActiveLesson(null);
      await onRefresh();
      setSuccess('تم حذف المادة.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل حذف المادة.');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSubject) return;
    setLoading(true);
    setError(null);
    try {
      await apiFetch('/api/library/books', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: activeSubject.id,
          gradeLevelId: activeSubject.gradeLevelId,
          academicTermId: activeSubject.academicTermId,
          title: bookTitle,
          editionYear: bookEdition,
          status: activeSubject.status === 'published' ? 'published' : 'draft',
        }),
      });
      setBookTitle('');
      setBookEdition('');
      setShowAddBook(false);
      await onRefresh();
      setSuccess('تمت إضافة الكتاب الدراسي وربطه بالمادة.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة الكتاب.');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSubject) return;
    setLoading(true);
    try {
      await apiFetch('/api/content/units', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: activeSubject.id,
          bookId: unitBookId || activeSubject.books?.[0]?.id || null,
          title: unitTitle,
          generalObjective: unitObj,
        }),
      });
      setUnitTitle('');
      setUnitObj('');
      setShowAddUnit(false);
      await onRefresh();
      setSuccess('تمت إضافة الوحدة.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل إضافة الوحدة.');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSubject) return;
    const targetUnitId = lessonUnitId || activeSubject.units[0]?.id;
    if (!targetUnitId) {
      setError('أضف وحدة أولاً قبل إضافة الدرس.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ lesson: LessonDetail }>('/api/content/lessons', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: activeSubject.id,
          bookId: lessonBookId || activeSubject.books?.[0]?.id || null,
          unitId: targetUnitId,
          title: lessonTitle,
          objectives: lessonObjectives
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          explanation: lessonExplanation,
          examples: lessonExample.trim()
            ? [{ title: 'مثال تطبيقي', content: lessonExample.trim() }]
            : [],
          status: 'draft',
        }),
      });
      setLessonTitle('');
      setLessonObjectives('');
      setLessonExplanation('');
      setLessonExample('');
      setShowAddLesson(false);
      await onRefresh();
      await openLesson(res.lesson.id);
      setSuccess('تم حفظ الدرس كمسودة قابلة للمراجعة والنشر.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل إنشاء الدرس.');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateLesson = async (newStatus?: string) => {
    if (!activeLesson) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ lesson: LessonDetail }>(
        `/api/content/lessons/${activeLesson.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            title: editTitle || activeLesson.title,
            explanation:
              editExplanation !== undefined ? editExplanation : activeLesson.explanation,
            status: newStatus || activeLesson.status,
            changeNote:
              editChangeNote || (newStatus ? `تحويل الحالة إلى ${newStatus}` : 'تعديل المحتوى'),
          }),
        }
      );
      setActiveLesson(res.lesson);
      setEditMode(false);
      setEditChangeNote('');
      await onRefresh();
      setSuccess(
        newStatus === 'published'
          ? 'تم اعتماد ونشر الدرس بنجاح! أصبح متاحاً للطلاب.'
          : 'تم حفظ التعديلات وتوثيق الإصدار.'
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الدرس.');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickUploadLessonFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLesson || !activeSubject || !quickFile) return;
    setLoading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', quickFile);
      form.append('gradeLevelId', String(activeSubject.gradeLevelId || ''));
      form.append('academicTermId', String(activeSubject.academicTermId || ''));
      form.append('subjectId', String(activeSubject.id));
      if (activeLesson.bookId) form.append('bookId', String(activeLesson.bookId));
      form.append('unitId', String(activeLesson.unitId));
      form.append('lessonId', String(activeLesson.id));
      form.append('assetKind', quickFileKind);
      form.append('title', quickFileTitle.trim() || quickFile.name);
      form.append('status', quickFileStatus);

      await apiFetch('/api/library/assets/upload', { method: 'POST', body: form });
      setQuickFile(null);
      setQuickFileTitle('');
      setShowLessonFileForm(false);
      await openLesson(activeLesson.id);
      await onRefresh();
      setSuccess('تم رفع ملف الدرس وربطه بنجاح.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر رفع ملف الدرس.');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickAddLessonResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLesson || !activeSubject) return;
    setLoading(true);
    setError(null);
    try {
      await apiFetch('/api/library/resources', {
        method: 'POST',
        body: JSON.stringify({
          gradeLevelId: activeSubject.gradeLevelId,
          academicTermId: activeSubject.academicTermId,
          subjectId: activeSubject.id,
          bookId: activeLesson.bookId || null,
          unitId: activeLesson.unitId,
          lessonId: activeLesson.id,
          title: quickResTitle,
          description: quickResDesc,
          resourceType: quickResType,
          externalUrl: quickResUrl,
          status: 'published',
        }),
      });
      setQuickResTitle('');
      setQuickResUrl('');
      setQuickResDesc('');
      setShowLessonResourceForm(false);
      await openLesson(activeLesson.id);
      await onRefresh();
      setSuccess('تمت إضافة المصدر المساعد للدرس.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة المصدر.');
    } finally {
      setLoading(false);
    }
  };

  const fullBookAssetsForSubject = useMemo(() => {
    if (!activeSubject) return [];
    const fromBooks = (activeSubject.books || [])
      .map((b) => ({ book: b, asset: b.fullBookAsset || null }))
      .filter((x) => x.asset !== null);
    if (fromBooks.length > 0) return fromBooks;
    return (activeSubject.mediaAssets || [])
      .filter((a) => a.assetKind === 'full_book')
      .map((a) => ({ book: null as BookItem | null, asset: a }));
  }, [activeSubject]);

  const lessonSpecificAssets = useMemo(
    () => lessonAssets.filter((a) => a.assetKind !== 'full_book'),
    [lessonAssets]
  );

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {isEditor ? 'المناهج والصفوف الدراسية (12 صفاً × فصلين)' : 'مناهجي وكتبي الدراسية'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isEditor
              ? 'الصف الدراسي ← الفصل الدراسي ← المادة ← الكتاب ← الوحدات ← الدروس والحصص.'
              : `صفك الدراسي المعتمد: ${studentGradeName || 'غير محدد'} · اختر الفصل الدراسي ثم المادة والكتاب والدرس.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isEditor && onOpenTextbookStudio && (
            <button
              type="button"
              onClick={onOpenTextbookStudio}
              className="px-3.5 py-2.5 rounded-xl bg-[#FEF7E6] border border-amber-200 hover:bg-amber-100 text-amber-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Scissors className="w-3.5 h-3.5 text-amber-700" />
              <span>تقسيم الكتب بالذكاء الاصطناعي</span>
            </button>
          )}
          {isEditor && onOpenLibrary && (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-teal-700" />
              <span>المكتبة المركزية للكتب</span>
            </button>
          )}
          {isEditor && (
            <button
              type="button"
              onClick={() => setShowAddSubject((v) => !v)}
              className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة مادة يدوياً</span>
            </button>
          )}
        </div>
      </div>

      {/* Grade & Term Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {isEditor ? (
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                الصف الدراسي:
              </label>
              <select
                aria-label="اختيار الصف الدراسي"
                value={selectedGradeId}
                onChange={(e) => {
                  const val = e.target.value === 'all' ? 'all' : Number(e.target.value);
                  setSelectedGradeId(val);
                  setActiveLesson(null);
                }}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-900"
              >
                <option value="all">جميع الصفوف (12 صفاً)</option>
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          ) : allowedStudentGradeIds.size > 1 ? (
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                الصفوف المصرح بها:
              </label>
              <select
                aria-label="اختيار الصف الدراسي المصرح به"
                value={selectedGradeId}
                onChange={(e) => {
                  const val = e.target.value === 'all' ? 'all' : Number(e.target.value);
                  setSelectedGradeId(val);
                  setActiveLesson(null);
                }}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-900"
              >
                <option value="all">جميع الصفوف المصرح بها</option>
                {grades
                  .filter((g) => allowedStudentGradeIds.has(g.id))
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
              </select>
            </div>
          ) : (
            <div className="text-xs text-slate-700 font-semibold">
              الصف الدراسي: <span className="text-teal-800">{studentGradeName || 'الصف الخامس'}</span>
            </div>
          )}
        </div>

        {/* Term 1 / Term 2 Switcher */}
        <div
          className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl max-w-full"
          role="tablist"
          aria-label="اختيار الفصل الدراسي"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedTermNumber === 1}
            onClick={() => {
              setSelectedTermNumber(1);
              setActiveLesson(null);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              selectedTermNumber === 1
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            الفصل الدراسي الأول (الترم الأول)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={selectedTermNumber === 2}
            onClick={() => {
              setSelectedTermNumber(2);
              setActiveLesson(null);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              selectedTermNumber === 2
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            الفصل الدراسي الثاني (الترم الثاني)
          </button>
          {isEditor && (
            <button
              type="button"
              role="tab"
              aria-selected={selectedTermNumber === 'all'}
              onClick={() => {
                setSelectedTermNumber('all');
                setActiveLesson(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                selectedTermNumber === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              كلا الفصلين
            </button>
          )}
        </div>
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

      {/* Manual Add Subject Form */}
      {isEditor && showAddSubject && (
        <form
          onSubmit={handleCreateSubject}
          className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
        >
          <h3 className="text-sm font-bold text-slate-900">إنشاء مادة تعليمية جديدة</h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">اسم المادة</label>
              <input
                type="text"
                required
                value={subjTitle}
                onChange={(e) => setSubjTitle(e.target.value)}
                placeholder="مثال: العلوم"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">الصف الدراسي</label>
              <select
                value={subjGradeId}
                onChange={(e) => {
                  const gid = Number(e.target.value);
                  setSubjGradeId(gid);
                  const g = grades.find((x) => x.id === gid);
                  setSubjTermId(g?.terms[0]?.id || 0);
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              >
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">الفصل الدراسي</label>
              <select
                value={subjTermId}
                onChange={(e) => setSubjTermId(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              >
                {(selectedAddGradeObj?.terms || []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">وصف مختصر</label>
              <input
                type="text"
                value={subjDesc}
                onChange={(e) => setSubjDesc(e.target.value)}
                placeholder="وصف أهداف المادة"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              />
            </div>
          </div>
          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={() => setShowAddSubject(false)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800"
            >
              حفظ المادة كمسودة
            </button>
          </div>
        </form>
      )}

      {/* Empty State */}
      {filteredSubjects.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-3xl p-10 text-center space-y-3">
          <BookOpen className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-base font-bold text-slate-900">
            لا توجد مواد دراسية في هذا التحديد حالياً
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            {isEditor
              ? 'يمكنك إضافة مادة جديدة لهذا الصف والفصل الدراسي، أو التبديل إلى صف أو فصل آخر.'
              : 'لم تُنشر مواد في هذا الفصل الدراسي لصفك بعد. جرّب التبديل بين الترم الأول والترم الثاني.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Subjects, Books, Units & Lessons Tree */}
          <div className="lg:col-span-5 space-y-4">
            <div className="flex flex-wrap gap-2">
              {filteredSubjects.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setSelectedSubjectId(s.id);
                    setActiveLesson(null);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    activeSubject?.id === s.id
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {s.title} · {s.gradeName || s.gradeLevel}
                </button>
              ))}
            </div>

            {activeSubject && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900">{activeSubject.title}</h3>
                    {activeSubject.description && (
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {activeSubject.description}
                      </p>
                    )}
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">
                      {activeSubject.gradeName || activeSubject.gradeLevel} ·{' '}
                      {activeSubject.termNumber === 2 ? 'الترم الثاني' : 'الترم الأول'} ·{' '}
                      {isEditor ? (
                        <span className="font-semibold text-teal-800">
                          {activeSubject.status === 'published' ? 'منشورة' : 'مسودة'}
                        </span>
                      ) : (
                        (() => {
                          const stats = computeSubjectCompletionStats(activeSubject.lessons);
                          return (
                            <span className="font-semibold text-teal-800">
                              مكتمل {stats.completed} من {stats.total} درس ({stats.percentage}%)
                            </span>
                          );
                        })()
                      )}
                    </p>
                  </div>
                  {isEditor && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {activeSubject.status !== 'published' && (
                        <button
                          type="button"
                          onClick={() => handlePublishSubject(activeSubject.id, 'published')}
                          className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          نشر المادة
                        </button>
                      )}
                      {activeSubject.status === 'published' && (
                        <button
                          type="button"
                          onClick={() => void handleArchiveSubject(activeSubject.id, false)}
                          className="px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          <span>أرشفة</span>
                        </button>
                      )}
                      {activeSubject.status === 'archived' && (
                        <button
                          type="button"
                          onClick={() => void handleArchiveSubject(activeSubject.id, true)}
                          className="px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>استعادة</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteSubject(activeSubject.id)}
                        aria-label={`حذف ${activeSubject.title}`}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Books & Full Book Viewer + Download Strip */}
                {(fullBookAssetsForSubject.length > 0 || (activeSubject.books?.length || 0) > 0) && (
                  <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200/80 space-y-2.5">
                    <div className="text-xs font-bold text-slate-800">
                      الكتب المدرسية للمادة
                    </div>
                    {(activeSubject.books || []).map((b) => {
                      const fallbackSubjectBookAsset =
                        !b.fullBookAsset && (activeSubject.books || []).length === 1
                          ? (activeSubject.mediaAssets || []).find(
                              (a) => a.assetKind === 'full_book' && !a.bookId
                            ) || null
                          : null;
                      const resolvedAsset = b.fullBookAsset || fallbackSubjectBookAsset;
                      return (
                        <div
                          key={b.id}
                          className="flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="text-slate-800 font-semibold">
                              {b.title}
                              {b.editionYear ? ` (${b.editionYear})` : ''}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {b.totalPages ? `${b.totalPages} صفحة` : ''}
                              {b.totalPages && resolvedAsset ? ' · ' : ''}
                              {resolvedAsset ? formatFileSizeArabic(resolvedAsset.sizeBytes) : ''}
                            </div>
                          </div>
                          {resolvedAsset ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  void handlePreviewProtectedPdf(
                                    resolvedAsset.downloadUrl,
                                    b.title || resolvedAsset.originalFilename
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>عرض الكتاب</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  downloadProtectedAsset(
                                    resolvedAsset.downloadUrl,
                                    resolvedAsset.originalFilename
                                  ).catch((err) =>
                                    setError(err instanceof Error ? err.message : 'تعذر تنزيل الكتاب')
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>تحميل الكتاب كاملاً</span>
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">بانتظار رفع ملف PDF</span>
                          )}
                        </div>
                      );
                    })}
                    {(activeSubject.mediaAssets || [])
                      .filter(
                        (a) =>
                          a.assetKind === 'full_book' &&
                          !a.bookId &&
                          (activeSubject.books || []).length !== 1
                      )
                      .map((a) => (
                        <div
                          key={`unlinked-${a.id}`}
                          className="flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="text-slate-800 font-semibold">{a.title}</div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {formatFileSizeArabic(a.sizeBytes)}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void handlePreviewProtectedPdf(a.downloadUrl, a.title || a.originalFilename)
                              }
                              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>عرض الكتاب</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                downloadProtectedAsset(a.downloadUrl, a.originalFilename).catch(
                                  (err) =>
                                    setError(
                                      err instanceof Error ? err.message : 'تعذر تنزيل الكتاب'
                                    )
                                )
                              }
                              className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>تحميل الكتاب كاملاً</span>
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}

                {isEditor && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddBook((v) => !v)}
                      className="px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-xs font-semibold text-teal-900"
                    >
                      + إضافة كتاب
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUnitBookId(activeSubject.books?.[0]?.id ?? '');
                        setShowAddUnit((v) => !v);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800"
                    >
                      + إضافة وحدة
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLessonUnitId(activeSubject.units[0]?.id ?? 0);
                        setLessonBookId(activeSubject.books?.[0]?.id ?? '');
                        setShowAddLesson((v) => !v);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#FEF7E6] hover:bg-amber-100 text-xs font-semibold text-amber-900"
                    >
                      + إضافة درس
                    </button>
                  </div>
                )}

                {showAddBook && (
                  <form
                    onSubmit={handleCreateBook}
                    className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2"
                  >
                    <input
                      type="text"
                      required
                      value={bookTitle}
                      onChange={(e) => setBookTitle(e.target.value)}
                      placeholder="اسم الكتاب (مثال: كتاب الرياضيات — الجزء الأول)"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <input
                      type="text"
                      value={bookEdition}
                      onChange={(e) => setBookEdition(e.target.value)}
                      placeholder="سنة الطبعة (اختياري)"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold"
                    >
                      حفظ الكتاب
                    </button>
                  </form>
                )}

                {showAddUnit && (
                  <form
                    onSubmit={handleCreateUnit}
                    className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2"
                  >
                    {(activeSubject.books?.length || 0) > 0 && (
                      <select
                        value={unitBookId}
                        onChange={(e) =>
                          setUnitBookId(e.target.value ? Number(e.target.value) : '')
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        <option value="">ربط بكتاب (اختياري)</option>
                        {(activeSubject.books || []).map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.title}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      type="text"
                      required
                      value={unitTitle}
                      onChange={(e) => setUnitTitle(e.target.value)}
                      placeholder="اسم الوحدة (مثال: الوحدة الأولى — الكسور)"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <input
                      type="text"
                      value={unitObj}
                      onChange={(e) => setUnitObj(e.target.value)}
                      placeholder="الهدف العام للوحدة"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold"
                    >
                      حفظ الوحدة
                    </button>
                  </form>
                )}

                {showAddLesson && (
                  <form
                    onSubmit={handleCreateLesson}
                    className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2.5"
                  >
                    <select
                      value={lessonUnitId}
                      onChange={(e) => setLessonUnitId(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      {activeSubject.units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.title}
                        </option>
                      ))}
                    </select>
                    {(activeSubject.books?.length || 0) > 0 && (
                      <select
                        value={lessonBookId}
                        onChange={(e) =>
                          setLessonBookId(e.target.value ? Number(e.target.value) : '')
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        <option value="">الكتاب المرتبط (اختياري)</option>
                        {(activeSubject.books || []).map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.title}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      type="text"
                      required
                      value={lessonTitle}
                      onChange={(e) => setLessonTitle(e.target.value)}
                      placeholder="عنوان الدرس"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <textarea
                      rows={2}
                      value={lessonObjectives}
                      onChange={(e) => setLessonObjectives(e.target.value)}
                      placeholder="الأهداف التعليمية (هدف في كل سطر)"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <textarea
                      rows={4}
                      required
                      value={lessonExplanation}
                      onChange={(e) => setLessonExplanation(e.target.value)}
                      placeholder="الشرح المعتمد للدرس"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <input
                      type="text"
                      value={lessonExample}
                      onChange={(e) => setLessonExample(e.target.value)}
                      placeholder="مثال تطبيقي (اختياري)"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-4 py-2 rounded-lg bg-teal-700 text-white text-xs font-semibold"
                    >
                      حفظ الدرس كمسودة
                    </button>
                  </form>
                )}

                {/* Units & Lessons List */}
                <div className="space-y-3">
                  {activeSubject.units.length === 0 ? (
                    <p className="text-xs text-slate-500">لا توجد وحدات في هذه المادة بعد.</p>
                  ) : (
                    activeSubject.units.map((u) => {
                      const unitLessons = activeSubject.lessons.filter(
                        (l) => l.unitId === u.id
                      );
                      return (
                        <div key={u.id} className="space-y-1.5">
                          <div className="text-xs font-bold text-slate-800 px-1">{u.title}</div>
                          {unitLessons.length === 0 ? (
                            <div className="text-[11px] text-slate-400 px-2">
                              لا توجد دروس منشورة في هذه الوحدة.
                            </div>
                          ) : (
                            unitLessons.map((l, lessonIdx) => (
                              <div
                                key={l.id}
                                className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 transition-colors ${
                                  activeLesson?.id === l.id
                                    ? 'bg-[#ECFDF5] border-teal-500 text-teal-950'
                                    : 'bg-[#F8FAFC] border-slate-200/70 text-slate-800'
                                }`}
                              >
                                <button
                                  type="button"
                                  disabled={!isEditor && !l.unlocked}
                                  onClick={() => openLesson(l.id)}
                                  className="flex-1 min-w-0 text-right flex items-center gap-2.5 disabled:opacity-50"
                                >
                                  {!isEditor && !l.unlocked ? (
                                    <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                                  ) : l.completed ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                  ) : (
                                    <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <div className="font-semibold truncate">
                                      <span className="text-slate-500 tabular-nums ml-1">
                                        {l.sortOrder || lessonIdx + 1}.
                                      </span>
                                      {l.title}
                                    </div>
                                    {l.description && (
                                      <div className="text-[11px] text-slate-600 truncate mt-0.5">
                                        {l.description}
                                      </div>
                                    )}
                                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                      {l.estimatedMinutes} دقيقة
                                      {l.startPage && l.endPage
                                        ? ` · صفحات ${l.startPage}–${l.endPage}`
                                        : ''}
                                      {isEditor
                                        ? ` · ${
                                            l.status === 'published'
                                              ? 'منشور'
                                              : l.status === 'approved'
                                                ? 'معتمد'
                                                : 'مسودة'
                                          }`
                                        : ` · ${l.completed ? 'مكتمل' : 'متاح للدراسة'}`}
                                    </div>
                                  </div>
                                </button>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {l.lessonPdfAsset && (isEditor || l.unlocked) && (
                                    <button
                                      type="button"
                                      aria-label={`تنزيل PDF ${l.title}`}
                                      onClick={() =>
                                        downloadProtectedAsset(
                                          l.lessonPdfAsset!.downloadUrl,
                                          l.lessonPdfAsset!.originalFilename
                                        ).catch((err) =>
                                          setError(
                                            err instanceof Error ? err.message : 'تعذر تنزيل ملف الدرس'
                                          )
                                        )
                                      }
                                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-teal-800 flex items-center gap-1 whitespace-nowrap"
                                    >
                                      <Download className="w-3 h-3" />
                                      <span>PDF</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={!isEditor && !l.unlocked}
                                    onClick={() => openLesson(l.id)}
                                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-800 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    فتح الدرس
                                  </button>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Lesson Study / Editor Panel */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 min-h-[420px]">
            {!activeLesson ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-16 space-y-2">
                <FileText className="w-8 h-8 text-slate-300" />
                <div className="text-sm font-bold text-slate-800">اختر درساً لعرضه أو تحريره</div>
                <p className="text-xs text-slate-500">
                  يظهر هنا الشرح المعتمد وملفات الدرس والكتاب والمصادر الإضافية المساعدة للتعلم.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
                  <div className="space-y-1.5">
                    {viewingOfflineMeta && (
                      <div
                        data-testid="lesson-offline-mode-badge"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold"
                      >
                        <WifiOff className="w-3.5 h-3.5 text-amber-700" />
                        <span>
                          وضع القراءة دون اتصال · محفوظ بتاريخ{' '}
                          {new Date(viewingOfflineMeta.downloadedAt).toLocaleDateString('ar-SA')}
                        </span>
                      </div>
                    )}
                    <h3 className="text-lg font-bold text-slate-900">{activeLesson.title}</h3>
                    {activeLesson.description && (
                      <p className="text-xs text-slate-600 mt-1">{activeLesson.description}</p>
                    )}
                    <div className="text-xs text-slate-500 mt-1 tabular-nums">
                      {isEditor ? (
                        <>
                          الحالة:{' '}
                          <span className="font-semibold text-teal-800">
                            {activeLesson.status === 'published'
                              ? 'منشور'
                              : activeLesson.status === 'approved'
                                ? 'معتمد'
                                : 'مسودة'}
                          </span>{' '}
                          · الإصدار {activeLesson.version} ·{' '}
                        </>
                      ) : null}
                      {activeLesson.estimatedMinutes} دقيقة
                      {activeLesson.startPage && activeLesson.endPage
                        ? ` · صفحات الكتاب: ${activeLesson.startPage}–${activeLesson.endPage}`
                        : ''}
                      {lessonBook ? ` · ${lessonBook.title}` : ''}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {activeLesson.lessonPdfAsset ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void handlePreviewProtectedPdf(
                              activeLesson.lessonPdfAsset!.downloadUrl,
                              activeLesson.title
                            )
                          }
                          className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>معاينة الدرس PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadProtectedAsset(
                              activeLesson.lessonPdfAsset!.downloadUrl,
                              activeLesson.lessonPdfAsset!.originalFilename
                            ).catch((err) =>
                              setError(err instanceof Error ? err.message : 'تعذر تنزيل ملف الدرس')
                            )
                          }
                          className="px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>تنزيل ملف الدرس PDF</span>
                        </button>
                      </>
                    ) : (
                      activeSubject &&
                      (activeSubject.books?.[0]?.fullBookAsset || fullBookAssetsForSubject[0]?.asset) && (
                        <button
                          type="button"
                          onClick={() => {
                            const fullAsset =
                              activeSubject.books?.[0]?.fullBookAsset ||
                              fullBookAssetsForSubject[0]?.asset ||
                              null;
                            if (!fullAsset) return;
                            void handlePreviewProtectedPdf(
                              fullAsset.downloadUrl,
                              `${activeLesson.title}${
                                activeLesson.startPage ? ` (ص ${activeLesson.startPage})` : ''
                              }`,
                              activeLesson.startPage
                            );
                          }}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>
                            {activeLesson.startPage && activeLesson.endPage
                              ? `صفحات الدرس في الكتاب (ص ${activeLesson.startPage}–${activeLesson.endPage})`
                              : 'فتح الكتاب الرسمي للدرس'}
                          </span>
                        </button>
                      )
                    )}

                    {isEditor ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowLessonFileForm((v) => !v)}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>رفع ملف للدرس</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowLessonResourceForm((v) => !v)}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>إضافة مصدر</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditMode((v) => !v)}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{editMode ? 'إلغاء التعديل' : 'تعديل'}</span>
                        </button>
                        {activeLesson.status !== 'published' && (
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => handleUpdateLesson('published')}
                            className="px-3.5 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800"
                          >
                            اعتماد ونشر الدرس
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        {activeLesson.status === 'published' && (
                          offlineLessonIds.has(activeLesson.id) ? (
                            <button
                              type="button"
                              disabled={savingOfflineId === activeLesson.id}
                              onClick={() => void handleRemoveLessonOffline(activeLesson.id)}
                              data-testid="toggle-offline-lesson-btn"
                              className="px-3 py-2 rounded-xl bg-teal-50 border border-teal-200 text-teal-900 hover:bg-teal-100 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <HardDriveDownload className="w-3.5 h-3.5 text-teal-700" />
                              <span>محفوظ دون اتصال (إزالة)</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={savingOfflineId === activeLesson.id}
                              onClick={() => void handleSaveLessonOffline(activeLesson.id)}
                              data-testid="toggle-offline-lesson-btn"
                              className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-800 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <HardDriveDownload className="w-3.5 h-3.5 text-teal-700" />
                              <span>
                                {savingOfflineId === activeLesson.id
                                  ? 'جارٍ الحفظ...'
                                  : 'حفظ دون اتصال'}
                              </span>
                            </button>
                          )
                        )}
                        {user.activeStudentId !== null && (
                          <button
                            type="button"
                            disabled={loading}
                            data-testid="toggle-lesson-complete-btn"
                            onClick={() =>
                              handleToggleLessonComplete(activeLesson.id, !activeLesson.completed)
                            }
                            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                              activeLesson.completed
                                ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                                : 'bg-white border border-slate-200 text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>
                              {activeLesson.completed ? 'تم إكمال الدرس' : 'تحديد كمكتمل'}
                            </span>
                          </button>
                        )}
                        {onAskTutorAboutLesson && (
                          <>
                            <button
                              type="button"
                              onClick={() => onAskTutorAboutLesson(activeLesson.id, '3d')}
                              className="px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <Box className="w-3.5 h-3.5" />
                              <span>نموذج 3D</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onAskTutorAboutLesson(activeLesson.id, 'voice')}
                              className="px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <Mic className="w-3.5 h-3.5" />
                              <span>شرح صوتي</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onAskTutorAboutLesson(activeLesson.id, 'chat')}
                              className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>اسأل فهيم</span>
                            </button>
                          </>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Editor quick upload file form */}
                {isEditor && showLessonFileForm && (
                  <form
                    onSubmit={handleQuickUploadLessonFile}
                    className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-3"
                  >
                    <div className="text-xs font-bold text-slate-900">رفع ملف مرفق بهذا الدرس</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={quickFileTitle}
                        onChange={(e) => setQuickFileTitle(e.target.value)}
                        placeholder="عنوان الملف (مثال: ملخص الدرس)"
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <select
                        value={quickFileKind}
                        onChange={(e) =>
                          setQuickFileKind(
                            e.target.value as 'lesson_file' | 'summary' | 'worksheet' | 'exercise'
                          )
                        }
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        <option value="lesson_file">ملف الدرس / الحصة</option>
                        <option value="summary">ملخص تعليمي</option>
                        <option value="worksheet">ورقة عمل</option>
                        <option value="exercise">تمارين وتدريبات</option>
                      </select>
                      <select
                        value={quickFileStatus}
                        onChange={(e) =>
                          setQuickFileStatus(e.target.value as 'draft' | 'published')
                        }
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        <option value="published">منشور للطلاب</option>
                        <option value="draft">مسودة</option>
                      </select>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <input
                        type="file"
                        required
                        accept=".pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.txt,.md,.png,.jpg,.jpeg,.webp,.zip"
                        onChange={(e) => setQuickFile(e.target.files?.[0] || null)}
                        className="text-xs text-slate-600"
                      />
                      <button
                        type="submit"
                        disabled={loading || !quickFile}
                        className="px-4 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold"
                      >
                        رفع الملف
                      </button>
                    </div>
                  </form>
                )}

                {/* Editor quick add external resource form */}
                {isEditor && showLessonResourceForm && (
                  <form
                    onSubmit={handleQuickAddLessonResource}
                    className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-3"
                  >
                    <div className="text-xs font-bold text-slate-900">
                      إضافة مصدر أو رابط إضافي للدرس
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        required
                        value={quickResTitle}
                        onChange={(e) => setQuickResTitle(e.target.value)}
                        placeholder="عنوان المصدر"
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <select
                        value={quickResType}
                        onChange={(e) => setQuickResType(e.target.value as LearningResourceType)}
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        {Object.entries(RESOURCE_TYPE_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="url"
                        required
                        value={quickResUrl}
                        onChange={(e) => setQuickResUrl(e.target.value)}
                        placeholder="https://..."
                        dir="ltr"
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-right"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={quickResDesc}
                        onChange={(e) => setQuickResDesc(e.target.value)}
                        placeholder="وصف مختصر يساعد الطالب"
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <button
                        type="submit"
                        disabled={loading}
                        className="px-4 py-2 rounded-lg bg-teal-700 text-white text-xs font-semibold"
                      >
                        حفظ ونشر المصدر
                      </button>
                    </div>
                  </form>
                )}

                {editMode ? (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        عنوان الدرس
                      </label>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        الشرح المعتمد
                      </label>
                      <textarea
                        rows={7}
                        value={editExplanation}
                        onChange={(e) => setEditExplanation(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ملاحظة التعديل
                      </label>
                      <input
                        type="text"
                        value={editChangeNote}
                        onChange={(e) => setEditChangeNote(e.target.value)}
                        placeholder="وصف مختصر للتغيير"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleUpdateLesson()}
                      className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold"
                    >
                      حفظ التعديلات
                    </button>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {activeLesson.objectives?.length > 0 && (
                      <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200/70">
                        <h4 className="text-xs font-bold text-slate-900 mb-2">الأهداف التعليمية</h4>
                        <ul className="space-y-1 text-xs text-slate-700 list-disc list-inside">
                          {activeLesson.objectives.map((o, idx) => (
                            <li key={idx}>{o}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div>
                      <h4 className="text-xs font-bold text-slate-900 mb-2">الشرح المعتمد</h4>
                      <div className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                        {activeLesson.explanation || 'لا يوجد نص شرح بعد.'}
                      </div>
                    </div>

                    {activeLesson.definitions?.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-bold text-slate-900">التعاريف والمصطلحات</h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {activeLesson.definitions.map((d, i) => (
                            <div
                              key={i}
                              className="p-3 rounded-xl bg-[#ECFDF5] border border-emerald-200/60"
                            >
                              <div className="text-xs font-bold text-teal-900">{d.term}</div>
                              <div className="text-xs text-teal-800 mt-0.5">{d.definition}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {activeLesson.examples?.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-bold text-slate-900">أمثلة تطبيقية</h4>
                        {activeLesson.examples.map((ex, i) => (
                          <div
                            key={i}
                            className="p-3.5 rounded-xl bg-[#FEF7E6] border border-amber-200/60"
                          >
                            <div className="text-xs font-bold text-amber-950">{ex.title}</div>
                            <div className="text-xs text-amber-900 mt-1">{ex.content}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Automatic 3D Smart Educational Library Integration for Active Lesson */}
                    <div
                      className="pt-4 border-t border-slate-100 space-y-3"
                      data-testid="lesson-3d-integration-section"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center">
                            <Box className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-xs font-bold text-slate-900">
                              النماذج ثلاثية الأبعاد المرتبطة بالدرس
                            </h4>
                            <p className="text-[11px] text-slate-500">
                              استكشف المجسمات العلمية التفاعلية المرتبطة مباشرة بهذا الدرس دون مغادرة الصفحة
                            </p>
                          </div>
                        </div>
                        {onRequestAi3dForLesson && (
                          <button
                            type="button"
                            onClick={() =>
                              onRequestAi3dForLesson({
                                lessonId: activeLesson.id,
                                subjectId: activeLesson.subjectId,
                                prompt:
                                  lesson3dData?.suggestedAiPrompt ||
                                  `أنشئ نموذجًا ثلاثي الأبعاد تعليميًا لدرس «${activeLesson.title}» يوضح مكوناته الرئيسية مع تسميات عربية.`,
                              })
                            }
                            data-testid="lesson-request-ai-3d-btn"
                            className="px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-700 text-xs font-bold flex items-center gap-1.5"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>توليد نموذج 3D لهذا الدرس</span>
                          </button>
                        )}
                      </div>

                      {lesson3dLoading ? (
                        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600">
                          جاري البحث عن النماذج ثلاثية الأبعاد المرتبطة بهذا الدرس...
                        </div>
                      ) : lesson3dData && lesson3dData.models.length > 0 ? (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {lesson3dData.models.map((m) => (
                              <div
                                key={m.id}
                                data-testid={`lesson-3d-card-${m.id}`}
                                className={`p-3.5 rounded-xl border transition flex flex-col justify-between gap-2.5 ${
                                  activeLesson3dModel?.id === m.id
                                    ? 'border-teal-500 bg-teal-50/40'
                                    : 'border-slate-200 bg-white hover:border-teal-300'
                                }`}
                              >
                                <div>
                                  <div className="flex items-center justify-between gap-2 text-[11px]">
                                    <span className="font-bold text-teal-700">
                                      {m.scientificCategoryLabelAr} · {m.parts.length} مكونات
                                    </span>
                                    <span className="text-slate-500 font-semibold">
                                      {m.lessonMatchType === 'personal'
                                        ? 'من مكتبتك الخاصة'
                                        : m.lessonMatchType === 'linked'
                                          ? 'مرتبط بالدرس'
                                          : 'ذو صلة بالدرس'}
                                    </span>
                                  </div>
                                  <div className="text-sm font-bold text-slate-900 mt-1">
                                    {m.titleAr}
                                  </div>
                                  <p className="text-xs text-slate-600 line-clamp-2 mt-1">
                                    {m.descriptionAr}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveLesson3dModel(
                                      activeLesson3dModel?.id === m.id ? null : m
                                    )
                                  }
                                  data-testid={`lesson-open-3d-${m.id}`}
                                  className="w-full py-2 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                                >
                                  <Box className="w-3.5 h-3.5" />
                                  <span>
                                    {activeLesson3dModel?.id === m.id
                                      ? 'إغلاق العارض ثلاثي الأبعاد'
                                      : 'عرض وتفاعل ثلاثي الأبعاد هنا'}
                                  </span>
                                </button>
                              </div>
                            ))}
                          </div>

                          {activeLesson3dModel && (
                            <Interactive3DModelViewer
                              titleAr={activeLesson3dModel.titleAr}
                              titleEn={activeLesson3dModel.titleEn}
                              descriptionAr={activeLesson3dModel.descriptionAr}
                              scientificSummaryAr={activeLesson3dModel.scientificSummaryAr}
                              fileUrl={activeLesson3dModel.fileUrl}
                              fileFormat={activeLesson3dModel.fileFormat}
                              originalFilename={activeLesson3dModel.originalFilename}
                              parts={activeLesson3dModel.parts}
                              heightClass="h-[430px]"
                              onClose={() => setActiveLesson3dModel(null)}
                            />
                          )}
                        </div>
                      ) : (
                        <div className="p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="text-xs text-slate-600">
                            <span className="font-bold text-slate-800 block">
                              لا توجد نماذج ثلاثية الأبعاد مرتبطة بهذا الدرس حالياً في المكتبة.
                            </span>
                            يمكنك طلب توليد نموذج ثلاثي الأبعاد مخصص لهذا الدرس عبر الذكاء الاصطناعي
                            وسيُحفظ تلقائياً في مكتبتك الخاصة.
                          </div>
                          {onRequestAi3dForLesson && (
                            <button
                              type="button"
                              onClick={() =>
                                onRequestAi3dForLesson({
                                  lessonId: activeLesson.id,
                                  subjectId: activeLesson.subjectId,
                                  prompt:
                                    lesson3dData?.suggestedAiPrompt ||
                                    `أنشئ نموذجًا ثلاثي الأبعاد تعليميًا لدرس «${activeLesson.title}» يوضح مكوناته الرئيسية مع تسميات عربية.`,
                                })
                              }
                              className="shrink-0 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>اطلب توليد نموذج 3D الآن</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Downloadable Lesson & Book Files */}
                    {lessonAssets.length > 0 && (
                      <div className="pt-4 border-t border-slate-100 space-y-2.5">
                        <h4 className="text-xs font-bold text-slate-900">
                          ملفات الدرس والكتاب القابلة للتنزيل
                        </h4>
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                          {lessonAssets.map((a) => (
                            <div
                              key={a.id}
                              className="p-3 bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 truncate">{a.title}</div>
                                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                  {ASSET_KIND_LABELS[a.assetKind] || a.assetKind} ·{' '}
                                  {a.originalFilename} · {formatFileSizeArabic(a.sizeBytes)}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  downloadProtectedAsset(a.downloadUrl, a.originalFilename).catch(
                                    (err) =>
                                      setError(
                                        err instanceof Error ? err.message : 'تعذر تنزيل الملف'
                                      )
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>
                                  {a.assetKind === 'full_book'
                                    ? 'تحميل الكتاب كاملاً'
                                    : 'تنزيل ملف الدرس'}
                                </span>
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Extra Educational Resources Section */}
                    {(lessonResources.length > 0 || lessonSpecificAssets.length > 0) && (
                      <div className="pt-4 border-t border-slate-100 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold text-slate-900">
                            مصادر إضافية — مصادر تساعدك على التعلم
                          </h4>
                          <span className="text-[11px] text-slate-500 tabular-nums">
                            {lessonResources.length} مصدر
                          </span>
                        </div>
                        {lessonResources.length === 0 ? (
                          <p className="text-xs text-slate-500">
                            لا توجد روابط خارجية مضافة لهذا الدرس بعد.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {lessonResources.map((r) => (
                              <div
                                key={r.id}
                                className="p-3.5 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2.5 text-xs"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="font-semibold text-slate-900">{r.title}</div>
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    {RESOURCE_TYPE_LABELS[r.resourceType] || r.resourceType}
                                    {r.description ? ` · ${r.description}` : ''}
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  {r.externalUrl && (
                                    <a
                                      href={r.externalUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-800 font-semibold flex items-center gap-1 whitespace-nowrap"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                      <span>فتح المصدر</span>
                                    </a>
                                  )}
                                  {r.downloadUrl && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        downloadProtectedAsset(
                                          r.downloadUrl!,
                                          r.linkedFilename || r.title
                                        ).catch((err) =>
                                          setError(
                                            err instanceof Error
                                              ? err.message
                                              : 'تعذر تنزيل المرفق'
                                          )
                                        )
                                      }
                                      className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold flex items-center gap-1 whitespace-nowrap"
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                      <span>تنزيل المرفق</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {isEditor && versions.length > 0 && (
                      <div className="pt-4 border-t border-slate-100">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-2">
                          <History className="w-3.5 h-3.5" />
                          <span>سجل الإصدارات وإمكانية الاستعادة</span>
                        </div>
                        <div className="space-y-1.5">
                          {versions.slice(0, 6).map((v) => (
                            <div
                              key={v.id}
                              className="text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2 py-1"
                            >
                              <span>
                                إصدار {v.version}: {v.changeNote}
                              </span>
                              <div className="flex items-center gap-2">
                                <span className="tabular-nums text-slate-400">
                                  {new Date(v.createdAt).toLocaleDateString('ar-SA')}
                                </span>
                                {v.version !== activeLesson.version && (
                                  <button
                                    type="button"
                                    disabled={loading}
                                    onClick={() =>
                                      void handleRestoreLessonVersion(activeLesson.id, v.version)
                                    }
                                    className="px-2 py-0.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-teal-50 hover:text-teal-800 text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>استعادة</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {pdfPreview && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-5xl h-[86vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="text-sm font-bold text-slate-900 truncate">{pdfPreview.title}</div>
              <button
                type="button"
                aria-label="إغلاق المعاينة"
                onClick={() => {
                  URL.revokeObjectURL(pdfPreview.blobUrl);
                  setPdfPreview(null);
                }}
                className="p-2 rounded-xl text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <iframe
              title={pdfPreview.title}
              src={pdfPreview.blobUrl}
              className="w-full flex-1 bg-slate-100"
            />
          </div>
        </div>
      )}
    </div>
  );
};
