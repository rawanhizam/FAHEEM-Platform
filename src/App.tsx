/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isSignInWithEmailLink, onAuthStateChanged, signOut } from 'firebase/auth';
import { auth } from './lib/firebase';
import {
  apiFetch,
  getAuthToken,
  setAuthToken,
  setSessionExpiredHandler,
} from './lib/api';
import {
  AppNotification,
  AssessmentItem,
  AuthUser,
  BreadcrumbItem,
  GradeLevelItem,
  LinkedStudent,
  StudentEnrollmentItem,
  SubjectItem,
  SyncState,
} from './types';
import { BrandLogo } from './components/BrandLogo';
import {
  EntryScreen,
  hasCompletedOnboarding,
  markOnboardingCompleted,
  resolveDefaultDashboardForUser,
  resolveInitialEntryScreen,
} from './services/domain/entryFlow';
import {
  applyThemeModeToDocument,
  normalizeThemeMode,
  persistThemeModeLocally,
  readStoredThemeMode,
  type ThemeMode,
} from './services/domain/preferences';
import { OnboardingFlow } from './components/OnboardingFlow';
import { MainHomeScreen } from './components/MainHomeScreen';
import { LoginScreen } from './components/LoginScreen';
import { RegisterScreen } from './components/RegisterScreen';
import { VerifyCertificateScreen } from './components/VerifyCertificateScreen';
import { EmailVerificationScreen } from './components/EmailVerificationScreen';
import { NavSection, SidebarAndHeader } from './components/SidebarAndHeader';
import { WorkspaceView } from './components/WorkspaceView';
import { SubjectsAndLessonsView } from './components/SubjectsAndLessonsView';
import { LibraryManagementView } from './components/LibraryManagementView';
import { AssessmentsView } from './components/AssessmentsView';
import { ScheduleAndSessionsView } from './components/ScheduleAndSessionsView';
import { AnalyticsView } from './components/AnalyticsView';
import { StudentProfileView } from './components/StudentProfileView';
import { SettingsView } from './components/SettingsView';
import { GuardianView } from './components/GuardianView';
import { GuardianPortalView, type GuardianSectionId } from './components/GuardianPortalView';
import { isGuardianOnly as checkIsGuardianOnly } from './services/domain/access';
import {
  mapNotificationToGuardianNav,
  resolveGuardianSafeNav,
} from './services/domain/guardianMonitoring';
import { AdminUsersView } from './components/AdminUsersView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { AdminClassesView } from './components/AdminClassesView';
import { AdminCurriculumView } from './components/AdminCurriculumView';
import { AdminSubscriptionsView } from './components/AdminSubscriptionsView';
import { AdminActivityView } from './components/AdminActivityView';
import { AdminSystemSettingsView } from './components/AdminSystemSettingsView';
import { AdminReportsView } from './components/AdminReportsView';
import { AdminSmartAssistantView } from './components/AdminSmartAssistantView';
import { AdminCertificatesView } from './components/AdminCertificatesView';
import { StudentCertificatesView } from './components/StudentCertificatesView';
import { PersonalReportsView } from './components/PersonalReportsView';
import { ContentManagerDashboardView } from './components/ContentManagerDashboardView';
import { ContentPipelineView } from './components/ContentPipelineView';
import { AdminAiAgentView } from './components/AdminAiAgentView';
import { SupportMessagesView } from './components/SupportMessagesView';
import { TextbookStudioView } from './components/TextbookStudioView';
import { Library3DView } from './components/Library3DView';
import { ContentManager3DLibraryView } from './components/ContentManager3DLibraryView';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  syncPendingOfflineProgress,
  wipeAllOfflineLearningData,
} from './services/offlineStore';

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [bootstrapStatus, setBootstrapStatus] = useState<{
    hasAdmin: boolean;
    smtpConfigured: boolean;
    emailConfigured: boolean;
    productionUrl: string;
  }>({
    hasAdmin: true,
    smtpConfigured: false,
    emailConfigured: false,
    productionUrl: '',
  });

  const [user, setUser] = useState<AuthUser | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => readStoredThemeMode());
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [replayingOnboarding, setReplayingOnboarding] = useState(false);

  const [linkedStudents, setLinkedStudents] = useState<LinkedStudent[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [grades, setGrades] = useState<GradeLevelItem[]>([]);
  const [studentGradeLevelId, setStudentGradeLevelId] = useState<number | null>(null);
  const [studentGradeName, setStudentGradeName] = useState<string | null>(null);
  const [studentEnrollments, setStudentEnrollments] = useState<StudentEnrollmentItem[]>([]);

  const [activeNav, setActiveNav] = useState<NavSection>('workspace');
  const [selectedGuardianChildId, setSelectedGuardianChildId] = useState<number | null>(null);
  const [focusedSubjectId, setFocusedSubjectId] = useState<number | null>(null);
  const [focusedLessonId, setFocusedLessonId] = useState<number | null>(null);
  const [workspaceLessonId, setWorkspaceLessonId] = useState<number | null>(null);
  const [workspaceInitialTab, setWorkspaceInitialTab] = useState<'chat' | '3d' | 'voice'>('chat');
  const [library3dPrefill, setLibrary3dPrefill] = useState<{
    prompt: string;
    lessonId: number;
    subjectId: number;
  } | null>(null);
  const [focusedAssessment, setFocusedAssessment] =
    useState<AssessmentItem | null>(null);

  // Content Pipeline & real DB sync state
  const [pipelineSubjectId, setPipelineSubjectId] = useState<number | null>(null);
  const [pipelineStage, setPipelineStage] = useState<number>(1);
  const [pipelineBreadcrumbs, setPipelineBreadcrumbs] = useState<BreadcrumbItem[] | null>(null);
  const [syncVersion, setSyncVersion] = useState<number>(0);
  const [syncState, setSyncState] = useState<SyncState>({
    status: 'synced',
    lastSyncedAt: null,
    error: null,
  });
  const lastSyncTokenRef = useRef<string | null>(null);
  const syncChannelRef = useRef<BroadcastChannel | null>(null);

  const extractVerifyCodeFromLocation = useCallback((): string | null => {
    if (typeof window === 'undefined') return null;
    const pathMatch = window.location.pathname.match(/^\/verify\/([^/?#]+)/);
    if (pathMatch?.[1]) {
      try {
        return decodeURIComponent(pathMatch[1]).trim() || null;
      } catch {
        return pathMatch[1].trim() || null;
      }
    }
    const q = new URLSearchParams(window.location.search).get('verify');
    return q ? q.trim() : null;
  }, []);

  const [publicVerifyCode, setPublicVerifyCode] = useState<string | null>(() =>
    extractVerifyCodeFromLocation()
  );
  const [viewingPublicVerify, setViewingPublicVerify] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return /^\/verify(\/|$)/.test(window.location.pathname) || new URLSearchParams(window.location.search).has('verify');
  });

  const openPublicCertificateVerification = useCallback((code: string) => {
    const clean = code.trim();
    setPublicVerifyCode(clean || null);
    setViewingPublicVerify(true);
    if (typeof window !== 'undefined' && clean) {
      window.history.pushState(
        { verifyCert: clean },
        document.title,
        `/verify/${encodeURIComponent(clean)}`
      );
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const closePublicCertificateVerification = useCallback(() => {
    setViewingPublicVerify(false);
    setPublicVerifyCode(null);
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, document.title, '/');
    }
  }, []);

  const [verifyEmailTokenParam, setVerifyEmailTokenParam] = useState<string | null>(() =>
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('verifyEmailToken')
      : null
  );

  const clearVerifyEmailQueryParam = useCallback(() => {
    setVerifyEmailTokenParam(null);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('verifyEmailToken')) {
      url.searchParams.delete('verifyEmailToken');
      window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  const computeEntryScreenFromLocation = useCallback((): EntryScreen => {
    if (typeof window === 'undefined') return 'home';
    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';
    if (autostart) {
      markOnboardingCompleted();
    }
    let emailLink = false;
    try {
      emailLink = isSignInWithEmailLink(auth, window.location.href);
    } catch {
      emailLink = false;
    }
    return resolveInitialEntryScreen({
      onboardingCompleted: hasCompletedOnboarding(),
      verifyCode: extractVerifyCodeFromLocation(),
      verifyEmailToken: params.get('verifyEmailToken'),
      isEmailLinkSignIn: emailLink,
      autostart,
      screenParam: params.get('screen'),
    });
  }, [extractVerifyCodeFromLocation]);

  const [entryScreen, setEntryScreen] = useState<EntryScreen>(() =>
    computeEntryScreenFromLocation()
  );

  // Apply theme mode live and react to OS color-scheme changes when mode is 'system'
  useEffect(() => {
    persistThemeModeLocally(themeMode);
    applyThemeModeToDocument(themeMode);
    if (themeMode !== 'system' || typeof window === 'undefined' || !window.matchMedia) {
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleMediaChange = () => applyThemeModeToDocument('system');
    media.addEventListener?.('change', handleMediaChange);
    return () => media.removeEventListener?.('change', handleMediaChange);
  }, [themeMode]);

  const navigateEntryScreen = useCallback(
    (next: EntryScreen, options?: { replace?: boolean }) => {
      setEntryScreen(next);
      if (typeof window === 'undefined') return;
      const url = new URL(window.location.href);
      url.searchParams.delete('verifyEmailToken');
      if (next === 'home' || next === 'onboarding') {
        url.searchParams.delete('screen');
        url.searchParams.delete('verify');
      } else {
        url.searchParams.set('screen', next);
        if (next !== 'verify_cert') {
          url.searchParams.delete('verify');
        }
      }
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      if (options?.replace) {
        window.history.replaceState({ entryScreen: next }, document.title, nextUrl);
      } else {
        window.history.pushState({ entryScreen: next }, document.title, nextUrl);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    []
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      setVerifyEmailTokenParam(params.get('verifyEmailToken'));
      const vc = extractVerifyCodeFromLocation();
      setPublicVerifyCode(vc);
      setViewingPublicVerify(
        /^\/verify(\/|$)/.test(window.location.pathname) || params.has('verify')
      );
      setEntryScreen(computeEntryScreenFromLocation());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [computeEntryScreenFromLocation, extractVerifyCodeFromLocation]);

  const [offlineSyncedNotice, setOfflineSyncedNotice] = useState<string | null>(null);

  // Graceful expired session (401) recovery — also wipes local offline data for shared-device safety
  useEffect(() => {
    setSessionExpiredHandler((message) => {
      void wipeAllOfflineLearningData();
      setUser(null);
      setSubjects([]);
      setGrades([]);
      setStudentGradeLevelId(null);
      setStudentGradeName(null);
      setStudentEnrollments([]);
      setLinkedStudents([]);
      setNotifications([]);
      setReplayingOnboarding(false);
      setSessionNotice(message);
      navigateEntryScreen('login', { replace: true });
    });
    return () => setSessionExpiredHandler(null);
  }, [navigateEntryScreen]);

  const handleFinishOnboarding = useCallback(() => {
    markOnboardingCompleted();
    navigateEntryScreen('home', { replace: true });
  }, [navigateEntryScreen]);

  const syncUserPreferencesFromServer = useCallback((loaded: AuthUser) => {
    const normalizedTheme = normalizeThemeMode(loaded.themeMode);
    setThemeMode(normalizedTheme);
    persistThemeModeLocally(normalizedTheme);
    applyThemeModeToDocument(normalizedTheme);

    if (loaded.onboardingCompleted) {
      markOnboardingCompleted();
    } else {
      // User already reached an authenticated account -> sync onboarding completion cross-device
      markOnboardingCompleted();
      void apiFetch('/api/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ onboardingCompleted: true }),
      }).catch(() => {});
    }
  }, []);

  const refreshMeAndContent = useCallback(async () => {
    setSyncState((prev) => ({ ...prev, status: 'syncing', error: null }));
    try {
      const me = await apiFetch<{
        token?: string;
        user: AuthUser;
        linkedStudents: LinkedStudent[];
        notifications: AppNotification[];
      }>('/api/auth/me');
      if (me.token) {
        setAuthToken(me.token);
      }
      const guardianOnly = checkIsGuardianOnly(me.user.roles);
      const [subjRes, structRes, tokenRes] = await Promise.all([
        guardianOnly
          ? Promise.resolve({ subjects: [] as SubjectItem[] })
          : apiFetch<{ subjects: SubjectItem[] }>('/api/content/subjects'),
        apiFetch<{
          grades: GradeLevelItem[];
          studentGradeLevelId: number | null;
          studentGradeName: string | null;
          studentEnrollments: StudentEnrollmentItem[];
        }>('/api/library/structure'),
        apiFetch<{ token: string; serverTime: string }>('/api/content/sync-token').catch(() => null),
      ]);
      setUser(me.user);
      const nextLinked = me.linkedStudents || [];
      setLinkedStudents(nextLinked);
      if (guardianOnly) {
        setSelectedGuardianChildId((prev) =>
          prev && nextLinked.some((s) => s.id === prev) ? prev : nextLinked[0]?.id ?? null
        );
      }
      setNotifications(me.notifications || []);
      setSubjects(subjRes.subjects || []);
      setGrades(structRes.grades || []);
      setStudentGradeLevelId(structRes.studentGradeLevelId ?? null);
      setStudentGradeName(structRes.studentGradeName ?? null);
      setStudentEnrollments(structRes.studentEnrollments || []);
      syncUserPreferencesFromServer(me.user);
      if (tokenRes?.token) {
        lastSyncTokenRef.current = tokenRes.token;
      }
      setSyncState({
        status: 'synced',
        lastSyncedAt: tokenRes?.serverTime || new Date().toISOString(),
        error: null,
      });
      return me.user;
    } catch (err: unknown) {
      setSyncState((prev) => ({
        status: 'error',
        lastSyncedAt: prev.lastSyncedAt,
        error: err instanceof Error ? err.message : 'تعذر مزامنة البيانات مع الخادم.',
      }));
      return null;
    }
  }, [syncUserPreferencesFromServer]);

  useEffect(() => {
    let active = true;
    const boot = async () => {
      let hasSession = Boolean(getAuthToken());
      try {
        const status = await apiFetch<{
          hasAdmin: boolean;
          hasSession?: boolean;
          smtpConfigured: boolean;
          emailConfigured: boolean;
          productionUrl?: string;
        }>('/api/auth/bootstrap-status');
        if (active) {
          setBootstrapStatus({
            hasAdmin: status.hasAdmin,
            smtpConfigured: status.smtpConfigured,
            emailConfigured: status.emailConfigured,
            productionUrl: status.productionUrl || '',
          });
        }
        if (status.hasSession) hasSession = true;
      } catch {
        // ignore
      }

      // Restore session seamlessly from HttpOnly server cookie (persists across reload/PWA)
      if (hasSession) {
        const restored = await refreshMeAndContent();
        if (active && restored) {
          markOnboardingCompleted();
          setActiveNav(resolveDefaultDashboardForUser(restored));
          setBootLoading(false);
          return;
        }
      }

      // Fallback: check Firebase Auth session (Google / Email Link sign-in)
      const unsub = onAuthStateChanged(auth, async (fbUser) => {
        unsub();
        if (fbUser && active && !getAuthToken()) {
          try {
            const idToken = await fbUser.getIdToken();
            setAuthToken(idToken);
            const sessionRes = await apiFetch<{ token: string; user: AuthUser }>(
              '/api/auth/session',
              { method: 'POST' }
            );
            setAuthToken(sessionRes.token);
            const loaded = await refreshMeAndContent();
            if (loaded) {
              markOnboardingCompleted();
              setActiveNav(resolveDefaultDashboardForUser(loaded));
            }
          } catch {
            setAuthToken(null);
          }
        }
        if (active) setBootLoading(false);
      });
    };
    void boot();
    return () => {
      active = false;
    };
  }, [refreshMeAndContent]);

  const handleAuthenticated = useCallback(
    async (authedUser: AuthUser) => {
      setSessionNotice(null);
      clearVerifyEmailQueryParam();
      markOnboardingCompleted();
      setActiveNav(resolveDefaultDashboardForUser(authedUser));
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        if (
          url.searchParams.has('screen') ||
          url.searchParams.has('verify') ||
          url.searchParams.has('verifyEmailToken')
        ) {
          url.searchParams.delete('screen');
          url.searchParams.delete('verify');
          url.searchParams.delete('verifyEmailToken');
          window.history.replaceState({}, document.title, `${url.pathname}${url.search}`);
        }
      }
      const refreshed = await refreshMeAndContent();
      if (refreshed) {
        setActiveNav(resolveDefaultDashboardForUser(refreshed));
      } else {
        syncUserPreferencesFromServer(authedUser);
      }
      setUser((prev) => prev ?? authedUser);
    },
    [clearVerifyEmailQueryParam, refreshMeAndContent, syncUserPreferencesFromServer]
  );

  const handleChangeThemeMode = useCallback(async (nextMode: ThemeMode) => {
    setThemeMode(nextMode);
    persistThemeModeLocally(nextMode);
    applyThemeModeToDocument(nextMode);
    setUser((prev) => (prev ? { ...prev, themeMode: nextMode } : prev));
    await apiFetch('/api/auth/preferences', {
      method: 'PATCH',
      body: JSON.stringify({ themeMode: nextMode }),
    });
  }, []);

  const handleToggleNotifications = useCallback(async (enabled: boolean) => {
    await apiFetch('/api/auth/preferences', {
      method: 'PATCH',
      body: JSON.stringify({ notificationsEnabled: enabled }),
    });
    setUser((prev) => (prev ? { ...prev, notificationsEnabled: enabled } : prev));
    if (!enabled) {
      setNotifications([]);
    } else {
      try {
        const res = await apiFetch<{ notifications: AppNotification[] }>(
          '/api/analytics/notifications'
        );
        setNotifications(res.notifications || []);
      } catch {
        // ignore
      }
    }
  }, []);

  const handleSwitchStudent = async (studentId: number, pin?: string) => {
    const res = await apiFetch<{ token: string; user: AuthUser }>(
      '/api/auth/guardian/switch-student',
      {
        method: 'POST',
        body: JSON.stringify({ studentId, pin }),
      }
    );
    setAuthToken(res.token);
    setUser(res.user);
    setFocusedLessonId(null);
    setWorkspaceLessonId(null);
    setFocusedAssessment(null);
    setActiveNav('workspace');
    await refreshMeAndContent();
  };

  const handleExitStudentMode = async () => {
    const res = await apiFetch<{ token: string; user: AuthUser }>(
      '/api/auth/guardian/exit-student-mode',
      { method: 'POST' }
    );
    setAuthToken(res.token);
    setUser(res.user);
    setFocusedLessonId(null);
    setWorkspaceLessonId(null);
    setFocusedAssessment(null);
    setActiveNav('guardian');
    await refreshMeAndContent();
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    // Strictly wipe any locally cached offline learning packs/progress on logout
    await wipeAllOfflineLearningData();
    markOnboardingCompleted();
    setAuthToken(null);
    setUser(null);
    setSessionNotice(null);
    setReplayingOnboarding(false);
    setSubjects([]);
    setGrades([]);
    setStudentGradeLevelId(null);
    setStudentGradeName(null);
    setStudentEnrollments([]);
    setLinkedStudents([]);
    setNotifications([]);
    navigateEntryScreen('home', { replace: true });
    try {
      await signOut(auth);
    } catch {
      // ignore if local token session
    }
  };

  // Cross-tab BroadcastChannel + DB watermark sync + notifications polling
  useEffect(() => {
    if (!user) return;

    let channel: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        channel = new BroadcastChannel('faheem_sync');
        syncChannelRef.current = channel;
        channel.onmessage = (event) => {
          if (event?.data?.type === 'db_updated') {
            void refreshMeAndContent().then((loaded) => {
              if (loaded) setSyncVersion((v) => v + 1);
            });
          }
        };
      } catch {
        channel = null;
      }
    }

    const checkSyncWatermark = async () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      try {
        const res = await apiFetch<{ token: string; serverTime: string }>(
          '/api/content/sync-token'
        );
        if (lastSyncTokenRef.current && res.token !== lastSyncTokenRef.current) {
          lastSyncTokenRef.current = res.token;
          const loaded = await refreshMeAndContent();
          if (loaded) setSyncVersion((v) => v + 1);
        } else {
          lastSyncTokenRef.current = res.token;
          setSyncState((prev) =>
            prev.status === 'error'
              ? { status: 'synced', lastSyncedAt: res.serverTime, error: null }
              : prev
          );
        }
      } catch {
        // transient network failure — next check will recover
      }
    };

    const syncInterval = setInterval(() => {
      void checkSyncWatermark();
    }, 20000);

    const notifInterval = setInterval(() => {
      if (!getAuthToken() || user.notificationsEnabled === false) return;
      apiFetch<{ notifications: AppNotification[] }>('/api/analytics/notifications')
        .then((res) => setNotifications(res.notifications || []))
        .catch(() => {});
    }, 30000);

    const flushOfflineQueue = async () => {
      if (!navigator.onLine) return;
      try {
        const res = await syncPendingOfflineProgress(user.userId);
        if (res.syncedCount > 0) {
          setOfflineSyncedNotice(
            `تمت مزامنة ${res.syncedCount} ${res.syncedCount === 1 ? 'درس مكتمل' : 'دروس مكتملة'} دون اتصال مع حسابك بنجاح.`
          );
          setTimeout(() => setOfflineSyncedNotice(null), 5000);
          await refreshMeAndContent();
          setSyncVersion((v) => v + 1);
        }
      } catch {
        // retry on next reconnect
      }
    };

    void flushOfflineQueue();

    const handleResumeSync = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void flushOfflineQueue();
        void refreshMeAndContent().then((loaded) => {
          if (loaded) setSyncVersion((v) => v + 1);
        });
      }
    };
    window.addEventListener('online', handleResumeSync);
    document.addEventListener('visibilitychange', handleResumeSync);

    return () => {
      clearInterval(syncInterval);
      clearInterval(notifInterval);
      window.removeEventListener('online', handleResumeSync);
      document.removeEventListener('visibilitychange', handleResumeSync);
      if (channel) {
        channel.close();
        syncChannelRef.current = null;
      }
    };
  }, [user, refreshMeAndContent]);

  const handleMarkNotificationRead = async (id: number) => {
    try {
      const res = await apiFetch<{ notifications: AppNotification[] }>(
        `/api/analytics/notifications/${id}/read`,
        { method: 'POST' }
      );
      setNotifications(res.notifications);
    } catch {
      // ignore
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      const res = await apiFetch<{ notifications: AppNotification[] }>(
        '/api/analytics/notifications/read-all',
        { method: 'POST' }
      );
      setNotifications(res.notifications);
    } catch {
      // ignore
    }
  };

  const handleNavigateFromNotification = async (notif: AppNotification) => {
    if (!notif.isRead) {
      await handleMarkNotificationRead(notif.id);
    }
    if (user && checkIsGuardianOnly(user.roles)) {
      if (notif.studentId) {
        setSelectedGuardianChildId(notif.studentId);
      }
      setActiveNav(mapNotificationToGuardianNav(notif.type, notif.targetNav));
      return;
    }
    const target: NavSection =
      notif.targetNav ||
      (notif.type === 'schedule'
        ? 'schedule'
        : notif.type === 'assessment'
          ? 'assessments'
          : notif.type === 'support'
            ? 'support'
            : 'workspace');
    setActiveNav(target);
  };

  const triggerRefresh = useCallback(async () => {
    const loaded = await refreshMeAndContent();
    if (loaded) {
      setSyncVersion((v) => v + 1);
      try {
        syncChannelRef.current?.postMessage({ type: 'db_updated', at: Date.now() });
      } catch {
        // ignore BroadcastChannel errors
      }
    }
  }, [refreshMeAndContent]);

  const handleSelectNav = useCallback(
    (nextNav: NavSection) => {
      if (user && checkIsGuardianOnly(user.roles)) {
        setActiveNav(resolveGuardianSafeNav(nextNav));
        return;
      }
      if (nextNav !== 'content_pipeline') {
        setPipelineBreadcrumbs(null);
      }
      setActiveNav(nextNav);
    },
    [user]
  );

  const handleOpenSubjectInPipeline = useCallback((subjectId: number, stage = 2) => {
    setPipelineSubjectId(subjectId);
    setPipelineStage(stage);
    setActiveNav('content_pipeline');
  }, []);

  const computedBreadcrumbs = useMemo<BreadcrumbItem[] | undefined>(() => {
    if (!user) return undefined;
    if (checkIsGuardianOnly(user.roles)) {
      const GUARDIAN_LABELS: Partial<Record<NavSection, string>> = {
        guardian: 'أبنائي وبياناتهم الدراسية',
        guardian_schedule: 'الجداول الدراسية',
        guardian_exams: 'مواعيد الاختبارات',
        guardian_grades: 'الدرجات والنتائج',
        guardian_evaluations: 'التقييمات والمستوى الدراسي',
        guardian_progress: 'الواجبات والإنجاز',
        guardian_analytics: 'التقارير والتحليلات',
        guardian_reports: 'تقارير التقدم والإشعارات',
        support: 'التواصل مع الإدارة',
        settings: 'الإعدادات',
      };
      const currentLabel = GUARDIAN_LABELS[activeNav] || 'أبنائي وبياناتهم الدراسية';
      if (activeNav === 'guardian') {
        return [{ label: 'بوابة ولي الأمر' }, { label: currentLabel }];
      }
      return [
        { label: 'بوابة ولي الأمر', onClick: () => handleSelectNav('guardian') },
        { label: currentLabel },
      ];
    }
    if (user.activeStudentId !== null) return undefined;
    const isAdmin = user.roles.includes('admin');
    const isCm = user.roles.includes('content_manager');
    if (!isAdmin && !isCm) return undefined;

    if (activeNav === 'content_pipeline' && pipelineBreadcrumbs && pipelineBreadcrumbs.length > 0) {
      return pipelineBreadcrumbs;
    }

    const rootNav: NavSection = isAdmin ? 'admin_dashboard' : 'content_dashboard';
    const rootLabel = isAdmin ? 'لوحة مسؤول المنصة' : 'لوحة مدير المحتوى';

    const SECTION_LABELS: Partial<Record<NavSection, string>> = {
      admin_dashboard: 'نظرة عامة',
      admin_assistant: 'المساعد الإداري الذكي',
      admin_certificates: 'إدارة الشهادات الأكاديمية',
      admin_reports: 'التقارير والتحليلات',
      users: 'إدارة المستخدمين والأدوار',
      admin_classes: 'الصفوف والفصول والجداول',
      admin_curriculum: 'المواد والمناهج والمكتبة',
      admin_subscriptions: 'الخطط والاشتراكات',
      admin_activity: 'السجل والتحليلات والدعم',
      admin_system: 'إعدادات النظام والتكاملات',
      content_dashboard: 'نظرة عامة',
      content_pipeline: 'مسار بناء المحتوى',
      textbook_studio: 'استوديو تقسيم الكتب',
      library: 'المكتبة والملفات',
      library_3d: 'المكتبة ثلاثية الأبعاد',
      manage_3d_library: 'إدارة مكتبة النماذج 3D',
      assessments: 'الاختبارات والتدريبات',
      ai_agent: 'الوكيل الذكي للمحتوى',
      subjects: 'المواد والدروس',
      schedule: 'جداول الحصص',
      analytics: 'التقارير والتحليلات',
      support: 'رسائل الدعم',
      settings: 'الإعدادات الشخصية',
    };

    if (activeNav === rootNav) {
      return [{ label: rootLabel }];
    }

    const sectionLabel = SECTION_LABELS[activeNav];
    if (!sectionLabel) return undefined;

    return [
      { label: rootLabel, onClick: () => handleSelectNav(rootNav) },
      { label: sectionLabel },
    ];
  }, [user, activeNav, pipelineBreadcrumbs, handleSelectNav]);

  // Distinct lightweight boot splash (never merged with Onboarding)
  if (bootLoading) {
    return (
      <div
        className="min-h-screen bg-[#F6F8FB] flex flex-col items-center justify-center gap-3 text-sm text-slate-600"
        dir="rtl"
        data-testid="boot-loading-screen"
      >
        <BrandLogo size="xl" />
        <span className="font-semibold">جارٍ تحميل منصة فَهيم...</span>
      </div>
    );
  }

  // Dedicated email verification link screen (works seamlessly whether signed in or signed out)
  if (verifyEmailTokenParam) {
    return (
      <>
        <OfflineIndicator />
        <EmailVerificationScreen
          token={verifyEmailTokenParam}
          onVerifiedAuthenticated={handleAuthenticated}
          onGoToLogin={() => {
            clearVerifyEmailQueryParam();
            if (user) {
              setActiveNav(resolveDefaultDashboardForUser(user));
            } else {
              navigateEntryScreen('login', { replace: true });
            }
          }}
          onBackHome={() => {
            clearVerifyEmailQueryParam();
            if (!user) {
              navigateEntryScreen('home', { replace: true });
            }
          }}
        />
      </>
    );
  }

  // Dedicated public certificate verification page (/verify/:code or ?verify=:code) — works for both guests and signed-in users
  if (viewingPublicVerify) {
    return (
      <>
        <OfflineIndicator />
        <VerifyCertificateScreen
          initialCode={publicVerifyCode}
          backLabel={user ? 'العودة إلى لوحتي' : 'العودة إلى الرئيسية'}
          onBackHome={() => {
            closePublicCertificateVerification();
            if (!user) {
              navigateEntryScreen('home', { replace: true });
            }
          }}
        />
      </>
    );
  }

  // Preserved 3-interface unauthenticated entry architecture:
  // 1. One-time OnboardingFlow
  // 2. Separate MainHomeScreen
  // 3. Separate LoginScreen & RegisterScreen
  if (!user) {
    return (
      <>
        <OfflineIndicator />
        {entryScreen === 'onboarding' && (
          <OnboardingFlow
            onComplete={handleFinishOnboarding}
            onSkip={handleFinishOnboarding}
          />
        )}
        {entryScreen === 'home' && (
          <MainHomeScreen
            onOpenLogin={() => {
              setSessionNotice(null);
              navigateEntryScreen('login');
            }}
            onOpenRegister={() => {
              setSessionNotice(null);
              navigateEntryScreen('register');
            }}
            onOpenVerifyCert={() => navigateEntryScreen('verify_cert')}
          />
        )}
        {entryScreen === 'login' && (
          <LoginScreen
            hasAdmin={bootstrapStatus.hasAdmin}
            smtpConfigured={bootstrapStatus.smtpConfigured}
            emailConfigured={bootstrapStatus.emailConfigured}
            sessionNotice={sessionNotice}
            onAuthenticated={handleAuthenticated}
            onBackHome={() => {
              setSessionNotice(null);
              navigateEntryScreen('home');
            }}
            onGoToRegister={() => {
              setSessionNotice(null);
              navigateEntryScreen('register');
            }}
          />
        )}
        {entryScreen === 'register' && (
          <RegisterScreen
            smtpConfigured={bootstrapStatus.smtpConfigured}
            emailConfigured={bootstrapStatus.emailConfigured}
            onAuthenticated={handleAuthenticated}
            onBackHome={() => navigateEntryScreen('home')}
            onGoToLogin={() => navigateEntryScreen('login')}
          />
        )}
        {entryScreen === 'verify_cert' && (
          <VerifyCertificateScreen
            initialCode={publicVerifyCode}
            onBackHome={() => {
              closePublicCertificateVerification();
              navigateEntryScreen('home');
            }}
          />
        )}
      </>
    );
  }

  // Replaying Onboarding on demand from Settings (preserves active session and returns to Settings)
  if (replayingOnboarding) {
    return (
      <>
        <OfflineIndicator />
        <OnboardingFlow
          onComplete={() => setReplayingOnboarding(false)}
          onSkip={() => setReplayingOnboarding(false)}
        />
      </>
    );
  }

  const isAdmin = user.roles.includes('admin');
  const isContentStaff = isAdmin || user.roles.includes('content_manager');
  const isGuardianOnly = checkIsGuardianOnly(user.roles);
  const safeNav: NavSection = isGuardianOnly ? resolveGuardianSafeNav(activeNav) : activeNav;
  const isGuardianPortalSection =
    safeNav === 'guardian' ||
    safeNav === 'guardian_schedule' ||
    safeNav === 'guardian_exams' ||
    safeNav === 'guardian_grades' ||
    safeNav === 'guardian_evaluations' ||
    safeNav === 'guardian_progress' ||
    safeNav === 'guardian_reports';

  return (
    <>
      <OfflineIndicator
        userId={user.userId}
        syncedNotice={offlineSyncedNotice}
        onOpenOfflineLessons={
          !isGuardianOnly
            ? () => handleSelectNav('subjects')
            : undefined
        }
      />
      <SidebarAndHeader
        user={user}
        activeNav={safeNav}
        onSelectNav={handleSelectNav}
        breadcrumbs={computedBreadcrumbs}
        syncState={syncState}
        onRetrySync={() => void triggerRefresh()}
        notifications={notifications}
        onMarkNotificationRead={handleMarkNotificationRead}
        onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
        onNavigateFromNotification={handleNavigateFromNotification}
        linkedStudents={linkedStudents}
        selectedGuardianChildId={selectedGuardianChildId}
        onSelectGuardianChild={setSelectedGuardianChildId}
        onSwitchStudent={handleSwitchStudent}
        onExitStudentMode={handleExitStudentMode}
        onLogout={handleLogout}
      >
        {/* ── Platform Admin Console Sections (1–7) ── */}
        {activeNav === 'admin_dashboard' && isAdmin && (
          <AdminDashboardView
            syncVersion={syncVersion}
            onNavigate={handleSelectNav}
            onOpenSubjectInPipeline={(subjectId) => handleOpenSubjectInPipeline(subjectId, 3)}
          />
        )}

        {activeNav === 'admin_assistant' && isAdmin && (
          <AdminSmartAssistantView />
        )}

        {activeNav === 'admin_certificates' && isAdmin && (
          <AdminCertificatesView
            syncVersion={syncVersion}
            onDataChanged={triggerRefresh}
            onOpenVerification={openPublicCertificateVerification}
          />
        )}

        {activeNav === 'admin_reports' && isAdmin && (
          <AdminReportsView syncVersion={syncVersion} />
        )}

        {activeNav === 'users' && isAdmin && (
          <AdminUsersView
            currentUserId={user.userId}
            grades={grades}
            subjects={subjects}
            syncVersion={syncVersion}
            onDataChanged={triggerRefresh}
          />
        )}

        {activeNav === 'admin_classes' && isAdmin && (
          <AdminClassesView
            user={user}
            grades={grades}
            subjects={subjects}
            syncVersion={syncVersion}
            onDataChanged={triggerRefresh}
            onOpenLesson={(subjectId, lessonId) => {
              setFocusedLessonId(lessonId ?? null);
              handleOpenSubjectInPipeline(subjectId, 3);
            }}
          />
        )}

        {activeNav === 'admin_curriculum' && isAdmin && (
          <AdminCurriculumView
            user={user}
            grades={grades}
            subjects={subjects}
            onRefresh={triggerRefresh}
            onOpenInPipeline={(subjectId) => handleOpenSubjectInPipeline(subjectId, 3)}
          />
        )}

        {activeNav === 'admin_subscriptions' && isAdmin && (
          <AdminSubscriptionsView
            syncVersion={syncVersion}
            onDataChanged={triggerRefresh}
          />
        )}

        {activeNav === 'admin_activity' && isAdmin && (
          <AdminActivityView
            user={user}
            linkedStudents={linkedStudents}
            syncVersion={syncVersion}
            onRefreshNotifications={triggerRefresh}
          />
        )}

        {activeNav === 'admin_system' && isAdmin && (
          <AdminSystemSettingsView
            user={user}
            themeMode={themeMode}
            notificationsEnabled={user.notificationsEnabled !== false}
            productionUrl={bootstrapStatus.productionUrl}
            onChangeThemeMode={handleChangeThemeMode}
            onToggleNotifications={handleToggleNotifications}
            onReplayOnboarding={() => setReplayingOnboarding(true)}
            onRequestLogout={handleLogout}
            onDataChanged={triggerRefresh}
          />
        )}

        {/* ── Content Manager Console Sections ── */}
        {activeNav === 'content_dashboard' && isContentStaff && (
          <ContentManagerDashboardView
            grades={grades}
            subjects={subjects}
            syncVersion={syncVersion}
            onRefresh={triggerRefresh}
            onNavigate={handleSelectNav}
            onOpenSubjectInPipeline={handleOpenSubjectInPipeline}
          />
        )}

        {activeNav === 'content_pipeline' && isContentStaff && (
          <ContentPipelineView
            user={user}
            grades={grades}
            subjects={subjects}
            initialSubjectId={pipelineSubjectId}
            initialStage={pipelineStage}
            onRefresh={triggerRefresh}
            onBreadcrumbsChange={setPipelineBreadcrumbs}
          />
        )}

        {activeNav === 'ai_agent' && isContentStaff && (
          <AdminAiAgentView onRefreshData={triggerRefresh} />
        )}

        {/* ── Dedicated Guardian-Only Monitoring Portal (Zero Student Learning Tools) ── */}
        {isGuardianOnly && isGuardianPortalSection && (
          <GuardianPortalView
            user={user}
            activeSection={safeNav as GuardianSectionId}
            grades={grades}
            selectedChildId={selectedGuardianChildId}
            onSelectChild={setSelectedGuardianChildId}
            onNavigateSection={handleSelectNav}
            onRefreshMe={triggerRefresh}
            notifications={notifications}
            onMarkNotificationRead={handleMarkNotificationRead}
            onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
            syncVersion={syncVersion}
          />
        )}

        {isGuardianOnly && safeNav === 'guardian_analytics' && (
          <PersonalReportsView
            mode="guardian"
            linkedStudents={linkedStudents}
            selectedChildId={selectedGuardianChildId}
            onSelectChild={setSelectedGuardianChildId}
            syncVersion={syncVersion}
          />
        )}

        {/* ── Preserved Student & Shared Views (Completely Blocked for Guardian-Only Accounts) ── */}
        {!isGuardianOnly && activeNav === 'workspace' && (
          <WorkspaceView
            user={user}
            subjects={subjects}
            activeStudentDisplayName={
              user.activeStudentId
                ? linkedStudents.find((s) => s.id === user.activeStudentId)?.displayName ??
                  user.displayName
                : null
            }
            activeStudentGradeLevel={
              user.activeStudentId
                ? linkedStudents.find((s) => s.id === user.activeStudentId)?.gradeLevel ??
                  studentGradeName
                : null
            }
            initialLessonId={workspaceLessonId}
            initialMode={workspaceInitialTab}
            onRefreshData={triggerRefresh}
            onNavigateToLesson={(lessonId) => {
              setFocusedSubjectId(null);
              setFocusedLessonId(lessonId);
              handleSelectNav('subjects');
            }}
            onStartAssessment={(asm) => {
              setFocusedAssessment(asm);
              handleSelectNav('assessments');
            }}
          />
        )}

        {!isGuardianOnly && activeNav === 'subjects' && (
          <SubjectsAndLessonsView
            user={user}
            subjects={subjects}
            grades={grades}
            studentGradeLevelId={studentGradeLevelId}
            studentGradeName={studentGradeName}
            studentEnrollments={studentEnrollments}
            initialSubjectId={focusedSubjectId}
            initialLessonId={focusedLessonId}
            onRefresh={triggerRefresh}
            onAskTutorAboutLesson={(lessonId, mode) => {
              if (lessonId) setWorkspaceLessonId(lessonId);
              setWorkspaceInitialTab(mode || 'chat');
              handleSelectNav('workspace');
            }}
            onRequestAi3dForLesson={({ lessonId, subjectId, prompt }) => {
              setLibrary3dPrefill({ lessonId, subjectId, prompt });
              handleSelectNav('library_3d');
            }}
            onOpenLibrary={() => handleSelectNav('library')}
            onOpenTextbookStudio={() => handleSelectNav('textbook_studio')}
          />
        )}

        {!isGuardianOnly && activeNav === 'library_3d' && (
          <Library3DView
            prefillPrompt={library3dPrefill?.prompt ?? null}
            prefillLessonId={library3dPrefill?.lessonId ?? null}
            prefillSubjectId={library3dPrefill?.subjectId ?? null}
            onConsumePrefill={() => setLibrary3dPrefill(null)}
          />
        )}

        {!isGuardianOnly && activeNav === 'manage_3d_library' && isContentStaff && (
          <ContentManager3DLibraryView />
        )}

        {!isGuardianOnly && activeNav === 'textbook_studio' && isContentStaff && (
          <TextbookStudioView grades={grades} onRefreshGlobal={triggerRefresh} />
        )}

        {!isGuardianOnly && activeNav === 'library' && (
          <LibraryManagementView
            user={user}
            grades={grades}
            subjects={subjects}
            onRefresh={triggerRefresh}
          />
        )}

        {!isGuardianOnly && activeNav === 'assessments' && (
          <AssessmentsView
            user={user}
            subjects={subjects}
            initialAssessment={focusedAssessment}
            onAttemptCompleted={triggerRefresh}
          />
        )}

        {!isGuardianOnly && activeNav === 'schedule' && (
          <ScheduleAndSessionsView
            user={user}
            grades={grades}
            subjects={subjects}
            onScheduleChanged={triggerRefresh}
            onOpenLesson={(subjectId, lessonId) => {
              setFocusedSubjectId(subjectId || null);
              setFocusedLessonId(lessonId ?? null);
              handleSelectNav('subjects');
            }}
          />
        )}

        {!isGuardianOnly && activeNav === 'analytics' && <AnalyticsView user={user} />}

        {!isGuardianOnly && activeNav === 'certificates' && user.activeStudentId !== null && (
          <StudentCertificatesView
            syncVersion={syncVersion}
            onOpenVerification={openPublicCertificateVerification}
          />
        )}

        {!isGuardianOnly && activeNav === 'student_reports' && user.activeStudentId !== null && (
          <PersonalReportsView mode="student" syncVersion={syncVersion} />
        )}

        {!isGuardianOnly && activeNav === 'profile' && user.activeStudentId !== null && (
          <StudentProfileView
            user={user}
            onProfileUpdated={triggerRefresh}
            onOpenSubjects={() => handleSelectNav('subjects')}
          />
        )}

        {!isGuardianOnly && activeNav === 'guardian' && (
          <GuardianView
            user={user}
            grades={grades}
            onSwitchStudent={handleSwitchStudent}
            onRefreshMe={triggerRefresh}
            onOpenSupport={() => handleSelectNav('support')}
          />
        )}

        {safeNav === 'support' && (
          <SupportMessagesView
            user={user}
            linkedStudents={linkedStudents}
            onRefreshNotifications={triggerRefresh}
          />
        )}

        {safeNav === 'settings' && (
          <SettingsView
            user={user}
            themeMode={themeMode}
            notificationsEnabled={user.notificationsEnabled !== false}
            productionUrl={bootstrapStatus.productionUrl}
            onChangeThemeMode={handleChangeThemeMode}
            onToggleNotifications={handleToggleNotifications}
            onReplayOnboarding={() => setReplayingOnboarding(true)}
            onRequestLogout={handleLogout}
            onOpenStudentProfile={
              !isGuardianOnly && user.activeStudentId !== null
                ? () => handleSelectNav('profile')
                : undefined
            }
            onOpenOfflineLesson={
              !isGuardianOnly
                ? (subjectId, lessonId) => {
                    setFocusedSubjectId(subjectId);
                    setFocusedLessonId(lessonId);
                    handleSelectNav('subjects');
                  }
                : undefined
            }
          />
        )}
      </SidebarAndHeader>
    </>
  );
}
