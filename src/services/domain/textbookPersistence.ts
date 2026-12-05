export const MAX_TEXTBOOK_PDF_BYTES = 50 * 1024 * 1024; // 50 MB

export type UploadFailureStage =
  | 'validation'
  | 'storage_write'
  | 'storage_verify'
  | 'database_commit'
  | 'post_commit_verify';

export interface PdfUploadValidationResult {
  valid: boolean;
  stage?: UploadFailureStage;
  error?: string;
}

export function validatePdfUploadBuffer(params: {
  filename: string;
  mimeType?: string | null;
  buffer: Uint8Array | Buffer | null | undefined;
  maxBytes?: number;
}): PdfUploadValidationResult {
  const filename = String(params.filename || '').trim();
  const mime = String(params.mimeType || '').trim().toLowerCase();
  const maxBytes = params.maxBytes ?? MAX_TEXTBOOK_PDF_BYTES;
  const buf = params.buffer;

  if (!buf || buf.byteLength === 0) {
    return {
      valid: false,
      stage: 'validation',
      error: 'الملف المرفوع فارغ. يرجى اختيار ملف PDF صالح.',
    };
  }

  if (buf.byteLength > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    return {
      valid: false,
      stage: 'validation',
      error: `حجم ملف PDF يتجاوز الحد المسموح به (${mb} ميجابايت).`,
    };
  }

  const hasPdfExt = filename.toLowerCase().endsWith('.pdf');
  const hasPdfMime =
    mime === 'application/pdf' ||
    mime === 'application/x-pdf' ||
    mime === 'application/octet-stream' ||
    mime === '';

  if (!hasPdfExt && mime !== 'application/pdf' && mime !== 'application/x-pdf') {
    return {
      valid: false,
      stage: 'validation',
      error: 'نوع الملف غير مدعوم. يجب أن يكون الكتاب الرسمي بصيغة PDF فقط.',
    };
  }

  if (!hasPdfMime && !hasPdfExt) {
    return {
      valid: false,
      stage: 'validation',
      error: 'صيغة MIME للملف غير صالحة لملف PDF.',
    };
  }

  // Check real %PDF- magic bytes (allow optional UTF-8 BOM or leading whitespace up to 16 bytes)
  const headerSlice = buf.subarray(0, Math.min(buf.byteLength, 24));
  const headerAscii = Array.from(headerSlice)
    .map((b) => String.fromCharCode(b))
    .join('');

  if (!headerAscii.includes('%PDF-')) {
    return {
      valid: false,
      stage: 'validation',
      error: 'محتوى الملف ليس مستند PDF حقيقياً (توقيع %PDF- مفقود). يرجى التأكد من سلامة الملف.',
    };
  }

  if (buf.byteLength < 64) {
    return {
      valid: false,
      stage: 'validation',
      error: 'ملف PDF غير مكتمل أو تالف.',
    };
  }

  return { valid: true };
}

export interface PersistenceIntegrityInput {
  expectedBytes: number;
  expectedSha256: string;
  actualBytes: number | null;
  actualSha256: string | null;
  hasValidPdfHeader?: boolean;
  hasBookRecord: boolean;
  hasAssetRecord: boolean;
  assetLinkedToBook: boolean;
}

export interface PersistenceIntegrityResult {
  verified: boolean;
  failedStage?: UploadFailureStage;
  error?: string;
}

export function evaluateUploadPersistenceIntegrity(
  input: PersistenceIntegrityInput
): PersistenceIntegrityResult {
  if (input.actualBytes === null || input.actualBytes <= 0) {
    return {
      verified: false,
      failedStage: 'storage_verify',
      error: 'تعذر التحقق من وجود ملف الكتاب في وحدة التخزين بعد الرفع. لم يتم حفظ الكتاب.',
    };
  }

  if (input.actualBytes !== input.expectedBytes) {
    return {
      verified: false,
      failedStage: 'storage_verify',
      error: `حجم الملف المخزّن (${input.actualBytes} بايت) لا يطابق حجم الملف المرفوع (${input.expectedBytes} بايت).`,
    };
  }

  if (
    input.expectedSha256 &&
    input.actualSha256 &&
    input.expectedSha256.toLowerCase() !== input.actualSha256.toLowerCase()
  ) {
    return {
      verified: false,
      failedStage: 'storage_verify',
      error: 'فشل التحقق من بصمة سلامة الملف (SHA-256) بعد التخزين.',
    };
  }

  if (input.hasValidPdfHeader === false) {
    return {
      verified: false,
      failedStage: 'storage_verify',
      error: 'الملف المسترجع من وحدة التخزين لا يبدأ بتوقيع PDF صالح.',
    };
  }

  if (!input.hasBookRecord) {
    return {
      verified: false,
      failedStage: 'database_commit',
      error: 'تم رفع الملف لكن لم يُحفظ سجل الكتاب في قاعدة البيانات.',
    };
  }

  if (!input.hasAssetRecord || !input.assetLinkedToBook) {
    return {
      verified: false,
      failedStage: 'post_commit_verify',
      error: 'لم يكتمل ربط ملف PDF بسجل الكتاب الدراسي في قاعدة البيانات.',
    };
  }

  return { verified: true };
}

export interface MinimalWorkspaceAsset {
  id: number;
  originalFilename?: string;
  sizeBytes?: number;
  downloadUrl?: string;
}

export interface MinimalWorkspaceBook {
  id: number;
  title?: string;
  totalPages?: number | null;
}

export interface MinimalTextbookWorkspace {
  subject?: { id: number; title?: string; status?: string };
  book: MinimalWorkspaceBook | null;
  fullBookAsset: MinimalWorkspaceAsset | null;
  units?: unknown[];
  lessons?: unknown[];
}

/**
 * Safely unwraps API payloads returned by `/api/textbook/subjects/:subjectId/*`
 * which always wrap the workspace inside `{ workspace: { subject, book, fullBookAsset, ... } }`.
 * Also handles already-unwrapped objects defensively so UI components never read undefined fields.
 */
export function unwrapTextbookWorkspaceResponse<T extends MinimalTextbookWorkspace>(
  raw: unknown
): T | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const candidate =
    record.workspace && typeof record.workspace === 'object'
      ? (record.workspace as Record<string, unknown>)
      : record;

  if (!candidate.subject || typeof candidate.subject !== 'object') {
    return null;
  }

  return candidate as unknown as T;
}

export function isVerifiedBookUploadWorkspace(workspace: MinimalTextbookWorkspace | null): boolean {
  if (!workspace || !workspace.book || !workspace.fullBookAsset) {
    return false;
  }
  const bookId = Number(workspace.book.id);
  const assetId = Number(workspace.fullBookAsset.id);
  const sizeBytes = Number(workspace.fullBookAsset.sizeBytes ?? 0);
  const downloadUrl = String(workspace.fullBookAsset.downloadUrl || '').trim();
  return (
    Number.isInteger(bookId) &&
    bookId > 0 &&
    Number.isInteger(assetId) &&
    assetId > 0 &&
    sizeBytes > 0 &&
    downloadUrl.length > 0
  );
}

export function resolveEffectiveBookAndAssetStatus(params: {
  subjectStatus: string | null | undefined;
  existingBookStatus?: string | null;
  requestedStatus?: string | null;
}): 'draft' | 'published' {
  if (params.requestedStatus === 'published') return 'published';
  if (params.requestedStatus === 'draft') return 'draft';
  if (params.subjectStatus === 'published') return 'published';
  if (params.existingBookStatus === 'published') return 'published';
  return 'draft';
}

export function extractLessonReviewMetadata(sourceReference: unknown): {
  needsReview: boolean;
  reviewNote: string | null;
} {
  if (!sourceReference) {
    return { needsReview: false, reviewNote: null };
  }
  try {
    const parsed = (
      typeof sourceReference === 'string' ? JSON.parse(sourceReference) : sourceReference
    ) as {
      needsReview?: unknown;
      reviewNote?: unknown;
    };
    const needsReview = Boolean(parsed?.needsReview);
    const reviewNote =
      typeof parsed?.reviewNote === 'string' && parsed.reviewNote.trim().length > 0
        ? parsed.reviewNote.trim()
        : null;
    return { needsReview: needsReview || Boolean(reviewNote), reviewNote };
  } catch {
    return { needsReview: false, reviewNote: null };
  }
}

export function buildPdfPageFragmentUrl(downloadUrl: string, startPage?: number | null): string {
  const base = String(downloadUrl || '').trim();
  if (!base) return '';
  const hasQuery = base.includes('?');
  const inlineUrl = base.includes('inline=1')
    ? base
    : `${base}${hasQuery ? '&' : '?'}inline=1`;
  if (typeof startPage === 'number' && Number.isInteger(startPage) && startPage >= 1) {
    return `${inlineUrl}#page=${startPage}`;
  }
  return inlineUrl;
}
