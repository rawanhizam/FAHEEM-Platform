import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Box,
  CheckCircle2,
  Clock,
  Edit3,
  FolderHeart,
  Globe2,
  Layers,
  Loader2,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Library3dMetaPayload, Model3dItem } from '../types';
import { Interactive3DModelViewer } from './Interactive3DModelViewer';

interface Library3DViewProps {
  initialTab?: 'public' | 'personal' | 'generate';
  prefillPrompt?: string | null;
  prefillLessonId?: number | null;
  prefillSubjectId?: number | null;
  onConsumePrefill?: () => void;
}

const EXAMPLE_PROMPTS = [
  'أنشئ نموذجًا ثلاثي الأبعاد لخلية نباتية يوضح النواة والجدار الخلوي والبلاستيدات الخضراء والفجوة المركزية مع تسميات لكل مكون',
  'أنشئ نموذجًا ثلاثي الأبعاد لجزيء ثاني أكسيد الكربون CO2 يوضح ذرة الكربون المركزية وذرتي الأكسجين والروابط التساهمية المزدوجة',
  'أنشئ نموذجًا ثلاثي الأبعاد لبرج رافعة وبكرة ميكانيكية بسيطة يوضح الحبل والبكرة والثقل وقوة الشد',
  'أنشئ نموذجًا ثلاثي الأبعاد لتركيب الزهرة النباتية يوضح البتلات والسبلات والأسدية والمدقة مع شرح لكل جزء',
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getReviewStatusBadge(model: Model3dItem): { label: string; className: string } {
  if (model.libraryScope === 'public' && model.isPublished) {
    return {
      label: 'معتمد ومنشور في المكتبة العامة',
      className: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    };
  }
  if (model.reviewStatus === 'pending_review') {
    return {
      label: 'قيد مراجعة مدير المحتوى',
      className: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    };
  }
  if (model.reviewStatus === 'rejected') {
    return {
      label: 'بحاجة لتعديل قبل النشر',
      className: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
    };
  }
  return {
    label: 'محفوظ في مكتبتك الخاصة',
    className: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  };
}

export const Library3DView: React.FC<Library3DViewProps> = ({
  initialTab = 'public',
  prefillPrompt,
  prefillLessonId,
  prefillSubjectId,
  onConsumePrefill,
}) => {
  const [activeTab, setActiveTab] = useState<'public' | 'personal' | 'generate'>(initialTab);
  const [meta, setMeta] = useState<Library3dMetaPayload | null>(null);

  // Public library state
  const [publicModels, setPublicModels] = useState<Model3dItem[]>([]);
  const [recommendedModels, setRecommendedModels] = useState<Model3dItem[]>([]);
  const [loadingPublic, setLoadingPublic] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [selectedModelType, setSelectedModelType] = useState('');

  // Personal library state
  const [personalModels, setPersonalModels] = useState<Model3dItem[]>([]);
  const [loadingPersonal, setLoadingPersonal] = useState(true);

  // Active 3D viewer state
  const [activeModel, setActiveModel] = useState<Model3dItem | null>(null);

  // AI Generation state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLessonId, setAiLessonId] = useState<string>('');
  const [aiSubjectId, setAiSubjectId] = useState<string>('');
  const [aiCategory, setAiCategory] = useState<string>('');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [genSuccess, setGenSuccess] = useState<{
    message: string;
    duplicateNoticeAr: string | null;
    summary: { meshCount: number; vertexCount: number; sizeBytes: number; partsCount: number };
  } | null>(null);

  // Edit & Delete personal model state
  const [editingModel, setEditingModel] = useState<Model3dItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editLessonId, setEditLessonId] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Handle prefill from Lesson View ("اطلب توليد نموذج 3D لهذا الدرس")
  useEffect(() => {
    if (prefillPrompt || prefillLessonId || prefillSubjectId) {
      setActiveTab('generate');
      if (prefillPrompt) setAiPrompt(prefillPrompt);
      if (prefillLessonId) setAiLessonId(String(prefillLessonId));
      if (prefillSubjectId) setAiSubjectId(String(prefillSubjectId));
      onConsumePrefill?.();
    }
  }, [prefillPrompt, prefillLessonId, prefillSubjectId, onConsumePrefill]);

  const loadMeta = useCallback(async () => {
    try {
      const data = await apiFetch<Library3dMetaPayload>('/api/library-3d/meta');
      setMeta(data);
    } catch {
      // Non-fatal
    }
  }, []);

  const loadPublic = useCallback(async () => {
    setLoadingPublic(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (selectedCategory) params.set('category', selectedCategory);
      if (selectedSubjectId) params.set('subjectId', selectedSubjectId);
      if (selectedModelType) params.set('modelType', selectedModelType);
      const qs = params.toString();
      const data = await apiFetch<{
        models: Model3dItem[];
        recommendedModels: Model3dItem[];
      }>(`/api/library-3d/public${qs ? `?${qs}` : ''}`);
      setPublicModels(data.models || []);
      setRecommendedModels(data.recommendedModels || []);
    } catch {
      setPublicModels([]);
    } finally {
      setLoadingPublic(false);
    }
  }, [searchQuery, selectedCategory, selectedSubjectId, selectedModelType]);

  const loadPersonal = useCallback(async () => {
    setLoadingPersonal(true);
    try {
      const data = await apiFetch<{ models: Model3dItem[] }>('/api/library-3d/personal');
      setPersonalModels(data.models || []);
    } catch {
      setPersonalModels([]);
    } finally {
      setLoadingPersonal(false);
    }
  }, []);

  useEffect(() => {
    loadMeta();
    loadPersonal();
  }, [loadMeta, loadPersonal]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      loadPublic();
    }, 180);
    return () => window.clearTimeout(t);
  }, [loadPublic]);

  const handleGenerateAiModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (aiPrompt.trim().length < 4) {
      setGenError('يرجى كتابة وصف واضح للنموذج ثلاثي الأبعاد المطلوب.');
      return;
    }
    setGenerating(true);
    setGenError(null);
    setGenSuccess(null);
    try {
      const res = await apiFetch<{
        model: Model3dItem;
        duplicateNoticeAr: string | null;
        message: string;
        validationSummary: {
          meshCount: number;
          vertexCount: number;
          sizeBytes: number;
          partsCount: number;
        };
      }>('/api/library-3d/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: aiPrompt.trim(),
          lessonId: aiLessonId ? Number(aiLessonId) : null,
          subjectId: aiSubjectId ? Number(aiSubjectId) : null,
          scientificCategory: aiCategory || null,
        }),
      });

      setGenSuccess({
        message: res.message,
        duplicateNoticeAr: res.duplicateNoticeAr,
        summary: res.validationSummary,
      });
      setActiveModel(res.model);
      await loadPersonal();
    } catch (err) {
      setGenError(
        err instanceof Error
          ? err.message
          : 'تعذر توليد النموذج ثلاثي الأبعاد. لم يتم حفظ أي نموذج غير مكتمل.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const openEditModal = (model: Model3dItem) => {
    setEditingModel(model);
    setEditTitle(model.titleAr);
    setEditDesc(model.descriptionAr);
    setEditCategory(model.scientificCategory);
    setEditLessonId(model.lessonId ? String(model.lessonId) : '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingModel) return;
    setSavingEdit(true);
    setActionFeedback(null);
    try {
      const res = await apiFetch<{ model: Model3dItem }>(
        `/api/library-3d/models/${editingModel.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            titleAr: editTitle.trim(),
            descriptionAr: editDesc.trim(),
            scientificCategory: editCategory,
            lessonId: editLessonId ? Number(editLessonId) : null,
            linkedLessonIds: editLessonId ? [Number(editLessonId)] : [],
          }),
        }
      );
      setEditingModel(null);
      if (activeModel?.id === res.model.id) setActiveModel(res.model);
      setActionFeedback({ type: 'ok', text: 'تم تحديث بيانات النموذج في مكتبتك الخاصة.' });
      await loadPersonal();
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ التعديلات.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeletePersonal = async (id: number) => {
    setActionFeedback(null);
    try {
      await apiFetch(`/api/library-3d/models/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      if (activeModel?.id === id) setActiveModel(null);
      setActionFeedback({ type: 'ok', text: 'تم حذف النموذج من مكتبتك الخاصة بنجاح.' });
      await loadPersonal();
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حذف النموذج.',
      });
    }
  };

  const handleSubmitForReview = async (id: number) => {
    setActionFeedback(null);
    try {
      const res = await apiFetch<{ model: Model3dItem; message: string }>(
        `/api/library-3d/models/${id}/submit-review`,
        { method: 'POST' }
      );
      if (activeModel?.id === id) setActiveModel(res.model);
      setActionFeedback({ type: 'ok', text: res.message });
      await loadPersonal();
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر إرسال النموذج للمراجعة.',
      });
    }
  };

  const filteredLessonsForAi = useMemo(() => {
    if (!meta?.lessons) return [];
    if (!aiSubjectId) return meta.lessons;
    return meta.lessons.filter((l) => String(l.subjectId) === aiSubjectId);
  }, [meta, aiSubjectId]);

  return (
    <div dir="rtl" className="mx-auto max-w-7xl space-y-6 pb-10">
      {/* Header Banner */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-teal-600 dark:text-teal-400">
              <Box className="h-5 w-5" />
              <span className="text-xs font-bold">المكتبة التعليمية الذكية ثلاثية الأبعاد</span>
            </div>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white sm:text-2xl">
              استكشف العلوم والمناهج في بيئة ثلاثية الأبعاد تفاعلية
            </h1>
            <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-400">
              تصفح النماذج العلمية المعتمدة والمرتبطة بدروسك، أو اطلب من الذكاء الاصطناعي توليد نموذج
              ثلاثي الأبعاد جديد وحفظه في مكتبتك الخاصة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('public')}
              data-testid="tab-3d-public"
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                activeTab === 'public'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              <Globe2 className="h-4 w-4" />
              <span>المكتبة العامة ({publicModels.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('personal')}
              data-testid="tab-3d-personal"
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                activeTab === 'personal'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              <FolderHeart className="h-4 w-4" />
              <span>مكتبتي الخاصة ({personalModels.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('generate')}
              data-testid="tab-3d-generate"
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                activeTab === 'generate'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300'
              }`}
            >
              <Sparkles className="h-4 w-4" />
              <span>توليد نموذج 3D بالذكاء الاصطناعي</span>
            </button>
          </div>
        </div>
      </section>

      {actionFeedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${
            actionFeedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
              : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
          }`}
        >
          <span>{actionFeedback.text}</span>
          <button type="button" onClick={() => setActionFeedback(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Active Interactive 3D Viewer Stage */}
      {activeModel && (
        <section className="space-y-3" data-testid="active-3d-viewer-section">
          <Interactive3DModelViewer
            titleAr={activeModel.titleAr}
            titleEn={activeModel.titleEn}
            descriptionAr={activeModel.descriptionAr}
            scientificSummaryAr={activeModel.scientificSummaryAr}
            fileUrl={activeModel.fileUrl}
            fileFormat={activeModel.fileFormat}
            originalFilename={activeModel.originalFilename}
            parts={activeModel.parts}
            meshCount={activeModel.meshCount}
            vertexCount={activeModel.vertexCount}
            onClose={() => setActiveModel(null)}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
              <span>
                التصنيف: <strong className="text-slate-900 dark:text-white">{activeModel.scientificCategoryLabelAr}</strong>
              </span>
              <span>·</span>
              <span>
                النوع: <strong className="text-slate-900 dark:text-white">{activeModel.modelTypeLabelAr}</strong>
              </span>
              <span>·</span>
              <span>
                الملف: <strong className="text-slate-900 dark:text-white">{activeModel.fileFormat.toUpperCase()} ({formatBytes(activeModel.sizeBytes)})</strong>
              </span>
              {activeModel.linkedLessons.length > 0 && (
                <>
                  <span>·</span>
                  <span>
                    مرتبط بدرس:{' '}
                    <strong className="text-teal-700 dark:text-teal-400">
                      {activeModel.linkedLessons.map((l) => l.lessonTitle).join('، ')}
                    </strong>
                  </span>
                </>
              )}
            </div>
            {activeModel.libraryScope === 'personal' &&
              (activeModel.reviewStatus === 'draft' || activeModel.reviewStatus === 'rejected') && (
                <button
                  type="button"
                  onClick={() => handleSubmitForReview(activeModel.id)}
                  className="flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 font-bold text-white transition hover:bg-teal-700"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>إرسال للمراجعة والنشر في المكتبة العامة</span>
                </button>
              )}
          </div>
        </section>
      )}

      {/* TAB 1: PUBLIC EDUCATIONAL LIBRARY */}
      {activeTab === 'public' && (
        <section className="space-y-5">
          {/* Search & Discovery Filter Bar */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 md:grid-cols-12">
            <div className="relative md:col-span-5">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث باسم النموذج، العضو، المفهوم العلمي، أو الدرس..."
                data-testid="search-3d-public-input"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-3 pr-10 text-sm text-slate-900 focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white md:col-span-3"
            >
              <option value="">كل المجالات العلمية</option>
              {(meta?.categories || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.labelAr}
                </option>
              ))}
            </select>

            <select
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white md:col-span-2"
            >
              <option value="">كل المواد</option>
              {(meta?.subjects || []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>

            <select
              value={selectedModelType}
              onChange={(e) => setSelectedModelType(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white md:col-span-2"
            >
              <option value="">كل الأنواع</option>
              {(meta?.modelTypes || []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.labelAr}
                </option>
              ))}
            </select>
          </div>

          {/* Recommended for current student grade (only when genuine matches exist) */}
          {!searchQuery && !selectedCategory && recommendedModels.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                مقترح لصفك الدراسي الحالي
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {recommendedModels.map((model) => (
                  <button
                    key={`rec-${model.id}`}
                    type="button"
                    onClick={() => setActiveModel(model)}
                    className="flex flex-col justify-between rounded-xl border border-teal-200 bg-teal-50/50 p-3.5 text-right transition hover:border-teal-400 hover:shadow-sm dark:border-teal-900 dark:bg-teal-950/30"
                  >
                    <div>
                      <span className="text-[11px] font-bold text-teal-700 dark:text-teal-400">
                        {model.scientificCategoryLabelAr}
                      </span>
                      <h3 className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                        {model.titleAr}
                      </h3>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                      <span>{model.parts.length} مكونات</span>
                      <span className="font-bold text-teal-700 dark:text-teal-400">فتح ثلاثي الأبعاد ←</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Public Models Grid */}
          {loadingPublic ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-7 w-7 animate-spin text-teal-600" />
            </div>
          ) : publicModels.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
              <Box className="mx-auto h-10 w-10 text-slate-400" />
              <h3 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
                لا توجد نماذج مطابقة لبحثك في المكتبة العامة
              </h3>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600 dark:text-slate-400">
                يمكنك تعديل الفلاتر أو طلب توليد نموذج ثلاثي الأبعاد جديد مباشرة عبر الذكاء الاصطناعي.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {(searchQuery || selectedCategory || selectedSubjectId || selectedModelType) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedCategory('');
                      setSelectedSubjectId('');
                      setSelectedModelType('');
                    }}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    مسح الفلاتر
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (searchQuery.trim()) {
                      setAiPrompt(
                        `أنشئ نموذجًا ثلاثي الأبعاد تعليميًا يوضح «${searchQuery.trim()}» ومكوناته الرئيسية مع تسميات عربية.`
                      );
                    }
                    setActiveTab('generate');
                  }}
                  className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>توليد هذا النموذج بالذكاء الاصطناعي</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {publicModels.map((model) => (
                <article
                  key={model.id}
                  data-testid={`public-3d-card-${model.id}`}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-teal-400 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-teal-700 dark:text-teal-400">
                        {model.scientificCategoryLabelAr} · {model.modelTypeLabelAr}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {model.fileFormat.toUpperCase()}
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-extrabold text-slate-900 dark:text-white">
                      {model.titleAr}
                    </h3>
                    <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {model.descriptionAr}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="flex items-center gap-1">
                        <Layers className="h-3.5 w-3.5 text-teal-600" />
                        {model.parts.length} مكونات تفاعلية
                      </span>
                      {model.subjectName && (
                        <span className="flex items-center gap-1">
                          <BookOpen className="h-3.5 w-3.5 text-slate-400" />
                          {model.subjectName}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                    <span className="text-[11px] text-slate-500">
                      {model.sourceType === 'ai_generated' && model.ownerDisplayName
                        ? `مساهمة معتمدة: ${model.ownerDisplayName}`
                        : `الحجم: ${formatBytes(model.sizeBytes)}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveModel(model)}
                      data-testid={`open-3d-model-${model.id}`}
                      className="flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-teal-700"
                    >
                      <Box className="h-3.5 w-3.5" />
                      <span>استكشاف ثلاثي الأبعاد</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: PERSONAL STUDENT LIBRARY */}
      {activeTab === 'personal' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                مكتبتي الخاصة للنماذج ثلاثية الأبعاد
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                النماذج التي تولّدها بالذكاء الاصطناعي تُحفظ هنا بخصوصية تامة لك وحدك، ويمكنك إرسال أي
                نموذج منها لمدير المحتوى لمراجعته ونشره في المكتبة العامة.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('generate')}
              className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
            >
              <Sparkles className="h-4 w-4" />
              <span>توليد نموذج جديد</span>
            </button>
          </div>

          {loadingPersonal ? (
            <div className="flex items-center justify-center py-14">
              <Loader2 className="h-7 w-7 animate-spin text-teal-600" />
            </div>
          ) : personalModels.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
              <FolderHeart className="mx-auto h-10 w-10 text-slate-400" />
              <h3 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
                مكتبتك الخاصة فارغة حالياً
              </h3>
              <p className="mx-auto mt-1 max-w-md text-sm text-slate-600 dark:text-slate-400">
                جرّب توليد أول نموذج علمي ثلاثي الأبعاد عبر الذكاء الاصطناعي وسيتم التحقق منه وحفظه
                تلقائياً هنا لتعود إليه في أي وقت.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('generate')}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700"
              >
                <Sparkles className="h-4 w-4" />
                <span>ابدأ توليد نموذج 3D الآن</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {personalModels.map((model) => {
                const badge = getReviewStatusBadge(model);
                const canSubmit =
                  model.libraryScope === 'personal' &&
                  (model.reviewStatus === 'draft' || model.reviewStatus === 'rejected');
                const canDelete = model.libraryScope === 'personal';

                return (
                  <article
                    key={model.id}
                    data-testid={`personal-3d-card-${model.id}`}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-500">
                          {model.fileFormat.toUpperCase()} · {formatBytes(model.sizeBytes)}
                        </span>
                      </div>

                      <h3 className="mt-2.5 text-base font-extrabold text-slate-900 dark:text-white">
                        {model.titleAr}
                      </h3>
                      <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {model.descriptionAr}
                      </p>

                      {model.reviewStatus === 'rejected' && model.reviewNote && (
                        <div className="mt-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                          <strong>ملاحظة مدير المحتوى:</strong> {model.reviewNote}
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                        <span>{model.scientificCategoryLabelAr}</span>
                        <span>·</span>
                        <span>{model.parts.length} مكونات</span>
                        {model.lessonTitle && (
                          <>
                            <span>·</span>
                            <span className="text-teal-700 dark:text-teal-400">
                              الدرس: {model.lessonTitle}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveModel(model)}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2 text-xs font-bold text-white hover:bg-teal-700"
                        >
                          <Box className="h-3.5 w-3.5" />
                          <span>فتح النموذج</span>
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => openEditModal(model)}
                            title="تعديل البيانات"
                            className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeleteId(confirmDeleteId === model.id ? null : model.id)
                            }
                            title="حذف"
                            className="rounded-xl border border-rose-200 p-2 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      {canSubmit && (
                        <button
                          type="button"
                          onClick={() => handleSubmitForReview(model.id)}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-bold text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>إرسال للمراجعة والنشر في المكتبة العامة</span>
                        </button>
                      )}

                      {confirmDeleteId === model.id && (
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs">
                          <span className="font-bold text-rose-800">تأكيد حذف النموذج؟</span>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeletePersonal(model.id)}
                              className="rounded-lg bg-rose-600 px-2.5 py-1 font-bold text-white hover:bg-rose-700"
                            >
                              حذف نهائياً
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-slate-700"
                            >
                              إلغاء
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: AI-POWERED 3D MODEL GENERATOR */}
      {activeTab === 'generate' && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleGenerateAiModel}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-7"
          >
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                <Sparkles className="h-5 w-5 text-indigo-600" />
                <span>توليد نموذج تعليمي ثلاثي الأبعاد حقيقي (GLB)</span>
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                اكتب وصفاً علمياً واضحاً للمجسم المطلوب ومكوناته باللغة العربية. يقوم النظام بتحليل
                المفهوم سحابياً (يتطلب اتصالاً نشطاً بالإنترنت)، بناء هندسة ثلاثية الأبعاد وتجميعها في ملف GLB حقيقي، التحقق من سلامته، ثم
                حفظه تلقائياً في مكتبتك الخاصة، ولا يُنشر في المكتبة العامة إلا بعد مراجعة واعتماد مدير المحتوى.
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                وصف النموذج ثلاثي الأبعاد المطلوب *
              </label>
              <textarea
                rows={4}
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="مثال: أنشئ نموذجًا ثلاثي الأبعاد لخلية نباتية يوضح النواة والجدار الخلوي والبلاستيدات الخضراء والفجوة المركزية مع تسميات لكل مكون"
                data-testid="ai-3d-prompt-input"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  المجال العلمي (اختياري)
                </label>
                <select
                  value={aiCategory}
                  onChange={(e) => setAiCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">تحديد تلقائي</option>
                  {(meta?.categories || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.labelAr}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  المادة المرتبطة (اختياري)
                </label>
                <select
                  value={aiSubjectId}
                  onChange={(e) => {
                    setAiSubjectId(e.target.value);
                    setAiLessonId('');
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">بدون تحديد مادة</option>
                  {(meta?.subjects || []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  ربط بدرس محدد (اختياري)
                </label>
                <select
                  value={aiLessonId}
                  onChange={(e) => setAiLessonId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">بدون ربط بدرس</option>
                  {filteredLessonsForAi.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {genError && (
              <div
                data-testid="ai-3d-error"
                className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{genError}</span>
              </div>
            )}

            {genSuccess && (
              <div
                data-testid="ai-3d-success"
                className="space-y-1.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
              >
                <div className="flex items-center gap-2 font-bold">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{genSuccess.message}</span>
                </div>
                <p className="text-[11px] opacity-90">
                  تم التحقق من ملف GLB: {genSuccess.summary.partsCount} مكونات علمية ·{' '}
                  {genSuccess.summary.meshCount} مجسمات · {genSuccess.summary.vertexCount.toLocaleString('ar-EG')} نقطة هندسية ·{' '}
                  {formatBytes(genSuccess.summary.sizeBytes)}
                </p>
                {genSuccess.duplicateNoticeAr && (
                  <p className="font-semibold text-amber-800 dark:text-amber-300">
                    {genSuccess.duplicateNoticeAr}
                  </p>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={generating}
              data-testid="ai-3d-submit-btn"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
            >
              {generating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>جاري التحليل وبناء ملف GLB ثلاثي الأبعاد والتحقق منه...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>توليد النموذج ثلاثي الأبعاد وحفظه في مكتبتي</span>
                </>
              )}
            </button>
          </form>

          {/* Example Prompts & Governance Info */}
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                أمثلة جاهزة لطلبات التوليد العلمي
              </h3>
              <div className="mt-3 space-y-2">
                {EXAMPLE_PROMPTS.map((ex, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setAiPrompt(ex)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-right text-xs leading-relaxed text-slate-700 transition hover:border-indigo-400 hover:bg-indigo-50/50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
              <div className="mb-1.5 flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200">
                <Clock className="h-4 w-4 text-teal-600" />
                <span>الخصوصية ومراجعة الجودة</span>
              </div>
              <ul className="list-disc space-y-1 pr-4">
                <li>تُحفظ النماذج المولّدة تلقائياً في مكتبتك الخاصة ولا تُنشر في المكتبة العامة دون مراجعة.</li>
                <li>يتم التحقق تلقائياً من سلامة ملف GLB قبل حفظه، ولن يتم حفظ أي نموذج تالف أو غير ثلاثي الأبعاد.</li>
                <li>يمكنك إرسال أي نموذج ناجح إلى مدير المحتوى لاعتماده ونشره مع حفظ اسمك كمساهم.</li>
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* Edit Personal Model Modal */}
      {editingModel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                تعديل بيانات النموذج في مكتبتك الخاصة
              </h3>
              <button type="button" onClick={() => setEditingModel(null)}>
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                عنوان النموذج
              </label>
              <input
                type="text"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                الوصف العلمي
              </label>
              <textarea
                rows={3}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  التصنيف العلمي
                </label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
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
                  ربط بدرس
                </label>
                <select
                  value={editLessonId}
                  onChange={(e) => setEditLessonId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">بدون ربط بدرس</option>
                  {(meta?.lessons || []).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingModel(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="rounded-xl bg-teal-600 px-5 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {savingEdit ? 'جاري الحفظ...' : 'حفظ التعديلات'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
