import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVersionedCacheNames,
  canAutoApplyUpdateSafely,
  classifyRequestCachePolicy,
  evaluateReloadGuard,
  isNewerVersionAvailable,
  PWA_FONTS_CACHE_NAME,
  selectOutdatedCacheNames,
  shouldThrottleUpdateCheck,
} from './pwaUpdatePolicy.ts';

test('classifyRequestCachePolicy never caches API, auth, non-GET, or version endpoints', () => {
  const origin = 'https://faheem.example.com';

  assert.equal(
    classifyRequestCachePolicy({ url: `${origin}/api/auth/me`, origin, method: 'GET' }),
    'network_only'
  );
  assert.equal(
    classifyRequestCachePolicy({ url: `${origin}/api/content/subjects`, origin, method: 'GET' }),
    'network_only'
  );
  assert.equal(
    classifyRequestCachePolicy({ url: `${origin}/version.json`, origin, method: 'GET' }),
    'network_only'
  );
  assert.equal(
    classifyRequestCachePolicy({ url: `${origin}/sw.js`, origin, method: 'GET' }),
    'network_only'
  );
  assert.equal(
    classifyRequestCachePolicy({ url: `${origin}/assets/app-abc.js`, origin, method: 'POST' }),
    'network_only'
  );
  assert.equal(
    classifyRequestCachePolicy({
      url: `${origin}/assets/app-abc.js`,
      origin,
      method: 'GET',
      hasAuthHeader: true,
    }),
    'network_only'
  );
  assert.equal(
    classifyRequestCachePolicy({
      url: 'https://identitytoolkit.googleapis.com/v1/accounts:lookup',
      origin,
      method: 'GET',
    }),
    'network_only'
  );
});

test('classifyRequestCachePolicy applies network-first to HTML/manifest and cache-first to hashed assets/fonts', () => {
  const origin = 'https://faheem.example.com';

  assert.equal(
    classifyRequestCachePolicy({
      url: `${origin}/`,
      origin,
      method: 'GET',
      mode: 'navigate',
      destination: 'document',
    }),
    'network_first_page'
  );
  assert.equal(
    classifyRequestCachePolicy({
      url: `${origin}/index.html`,
      origin,
      method: 'GET',
      mode: 'navigate',
    }),
    'network_first_page'
  );
  assert.equal(
    classifyRequestCachePolicy({
      url: `${origin}/manifest.webmanifest`,
      origin,
      method: 'GET',
    }),
    'network_first_manifest'
  );
  assert.equal(
    classifyRequestCachePolicy({
      url: `${origin}/assets/index-CC3mijNM.js`,
      origin,
      method: 'GET',
    }),
    'cache_first_asset'
  );
  assert.equal(
    classifyRequestCachePolicy({
      url: `${origin}/pwa-192x192.png`,
      origin,
      method: 'GET',
    }),
    'stale_while_revalidate_static'
  );
  assert.equal(
    classifyRequestCachePolicy({
      url: 'https://fonts.gstatic.com/s/cairo/v28/SLXVc1nY6HkvangtZmpcWmhzfH5lWWgcQyyS4J0.woff2',
      origin,
      method: 'GET',
    }),
    'cache_first_font'
  );
});

test('selectOutdatedCacheNames removes legacy Workbox and old FAHEEM caches while preserving current and unrelated caches', () => {
  const v2Caches = buildVersionedCacheNames('v2.0.0');
  const existing = [
    'workbox-precache-v2-https://faheem.example.com/',
    'google-fonts-cache',
    'faheem-pwa-precache-v1.0.0',
    'faheem-pwa-pages-v1.0.0',
    'faheem-pwa-static-v1.0.0',
    v2Caches.precache,
    v2Caches.pages,
    v2Caches.staticAssets,
    PWA_FONTS_CACHE_NAME,
    'unrelated-custom-cache',
  ];

  const toDelete = selectOutdatedCacheNames(existing, 'v2.0.0');
  assert.deepEqual(toDelete, [
    'workbox-precache-v2-https://faheem.example.com/',
    'google-fonts-cache',
    'faheem-pwa-precache-v1.0.0',
    'faheem-pwa-pages-v1.0.0',
    'faheem-pwa-static-v1.0.0',
  ]);
});

test('evaluateReloadGuard prevents infinite reload loops for same version and excessive reloads', () => {
  const t0 = 1_700_000_000_000;

  // First reload for v2 -> allowed
  const r1 = evaluateReloadGuard(null, 'v2', t0);
  assert.equal(r1.allowed, true);
  assert.equal(r1.reason, 'ok');

  // Immediate second reload for same v2 -> blocked by cooldown
  const r2 = evaluateReloadGuard(r1.nextState, 'v2', t0 + 10_000);
  assert.equal(r2.allowed, false);
  assert.equal(r2.reason, 'same_version_cooldown');

  // Reload for a brand-new v3 within window -> allowed (2nd reload)
  const r3 = evaluateReloadGuard(r1.nextState, 'v3', t0 + 20_000);
  assert.equal(r3.allowed, true);

  // Third reload within 2-minute window -> blocked
  const r4 = evaluateReloadGuard(r3.nextState, 'v4', t0 + 30_000);
  assert.equal(r4.allowed, false);
  assert.equal(r4.reason, 'too_many_reloads');

  // After 2-minute window expires -> allowed again
  const r5 = evaluateReloadGuard(r3.nextState, 'v4', t0 + 180_000);
  assert.equal(r5.allowed, true);
});

test('canAutoApplyUpdateSafely protects unsaved work, focused inputs, modals, active exams, and deferred prompts', () => {
  assert.equal(
    canAutoApplyUpdateSafely({
      hasFocusedEditableElement: false,
      hasUnsavedInputText: false,
      hasOpenModalDialog: false,
      isActiveExamOrRecording: false,
      userDeferredUpdate: false,
    }),
    true
  );

  assert.equal(
    canAutoApplyUpdateSafely({
      hasFocusedEditableElement: true,
      hasUnsavedInputText: false,
      hasOpenModalDialog: false,
      isActiveExamOrRecording: false,
      userDeferredUpdate: false,
    }),
    false
  );

  assert.equal(
    canAutoApplyUpdateSafely({
      hasFocusedEditableElement: false,
      hasUnsavedInputText: true,
      hasOpenModalDialog: false,
      isActiveExamOrRecording: false,
      userDeferredUpdate: false,
    }),
    false
  );

  assert.equal(
    canAutoApplyUpdateSafely({
      hasFocusedEditableElement: false,
      hasUnsavedInputText: false,
      hasOpenModalDialog: true,
      isActiveExamOrRecording: false,
      userDeferredUpdate: false,
    }),
    false
  );

  assert.equal(
    canAutoApplyUpdateSafely({
      hasFocusedEditableElement: false,
      hasUnsavedInputText: false,
      hasOpenModalDialog: false,
      isActiveExamOrRecording: true,
      userDeferredUpdate: false,
    }),
    false
  );
});

test('isNewerVersionAvailable and shouldThrottleUpdateCheck handle version comparison and throttling', () => {
  assert.equal(isNewerVersionAvailable('v1', 'v2'), true);
  assert.equal(isNewerVersionAvailable('v2', 'v2'), false);
  assert.equal(isNewerVersionAvailable('dev', 'v2'), false);
  assert.equal(isNewerVersionAvailable('v1', ''), false);

  assert.equal(shouldThrottleUpdateCheck(0, 1000), false);
  assert.equal(shouldThrottleUpdateCheck(1000, 10_000), true);
  assert.equal(shouldThrottleUpdateCheck(1000, 40_000), false);
  assert.equal(shouldThrottleUpdateCheck(1000, 2000, true), false);
});
