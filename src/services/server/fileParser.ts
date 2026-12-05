import ExcelJS from 'exceljs';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import { extractText, getDocumentProxy } from 'unpdf';

export interface ExtractedSourceResult {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  pages: Array<{ page: number; text: string }>;
  fullText: string;
}

function stripXmlTags(xml: string): string {
  return xml
    .replace(/<a:br\s*\/>/g, '\n')
    .replace(/<\/a:p>/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function htmlToReadableText(html: string): string {
  return html
    .replace(/<tr[^>]*>/gi, '\n| ')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<t[dh][^>]*>/gi, '')
    .replace(/<\/p>|<\/div>|<\/li>|<br\s*\/?>|<\/h[1-6]>/gi, '\n')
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

function formatXlsxCell(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    const hh = String(val.getUTCHours()).padStart(2, '0');
    const mm = String(val.getUTCMinutes()).padStart(2, '0');
    if (val.getUTCFullYear() <= 1901) return `${hh}:${mm}`;
    return `${val.getUTCFullYear()}-${String(val.getUTCMonth() + 1).padStart(2, '0')}-${String(
      val.getUTCDate()
    ).padStart(2, '0')} ${hh}:${mm}`;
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
  }
  return String(val).replace(/\s+/g, ' ').trim();
}

export async function extractSourceContent(params: {
  filename: string;
  mimeType: string;
  buffer?: Buffer;
  pastedText?: string;
}): Promise<ExtractedSourceResult> {
  const { filename, mimeType, buffer, pastedText } = params;

  if (pastedText && pastedText.trim().length > 0) {
    const clean = pastedText.trim();
    return {
      filename: filename || 'نص-مباشر.txt',
      mimeType: mimeType || 'text/plain',
      sizeBytes: Buffer.byteLength(clean, 'utf8'),
      pageCount: 1,
      pages: [{ page: 1, text: clean }],
      fullText: clean,
    };
  }

  if (!buffer || buffer.length === 0) {
    throw new Error('لم يتم تزويد ملف أو نص صالح للاستخراج.');
  }

  const lower = filename.toLowerCase();

  // 1. PDF extraction with per-page references
  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    const pageList = Array.isArray(text) ? text : [String(text || '')];
    const pages = pageList.map((pageText, idx) => ({
      page: idx + 1,
      text: String(pageText || '').trim(),
    }));
    const fullText = pages
      .filter((p) => p.text.length > 0)
      .map((p) => `[صفحة ${p.page}]\n${p.text}`)
      .join('\n\n');

    if (!fullText.trim()) {
      throw new Error(
        'تعذر استخراج نص من ملف PDF (قد يكون الملف ممسوحًا ضوئيًا كصور ويتطلب استخدام استوديو تقسيم الكتب PDF).'
      );
    }

    return {
      filename,
      mimeType: 'application/pdf',
      sizeBytes: buffer.length,
      pageCount: totalPages || pages.length,
      pages,
      fullText,
    };
  }

  // 2. DOCX extraction (preserving tables and structure via convertToHtml)
  if (
    lower.endsWith('.docx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const [htmlRes, rawRes] = await Promise.all([
      mammoth.convertToHtml({ buffer }),
      mammoth.extractRawText({ buffer }),
    ]);
    const structured = htmlToReadableText(htmlRes.value || '');
    const rawClean = (rawRes.value || '').trim();
    const clean = structured.length >= rawClean.length * 0.6 ? structured : rawClean;
    if (!clean) {
      throw new Error('ملف DOCX فارغ أو لا يحتوي على نص قابل للاستخراج.');
    }
    const chunkSize = 2500;
    const pages: Array<{ page: number; text: string }> = [];
    for (let i = 0; i < clean.length; i += chunkSize) {
      pages.push({
        page: pages.length + 1,
        text: clean.slice(i, i + chunkSize),
      });
    }
    return {
      filename,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sizeBytes: buffer.length,
      pageCount: pages.length,
      pages,
      fullText: clean,
    };
  }

  // 2b. XLSX Excel workbook extraction
  if (
    lower.endsWith('.xlsx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const pages: Array<{ page: number; text: string }> = [];
    workbook.worksheets.forEach((sheet, idx) => {
      const lines: string[] = [`[ورقة ${idx + 1}: ${sheet.name}]`];
      const maxRows = Math.min(sheet.rowCount || 0, 250);
      const maxCols = Math.min(sheet.columnCount || 0, 25);
      for (let r = 1; r <= maxRows; r += 1) {
        const vals: string[] = [];
        let hasText = false;
        for (let c = 1; c <= maxCols; c += 1) {
          const t = formatXlsxCell(sheet.getCell(r, c));
          if (t) hasText = true;
          vals.push(t.replace(/\|/g, '/'));
        }
        if (hasText) lines.push(`| ${vals.join(' | ')} |`);
      }
      if (lines.length > 1) {
        pages.push({ page: idx + 1, text: lines.join('\n') });
      }
    });
    if (pages.length === 0) {
      throw new Error('ملف Excel (XLSX) فارغ أو لا يحتوي على بيانات قابلة للاستخراج.');
    }
    return {
      filename,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      sizeBytes: buffer.length,
      pageCount: pages.length,
      pages,
      fullText: pages.map((p) => p.text).join('\n\n'),
    };
  }

  // 3. PPTX extraction with slide numbers
  if (
    lower.endsWith('.pptx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    const zip = await JSZip.loadAsync(buffer);
    const slideFiles = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
        return na - nb;
      });

    if (slideFiles.length === 0) {
      throw new Error('لم يتم العثور على شرائح صالحة داخل ملف PPTX.');
    }

    const pages: Array<{ page: number; text: string }> = [];
    for (let i = 0; i < slideFiles.length; i++) {
      const xml = await zip.files[slideFiles[i]].async('string');
      const slideText = stripXmlTags(xml);
      if (slideText) {
        pages.push({ page: i + 1, text: slideText });
      }
    }

    const fullText = pages
      .map((p) => `[شريحة ${p.page}]\n${p.text}`)
      .join('\n\n');

    return {
      filename,
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      sizeBytes: buffer.length,
      pageCount: pages.length,
      pages,
      fullText,
    };
  }

  // 4. Plain text / Markdown fallback
  const textContent = buffer.toString('utf8').trim();
  if (!textContent) {
    throw new Error('الملف النصي فارغ.');
  }
  return {
    filename,
    mimeType: mimeType || 'text/plain',
    sizeBytes: buffer.length,
    pageCount: 1,
    pages: [{ page: 1, text: textContent }],
    fullText: textContent,
  };
}
