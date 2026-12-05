/**
 * Pure domain logic for FAHEEM AI PWA caching classification, version comparison,
 * reload-loop prevention, and safe-update eligibility.
 * Zero DOM/browser globals required so it can be deterministically unit-tested in Node.
 */

export const PWA_CACHE_PREFIX = 'faheem-pwa-';
export const PWA_FONTS_CACHE_NAME = 'faheem-pwa-fonts-v1';

export const MIN_UPDATE_CHECK_INTERVAL_MS = 30_000;
export const PERIODIC_UPDATE_CHECK_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
export const RELOAD_GUARD_WINDOW_MS = 2 * 60 * 1000; // 2 minutes
export const SAME_VERSION_RELOAD_COOLDOWN_MS = 60_000; // 1 minute
export const MAX_RELOADS_IN_WINDOW = 2;

export type RequestCachePolicy =
  | 'network_only'
  | 'network_first_page'
  | 'network_first_manifest'
  | 'cache_first_asset'
  | 'cache_first_font'
  | 'stale_while_revalidate_static';

const SENSITIVE_HOSTS = [
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firestore.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'accounts.google.com',
];

const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

/**
 * Builds deterministic cache names scoped to a specific build version so that
 * outdated version caches are safely identified and deleted during SW activation.
 */
export function buildVersionedCacheNames(appVersion: string) {
  const safeVersion = sanitizeVersionToken(appVersion);
  return {
    precache: `${PWA_CACHE_PREFIX}precache-${safeVersion}`,
    pages: `${PWA_CACHE_PREFIX}pages-${safeVersion}`,
    staticAssets: `${PWA_CACHE_PREFIX}static-${safeVersion}`,
    fonts: PWA_FONTS_CACHE_NAME,
  };
}

export function sanitizeVersionToken(raw: string | null | undefined): string {
  const cleaned = String(raw || 'dev')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 64);
  return cleaned || 'dev';
}

/**
 * Determines which Cache Storage names should be deleted when a new SW version activates.
 * Removes legacy Workbox precaches and any older FAHEEM version caches while preserving
 * the active version's caches and shared font cache. Never touches unrelated storage.
 */
export function selectOutdatedCacheNames(
  existingCacheNames: readonly string[],
  activeVersion: string
): string[] {
  const current = buildVersionedCacheNames(activeVersion);
  const keepSet = new Set<string>([
    current.precache,
    current.pages,
    current.staticAssets,
    current.fonts,
  ]);

  return existingCacheNames.filter((name) => {
    if (keepSet.has(name)) return false;
    // Remove older FAHEEM caches and legacy vite-plugin-pwa / workbox caches
    return (
      name.startsWith(PWA_CACHE_PREFIX) ||
      name.startsWith('workbox-precache') ||
      name.startsWith('google-fonts-cache') ||
      name.startsWith('gstatic-fonts-cache')
    );
  });
}

export interface RequestClassificationInput {
  url: string;
  origin: string;
  method: string;
  mode?: string;
  destination?: string;
  hasAuthHeader?: boolean;
}

/**
 * Classifies every HTTP request into its exact caching strategy.
 * Guarantees sensitive endpoints (/api/*, auth, Authorization headers, non-GET,
 * /version.json, /sw.js) are ALWAYS network_only and never stored in Cache Storage.
 */
export function classifyRequestCachePolicy(
  input: RequestClassificationInput
): RequestCachePolicy {
  const method = String(input.method || 'GET').toUpperCase();
  if (method !== 'GET') {
    return 'network_only';
  }

  if (input.hasAuthHeader) {
    return 'network_only';
  }

  let parsed: URL;
  try {
    parsed = new URL(input.url, input.origin);
  } catch {
    return 'network_only';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'network_only';
  }

  const host = parsed.hostname.toLowerCase();
  if (SENSITIVE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
    return 'network_only';
  }

  if (FONT_HOSTS.includes(host)) {
    return 'cache_first_font';
  }

  const isSameOrigin = parsed.origin === input.origin;
  if (!isSameOrigin) {
    return 'network_only';
  }

  const pathname = parsed.pathname;

  // Never cache API calls, version checks, SW script, or Vite dev internals
  if (
    pathname.startsWith('/api/') ||
    pathname === '/api' ||
    pathname === '/version.json' ||
    pathname === '/sw.js' ||
    pathname.startsWith('/workbox-') ||
    pathname.startsWith('/@vite') ||
    pathname.startsWith('/@react-refresh') ||
    pathname.startsWith('/node_modules/')
  ) {
    return 'network_only';
  }

  // Always network-first for HTML navigations so users get the latest deployed entry HTML
  if (
    input.mode === 'navigate' ||
    input.destination === 'document' ||
    pathname === '/' ||
    pathname.endsWith('.html')
  ) {
    return 'network_first_page';
  }

  if (pathname.endsWith('.webmanifest') || pathname === '/manifest.json') {
    return 'network_first_manifest';
  }

  // Hashed Vite build assets are content-addressed and immutable
  if (pathname.startsWith('/assets/')) {
    return 'cache_first_asset';
  }

  // Other same-origin static files (icons, logos, favicons, fonts)
  if (/\.(png|jpg|jpeg|webp|svg|ico|woff|woff2|ttf)$/i.test(pathname)) {
    return 'stale_while_revalidate_static';
  }

  return 'network_only';
}

export function isNewerVersionAvailable(
  currentVersion: string | null | undefined,
  remoteVersion: string | null | undefined
): boolean {
  const cur = String(currentVersion || '').trim();
  const rem = String(remoteVersion || '').trim();
  if (!cur || !rem) return false;
  if (cur === 'dev' || rem === 'dev') return false;
  return cur !== rem;
}

export interface ReloadGuardState {
  lastTargetVersion: string | null;
  lastReloadAt: number;
  recentReloadTimestamps: number[];
}

export interface ReloadGuardDecision {
  allowed: boolean;
  reason: 'ok' | 'same_version_cooldown' | 'too_many_reloads';
  nextState: ReloadGuardState;
}

/**
 * Pure anti-infinite-reload guard.
 * Prevents repeated reloads for the same target version or rapid consecutive reloads.
 */
export function evaluateReloadGuard(
  prevState: ReloadGuardState | null | undefined,
  targetVersion: string,
  nowMs: number
): ReloadGuardDecision {
  const safeTarget = sanitizeVersionToken(targetVersion);
  const recent = (prevState?.recentReloadTimestamps || []).filter(
    (ts) => typeof ts === 'number' && nowMs - ts >= 0 && nowMs - ts < RELOAD_GUARD_WINDOW_MS
  );

  if (
    prevState?.lastTargetVersion === safeTarget &&
    nowMs - prevState.lastReloadAt < SAME_VERSION_RELOAD_COOLDOWN_MS
  ) {
    return {
      allowed: false,
      reason: 'same_version_cooldown',
      nextState: {
        lastTargetVersion: prevState.lastTargetVersion,
        lastReloadAt: prevState.lastReloadAt,
        recentReloadTimestamps: recent,
      },
    };
  }

  if (recent.length >= MAX_RELOADS_IN_WINDOW) {
    return {
      allowed: false,
      reason: 'too_many_reloads',
      nextState: {
        lastTargetVersion: prevState?.lastTargetVersion ?? null,
        lastReloadAt: prevState?.lastReloadAt ?? 0,
        recentReloadTimestamps: recent,
      },
    };
  }

  return {
    allowed: true,
    reason: 'ok',
    nextState: {
      lastTargetVersion: safeTarget,
      lastReloadAt: nowMs,
      recentReloadTimestamps: [...recent, nowMs],
    },
  };
}

export function shouldThrottleUpdateCheck(
  lastCheckedAt: number,
  nowMs: number,
  force = false
): boolean {
  if (force) return false;
  if (lastCheckedAt <= 0) return false;
  return nowMs - lastCheckedAt < MIN_UPDATE_CHECK_INTERVAL_MS;
}

export interface UserActivitySignals {
  hasFocusedEditableElement: boolean;
  hasUnsavedInputText: boolean;
  hasOpenModalDialog: boolean;
  isActiveExamOrRecording: boolean;
  userDeferredUpdate: boolean;
}

/**
 * Determines whether an available PWA update can auto-apply safely without
 * interrupting active user work or causing loss of unsaved data.
 */
export function canAutoApplyUpdateSafely(signals: UserActivitySignals): boolean {
  if (signals.userDeferredUpdate) return false;
  if (signals.hasFocusedEditableElement) return false;
  if (signals.hasUnsavedInputText) return false;
  if (signals.hasOpenModalDialog) return false;
  if (signals.isActiveExamOrRecording) return false;
  return true;
}
