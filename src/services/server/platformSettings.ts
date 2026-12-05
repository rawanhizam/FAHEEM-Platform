import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { platformSettings } from '../../db/schema.ts';

export interface RuntimePlatformSettings {
  platformName: string;
  supportEmail: string;
  supportPhone: string;
  defaultAcademicYear: string;
  allowSelfRegistration: boolean;
  requireContentReviewBeforePublish: boolean;
  maintenanceMode: boolean;
  autoSyncIntervalSeconds: number;
  defaultAiQuotaDaily: number;
  allowExternalAiProcessing: boolean;
}

export const DEFAULT_RUNTIME_PLATFORM_SETTINGS: RuntimePlatformSettings = {
  platformName: 'فهيم AI',
  supportEmail: '',
  supportPhone: '',
  defaultAcademicYear: '2026-2027',
  allowSelfRegistration: true,
  requireContentReviewBeforePublish: true,
  maintenanceMode: false,
  autoSyncIntervalSeconds: 25,
  defaultAiQuotaDaily: 50,
  allowExternalAiProcessing: true,
};

let cachedSettings: RuntimePlatformSettings | null = null;
let cacheExpiresAt = 0;

export function invalidatePlatformSettingsCache(): void {
  cachedSettings = null;
  cacheExpiresAt = 0;
}

export async function getRuntimePlatformSettings(): Promise<RuntimePlatformSettings> {
  const now = Date.now();
  if (cachedSettings && now < cacheExpiresAt) {
    return cachedSettings;
  }

  try {
    const rows = await db
      .select({ valueJson: platformSettings.valueJson })
      .from(platformSettings)
      .where(eq(platformSettings.key, 'general'))
      .limit(1);

    const raw = (rows[0]?.valueJson || {}) as Partial<RuntimePlatformSettings>;
    const merged: RuntimePlatformSettings = {
      platformName:
        typeof raw.platformName === 'string' && raw.platformName.trim()
          ? raw.platformName.trim()
          : DEFAULT_RUNTIME_PLATFORM_SETTINGS.platformName,
      supportEmail: typeof raw.supportEmail === 'string' ? raw.supportEmail : '',
      supportPhone: typeof raw.supportPhone === 'string' ? raw.supportPhone : '',
      defaultAcademicYear:
        typeof raw.defaultAcademicYear === 'string' && raw.defaultAcademicYear.trim()
          ? raw.defaultAcademicYear.trim()
          : DEFAULT_RUNTIME_PLATFORM_SETTINGS.defaultAcademicYear,
      allowSelfRegistration:
        typeof raw.allowSelfRegistration === 'boolean'
          ? raw.allowSelfRegistration
          : DEFAULT_RUNTIME_PLATFORM_SETTINGS.allowSelfRegistration,
      requireContentReviewBeforePublish:
        typeof raw.requireContentReviewBeforePublish === 'boolean'
          ? raw.requireContentReviewBeforePublish
          : DEFAULT_RUNTIME_PLATFORM_SETTINGS.requireContentReviewBeforePublish,
      maintenanceMode:
        typeof raw.maintenanceMode === 'boolean'
          ? raw.maintenanceMode
          : DEFAULT_RUNTIME_PLATFORM_SETTINGS.maintenanceMode,
      autoSyncIntervalSeconds:
        typeof raw.autoSyncIntervalSeconds === 'number' &&
        Number.isFinite(raw.autoSyncIntervalSeconds)
          ? Math.max(10, Math.min(300, Math.round(raw.autoSyncIntervalSeconds)))
          : DEFAULT_RUNTIME_PLATFORM_SETTINGS.autoSyncIntervalSeconds,
      defaultAiQuotaDaily:
        typeof raw.defaultAiQuotaDaily === 'number' && Number.isFinite(raw.defaultAiQuotaDaily)
          ? Math.max(5, Math.min(10000, Math.round(raw.defaultAiQuotaDaily)))
          : DEFAULT_RUNTIME_PLATFORM_SETTINGS.defaultAiQuotaDaily,
      allowExternalAiProcessing:
        typeof raw.allowExternalAiProcessing === 'boolean'
          ? raw.allowExternalAiProcessing
          : DEFAULT_RUNTIME_PLATFORM_SETTINGS.allowExternalAiProcessing,
    };

    cachedSettings = merged;
    cacheExpiresAt = now + 5000;
    return merged;
  } catch {
    return DEFAULT_RUNTIME_PLATFORM_SETTINGS;
  }
}

export async function assertExternalAiProcessingAllowed(): Promise<
  { allowed: true } | { allowed: false; error: string }
> {
  const settings = await getRuntimePlatformSettings();
  if (!settings.allowExternalAiProcessing) {
    return {
      allowed: false,
      error:
        'تم إيقاف المعالجة السحابية للذكاء الاصطناعي مؤقتاً من قِبل مسؤول المنصة وفق إعدادات الخصوصية.',
    };
  }
  return { allowed: true };
}
