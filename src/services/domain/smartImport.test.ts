import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBundleSha256,
  matchGradeTermSubjectFromCatalog,
  normalizeArabicText,
  normalizeScheduleTime,
  parseArabicDayOfWeek,
  toWesternDigits,
  validateAndEnrichAssessmentDraft,
  validateAndEnrichScheduleDraft,
  type CatalogGradeRef,
  type CatalogSubjectRef,
} from './smartImport';

const SAMPLE_GRADES: CatalogGradeRef[] = [
  {
    id: 5,
    orderIndex: 5,
    name: 'الصف الخامس الابتدائي',
    terms: [
      { id: 51, termNumber: 1, name: 'الفصل الدراسي الأول', shortName: 'الفصل الأول' },
      { id: 52, termNumber: 2, name: 'الفصل الدراسي الثاني', shortName: 'الفصل الثاني' },
    ],
  },
  {
    id: 7,
    orderIndex: 7,
    name: 'الصف الأول المتوسط',
    terms: [
      { id: 71, termNumber: 1, name: 'الفصل الدراسي الأول', shortName: 'الفصل الأول' },
      { id: 72, termNumber: 2, name: 'الفصل الدراسي الثاني', shortName: 'الفصل الثاني' },
    ],
  },
];

const SAMPLE_SUBJECTS: CatalogSubjectRef[] = [
  { id: 101, title: 'العلوم', gradeLevelId: 5, academicTermId: 51 },
  { id: 102, title: 'الرياضيات', gradeLevelId: 5, academicTermId: 51 },
  { id: 201, title: 'العلوم', gradeLevelId: 7, academicTermId: 72 },
];

test('toWesternDigits and normalizeArabicText normalize Arabic-Indic digits and diacritics', () => {
  assert.equal(toWesternDigits('٠٨:٣٠ ص'), '08:30 ص');
  assert.equal(normalizeArabicText('الفَصْلُ الدِّراسِيُّ الأوَّل'), 'الفصل الدراسي الاول');
});

test('parseArabicDayOfWeek parses Arabic and English weekdays accurately', () => {
  assert.equal(parseArabicDayOfWeek('الأحد'), 0);
  assert.equal(parseArabicDayOfWeek('الاثنين'), 1);
  assert.equal(parseArabicDayOfWeek('الثلاثاء'), 2);
  assert.equal(parseArabicDayOfWeek('الأربعاء'), 3);
  assert.equal(parseArabicDayOfWeek('الخميس'), 4);
  assert.equal(parseArabicDayOfWeek('Wednesday'), 3);
  assert.equal(parseArabicDayOfWeek('غير معروف'), null);
});

test('normalizeScheduleTime handles Arabic AM/PM, Arabic digits, and rejects garbage without guessing', () => {
  assert.equal(normalizeScheduleTime('٨:٠٠ ص'), '08:00');
  assert.equal(normalizeScheduleTime('١:١٥ م'), '13:15');
  assert.equal(normalizeScheduleTime('12:30 م'), '12:30');
  assert.equal(normalizeScheduleTime('12:00 ص'), '00:00');
  assert.equal(normalizeScheduleTime('09:45'), '09:45');
  assert.equal(normalizeScheduleTime('غير واضح'), null);
  assert.equal(normalizeScheduleTime('25:99'), null);
});

test('computeBundleSha256 is deterministic and differentiates import type and page order', () => {
  const h1 = computeBundleSha256('assessment', ['aaa', 'bbb']);
  const h2 = computeBundleSha256('assessment', ['aaa', 'bbb']);
  const h3 = computeBundleSha256('assessment', ['bbb', 'aaa']);
  const h4 = computeBundleSha256('class_schedule', ['aaa', 'bbb']);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.notEqual(h1, h4);
});

test('matchGradeTermSubjectFromCatalog distinguishes elementary vs middle school subjects', () => {
  const res = matchGradeTermSubjectFromCatalog({
    gradeNameRaw: 'الأول المتوسط',
    termNameRaw: 'الفصل الدراسي الثاني',
    subjectNameRaw: 'مادة العلوم',
    grades: SAMPLE_GRADES,
    subjects: SAMPLE_SUBJECTS,
  });
  assert.equal(res.gradeLevelId, 7);
  assert.equal(res.academicTermId, 72);
  assert.equal(res.subjectId, 201);
});

test('validateAndEnrichAssessmentDraft preserves question order and flags missing answers without guessing', () => {
  const draft = validateAndEnrichAssessmentDraft(
    {
      title: 'اختبار الوحدة الأولى',
      subjectNameRaw: 'العلوم',
      gradeNameRaw: 'الصف الخامس الابتدائي',
      termNameRaw: 'الفصل الأول',
      durationMinutes: 25,
      questions: [
        {
          orderIndex: 1,
          type: 'mcq',
          prompt: 'ما وحدة قياس الكتلة؟',
          options: ['المتر', 'الكيلوجرام', 'الثانية'],
          correctAnswer: 'الكيلوجرام',
          hasExplicitAnswerInFile: true,
          marks: 2,
          skillTag: 'القياس',
          difficulty: 'easy',
          explanation: '',
          sourcePage: 1,
          uncertainFields: [],
          reviewNote: '',
        },
        {
          orderIndex: 2,
          type: 'mcq',
          prompt: 'أي مما يلي يمثل تغيرًا كيميائيًا؟',
          options: ['ذوبان الجليد', 'صدأ الحديد', 'تقطيع الورق'],
          correctAnswer: null,
          hasExplicitAnswerInFile: false,
          marks: null,
          skillTag: 'التغيرات الكيميائية',
          difficulty: 'medium',
          explanation: '',
          sourcePage: 1,
          uncertainFields: ['correctAnswer'],
          reviewNote: 'لم ترد الإجابة في الملف',
        },
      ],
    },
    { grades: SAMPLE_GRADES, subjects: SAMPLE_SUBJECTS }
  );

  assert.equal(draft.subjectId, 101);
  assert.equal(draft.gradeLevelId, 5);
  assert.equal(draft.academicTermId, 51);
  assert.equal(draft.questions.length, 2);
  assert.equal(draft.questions[0].orderIndex, 1);
  assert.equal(draft.questions[1].orderIndex, 2);
  assert.equal(draft.questions[1].correctAnswer, null);
  assert.equal(draft.questions[1].hasExplicitAnswerInFile, false);
  assert.ok(
    draft.issues.some((i) => i.field === 'correctAnswer' && i.itemIndex === 1 && i.severity === 'warning'),
    'Should warn about missing correct answer on question 2'
  );
  assert.ok(
    draft.issues.some((i) => i.field === 'marks' && i.itemIndex === 1),
    'Should flag missing marks on question 2'
  );
});

test('validateAndEnrichScheduleDraft detects overlapping class periods and unmapped subjects', () => {
  const draft = validateAndEnrichScheduleDraft(
    {
      gradeNameRaw: 'الصف الخامس الابتدائي',
      termNameRaw: 'الفصل الدراسي الأول',
      slots: [
        {
          orderIndex: 1,
          dayOfWeek: null,
          dayNameRaw: 'الأحد',
          periodLabel: 'الحصة الأولى',
          startTime: '٨:٠٠ ص',
          endTime: '٨:٤٥ ص',
          subjectNameRaw: 'الرياضيات',
          subjectId: null,
          lessonNameRaw: '',
          lessonId: null,
          teacherName: 'أ. خالد',
          notes: '',
          sourcePage: 1,
          uncertainFields: [],
          reviewNote: '',
        },
        {
          orderIndex: 2,
          dayOfWeek: null,
          dayNameRaw: 'الأحد',
          periodLabel: 'الحصة الثانية',
          startTime: '08:30',
          endTime: '09:15',
          subjectNameRaw: 'العلوم',
          subjectId: null,
          lessonNameRaw: '',
          lessonId: null,
          teacherName: 'أ. سارة',
          notes: '',
          sourcePage: 1,
          uncertainFields: [],
          reviewNote: '',
        },
        {
          orderIndex: 3,
          dayOfWeek: null,
          dayNameRaw: 'الاثنين',
          periodLabel: 'الحصة الأولى',
          startTime: '08:00',
          endTime: '08:45',
          subjectNameRaw: 'الفيزياء النووية المتقدمة',
          subjectId: null,
          lessonNameRaw: '',
          lessonId: null,
          teacherName: '',
          notes: '',
          sourcePage: 1,
          uncertainFields: [],
          reviewNote: '',
        },
      ],
    },
    { grades: SAMPLE_GRADES, subjects: SAMPLE_SUBJECTS }
  );

  assert.equal(draft.gradeLevelId, 5);
  assert.equal(draft.academicTermId, 51);
  assert.equal(draft.slots[0].dayOfWeek, 0);
  assert.equal(draft.slots[0].startTime, '08:00');
  assert.equal(draft.slots[0].endTime, '08:45');
  assert.equal(draft.slots[0].subjectId, 102);
  assert.ok(
    draft.issues.some((i) => i.field === 'timeConflict' && i.itemIndex === 1 && i.severity === 'error'),
    'Should detect overlapping time conflict on slot 2'
  );
  assert.ok(
    draft.issues.some((i) => i.field === 'subjectId' && i.itemIndex === 2 && i.severity === 'error'),
    'Should flag unmapped subject on slot 3'
  );
});
