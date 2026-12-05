export type UserRole = 'admin' | 'content_manager' | 'learner' | 'guardian';

export function hasAnyRole(userRoles: string[], allowed: UserRole[]): boolean {
  return userRoles.some((r) => allowed.includes(r as UserRole));
}

export function canManageContent(userRoles: string[]): boolean {
  return hasAnyRole(userRoles, ['admin', 'content_manager']);
}

export function canPublishContent(userRoles: string[]): boolean {
  return hasAnyRole(userRoles, ['admin', 'content_manager']);
}

export function canManageUsersAndSettings(userRoles: string[]): boolean {
  return hasAnyRole(userRoles, ['admin']);
}

export function canAccessStudentRecord(params: {
  actorRoles: string[];
  actorStudentProfileId: number | null;
  linkedStudentIds: number[];
  targetStudentId: number;
}): boolean {
  const { actorRoles, actorStudentProfileId, linkedStudentIds, targetStudentId } = params;
  if (hasAnyRole(actorRoles, ['admin', 'content_manager'])) {
    return true;
  }
  if (actorRoles.includes('learner') && actorStudentProfileId === targetStudentId) {
    return true;
  }
  if (actorRoles.includes('guardian') && linkedStudentIds.includes(targetStudentId)) {
    return true;
  }
  return false;
}

export function isGuardianOnly(userRoles: string[]): boolean {
  return (
    userRoles.includes('guardian') &&
    !hasAnyRole(userRoles, ['admin', 'content_manager', 'learner'])
  );
}

export function canUseStudentLearningTools(userRoles: string[]): boolean {
  return !isGuardianOnly(userRoles);
}

export function canAccessGuardianPortal(userRoles: string[]): boolean {
  return userRoles.includes('guardian');
}

export function sanitizeQuestionForLearner<
  T extends { correctAnswer?: unknown; explanation?: unknown }
>(
  question: T,
  includeSolution: boolean
): Omit<T, 'correctAnswer' | 'explanation'> & {
  correctAnswer?: unknown;
  explanation?: unknown;
} {
  if (includeSolution) {
    return question;
  }
  const { correctAnswer: _hidden, explanation: _hiddenExp, ...safe } = question;
  return safe;
}
