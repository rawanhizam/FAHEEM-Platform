import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasCompletedOnboarding,
  isLastOnboardingSlide,
  markOnboardingCompleted,
  nextOnboardingSlide,
  ONBOARDING_COOKIE_NAME,
  ONBOARDING_STORAGE_KEY,
  prevOnboardingSlide,
  resolveDefaultDashboardForUser,
  resolveInitialEntryScreen,
  type StorageLike,
} from './entryFlow';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('first-time visitor sees onboarding, and completion persists across visits', () => {
  const storage = createMemoryStorage();
  let cookie = '';

  assert.equal(hasCompletedOnboarding(storage, cookie), false);
  assert.equal(
    resolveInitialEntryScreen({ onboardingCompleted: false }),
    'onboarding'
  );

  markOnboardingCompleted(storage, (header) => {
    cookie = header.split(';')[0];
  });

  assert.equal(storage.getItem(ONBOARDING_STORAGE_KEY), 'true');
  assert.equal(cookie, `${ONBOARDING_COOKIE_NAME}=1`);
  assert.equal(hasCompletedOnboarding(storage, ''), true);
  assert.equal(hasCompletedOnboarding(null, cookie), true);

  assert.equal(
    resolveInitialEntryScreen({ onboardingCompleted: true }),
    'home'
  );
});

test('special entry links and autostart resolve cleanly without losing separation', () => {
  assert.equal(
    resolveInitialEntryScreen({ onboardingCompleted: false, autostart: true }),
    'home'
  );
  assert.equal(
    resolveInitialEntryScreen({ onboardingCompleted: false, verifyCode: 'FAHEEM-123' }),
    'verify_cert'
  );
  assert.equal(
    resolveInitialEntryScreen({ onboardingCompleted: false, isEmailLinkSignIn: true }),
    'login'
  );
  assert.equal(
    resolveInitialEntryScreen({ onboardingCompleted: true, screenParam: 'login' }),
    'login'
  );
  assert.equal(
    resolveInitialEntryScreen({ onboardingCompleted: true, screenParam: 'register' }),
    'register'
  );
  // First-time visitor ignores login/register param until onboarding completes
  assert.equal(
    resolveInitialEntryScreen({ onboardingCompleted: false, screenParam: 'login' }),
    'onboarding'
  );
});

test('onboarding slide navigation clamps cleanly at start and end bounds', () => {
  assert.equal(nextOnboardingSlide(0, 3), 1);
  assert.equal(nextOnboardingSlide(1, 3), 2);
  assert.equal(nextOnboardingSlide(2, 3), 2);
  assert.equal(prevOnboardingSlide(2), 1);
  assert.equal(prevOnboardingSlide(0), 0);
  assert.equal(isLastOnboardingSlide(0, 3), false);
  assert.equal(isLastOnboardingSlide(1, 3), false);
  assert.equal(isLastOnboardingSlide(2, 3), true);
});

test('role-based dashboard routing maps every role accurately after authentication', () => {
  assert.equal(
    resolveDefaultDashboardForUser({ roles: ['guardian'], activeStudentId: null }),
    'guardian'
  );
  assert.equal(
    resolveDefaultDashboardForUser({ roles: ['guardian'], activeStudentId: 12 }),
    'guardian'
  );
  assert.equal(
    resolveDefaultDashboardForUser({ roles: ['learner'], activeStudentId: 4 }),
    'workspace'
  );
  assert.equal(
    resolveDefaultDashboardForUser({ roles: ['admin'], activeStudentId: null }),
    'admin_dashboard'
  );
  assert.equal(
    resolveDefaultDashboardForUser({ roles: ['content_manager'], activeStudentId: null }),
    'content_dashboard'
  );
});
