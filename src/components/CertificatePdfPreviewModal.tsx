import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, RefreshCw, X } from 'lucide-react';
import { downloadProtectedAsset, getAuthToken } from '../lib/api';

interface CertificatePdfPreviewModalProps {
  certificateId: number;
  certificateNumber: string;
  title: string;
  onClose: () => void;
}

export const CertificatePdfPreviewModal: React.FC<CertificatePdfPreviewModalProps> = ({
  certificateId,
  certificateNumber,
  title,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const renderPdfToCanvas = async () => {
      setLoading(true);
      setError(null);
      try {
        const headers = new Headers();
        const token = getAuthToken();
        if (token) {
          headers.set('Authorization', `Bearer ${token}`);
        }
        const res = await fetch(`/api/certificates/${certificateId}/pdf`, {
          method: 'GET',
          credentials: 'same-origin',
          headers,
        });
        if (!res.ok) {
          throw new Error('تعذر تحميل ملف الشهادة للمعاينة.');
        }
        const arrayBuf = await res.arrayBuffer();
        if (cancelled) return;

        const [pdfjs, workerUrlMod] = await Promise.all([
          import('pdfjs-dist'),
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        ]);
        if (cancelled) return;

        pdfjs.GlobalWorkerOptions.workerSrc = workerUrlMod.default;

        const loadingTask = pdfjs.getDocument({
          data: new Uint8Array(arrayBuf),
          disableFontFace: false,
        });
        const pdfDoc = await loadingTask.promise;
        if (cancelled) return;

        const page = await pdfDoc.getPage(1);
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const baseViewport = page.getViewport({ scale: 1 });
        const targetCssWidth = Math.min(960, Math.max(320, window.innerWidth - 96));
        const scale = (targetCssWidth / baseViewport.width) * dpr;
        const viewport = page.getViewport({ scale });

        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
        canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('تعذر تهيئة عارض المعاينة.');
        }
        ctx.direction = 'ltr';

        await page.render({
          canvasContext: ctx,
          viewport,
          canvas,
        }).promise;
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'تعذر عرض معاينة PDF حالياً. يمكنك تحميل الملف مباشرة.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void renderPdfToCanvas();
    return () => {
      cancelled = true;
    };
  }, [certificateId]);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadProtectedAsset(
        `/api/certificates/${certificateId}/pdf?download=1`,
        `${certificateNumber}.pdf`
      );
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/65 flex items-center justify-center p-4"
      dir="rtl"
      data-testid="certificate-pdf-preview-modal"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 truncate">{title}</div>
            <div className="text-xs text-slate-500 font-mono-tabular">{certificateNumber}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloading ? 'جارٍ التحميل...' : 'تحميل PDF الرسمي'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق المعاينة"
              data-testid="close-pdf-preview-btn"
              className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-100 p-4 sm:p-6 flex items-center justify-center min-h-[420px]">
          {loading && (
            <div className="flex flex-col items-center gap-2.5 text-slate-600 text-xs">
              <RefreshCw className="w-6 h-6 text-teal-700 animate-spin" />
              <span>جارٍ تجهيز معاينة الشهادة بدقة عالية...</span>
            </div>
          )}

          {error && !loading && (
            <div className="bg-white border border-rose-200 rounded-2xl p-6 max-w-md text-center space-y-3">
              <AlertCircle className="w-6 h-6 text-rose-600 mx-auto" />
              <p className="text-xs text-rose-800 font-medium">{error}</p>
              <button
                type="button"
                onClick={() => void handleDownload()}
                className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
              >
                تحميل ملف PDF مباشرة
              </button>
            </div>
          )}

          <canvas
            ref={canvasRef}
            dir="ltr"
            data-testid="certificate-pdf-canvas"
            className={`rounded-lg shadow-md border border-slate-200 bg-white max-w-full h-auto ${
              loading || error ? 'hidden' : 'block'
            }`}
          />
        </div>
      </div>
    </div>
  );
};
