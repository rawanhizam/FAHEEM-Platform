export interface OfflineLessonDefinition {
  term: string;
  definition: string;
}

export interface OfflineLessonExample {
  title: string;
  content: string;
}

export interface OfflineLessonActivity {
  title: string;
  prompt: string;
  type: string;
}

export interface OfflineLessonResourceRef {
  id: number;
  title: string;
  resourceType: string;
  description: string;
  externalUrl: string;
}

export interface OfflineLessonAttachmentMeta {
  assetId: number;
  title: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
}

/**
 * Strictly sanitized educational lesson pack safe for opt-in local offline study.
 * Never contains auth tokens, passwords, guardian/student PII, or unpublished drafts.
 */
export interface OfflineLessonPack {
  lessonId: number;
  subjectId: number;
  subjectTitle: string;
  gradeName: string;
  title: string;
  description: string;
  objectives: string[];
  explanation: string;
  definitions: OfflineLessonDefinition[];
  examples: OfflineLessonExample[];
  activities: OfflineLessonActivity[];
  estimatedMinutes: number;
  version: number;
  completed: boolean;
  downloadedAt: string;
  lastSyncedAt: string;
  textSizeBytes: number;
  pdfSizeBytes: number;
  totalSizeBytes: number;
  hasPdfBlob: boolean;
  pdfMeta: OfflineLessonAttachmentMeta | null;
  resources: OfflineLessonResourceRef[];
}

export interface OfflineProgressEvent {
  clientEventId: string;
  lessonId: number;
  completed: boolean;
  recordedAt: string;
}

export const MAX_OFFLINE_PDF_BYTES = 20 * 1024 * 1024; // 20 MB cap per lesson PDF for mobile storage safety

export const OFFLINE_CAPABILITIES_SUMMARY = {
  availableOffline: [
    'قراءة الدروس التي قمت بتنزيلها مسبقاً بالكامل (الأهداف، الشرح، التعريفات، الأمثلة، والأنشطة).',
    'تصفح ملف PDF الخاص بالدرس إذا تم تنزيله ضمن حزمة الدرس.',
    'تسجيل إكمال الدرس دون اتصال ومزامنته تلقائياً فور عودة الإنترنت.',
  ],
  requiresInternet: [
    'الدروس والكتب التي لم يتم تنزيلها مسبقاً.',
    'مساعد فَهيم الذكي، المحادثة الصوتية الحية، وتوليد النماذج ثلاثية الأبعاد بالذكاء الاصطناعي.',
    'الاختبارات المعتمدة وإصدار الشهادات والإشعارات الفورية والمزامنة المباشرة بين الأجهزة.',
  ],
} as const;

export function estimateUtf8Bytes(input: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input).length;
  }
  return input.length * 2;
}

export function buildSanitizedOfflineLessonPack(params: {
  lesson: {
    id: number;
    subjectId: number;
    title: string;
    description?: string;
    objectives?: string[];
    explanation?: string;
    definitions?: OfflineLessonDefinition[];
    examples?: OfflineLessonExample[];
    activities?: OfflineLessonActivity[];
    estimatedMinutes?: number;
    status?: string;
    version?: number;
    completed?: boolean;
  };
  subjectTitle: string;
  gradeName: string;
  pdfMeta?: OfflineLessonAttachmentMeta | null;
  pdfByteLength?: number;
  resources?: Array<{
    id: number;
    title: string;
    resourceType: string;
    description?: string;
    externalUrl?: string;
  }>;
  allowUnpublishedForEditor?: boolean;
  nowIso?: string;
}): { ok: true; pack: OfflineLessonPack } | { ok: false; error: string } {
  const { lesson } = params;
  if (!params.allowUnpublishedForEditor && lesson.status && lesson.status !== 'published') {
    return {
      ok: false,
      error: 'لا يمكن تنزيل المسودات أو الدروس غير المنشورة للدراسة دون اتصال.',
    };
  }

  const nowIso = params.nowIso || new Date().toISOString();
  const cleanObjectives = Array.isArray(lesson.objectives)
    ? lesson.objectives.map((o) => String(o || '').trim()).filter(Boolean)
    : [];
  const cleanDefinitions = Array.isArray(lesson.definitions)
    ? lesson.definitions
        .map((d) => ({
          term: String(d?.term || '').trim(),
          definition: String(d?.definition || '').trim(),
        }))
        .filter((d) => d.term || d.definition)
    : [];
  const cleanExamples = Array.isArray(lesson.examples)
    ? lesson.examples
        .map((e) => ({
          title: String(e?.title || '').trim(),
          content: String(e?.content || '').trim(),
        }))
        .filter((e) => e.title || e.content)
    : [];
  const cleanActivities = Array.isArray(lesson.activities)
    ? lesson.activities
        .map((a) => ({
          title: String(a?.title || '').trim(),
          prompt: String(a?.prompt || '').trim(),
          type: String(a?.type || 'activity').trim(),
        }))
        .filter((a) => a.title || a.prompt)
    : [];
  const cleanResources: OfflineLessonResourceRef[] = Array.isArray(params.resources)
    ? params.resources.slice(0, 20).map((r) => ({
        id: Number(r.id),
        title: String(r.title || '').trim(),
        resourceType: String(r.resourceType || 'explanation'),
        description: String(r.description || '').trim(),
        externalUrl: String(r.externalUrl || '').trim(),
      }))
    : [];

  const textPayload = JSON.stringify({
    title: lesson.title,
    description: lesson.description || '',
    objectives: cleanObjectives,
    explanation: lesson.explanation || '',
    definitions: cleanDefinitions,
    examples: cleanExamples,
    activities: cleanActivities,
    resources: cleanResources,
  });
  const textSizeBytes = estimateUtf8Bytes(textPayload);
  const pdfSizeBytes =
    params.pdfMeta && typeof params.pdfByteLength === 'number' && params.pdfByteLength > 0
      ? Math.min(params.pdfByteLength, MAX_OFFLINE_PDF_BYTES)
      : 0;

  return {
    ok: true,
    pack: {
      lessonId: Number(lesson.id),
      subjectId: Number(lesson.subjectId),
      subjectTitle: String(params.subjectTitle || '').trim() || 'مادة دراسية',
      gradeName: String(params.gradeName || '').trim(),
      title: String(lesson.title || '').trim() || 'درس تعليمي',
      description: String(lesson.description || '').trim(),
      objectives: cleanObjectives,
      explanation: String(lesson.explanation || ''),
      definitions: cleanDefinitions,
      examples: cleanExamples,
      activities: cleanActivities,
      estimatedMinutes: Number(lesson.estimatedMinutes || 20),
      version: Number(lesson.version || 1),
      completed: Boolean(lesson.completed),
      downloadedAt: nowIso,
      lastSyncedAt: nowIso,
      textSizeBytes,
      pdfSizeBytes,
      totalSizeBytes: textSizeBytes + pdfSizeBytes,
      hasPdfBlob: pdfSizeBytes > 0 && Boolean(params.pdfMeta),
      pdfMeta: pdfSizeBytes > 0 && params.pdfMeta ? { ...params.pdfMeta, sizeBytes: pdfSizeBytes } : null,
      resources: cleanResources,
    },
  };
}

/**
 * Deduplicates and resolves conflicts in queued offline lesson completion events:
 * for the same lessonId, only the latest recorded event is kept to prevent redundant writes.
 */
export function mergeOfflineProgressQueue(
  existing: OfflineProgressEvent[],
  incoming: OfflineProgressEvent
): OfflineProgressEvent[] {
  const byLesson = new Map<number, OfflineProgressEvent>();
  for (const ev of existing) {
    byLesson.set(ev.lessonId, ev);
  }
  const prev = byLesson.get(incoming.lessonId);
  if (!prev || new Date(incoming.recordedAt).getTime() >= new Date(prev.recordedAt).getTime()) {
    byLesson.set(incoming.lessonId, incoming);
  }
  return Array.from(byLesson.values()).sort(
    (a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime()
  );
}

export function computeOfflineStorageSummary(packs: OfflineLessonPack[]): {
  lessonCount: number;
  pdfCount: number;
  totalBytes: number;
  lastUpdatedAt: string | null;
} {
  let totalBytes = 0;
  let pdfCount = 0;
  let latestMs = 0;
  let lastUpdatedAt: string | null = null;

  for (const p of packs) {
    totalBytes += Math.max(0, Number(p.totalSizeBytes || 0));
    if (p.hasPdfBlob) pdfCount += 1;
    const ms = new Date(p.lastSyncedAt || p.downloadedAt).getTime();
    if (Number.isFinite(ms) && ms > latestMs) {
      latestMs = ms;
      lastUpdatedAt = p.lastSyncedAt || p.downloadedAt;
    }
  }

  return {
    lessonCount: packs.length,
    pdfCount,
    totalBytes,
    lastUpdatedAt,
  };
}

export function formatOfflineStorageArabic(bytes: number): string {
  const safe = Math.max(0, Number(bytes || 0));
  if (safe < 1024) return `${safe} بايت`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} كيلوبايت`;
  return `${(safe / (1024 * 1024)).toFixed(2)} ميجابايت`;
}
