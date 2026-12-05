import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Camera,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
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
import type { SmartImportJobItem, SmartImportType } from '../types';

interface SelectedQueueItem {
  id: string;
  file: File;
  previewUrl: string | null;
}

interface SmartFileDropzoneProps {
  importType: SmartImportType;
  jobs: SmartImportJobItem[];
  activeJobId: number | null;
  onJobAnalyzed: (job: SmartImportJobItem) => void;
  onSelectJob: (job: SmartImportJobItem) => void;
  onRefreshJobs: () => Promise<void>;
}

const ACCEPTED_TYPES =
  '.docx,.xlsx,.pdf,.jpg,.jpeg,.png,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/jpeg,image/png,image/webp';

const ANALYSIS_STEPS = [
  'رفع الملفات وحفظ النسخة الأصلية بأمان...',
  'قراءة الجداول والنصوص والصور بالذكاء الاصطناعي...',
  'استخراج الحقول والتحقق من النواقص والتعارضات...',
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ك.ب`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} م.ب`;
}

function getFileIcon(filename: string, mimeType: string) {
  const lower = filename.toLowerCase();
  if (mimeType.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/.test(lower)) {
    return <ImageIcon className="w-4 h-4 text-teal-700 shrink-0" />;
  }
  if (lower.endsWith('.xlsx') || mimeType.includes('spreadsheet')) {
    return <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />;
  }
  return <FileText className="w-4 h-4 text-slate-600 shrink-0" />;
}

function getStatusLabel(status: SmartImportJobItem['status']): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'approved':
      return {
        label: 'معتمد ومحفوظ',
        className: 'bg-emerald-50 border-emerald-200 text-emerald-800',
      };
    case 'needs_review':
      return {
        label: 'بانتظار المراجعة والاعتماد',
        className: 'bg-amber-50 border-amber-200 text-amber-900',
      };
    case 'failed':
      return {
        label: 'تعذر التحليل',
        className: 'bg-rose-50 border-rose-200 text-rose-800',
      };
    default:
      return {
        label: 'قيد المعالجة',
        className: 'bg-slate-100 border-slate-200 text-slate-700',
      };
  }
}

export const SmartFileDropzone: React.FC<SmartFileDropzoneProps> = ({
  importType,
  jobs,
  activeJobId,
  onJobAnalyzed,
  onSelectJob,
  onRefreshJobs,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [queue, setQueue] = useState<SelectedQueueItem[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState<{
    message: string;
    existingJob: SmartImportJobItem;
  } | null>(null);
  const [previewModal, setPreviewModal] = useState<{
    filename: string;
    mimeType: string;
    blobUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!analyzing) {
      setStepIdx(0);
      return;
    }
    const timer = setInterval(() => {
      setStepIdx((prev) => (prev < ANALYSIS_STEPS.length - 1 ? prev + 1 : prev));
    }, 2400);
    return () => clearInterval(timer);
  }, [analyzing]);

  useEffect(() => {
    return () => {
      queue.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
    };
  }, []);

  const appendFiles = (fileList: FileList | File[]) => {
    setError(null);
    setDuplicateNotice(null);
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    setQueue((prev) => {
      const remainingSlots = Math.max(0, 12 - prev.length);
      if (remainingSlots === 0) {
        setError('الحد الأقصى هو 12 ملفًا أو صورة في عملية التحليل الواحدة.');
        return prev;
      }
      const nextItems = incoming.slice(0, remainingSlots).map((file) => ({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      }));
      return [...prev, ...nextItems];
    });
  };

  const removeQueueItem = (id: string) => {
    setQueue((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
  };

  const moveQueueItem = (index: number, direction: -1 | 1) => {
    setQueue((prev) => {
      const nextIdx = index + direction;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const clearQueue = () => {
    queue.forEach((item) => {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    });
    setQueue([]);
    setDuplicateNotice(null);
  };

  const handleAnalyze = async (forceReanalyze = false) => {
    if (queue.length === 0) {
      setError('اختر ملفًا أو التقط صورة واحدة على الأقل قبل بدء التحليل.');
      return;
    }
    setError(null);
    setDuplicateNotice(null);
    setAnalyzing(true);
    setStepIdx(0);

    try {
      const formData = new FormData();
      formData.append('importType', importType);
      if (forceReanalyze) formData.append('forceReanalyze', 'true');
      queue.forEach((item) => {
        formData.append('files', item.file, item.file.name);
      });

      const res = await apiFetch<{
        duplicate: boolean;
        existingJob?: SmartImportJobItem;
        job?: SmartImportJobItem;
        message?: string;
      }>('/api/smart-imports/analyze', {
        method: 'POST',
        body: formData,
      });

      if (res.duplicate && res.existingJob) {
        setDuplicateNotice({
          message:
            res.message ||
            'تم رفع هذا الملف مسبقًا. تم فتح النسخة المحفوظة لمنع تكرار البيانات.',
          existingJob: res.existingJob,
        });
        onSelectJob(res.existingJob);
        await onRefreshJobs();
        return;
      }

      if (res.job) {
        clearQueue();
        await onRefreshJobs();
        onJobAnalyzed(res.job);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحليل الملفات بالذكاء الاصطناعي.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handlePreviewFile = async (url: string, filename: string, mimeType: string) => {
    try {
      const blobUrl = await fetchProtectedBlobUrl(`${url}?inline=1`);
      setPreviewModal({ filename, mimeType, blobUrl });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر معاينة الملف.');
    }
  };

  const closePreview = () => {
    if (previewModal?.blobUrl) URL.revokeObjectURL(previewModal.blobUrl);
    setPreviewModal(null);
  };

  const heading =
    importType === 'assessment'
      ? 'الاستيراد الذكي للاختبارات من ملف أو صور'
      : 'الاستيراد الذكي لجدول الحصص من ملف أو صور';
  const subtitle =
    importType === 'assessment'
      ? 'ارفع ملف Word أو Excel أو PDF أو صورًا متعددة لورقة الاختبار (أو التقطها بالكاميرا) ليقرأ الذكاء الاصطناعي الأسئلة بالترتيب ويعبّئ نموذج المراجعة قبل النشر.'
      : 'ارفع ملف جدول الحصص (Word / Excel / PDF / صور متعددة أو كاميرا الهاتف) لتحويله إلى جدول إلكتروني موحّد للفصل الدراسي بعد مراجعتك واعتمادك.';

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-teal-700" />
              <h3 className="text-sm font-bold text-slate-900">{heading}</h3>
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">{subtitle}</p>
          </div>
          <div className="text-[11px] font-medium text-slate-500 bg-[#F8FAFC] border border-slate-200 rounded-lg px-2.5 py-1.5">
            DOCX · XLSX · PDF · JPG · PNG · WEBP
          </div>
        </div>

        {/* Hidden file inputs */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_TYPES}
          data-testid={`smart-file-input-${importType}`}
          onChange={(e) => {
            if (e.target.files) appendFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          data-testid={`smart-camera-input-${importType}`}
          onChange={(e) => {
            if (e.target.files) appendFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />

        {/* Dropzone Box */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files) appendFiles(e.dataTransfer.files);
          }}
          className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
            dragOver
              ? 'border-teal-600 bg-teal-50/50'
              : 'border-slate-200 bg-[#F8FAFC] hover:border-slate-300'
          }`}
        >
          <div className="flex flex-col items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-teal-700">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-800">
                اسحب الملفات أو الصور هنا، أو اختر من جهازك
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                يدعم رفع عدة صور لملف واحد متعدد الصفحات (حتى 12 ملفًا، 20 م.ب للملف)
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                disabled={analyzing}
                data-testid={`smart-pick-files-btn-${importType}`}
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>اختيار ملفات أو صور</span>
              </button>
              <button
                type="button"
                disabled={analyzing}
                data-testid={`smart-camera-btn-${importType}`}
                onClick={() => cameraInputRef.current?.click()}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-teal-700" />
                <span>التقاط بالكاميرا</span>
              </button>
            </div>
          </div>
        </div>

        {/* Queued Files / Multi-page ordering */}
        {queue.length > 0 && (
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">
                الملفات والصفحات المحددة ({queue.length}) — مرتّبة حسب تسلسل القراءة
              </span>
              <button
                type="button"
                disabled={analyzing}
                onClick={clearQueue}
                className="text-[11px] font-semibold text-rose-700 hover:underline cursor-pointer"
              >
                مسح القائمة
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {queue.map((item, idx) => (
                <div
                  key={item.id}
                  className="p-2.5 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 flex items-center justify-center shrink-0 tabular-nums">
                      {idx + 1}
                    </span>
                    {item.previewUrl ? (
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                        {getFileIcon(item.file.name, item.file.type)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-800 truncate">
                        {item.file.name}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {formatBytes(item.file.size)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {queue.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={analyzing || idx === 0}
                          onClick={() => moveQueueItem(idx, -1)}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 disabled:opacity-40 cursor-pointer"
                          title="تحريك للأعلى"
                          aria-label="تحريك الصفحة للأعلى"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={analyzing || idx === queue.length - 1}
                          onClick={() => moveQueueItem(idx, 1)}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 disabled:opacity-40 cursor-pointer"
                          title="تحريك للأسفل"
                          aria-label="تحريك الصفحة للأسفل"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={analyzing}
                      onClick={() => removeQueueItem(item.id)}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-rose-700 disabled:opacity-40 cursor-pointer"
                      title="إزالة الملف"
                      aria-label="إزالة الملف"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                disabled={analyzing}
                onClick={() => fileInputRef.current?.click()}
                className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
              >
                + إضافة صفحات أو صور أخرى
              </button>
              <button
                type="button"
                disabled={analyzing}
                data-testid={`smart-analyze-btn-${importType}`}
                onClick={() => handleAnalyze(false)}
                className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ التحليل الذكي...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>تحليل الملف بالذكاء الاصطناعي</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Live Step-by-Step Analysis Progress */}
        {analyzing && (
          <div
            data-testid="smart-analysis-progress"
            className="p-4 rounded-xl bg-teal-50/70 border border-teal-200 space-y-2"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-teal-900">
              <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
              <span>{ANALYSIS_STEPS[stepIdx]}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {ANALYSIS_STEPS.map((label, idx) => (
                <div
                  key={label}
                  className={`h-1.5 rounded-full transition-colors ${
                    idx <= stepIdx ? 'bg-teal-700' : 'bg-teal-200'
                  }`}
                />
              ))}
            </div>
          </div>
        )}

        {/* Duplicate File Alert */}
        {duplicateNotice && (
          <div
            data-testid="smart-duplicate-alert"
            className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">تم اكتشاف ملف مرفوع مسبقًا</div>
                <div className="mt-0.5 text-amber-900">{duplicateNotice.message}</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectJob(duplicateNotice.existingJob)}
                className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-950 font-semibold cursor-pointer"
              >
                فتح السجل السابق
              </button>
              <button
                type="button"
                disabled={analyzing}
                onClick={() => handleAnalyze(true)}
                className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>إعادة التحليل كنسخة جديدة</span>
              </button>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Previous Smart Imports History */}
      {jobs.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-900">
              سجل الملفات المحللة ({jobs.length})
            </h4>
            <span className="text-[11px] text-slate-500">
              النسخ الأصلية محفوظة بشكل دائم مع إمكانية المراجعة أو التنزيل
            </span>
          </div>

          <div className="space-y-2">
            {jobs.slice(0, 8).map((job) => {
              const badge = getStatusLabel(job.status);
              const isSelected = job.id === activeJobId;
              return (
                <div
                  key={job.id}
                  className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 transition-colors ${
                    isSelected
                      ? 'bg-[#ECFDF5] border-teal-500'
                      : 'bg-[#F8FAFC] border-slate-200/80'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {job.title || `طلب استيراد #${job.id}`}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      {job.status === 'needs_review' && job.issuesCount > 0 && (
                        <span className="text-[11px] font-semibold text-amber-800 tabular-nums">
                          · {job.issuesCount} ملاحظة للمراجعة
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                      <span>{job.files.length} ملف</span>
                      <span>·</span>
                      <span>
                        {new Date(job.createdAt).toLocaleString('ar-SA', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </span>
                      {job.files[0] && (
                        <>
                          <span>·</span>
                          <span className="truncate max-w-[200px]">
                            {job.files[0].originalFilename}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {job.files[0] && (
                      <>
                        {(job.files[0].mimeType.startsWith('image/') ||
                          job.files[0].mimeType === 'application/pdf') && (
                          <button
                            type="button"
                            onClick={() =>
                              handlePreviewFile(
                                job.files[0].downloadUrl,
                                job.files[0].originalFilename,
                                job.files[0].mimeType
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>معاينة الأصل</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            downloadProtectedAsset(
                              job.files[0].downloadUrl,
                              job.files[0].originalFilename
                            ).catch((e) =>
                              setError(e instanceof Error ? e.message : 'تعذر تنزيل الملف.')
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>تنزيل</span>
                        </button>
                      </>
                    )}
                    {job.status === 'needs_review' && (
                      <button
                        type="button"
                        onClick={() => onSelectJob(job)}
                        className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        {isSelected ? 'قيد المراجعة الآن' : 'مراجعة واعتماد'}
                      </button>
                    )}
                    {job.status === 'approved' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 px-2">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>تم الحفظ</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Original File Preview Modal */}
      {previewModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={closePreview}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 truncate">
                معاينة الملف الأصلي: {previewModal.filename}
              </span>
              <button
                type="button"
                onClick={closePreview}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="إغلاق المعاينة"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-[#F8FAFC] p-4 flex items-center justify-center">
              {previewModal.mimeType.startsWith('image/') ? (
                <img
                  src={previewModal.blobUrl}
                  alt={previewModal.filename}
                  className="max-w-full max-h-[70vh] object-contain rounded-xl border border-slate-200 bg-white"
                />
              ) : (
                <iframe
                  src={previewModal.blobUrl}
                  title={previewModal.filename}
                  className="w-full h-[70vh] rounded-xl border border-slate-200 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
