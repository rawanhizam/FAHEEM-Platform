import path from 'path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';

export interface UploadedSmartFile {
  originalFilename: string;
  mimeType: string;
  buffer: Buffer;
  pageOrder: number;
}

export interface MultimodalMediaPart {
  mimeType: string;
  base64Data: string;
  label: string;
  pageNumber: number;
}

export interface ParsedSmartBundle {
  structuredText: string;
  mediaParts: MultimodalMediaPart[];
  fileSummaries: Array<{
    pageOrder: number;
    filename: string;
    kind: 'docx' | 'xlsx' | 'pdf' | 'image';
    normalizedMimeType: string;
    notes: string;
  }>;
}

export const MAX_SMART_IMPORT_FILES = 12;
export const MAX_SMART_IMPORT_FILE_BYTES = 20 * 1024 * 1024; // 20 MB per file

const ALLOWED_EXTENSIONS = new Set([
  '.docx',
  '.xlsx',
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
]);

export function detectKindAndValidateMagicBytes(
  filename: string,
  declaredMime: string,
  buffer: Buffer
): { ok: true; kind: 'docx' | 'xlsx' | 'pdf' | 'image'; normalizedMime: string } | { ok: false; error: string } {
  if (!buffer || buffer.length < 4) {
    return { ok: false, error: `الملف "${filename}" فارغ أو تالف.` };
  }
  if (buffer.length > MAX_SMART_IMPORT_FILE_BYTES) {
    return {
      ok: false,
      error: `حجم الملف "${filename}" يتجاوز الحد المسموح (20 ميجابايت).`,
    };
  }

  const ext = path.extname(filename || '').toLowerCase();
  const mime = String(declaredMime || '').toLowerCase();

  // Check magic bytes
  const isPdfMagic = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const isZipMagic =
    buffer[0] === 0x50 && buffer[1] === 0x4b && (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07);
  const isJpegMagic = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPngMagic =
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebpMagic =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: `صيغة الملف "${filename}" غير مدعومة. الصيغ المسموحة: DOCX, XLSX, PDF, JPG, PNG, WEBP.`,
    };
  }

  if (ext === '.pdf' || (!ext && mime === 'application/pdf')) {
    if (!isPdfMagic) {
      return { ok: false, error: `الملف "${filename}" لا يطابق بنية ملف PDF صالحة.` };
    }
    return { ok: true, kind: 'pdf', normalizedMime: 'application/pdf' };
  }

  if (
    ext === '.docx' ||
    (!ext && mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  ) {
    if (!isZipMagic) {
      return { ok: false, error: `الملف "${filename}" لا يطابق بنية ملف Word (DOCX) صالحة.` };
    }
    return {
      ok: true,
      kind: 'docx',
      normalizedMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
  }

  if (
    ext === '.xlsx' ||
    (!ext && mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  ) {
    if (!isZipMagic) {
      return { ok: false, error: `الملف "${filename}" لا يطابق بنية ملف Excel (XLSX) صالحة.` };
    }
    return {
      ok: true,
      kind: 'xlsx',
      normalizedMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  if (ext === '.jpg' || ext === '.jpeg' || mime === 'image/jpeg' || mime === 'image/jpg') {
    if (!isJpegMagic && !isPngMagic && !isWebpMagic) {
      return { ok: false, error: `الملف "${filename}" ليس صورة JPG صالحة.` };
    }
    const actualMime = isPngMagic ? 'image/png' : isWebpMagic ? 'image/webp' : 'image/jpeg';
    return { ok: true, kind: 'image', normalizedMime: actualMime };
  }

  if (ext === '.png' || mime === 'image/png') {
    if (!isPngMagic && !isJpegMagic && !isWebpMagic) {
      return { ok: false, error: `الملف "${filename}" ليس صورة PNG صالحة.` };
    }
    const actualMime = isJpegMagic ? 'image/jpeg' : isWebpMagic ? 'image/webp' : 'image/png';
    return { ok: true, kind: 'image', normalizedMime: actualMime };
  }

  if (ext === '.webp' || mime === 'image/webp') {
    if (!isWebpMagic && !isPngMagic && !isJpegMagic) {
      return { ok: false, error: `الملف "${filename}" ليس صورة WEBP صالحة.` };
    }
    const actualMime = isPngMagic ? 'image/png' : isJpegMagic ? 'image/jpeg' : 'image/webp';
    return { ok: true, kind: 'image', normalizedMime: actualMime };
  }

  return {
    ok: false,
    error: `صيغة الملف "${filename}" غير مدعومة. الصيغ المسموحة: DOCX, XLSX, PDF, JPG, PNG, WEBP.`,
  };
}

function formatExcelCellValue(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    // Excel time-only cells often come back with year 1899-12-30 or 1899-12-31
    const hh = String(val.getUTCHours()).padStart(2, '0');
    const mm = String(val.getUTCMinutes()).padStart(2, '0');
    if (val.getUTCFullYear() <= 1901) {
      return `${hh}:${mm}`;
    }
    return `${val.getUTCFullYear()}-${String(val.getUTCMonth() + 1).padStart(2, '0')}-${String(
      val.getUTCDate()
    ).padStart(2, '0')} ${hh}:${mm}`;
  }
  if (typeof val === 'number') {
    // Excel fractional day time serials (e.g., 0.333333 -> 08:00) when numFmt indicates time
    const numFmt = String(cell.numFmt || '').toLowerCase();
    if (val > 0 && val < 1 && (numFmt.includes('h') || numFmt.includes('m'))) {
      const totalMins = Math.round(val * 24 * 60);
      const hh = Math.floor(totalMins / 60) % 24;
      const mm = totalMins % 60;
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
    return String(val);
  }
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text || '').join('').trim();
    }
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result).trim();
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
    if ('hyperlink' in val && typeof val.hyperlink === 'string') {
      return String((val as { text?: string; hyperlink: string }).text || val.hyperlink).trim();
    }
  }
  return String(val).replace(/\s+/g, ' ').trim();
}

function columnLettersToNumber(letters: string): number {
  let num = 0;
  for (let i = 0; i < letters.length; i += 1) {
    num = num * 26 + (letters.charCodeAt(i) - 64);
  }
  return num;
}

function parseCellRange(range: string): { r1: number; c1: number; r2: number; c2: number } | null {
  const m = range.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
  if (!m) return null;
  return {
    c1: columnLettersToNumber(m[1].toUpperCase()),
    r1: Number(m[2]),
    c2: columnLettersToNumber(m[3].toUpperCase()),
    r2: Number(m[4]),
  };
}

async function parseXlsxBuffer(buffer: Buffer, filename: string): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);

  const sections: string[] = [`=== ملف Excel: ${filename} ===`];
  workbook.worksheets.forEach((sheet, sheetIdx) => {
    const merges: string[] = Array.isArray(sheet.model?.merges) ? sheet.model.merges : [];
    const mergeMasterMap = new Map<string, string>();
    const mergeNotes: string[] = [];

    for (const range of merges) {
      const parsed = parseCellRange(range);
      if (!parsed) continue;
      const masterCell = sheet.getCell(parsed.r1, parsed.c1);
      const masterVal = formatExcelCellValue(masterCell);
      if (masterVal) {
        mergeNotes.push(`${range}="${masterVal}"`);
        for (let r = parsed.r1; r <= parsed.r2; r += 1) {
          for (let c = parsed.c1; c <= parsed.c2; c += 1) {
            mergeMasterMap.set(`${r}:${c}`, masterVal);
          }
        }
      }
    }

    const rowCount = Math.min(sheet.rowCount || 0, 200);
    const colCount = Math.min(sheet.columnCount || 0, 25);
    sections.push(`\n--- ورقة ${sheetIdx + 1}: ${sheet.name} (${rowCount} صف × ${colCount} عمود) ---`);
    if (mergeNotes.length > 0) {
      sections.push(`[خلايا مدمجة]: ${mergeNotes.slice(0, 40).join(' | ')}`);
    }

    for (let r = 1; r <= rowCount; r += 1) {
      const rowValues: string[] = [];
      let hasAnyText = false;
      for (let c = 1; c <= colCount; c += 1) {
        const cell = sheet.getCell(r, c);
        let text = formatExcelCellValue(cell);
        if (!text && mergeMasterMap.has(`${r}:${c}`)) {
          text = mergeMasterMap.get(`${r}:${c}`) || '';
        }
        if (text) hasAnyText = true;
        rowValues.push(text.replace(/\|/g, '/'));
      }
      if (hasAnyText) {
        sections.push(`صف ${r}: | ${rowValues.join(' | ')} |`);
      }
    }
  });

  return sections.join('\n').slice(0, 60000);
}

function htmlToStructuredText(html: string): string {
  return html
    .replace(/<tr[^>]*>/gi, '\n| ')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<t[dh][^>]*>/gi, '')
    .replace(/<\/p>|<\/div>|<\/li>|<br\s*\/?>|<\/h[1-6]>/gi, '\n')
    .replace(/<strong[^>]*>|<b[^>]*>/gi, '**')
    .replace(/<\/strong>|<\/b>/gi, '**')
    .replace(/<u[^>]*>/gi, '__')
    .replace(/<\/u>/gi, '__')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function parseDocxBuffer(
  buffer: Buffer,
  filename: string,
  pageOrder: number
): Promise<{ text: string; embeddedImages: MultimodalMediaPart[] }> {
  const htmlResult = await mammoth.convertToHtml({ buffer });
  const rawResult = await mammoth.extractRawText({ buffer });
  const structuredFromHtml = htmlToStructuredText(htmlResult.value || '');
  const textContent =
    structuredFromHtml.length >= (rawResult.value || '').trim().length * 0.6
      ? structuredFromHtml
      : (rawResult.value || '').trim();

  // Extract up to 4 embedded images from word/media/* in case the Word file contains scanned questions/tables
  const embeddedImages: MultimodalMediaPart[] = [];
  try {
    const zip = await JSZip.loadAsync(buffer);
    const mediaEntries = Object.keys(zip.files)
      .filter((k) => /^word\/media\/.+\.(png|jpe?g|webp)$/i.test(k))
      .sort()
      .slice(0, 4);

    for (let idx = 0; idx < mediaEntries.length; idx += 1) {
      const entryName = mediaEntries[idx];
      const imgBuf = await zip.files[entryName].async('nodebuffer');
      if (imgBuf.length > 0 && imgBuf.length <= 6 * 1024 * 1024) {
        const lower = entryName.toLowerCase();
        const mime = lower.endsWith('.png')
          ? 'image/png'
          : lower.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
        embeddedImages.push({
          mimeType: mime,
          base64Data: imgBuf.toString('base64'),
          label: `صورة مدمجة ${idx + 1} داخل ${filename}`,
          pageNumber: pageOrder,
        });
      }
    }
  } catch {
    // Ignore zip media extraction errors if text succeeded
  }

  return {
    text: `=== ملف Word: ${filename} ===\n${textContent}`.slice(0, 60000),
    embeddedImages,
  };
}

async function parsePdfBuffer(
  buffer: Buffer,
  filename: string,
  pageOrder: number
): Promise<{ textHint: string; mediaPart: MultimodalMediaPart }> {
  let textHint = '';
  try {
    const extracted = await extractText(new Uint8Array(buffer));
    const pages = Array.isArray(extracted.text) ? extracted.text : [String(extracted.text || '')];
    const joined = pages
      .map((p, i) => `--- صفحة PDF ${i + 1} ---\n${String(p || '').trim()}`)
      .filter((s) => s.length > 25)
      .join('\n')
      .slice(0, 28000);
    if (joined.trim()) {
      textHint = `=== نص مساعد مستخرج من PDF (${filename}) ===\n${joined}`;
    }
  } catch {
    // Scanned PDF without text layer — Gemini native PDF vision handles it directly
  }

  return {
    textHint,
    mediaPart: {
      mimeType: 'application/pdf',
      base64Data: buffer.toString('base64'),
      label: `ملف PDF: ${filename}`,
      pageNumber: pageOrder,
    },
  };
}

export async function parseUploadedSmartBundle(
  files: UploadedSmartFile[]
): Promise<ParsedSmartBundle> {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('يرجى رفع ملف واحد على الأقل للتحليل.');
  }
  if (files.length > MAX_SMART_IMPORT_FILES) {
    throw new Error(`الحد الأقصى لعدد الملفات في الطلب الواحد هو ${MAX_SMART_IMPORT_FILES} ملفات.`);
  }

  const ordered = [...files].sort((a, b) => a.pageOrder - b.pageOrder);
  const textBlocks: string[] = [];
  const mediaParts: MultimodalMediaPart[] = [];
  const fileSummaries: ParsedSmartBundle['fileSummaries'] = [];

  for (let i = 0; i < ordered.length; i += 1) {
    const file = ordered[i];
    const pageNum = i + 1;
    const validation = detectKindAndValidateMagicBytes(
      file.originalFilename,
      file.mimeType,
      file.buffer
    );
    if (!validation.ok) {
      throw new Error(validation.error);
    }

    if (validation.kind === 'xlsx') {
      const sheetText = await parseXlsxBuffer(file.buffer, file.originalFilename);
      textBlocks.push(sheetText);
      fileSummaries.push({
        pageOrder: pageNum,
        filename: file.originalFilename,
        kind: 'xlsx',
        normalizedMimeType: validation.normalizedMime,
        notes: 'تم تحليل جداول Excel والخلايا المدمجة.',
      });
    } else if (validation.kind === 'docx') {
      const docx = await parseDocxBuffer(file.buffer, file.originalFilename, pageNum);
      textBlocks.push(docx.text);
      mediaParts.push(...docx.embeddedImages);
      fileSummaries.push({
        pageOrder: pageNum,
        filename: file.originalFilename,
        kind: 'docx',
        normalizedMimeType: validation.normalizedMime,
        notes:
          docx.embeddedImages.length > 0
            ? `تم تحليل ملف Word مع ${docx.embeddedImages.length} صورة مدمجة.`
            : 'تم تحليل نص وجداول ملف Word.',
      });
    } else if (validation.kind === 'pdf') {
      const pdf = await parsePdfBuffer(file.buffer, file.originalFilename, pageNum);
      if (pdf.textHint) textBlocks.push(pdf.textHint);
      mediaParts.push(pdf.mediaPart);
      fileSummaries.push({
        pageOrder: pageNum,
        filename: file.originalFilename,
        kind: 'pdf',
        normalizedMimeType: validation.normalizedMime,
        notes: pdf.textHint
          ? 'تم إرفاق ملف PDF بصريًا مع النص المستخرج.'
          : 'تم إرفاق ملف PDF بصريًا للقراءة الذكية (OCR وفهم الجداول).',
      });
    } else {
      mediaParts.push({
        mimeType: validation.normalizedMime,
        base64Data: file.buffer.toString('base64'),
        label: `صفحة ${pageNum}: ${file.originalFilename}`,
        pageNumber: pageNum,
      });
      fileSummaries.push({
        pageOrder: pageNum,
        filename: file.originalFilename,
        kind: 'image',
        normalizedMimeType: validation.normalizedMime,
        notes: `صورة صفحة ${pageNum} جاهزة للتحليل البصري.`,
      });
    }
  }

  return {
    structuredText: textBlocks.join('\n\n').slice(0, 70000),
    mediaParts,
    fileSummaries,
  };
}
