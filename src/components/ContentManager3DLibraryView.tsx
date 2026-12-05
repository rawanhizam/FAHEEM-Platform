import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Box,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Eye,
  EyeOff,
  Globe2,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  Library3dMetaPayload,
  Manage3dLibraryPayload,
  Model3dItem,
} from '../types';
import { Interactive3DModelViewer } from './Interactive3DModelViewer';

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ContentManager3DLibraryView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'all' | 'pending_review' | 'upload'>('all');
  const [meta, setMeta] = useState<Library3dMetaPayload | null>(null);
  const [payload, setPayload] = useState<Manage3dLibraryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  // Preview in real 3D
  const [previewModel, setPreviewModel] = useState<Model3dItem | null>(null);

  // Feedback banner
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Review modal state
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [reviewBusyId, setReviewBusyId] = useState<number | null>(null);

  // Upload state
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadPreviewBuffer, setUploadPreviewBuffer] = useState<ArrayBuffer | null>(null);
  const [upTitleAr, setUpTitleAr] = useState('');
  const [upTitleEn, setUpTitleEn] = useState('');
  const [upDescAr, setUpDescAr] = useState('');
  const [upSummaryAr, setUpSummaryAr] = useState('');
  const [upCategory, setUpCategory] = useState('biology');
  const [upModelType, setUpModelType] = useState('other');
  const [upGradeId, setUpGradeId] = useState('');
  const [upSubjectId, setUpSubjectId] = useState('');
  const [upLinkedLessonIds, setUpLinkedLessonIds] = useState<number[]>([]);
  const [upKeywords, setUpKeywords] = useState('');
  const [upPublishNow, setUpPublishNow] = useState(true);
  const [uploading, setUploading] = useState(false);

  // Edit modal state
  const [editingModel, setEditingModel] = useState<Model3dItem | null>(null);
  const [edTitleAr, setEdTitleAr] = useState('');
  const [edDescAr, setEdDescAr] = useState('');
  const [edCategory, setEdCategory] = useState('');
  const [edModelType, setEdModelType] = useState('');
  const [edSubjectId, setEdSubjectId] = useState('');
  const [edLinkedLessonIds, setEdLinkedLessonIds] = useState<number[]>([]);
  const [edKeywords, setEdKeywords] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const loadMeta = useCallback(async () => {
    try {
      const m = await apiFetch<Library3dMetaPayload>('/api/library-3d/meta');
      setMeta(m);
    } catch {
      // ignore
    }
  }, []);

  const loadManage = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('tab', activeTab === 'pending_review' ? 'pending_review' : 'all');
      if (q.trim()) params.set('q', q.trim());
      if (categoryFilter) params.set('category', categoryFilter);
      const data = await apiFetch<Manage3dLibraryPayload>(
        `/api/library-3d/manage?${params.toString()}`
      );
      setPayload(data);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحميل بيانات المكتبة ثلاثية الأبعاد.',
      });
    } finally {
      setLoading(false);
    }
  }, [activeTab, q, categoryFilter]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    if (activeTab !== 'upload') {
      const t = window.setTimeout(() => loadManage(), 150);
      return () => window.clearTimeout(t);
    }
  }, [activeTab, loadManage]);

  const handleFileSelected = async (file: File | null) => {
    setUploadFile(file);
    setUploadPreviewBuffer(null);
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      setUploadPreviewBuffer(buf);
      if (!upTitleAr) {
        setUpTitleAr(file.name.replace(/\.(glb|gltf)$/i, '').replace(/[_-]+/g, ' '));
      }
    } catch {
      setUploadPreviewBuffer(null);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      setBanner({ type: 'err', text: 'يرجى اختيار ملف GLB أو GLTF أولاً.' });
      return;
    }
    setUploading(true);
    setBanner(null);
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('titleAr', upTitleAr.trim());
      fd.append('titleEn', upTitleEn.trim());
      fd.append('descriptionAr', upDescAr.trim());
      fd.append('scientificSummaryAr', upSummaryAr.trim());
      fd.append('scientificCategory', upCategory);
      fd.append('modelType', upModelType);
      if (upGradeId) fd.append('gradeLevelId', upGradeId);
      if (upSubjectId) fd.append('subjectId', upSubjectId);
      if (upLinkedLessonIds.length > 0) {
        fd.append('linkedLessonIds', JSON.stringify(upLinkedLessonIds));
      }
      if (upKeywords.trim()) fd.append('keywords', upKeywords.trim());
      fd.append('publishNow', String(upPublishNow));

      const res = await apiFetch<{ model: Model3dItem; message: string }>(
        '/api/library-3d/manage/upload',
        { method: 'POST', body: fd }
      );

      setBanner({ type: 'ok', text: res.message });
      setUploadFile(null);
      setUploadPreviewBuffer(null);
      setUpTitleAr('');
      setUpTitleEn('');
      setUpDescAr('');
      setUpSummaryAr('');
      setUpLinkedLessonIds([]);
      setUpKeywords('');
      setPreviewModel(res.model);
      setActiveTab('all');
      await loadManage();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل رفع النموذج ثلاثي الأبعاد.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleTogglePublish = async (model: Model3dItem) => {
    setBanner(null);
    try {
      await apiFetch(`/api/library-3d/manage/${model.id}/publish`, {
        method: 'POST',
        body: JSON.stringify({ isPublished: !model.isPublished }),
      });
      setBanner({
        type: 'ok',
        text: !model.isPublished
          ? `تم نشر «${model.titleAr}» في المكتبة العامة.`
          : `تم إلغاء نشر «${model.titleAr}» مؤقتاً.`,
      });
      await loadManage();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تغيير حالة النشر.',
      });
    }
  };

  const handleReviewDecision = async (id: number, decision: 'approve' | 'reject') => {
    if (decision === 'reject' && rejectReason.trim().length < 3) {
      setBanner({ type: 'err', text: 'يرجى كتابة سبب واضح لرفض طلب الطالب.' });
      return;
    }
    setReviewBusyId(id);
    setBanner(null);
    try {
      const res = await apiFetch<{ message: string }>(`/api/library-3d/manage/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reviewNote: decision === 'reject' ? rejectReason.trim() : 'تم الاعتماد العلمي والنشر.',
        }),
      });
      setRejectingId(null);
      setRejectReason('');
      setBanner({ type: 'ok', text: res.message });
      await loadManage();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر إتمام قرار المراجعة.',
      });
    } finally {
      setReviewBusyId(null);
    }
  };

  const handleDeleteModel = async (model: Model3dItem) => {
    setBanner(null);
    try {
      await apiFetch(`/api/library-3d/models/${model.id}`, { method: 'DELETE' });
      if (previewModel?.id === model.id) setPreviewModel(null);
      setBanner({ type: 'ok', text: `تم حذف النموذج «${model.titleAr}» بنجاح.` });
      await loadManage();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حذف النموذج.',
      });
    }
  };

  const openEditModal = (model: Model3dItem) => {
    setEditingModel(model);
    setEdTitleAr(model.titleAr);
    setEdDescAr(model.descriptionAr);
    setEdCategory(model.scientificCategory);
    setEdModelType(model.modelType);
    setEdSubjectId(model.subjectId ? String(model.subjectId) : '');
    setEdLinkedLessonIds(model.linkedLessonIds || []);
    setEdKeywords((model.keywords || []).join('، '));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingModel) return;
    setSavingEdit(true);
    setBanner(null);
    try {
      await apiFetch(`/api/library-3d/models/${editingModel.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          titleAr: edTitleAr.trim(),
          descriptionAr: edDescAr.trim(),
          scientificCategory: edCategory,
          modelType: edModelType,
          subjectId: edSubjectId ? Number(edSubjectId) : null,
          lessonId: edLinkedLessonIds[0] ?? null,
          linkedLessonIds: edLinkedLessonIds,
          keywords: edKeywords,
        }),
      });
      setEditingModel(null);
      setBanner({ type: 'ok', text: 'تم تحديث بيانات النموذج وروابط الدروس بنجاح.' });
      await loadManage();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ التعديلات.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const toggleLessonSelection = (list: number[], setList: (v: number[]) => void, id: number) => {
    if (list.includes(id)) setList(list.filter((x) => x !== id));
    else setList([...list, id]);
  };

  const stats = payload?.stats;
  const models = payload?.models || [];

  return (
    <div dir="rtl" className="mx-auto max-w-7xl space-y-6 pb-10">
      {/* Header & KPIs */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="flex items-center gap-2 text-teal-600 dark:text-teal-400">
              <Box className="h-5 w-5" />
              <span className="text-xs font-bold">إدارة المكتبة التعليمية ثلاثية الأبعاد</span>
            </div>
            <h1 className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
              لوحة مدير المحتوى لنماذج 3D ومراجعة مساهمات الطلاب
            </h1>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              رفع ملفات GLB/GLTF المعتمدة، ربطها بالمواد والوحدات والدروس، معاينتها ثلاثياً قبل
              النشر، ومراجعة نماذج الطلاب المرسلة للاعتماد.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                activeTab === 'all'
                  ? 'bg-teal-600 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              <Globe2 className="h-4 w-4" />
              <span>جميع النماذج ({stats?.totalPublic ?? 0})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pending_review')}
              data-testid="cm-3d-pending-tab"
              className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                activeTab === 'pending_review'
                  ? 'bg-amber-600 text-white'
                  : 'border border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
              }`}
            >
              <ClipboardCheck className="h-4 w-4" />
              <span>طلبات مراجعة الطلاب ({stats?.pendingReview ?? 0})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('upload')}
              data-testid="cm-3d-upload-tab"
              className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                activeTab === 'upload'
                  ? 'bg-indigo-600 text-white'
                  : 'border border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300'
              }`}
            >
              <Plus className="h-4 w-4" />
              <span>رفع نموذج 3D جديد</span>
            </button>
          </div>
        </div>

        {stats && (
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 dark:border-slate-800 sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
              <p className="text-[11px] text-slate-500">إجمالي النماذج العامة</p>
              <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
                {stats.totalPublic}
              </p>
            </div>
            <div className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-950/30">
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400">المنشورة للطلاب</p>
              <p className="mt-1 text-xl font-extrabold text-emerald-800 dark:text-emerald-300">
                {stats.publishedPublic}
              </p>
            </div>
            <div className="rounded-xl bg-amber-50 p-3 dark:bg-amber-950/30">
              <p className="text-[11px] text-amber-700 dark:text-amber-400">بانتظار المراجعة</p>
              <p className="mt-1 text-xl font-extrabold text-amber-800 dark:text-amber-300">
                {stats.pendingReview}
              </p>
            </div>
            <div className="rounded-xl bg-indigo-50 p-3 dark:bg-indigo-950/30">
              <p className="text-[11px] text-indigo-700 dark:text-indigo-400">نماذج طلاب معتمدة</p>
              <p className="mt-1 text-xl font-extrabold text-indigo-800 dark:text-indigo-300">
                {stats.aiApprovedCount}
              </p>
            </div>
          </div>
        )}
      </section>

      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${
            banner.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button type="button" onClick={() => setBanner(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Real-time 3D Preview Panel */}
      {previewModel && (
        <Interactive3DModelViewer
          titleAr={previewModel.titleAr}
          titleEn={previewModel.titleEn}
          descriptionAr={previewModel.descriptionAr}
          scientificSummaryAr={previewModel.scientificSummaryAr}
          fileUrl={previewModel.fileUrl}
          fileFormat={previewModel.fileFormat}
          originalFilename={previewModel.originalFilename}
          parts={previewModel.parts}
          onClose={() => setPreviewModel(null)}
        />
      )}

      {/* TAB: UPLOAD NEW .GLB / .GLTF */}
      {activeTab === 'upload' && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleUploadSubmit}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-7"
          >
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
              <Upload className="h-5 w-5 text-indigo-600" />
              <span>رفع نموذج ثلاثي الأبعاد معتمد (GLB / GLTF)</span>
            </h2>

            <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-4 text-center dark:border-slate-700 dark:bg-slate-800/50">
              <input
                type="file"
                accept=".glb,.gltf"
                id="upload-3d-file-input"
                onChange={(e) => handleFileSelected(e.target.files?.[0] || null)}
                className="block w-full cursor-pointer text-xs text-slate-600 file:ml-3 file:rounded-lg file:border-0 file:bg-indigo-600 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-indigo-700"
              />
              <p className="mt-2 text-[11px] text-slate-500">
                الصيغ المقبولة: .glb و .gltf مضمّن فقط (بحد أقصى 15 ميجابايت). يتم فحص الترويسة
                والهندسة الثنائية تلقائياً ورفض الملفات التالفة.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  العنوان العربي *
                </label>
                <input
                  type="text"
                  required
                  value={upTitleAr}
                  onChange={(e) => setUpTitleAr(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  العنوان الإنجليزي (اختياري)
                </label>
                <input
                  type="text"
                  value={upTitleEn}
                  onChange={(e) => setUpTitleEn(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                الوصف التعليمي *
              </label>
              <textarea
                rows={2}
                required
                value={upDescAr}
                onChange={(e) => setUpDescAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  التصنيف العلمي *
                </label>
                <select
                  value={upCategory}
                  onChange={(e) => setUpCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {(meta?.categories || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.labelAr}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  نوع النموذج
                </label>
                <select
                  value={upModelType}
                  onChange={(e) => setUpModelType(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {(meta?.modelTypes || []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.labelAr}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  الصف الدراسي
                </label>
                <select
                  value={upGradeId}
                  onChange={(e) => setUpGradeId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">عام لجميع الصفوف</option>
                  {(meta?.gradeLevels || []).map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  المادة الدراسية
                </label>
                <select
                  value={upSubjectId}
                  onChange={(e) => setUpSubjectId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">بدون تحديد مادة</option>
                  {(meta?.subjects || []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                الكلمات المفتاحية (مفصولة بفاصلة)
              </label>
              <input
                type="text"
                value={upKeywords}
                onChange={(e) => setUpKeywords(e.target.value)}
                placeholder="مثال: خلية، نواة، أحياء، بناء ضوئي"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                ربط النموذج بدروس محددة ({upLinkedLessonIds.length} محدد)
              </label>
              <div className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800">
                {(meta?.lessons || [])
                  .filter((l) => !upSubjectId || String(l.subjectId) === upSubjectId)
                  .slice(0, 40)
                  .map((l) => (
                    <label
                      key={l.id}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-white dark:hover:bg-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={upLinkedLessonIds.includes(l.id)}
                        onChange={() =>
                          toggleLessonSelection(upLinkedLessonIds, setUpLinkedLessonIds, l.id)
                        }
                        className="accent-teal-600"
                      />
                      <span className="truncate text-slate-800 dark:text-slate-200">{l.title}</span>
                    </label>
                  ))}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={upPublishNow}
                onChange={(e) => setUpPublishNow(e.target.checked)}
                className="accent-teal-600"
              />
              <span>نشر النموذج مباشرة في المكتبة العامة للطلاب</span>
            </label>

            <button
              type="submit"
              disabled={uploading || !uploadFile}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-3 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {uploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>جاري التحقق من سلامة الملف والرفع...</span>
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" />
                  <span>اعتماد ورفع النموذج ثلاثي الأبعاد</span>
                </>
              )}
            </button>
          </form>

          {/* Live Pre-Upload 3D Preview */}
          <div className="space-y-3 lg:col-span-5">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              معاينة ثلاثية الأبعاد قبل الرفع والنشر
            </h3>
            {uploadPreviewBuffer ? (
              <Interactive3DModelViewer
                titleAr={upTitleAr || uploadFile?.name || 'معاينة النموذج'}
                localFileBuffer={uploadPreviewBuffer}
                fileFormat={uploadFile?.name.toLowerCase().endsWith('.gltf') ? 'gltf' : 'glb'}
                heightClass="h-[420px]"
                compact
              />
            ) : (
              <div className="flex h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center dark:border-slate-700 dark:bg-slate-900">
                <Box className="h-10 w-10 text-slate-400" />
                <p className="mt-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                  اختر ملف GLB أو GLTF لمعاينته هنا ثلاثياً قبل الحفظ
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      {/* TABS: ALL MODELS & STUDENT REVIEW QUEUE */}
      {activeTab !== 'upload' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="ابحث في النماذج..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-3 pr-9 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="">كل التصنيفات العلمية</option>
              {(meta?.categories || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.labelAr}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-14">
              <Loader2 className="h-7 w-7 animate-spin text-teal-600" />
            </div>
          ) : models.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
              <ClipboardCheck className="mx-auto h-10 w-10 text-slate-400" />
              <p className="mt-2 text-sm font-bold text-slate-700 dark:text-slate-300">
                {activeTab === 'pending_review'
                  ? 'لا توجد طلبات مراجعة معلّقة من الطلاب حالياً'
                  : 'لا توجد نماذج مطابقة للبحث'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {models.map((model) => (
                <article
                  key={model.id}
                  data-testid={`cm-3d-row-${model.id}`}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                        <span className="rounded-md bg-teal-50 px-2 py-0.5 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300">
                          {model.scientificCategoryLabelAr}
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {model.fileFormat.toUpperCase()} · {formatBytes(model.sizeBytes)} ·{' '}
                          {model.meshCount} مجسمات
                        </span>
                        {model.reviewStatus === 'pending_review' ? (
                          <span className="rounded-md bg-amber-100 px-2 py-0.5 text-amber-800">
                            طلب مراجعة طالب
                          </span>
                        ) : model.isPublished ? (
                          <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-emerald-800">
                            منشور في المكتبة العامة
                          </span>
                        ) : (
                          <span className="rounded-md bg-slate-200 px-2 py-0.5 text-slate-700">
                            غير منشور
                          </span>
                        )}
                      </div>

                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                        {model.titleAr}
                      </h3>
                      <p className="max-w-3xl text-xs text-slate-600 dark:text-slate-400">
                        {model.descriptionAr}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                        {model.ownerDisplayName && (
                          <span>المالك/المساهم: {model.ownerDisplayName}</span>
                        )}
                        {model.linkedLessons.length > 0 && (
                          <span className="text-teal-700 dark:text-teal-400">
                            دروس مرتبطة: {model.linkedLessons.map((l) => l.lessonTitle).join('، ')}
                          </span>
                        )}
                        {model.aiPrompt && (
                          <span className="max-w-md truncate">
                            طلب التوليد: «{model.aiPrompt}»
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPreviewModel(model)}
                        className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      >
                        <Box className="h-3.5 w-3.5 text-teal-600" />
                        <span>معاينة 3D</span>
                      </button>

                      {model.reviewStatus === 'pending_review' ? (
                        <>
                          <button
                            type="button"
                            disabled={reviewBusyId === model.id}
                            onClick={() => handleReviewDecision(model.id, 'approve')}
                            data-testid={`cm-approve-3d-${model.id}`}
                            className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>اعتماد ونشر</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingId(rejectingId === model.id ? null : model.id);
                              setRejectReason('');
                            }}
                            className="flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>رفض</span>
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleTogglePublish(model)}
                            className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                          >
                            {model.isPublished ? (
                              <>
                                <EyeOff className="h-3.5 w-3.5" />
                                <span>إلغاء النشر</span>
                              </>
                            ) : (
                              <>
                                <Eye className="h-3.5 w-3.5 text-emerald-600" />
                                <span>نشر</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(model)}
                            className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                            title="تعديل والربط بالدروس"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteModel(model)}
                            className="rounded-xl border border-rose-200 p-2 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                            title="حذف"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Rejection Reason Form */}
                  {rejectingId === model.id && (
                    <div className="mt-3 flex flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="اكتب سبب الرفض أو التعديلات العلمية المطلوبة ليراها الطالب..."
                        className="flex-1 rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                      <button
                        type="button"
                        disabled={reviewBusyId === model.id}
                        onClick={() => handleReviewDecision(model.id, 'reject')}
                        className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
                      >
                        تأكيد الرفض
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Edit Metadata & Lesson Links Modal */}
      {editingModel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <form
            onSubmit={handleSaveEdit}
            className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                تعديل بيانات النموذج وربطه بالمناهج
              </h3>
              <button type="button" onClick={() => setEditingModel(null)}>
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold">العنوان العربي</label>
              <input
                type="text"
                required
                value={edTitleAr}
                onChange={(e) => setEdTitleAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold">الوصف العلمي</label>
              <textarea
                rows={3}
                value={edDescAr}
                onChange={(e) => setEdDescAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-bold">التصنيف</label>
                <select
                  value={edCategory}
                  onChange={(e) => setEdCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {(meta?.categories || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.labelAr}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">النوع</label>
                <select
                  value={edModelType}
                  onChange={(e) => setEdModelType(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {(meta?.modelTypes || []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.labelAr}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">المادة</label>
                <select
                  value={edSubjectId}
                  onChange={(e) => setEdSubjectId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">بدون</option>
                  {(meta?.subjects || []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold">الكلمات المفتاحية</label>
              <input
                type="text"
                value={edKeywords}
                onChange={(e) => setEdKeywords(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold">
                الدروس المرتبطة ({edLinkedLessonIds.length} محدد)
              </label>
              <div className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800">
                {(meta?.lessons || []).slice(0, 50).map((l) => (
                  <label
                    key={l.id}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={edLinkedLessonIds.includes(l.id)}
                      onChange={() =>
                        toggleLessonSelection(edLinkedLessonIds, setEdLinkedLessonIds, l.id)
                      }
                      className="accent-teal-600"
                    />
                    <span className="truncate">{l.title}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingModel(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="rounded-xl bg-teal-600 px-5 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {savingEdit ? 'جاري الحفظ...' : 'حفظ التغييرات'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
