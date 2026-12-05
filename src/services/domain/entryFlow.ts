import type { AuthUser } from '../../types.ts';
import type { NavSection } from '../../components/SidebarAndHeader.tsx';

export type EntryScreen =
  | 'onboarding'
  | 'home'
  | 'login'
  | 'register'
  | 'verify_cert'
  | 'verify_email';

export const ONBOARDING_STORAGE_KEY = 'faheem_onboarding_completed_v1';
export const ONBOARDING_COOKIE_NAME = 'faheem_onboarding_done';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return null;
}

function getBrowserCookieString(): string {
  try {
    if (typeof document !== 'undefined') {
      return document.cookie || '';
    }
  } catch {
    // Ignore cookie access errors
  }
  return '';
}

function hasOnboardingCookie(cookieString: string): boolean {
  return cookieString
    .split(';')
    .map((part) => part.trim())
    .some((part) => part === `${ONBOARDING_COOKIE_NAME}=1` || part === `${ONBOARDING_COOKIE_NAME}=true`);
}

export function hasCompletedOnboarding(
  storage: StorageLike | null = getBrowserStorage(),
  cookieString: string = getBrowserCookieString()
): boolean {
  try {
    if (storage && storage.getItem(ONBOARDING_STORAGE_KEY) === 'true') {
      return true;
    }
  } catch {
    // Fall through to cookie check
  }
  return hasOnboardingCookie(cookieString);
}

export function markOnboardingCompleted(
  storage: StorageLike | null = getBrowserStorage(),
  setCookie?: (cookieHeader: string) => void
): void {
  try {
    storage?.setItem(ONBOARDING_STORAGE_KEY, 'true');
  } catch {
    // Ignore storage quota or private-mode errors
  }
  const cookieHeader = `${ONBOARDING_COOKIE_NAME}=1; max-age=31536000; path=/; SameSite=Lax`;
  try {
    if (setCookie) {
      setCookie(cookieHeader);
    } else if (typeof document !== 'undefined') {
      document.cookie = cookieHeader;
    }
  } catch {
    // Ignore cookie write errors
  }
}

export function resolveInitialEntryScreen(params: {
  onboardingCompleted: boolean;
  verifyCode?: string | null;
  verifyEmailToken?: string | null;
  isEmailLinkSignIn?: boolean;
  autostart?: boolean;
  screenParam?: string | null;
}): EntryScreen {
  if (params.verifyEmailToken && params.verifyEmailToken.trim().length > 0) {
    return 'verify_email';
  }
  if (params.verifyCode && params.verifyCode.trim().length > 0) {
    return 'verify_cert';
  }
  if (params.isEmailLinkSignIn) {
    return 'login';
  }
  if (!params.onboardingCompleted && !params.autostart) {
    return 'onboarding';
  }
  if (
    params.screenParam === 'login' ||
    params.screenParam === 'register' ||
    params.screenParam === 'verify_cert' ||
    params.screenParam === 'verify_email'
  ) {
    return params.screenParam;
  }
  return 'home';
}

export function nextOnboardingSlide(current: number, totalSlides: number): number {
  if (totalSlides <= 0) return 0;
  return Math.min(Math.max(0, current) + 1, totalSlides - 1);
}

export function prevOnboardingSlide(current: number): number {
  return Math.max(0, current - 1);
}

export function isLastOnboardingSlide(current: number, totalSlides: number): boolean {
  if (totalSlides <= 1) return true;
  return current >= totalSlides - 1;
}

export function resolveDefaultDashboardForUser(
  user: Pick<AuthUser, 'roles' | 'activeStudentId'>
): NavSection {
  if (
    user.roles.includes('guardian') &&
    !user.roles.includes('admin') &&
    !user.roles.includes('content_manager') &&
    !user.roles.includes('learner')
  ) {
    return 'guardian';
  }
  if (user.activeStudentId !== null) {
    return 'workspace';
  }
  if (user.roles.includes('admin')) {
    return 'admin_dashboard';
  }
  if (user.roles.includes('content_manager')) {
    return 'content_dashboard';
  }
  if (user.roles.includes('guardian')) {
    return 'guardian';
  }
  return 'workspace';
}
