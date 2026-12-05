import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FileText,
  Mail,
  Printer,
  Share2,
  X,
} from 'lucide-react';
import type { StructuredReportDocument } from '../services/domain/reportDocument';
import {
  copyTextReliably,
  downloadPrintableHtml,
  downloadTextSummary,
  generateAndDownloadArabicPdf,
  printStructuredDocument,
} from '../lib/reportActions';

interface ReportPrintPreviewModalProps {
  open: boolean;
  doc: StructuredReportDocument | null;
  onClose: () => void;
}

export const ReportPrintPreviewModal: React.FC<ReportPrintPreviewModalProps> = ({
  open,
  doc,
  onClose,
}) => {
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStatusMessage(null);
      setErrorMessage(null);
    }
  }, [open, doc]);

  if (!open || !doc) return null;

  const handlePrintNow = () => {
    setErrorMessage(null);
    const result = printStructuredDocument(doc);
    if (result.insideIframe) {
      setStatusMessage(
        'تم إرسال أمر الطباعة للمتصفح. إذا لم تظهر نافذة الطابعة داخل نافذة المعاينة، يمكنك تنزيل التقرير كـ PDF أو كملف طباعة HTML مباشرة من الأزرار أعلاه.'
      );
    } else if (result.triggered) {
      setStatusMessage('تم فتح نافذة الطباعة.');
    } else {
      setErrorMessage('تعذر فتح نافذة الطباعة التلقائية، استخدم زر تنزيل PDF أو نسخة HTML.');
    }
  };

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await generateAndDownloadArabicPdf(doc);
      setStatusMessage(`تم تنزيل ملف PDF بنجاح (${result.pageCount} صفحة).`);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'تعذر إنشاء ملف PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadHtml = () => {
    setErrorMessage(null);
    const filename = downloadPrintableHtml(doc);
    setStatusMessage(`تم تنزيل نسخة الطباعة (${filename}). افتحها في المتصفح للطباعة الفورية.`);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-5 no-print"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-print-preview-title"
      data-testid="report-print-preview-modal"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Modal Top Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2 min-w-0">
            <Printer className="w-4 h-4 text-teal-700 shrink-0" />
            <h2
              id="report-print-preview-title"
              className="text-sm font-bold text-slate-900 truncate"
            >
              معاينة وطباعة التقرير
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrintNow}
              data-testid="print-modal-print-now-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              طباعة الآن
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={downloadingPdf}
              data-testid="print-modal-pdf-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-teal-700" />
              {downloadingPdf ? 'جارٍ إنشاء PDF...' : 'تنزيل PDF'}
            </button>
            <button
              type="button"
              onClick={handleDownloadHtml}
              data-testid="print-modal-html-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              نسخة طباعة HTML
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق معاينة الطباعة"
              data-testid="print-modal-close-btn"
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {statusMessage && (
          <div className="px-5 py-2.5 bg-teal-50 border-b border-teal-200 text-xs text-teal-900">
            {statusMessage}
          </div>
        )}
        {errorMessage && (
          <div className="px-5 py-2.5 bg-rose-50 border-b border-rose-200 text-xs text-rose-800">
            {errorMessage}
          </div>
        )}

        {/* Scrollable A4 Sheet Preview */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-100">
          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 max-w-3xl mx-auto space-y-6">
            <div className="border-b-2 border-teal-700 pb-4 space-y-1.5">
              <div className="text-xs font-bold text-teal-700">فَهيم | FAHEEM AI</div>
              <h3 className="text-lg sm:text-xl font-bold text-slate-900">{doc.title}</h3>
              <p className="text-xs text-slate-600">{doc.subtitle}</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 pt-1">
                <span>
                  الفترة: <strong className="text-slate-700">{doc.periodLabel}</strong>
                </span>
                <span>
                  تاريخ الإنشاء: <strong className="text-slate-700">{doc.generatedAtLabel}</strong>
                </span>
                <span>
                  المصدر: <strong className="text-slate-700">{doc.dataSource}</strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {doc.kpis.map((kpi, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1"
                >
                  <div className="text-[11px] text-slate-500">{kpi.label}</div>
                  <div className="text-base font-bold text-teal-800 tabular-nums">{kpi.value}</div>
                  {kpi.sub && <div className="text-[10px] text-slate-500">{kpi.sub}</div>}
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
              <div className="text-xs font-bold text-slate-900">الملخص التحليلي الذكي</div>
              <p className="text-xs text-slate-700">{doc.insights.headline}</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1">
                  <div className="text-[11px] font-bold text-emerald-700">نقاط القوة</div>
                  {doc.insights.strengths.length === 0 ? (
                    <p className="text-[11px] text-slate-500">لا توجد بيانات كافية بعد.</p>
                  ) : (
                    <ul className="list-disc pr-4 space-y-1 text-[11px] text-slate-700">
                      {doc.insights.strengths.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1">
                  <div className="text-[11px] font-bold text-amber-700">جوانب تحتاج إلى انتباه</div>
                  {doc.insights.concerns.length === 0 ? (
                    <p className="text-[11px] text-slate-500">لا توجد ملاحظات مسجلة حالياً.</p>
                  ) : (
                    <ul className="list-disc pr-4 space-y-1 text-[11px] text-slate-700">
                      {doc.insights.concerns.map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1">
                  <div className="text-[11px] font-bold text-teal-700">التوصيات</div>
                  {doc.insights.recommendations.length === 0 ? (
                    <p className="text-[11px] text-slate-500">ستظهر التوصيات فور توفر بيانات كافية.</p>
                  ) : (
                    <ul className="list-disc pr-4 space-y-1 text-[11px] text-slate-700">
                      {doc.insights.recommendations.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>

            {doc.tables.map((table, tIdx) => (
              <div key={tIdx} className="space-y-2">
                <h4 className="text-xs font-bold text-slate-900 border-r-2 border-teal-700 pr-2">
                  {table.title}
                </h4>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-[11px] text-right border-collapse">
                    <thead>
                      <tr className="bg-teal-700 text-white">
                        {table.columns.map((col, cIdx) => (
                          <th key={cIdx} className="px-2.5 py-2 font-semibold whitespace-nowrap">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {table.rows.map((row, rIdx) => (
                        <tr key={rIdx} className={rIdx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} className="px-2.5 py-2 text-slate-800">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

interface ReportShareModalProps {
  open: boolean;
  title: string;
  shareText: string;
  doc: StructuredReportDocument | null;
  onClose: () => void;
}

export const ReportShareModal: React.FC<ReportShareModalProps> = ({
  open,
  title,
  shareText,
  doc,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setCopied(false);
      setFeedback(null);
    }
  }, [open, shareText]);

  if (!open) return null;

  const canWebShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopy = async () => {
    const ok = await copyTextReliably(shareText);
    if (ok) {
      setCopied(true);
      setFeedback('تم نسخ ملخص التقرير إلى الحافظة بنجاح.');
      window.setTimeout(() => setCopied(false), 2500);
    } else {
      setFeedback('يرجى تحديد النص في الصندوق أدناه ونسخه يدوياً (Ctrl+C).');
    }
  };

  const handleNativeShare = async () => {
    if (!canWebShare) return;
    try {
      await navigator.share({
        title: title || 'تقرير منصة فَهيم',
        text: shareText,
      });
      setFeedback('تمت مشاركة التقرير.');
    } catch (err: unknown) {
      const name = err instanceof Error ? err.name : '';
      if (name !== 'AbortError') {
        const ok = await copyTextReliably(shareText);
        setFeedback(
          ok
            ? 'المشاركة المباشرة غير متاحة في هذه النافذة، وتم نسخ ملخص التقرير إلى الحافظة بدلاً من ذلك.'
            : 'يمكنك نسخ النص أدناه أو تنزيل التقرير كـ PDF لمشاركته مباشرة.'
        );
      }
    }
  };

  const handleDownloadTxt = () => {
    const base = doc?.filenameBase || `faheem-report-${new Date().toISOString().slice(0, 10)}`;
    const filename = downloadTextSummary(shareText, base);
    setFeedback(`تم تنزيل ملخص التقرير النصي (${filename}).`);
  };

  const handleDownloadPdfForShare = async () => {
    if (!doc) return;
    setDownloadingPdf(true);
    setFeedback(null);
    try {
      const res = await generateAndDownloadArabicPdf(doc);
      setFeedback(`تم تنزيل نسخة PDF جاهزة للمشاركة (${res.filename}).`);
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'تعذر إنشاء ملف PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const mailtoHref = `mailto:?subject=${encodeURIComponent(
    title || 'تقرير منصة فَهيم | FAHEEM AI'
  )}&body=${encodeURIComponent(shareText)}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-share-modal-title"
      data-testid="report-share-modal"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2 min-w-0">
            <Share2 className="w-4 h-4 text-teal-700 shrink-0" />
            <h2 id="report-share-modal-title" className="text-sm font-bold text-slate-900 truncate">
              مشاركة ملخص التقرير
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة المشاركة"
            data-testid="share-modal-close-btn"
            className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-600">
            تم تجهيز ملخص آمن للتقرير وفق صلاحياتك دون تضمين أي رسائل خاصة. يمكنك نسخه أو مشاركته أو تنزيله مباشرة:
          </p>

          <textarea
            readOnly
            value={shareText}
            rows={8}
            aria-label="نص ملخص التقرير للمشاركة"
            data-testid="share-summary-textarea"
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-800 leading-relaxed resize-none focus:outline-none focus:border-teal-500"
          />

          {feedback && (
            <div
              data-testid="share-modal-feedback"
              className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs text-teal-900"
            >
              {feedback}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleCopy()}
              data-testid="share-modal-copy-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'تم النسخ' : 'نسخ الملخص'}
            </button>

            {canWebShare && (
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                data-testid="share-modal-native-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 text-teal-700" />
                مشاركة عبر التطبيقات
              </button>
            )}

            <a
              href={mailtoHref}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Mail className="w-3.5 h-3.5 text-slate-600" />
              إرسال بالبريد
            </a>

            <button
              type="button"
              onClick={handleDownloadTxt}
              data-testid="share-modal-txt-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-slate-600" />
              تنزيل نص (.txt)
            </button>

            {doc && (
              <button
                type="button"
                onClick={() => void handleDownloadPdfForShare()}
                disabled={downloadingPdf}
                data-testid="share-modal-pdf-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                {downloadingPdf ? 'جارٍ التجهيز...' : 'تنزيل PDF'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
