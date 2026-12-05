import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { eq } from 'drizzle-orm';
import { getStorage } from 'firebase-admin/storage';
import '../../lib/firebase-admin.ts';
import { db } from '../../db/index.ts';
import { mediaAssetBlobs, mediaAssets } from '../../db/schema.ts';
import { isSafeStorageKey } from '../domain/curriculum.ts';

export type StorageProviderMode = 'gcs' | 'cloudsql_blob';

const LOCAL_UPLOADS_DIR = path.resolve(process.cwd(), 'storage', 'library_uploads');

let cachedBucketName: string | null | undefined;
let bucketCheckPromise: Promise<string | null> | null = null;

function readConfiguredBucketName(): string | null {
  const fromEnv =
    process.env.GCS_BUCKET?.trim() ||
    process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
    '';
  if (fromEnv) return fromEnv;
  try {
    const cfg = JSON.parse(
      fs.readFileSync(
        new URL('../../../firebase-applet-config.json', import.meta.url),
        'utf8'
      )
    ) as { storageBucket?: string };
    return cfg.storageBucket?.trim() || null;
  } catch {
    return null;
  }
}

export async function resolveActiveGcsBucketName(): Promise<string | null> {
  if (cachedBucketName !== undefined) {
    return cachedBucketName;
  }
  if (!bucketCheckPromise) {
    bucketCheckPromise = (async () => {
      const candidate = readConfiguredBucketName();
      if (!candidate) {
        cachedBucketName = null;
        return null;
      }
      try {
        const bucket = getStorage().bucket(candidate);
        const [exists] = await bucket.exists();
        if (!exists) {
          cachedBucketName = null;
          return null;
        }
        cachedBucketName = candidate;
        return candidate;
      } catch {
        cachedBucketName = null;
        return null;
      }
    })();
  }
  return bucketCheckPromise;
}

export async function getStorageStatus(): Promise<{
  mode: StorageProviderMode;
  bucketName: string | null;
}> {
  const bucketName = await resolveActiveGcsBucketName();
  return {
    mode: bucketName ? 'gcs' : 'cloudsql_blob',
    bucketName,
  };
}

export interface PersistentFileVerificationResult {
  ok: boolean;
  storageProvider: StorageProviderMode;
  verifiedBytes: number | null;
  verifiedSha256: string | null;
  hasValidPdfHeader?: boolean;
  error?: string;
}

export async function verifyPersistentFile(params: {
  storageKey: string;
  storageProvider?: StorageProviderMode | string | null;
  expectedSizeBytes: number;
  expectedSha256: string;
  requirePdfHeader?: boolean;
}): Promise<PersistentFileVerificationResult> {
  const provider: StorageProviderMode =
    params.storageProvider === 'gcs' ? 'gcs' : 'cloudsql_blob';

  if (!isSafeStorageKey(params.storageKey)) {
    return {
      ok: false,
      storageProvider: provider,
      verifiedBytes: null,
      verifiedSha256: null,
      error: 'مفتاح التخزين غير صالح أثناء التحقق.',
    };
  }

  if (provider === 'gcs') {
    const gcsBucketName = await resolveActiveGcsBucketName();
    if (!gcsBucketName) {
      return {
        ok: false,
        storageProvider: 'gcs',
        verifiedBytes: null,
        verifiedSha256: null,
        error: 'حاوية التخزين السحابي غير متاحة أثناء التحقق من الملف.',
      };
    }
    try {
      const file = getStorage()
        .bucket(gcsBucketName)
        .file(`library_uploads/${params.storageKey}`);
      const [exists] = await file.exists();
      if (!exists) {
        return {
          ok: false,
          storageProvider: 'gcs',
          verifiedBytes: null,
          verifiedSha256: null,
          error: 'الملف غير موجود في التخزين السحابي بعد الحفظ.',
        };
      }
      const [meta] = await file.getMetadata();
      const verifiedBytes = Number(meta.size || 0);
      let hasValidPdfHeader: boolean | undefined;
      if (params.requirePdfHeader) {
        const [headBuf] = await file.download({ start: 0, end: 23 });
        hasValidPdfHeader = headBuf.toString('latin1').includes('%PDF-');
      }
      const metaSha =
        typeof meta.metadata?.sha256 === 'string' ? meta.metadata.sha256 : params.expectedSha256;

      if (verifiedBytes !== params.expectedSizeBytes) {
        return {
          ok: false,
          storageProvider: 'gcs',
          verifiedBytes,
          verifiedSha256: metaSha,
          hasValidPdfHeader,
          error: `حجم الملف في التخزين السحابي (${verifiedBytes}) لا يطابق الحجم المتوقع (${params.expectedSizeBytes}).`,
        };
      }
      if (params.requirePdfHeader && !hasValidPdfHeader) {
        return {
          ok: false,
          storageProvider: 'gcs',
          verifiedBytes,
          verifiedSha256: metaSha,
          hasValidPdfHeader: false,
          error: 'الملف المحفوظ في التخزين السحابي لا يحتوي على ترويسة PDF صالحة.',
        };
      }
      return {
        ok: true,
        storageProvider: 'gcs',
        verifiedBytes,
        verifiedSha256: metaSha,
        hasValidPdfHeader,
      };
    } catch (err) {
      return {
        ok: false,
        storageProvider: 'gcs',
        verifiedBytes: null,
        verifiedSha256: null,
        error: `فشل التحقق من الملف في التخزين السحابي: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  // Cloud SQL blob verification (reads back metadata + real persisted byte length & header)
  const blobRows = await db
    .select({
      sizeBytes: mediaAssetBlobs.sizeBytes,
      sha256: mediaAssetBlobs.sha256,
      data: mediaAssetBlobs.data,
    })
    .from(mediaAssetBlobs)
    .where(eq(mediaAssetBlobs.storageKey, params.storageKey))
    .limit(1);

  const row = blobRows[0];
  if (!row || !row.data) {
    return {
      ok: false,
      storageProvider: 'cloudsql_blob',
      verifiedBytes: null,
      verifiedSha256: null,
      error: 'لم يُعثر على بيانات الملف في جدول التخزين الدائم بعد الحفظ.',
    };
  }

  const persistedBuf = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
  const actualBytes = persistedBuf.length;
  const actualSha256 = crypto.createHash('sha256').update(persistedBuf).digest('hex');
  const hasValidPdfHeader = params.requirePdfHeader
    ? persistedBuf.subarray(0, Math.min(persistedBuf.length, 24)).toString('latin1').includes('%PDF-')
    : undefined;

  if (actualBytes !== params.expectedSizeBytes || row.sizeBytes !== params.expectedSizeBytes) {
    return {
      ok: false,
      storageProvider: 'cloudsql_blob',
      verifiedBytes: actualBytes,
      verifiedSha256: actualSha256,
      hasValidPdfHeader,
      error: `حجم البيانات المخزّنة (${actualBytes}) لا يطابق حجم الملف المرفوع (${params.expectedSizeBytes}).`,
    };
  }

  if (actualSha256 !== params.expectedSha256) {
    return {
      ok: false,
      storageProvider: 'cloudsql_blob',
      verifiedBytes: actualBytes,
      verifiedSha256: actualSha256,
      hasValidPdfHeader,
      error: 'فشل التحقق من بصمة سلامة الملف (SHA-256) بعد الحفظ في قاعدة البيانات.',
    };
  }

  if (params.requirePdfHeader && !hasValidPdfHeader) {
    return {
      ok: false,
      storageProvider: 'cloudsql_blob',
      verifiedBytes: actualBytes,
      verifiedSha256: actualSha256,
      hasValidPdfHeader: false,
      error: 'الملف المسترجع من التخزين لا يحتوي على ترويسة PDF صالحة.',
    };
  }

  return {
    ok: true,
    storageProvider: 'cloudsql_blob',
    verifiedBytes: actualBytes,
    verifiedSha256: actualSha256,
    hasValidPdfHeader,
  };
}

export async function savePersistentFile(params: {
  storageKey: string;
  buffer: Buffer;
  mimeType: string;
  requirePdfHeader?: boolean;
}): Promise<{ storageProvider: StorageProviderMode; sha256: string; sizeBytes: number; verified: true }> {
  if (!isSafeStorageKey(params.storageKey)) {
    throw new Error('مفتاح التخزين غير صالح.');
  }
  if (!params.buffer || params.buffer.length === 0) {
    throw new Error('بيانات الملف فارغة ولا يمكن تخزينها.');
  }
  const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const sizeBytes = params.buffer.length;
  const gcsBucketName = await resolveActiveGcsBucketName();
  const requirePdfHeader =
    params.requirePdfHeader ??
    (params.mimeType?.toLowerCase() === 'application/pdf' ||
      params.storageKey.toLowerCase().endsWith('.pdf'));

  if (gcsBucketName) {
    const bucket = getStorage().bucket(gcsBucketName);
    const objectFile = bucket.file(`library_uploads/${params.storageKey}`);
    await objectFile.save(params.buffer, {
      resumable: false,
      contentType: params.mimeType || 'application/octet-stream',
      metadata: {
        cacheControl: 'private, max-age=0, no-store',
        metadata: { sha256 },
      },
    });
    const check = await verifyPersistentFile({
      storageKey: params.storageKey,
      storageProvider: 'gcs',
      expectedSizeBytes: sizeBytes,
      expectedSha256: sha256,
      requirePdfHeader,
    });
    if (!check.ok) {
      throw new Error(check.error || 'فشل التحقق من حفظ الملف في التخزين السحابي.');
    }
    return { storageProvider: 'gcs', sha256, sizeBytes, verified: true };
  }

  await db
    .insert(mediaAssetBlobs)
    .values({
      storageKey: params.storageKey,
      mimeType: params.mimeType || 'application/octet-stream',
      sizeBytes,
      sha256,
      data: params.buffer,
    })
    .onConflictDoUpdate({
      target: mediaAssetBlobs.storageKey,
      set: {
        mimeType: params.mimeType || 'application/octet-stream',
        sizeBytes,
        sha256,
        data: params.buffer,
      },
    });

  const check = await verifyPersistentFile({
    storageKey: params.storageKey,
    storageProvider: 'cloudsql_blob',
    expectedSizeBytes: sizeBytes,
    expectedSha256: sha256,
    requirePdfHeader,
  });
  if (!check.ok) {
    throw new Error(check.error || 'فشل التحقق من حفظ الملف في التخزين الدائم.');
  }

  return { storageProvider: 'cloudsql_blob', sha256, sizeBytes, verified: true };
}

export async function readPersistentFile(params: {
  storageKey: string;
  storageProvider?: string | null;
}): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (!isSafeStorageKey(params.storageKey)) {
    return null;
  }

  const gcsBucketName = await resolveActiveGcsBucketName();
  if (gcsBucketName && (params.storageProvider === 'gcs' || !params.storageProvider)) {
    try {
      const file = getStorage()
        .bucket(gcsBucketName)
        .file(`library_uploads/${params.storageKey}`);
      const [exists] = await file.exists();
      if (exists) {
        const [meta] = await file.getMetadata();
        const [buffer] = await file.download();
        return {
          buffer,
          mimeType: meta.contentType || 'application/octet-stream',
        };
      }
    } catch {
      // fall through to Cloud SQL blob table
    }
  }

  const blobRows = await db
    .select()
    .from(mediaAssetBlobs)
    .where(eq(mediaAssetBlobs.storageKey, params.storageKey))
    .limit(1);
  if (blobRows[0]?.data) {
    return {
      buffer: Buffer.isBuffer(blobRows[0].data)
        ? blobRows[0].data
        : Buffer.from(blobRows[0].data),
      mimeType: blobRows[0].mimeType || 'application/octet-stream',
    };
  }

  // Legacy local disk fallback + transparent promotion to persistent storage
  const localPath = path.resolve(LOCAL_UPLOADS_DIR, params.storageKey);
  if (
    localPath.startsWith(LOCAL_UPLOADS_DIR + path.sep) &&
    fs.existsSync(localPath)
  ) {
    const buffer = fs.readFileSync(localPath);
    try {
      const saved = await savePersistentFile({
        storageKey: params.storageKey,
        buffer,
        mimeType: 'application/octet-stream',
      });
      await db
        .update(mediaAssets)
        .set({ storageProvider: saved.storageProvider })
        .where(eq(mediaAssets.storageKey, params.storageKey));
    } catch {
      // ignore backfill failure on read path
    }
    return { buffer, mimeType: 'application/octet-stream' };
  }

  return null;
}

export async function deletePersistentFile(storageKey: string): Promise<void> {
  if (!isSafeStorageKey(storageKey)) return;

  const gcsBucketName = await resolveActiveGcsBucketName();
  if (gcsBucketName) {
    try {
      await getStorage()
        .bucket(gcsBucketName)
        .file(`library_uploads/${storageKey}`)
        .delete({ ignoreNotFound: true });
    } catch {
      // ignore
    }
  }

  await db
    .delete(mediaAssetBlobs)
    .where(eq(mediaAssetBlobs.storageKey, storageKey));

  const localPath = path.resolve(LOCAL_UPLOADS_DIR, storageKey);
  if (
    localPath.startsWith(LOCAL_UPLOADS_DIR + path.sep) &&
    fs.existsSync(localPath)
  ) {
    try {
      fs.unlinkSync(localPath);
    } catch {
      // ignore
    }
  }
}

export async function migrateLocalUploadsToPersistentStorage(): Promise<void> {
  if (!fs.existsSync(LOCAL_UPLOADS_DIR)) return;
  const entries = fs.readdirSync(LOCAL_UPLOADS_DIR);
  for (const entry of entries) {
    if (!isSafeStorageKey(entry)) continue;
    const localPath = path.resolve(LOCAL_UPLOADS_DIR, entry);
    if (!localPath.startsWith(LOCAL_UPLOADS_DIR + path.sep)) continue;
    if (!fs.statSync(localPath).isFile()) continue;

    const existingBlob = await db
      .select({ id: mediaAssetBlobs.id })
      .from(mediaAssetBlobs)
      .where(eq(mediaAssetBlobs.storageKey, entry))
      .limit(1);

    const gcsBucketName = await resolveActiveGcsBucketName();
    if (existingBlob[0] && !gcsBucketName) {
      continue;
    }

    const assetRow = await db
      .select({ id: mediaAssets.id, mimeType: mediaAssets.mimeType, storageProvider: mediaAssets.storageProvider })
      .from(mediaAssets)
      .where(eq(mediaAssets.storageKey, entry))
      .limit(1);

    if (gcsBucketName && assetRow[0]?.storageProvider === 'gcs') {
      continue;
    }

    const buffer = fs.readFileSync(localPath);
    const saved = await savePersistentFile({
      storageKey: entry,
      buffer,
      mimeType: assetRow[0]?.mimeType || 'application/octet-stream',
    });

    if (assetRow[0]) {
      await db
        .update(mediaAssets)
        .set({ storageProvider: saved.storageProvider })
        .where(eq(mediaAssets.id, assetRow[0].id));
    }
  }
}
