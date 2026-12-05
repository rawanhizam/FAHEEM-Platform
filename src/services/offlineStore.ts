import { apiFetch, fetchProtectedBlob } from '../lib/api';
import {
  buildSanitizedOfflineLessonPack,
  computeOfflineStorageSummary,
  MAX_OFFLINE_PDF_BYTES,
  mergeOfflineProgressQueue,
  type OfflineLessonAttachmentMeta,
  type OfflineLessonPack,
  type OfflineProgressEvent,
} from './domain/offlineLearning';
import type { LessonDetail, LearningResourceItem, MediaAssetItem } from '../types';

const DB_NAME = 'faheem_offline_learning_v1';
const DB_VERSION = 1;
const STORE_LESSONS = 'lesson_packs';
const STORE_BLOBS = 'lesson_blobs';
const STORE_QUEUE = 'progress_queue';

interface StoredLessonRecord {
  key: string; // `${userId}:${lessonId}`
  userId: number;
  lessonId: number;
  pack: OfflineLessonPack;
}

interface StoredBlobRecord {
  key: string; // `${userId}:${lessonId}`
  userId: number;
  lessonId: number;
  mimeType: string;
  blob: Blob;
}

interface StoredQueueRecord {
  userId: number;
  events: OfflineProgressEvent[];
  lastSyncedAt: string | null;
}

const listeners = new Set<() => void>();

export function subscribeOfflineStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyOfflineChange(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber error
    }
  }
}

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('المتصفح لا يدعم التخزين المحلي للدراسة دون اتصال (IndexedDB).'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_LESSONS)) {
        const s = db.createObjectStore(STORE_LESSONS, { keyPath: 'key' });
        s.createIndex('userId', 'userId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        const s = db.createObjectStore(STORE_BLOBS, { keyPath: 'key' });
        s.createIndex('userId', 'userId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'userId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('تعذر فتح مخزن التعلم دون اتصال.'));
  });
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('فشلت عملية التخزين المحلي.'));
  });
}

function waitTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('فشل إتمام عملية التخزين المحلي.'));
    tx.onabort = () => reject(tx.error || new Error('تم إلغاء عملية التخزين المحلي.'));
  });
}

export async function downloadLessonForOffline(params: {
  userId: number;
  lessonId: number;
  subjectTitle: string;
  gradeName: string;
  allowUnpublishedForEditor?: boolean;
}): Promise<OfflineLessonPack> {
  const detail = await apiFetch<{
    lesson: LessonDetail;
    assets?: MediaAssetItem[];
    resources?: LearningResourceItem[];
  }>(`/api/content/lessons/${params.lessonId}`);

  let pdfBlob: Blob | null = null;
  let pdfMeta: OfflineLessonAttachmentMeta | null = null;

  const pdfAsset = detail.lesson.lessonPdfAsset;
  if (pdfAsset && pdfAsset.downloadUrl && pdfAsset.sizeBytes <= MAX_OFFLINE_PDF_BYTES) {
    try {
      const blob = await fetchProtectedBlob(pdfAsset.downloadUrl);
      if (blob.size > 0 && blob.size <= MAX_OFFLINE_PDF_BYTES) {
        pdfBlob = blob;
        pdfMeta = {
          assetId: pdfAsset.id,
          title: pdfAsset.title,
          originalFilename: pdfAsset.originalFilename,
          mimeType: pdfAsset.mimeType || 'application/pdf',
          sizeBytes: blob.size,
        };
      }
    } catch {
      // Lesson text is still saved cleanly even if optional PDF fails
      pdfBlob = null;
      pdfMeta = null;
    }
  }

  const built = buildSanitizedOfflineLessonPack({
    lesson: detail.lesson,
    subjectTitle: params.subjectTitle,
    gradeName: params.gradeName,
    pdfMeta,
    pdfByteLength: pdfBlob?.size ?? 0,
    resources: detail.resources || [],
    allowUnpublishedForEditor: params.allowUnpublishedForEditor,
  });

  if (!built.ok) {
    throw new Error(built.error);
  }

  const db = await openOfflineDb();
  const key = `${params.userId}:${params.lessonId}`;
  const tx = db.transaction([STORE_LESSONS, STORE_BLOBS], 'readwrite');
  const lessonStore = tx.objectStore(STORE_LESSONS);
  const blobStore = tx.objectStore(STORE_BLOBS);

  lessonStore.put({
    key,
    userId: params.userId,
    lessonId: params.lessonId,
    pack: built.pack,
  } satisfies StoredLessonRecord);

  if (pdfBlob && pdfMeta) {
    blobStore.put({
      key,
      userId: params.userId,
      lessonId: params.lessonId,
      mimeType: pdfMeta.mimeType,
      blob: pdfBlob,
    } satisfies StoredBlobRecord);
  } else {
    blobStore.delete(key);
  }

  await waitTransaction(tx);
  db.close();
  notifyOfflineChange();
  return built.pack;
}

export async function listOfflineLessonsForUser(userId: number): Promise<OfflineLessonPack[]> {
  if (!isIndexedDbAvailable() || !userId) return [];
  try {
    const db = await openOfflineDb();
    const tx = db.transaction([STORE_LESSONS], 'readonly');
    const idx = tx.objectStore(STORE_LESSONS).index('userId');
    const rows = (await idbRequest(idx.getAll(userId))) as StoredLessonRecord[];
    db.close();
    return rows
      .map((r) => r.pack)
      .sort(
        (a, b) =>
          new Date(b.downloadedAt).getTime() - new Date(a.downloadedAt).getTime()
      );
  } catch {
    return [];
  }
}

export async function getOfflineLessonForUser(
  userId: number,
  lessonId: number
): Promise<{ pack: OfflineLessonPack; pdfBlob: Blob | null } | null> {
  if (!isIndexedDbAvailable() || !userId) return null;
  try {
    const db = await openOfflineDb();
    const key = `${userId}:${lessonId}`;
    const tx = db.transaction([STORE_LESSONS, STORE_BLOBS], 'readonly');
    const lessonRec = (await idbRequest(
      tx.objectStore(STORE_LESSONS).get(key)
    )) as StoredLessonRecord | undefined;
    if (!lessonRec) {
      db.close();
      return null;
    }
    const blobRec = (await idbRequest(
      tx.objectStore(STORE_BLOBS).get(key)
    )) as StoredBlobRecord | undefined;
    db.close();
    return {
      pack: lessonRec.pack,
      pdfBlob: blobRec?.blob ?? null,
    };
  } catch {
    return null;
  }
}

export async function deleteOfflineLessonForUser(
  userId: number,
  lessonId: number
): Promise<void> {
  if (!isIndexedDbAvailable() || !userId) return;
  const db = await openOfflineDb();
  const key = `${userId}:${lessonId}`;
  const tx = db.transaction([STORE_LESSONS, STORE_BLOBS], 'readwrite');
  tx.objectStore(STORE_LESSONS).delete(key);
  tx.objectStore(STORE_BLOBS).delete(key);
  await waitTransaction(tx);
  db.close();
  notifyOfflineChange();
}

export async function enqueueOfflineLessonCompletion(
  userId: number,
  lessonId: number,
  completed: boolean
): Promise<OfflineProgressEvent[]> {
  const db = await openOfflineDb();
  const nowIso = new Date().toISOString();
  const key = `${userId}:${lessonId}`;
  const tx = db.transaction([STORE_QUEUE, STORE_LESSONS], 'readwrite');
  const queueStore = tx.objectStore(STORE_QUEUE);
  const lessonStore = tx.objectStore(STORE_LESSONS);

  const existingQueue = (await idbRequest(queueStore.get(userId))) as StoredQueueRecord | undefined;
  const incoming: OfflineProgressEvent = {
    clientEventId: `off_${lessonId}_${Date.now()}`,
    lessonId,
    completed,
    recordedAt: nowIso,
  };
  const mergedEvents = mergeOfflineProgressQueue(existingQueue?.events || [], incoming);

  queueStore.put({
    userId,
    events: mergedEvents,
    lastSyncedAt: existingQueue?.lastSyncedAt ?? null,
  } satisfies StoredQueueRecord);

  // Optimistically update local downloaded pack completion state
  const existingLesson = (await idbRequest(lessonStore.get(key))) as StoredLessonRecord | undefined;
  if (existingLesson) {
    lessonStore.put({
      ...existingLesson,
      pack: {
        ...existingLesson.pack,
        completed,
      },
    });
  }

  await waitTransaction(tx);
  db.close();
  notifyOfflineChange();
  return mergedEvents;
}

export async function getOfflineProgressQueueState(userId: number): Promise<{
  pendingEvents: OfflineProgressEvent[];
  lastSyncedAt: string | null;
}> {
  if (!isIndexedDbAvailable() || !userId) {
    return { pendingEvents: [], lastSyncedAt: null };
  }
  try {
    const db = await openOfflineDb();
    const tx = db.transaction([STORE_QUEUE], 'readonly');
    const rec = (await idbRequest(
      tx.objectStore(STORE_QUEUE).get(userId)
    )) as StoredQueueRecord | undefined;
    db.close();
    return {
      pendingEvents: rec?.events || [],
      lastSyncedAt: rec?.lastSyncedAt ?? null,
    };
  } catch {
    return { pendingEvents: [], lastSyncedAt: null };
  }
}

export async function syncPendingOfflineProgress(userId: number): Promise<{
  syncedCount: number;
  failedCount: number;
  lastSyncedAt: string | null;
}> {
  if (!isIndexedDbAvailable() || !userId || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { syncedCount: 0, failedCount: 0, lastSyncedAt: null };
  }

  const { pendingEvents, lastSyncedAt } = await getOfflineProgressQueueState(userId);
  if (pendingEvents.length === 0) {
    return { syncedCount: 0, failedCount: 0, lastSyncedAt };
  }

  const remaining: OfflineProgressEvent[] = [];
  let syncedCount = 0;

  for (const ev of pendingEvents) {
    try {
      await apiFetch(`/api/content/lessons/${ev.lessonId}/complete`, {
        method: 'POST',
        body: JSON.stringify({
          completed: ev.completed,
          source: 'offline_sync',
          completedAt: ev.recordedAt,
        }),
      });
      syncedCount += 1;
    } catch {
      remaining.push(ev);
    }
  }

  const syncedTimestamp = syncedCount > 0 ? new Date().toISOString() : lastSyncedAt;
  const db = await openOfflineDb();
  const tx = db.transaction([STORE_QUEUE], 'readwrite');
  tx.objectStore(STORE_QUEUE).put({
    userId,
    events: remaining,
    lastSyncedAt: syncedTimestamp,
  } satisfies StoredQueueRecord);
  await waitTransaction(tx);
  db.close();

  if (syncedCount > 0) {
    notifyOfflineChange();
  }

  return {
    syncedCount,
    failedCount: remaining.length,
    lastSyncedAt: syncedTimestamp,
  };
}

export async function getOfflineSummaryForUser(userId: number): Promise<{
  packs: OfflineLessonPack[];
  lessonCount: number;
  pdfCount: number;
  totalBytes: number;
  lastUpdatedAt: string | null;
  pendingSyncCount: number;
  lastProgressSyncedAt: string | null;
}> {
  const [packs, queue] = await Promise.all([
    listOfflineLessonsForUser(userId),
    getOfflineProgressQueueState(userId),
  ]);
  const summary = computeOfflineStorageSummary(packs);
  return {
    packs,
    ...summary,
    pendingSyncCount: queue.pendingEvents.length,
    lastProgressSyncedAt: queue.lastSyncedAt,
  };
}

/**
 * Security requirement: wipes all locally stored offline lessons, PDFs, and queued events
 * whenever the user logs out or their session expires, preventing data leakage on shared devices.
 */
export async function wipeAllOfflineLearningData(): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction([STORE_LESSONS, STORE_BLOBS, STORE_QUEUE], 'readwrite');
    tx.objectStore(STORE_LESSONS).clear();
    tx.objectStore(STORE_BLOBS).clear();
    tx.objectStore(STORE_QUEUE).clear();
    await waitTransaction(tx);
    db.close();
  } catch {
    // fallback: delete entire database
    try {
      window.indexedDB.deleteDatabase(DB_NAME);
    } catch {
      // ignore
    }
  }
  notifyOfflineChange();
}
