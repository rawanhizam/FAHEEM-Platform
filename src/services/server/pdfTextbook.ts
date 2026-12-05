import { PDFDocument } from 'pdf-lib';
import { extractText, getDocumentProxy } from 'unpdf';
import { validateLessonPageRange } from '../domain/textbookDivision.ts';

export interface InspectedPdfResult {
  totalPages: number;
  hasTextLayer: boolean;
  pages: Array<{ page: number; text: string }>;
  fullText: string;
}

export async function inspectPdfBuffer(buffer: Buffer): Promise<InspectedPdfResult> {
  if (!buffer || buffer.length < 5 || buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new Error('الملف المرفوع ليس ملف PDF صالحاً.');
  }

  let totalPages = 0;
  try {
    const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: false });
    totalPages = pdfDoc.getPageCount();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('encrypt')) {
      throw new Error('ملف PDF محمي بكلمة مرور أو مشفر. يرجى رفع نسخة غير مشفرة.');
    }
    throw new Error('تعذر قراءة بنية ملف PDF. تأكد من سلامة الملف وأعد المحاولة.');
  }

  if (totalPages < 1) {
    throw new Error('ملف PDF المرفوع لا يحتوي على أي صفحات.');
  }

  const pages: Array<{ page: number; text: string }> = [];
  try {
    const proxy = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(proxy, { mergePages: false });
    const rawPages = Array.isArray(text) ? text : [String(text || '')];
    for (let i = 0; i < totalPages; i += 1) {
      pages.push({
        page: i + 1,
        text: String(rawPages[i] || '').trim(),
      });
    }
  } catch {
    for (let i = 0; i < totalPages; i += 1) {
      pages.push({ page: i + 1, text: '' });
    }
  }

  const nonEmptyPages = pages.filter((p) => p.text.length > 0);
  const fullText = nonEmptyPages
    .map((p) => `[صفحة ${p.page}]\n${p.text}`)
    .join('\n\n');

  return {
    totalPages,
    hasTextLayer: nonEmptyPages.length > 0,
    pages,
    fullText,
  };
}

export async function splitPdfPageRange(params: {
  sourceBuffer: Buffer;
  startPage: number;
  endPage: number;
  lessonTitle?: string;
  subjectTitle?: string;
}): Promise<{ buffer: Buffer; pageCount: number; sourceTotalPages: number }> {
  const { sourceBuffer, startPage, endPage, lessonTitle, subjectTitle } = params;

  if (!sourceBuffer || sourceBuffer.length < 5) {
    throw new Error('ملف الكتاب الأصلي غير متاح أو تالف.');
  }

  let srcDoc: PDFDocument;
  try {
    srcDoc = await PDFDocument.load(sourceBuffer, { ignoreEncryption: false });
  } catch {
    throw new Error('تعذر فتح ملف الكتاب الأصلي لتقسيم الصفحات.');
  }

  const sourceTotalPages = srcDoc.getPageCount();
  const rangeCheck = validateLessonPageRange(startPage, endPage, sourceTotalPages);
  if (!rangeCheck.valid) {
    throw new Error(rangeCheck.error || 'نطاق صفحات الدرس غير صالح.');
  }

  const pageIndices: number[] = [];
  for (let p = startPage; p <= endPage; p += 1) {
    pageIndices.push(p - 1);
  }

  const outDoc = await PDFDocument.create();
  const copiedPages = await outDoc.copyPages(srcDoc, pageIndices);
  for (const page of copiedPages) {
    outDoc.addPage(page);
  }

  if (lessonTitle) {
    try {
      outDoc.setTitle(lessonTitle);
    } catch {
      // Ignore unsupported metadata glyphs if any
    }
  }
  if (subjectTitle) {
    try {
      outDoc.setSubject(subjectTitle);
    } catch {
      // Ignore unsupported metadata glyphs if any
    }
  }
  outDoc.setCreator('FAHEEM AI');

  const bytes = await outDoc.save();
  const outBuffer = Buffer.from(bytes);

  if (outBuffer.length < 10 || outBuffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new Error('فشل التحقق من سلامة ملف PDF الناتج بعد التقسيم.');
  }

  return {
    buffer: outBuffer,
    pageCount: copiedPages.length,
    sourceTotalPages,
  };
}
