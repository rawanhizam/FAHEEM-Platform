import type { StorageLike } from './entryFlow.ts';

export type ThemeMode = 'light' | 'dark' | 'system';

export const THEME_STORAGE_KEY = 'faheem_theme_mode_v1';
export const FAHEEM_APP_VERSION = '2.4.0';

export function normalizeThemeMode(input: unknown): ThemeMode {
  if (input === 'light' || input === 'dark' || input === 'system') {
    return input;
  }
  return 'system';
}

export function resolveEffectiveTheme(
  mode: ThemeMode,
  systemPrefersDark: boolean
): 'light' | 'dark' {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return systemPrefersDark ? 'dark' : 'light';
}

export function readStoredThemeMode(
  storage: StorageLike | null = typeof window !== 'undefined' ? window.localStorage : null
): ThemeMode {
  try {
    return normalizeThemeMode(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

export function persistThemeModeLocally(
  mode: ThemeMode,
  storage: StorageLike | null = typeof window !== 'undefined' ? window.localStorage : null
): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, normalizeThemeMode(mode));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function applyThemeModeToDocument(mode: ThemeMode): 'light' | 'dark' {
  const normalized = normalizeThemeMode(mode);
  persistThemeModeLocally(normalized);
  const systemDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const effective = resolveEffectiveTheme(normalized, systemDark);

  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', effective === 'dark');
    document.documentElement.dataset.theme = effective;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', effective === 'dark' ? '#0B1220' : '#0F766E');
    }
  }
  return effective;
}

export function isLocalhostUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '0.0.0.0' ||
      parsed.hostname === '::1'
    );
  } catch {
    return true;
  }
}

export function resolveShareAppUrl(params: {
  productionUrl?: string | null;
  currentOrigin?: string | null;
}): string {
  const prod = (params.productionUrl || '').trim().replace(/\/+$/, '');
  if (prod && /^https?:\/\//i.test(prod) && !isLocalhostUrl(prod)) {
    return prod;
  }
  const current = (params.currentOrigin || '').trim().replace(/\/+$/, '');
  if (current && /^https?:\/\//i.test(current)) {
    return current;
  }
  return prod || 'https://faheem.ai';
}

export function validatePasswordConfirmation(
  password: string,
  confirmPassword: string
): { valid: boolean; error?: string } {
  if (!password || password.length < 6) {
    return {
      valid: false,
      error: 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.',
    };
  }
  if (password !== confirmPassword) {
    return {
      valid: false,
      error: 'كلمة المرور وتأكيد كلمة المرور غير متطابقتين.',
    };
  }
  return { valid: true };
}
