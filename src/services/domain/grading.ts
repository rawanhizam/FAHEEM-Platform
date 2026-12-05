export type QuestionType =
  | 'mcq'
  | 'true_false'
  | 'matching'
  | 'ordering'
  | 'short_answer'
  | 'open_ended';

export interface GradableQuestion {
  id: number;
  type: QuestionType;
  prompt: string;
  options?: unknown;
  correctAnswer: unknown;
  explanation?: string | null;
  skillTag: string;
  marks: number;
}

export interface QuestionGradeResult {
  questionId: number;
  type: QuestionType;
  skillTag: string;
  earnedMarks: number;
  maxMarks: number;
  isCorrect: boolean;
  requiresManualReview: boolean;
  studentAnswer: unknown;
  correctAnswer: unknown;
  explanation: string;
}

export interface AssessmentGradeSummary {
  score: number;
  maxScore: number;
  percentage: number;
  passed: boolean;
  hasOpenEnded: boolean;
  details: QuestionGradeResult[];
  skillBreakdown: Array<{
    skillTag: string;
    correct: number;
    total: number;
    masteryPct: number;
  }>;
}

function normalizeText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip Arabic diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

export function gradeSingleQuestion(
  question: GradableQuestion,
  studentAnswer: unknown
): QuestionGradeResult {
  const maxMarks = Math.max(1, question.marks || 1);
  let isCorrect = false;
  let requiresManualReview = false;

  if (question.type === 'mcq') {
    isCorrect = normalizeText(studentAnswer) !== '' &&
      normalizeText(studentAnswer) === normalizeText(question.correctAnswer);
  } else if (question.type === 'true_false') {
    const normalizedStudent = normalizeText(studentAnswer);
    const normalizedCorrect = normalizeText(question.correctAnswer);
    const truthy = new Set(['true', '1', 'صح', 'صحيح', 'نعم']);
    const falsy = new Set(['false', '0', 'خطأ', 'خاطئ', 'لا']);
    if (truthy.has(normalizedCorrect)) {
      isCorrect = truthy.has(normalizedStudent);
    } else if (falsy.has(normalizedCorrect)) {
      isCorrect = falsy.has(normalizedStudent);
    } else {
      isCorrect = normalizedStudent === normalizedCorrect;
    }
  } else if (question.type === 'ordering') {
    const expected = Array.isArray(question.correctAnswer)
      ? question.correctAnswer.map(normalizeText)
      : [];
    const actual = Array.isArray(studentAnswer)
      ? studentAnswer.map(normalizeText)
      : [];
    isCorrect =
      expected.length > 0 &&
      expected.length === actual.length &&
      expected.every((val, idx) => val === actual[idx]);
  } else if (question.type === 'matching') {
    const expectedMap =
      question.correctAnswer && typeof question.correctAnswer === 'object'
        ? (question.correctAnswer as Record<string, unknown>)
        : {};
    const actualMap =
      studentAnswer && typeof studentAnswer === 'object'
        ? (studentAnswer as Record<string, unknown>)
        : {};
    const keys = Object.keys(expectedMap);
    isCorrect =
      keys.length > 0 &&
      keys.every(
        (key) => normalizeText(actualMap[key]) === normalizeText(expectedMap[key])
      );
  } else if (question.type === 'short_answer') {
    const actual = normalizeText(studentAnswer);
    if (Array.isArray(question.correctAnswer)) {
      isCorrect = question.correctAnswer.some(
        (accepted) => normalizeText(accepted) === actual && actual.length > 0
      );
    } else {
      isCorrect =
        actual.length > 0 && actual === normalizeText(question.correctAnswer);
    }
  } else if (question.type === 'open_ended') {
    requiresManualReview = true;
    const text = normalizeText(studentAnswer);
    // Open-ended responses are never auto-assigned full official credit without rubric/review;
    // objective points remain 0 until reviewed or evaluated by rubric.
    isCorrect = false;
    void text;
  }

  return {
    questionId: question.id,
    type: question.type,
    skillTag: question.skillTag || 'فهم المفهوم',
    earnedMarks: isCorrect ? maxMarks : 0,
    maxMarks,
    isCorrect,
    requiresManualReview,
    studentAnswer: studentAnswer ?? null,
    correctAnswer: question.correctAnswer,
    explanation: question.explanation || '',
  };
}

export function gradeAssessmentAttempt(
  questions: GradableQuestion[],
  answers: Record<string, unknown>,
  passingScorePct: number
): AssessmentGradeSummary {
  const details = questions.map((q) =>
    gradeSingleQuestion(q, answers[String(q.id)])
  );

  const score = details.reduce((sum, item) => sum + item.earnedMarks, 0);
  const maxScore = details.reduce((sum, item) => sum + item.maxMarks, 0);
  const percentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
  const passed = percentage >= passingScorePct;
  const hasOpenEnded = details.some((d) => d.requiresManualReview);

  const skillMap = new Map<string, { correct: number; total: number }>();
  for (const item of details) {
    if (item.requiresManualReview) continue;
    const entry = skillMap.get(item.skillTag) ?? { correct: 0, total: 0 };
    entry.total += 1;
    if (item.isCorrect) entry.correct += 1;
    skillMap.set(item.skillTag, entry);
  }

  const skillBreakdown = Array.from(skillMap.entries()).map(
    ([skillTag, stats]) => ({
      skillTag,
      correct: stats.correct,
      total: stats.total,
      masteryPct:
        stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0,
    })
  );

  return {
    score,
    maxScore,
    percentage,
    passed,
    hasOpenEnded,
    details,
    skillBreakdown,
  };
}
