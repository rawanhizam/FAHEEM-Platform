export interface SessionContentItemSpec {
  id: number;
  itemType: 'reading' | 'example' | 'activity' | 'assessment';
  weight: number;
  isMandatory: boolean;
}

export interface SessionProgressComputation {
  progressPct: number;
  allMandatoryCompleted: boolean;
  assessmentCompleted: boolean;
  canMarkCompleted: boolean;
  status: 'not_started' | 'previewed' | 'in_progress' | 'completed';
}

export function computeSessionProgress(params: {
  items: SessionContentItemSpec[];
  completedItemIds: number[];
  hasPreviewOpened: boolean;
  hasStarted: boolean;
}): SessionProgressComputation {
  const { items, completedItemIds, hasPreviewOpened, hasStarted } = params;
  if (items.length === 0) {
    return {
      progressPct: 0,
      allMandatoryCompleted: false,
      assessmentCompleted: false,
      canMarkCompleted: false,
      status: hasPreviewOpened ? 'previewed' : 'not_started',
    };
  }

  const completedSet = new Set(completedItemIds);
  const totalWeight = items.reduce((sum, item) => sum + Math.max(1, item.weight), 0);
  const completedWeight = items.reduce(
    (sum, item) => sum + (completedSet.has(item.id) ? Math.max(1, item.weight) : 0),
    0
  );

  const mandatoryItems = items.filter((item) => item.isMandatory);
  const allMandatoryCompleted =
    mandatoryItems.length > 0 &&
    mandatoryItems.every((item) => completedSet.has(item.id));

  const assessmentItems = items.filter((item) => item.itemType === 'assessment');
  const assessmentCompleted =
    assessmentItems.length === 0 ||
    assessmentItems.every((item) => completedSet.has(item.id));

  const canMarkCompleted = allMandatoryCompleted && assessmentCompleted;

  // Opening/previewing alone never marks a session complete or 100%
  let rawPct = totalWeight > 0 ? Math.round((completedWeight / totalWeight) * 100) : 0;
  if (!canMarkCompleted && rawPct >= 100) {
    rawPct = 95;
  }

  let status: SessionProgressComputation['status'] = 'not_started';
  if (canMarkCompleted) {
    status = 'completed';
    rawPct = 100;
  } else if (completedSet.size > 0 || hasStarted) {
    status = 'in_progress';
  } else if (hasPreviewOpened) {
    status = 'previewed';
  }

  return {
    progressPct: rawPct,
    allMandatoryCompleted,
    assessmentCompleted,
    canMarkCompleted,
    status,
  };
}

export interface LessonUnlockInput {
  lessonId: number;
  prerequisiteLessonId: number | null;
  status: string;
}

export function isLessonUnlockedForStudent(
  lesson: LessonUnlockInput,
  completedLessonIds: Set<number>
): boolean {
  if (lesson.status !== 'published') return false;
  if (!lesson.prerequisiteLessonId) return true;
  return completedLessonIds.has(lesson.prerequisiteLessonId);
}
