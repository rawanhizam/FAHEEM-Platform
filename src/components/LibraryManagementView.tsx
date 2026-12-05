import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Download,
  ExternalLink,
  FileText,
  History,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, downloadProtectedAsset } from '../lib/api';
import { formatFileSizeArabic } from '../services/domain/curriculum';
import {
  AuthUser,
  BookItem,
  GradeLevelItem,
  LearningResourceItem,
  LearningResourceType,
  MediaAssetItem,
  MediaAssetKind,
  SubjectItem,
} from '../types';

interface LibraryManagementViewProps {
  user: AuthUser;
  grades: GradeLevelItem[];
  subjects: SubjectItem[];
  onRefresh: () => Promise<void>;
}

const ASSET_KIND_LABELS: Record<MediaAssetKind, string> = {
  full_book: 'الكتاب كاملاً (PDF)',
  lesson_file: 'ملف درس / حصة',
  summary: 'ملخص تعليمي',
  worksheet: 'ورقة عمل',
  exercise: 'تمارين وتدريبات',
};

const RESOURCE_TYPE_LABELS: Record<LearningResourceType, string> = {
  video: 'فيديو تعليمي',
  explanation: 'شرح إضافي',
  website: 'موقع تعليمي موثوق',
  helper_file: 'ملف ومرجع مساعد',
  external_activity: 'تمارين وأنشطة خارجية',
};

export const LibraryManagementView: React.FC<LibraryManagementViewProps> = ({
  grades,
  subjects,
  onRefresh,
}) => {
  const [activeTab, setActiveTab] = useState<'assets' | 'books' | 'resources'>('assets');

  const [assets, setAssets] = useState<MediaAssetItem[]>([]);
  const [books, setBooks] = useState<BookItem[]>([]);
  const [resources, setResources] = useState<LearningResourceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Filters
  const [searchQ, setSearchQ] = useState('');
  const [filterGradeId, setFilterGradeId] = useState<number | ''>('');
  const [filterTermId, setFilterTermId] = useState<number | ''>('');
  const [filterSubjectId, setFilterSubjectId] = useState<number | ''>('');
  const [filterKind, setFilterKind] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');

  // Upload Asset form state
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [upGradeId, setUpGradeId] = useState<number>(grades[4]?.id || grades[0]?.id || 0);
  const [upTermId, setUpTermId] = useState<number>(0);
  const [upSubjectId, setUpSubjectId] = useState<number>(0);
  const [upBookId, setUpBookId] = useState<number | ''>('');
  const [upUnitId, setUpUnitId] = useState<number | ''>('');
  const [upLessonId, setUpLessonId] = useState<number | ''>('');
  const [upKind, setUpKind] = useState<MediaAssetKind>('full_book');
  const [upTitle, setUpTitle] = useState('');
  const [upStatus, setUpStatus] = useState<'draft' | 'published'>('draft');
  const [upFile, setUpFile] = useState<File | null>(null);

  // Replace file state
  const [replacingAsset, setReplacingAsset] = useState<MediaAssetItem | null>(null);
  const [replaceFile, setReplaceFile] = useState<File | null>(null);
  const [replaceNote, setReplaceNote] = useState('');

  // Version history state
  const [historyAsset, setHistoryAsset] = useState<MediaAssetItem | null>(null);
  const [versions, setVersions] = useState<
    Array<{
      id: number;
      version: number;
      changeNote: string;
      previousFilename?: string | null;
      createdAt: string;
    }>
  >([]);

  // Book form state
  const [showBookForm, setShowBookForm] = useState(false);
  const [bookGradeId, setBookGradeId] = useState<number>(grades[4]?.id || grades[0]?.id || 0);
  const [bookTermId, setBookTermId] = useState<number>(0);
  const [bookSubjectId, setBookSubjectId] = useState<number>(0);
  const [bookTitle, setBookTitle] = useState('');
  const [bookEdition, setBookEdition] = useState('');
  const [bookDesc, setBookDesc] = useState('');
  const [bookStatus, setBookStatus] = useState<'draft' | 'published'>('draft');

  // External Resource form state
  const [showResourceForm, setShowResourceForm] = useState(false);
  const [resGradeId, setResGradeId] = useState<number>(grades[4]?.id || grades[0]?.id || 0);
  const [resTermId, setResTermId] = useState<number>(0);
  const [resSubjectId, setResSubjectId] = useState<number>(0);
  const [resUnitId, setResUnitId] = useState<number | ''>('');
  const [resLessonId, setResLessonId] = useState<number | ''>('');
  const [resType, setResType] = useState<LearningResourceType>('video');
  const [resTitle, setResTitle] = useState('');
  const [resDesc, setResDesc] = useState('');
  const [resUrl, setResUrl] = useState('');
  const [resMediaAssetId, setResMediaAssetId] = useState<number | ''>('');
  const [resStatus, setResStatus] = useState<'draft' | 'published'>('published');

  // Sync defaults once grades load
  useEffect(() => {
    if (grades.length > 0) {
      const defaultGrade = grades[4] || grades[0];
      if (!upGradeId) {
        setUpGradeId(defaultGrade.id);
        setUpTermId(defaultGrade.terms[0]?.id || 0);
      }
      if (!bookGradeId) {
        setBookGradeId(defaultGrade.id);
        setBookTermId(defaultGrade.terms[0]?.id || 0);
      }
      if (!resGradeId) {
        setResGradeId(defaultGrade.id);
        setResTermId(defaultGrade.terms[0]?.id || 0);
      }
    }
  }, [grades, upGradeId, bookGradeId, resGradeId]);

  const filterGradeObj = useMemo(
    () => grades.find((g) => g.id === Number(filterGradeId)) || null,
    [grades, filterGradeId]
  );

  const filterSubjects = useMemo(() => {
    return subjects.filter((s) => {
      if (filterGradeId && s.gradeLevelId !== Number(filterGradeId)) return false;
      if (filterTermId && s.academicTermId !== Number(filterTermId)) return false;
      return true;
    });
  }, [subjects, filterGradeId, filterTermId]);

  // Cascading options for Upload Form
  const upGradeObj = grades.find((g) => g.id === upGradeId) || null;
  const upFilteredSubjects = useMemo(
    () =>
      subjects.filter(
        (s) =>
          (!upGradeId || s.gradeLevelId === upGradeId) &&
          (!upTermId || s.academicTermId === upTermId)
      ),
    [subjects, upGradeId, upTermId]
  );
  const upSelectedSubject =
    upFilteredSubjects.find((s) => s.id === upSubjectId) || upFilteredSubjects[0] || null;
  const upSubjectBooks = useMemo(
    () => books.filter((b) => b.subjectId === (upSelectedSubject?.id || 0)),
    [books, upSelectedSubject]
  );
  const upSubjectUnits = upSelectedSubject?.units || [];
  const upSubjectLessons = useMemo(() => {
    const all = upSelectedSubject?.lessons || [];
    return upUnitId ? all.filter((l) => l.unitId === Number(upUnitId)) : all;
  }, [upSelectedSubject, upUnitId]);

  // Cascading options for Book Form
  const bookGradeObj = grades.find((g) => g.id === bookGradeId) || null;
  const bookFilteredSubjects = useMemo(
    () =>
      subjects.filter(
        (s) =>
          (!bookGradeId || s.gradeLevelId === bookGradeId) &&
          (!bookTermId || s.academicTermId === bookTermId)
      ),
    [subjects, bookGradeId, bookTermId]
  );
  const bookSelectedSubject =
    bookFilteredSubjects.find((s) => s.id === bookSubjectId) || bookFilteredSubjects[0] || null;

  // Cascading options for Resource Form
  const resGradeObj = grades.find((g) => g.id === resGradeId) || null;
  const resFilteredSubjects = useMemo(
    () =>
      subjects.filter(
        (s) =>
          (!resGradeId || s.gradeLevelId === resGradeId) &&
          (!resTermId || s.academicTermId === resTermId)
      ),
    [subjects, resGradeId, resTermId]
  );
  const resSelectedSubject =
    resFilteredSubjects.find((s) => s.id === resSubjectId) || resFilteredSubjects[0] || null;
  const resSubjectLessons = useMemo(() => {
    const all = resSelectedSubject?.lessons || [];
    return resUnitId ? all.filter((l) => l.unitId === Number(resUnitId)) : all;
  }, [resSelectedSubject, resUnitId]);

  const loadLibraryData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (filterGradeId) qs.set('gradeLevelId', String(filterGradeId));
      if (filterTermId) qs.set('academicTermId', String(filterTermId));
      if (filterSubjectId) qs.set('subjectId', String(filterSubjectId));
      if (filterKind) qs.set('assetKind', filterKind);
      if (filterStatus) qs.set('status', filterStatus);
      if (searchQ.trim()) qs.set('q', searchQ.trim());

      const bookQs = new URLSearchParams();
      if (filterGradeId) bookQs.set('gradeLevelId', String(filterGradeId));
      if (filterTermId) bookQs.set('academicTermId', String(filterTermId));
      if (filterSubjectId) bookQs.set('subjectId', String(filterSubjectId));
      if (searchQ.trim()) bookQs.set('q', searchQ.trim());

      const resQs = new URLSearchParams();
      if (filterGradeId) resQs.set('gradeLevelId', String(filterGradeId));
      if (filterTermId) resQs.set('academicTermId', String(filterTermId));
      if (filterSubjectId) resQs.set('subjectId', String(filterSubjectId));

      const [assetsRes, booksRes, resourcesRes] = await Promise.all([
        apiFetch<{ assets: MediaAssetItem[] }>(`/api/library/assets?${qs.toString()}`),
        apiFetch<{ books: BookItem[] }>(`/api/library/books?${bookQs.toString()}`),
        apiFetch<{ resources: LearningResourceItem[] }>(
          `/api/library/resources?${resQs.toString()}`
        ),
      ]);
      setAssets(assetsRes.assets || []);
      setBooks(booksRes.books || []);
      setResources(resourcesRes.resources || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل المكتبة التعليمية.');
    } finally {
      setLoading(false);
    }
  }, [filterGradeId, filterTermId, filterSubjectId, filterKind, filterStatus, searchQ]);

  useEffect(() => {
    loadLibraryData();
  }, [loadLibraryData]);

  const handleUploadAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!upFile) {
      setError('يرجى اختيار ملف من جهازك أولاً.');
      return;
    }
    if (!upSelectedSubject) {
      setError('يجب تحديد المادة الدراسية التابعة للصف والفصل المختارين.');
      return;
    }
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const form = new FormData();
      form.append('file', upFile);
      form.append('gradeLevelId', String(upSelectedSubject.gradeLevelId || upGradeId));
      form.append('academicTermId', String(upSelectedSubject.academicTermId || upTermId));
      form.append('subjectId', String(upSelectedSubject.id));
      const effectiveBookId =
        upBookId || (upKind === 'full_book' && upSubjectBooks.length === 1 ? upSubjectBooks[0].id : '');
      if (effectiveBookId) form.append('bookId', String(effectiveBookId));
      if (upUnitId) form.append('unitId', String(upUnitId));
      if (upLessonId) form.append('lessonId', String(upLessonId));
      form.append('assetKind', upKind);
      form.append('title', upTitle.trim() || upFile.name);
      form.append('status', upStatus);

      const res = await apiFetch<{
        asset?: { id: number; bookId?: number | null };
        bookId?: number | null;
        verification?: { persisted?: boolean; deduplicated?: boolean; totalPages?: number | null };
      }>('/api/library/assets/upload', {
        method: 'POST',
        body: form,
      });

      if (
        !res.asset?.id ||
        res.verification?.persisted !== true ||
        (upKind === 'full_book' && !res.bookId && !res.asset.bookId)
      ) {
        setError('لم يكتمل التحقق من حفظ الملف وربطه بقاعدة البيانات. يرجى إعادة المحاولة.');
        return;
      }

      setUpFile(null);
      setUpTitle('');
      setShowUploadForm(false);
      setSuccess(
        res.verification?.deduplicated
          ? 'تم التحقق من أن هذا الملف محفوظ ومربوط بالمادة مسبقاً.'
          : upKind === 'full_book'
            ? 'تم رفع الكتاب وحفظه والتحقق منه وربطه تلقائياً بقائمة الكتب الدراسية.'
            : 'تم رفع الملف وحفظه والتحقق منه في التخزين الدائم بنجاح.'
      );
      await Promise.all([loadLibraryData(), onRefresh()]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر رفع الملف.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleAssetStatus = async (asset: MediaAssetItem) => {
    const nextStatus = asset.status === 'published' ? 'draft' : 'published';
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/library/assets/${asset.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          changeNote: nextStatus === 'published' ? 'اعتماد ونشر الملف للطلاب' : 'إرجاع الملف لمسودة',
        }),
      });
      setSuccess(nextStatus === 'published' ? 'تم نشر الملف للطلاب.' : 'تم تحويل الملف إلى مسودة.');
      await Promise.all([loadLibraryData(), onRefresh()]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة الملف.');
    }
  };

  const handleReplaceAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replacingAsset || !replaceFile) return;
    setLoading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', replaceFile);
      form.append('changeNote', replaceNote.trim() || `استبدال الملف (${replaceFile.name})`);
      await apiFetch(`/api/library/assets/${replacingAsset.id}/replace`, {
        method: 'POST',
        body: form,
      });
      setReplacingAsset(null);
      setReplaceFile(null);
      setReplaceNote('');
      setSuccess('تم استبدال الملف وتحديث رقم الإصدار في السجل.');
      await Promise.all([loadLibraryData(), onRefresh()]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر استبدال الملف.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenVersions = async (asset: MediaAssetItem) => {
    setHistoryAsset(asset);
    try {
      const res = await apiFetch<{ versions: typeof versions }>(
        `/api/library/assets/${asset.id}/versions`
      );
      setVersions(res.versions || []);
    } catch {
      setVersions([]);
    }
  };

  const handleDeleteAsset = async (assetId: number) => {
    setError(null);
    try {
      await apiFetch(`/api/library/assets/${assetId}`, { method: 'DELETE' });
      setSuccess('تم حذف الملف من المكتبة.');
      await Promise.all([loadLibraryData(), onRefresh()]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الملف.');
    }
  };

  const handleCreateBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookSelectedSubject) {
      setError('اختر مادة دراسية لإضافة الكتاب إليها.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiFetch('/api/library/books', {
        method: 'POST',
        body: JSON.stringify({
          gradeLevelId: bookSelectedSubject.gradeLevelId || bookGradeId,
          academicTermId: bookSelectedSubject.academicTermId || bookTermId,
          subjectId: bookSelectedSubject.id,
          title: bookTitle,
          editionYear: bookEdition,
          description: bookDesc,
          status: bookStatus,
        }),
      });
      setBookTitle('');
      setBookEdition('');
      setBookDesc('');
      setShowBookForm(false);
      setSuccess('تم إنشاء الكتاب وربطه بالمادة والصف والفصل.');
      await Promise.all([loadLibraryData(), onRefresh()]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الكتاب.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleBookStatus = async (book: BookItem) => {
    const nextStatus = book.status === 'published' ? 'draft' : 'published';
    try {
      await apiFetch(`/api/library/books/${book.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await Promise.all([loadLibraryData(), onRefresh()]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الكتاب.');
    }
  };

  const handleDeleteBook = async (bookId: number) => {
    try {
      await apiFetch(`/api/library/books/${bookId}`, { method: 'DELETE' });
      await Promise.all([loadLibraryData(), onRefresh()]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الكتاب.');
    }
  };

  const handleCreateResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resSelectedSubject) {
      setError('اختر مادة دراسية لربط المصدر بها.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiFetch('/api/library/resources', {
        method: 'POST',
        body: JSON.stringify({
          gradeLevelId: resSelectedSubject.gradeLevelId || resGradeId,
          academicTermId: resSelectedSubject.academicTermId || resTermId,
          subjectId: resSelectedSubject.id,
          unitId: resUnitId || null,
          lessonId: resLessonId || null,
          title: resTitle,
          description: resDesc,
          resourceType: resType,
          externalUrl: resUrl,
          mediaAssetId: resMediaAssetId || null,
          status: resStatus,
        }),
      });
      setResTitle('');
      setResDesc('');
      setResUrl('');
      setResMediaAssetId('');
      setShowResourceForm(false);
      setSuccess('تمت إضافة المصدر المساعد بنجاح.');
      await Promise.all([loadLibraryData(), onRefresh()]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة المصدر.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleResourceStatus = async (resItem: LearningResourceItem) => {
    const nextStatus = resItem.status === 'published' ? 'draft' : 'published';
    try {
      await apiFetch(`/api/library/resources/${resItem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await Promise.all([loadLibraryData(), onRefresh()]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث المصدر.');
    }
  };

  const handleDeleteResource = async (resId: number) => {
    try {
      await apiFetch(`/api/library/resources/${resId}`, { method: 'DELETE' });
      await Promise.all([loadLibraryData(), onRefresh()]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حذف المصدر.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">المكتبة التعليمية المركزية</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            إدارة الكتب كاملة (PDF)، ملفات الدروس والحصص، الملخصات وأوراق العمل، والمصادر المساعدة عبر 12 صفاً و24 فصلاً دراسياً.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab('assets');
              setShowUploadForm((v) => !v);
            }}
            className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            <span>رفع كتاب أو ملف</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('books');
              setShowBookForm((v) => !v);
            }}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <BookOpen className="w-4 h-4 text-teal-700" />
            <span>إضافة كتاب</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('resources');
              setShowResourceForm((v) => !v);
            }}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <Link2 className="w-4 h-4 text-violet-700" />
            <span>إضافة مصدر أو رابط</span>
          </button>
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

      {/* Segmented Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab('assets')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'assets'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            الملفات التعليمية ({assets.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('books')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'books'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            الكتب الدراسية ({books.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('resources')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'resources'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            المصادر والروابط ({resources.length})
          </button>
        </div>

        <div className="text-xs text-slate-500 tabular-nums">
          الحد الأقصى لحجم الملف: 50 ميجابايت
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="بحث باسم الملف أو الكتاب أو المادة..."
            className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
          />
        </div>

        <select
          aria-label="تصفية حسب الصف الدراسي"
          value={filterGradeId}
          onChange={(e) => {
            const val = e.target.value ? Number(e.target.value) : '';
            setFilterGradeId(val);
            setFilterTermId('');
            setFilterSubjectId('');
          }}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
        >
          <option value="">كل الصفوف (12 صفاً)</option>
          {grades.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>

        <select
          aria-label="تصفية حسب الفصل الدراسي"
          value={filterTermId}
          onChange={(e) => {
            setFilterTermId(e.target.value ? Number(e.target.value) : '');
            setFilterSubjectId('');
          }}
          disabled={!filterGradeObj}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs disabled:opacity-50"
        >
          <option value="">كلا الفصلين</option>
          {filterGradeObj?.terms.map((t) => (
            <option key={t.id} value={t.id}>
              {t.shortName}
            </option>
          ))}
        </select>

        <select
          aria-label="تصفية حسب المادة"
          value={filterSubjectId}
          onChange={(e) => setFilterSubjectId(e.target.value ? Number(e.target.value) : '')}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
        >
          <option value="">كل المواد</option>
          {filterSubjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title} · {s.gradeName || s.gradeLevel}
            </option>
          ))}
        </select>

        {activeTab === 'assets' ? (
          <div className="flex gap-2">
            <select
              aria-label="تصفية حسب النوع"
              value={filterKind}
              onChange={(e) => setFilterKind(e.target.value)}
              className="w-1/2 px-2.5 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
            >
              <option value="">كل الأنواع</option>
              {Object.entries(ASSET_KIND_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label="تصفية حسب الحالة"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="w-1/2 px-2.5 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
            >
              <option value="">كل الحالات</option>
              <option value="published">منشور</option>
              <option value="draft">مسودة</option>
            </select>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setSearchQ('');
              setFilterGradeId('');
              setFilterTermId('');
              setFilterSubjectId('');
              setFilterKind('');
              setFilterStatus('');
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            إعادة ضبط التصفية
          </button>
        )}
      </div>

      {/* Upload Asset Form */}
      {showUploadForm && activeTab === 'assets' && (
        <form
          onSubmit={handleUploadAsset}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              رفع ملف تعليمي جديد (كتاب كامل / ملف درس / ملخص / ورقة عمل)
            </h3>
            <button
              type="button"
              onClick={() => setShowUploadForm(false)}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              إغلاق
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">الصف الدراسي</label>
              <select
                value={upGradeId}
                onChange={(e) => {
                  const gid = Number(e.target.value);
                  setUpGradeId(gid);
                  const g = grades.find((x) => x.id === gid);
                  setUpTermId(g?.terms[0]?.id || 0);
                  setUpSubjectId(0);
                  setUpBookId('');
                  setUpUnitId('');
                  setUpLessonId('');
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
                value={upTermId}
                onChange={(e) => {
                  setUpTermId(Number(e.target.value));
                  setUpSubjectId(0);
                  setUpBookId('');
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              >
                {upGradeObj?.terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">المادة الدراسية</label>
              <select
                required
                value={upSelectedSubject?.id || ''}
                onChange={(e) => {
                  setUpSubjectId(Number(e.target.value));
                  setUpBookId('');
                  setUpUnitId('');
                  setUpLessonId('');
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              >
                {upFilteredSubjects.length === 0 ? (
                  <option value="">لا توجد مواد لهذا الصف والفصل — أضف مادة أولاً</option>
                ) : (
                  upFilteredSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">الكتاب (اختياري)</label>
              <select
                value={upBookId}
                onChange={(e) => setUpBookId(e.target.value ? Number(e.target.value) : '')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              >
                <option value="">بدون تحديد كتاب</option>
                {upSubjectBooks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">الوحدة (اختياري)</label>
              <select
                value={upUnitId}
                onChange={(e) => {
                  setUpUnitId(e.target.value ? Number(e.target.value) : '');
                  setUpLessonId('');
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              >
                <option value="">كل الوحدات</option>
                {upSubjectUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">الدرس / الحصة (اختياري)</label>
              <select
                value={upLessonId}
                onChange={(e) => setUpLessonId(e.target.value ? Number(e.target.value) : '')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              >
                <option value="">على مستوى المادة/الكتاب</option>
                {upSubjectLessons.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">نوع الملف التعليمي</label>
              <select
                value={upKind}
                onChange={(e) => setUpKind(e.target.value as MediaAssetKind)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              >
                {Object.entries(ASSET_KIND_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">عنوان الملف</label>
              <input
                type="text"
                value={upTitle}
                onChange={(e) => setUpTitle(e.target.value)}
                placeholder="مثال: كتاب الرياضيات الكامل — الفصل الأول"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">حالة النشر</label>
              <select
                value={upStatus}
                onChange={(e) => setUpStatus(e.target.value as 'draft' | 'published')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              >
                <option value="draft">مسودة (للمراجعة)</option>
                <option value="published">منشور للطلاب</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                اختر الملف (PDF, Word, PowerPoint, صور, ZIP حتى 50 م.ب)
              </label>
              <input
                type="file"
                required
                accept=".pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.txt,.md,.png,.jpg,.jpeg,.webp,.zip"
                onChange={(e) => setUpFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600 file:ml-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-teal-50 file:text-teal-800 hover:file:bg-teal-100"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowUploadForm(false)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={loading || !upSelectedSubject}
              className="px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold disabled:opacity-50"
            >
              رفع وحفظ الملف
            </button>
          </div>
        </form>
      )}

      {/* Replace File Inline Panel */}
      {replacingAsset && (
        <form
          onSubmit={handleReplaceAsset}
          className="bg-[#FEF7E6] border border-amber-200 rounded-2xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold text-amber-950">
              استبدال الملف وإصدار نسخة محدثة: {replacingAsset.title} (الحالي: {replacingAsset.originalFilename} · إصدار {replacingAsset.version})
            </div>
            <button
              type="button"
              onClick={() => setReplacingAsset(null)}
              className="text-xs text-amber-900 underline"
            >
              إلغاء
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
            <input
              type="file"
              required
              accept=".pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.txt,.md,.png,.jpg,.jpeg,.webp,.zip"
              onChange={(e) => setReplaceFile(e.target.files?.[0] || null)}
              className="text-xs text-slate-700"
            />
            <input
              type="text"
              value={replaceNote}
              onChange={(e) => setReplaceNote(e.target.value)}
              placeholder="ملاحظة التحديث (مثال: تصحيح التمرين الرابع)"
              className="px-3 py-2 rounded-xl border border-amber-200 bg-white text-xs"
            />
            <button
              type="submit"
              disabled={loading || !replaceFile}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
            >
              رفع الإصدار الجديد
            </button>
          </div>
        </form>
      )}

      {/* Version History Drawer/Card */}
      {historyAsset && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <History className="w-4 h-4 text-teal-700" />
              <span>سجل إصدارات الملف: {historyAsset.title}</span>
            </div>
            <button
              type="button"
              onClick={() => setHistoryAsset(null)}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              إغلاق
            </button>
          </div>
          {versions.length === 0 ? (
            <p className="text-xs text-slate-500">لا توجد إصدارات سابقة مسجلة.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {versions.map((v) => (
                <div key={v.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-slate-800">
                    <span className="font-bold tabular-nums">إصدار {v.version}</span>
                    <span className="mx-1.5 text-slate-400">·</span>
                    <span>{v.changeNote}</span>
                    {v.previousFilename && (
                      <>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="text-slate-500">{v.previousFilename}</span>
                      </>
                    )}
                  </div>
                  <span className="text-slate-400 tabular-nums">
                    {new Date(v.createdAt).toLocaleString('ar-SA')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 1: ASSETS TABLE */}
      {activeTab === 'assets' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {loading && assets.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">جارٍ تحميل ملفات المكتبة...</div>
          ) : assets.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <FileText className="w-9 h-9 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-800">لا توجد ملفات مطابقة</div>
              <p className="text-xs text-slate-500">
                ارفع كتاباً بصيغة PDF أو ملف درس أو ورقة عمل وحدد الصف والفصل والمادة.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FAFC] text-slate-600">
                    <th className="py-3 px-4 font-semibold">الملف والعنوان</th>
                    <th className="py-3 px-4 font-semibold">التسلسل الدراسي</th>
                    <th className="py-3 px-4 font-semibold">التصنيف والنوع</th>
                    <th className="py-3 px-4 font-semibold">الحجم</th>
                    <th className="py-3 px-4 font-semibold">الإصدار والحالة</th>
                    <th className="py-3 px-4 font-semibold">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {assets.map((asset) => (
                    <tr key={asset.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{asset.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[260px]">
                          {asset.originalFilename}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        <div>
                          {asset.gradeName} · {asset.termNumber === 2 ? 'الترم الثاني' : 'الترم الأول'}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {asset.subjectTitle}
                          {asset.bookTitle ? ` · ${asset.bookTitle}` : ''}
                          {asset.lessonTitle ? ` · ${asset.lessonTitle}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        <div>{ASSET_KIND_LABELS[asset.assetKind] || asset.assetKind}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5 truncate max-w-[160px]" dir="ltr">
                          {asset.mimeType}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular tabular-nums text-slate-700 whitespace-nowrap">
                        {formatFileSizeArabic(asset.sizeBytes)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="text-slate-700 tabular-nums">إصدار {asset.version}</div>
                        <div
                          className={`text-[11px] font-semibold mt-0.5 ${
                            asset.status === 'published' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {asset.status === 'published' ? 'منشور للطلاب' : 'مسودة'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              downloadProtectedAsset(asset.downloadUrl, asset.originalFilename).catch(
                                (err) => setError(err instanceof Error ? err.message : 'تعذر التنزيل')
                              )
                            }
                            aria-label={`تنزيل ${asset.title}`}
                            className="px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold flex items-center gap-1 whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>تنزيل</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleAssetStatus(asset)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold whitespace-nowrap"
                          >
                            {asset.status === 'published' ? 'تحويل لمسودة' : 'نشر'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReplacingAsset(asset);
                              setReplaceFile(null);
                              setReplaceNote('');
                            }}
                            aria-label={`استبدال ${asset.title}`}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                            title="استبدال الملف بإصدار جديد"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenVersions(asset)}
                            aria-label={`إصدارات ${asset.title}`}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                            title="سجل الإصدارات"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteAsset(asset.id)}
                            aria-label={`حذف ${asset.title}`}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: BOOKS */}
      {activeTab === 'books' && (
        <div className="space-y-4">
          {showBookForm && (
            <form
              onSubmit={handleCreateBook}
              className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
            >
              <h3 className="text-sm font-bold text-slate-900">إضافة كتاب دراسي جديد</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={bookGradeId}
                  onChange={(e) => {
                    const gid = Number(e.target.value);
                    setBookGradeId(gid);
                    const g = grades.find((x) => x.id === gid);
                    setBookTermId(g?.terms[0]?.id || 0);
                    setBookSubjectId(0);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  {grades.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <select
                  value={bookTermId}
                  onChange={(e) => {
                    setBookTermId(Number(e.target.value));
                    setBookSubjectId(0);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  {bookGradeObj?.terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <select
                  required
                  value={bookSelectedSubject?.id || ''}
                  onChange={(e) => setBookSubjectId(Number(e.target.value))}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  {bookFilteredSubjects.length === 0 ? (
                    <option value="">لا توجد مواد لهذا الصف والفصل</option>
                  ) : (
                    bookFilteredSubjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  value={bookTitle}
                  onChange={(e) => setBookTitle(e.target.value)}
                  placeholder="اسم الكتاب (مثال: كتاب الطالب — الرياضيات)"
                  className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                />
                <input
                  type="text"
                  value={bookEdition}
                  onChange={(e) => setBookEdition(e.target.value)}
                  placeholder="سنة الطبعة (مثال: 2026)"
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                />
                <select
                  value={bookStatus}
                  onChange={(e) => setBookStatus(e.target.value as 'draft' | 'published')}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  <option value="draft">مسودة</option>
                  <option value="published">منشور للطلاب</option>
                </select>
              </div>
              <input
                type="text"
                value={bookDesc}
                onChange={(e) => setBookDesc(e.target.value)}
                placeholder="وصف مختصر لمحتوى الكتاب"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBookForm(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={loading || !bookSelectedSubject}
                  className="px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold disabled:opacity-50"
                >
                  حفظ الكتاب
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            {books.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <BookOpen className="w-9 h-9 text-slate-300 mx-auto" />
                <div className="text-sm font-bold text-slate-800">لا توجد كتب مسجلة بعد</div>
                <button
                  type="button"
                  onClick={() => setShowBookForm(true)}
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة أول كتاب</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {books.map((book) => (
                  <div
                    key={book.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div>
                      <div className="text-sm font-bold text-slate-900">{book.title}</div>
                      <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        {book.gradeName} · {book.termNumber === 2 ? 'الترم الثاني' : 'الترم الأول'} · {book.subjectTitle}
                        {book.editionYear ? ` · طبعة ${book.editionYear}` : ''} ·{' '}
                        <span className={book.status === 'published' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                          {book.status === 'published' ? 'منشور' : 'مسودة'}
                        </span>
                      </div>
                      {book.fullBookAsset ? (
                        <div className="text-[11px] text-teal-800 mt-1 tabular-nums">
                          ملف الكتاب الكامل: {book.fullBookAsset.originalFilename} (
                          {formatFileSizeArabic(book.fullBookAsset.sizeBytes)})
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-400 mt-1">
                          لم يُرفع ملف PDF كامل لهذا الكتاب بعد
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {book.fullBookAsset ? (
                        <button
                          type="button"
                          onClick={() =>
                            downloadProtectedAsset(
                              book.fullBookAsset!.downloadUrl,
                              book.fullBookAsset!.originalFilename
                            ).catch((err) =>
                              setError(err instanceof Error ? err.message : 'تعذر تنزيل الكتاب')
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>تنزيل الكتاب كاملاً</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('assets');
                            setShowUploadForm(true);
                            setUpGradeId(book.gradeLevelId);
                            setUpTermId(book.academicTermId);
                            setUpSubjectId(book.subjectId);
                            setUpBookId(book.id);
                            setUpKind('full_book');
                            setUpTitle(book.title);
                          }}
                          className="px-3 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-teal-900 text-xs font-semibold"
                        >
                          رفع PDF للكتاب
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggleBookStatus(book)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {book.status === 'published' ? 'تحويل لمسودة' : 'نشر'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBook(book.id)}
                        aria-label={`حذف ${book.title}`}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: EXTERNAL LEARNING RESOURCES */}
      {activeTab === 'resources' && (
        <div className="space-y-4">
          {showResourceForm && (
            <form
              onSubmit={handleCreateResource}
              className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
            >
              <h3 className="text-sm font-bold text-slate-900">
                إضافة مصدر أو رابط تعليمي مساعد (فيديو / شرح / موقع موثوق / نشاط)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={resGradeId}
                  onChange={(e) => {
                    const gid = Number(e.target.value);
                    setResGradeId(gid);
                    const g = grades.find((x) => x.id === gid);
                    setResTermId(g?.terms[0]?.id || 0);
                    setResSubjectId(0);
                    setResUnitId('');
                    setResLessonId('');
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  {grades.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <select
                  value={resTermId}
                  onChange={(e) => {
                    setResTermId(Number(e.target.value));
                    setResSubjectId(0);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  {resGradeObj?.terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <select
                  required
                  value={resSelectedSubject?.id || ''}
                  onChange={(e) => {
                    setResSubjectId(Number(e.target.value));
                    setResUnitId('');
                    setResLessonId('');
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  {resFilteredSubjects.length === 0 ? (
                    <option value="">لا توجد مواد لهذا الصف والفصل</option>
                  ) : (
                    resFilteredSubjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={resUnitId}
                  onChange={(e) => {
                    setResUnitId(e.target.value ? Number(e.target.value) : '');
                    setResLessonId('');
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  <option value="">على مستوى المادة (بدون وحدة محددة)</option>
                  {(resSelectedSubject?.units || []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.title}
                    </option>
                  ))}
                </select>

                <select
                  value={resLessonId}
                  onChange={(e) => setResLessonId(e.target.value ? Number(e.target.value) : '')}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  <option value="">بدون تحديد درس معين</option>
                  {resSubjectLessons.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                    </option>
                  ))}
                </select>

                <select
                  value={resType}
                  onChange={(e) => setResType(e.target.value as LearningResourceType)}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  {Object.entries(RESOURCE_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={resTitle}
                  onChange={(e) => setResTitle(e.target.value)}
                  placeholder="عنوان المصدر (مثال: شرح مرئي لقسمة الكسور)"
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                />
                <input
                  type="url"
                  value={resUrl}
                  onChange={(e) => setResUrl(e.target.value)}
                  placeholder="https://example.com/lesson-video"
                  dir="ltr"
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs text-right"
                />
                <select
                  value={resMediaAssetId}
                  onChange={(e) => setResMediaAssetId(e.target.value ? Number(e.target.value) : '')}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  <option value="">أو اختر ملفاً مرفوعاً من المكتبة (اختياري)</option>
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title} ({a.originalFilename})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-center">
                <input
                  type="text"
                  value={resDesc}
                  onChange={(e) => setResDesc(e.target.value)}
                  placeholder="وصف موجز للمصدر وكيف يساعد الطالب"
                  className="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                />
                <select
                  value={resStatus}
                  onChange={(e) => setResStatus(e.target.value as 'draft' | 'published')}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                >
                  <option value="published">منشور للطلاب</option>
                  <option value="draft">مسودة</option>
                </select>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowResourceForm(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={loading || !resSelectedSubject}
                  className="px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold disabled:opacity-50"
                >
                  حفظ المصدر المساعد
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            {resources.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Link2 className="w-9 h-9 text-slate-300 mx-auto" />
                <div className="text-sm font-bold text-slate-800">لا توجد مصادر مساعدة بعد</div>
                <p className="text-xs text-slate-500">
                  أضف روابط فيديوهات تعليمية أو مواقع موثوقة أو أوراق عمل مرتبطة بالدروس.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {resources.map((r) => (
                  <div
                    key={r.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-slate-900">{r.title}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {RESOURCE_TYPE_LABELS[r.resourceType] || r.resourceType} ·{' '}
                        <span className={r.status === 'published' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                          {r.status === 'published' ? 'منشور' : 'مسودة'}
                        </span>
                        {r.description ? ` · ${r.description}` : ''}
                      </div>
                      {r.externalUrl && (
                        <div className="text-[11px] text-teal-800 mt-0.5 truncate" dir="ltr">
                          {r.externalUrl}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {r.externalUrl && (
                        <a
                          href={r.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-800 flex items-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>فتح الرابط</span>
                        </a>
                      )}
                      {r.downloadUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            downloadProtectedAsset(r.downloadUrl!, r.linkedFilename || r.title)
                          }
                          className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>تنزيل</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggleResourceStatus(r)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {r.status === 'published' ? 'إخفاء' : 'نشر'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteResource(r.id)}
                        aria-label={`حذف ${r.title}`}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
