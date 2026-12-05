import {
  canAutoApplyUpdateSafely,
  evaluateReloadGuard,
  isNewerVersionAvailable,
  PERIODIC_UPDATE_CHECK_INTERVAL_MS,
  type ReloadGuardState,
  shouldThrottleUpdateCheck,
  type UserActivitySignals,
} from './domain/pwaUpdatePolicy.ts';

const RELOAD_GUARD_STORAGE_KEY = 'faheem_pwa_reload_guard_v1';

export interface PWAUpdateSnapshot {
  currentVersion: string;
  availableVersion: string | null;
  updateAvailable: boolean;
  isApplying: boolean;
  deferredByUser: boolean;
  isUserBusy: boolean;
  autoApplyCountdownSec: number | null;
}

type Listener = (snapshot: PWAUpdateSnapshot) => void;

const CURRENT_APP_VERSION =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : 'dev';

let initialized = false;
let swRegistration: ServiceWorkerRegistration | null = null;
let lastCheckedAt = 0;
let pendingReloadOnControllerChange = false;
let reloadTriggered = false;
let periodicTimer: number | null = null;
let countdownTimer: number | null = null;
let initialCheckTimer: number | null = null;

const listeners = new Set<Listener>();

let state: PWAUpdateSnapshot = {
  currentVersion: CURRENT_APP_VERSION,
  availableVersion: null,
  updateAvailable: false,
  isApplying: false,
  deferredByUser: false,
  isUserBusy: false,
  autoApplyCountdownSec: null,
};

function notifyListeners(): void {
  const snapshot: PWAUpdateSnapshot = { ...state };
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // Never let a UI subscriber break update coordination
    }
  });
}

function setState(patch: Partial<PWAUpdateSnapshot>): void {
  state = { ...state, ...patch };
  notifyListeners();
}

function readReloadGuardState(): ReloadGuardState | null {
  try {
    const raw = window.sessionStorage.getItem(RELOAD_GUARD_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ReloadGuardState;
  } catch {
    return null;
  }
}

function writeReloadGuardState(next: ReloadGuardState): void {
  try {
    window.sessionStorage.setItem(RELOAD_GUARD_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore restricted storage mode
  }
}

function isEditableElement(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = (el as HTMLInputElement).type.toLowerCase();
    return ![
      'button',
      'submit',
      'reset',
      'checkbox',
      'radio',
      'hidden',
      'file',
      'range',
      'color',
    ].includes(type);
  }
  return false;
}

export function inspectUserActivitySignals(deferredByUser: boolean): UserActivitySignals {
  if (typeof document === 'undefined') {
    return {
      hasFocusedEditableElement: false,
      hasUnsavedInputText: false,
      hasOpenModalDialog: false,
      isActiveExamOrRecording: false,
      userDeferredUpdate: deferredByUser,
    };
  }

  const hasFocusedEditableElement = isEditableElement(document.activeElement);

  let hasUnsavedInputText = false;
  const editableNodes = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'textarea:not([readonly]):not([disabled]), input[type="text"]:not([readonly]):not([disabled]), input[type="email"]:not([readonly]):not([disabled]), input[type="password"]:not([readonly]):not([disabled]), input[type="number"]:not([readonly]):not([disabled])'
  );
  for (const node of Array.from(editableNodes)) {
    if (node.dataset.pwaIgnoreDirty === 'true') continue;
    const val = (node.value || '').trim();
    if (val.length > 0 && node.offsetParent !== null) {
      hasUnsavedInputText = true;
      break;
    }
  }

  const hasOpenModalDialog = Boolean(
    document.querySelector('[role="dialog"]:not([data-pwa-banner="true"]), [aria-modal="true"]')
  );

  const isActiveExamOrRecording = Boolean(
    document.querySelector('[data-pwa-busy="true"]')
  );

  return {
    hasFocusedEditableElement,
    hasUnsavedInputText,
    hasOpenModalDialog,
    isActiveExamOrRecording,
    userDeferredUpdate: deferredByUser,
  };
}

function stopAutoApplyCountdown(): void {
  if (countdownTimer !== null) {
    window.clearInterval(countdownTimer);
    countdownTimer = null;
  }
  if (state.autoApplyCountdownSec !== null) {
    setState({ autoApplyCountdownSec: null });
  }
}

function evaluateAndScheduleAutoApply(): void {
  if (!state.updateAvailable || state.isApplying) {
    stopAutoApplyCountdown();
    return;
  }

  const signals = inspectUserActivitySignals(state.deferredByUser);
  const safeToAutoApply = canAutoApplyUpdateSafely(signals);
  const busy =
    signals.hasFocusedEditableElement ||
    signals.hasUnsavedInputText ||
    signals.hasOpenModalDialog ||
    signals.isActiveExamOrRecording;

  if (state.isUserBusy !== busy) {
    setState({ isUserBusy: busy });
  }

  if (!safeToAutoApply) {
    stopAutoApplyCountdown();
    return;
  }

  // Already counting down
  if (countdownTimer !== null) {
    return;
  }

  let remaining = 5;
  setState({ autoApplyCountdownSec: remaining });

  countdownTimer = window.setInterval(() => {
    const liveSignals = inspectUserActivitySignals(state.deferredByUser);
    if (!canAutoApplyUpdateSafely(liveSignals) || state.isApplying || !state.updateAvailable) {
      stopAutoApplyCountdown();
      const nowBusy =
        liveSignals.hasFocusedEditableElement ||
        liveSignals.hasUnsavedInputText ||
        liveSignals.hasOpenModalDialog ||
        liveSignals.isActiveExamOrRecording;
      setState({ isUserBusy: nowBusy });
      return;
    }

    remaining -= 1;
    if (remaining <= 0) {
      stopAutoApplyCountdown();
      void applyPWAUpdate();
    } else {
      setState({ autoApplyCountdownSec: remaining });
    }
  }, 1000);
}

function performGuardedReload(targetVersion: string): boolean {
  if (reloadTriggered) return false;
  const decision = evaluateReloadGuard(readReloadGuardState(), targetVersion, Date.now());
  writeReloadGuardState(decision.nextState);
  if (!decision.allowed) {
    setState({ isApplying: false, autoApplyCountdownSec: null });
    return false;
  }
  reloadTriggered = true;
  window.location.reload();
  return true;
}

async function queryWorkerVersion(worker: ServiceWorker | null): Promise<string | null> {
  if (!worker) return null;
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timeout = window.setTimeout(() => resolve(null), 1500);
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timeout);
      const data = event.data as { type?: string; version?: string } | null;
      resolve(data?.type === 'SW_VERSION' && typeof data.version === 'string' ? data.version : null);
    };
    try {
      worker.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
    } catch {
      window.clearTimeout(timeout);
      resolve(null);
    }
  });
}

function markUpdateDetected(versionHint: string | null): void {
  const nextVersion = versionHint || state.availableVersion || `update-${Date.now()}`;
  const wasAvailable = state.updateAvailable;
  setState({
    updateAvailable: true,
    availableVersion: nextVersion,
  });

  // Only start safe auto-apply when first detected (or if not deferred by user)
  if (!wasAvailable || !state.deferredByUser) {
    evaluateAndScheduleAutoApply();
  }
}

function watchInstallingWorker(worker: ServiceWorker): void {
  worker.addEventListener('statechange', () => {
    if (worker.state === 'installed' && navigator.serviceWorker.controller) {
      void queryWorkerVersion(worker).then((ver) => {
        markUpdateDetected(ver);
      });
    }
  });
}

function attachRegistrationListeners(reg: ServiceWorkerRegistration): void {
  if (reg.waiting && navigator.serviceWorker.controller) {
    void queryWorkerVersion(reg.waiting).then((ver) => {
      markUpdateDetected(ver);
    });
  }

  if (reg.installing) {
    watchInstallingWorker(reg.installing);
  }

  reg.addEventListener('updatefound', () => {
    if (reg.installing) {
      watchInstallingWorker(reg.installing);
    }
  });
}

async function fetchRemoteVersion(): Promise<string | null> {
  try {
    const res = await fetch('/version.json', {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { version?: unknown } | null;
    return typeof data?.version === 'string' ? data.version.trim() : null;
  } catch {
    return null;
  }
}

export async function checkForPWAUpdate(force = false): Promise<boolean> {
  if (typeof window === 'undefined' || !navigator.onLine) {
    return false;
  }

  const now = Date.now();
  if (shouldThrottleUpdateCheck(lastCheckedAt, now, force)) {
    return state.updateAvailable;
  }
  lastCheckedAt = now;

  let detected = state.updateAvailable;

  // 1. Trigger browser byte-check on /sw.js (updateViaCache: 'none')
  if (swRegistration) {
    try {
      await swRegistration.update();
      if (swRegistration.waiting && navigator.serviceWorker.controller) {
        const waitingVersion = await queryWorkerVersion(swRegistration.waiting);
        markUpdateDetected(waitingVersion);
        detected = true;
      }
    } catch {
      // Ignore transient offline / network update error
    }
  }

  // 2. Cross-check lightweight /version.json so installed PWAs never miss a deploy
  const remoteVersion = await fetchRemoteVersion();
  if (remoteVersion && isNewerVersionAvailable(CURRENT_APP_VERSION, remoteVersion)) {
    // Re-trigger SW update if SW hadn't seen it yet
    if (swRegistration && !swRegistration.waiting) {
      try {
        await swRegistration.update();
      } catch {
        // Ignore
      }
    }
    markUpdateDetected(remoteVersion);
    detected = true;
  }

  return detected;
}

export async function applyPWAUpdate(): Promise<void> {
  if (typeof window === 'undefined' || state.isApplying) {
    return;
  }

  stopAutoApplyCountdown();
  setState({ isApplying: true, deferredByUser: false });

  const targetVersion = state.availableVersion || `v-${Date.now()}`;
  const waitingWorker = swRegistration?.waiting || null;

  if (waitingWorker && 'serviceWorker' in navigator) {
    pendingReloadOnControllerChange = true;
    try {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      pendingReloadOnControllerChange = false;
      performGuardedReload(targetVersion);
      return;
    }

    // Safety fallback in case controllerchange does not fire within 4s
    window.setTimeout(() => {
      if (pendingReloadOnControllerChange && !reloadTriggered) {
        pendingReloadOnControllerChange = false;
        performGuardedReload(targetVersion);
      }
    }, 4000);
    return;
  }

  // No waiting worker (e.g. already activated or version.json-only update) -> guarded reload
  performGuardedReload(targetVersion);
}

export function deferPWAUpdate(): void {
  stopAutoApplyCountdown();
  setState({ deferredByUser: true });
}

export function getPWAUpdateSnapshot(): PWAUpdateSnapshot {
  return { ...state };
}

export function subscribePWAUpdate(listener: Listener): () => void {
  listeners.add(listener);
  listener({ ...state });
  return () => {
    listeners.delete(listener);
  };
}

export function initPWAUpdates(): void {
  if (typeof window === 'undefined' || initialized) {
    return;
  }
  initialized = true;

  // Pause auto-update countdown immediately if user starts typing or interacting with inputs
  const handleUserInteraction = () => {
    if (!state.updateAvailable) return;
    const signals = inspectUserActivitySignals(state.deferredByUser);
    if (!canAutoApplyUpdateSafely(signals) && countdownTimer !== null) {
      stopAutoApplyCountdown();
      setState({ isUserBusy: true });
    }
  };

  window.addEventListener('keydown', handleUserInteraction, { passive: true });
  window.addEventListener('input', handleUserInteraction, { passive: true });
  window.addEventListener('focusin', handleUserInteraction, { passive: true });

  // Register Service Worker with updateViaCache: 'none' (critical for Android Chrome installed PWAs).
  // Only register in production builds — in Vite dev mode /sw.js is not generated and SPA fallback serves text/html.
  const canRegisterSw =
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    Boolean(import.meta.env.PROD);

  if (canRegisterSw) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!pendingReloadOnControllerChange) {
        return;
      }
      pendingReloadOnControllerChange = false;
      performGuardedReload(state.availableVersion || `sw-${Date.now()}`);
    });

    const registerWorker = async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
          updateViaCache: 'none',
        });
        swRegistration = reg;
        attachRegistrationListeners(reg);

        // Initial version & SW check shortly after startup
        initialCheckTimer = window.setTimeout(() => {
          void checkForPWAUpdate(true);
        }, 2500);
      } catch {
        // Ignore if service worker registration is blocked by browser privacy settings
      }
    };

    if (document.readyState === 'complete') {
      void registerWorker();
    } else {
      window.addEventListener(
        'load',
        () => {
          void registerWorker();
        },
        { once: true }
      );
    }
  } else {
    initialCheckTimer = window.setTimeout(() => {
      void checkForPWAUpdate(true);
    }, 2500);
  }

  // Re-check whenever installed PWA returns from background, reconnects, or regains focus
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkForPWAUpdate(false);
    }
  });

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      void checkForPWAUpdate(true);
    }
  });

  window.addEventListener('focus', () => {
    void checkForPWAUpdate(false);
  });

  window.addEventListener('online', () => {
    void checkForPWAUpdate(true);
  });

  periodicTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible' && navigator.onLine) {
      void checkForPWAUpdate(false);
    }
  }, PERIODIC_UPDATE_CHECK_INTERVAL_MS);

  // Prevent unused timer warnings if cleaned up in tests
  void periodicTimer;
  void initialCheckTimer;
}
