import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSubjectCompletionStats,
  filterStudentVisibleLessons,
  mergeDraftLessons,
  normalizeAndValidateDivisionDraft,
  reorderDraftLesson,
  splitDraftLesson,
  validateLessonPageRange,
  type DraftLessonNode,
} from './textbookDivision';

test('validateLessonPageRange rejects invalid bounds and accepts valid PDF ranges', () => {
  assert.equal(validateLessonPageRange(1, 5, 20).valid, true);
  assert.equal(validateLessonPageRange(0, 5, 20).valid, false);
  assert.equal(validateLessonPageRange(6, 4, 20).valid, false);
  assert.equal(validateLessonPageRange(15, 25, 20).valid, false);
  assert.equal(validateLessonPageRange(1.5, 4, 20).valid, false);
});

test('normalizeAndValidateDivisionDraft validates titles, detects gaps/overlaps, and normalizes sortOrder', () => {
  const sample: DraftLessonNode[] = [
    {
      unitTitle: 'الوحدة الأولى',
      title: 'القيمة المنزلية',
      description: 'شرح القيمة المنزلية للأعداد',
      objectives: ['قراءة الأعداد'],
      startPage: 1,
      endPage: 4,
      estimatedMinutes: 25,
      sortOrder: 9,
    },
    {
      unitTitle: 'الوحدة الأولى',
      title: 'مقارنة الأعداد',
      description: 'مقارنة وترتيب الأعداد',
      objectives: ['استعمال الرموز'],
      startPage: 6,
      endPage: 9,
      estimatedMinutes: 20,
      sortOrder: 20,
    },
  ];

  const result = normalizeAndValidateDivisionDraft(sample, 10);
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /5 إلى 5/);
  assert.equal(result.lessons[0].sortOrder, 1);
  assert.equal(result.lessons[1].sortOrder, 2);

  const badResult = normalizeAndValidateDivisionDraft(
    [{ ...sample[0], title: '   ', startPage: 5, endPage: 2 }],
    10
  );
  assert.equal(badResult.valid, false);
  assert.equal(badResult.errors.length, 2);
});

test('mergeDraftLessons combines adjacent lessons and clears stale split assets', () => {
  const initial: DraftLessonNode[] = [
    {
      id: 11,
      unitTitle: 'الوحدة 1',
      title: 'الدرس الأول',
      description: 'مقدمة الكسور',
      objectives: ['هدف 1'],
      startPage: 1,
      endPage: 3,
      estimatedMinutes: 15,
      sortOrder: 1,
      pdfAssetId: 99,
    },
    {
      id: 12,
      unitTitle: 'الوحدة 1',
      title: 'الدرس الثاني',
      description: 'تمارين الكسور',
      objectives: ['هدف 2'],
      startPage: 4,
      endPage: 6,
      estimatedMinutes: 20,
      sortOrder: 2,
      pdfAssetId: 100,
    },
  ];

  const merged = mergeDraftLessons(initial, 0);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].startPage, 1);
  assert.equal(merged[0].endPage, 6);
  assert.equal(merged[0].objectives.length, 2);
  assert.equal(merged[0].pdfAssetId, null);
  assert.equal(merged[0].estimatedMinutes, 35);
});

test('splitDraftLesson divides a multi-page lesson cleanly and rejects invalid split points', () => {
  const initial: DraftLessonNode[] = [
    {
      id: 21,
      unitTitle: 'الوحدة 2',
      title: 'الجمع والطرح',
      description: 'جمع الكسور وطرحها',
      objectives: ['جمع الكسور'],
      startPage: 10,
      endPage: 15,
      estimatedMinutes: 30,
      sortOrder: 1,
      pdfAssetId: 50,
    },
  ];

  const badSplit = splitDraftLesson(initial, 0, 15);
  assert.equal(badSplit.valid, false);

  const goodSplit = splitDraftLesson(initial, 0, 12);
  assert.equal(goodSplit.valid, true);
  assert.equal(goodSplit.lessons.length, 2);
  assert.equal(goodSplit.lessons[0].startPage, 10);
  assert.equal(goodSplit.lessons[0].endPage, 12);
  assert.equal(goodSplit.lessons[0].pdfAssetId, null);
  assert.equal(goodSplit.lessons[1].startPage, 13);
  assert.equal(goodSplit.lessons[1].endPage, 15);
  assert.equal(goodSplit.lessons[1].sortOrder, 2);
});

test('reorderDraftLesson swaps adjacent lessons and reindexes sortOrder', () => {
  const initial: DraftLessonNode[] = [
    { unitTitle: 'و', title: 'أول', description: '', objectives: [], startPage: 1, endPage: 2, estimatedMinutes: 15, sortOrder: 1 },
    { unitTitle: 'و', title: 'ثانٍ', description: '', objectives: [], startPage: 3, endPage: 4, estimatedMinutes: 15, sortOrder: 2 },
  ];
  const moved = reorderDraftLesson(initial, 1, 'up');
  assert.equal(moved[0].title, 'ثانٍ');
  assert.equal(moved[0].sortOrder, 1);
  assert.equal(moved[1].title, 'أول');
  assert.equal(moved[1].sortOrder, 2);
});

test('filterStudentVisibleLessons hides drafts and computeSubjectCompletionStats computes percentage', () => {
  const all = [
    { id: 1, status: 'draft', sortOrder: 1, completed: true },
    { id: 2, status: 'published', sortOrder: 3, completed: true },
    { id: 3, status: 'published', sortOrder: 2, completed: false },
  ];
  const visible = filterStudentVisibleLessons(all);
  assert.deepEqual(
    visible.map((v) => v.id),
    [3, 2]
  );
  assert.deepEqual(computeSubjectCompletionStats(visible), {
    total: 2,
    completed: 1,
    percentage: 50,
  });
});
