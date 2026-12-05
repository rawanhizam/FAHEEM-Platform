import { createHash } from 'crypto';
import { validateClassScheduleSlot } from './schedule.ts';
import { toWesternDigits, normalizeArabicText } from './arabicText.ts';
import type {
  ExtractedAssessmentDraft,
  ExtractedAssessmentQuestion,
  ExtractedScheduleDraft,
  ExtractedScheduleSlot,
  SmartImportIssue,
} from '../../types.ts';

export { toWesternDigits, normalizeArabicText };

export interface CatalogGradeRef {
  id: number;
  orderIndex: number;
  name: string;
  terms: Array<{
    id: number;
    termNumber: number;
    name: string;
    shortName: string;
  }>;
}

export interface CatalogSubjectRef {
  id: number;
  title: string;
  gradeLevelId: number | null;
  academicTermId: number | null;
  gradeLevel?: string;
}

export interface CatalogLessonRef {
  id: number;
  subjectId: number;
  title: string;
}

export function computeBundleSha256(
  importType: 'assessment' | 'class_schedule',
  fileHashes: string[]
): string {
  const h = createHash('sha256');
  h.update(importType);
  for (const hash of fileHashes) {
    h.update('|');
    h.update(String(hash || '').trim().toLowerCase());
  }
  return h.digest('hex');
}

export function parseArabicDayOfWeek(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 6) {
    return raw;
  }
  const str = normalizeArabicText(String(raw ?? ''));
  if (!str) return null;
  if (/^[0-6]$/.test(str)) return Number(str);

  const tokens = str.split(' ').filter(Boolean);
  const dayKeywords: Array<[number, string[]]> = [
    [0, ['الاحد', 'احد', 'sunday', 'sun']],
    [1, ['الاثنين', 'اثنين', 'monday', 'mon']],
    [2, ['الثلاثاء', 'ثلاثاء', 'tuesday', 'tue', 'tues']],
    [3, ['الاربعاء', 'اربعاء', 'wednesday', 'wed']],
    [4, ['الخميس', 'خميس', 'thursday', 'thu', 'thur', 'thurs']],
    [5, ['الجمعه', 'جمعه', 'friday', 'fri']],
    [6, ['السبت', 'سبت', 'saturday', 'sat']],
  ];

  for (const [idx, keywords] of dayKeywords) {
    if (tokens.some((t) => keywords.includes(t))) return idx;
  }
  for (const [idx, keywords] of dayKeywords) {
    if (keywords.some((kw) => kw.length >= 4 && str.includes(kw))) return idx;
  }
  return null;
}

export function normalizeScheduleTime(raw: string | null | undefined): string | null {
  const cleaned = toWesternDigits(String(raw || ''))
    .trim()
    .replace(/؛|،|\./g, ':')
    .replace(/\s+/g, ' ');
  if (!cleaned) return null;

  const isPm = /(pm|م|مساء|مساءً|ظهرا|ظهر|عصرا|عصر)/i.test(cleaned);
  const isAm = /(am|ص|صباحا|صباحاً|صباح|فجرا)/i.test(cleaned);

  const match = cleaned.match(/(\d{1,2})\s*:\s*(\d{2})/);
  let hours: number;
  let minutes: number;
  if (match) {
    hours = Number(match[1]);
    minutes = Number(match[2]);
  } else {
    const hourOnly = cleaned.match(/^(\d{1,2})\s*(am|pm|ص|م|صباحا|مساء)?$/i);
    if (!hourOnly) return null;
    hours = Number(hourOnly[1]);
    minutes = 0;
  }

  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || minutes < 0 || minutes > 59) {
    return null;
  }
  if (isPm && hours >= 1 && hours <= 11) {
    hours += 12;
  } else if (isAm && hours === 12) {
    hours = 0;
  }
  if (hours < 0 || hours > 23) return null;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

const GRADE_ORDINAL_KEYWORDS: Array<[number, string[]]> = [
  [1, ['الصف الاول الابتدائي', 'الاول الابتدائي', 'اول ابتدائي', 'الصف الاول', 'grade 1', 'g1', '1st']],
  [2, ['الصف الثاني الابتدائي', 'الثاني الابتدائي', 'ثاني ابتدائي', 'الصف الثاني', 'grade 2', 'g2', '2nd']],
  [3, ['الصف الثالث الابتدائي', 'الثالث الابتدائي', 'ثالث ابتدائي', 'الصف الثالث', 'grade 3', 'g3', '3rd']],
  [4, ['الصف الرابع الابتدائي', 'الرابع الابتدائي', 'رابع ابتدائي', 'الصف الرابع', 'grade 4', 'g4', '4th']],
  [5, ['الصف الخامس الابتدائي', 'الخامس الابتدائي', 'خامس ابتدائي', 'الصف الخامس', 'grade 5', 'g5', '5th']],
  [6, ['الصف السادس الابتدائي', 'السادس الابتدائي', 'سادس ابتدائي', 'الصف السادس', 'grade 6', 'g6', '6th']],
  [7, ['الصف الاول المتوسط', 'اول متوسط', 'الاول المتوسط', 'الصف السابع', 'grade 7', 'g7']],
  [8, ['الصف الثاني المتوسط', 'ثاني متوسط', 'الثاني المتوسط', 'الصف الثامن', 'grade 8', 'g8']],
  [9, ['الصف الثالث المتوسط', 'ثالث متوسط', 'الثالث المتوسط', 'الصف التاسع', 'grade 9', 'g9']],
  [10, ['الصف الاول الثانوي', 'اول ثانوي', 'الاول الثانوي', 'الصف العاشر', 'grade 10', 'g10']],
  [11, ['الصف الثاني الثانوي', 'ثاني ثانوي', 'الثاني الثانوي', 'الحادي عشر', 'grade 11', 'g11']],
  [12, ['الصف الثالث الثانوي', 'ثالث ثانوي', 'الثالث الثانوي', 'الثاني عشر', 'grade 12', 'g12']],
];

export function matchGradeTermSubjectFromCatalog(params: {
  gradeNameRaw?: string | null;
  termNameRaw?: string | null;
  subjectNameRaw?: string | null;
  grades: CatalogGradeRef[];
  subjects: CatalogSubjectRef[];
}): {
  gradeLevelId: number | null;
  academicTermId: number | null;
  subjectId: number | null;
} {
  const normGrade = normalizeArabicText(params.gradeNameRaw);
  const normTerm = normalizeArabicText(params.termNameRaw);
  const normSubject = normalizeArabicText(params.subjectNameRaw);

  let matchedGrade: CatalogGradeRef | null = null;
  if (normGrade) {
    // 1. Direct normalized containment match against catalog grade names
    matchedGrade =
      params.grades.find((g) => {
        const gNorm = normalizeArabicText(g.name);
        return gNorm === normGrade || normGrade.includes(gNorm) || gNorm.includes(normGrade);
      }) || null;

    // 2. Ordinal keyword match (ordered from most specific middle/high first to avoid matching "اول" to elementary when "اول متوسط")
    if (!matchedGrade) {
      const stageHint = normGrade.includes('ثانوي')
        ? 'high'
        : normGrade.includes('متوسط')
        ? 'middle'
        : normGrade.includes('ابتدائي')
        ? 'elementary'
        : null;

      const prioritized = [...GRADE_ORDINAL_KEYWORDS].sort((a, b) => {
        const aHigh = a[0] >= 10 ? 2 : a[0] >= 7 ? 1 : 0;
        const bHigh = b[0] >= 10 ? 2 : b[0] >= 7 ? 1 : 0;
        return bHigh - aHigh;
      });

      for (const [orderIdx, keywords] of prioritized) {
        if (stageHint === 'high' && orderIdx < 10) continue;
        if (stageHint === 'middle' && (orderIdx < 7 || orderIdx > 9)) continue;
        if (stageHint === 'elementary' && orderIdx > 6) continue;
        if (keywords.some((kw) => normGrade.includes(normalizeArabicText(kw)))) {
          matchedGrade = params.grades.find((g) => g.orderIndex === orderIdx) || null;
          if (matchedGrade) break;
        }
      }
    }
  }

  let matchedTermId: number | null = null;
  if (matchedGrade && matchedGrade.terms.length > 0 && normTerm) {
    let targetTermNumber: number | null = null;
    if (/(الثاني|ثاني|2|second|term 2|ف2)/.test(normTerm)) {
      targetTermNumber = 2;
    } else if (/(الاول|اول|1|first|term 1|ف1)/.test(normTerm)) {
      targetTermNumber = 1;
    }
    if (targetTermNumber !== null) {
      matchedTermId =
        matchedGrade.terms.find((t) => t.termNumber === targetTermNumber)?.id ?? null;
    }
    if (!matchedTermId) {
      matchedTermId =
        matchedGrade.terms.find((t) => {
          const tn = normalizeArabicText(t.name);
          const ts = normalizeArabicText(t.shortName);
          return normTerm.includes(tn) || normTerm.includes(ts);
        })?.id ?? null;
    }
  }

  let matchedSubjectId: number | null = null;
  if (normSubject) {
    const scoreSubject = (s: CatalogSubjectRef): number => {
      const sNorm = normalizeArabicText(s.title);
      if (!sNorm) return 0;
      let score = 0;
      if (sNorm === normSubject) score += 100;
      else if (sNorm.includes(normSubject) || normSubject.includes(sNorm)) score += 70;
      else {
        const sTokens = sNorm.split(' ').filter((t) => t.length >= 2);
        const rawTokens = normSubject.split(' ').filter((t) => t.length >= 2);
        const overlap = rawTokens.filter((t) => sTokens.includes(t)).length;
        if (overlap > 0) score += overlap * 35;
      }
      if (score === 0) return 0;
      if (matchedGrade && s.gradeLevelId === matchedGrade.id) score += 30;
      if (matchedTermId && s.academicTermId === matchedTermId) score += 15;
      return score;
    };

    let best: { id: number; score: number } | null = null;
    for (const s of params.subjects) {
      const sc = scoreSubject(s);
      if (sc > 0 && (!best || sc > best.score)) {
        best = { id: s.id, score: sc };
      }
    }
    if (best && best.score >= 35) {
      matchedSubjectId = best.id;
    }
  }

  // If subject matched unambiguously and grade/term were not explicit, inherit from subject only if grade/term matched or single match
  if (matchedSubjectId && !matchedGrade) {
    const subj = params.subjects.find((s) => s.id === matchedSubjectId);
    if (subj?.gradeLevelId) {
      matchedGrade = params.grades.find((g) => g.id === subj.gradeLevelId) || null;
      if (!matchedTermId && subj.academicTermId) {
        matchedTermId = subj.academicTermId;
      }
    }
  }

  return {
    gradeLevelId: matchedGrade?.id ?? null,
    academicTermId: matchedTermId,
    subjectId: matchedSubjectId,
  };
}

export function matchLessonFromCatalog(
  lessonNameRaw: string | null | undefined,
  subjectId: number | null,
  lessons: CatalogLessonRef[]
): number | null {
  if (!subjectId) return null;
  const norm = normalizeArabicText(lessonNameRaw);
  if (!norm || norm.length < 2) return null;
  const scoped = lessons.filter((l) => l.subjectId === subjectId);
  const exact = scoped.find((l) => normalizeArabicText(l.title) === norm);
  if (exact) return exact.id;
  const partial = scoped.find((l) => {
    const ln = normalizeArabicText(l.title);
    return ln.length >= 3 && (ln.includes(norm) || norm.includes(ln));
  });
  return partial ? partial.id : null;
}

const VALID_QUESTION_TYPES = new Set([
  'mcq',
  'true_false',
  'matching',
  'ordering',
  'short_answer',
  'open_ended',
]);

export function sanitizeQuestionType(
  raw: string | null | undefined
): ExtractedAssessmentQuestion['type'] {
  const val = String(raw || '').trim().toLowerCase();
  if (VALID_QUESTION_TYPES.has(val)) {
    return val as ExtractedAssessmentQuestion['type'];
  }
  if (val.includes('true') || val.includes('false') || val.includes('صح') || val.includes('خط')) {
    return 'true_false';
  }
  if (val.includes('match') || val.includes('وصل') || val.includes('مزاوج')) {
    return 'matching';
  }
  if (val.includes('order') || val.includes('رتب') || val.includes('ترتيب')) {
    return 'ordering';
  }
  if (val.includes('short') || val.includes('قصير') || val.includes('اكمل') || val.includes('أكمل')) {
    return 'short_answer';
  }
  if (val.includes('open') || val.includes('مقال') || val.includes('علل') || val.includes('اشرح')) {
    return 'open_ended';
  }
  return 'mcq';
}

export function validateAndEnrichAssessmentDraft(
  draft: Partial<ExtractedAssessmentDraft>,
  catalog: {
    grades: CatalogGradeRef[];
    subjects: CatalogSubjectRef[];
    lessons?: CatalogLessonRef[];
  }
): ExtractedAssessmentDraft {
  const matched = matchGradeTermSubjectFromCatalog({
    gradeNameRaw: draft.gradeNameRaw,
    termNameRaw: draft.termNameRaw,
    subjectNameRaw: draft.subjectNameRaw,
    grades: catalog.grades,
    subjects: catalog.subjects,
  });

  const subjectId =
    draft.subjectId && catalog.subjects.some((s) => s.id === draft.subjectId)
      ? draft.subjectId
      : matched.subjectId;
  const gradeLevelId =
    draft.gradeLevelId && catalog.grades.some((g) => g.id === draft.gradeLevelId)
      ? draft.gradeLevelId
      : matched.gradeLevelId;
  const academicTermId = draft.academicTermId ?? matched.academicTermId;

  const rawQuestions = Array.isArray(draft.questions) ? draft.questions : [];
  const questions: ExtractedAssessmentQuestion[] = rawQuestions.map((q, idx) => {
    const type = sanitizeQuestionType(q.type);
    const options = Array.isArray(q.options)
      ? q.options.map((o) => String(o ?? '').trim()).filter(Boolean)
      : [];
    const hasExplicitAnswerInFile = Boolean(q.hasExplicitAnswerInFile);
    let correctAnswer: string | boolean | null =
      q.correctAnswer === undefined ? null : q.correctAnswer;

    // Anti-hallucination guardrail: if answer is empty string or null, never synthesize one
    if (typeof correctAnswer === 'string' && !correctAnswer.trim()) {
      correctAnswer = null;
    }
    if (type === 'true_false' && typeof correctAnswer === 'string') {
      const normAns = normalizeArabicText(correctAnswer);
      if (['true', 'صح', 'صواب', 'صحيح', 'نعم'].includes(normAns)) {
        correctAnswer = true;
      } else if (['false', 'خطا', 'غلط', 'لا'].includes(normAns)) {
        correctAnswer = false;
      }
    }

    const marks =
      q.marks !== null && q.marks !== undefined && Number.isFinite(Number(q.marks)) && Number(q.marks) > 0
        ? Math.round(Number(q.marks))
        : null;

    const uncertainFields = Array.isArray(q.uncertainFields)
      ? Array.from(new Set(q.uncertainFields.map((f) => String(f).trim()).filter(Boolean)))
      : [];

    const difficultyRaw = String(q.difficulty || 'medium').toLowerCase();
    const difficulty: 'easy' | 'medium' | 'hard' =
      difficultyRaw === 'easy' || difficultyRaw === 'hard' ? difficultyRaw : 'medium';

    return {
      orderIndex: idx + 1,
      type,
      prompt: String(q.prompt || '').trim(),
      options,
      correctAnswer,
      hasExplicitAnswerInFile: hasExplicitAnswerInFile && correctAnswer !== null,
      marks,
      skillTag: String(q.skillTag || 'فهم المفهوم').trim() || 'فهم المفهوم',
      difficulty,
      explanation: String(q.explanation || '').trim(),
      sourcePage:
        q.sourcePage !== null && q.sourcePage !== undefined && Number.isFinite(Number(q.sourcePage))
          ? Number(q.sourcePage)
          : null,
      uncertainFields,
      reviewNote: String(q.reviewNote || '').trim(),
    };
  });

  const issues: SmartImportIssue[] = [];
  const title = String(draft.title || '').trim();
  if (!title) {
    issues.push({
      id: 'assessment-title-missing',
      severity: 'error',
      field: 'title',
      message: 'عنوان الاختبار غير محدد في الملف — يرجى إدخال عنوان واضح قبل الاعتماد.',
    });
  }
  if (!subjectId) {
    issues.push({
      id: 'assessment-subject-missing',
      severity: 'error',
      field: 'subjectId',
      message: draft.subjectNameRaw
        ? `تعذّر ربط المادة "${draft.subjectNameRaw}" تلقائيًا — يرجى اختيار المادة الدراسية من القائمة.`
        : 'المادة الدراسية غير مذكورة في الملف — يرجى اختيار المادة قبل الاعتماد.',
    });
  }
  if (draft.durationMinutes === null || draft.durationMinutes === undefined || Number(draft.durationMinutes) <= 0) {
    issues.push({
      id: 'assessment-duration-missing',
      severity: 'info',
      field: 'durationMinutes',
      message: 'مدة الاختبار غير مذكورة في الملف — سيتم استخدام القيمة الافتراضية (15 دقيقة) ما لم تعدّلها.',
    });
  }
  if (questions.length === 0) {
    issues.push({
      id: 'assessment-questions-empty',
      severity: 'error',
      field: 'questions',
      message: 'لم يتم استخراج أي أسئلة من الملف — يمكنك إضافة الأسئلة يدويًا أو إعادة رفع نسخة أوضح.',
    });
  }

  questions.forEach((q, idx) => {
    const qNum = idx + 1;
    if (!q.prompt) {
      issues.push({
        id: `q-${qNum}-prompt`,
        severity: 'error',
        field: 'prompt',
        itemIndex: idx,
        message: `السؤال رقم ${qNum}: نص السؤال فارغ أو غير مقروء — يرجى إدخاله يدويًا.`,
      });
    }
    if (q.type === 'mcq' && q.options.length < 2) {
      issues.push({
        id: `q-${qNum}-options`,
        severity: 'error',
        field: 'options',
        itemIndex: idx,
        message: `السؤال رقم ${qNum}: اختيار من متعدد يتطلب خيارين على الأقل.`,
      });
    }
    if (q.type === 'mcq' && q.correctAnswer !== null && typeof q.correctAnswer === 'string') {
      const matchesOption = q.options.some(
        (opt) => normalizeArabicText(opt) === normalizeArabicText(q.correctAnswer as string)
      );
      if (!matchesOption && q.options.length > 0) {
        issues.push({
          id: `q-${qNum}-answer-mismatch`,
          severity: 'warning',
          field: 'correctAnswer',
          itemIndex: idx,
          message: `السؤال رقم ${qNum}: الإجابة الصحيحة المستخرجة لا تطابق أحد الخيارات بدقة — يرجى التحقق.`,
        });
      }
    }
    if (q.correctAnswer === null || !q.hasExplicitAnswerInFile) {
      issues.push({
        id: `q-${qNum}-answer-missing`,
        severity: q.type === 'open_ended' ? 'info' : 'warning',
        field: 'correctAnswer',
        itemIndex: idx,
        message:
          q.type === 'open_ended'
            ? `السؤال رقم ${qNum}: سؤال مقالي بدون نموذج إجابة محدد في الملف.`
            : `السؤال رقم ${qNum}: لم ترد الإجابة الصحيحة في الملف — لم يتم تخمينها، يرجى تحديدها قبل الاعتماد.`,
      });
    }
    if (q.marks === null) {
      issues.push({
        id: `q-${qNum}-marks-missing`,
        severity: 'info',
        field: 'marks',
        itemIndex: idx,
        message: `السؤال رقم ${qNum}: الدرجة غير مذكورة في الملف — يرجى تأكيد الدرجة (الافتراضي 1).`,
      });
    }
    if (q.uncertainFields.length > 0 || q.reviewNote) {
      issues.push({
        id: `q-${qNum}-uncertain`,
        severity: 'warning',
        field: q.uncertainFields[0] || 'reviewNote',
        itemIndex: idx,
        message: `السؤال رقم ${qNum}: ${q.reviewNote || 'يحتوي على حقول غير واضحة تحتاج مراجعة بشرية.'}`,
      });
    }
  });

  return {
    title,
    description: String(draft.description || '').trim(),
    instructions: String(draft.instructions || '').trim(),
    subjectNameRaw: String(draft.subjectNameRaw || '').trim(),
    gradeNameRaw: String(draft.gradeNameRaw || '').trim(),
    termNameRaw: String(draft.termNameRaw || '').trim(),
    subjectId,
    gradeLevelId,
    academicTermId,
    lessonId: draft.lessonId ?? null,
    durationMinutes:
      draft.durationMinutes !== null &&
      draft.durationMinutes !== undefined &&
      Number.isFinite(Number(draft.durationMinutes)) &&
      Number(draft.durationMinutes) > 0
        ? Math.round(Number(draft.durationMinutes))
        : null,
    passingScore:
      draft.passingScore && Number.isFinite(Number(draft.passingScore))
        ? Math.max(0, Math.min(100, Math.round(Number(draft.passingScore))))
        : 60,
    maxAttempts:
      draft.maxAttempts && Number.isFinite(Number(draft.maxAttempts))
        ? Math.max(1, Math.min(20, Math.round(Number(draft.maxAttempts))))
        : 3,
    isPractice: Boolean(draft.isPractice),
    questions,
    issues,
    extractionNotes: Array.isArray(draft.extractionNotes)
      ? draft.extractionNotes.map((n) => String(n).trim()).filter(Boolean)
      : [],
  };
}

export function validateAndEnrichScheduleDraft(
  draft: Partial<ExtractedScheduleDraft>,
  catalog: {
    grades: CatalogGradeRef[];
    subjects: CatalogSubjectRef[];
    lessons?: CatalogLessonRef[];
  }
): ExtractedScheduleDraft {
  const matchedMeta = matchGradeTermSubjectFromCatalog({
    gradeNameRaw: draft.gradeNameRaw,
    termNameRaw: draft.termNameRaw,
    grades: catalog.grades,
    subjects: catalog.subjects,
  });

  const gradeLevelId =
    draft.gradeLevelId && catalog.grades.some((g) => g.id === draft.gradeLevelId)
      ? draft.gradeLevelId
      : matchedMeta.gradeLevelId;

  const selectedGrade = catalog.grades.find((g) => g.id === gradeLevelId) || null;
  const academicTermId =
    draft.academicTermId &&
    (!selectedGrade || selectedGrade.terms.some((t) => t.id === draft.academicTermId))
      ? draft.academicTermId
      : matchedMeta.academicTermId;

  // Scope subject matching preferentially to the selected grade & term
  const scopedSubjects = catalog.subjects.filter((s) => {
    if (gradeLevelId && s.gradeLevelId && s.gradeLevelId !== gradeLevelId) return false;
    if (academicTermId && s.academicTermId && s.academicTermId !== academicTermId) return false;
    return true;
  });
  const subjectPool = scopedSubjects.length > 0 ? scopedSubjects : catalog.subjects;

  const rawSlots = Array.isArray(draft.slots) ? draft.slots : [];
  const slots: ExtractedScheduleSlot[] = rawSlots.map((slot, idx) => {
    const parsedDay =
      slot.dayOfWeek !== null &&
      slot.dayOfWeek !== undefined &&
      Number.isInteger(Number(slot.dayOfWeek)) &&
      Number(slot.dayOfWeek) >= 0 &&
      Number(slot.dayOfWeek) <= 6
        ? Number(slot.dayOfWeek)
        : parseArabicDayOfWeek(slot.dayNameRaw);

    const startTime = normalizeScheduleTime(slot.startTime) || '';
    const endTime = normalizeScheduleTime(slot.endTime) || '';

    let subjectId: number | null =
      slot.subjectId && catalog.subjects.some((s) => s.id === slot.subjectId)
        ? slot.subjectId
        : null;

    if (!subjectId && slot.subjectNameRaw) {
      const m = matchGradeTermSubjectFromCatalog({
        gradeNameRaw: selectedGrade?.name || draft.gradeNameRaw,
        termNameRaw: draft.termNameRaw,
        subjectNameRaw: slot.subjectNameRaw,
        grades: catalog.grades,
        subjects: subjectPool,
      });
      subjectId = m.subjectId;
      if (!subjectId && subjectPool !== catalog.subjects) {
        const fallback = matchGradeTermSubjectFromCatalog({
          subjectNameRaw: slot.subjectNameRaw,
          grades: catalog.grades,
          subjects: catalog.subjects,
        });
        subjectId = fallback.subjectId;
      }
    }

    const lessonId =
      slot.lessonId ??
      (catalog.lessons ? matchLessonFromCatalog(slot.lessonNameRaw, subjectId, catalog.lessons) : null);

    const uncertainFields = Array.isArray(slot.uncertainFields)
      ? Array.from(new Set(slot.uncertainFields.map((f) => String(f).trim()).filter(Boolean)))
      : [];

    return {
      orderIndex: idx + 1,
      dayOfWeek: parsedDay,
      dayNameRaw: String(slot.dayNameRaw || '').trim(),
      periodLabel: String(slot.periodLabel || '').trim(),
      startTime,
      endTime,
      subjectNameRaw: String(slot.subjectNameRaw || '').trim(),
      subjectId,
      lessonNameRaw: String(slot.lessonNameRaw || '').trim(),
      lessonId,
      teacherName: String(slot.teacherName || '').trim(),
      notes: String(slot.notes || '').trim(),
      sourcePage:
        slot.sourcePage !== null &&
        slot.sourcePage !== undefined &&
        Number.isFinite(Number(slot.sourcePage))
          ? Number(slot.sourcePage)
          : null,
      uncertainFields,
      reviewNote: String(slot.reviewNote || '').trim(),
    };
  });

  const issues: SmartImportIssue[] = [];
  if (!gradeLevelId) {
    issues.push({
      id: 'schedule-grade-missing',
      severity: 'error',
      field: 'gradeLevelId',
      message: draft.gradeNameRaw
        ? `تعذّر ربط الصف "${draft.gradeNameRaw}" تلقائيًا — يرجى اختيار الصف الدراسي من القائمة.`
        : 'الصف الدراسي غير محدد في الملف — يرجى اختيار الصف الدراسي قبل الاعتماد.',
    });
  }
  if (!academicTermId) {
    issues.push({
      id: 'schedule-term-missing',
      severity: 'error',
      field: 'academicTermId',
      message: draft.termNameRaw
        ? `تعذّر ربط الفصل الدراسي "${draft.termNameRaw}" تلقائيًا — يرجى اختيار الفصل الدراسي.`
        : 'الفصل الدراسي غير محدد في الملف — يرجى اختيار الفصل الدراسي قبل الاعتماد.',
    });
  }
  if (slots.length === 0) {
    issues.push({
      id: 'schedule-slots-empty',
      severity: 'error',
      field: 'slots',
      message: 'لم يتم استخراج أي حصص من الملف — يمكنك إضافة الحصص يدويًا أو رفع نسخة أوضح.',
    });
  }

  const validatedAcc: Array<{ id: number; dayOfWeek: number; startTime: string; endTime: string }> = [];
  slots.forEach((slot, idx) => {
    const num = idx + 1;
    if (slot.dayOfWeek === null) {
      issues.push({
        id: `slot-${num}-day`,
        severity: 'error',
        field: 'dayOfWeek',
        itemIndex: idx,
        message: `الحصة رقم ${num}: اليوم غير واضح (${slot.dayNameRaw || 'فارغ'}) — يرجى تحديد اليوم.`,
      });
    }
    if (!slot.subjectId) {
      issues.push({
        id: `slot-${num}-subject`,
        severity: 'error',
        field: 'subjectId',
        itemIndex: idx,
        message: slot.subjectNameRaw
          ? `الحصة رقم ${num}: لم تتطابق المادة "${slot.subjectNameRaw}" مع مواد المنصة — يرجى اختيار المادة.`
          : `الحصة رقم ${num}: المادة الدراسية غير محددة.`,
      });
    }
    if (!slot.startTime || !slot.endTime) {
      issues.push({
        id: `slot-${num}-time-missing`,
        severity: 'error',
        field: !slot.startTime ? 'startTime' : 'endTime',
        itemIndex: idx,
        message: `الحصة رقم ${num}: وقت البداية أو النهاية ناقص أو غير واضح — يرجى تحديده (HH:MM).`,
      });
    } else if (slot.dayOfWeek !== null) {
      const check = validateClassScheduleSlot(
        {
          id: num,
          dayOfWeek: slot.dayOfWeek,
          startTime: slot.startTime,
          endTime: slot.endTime,
          subjectId: slot.subjectId || 1,
        },
        validatedAcc
      );
      if (!check.ok) {
        issues.push({
          id: `slot-${num}-conflict`,
          severity: 'error',
          field: 'timeConflict',
          itemIndex: idx,
          message: `الحصة رقم ${num}: ${check.error}`,
        });
      } else {
        validatedAcc.push({
          id: num,
          dayOfWeek: slot.dayOfWeek,
          startTime: slot.startTime,
          endTime: slot.endTime,
        });
      }
    }
    if (slot.uncertainFields.length > 0 || slot.reviewNote) {
      issues.push({
        id: `slot-${num}-uncertain`,
        severity: 'warning',
        field: slot.uncertainFields[0] || 'reviewNote',
        itemIndex: idx,
        message: `الحصة رقم ${num}: ${slot.reviewNote || 'يحتوي السطر على قيم غير واضحة تحتاج مراجعة.'}`,
      });
    }
  });

  const computedTitle =
    String(draft.title || '').trim() ||
    (selectedGrade
      ? `جدول حصص ${selectedGrade.name}${
          academicTermId
            ? ` — ${selectedGrade.terms.find((t) => t.id === academicTermId)?.shortName || ''}`
            : ''
        }`.trim()
      : 'جدول الحصص الأسبوعي');

  return {
    title: computedTitle,
    gradeNameRaw: String(draft.gradeNameRaw || '').trim(),
    termNameRaw: String(draft.termNameRaw || '').trim(),
    gradeLevelId,
    academicTermId,
    timezone: String(draft.timezone || 'Asia/Riyadh').trim() || 'Asia/Riyadh',
    slots,
    issues,
    extractionNotes: Array.isArray(draft.extractionNotes)
      ? draft.extractionNotes.map((n) => String(n).trim()).filter(Boolean)
      : [],
  };
}
