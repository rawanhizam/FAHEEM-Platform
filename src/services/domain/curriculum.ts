export interface GradeLevelDefinition {
  orderIndex: number;
  code: string;
  name: string;
  stage: 'elementary' | 'middle' | 'high';
}

export const GRADE_LEVEL_DEFINITIONS: GradeLevelDefinition[] = [
  { orderIndex: 1, code: 'grade_1', name: 'الصف الأول', stage: 'elementary' },
  { orderIndex: 2, code: 'grade_2', name: 'الصف الثاني', stage: 'elementary' },
  { orderIndex: 3, code: 'grade_3', name: 'الصف الثالث', stage: 'elementary' },
  { orderIndex: 4, code: 'grade_4', name: 'الصف الرابع', stage: 'elementary' },
  { orderIndex: 5, code: 'grade_5', name: 'الصف الخامس', stage: 'elementary' },
  { orderIndex: 6, code: 'grade_6', name: 'الصف السادس', stage: 'elementary' },
  { orderIndex: 7, code: 'grade_7', name: 'الصف السابع', stage: 'middle' },
  { orderIndex: 8, code: 'grade_8', name: 'الصف الثامن', stage: 'middle' },
  { orderIndex: 9, code: 'grade_9', name: 'الصف التاسع', stage: 'middle' },
  { orderIndex: 10, code: 'grade_10', name: 'الصف الأول الثانوي', stage: 'high' },
  { orderIndex: 11, code: 'grade_11', name: 'الصف الثاني الثانوي', stage: 'high' },
  { orderIndex: 12, code: 'grade_12', name: 'الصف الثالث الثانوي', stage: 'high' },
];

export const TERM_DEFINITIONS = [
  {
    termNumber: 1,
    name: 'الفصل الدراسي الأول (الترم الأول)',
    shortName: 'الترم الأول',
  },
  {
    termNumber: 2,
    name: 'الفصل الدراسي الثاني (الترم الثاني)',
    shortName: 'الترم الثاني',
  },
] as const;

export const MAX_LIBRARY_FILE_BYTES = 50 * 1024 * 1024; // 50 MB

const ALLOWED_LIBRARY_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.doc',
  '.pptx',
  '.ppt',
  '.xlsx',
  '.xls',
  '.txt',
  '.md',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.zip',
]);

export type MediaAssetKind =
  | 'full_book'
  | 'lesson_file'
  | 'summary'
  | 'worksheet'
  | 'exercise';

export type LearningResourceType =
  | 'video'
  | 'explanation'
  | 'website'
  | 'helper_file'
  | 'external_activity';

export function matchGradeOrderFromText(rawText: string | null | undefined): number | null {
  const s = String(rawText || '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه');
  if (!s) return null;

  // High school (check before generic first/second/third)
  if (
    s.includes('الاول الثانوي') ||
    s.includes('اول ثانوي') ||
    s.includes('عاشر') ||
    /\b(g10|grade\s*10|10)\b/.test(s)
  ) {
    return 10;
  }
  if (
    s.includes('الثاني الثانوي') ||
    s.includes('ثاني ثانوي') ||
    s.includes('حادي عشر') ||
    /\b(g11|grade\s*11|11)\b/.test(s)
  ) {
    return 11;
  }
  if (
    s.includes('الثالث الثانوي') ||
    s.includes('ثالث ثانوي') ||
    s.includes('ثاني عشر') ||
    s.includes('توجيهي') ||
    /\b(g12|grade\s*12|12)\b/.test(s)
  ) {
    return 12;
  }

  // Grades 1..9
  const rules: Array<[number, RegExp]> = [
    [9, /(التاسع|تاسع|\bg9\b|\bgrade\s*9\b|\b9\b)/],
    [8, /(الثامن|ثامن|\bg8\b|\bgrade\s*8\b|\b8\b)/],
    [7, /(السابع|سابع|\bg7\b|\bgrade\s*7\b|\b7\b)/],
    [6, /(السادس|سادس|\bg6\b|\bgrade\s*6\b|\b6\b)/],
    [5, /(الخامس|خامس|\bg5\b|\bgrade\s*5\b|\b5\b)/],
    [4, /(الرابع|رابع|\bg4\b|\bgrade\s*4\b|\b4\b)/],
    [3, /(الثالث|ثالث|\bg3\b|\bgrade\s*3\b|\b3\b)/],
    [2, /(الثاني|ثاني|\bg2\b|\bgrade\s*2\b|\b2\b)/],
    [1, /(الاول|اول|\bg1\b|\bgrade\s*1\b|\b1\b)/],
  ];

  for (const [order, rx] of rules) {
    if (rx.test(s)) return order;
  }
  return null;
}

export function validateExternalResourceUrl(rawUrl: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'يرجى إدخال رابط المصدر.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalized: '', error: 'صيغة الرابط غير صالحة. يجب أن يبدأ بـ https://' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, normalized: '', error: 'يُسمح فقط بروابط http أو https الآمنة.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return { valid: false, normalized: '', error: 'لا يُسمح باستخدام عناوين شبكة محلية أو داخلية.' };
  }
  return { valid: true, normalized: parsed.toString() };
}

export function validateLibraryUploadFile(params: {
  filename: string;
  sizeBytes: number;
}): { valid: boolean; ext: string; error?: string } {
  const name = String(params.filename || '').trim();
  if (!name) {
    return { valid: false, ext: '', error: 'اسم الملف مطلوب.' };
  }
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? name.slice(dotIdx).toLowerCase() : '';
  if (!ext || !ALLOWED_LIBRARY_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      ext,
      error: 'نوع الملف غير مدعوم. يُسمح بملفات PDF وWord وPowerPoint وExcel والملفات النصية والصور وZIP.',
    };
  }
  if (params.sizeBytes <= 0) {
    return { valid: false, ext, error: 'الملف المرفوع فارغ.' };
  }
  if (params.sizeBytes > MAX_LIBRARY_FILE_BYTES) {
    return { valid: false, ext, error: 'الحد الأقصى لحجم الملف هو 50 ميجابايت.' };
  }
  return { valid: true, ext };
}

export function isSafeStorageKey(storageKey: string): boolean {
  const trimmed = String(storageKey || '').trim();
  if (!trimmed) return false;
  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('\0')) {
    return false;
  }
  return /^[a-zA-Z0-9._-]+$/.test(trimmed);
}

export interface StudentEnrollmentRule {
  gradeLevelId: number;
  academicTermId?: number | null;
  subjectId?: number | null;
  accessType: string;
  status: string;
}

export function canStudentAccessCurriculumItem(params: {
  isEditor: boolean;
  studentGradeLevelId: number | null;
  enrollments: StudentEnrollmentRule[];
  item: {
    gradeLevelId: number | null;
    academicTermId?: number | null;
    subjectId?: number | null;
    status: string;
  };
}): boolean {
  if (params.isEditor) {
    return true;
  }
  if (params.item.status !== 'published') {
    return false;
  }
  if (params.item.gradeLevelId === null) {
    return false;
  }
  if (params.studentGradeLevelId !== null && params.item.gradeLevelId === params.studentGradeLevelId) {
    return true;
  }
  return params.enrollments.some((e) => {
    if (e.status !== 'active') return false;
    if (e.gradeLevelId !== params.item.gradeLevelId) return false;
    if (e.academicTermId && params.item.academicTermId && e.academicTermId !== params.item.academicTermId) {
      return false;
    }
    if (e.subjectId && params.item.subjectId && e.subjectId !== params.item.subjectId) {
      return false;
    }
    return true;
  });
}

export function formatFileSizeArabic(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 بايت';
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ك.ب`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} م.ب`;
}
