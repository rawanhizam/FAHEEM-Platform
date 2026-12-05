export interface DraftLessonNode {
  id?: number;
  unitId?: number;
  unitTitle: string;
  title: string;
  description: string;
  objectives: string[];
  startPage: number;
  endPage: number;
  estimatedMinutes: number;
  sortOrder: number;
  status?: string;
  pdfAssetId?: number | null;
  splitError?: string | null;
}

export interface PageRangeValidationResult {
  valid: boolean;
  error?: string;
}

export function validateLessonPageRange(
  startPage: number,
  endPage: number,
  totalPages: number | null | undefined
): PageRangeValidationResult {
  if (!Number.isInteger(startPage) || !Number.isInteger(endPage)) {
    return { valid: false, error: 'يجب أن تكون أرقام الصفحات أعداداً صحيحة.' };
  }
  if (startPage < 1 || endPage < 1) {
    return { valid: false, error: 'رقم الصفحة يجب أن يبدأ من 1 فأكثر.' };
  }
  if (endPage < startPage) {
    return {
      valid: false,
      error: `صفحة النهاية (${endPage}) لا يمكن أن تسبق صفحة البداية (${startPage}).`,
    };
  }
  if (typeof totalPages === 'number' && totalPages > 0 && endPage > totalPages) {
    return {
      valid: false,
      error: `صفحة النهاية (${endPage}) تتجاوز إجمالي صفحات الكتاب (${totalPages}).`,
    };
  }
  return { valid: true };
}

export function normalizeAndValidateDivisionDraft(
  rawLessons: DraftLessonNode[],
  totalPages: number | null | undefined
): {
  valid: boolean;
  errors: string[];
  warnings: string[];
  lessons: DraftLessonNode[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Array.isArray(rawLessons) || rawLessons.length === 0) {
    return {
      valid: false,
      errors: ['يجب وجود درس واحد على الأقل قبل حفظ البنية أو اعتمادها.'],
      warnings: [],
      lessons: [],
    };
  }

  const normalized: DraftLessonNode[] = rawLessons.map((item, idx) => {
    const cleanTitle = String(item.title || '').trim();
    const cleanUnit = String(item.unitTitle || 'الوحدة الأولى').trim() || 'الوحدة الأولى';
    const cleanDesc = String(item.description || '').trim();
    const cleanObjectives = Array.isArray(item.objectives)
      ? item.objectives.map((o) => String(o).trim()).filter(Boolean)
      : [];
    const startPage = Math.trunc(Number(item.startPage));
    const endPage = Math.trunc(Number(item.endPage));
    const estimatedMinutes = Math.max(5, Math.min(240, Math.trunc(Number(item.estimatedMinutes) || 20)));

    if (!cleanTitle) {
      errors.push(`الدرس رقم ${idx + 1} يحتاج إلى عنوان واضح.`);
    }

    const rangeCheck = validateLessonPageRange(startPage, endPage, totalPages);
    if (!rangeCheck.valid && rangeCheck.error) {
      errors.push(`الدرس "${cleanTitle || `#${idx + 1}`}": ${rangeCheck.error}`);
    }

    return {
      ...item,
      unitTitle: cleanUnit,
      title: cleanTitle,
      description: cleanDesc,
      objectives: cleanObjectives,
      startPage,
      endPage,
      estimatedMinutes,
      sortOrder: idx + 1,
    };
  });

  // Check overlaps & ordering consistency without discarding editor's explicit order
  const validRangeLessons = normalized
    .filter((l) => Number.isInteger(l.startPage) && Number.isInteger(l.endPage) && l.endPage >= l.startPage)
    .slice()
    .sort((a, b) => a.startPage - b.startPage || a.sortOrder - b.sortOrder);

  for (let i = 1; i < validRangeLessons.length; i += 1) {
    const prev = validRangeLessons[i - 1];
    const curr = validRangeLessons[i];
    if (curr.startPage <= prev.endPage) {
      warnings.push(
        `يوجد تداخل في الصفحات بين "${prev.title}" (${prev.startPage}-${prev.endPage}) و"${curr.title}" (${curr.startPage}-${curr.endPage}).`
      );
    } else if (curr.startPage > prev.endPage + 1) {
      warnings.push(
        `الصفحات ${prev.endPage + 1} إلى ${curr.startPage - 1} غير مغطاة بأي درس حالياً.`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    lessons: normalized,
  };
}

export function mergeDraftLessons(
  lessons: DraftLessonNode[],
  firstIndex: number
): DraftLessonNode[] {
  if (firstIndex < 0 || firstIndex >= lessons.length - 1) {
    return lessons;
  }
  const first = lessons[firstIndex];
  const second = lessons[firstIndex + 1];
  const mergedObjectives = Array.from(
    new Set([...(first.objectives || []), ...(second.objectives || [])])
  );
  const combinedDesc = [first.description, second.description]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' — ');

  const merged: DraftLessonNode = {
    ...first,
    title: first.title,
    description: combinedDesc,
    objectives: mergedObjectives,
    startPage: Math.min(first.startPage, second.startPage),
    endPage: Math.max(first.endPage, second.endPage),
    estimatedMinutes: Math.min(180, (first.estimatedMinutes || 20) + (second.estimatedMinutes || 20)),
    pdfAssetId: null,
    splitError: null,
  };

  const next = [
    ...lessons.slice(0, firstIndex),
    merged,
    ...lessons.slice(firstIndex + 2),
  ];

  return next.map((item, idx) => ({ ...item, sortOrder: idx + 1 }));
}

export function splitDraftLesson(
  lessons: DraftLessonNode[],
  index: number,
  splitAfterPage: number
): { valid: boolean; error?: string; lessons: DraftLessonNode[] } {
  const target = lessons[index];
  if (!target) {
    return { valid: false, error: 'الدرس المحدد غير موجود.', lessons };
  }
  if (target.endPage <= target.startPage) {
    return {
      valid: false,
      error: 'لا يمكن تقسيم درس مكون من صفحة واحدة فقط.',
      lessons,
    };
  }
  const splitPoint = Math.trunc(Number(splitAfterPage));
  if (splitPoint < target.startPage || splitPoint >= target.endPage) {
    return {
      valid: false,
      error: `صفحة التقسيم يجب أن تكون بين ${target.startPage} و ${target.endPage - 1}.`,
      lessons,
    };
  }

  const part1: DraftLessonNode = {
    ...target,
    title: `${target.title} (الجزء الأول)`,
    endPage: splitPoint,
    estimatedMinutes: Math.max(10, Math.round((target.estimatedMinutes || 20) / 2)),
    pdfAssetId: null,
    splitError: null,
  };

  const part2: DraftLessonNode = {
    unitTitle: target.unitTitle,
    title: `${target.title} (الجزء الثاني)`,
    description: target.description,
    objectives: target.objectives,
    startPage: splitPoint + 1,
    endPage: target.endPage,
    estimatedMinutes: Math.max(10, Math.round((target.estimatedMinutes || 20) / 2)),
    sortOrder: target.sortOrder + 1,
    status: 'draft',
    pdfAssetId: null,
    splitError: null,
  };

  const next = [
    ...lessons.slice(0, index),
    part1,
    part2,
    ...lessons.slice(index + 1),
  ].map((item, idx) => ({ ...item, sortOrder: idx + 1 }));

  return { valid: true, lessons: next };
}

export function reorderDraftLesson(
  lessons: DraftLessonNode[],
  index: number,
  direction: 'up' | 'down'
): DraftLessonNode[] {
  const swapWith = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || index >= lessons.length || swapWith < 0 || swapWith >= lessons.length) {
    return lessons;
  }
  const copy = lessons.slice();
  const tmp = copy[index];
  copy[index] = copy[swapWith];
  copy[swapWith] = tmp;
  return copy.map((item, idx) => ({ ...item, sortOrder: idx + 1 }));
}

export function computeSubjectCompletionStats<T extends { completed?: boolean }>(
  lessons: T[]
): { total: number; completed: number; percentage: number } {
  const total = lessons.length;
  if (total === 0) {
    return { total: 0, completed: 0, percentage: 0 };
  }
  const completed = lessons.filter((l) => Boolean(l.completed)).length;
  return {
    total,
    completed,
    percentage: Math.round((completed / total) * 100),
  };
}

export function filterStudentVisibleLessons<T extends { status: string; sortOrder: number }>(
  lessons: T[]
): T[] {
  return lessons
    .filter((l) => l.status === 'published')
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);
}
