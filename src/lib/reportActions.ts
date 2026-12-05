import { PDFDocument } from 'pdf-lib';
import {
  buildPrintableHtml,
  type StructuredReportDocument,
} from '../services/domain/reportDocument';

// A4 at crisp 150 DPI for native Arabic RTL Canvas rendering
const PAGE_W = 1240;
const PAGE_H = 1754;
const MARGIN_X = 64;
const MARGIN_TOP = 64;
const MARGIN_BOTTOM = 76;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FONT_FAMILY = '"Cairo", "Segoe UI", Tahoma, Arial, sans-serif';

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return ['—'];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(word).width > maxWidth) {
        let slice = '';
        for (const ch of word) {
          if (ctx.measureText(slice + ch).width > maxWidth && slice) {
            lines.push(slice);
            slice = ch;
          } else {
            slice += ch;
          }
        }
        current = slice;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : ['—'];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Generates a real, multi-page A4 PDF with flawless native Arabic RTL shaping
 * (using the browser's HarfBuzz/Cairo text shaper onto crisp high-DPI pages
 * packed via pdf-lib) and immediately downloads it. Works reliably inside
 * sandboxed iframes, mobile browsers, and desktop browsers.
 */
export async function generateAndDownloadArabicPdf(
  doc: StructuredReportDocument
): Promise<{ filename: string; pageCount: number; bytes: number }> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading timeout
    }
  }

  const canvases: HTMLCanvasElement[] = [];
  let canvas!: HTMLCanvasElement;
  let ctx!: CanvasRenderingContext2D;
  let y = MARGIN_TOP;

  const startNewPage = () => {
    canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('تعذر تهيئة محرك إنشاء ملف PDF في المتصفح.');
    }
    ctx = context;
    ctx.direction = 'rtl';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    // Subtle top teal brand bar on every page
    ctx.fillStyle = '#0F766E';
    ctx.fillRect(0, 0, PAGE_W, 12);
    canvases.push(canvas);
    y = MARGIN_TOP;
  };

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > PAGE_H - MARGIN_BOTTOM) {
      startNewPage();
    }
  };

  startNewPage();

  // ── Header Banner ──
  const rightX = PAGE_W - MARGIN_X;
  ctx.textAlign = 'right';

  ctx.fillStyle = '#0F766E';
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillText('فَهيم | FAHEEM AI', rightX, y);
  y += 32;

  ctx.fillStyle = '#0F172A';
  ctx.font = `700 32px ${FONT_FAMILY}`;
  const titleLines = wrapCanvasText(ctx, doc.title, CONTENT_W);
  for (const line of titleLines) {
    ctx.fillText(line, rightX, y);
    y += 42;
  }

  ctx.fillStyle = '#475569';
  ctx.font = `500 20px ${FONT_FAMILY}`;
  ctx.fillText(doc.subtitle, rightX, y);
  y += 32;

  ctx.fillStyle = '#64748B';
  ctx.font = `500 17px ${FONT_FAMILY}`;
  const metaLine = `الفترة: ${doc.periodLabel}   |   تاريخ الإنشاء: ${doc.generatedAtLabel}   |   المصدر: ${doc.dataSource}`;
  const metaLines = wrapCanvasText(ctx, metaLine, CONTENT_W);
  for (const line of metaLines) {
    ctx.fillText(line, rightX, y);
    y += 26;
  }

  y += 8;
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(MARGIN_X, y, CONTENT_W, 2);
  y += 24;

  // ── 4-Column KPI Grid ──
  if (doc.kpis.length > 0) {
    const gap = 16;
    const cols = Math.min(4, doc.kpis.length);
    const cardW = (CONTENT_W - gap * (cols - 1)) / cols;
    const cardH = 124;
    ensureSpace(cardH + 20);

    for (let i = 0; i < doc.kpis.length; i += 1) {
      const kpi = doc.kpis[i];
      const colFromRight = i % cols;
      if (i > 0 && colFromRight === 0) {
        y += cardH + gap;
        ensureSpace(cardH + 20);
      }
      const x = PAGE_W - MARGIN_X - (colFromRight + 1) * cardW - colFromRight * gap;

      drawRoundedRect(ctx, x, y, cardW, cardH, 14);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const cardRight = x + cardW - 16;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#64748B';
      ctx.font = `600 16px ${FONT_FAMILY}`;
      ctx.fillText(wrapCanvasText(ctx, kpi.label, cardW - 32)[0], cardRight, y + 16);

      ctx.fillStyle = '#0F766E';
      ctx.font = `700 24px ${FONT_FAMILY}`;
      ctx.fillText(wrapCanvasText(ctx, kpi.value, cardW - 32)[0], cardRight, y + 48);

      if (kpi.sub) {
        ctx.fillStyle = '#64748B';
        ctx.font = `500 14px ${FONT_FAMILY}`;
        const subLines = wrapCanvasText(ctx, kpi.sub, cardW - 32).slice(0, 2);
        subLines.forEach((sl, idx) => {
          ctx.fillText(sl, cardRight, y + 84 + idx * 18);
        });
      }
    }
    y += cardH + 28;
  }

  // ── Smart Analytical Summary Box ──
  const insightItems: Array<{ label: string; color: string; items: string[]; fallback: string }> = [
    {
      label: 'نقاط القوة',
      color: '#047857',
      items: doc.insights.strengths,
      fallback: 'لا توجد بيانات كافية بعد.',
    },
    {
      label: 'جوانب تحتاج إلى انتباه',
      color: '#B45309',
      items: doc.insights.concerns,
      fallback: 'لا توجد ملاحظات مسجلة حالياً.',
    },
    {
      label: 'التوصيات',
      color: '#0F766E',
      items: doc.insights.recommendations,
      fallback: 'ستظهر توصيات مخصصة فور تسجيل بيانات كافية.',
    },
  ];

  ctx.font = `500 17px ${FONT_FAMILY}`;
  const headlineLines = wrapCanvasText(ctx, doc.insights.headline, CONTENT_W - 40);
  let summaryHeight = 60 + headlineLines.length * 26;
  const wrappedSections = insightItems.map((sec) => {
    const rows = sec.items.length > 0 ? sec.items : [sec.fallback];
    const lines = rows.flatMap((r) => wrapCanvasText(ctx, `• ${r}`, CONTENT_W - 56));
    summaryHeight += 32 + lines.length * 24 + 10;
    return { ...sec, lines };
  });
  summaryHeight += 16;

  ensureSpace(Math.min(summaryHeight, 480));
  const boxTop = y;
  // Draw container background if it fits on one page
  if (y + summaryHeight <= PAGE_H - MARGIN_BOTTOM) {
    drawRoundedRect(ctx, MARGIN_X, boxTop, CONTENT_W, summaryHeight, 14);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  y += 18;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 21px ${FONT_FAMILY}`;
  ctx.fillText('الملخص التحليلي الذكي', rightX - 18, y);
  y += 32;

  ctx.fillStyle = '#334155';
  ctx.font = `500 17px ${FONT_FAMILY}`;
  for (const hl of headlineLines) {
    ensureSpace(28);
    ctx.fillText(hl, rightX - 18, y);
    y += 26;
  }
  y += 6;

  for (const sec of wrappedSections) {
    ensureSpace(46);
    ctx.fillStyle = sec.color;
    ctx.font = `700 17px ${FONT_FAMILY}`;
    ctx.fillText(sec.label, rightX - 18, y);
    y += 28;
    ctx.fillStyle = '#334155';
    ctx.font = `500 16px ${FONT_FAMILY}`;
    for (const line of sec.lines) {
      ensureSpace(26);
      ctx.fillText(line, rightX - 28, y);
      y += 24;
    }
    y += 8;
  }
  y += 20;

  // ── Data Tables ──
  for (const table of doc.tables) {
    if (table.columns.length === 0) continue;
    ensureSpace(120);

    // Table heading with teal right accent bar
    ctx.fillStyle = '#0F766E';
    ctx.fillRect(rightX - 5, y + 2, 5, 24);
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 21px ${FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.fillText(table.title, rightX - 16, y);
    y += 38;

    const colCount = table.columns.length;
    const colW = CONTENT_W / colCount;
    const headerH = 40;

    const drawTableHeader = () => {
      ctx.fillStyle = '#0F766E';
      ctx.fillRect(MARGIN_X, y, CONTENT_W, headerH);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 15px ${FONT_FAMILY}`;
      ctx.textAlign = 'right';
      for (let c = 0; c < colCount; c += 1) {
        const cellRight = PAGE_W - MARGIN_X - c * colW - 10;
        const headerText = wrapCanvasText(ctx, table.columns[c], colW - 20)[0];
        ctx.fillText(headerText, cellRight, y + 11);
      }
      y += headerH;
    };

    drawTableHeader();

    const rowsToRender =
      table.rows.length > 0
        ? table.rows
        : [[...Array(colCount)].map((_, idx) => (idx === 0 ? 'لا توجد بيانات مسجلة.' : '—'))];

    ctx.font = `500 15px ${FONT_FAMILY}`;
    for (let r = 0; r < rowsToRender.length; r += 1) {
      const row = rowsToRender[r];
      const cellLines = row.map((cell) => wrapCanvasText(ctx, cell, colW - 20).slice(0, 3));
      const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
      const rowH = Math.max(36, maxLines * 22 + 14);

      if (y + rowH > PAGE_H - MARGIN_BOTTOM) {
        startNewPage();
        drawTableHeader();
        ctx.font = `500 15px ${FONT_FAMILY}`;
      }

      ctx.fillStyle = r % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      ctx.fillRect(MARGIN_X, y, CONTENT_W, rowH);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.strokeRect(MARGIN_X, y, CONTENT_W, rowH);

      ctx.fillStyle = '#1E293B';
      ctx.textAlign = 'right';
      for (let c = 0; c < colCount; c += 1) {
        const cellRight = PAGE_W - MARGIN_X - c * colW - 10;
        const lines = cellLines[c] ?? ['—'];
        lines.forEach((ln, li) => {
          ctx.fillText(ln, cellRight, y + 9 + li * 22);
        });
      }
      y += rowH;
    }

    y += 28;
  }

  // ── Page Footers ──
  const totalPages = canvases.length;
  canvases.forEach((pageCanvas, idx) => {
    const pCtx = pageCanvas.getContext('2d');
    if (!pCtx) return;
    pCtx.direction = 'rtl';
    pCtx.textBaseline = 'top';
    pCtx.fillStyle = '#E2E8F0';
    pCtx.fillRect(MARGIN_X, PAGE_H - 52, CONTENT_W, 1);

    pCtx.fillStyle = '#64748B';
    pCtx.font = `500 14px ${FONT_FAMILY}`;
    pCtx.textAlign = 'right';
    pCtx.fillText('منصة فَهيم التعليمية الذكية — FAHEEM AI', PAGE_W - MARGIN_X, PAGE_H - 38);
    pCtx.textAlign = 'left';
    pCtx.fillText(`صفحة ${idx + 1} من ${totalPages}`, MARGIN_X, PAGE_H - 38);
  });

  // ── Pack Canvas PNGs into a Genuine Multi-Page A4 PDF via pdf-lib ──
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(doc.title);
  pdfDoc.setCreator('FAHEEM AI');
  pdfDoc.setProducer('FAHEEM AI Smart Reports');

  for (const pageCanvas of canvases) {
    const dataUrl = pageCanvas.toDataURL('image/png');
    const base64 = dataUrl.split(',')[1];
    const binary = atob(base64);
    const pngBytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      pngBytes[i] = binary.charCodeAt(i);
    }
    const pngImage = await pdfDoc.embedPng(pngBytes);
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawImage(pngImage, {
      x: 0,
      y: 0,
      width: 595.28,
      height: 841.89,
    });
  }

  const pdfBytes = await pdfDoc.save();
  const filename = `${doc.filenameBase}.pdf`;
  const pdfArrayBuffer = new ArrayBuffer(pdfBytes.byteLength);
  new Uint8Array(pdfArrayBuffer).set(pdfBytes);
  const blob = new Blob([pdfArrayBuffer], { type: 'application/pdf' });
  triggerBlobDownload(blob, filename);

  return {
    filename,
    pageCount: totalPages,
    bytes: pdfBytes.byteLength,
  };
}

/**
 * Prints a clean standalone Arabic RTL HTML document via a hidden same-origin iframe,
 * avoiding printing the sidebar/chrome and staying resilient inside preview iframes.
 */
export function printStructuredDocument(doc: StructuredReportDocument): {
  triggered: boolean;
  insideIframe: boolean;
} {
  let insideIframe = false;
  try {
    insideIframe = window.self !== window.top;
  } catch {
    insideIframe = true;
  }

  const html = buildPrintableHtml(doc);
  try {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.position = 'fixed';
    frame.style.right = '0';
    frame.style.bottom = '0';
    frame.style.width = '1px';
    frame.style.height = '1px';
    frame.style.opacity = '0';
    frame.style.border = '0';
    frame.style.pointerEvents = 'none';
    frame.srcdoc = html;

    const cleanup = () => {
      window.setTimeout(() => {
        if (frame.parentNode) {
          frame.parentNode.removeChild(frame);
        }
      }, 2500);
    };

    frame.onload = () => {
      try {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
      } catch {
        try {
          window.print();
        } catch {
          // ignore sandbox print restrictions
        }
      } finally {
        cleanup();
      }
    };

    document.body.appendChild(frame);
    return { triggered: true, insideIframe };
  } catch {
    try {
      window.print();
      return { triggered: true, insideIframe };
    } catch {
      return { triggered: false, insideIframe };
    }
  }
}

export function downloadPrintableHtml(doc: StructuredReportDocument): string {
  const html = buildPrintableHtml(doc);
  const filename = `${doc.filenameBase}-print.html`;
  const blob = new Blob([`\uFEFF${html}`], { type: 'text/html;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return filename;
}

export function downloadTextSummary(text: string, filenameBase: string): string {
  const filename = `${filenameBase}-summary.txt`;
  const blob = new Blob([`\uFEFF${text}`], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return filename;
}

/**
 * Reliable 2-tier clipboard copy that works both in normal tabs (Clipboard API)
 * and inside cross-origin sandboxed iframes (textarea + execCommand fallback).
 */
export async function copyTextReliably(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback (required in cross-origin iframes)
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    textarea.remove();
    return Boolean(copied);
  } catch {
    return false;
  }
}
