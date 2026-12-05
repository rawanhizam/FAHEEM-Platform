import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessGuardianPortal,
  canAccessStudentRecord,
  canUseStudentLearningTools,
  isGuardianOnly,
} from './access';
import {
  classifyAcademicLevel,
  classifyExamTiming,
  classifySkillMasteryTier,
  mapNotificationToGuardianNav,
  resolveGuardianSafeNav,
} from './guardianMonitoring';

test('RBAC isolates guardian-only accounts without affecting learner, content_manager, or admin', () => {
  assert.equal(isGuardianOnly(['guardian']), true);
  assert.equal(canUseStudentLearningTools(['guardian']), false);
  assert.equal(canAccessGuardianPortal(['guardian']), true);

  // Student (learner) must remain 100% untouched
  assert.equal(isGuardianOnly(['learner']), false);
  assert.equal(canUseStudentLearningTools(['learner']), true);
  assert.equal(canAccessGuardianPortal(['learner']), false);

  // Content manager and admin must remain 100% untouched
  assert.equal(isGuardianOnly(['admin']), false);
  assert.equal(canUseStudentLearningTools(['admin']), true);
  assert.equal(isGuardianOnly(['content_manager']), false);
  assert.equal(canUseStudentLearningTools(['content_manager']), true);
  assert.equal(isGuardianOnly(['admin', 'guardian']), false);
  assert.equal(canUseStudentLearningTools(['admin', 'guardian']), true);
});

test('canAccessStudentRecord restricts guardians strictly to their linked children', () => {
  assert.equal(
    canAccessStudentRecord({
      actorRoles: ['guardian'],
      actorStudentProfileId: null,
      linkedStudentIds: [11, 22],
      targetStudentId: 11,
    }),
    true
  );
  assert.equal(
    canAccessStudentRecord({
      actorRoles: ['guardian'],
      actorStudentProfileId: null,
      linkedStudentIds: [11, 22],
      targetStudentId: 99,
    }),
    false
  );
  // Learner can still access only their own record
  assert.equal(
    canAccessStudentRecord({
      actorRoles: ['learner'],
      actorStudentProfileId: 5,
      linkedStudentIds: [],
      targetStudentId: 5,
    }),
    true
  );
  assert.equal(
    canAccessStudentRecord({
      actorRoles: ['learner'],
      actorStudentProfileId: 5,
      linkedStudentIds: [],
      targetStudentId: 6,
    }),
    false
  );
});

test('resolveGuardianSafeNav blocks student learning routes and preserves guardian routes', () => {
  assert.equal(resolveGuardianSafeNav('workspace'), 'guardian');
  assert.equal(resolveGuardianSafeNav('subjects'), 'guardian');
  assert.equal(resolveGuardianSafeNav('assessments'), 'guardian');
  assert.equal(resolveGuardianSafeNav('library'), 'guardian');
  assert.equal(resolveGuardianSafeNav('profile'), 'guardian');
  assert.equal(resolveGuardianSafeNav('admin_dashboard'), 'guardian');

  assert.equal(resolveGuardianSafeNav('guardian'), 'guardian');
  assert.equal(resolveGuardianSafeNav('guardian_schedule'), 'guardian_schedule');
  assert.equal(resolveGuardianSafeNav('guardian_exams'), 'guardian_exams');
  assert.equal(resolveGuardianSafeNav('guardian_grades'), 'guardian_grades');
  assert.equal(resolveGuardianSafeNav('guardian_evaluations'), 'guardian_evaluations');
  assert.equal(resolveGuardianSafeNav('guardian_progress'), 'guardian_progress');
  assert.equal(resolveGuardianSafeNav('guardian_reports'), 'guardian_reports');
  assert.equal(resolveGuardianSafeNav('support'), 'support');
  assert.equal(resolveGuardianSafeNav('settings'), 'settings');
});

test('mapNotificationToGuardianNav maps notifications to guardian monitoring sections', () => {
  assert.equal(mapNotificationToGuardianNav('schedule', 'schedule'), 'guardian_schedule');
  assert.equal(mapNotificationToGuardianNav('assessment', 'assessments'), 'guardian_exams');
  assert.equal(mapNotificationToGuardianNav('support', 'support'), 'support');
  assert.equal(mapNotificationToGuardianNav('system', 'workspace'), 'guardian_reports');
});

test('classifyAcademicLevel evaluates student standing deterministically', () => {
  assert.equal(
    classifyAcademicLevel({ averageScorePct: 0, completionRatePct: 0, attemptsCount: 0 }).levelKey,
    'new_student'
  );
  assert.equal(
    classifyAcademicLevel({ averageScorePct: 94, completionRatePct: 85, attemptsCount: 3 }).levelKey,
    'excellent'
  );
  assert.equal(
    classifyAcademicLevel({ averageScorePct: 80, completionRatePct: 70, attemptsCount: 2 }).levelKey,
    'very_good'
  );
  assert.equal(
    classifyAcademicLevel({ averageScorePct: 65, completionRatePct: 60, attemptsCount: 2 }).levelKey,
    'good'
  );
  assert.equal(
    classifyAcademicLevel({ averageScorePct: 45, completionRatePct: 40, attemptsCount: 2 }).levelKey,
    'needs_support'
  );
});

test('classifyExamTiming categorizes completed, upcoming, overdue, and open exams accurately', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  assert.equal(
    classifyExamTiming({
      dueAt: '2026-12-05T10:00:00Z',
      now,
      attemptsCount: 1,
      maxAttempts: 3,
      passed: true,
    }).status,
    'completed'
  );
  const upcoming = classifyExamTiming({
    dueAt: '2026-12-05T10:00:00Z',
    now,
    attemptsCount: 0,
    maxAttempts: 3,
    passed: false,
  });
  assert.equal(upcoming.status, 'upcoming');
  assert.equal(upcoming.daysRemaining, 3);

  assert.equal(
    classifyExamTiming({
      dueAt: '2026-12-01T10:00:00Z',
      now,
      attemptsCount: 0,
      maxAttempts: 3,
      passed: false,
    }).status,
    'overdue'
  );
  assert.equal(
    classifyExamTiming({
      dueAt: null,
      now,
      attemptsCount: 0,
      maxAttempts: 3,
      passed: false,
    }).status,
    'available'
  );
});

test('classifySkillMasteryTier returns mastered, developing, and needs_support tiers', () => {
  assert.equal(classifySkillMasteryTier(85).tier, 'mastered');
  assert.equal(classifySkillMasteryTier(65).tier, 'developing');
  assert.equal(classifySkillMasteryTier(40).tier, 'needs_support');
});
