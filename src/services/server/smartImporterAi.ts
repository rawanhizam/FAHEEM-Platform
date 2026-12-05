import { Type } from '@google/genai';
import { callGeminiJson } from './aiGateway.ts';
import type { ParsedSmartBundle } from './smartDocumentParser.ts';
import {
  validateAndEnrichAssessmentDraft,
  validateAndEnrichScheduleDraft,
  type CatalogGradeRef,
  type CatalogLessonRef,
  type CatalogSubjectRef,
} from '../domain/smartImport.ts';
import type { ExtractedAssessmentDraft, ExtractedScheduleDraft } from '../../types.ts';

function buildCatalogContextText(catalog: {
  grades: CatalogGradeRef[];
  subjects: CatalogSubjectRef[];
}): string {
  const gradeLines = catalog.grades
    .map(
      (g) =>
        `- ${g.name} (id=${g.id}): ${g.terms.map((t) => `${t.name} [id=${t.id}]`).join('، ')}`
    )
    .join('\n');
  const subjectLines = catalog.subjects
    .slice(0, 120)
    .map((s) => `- ${s.title} (id=${s.id}, gradeId=${s.gradeLevelId ?? 'عام'})`)
    .join('\n');
  return `دليل الصفوف والمواد الموجودة في المنصة (للمساعدة في المطابقة فقط — لا تخترع مادة غير مذكورة في الملف):\nالصفوف:\n${gradeLines}\nالمواد:\n${subjectLines}`;
}

function buildMultimodalParts(
  promptText: string,
  bundle: ParsedSmartBundle
): Array<Record<string, unknown>> {
  const parts: Array<Record<string, unknown>> = [{ text: promptText }];
  if (bundle.structuredText.trim()) {
    parts.push({
      text: `\n\n--- المحتوى النصي والجدولي المستخرج من الملفات ---\n${bundle.structuredText}`,
    });
  }
  for (const media of bundle.mediaParts) {
    parts.push({ text: `\n[مرفق بصري — ${media.label} — رقم الصفحة ${media.pageNumber}]` });
    parts.push({
      inlineData: {
        mimeType: media.mimeType,
        data: media.base64Data,
      },
    });
  }
  return parts;
}

const ASSESSMENT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    description: { type: Type.STRING },
    instructions: { type: Type.STRING },
    subjectNameRaw: { type: Type.STRING },
    gradeNameRaw: { type: Type.STRING },
    termNameRaw: { type: Type.STRING },
    durationMinutes: { type: Type.INTEGER, nullable: true },
    extractionNotes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          orderIndex: { type: Type.INTEGER },
          type: {
            type: Type.STRING,
            description: 'One of: mcq, true_false, matching, ordering, short_answer, open_ended',
          },
          prompt: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          correctAnswerText: { type: Type.STRING, nullable: true },
          hasExplicitAnswerInFile: { type: Type.BOOLEAN },
          marks: { type: Type.INTEGER, nullable: true },
          skillTag: { type: Type.STRING },
          difficulty: { type: Type.STRING, description: 'easy | medium | hard' },
          explanation: { type: Type.STRING },
          sourcePage: { type: Type.INTEGER, nullable: true },
          uncertainFields: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          reviewNote: { type: Type.STRING },
        },
        required: ['orderIndex', 'type', 'prompt', 'options', 'hasExplicitAnswerInFile'],
      },
    },
  },
  required: ['title', 'subjectNameRaw', 'gradeNameRaw', 'termNameRaw', 'questions'],
};

const SCHEDULE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    gradeNameRaw: { type: Type.STRING },
    termNameRaw: { type: Type.STRING },
    extractionNotes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    slots: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          orderIndex: { type: Type.INTEGER },
          dayNameRaw: { type: Type.STRING },
          dayOfWeek: {
            type: Type.INTEGER,
            nullable: true,
            description: '0=الأحد, 1=الاثنين, 2=الثلاثاء, 3=الأربعاء, 4=الخميس, 5=الجمعة, 6=السبت',
          },
          periodLabel: { type: Type.STRING },
          startTime: { type: Type.STRING, description: 'HH:MM in 24-hour format or empty string if missing' },
          endTime: { type: Type.STRING, description: 'HH:MM in 24-hour format or empty string if missing' },
          subjectNameRaw: { type: Type.STRING },
          lessonNameRaw: { type: Type.STRING },
          teacherName: { type: Type.STRING },
          notes: { type: Type.STRING },
          sourcePage: { type: Type.INTEGER, nullable: true },
          uncertainFields: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          reviewNote: { type: Type.STRING },
        },
        required: ['orderIndex', 'dayNameRaw', 'subjectNameRaw', 'startTime', 'endTime'],
      },
    },
  },
  required: ['title', 'gradeNameRaw', 'termNameRaw', 'slots'],
};

export async function analyzeAssessmentDocumentWithAi(params: {
  bundle: ParsedSmartBundle;
  catalog: {
    grades: CatalogGradeRef[];
    subjects: CatalogSubjectRef[];
    lessons?: CatalogLessonRef[];
  };
  operationId?: string | null;
}): Promise<{ draft: ExtractedAssessmentDraft; modelUsed: string }> {
  const promptText = `أنت محلل اختبارات تعليمية ذكي لمنصة FAHEEM AI.
مهمتك قراءة جميع صفحات الملف أو الصور المرفقة واستخراج هيكل الاختبار بدقة عالية دون أي تخمين أو اختراع.

قواعد صارمة لمنع الهلوسة:
1. استخرج الأسئلة بنفس ترتيبها الدقيق في الملف (orderIndex = 1, 2, 3...) عبر جميع الصفحات.
2. لا تخمّن الإجابة الصحيحة إطلاقًا! إذا كانت الإجابة الصحيحة مذكورة صراحةً في الملف (مثلاً في مفتاح إجابة، أو مميزة بعلامة ✓ أو خط عريض **...** أو تحتها خط أو تظليل)، فضعها في correctAnswerText واجعل hasExplicitAnswerInFile = true. أما إذا لم تكن مذكورة في الملف، فاجعل correctAnswerText = null و hasExplicitAnswerInFile = false، وأضف "correctAnswer" في uncertainFields.
3. للأسئلة من نوع true_false، إذا وردت الإجابة الصريحة "صح" أو "صواب" فاكتب "true"، وإذا وردت "خطأ" فاكتب "false".
4. للأسئلة من نوع mcq، استخرج نص الخيارات نظيفًا بدون رموز الترقيم المتكررة إن أمكن، وتأكد من مطابقة correctAnswerText لأحد الخيارات عندما تكون الإجابة موجودة.
5. استخرج اسم المادة (subjectNameRaw)، والصف (gradeNameRaw)، والفصل الدراسي (termNameRaw)، وتعليمات الاختبار (instructions)، والمدة بالدقائق (durationMinutes) والدرجة لكل سؤال (marks) فقط إذا وردت في الملف؛ وإلا اترك الحقل فارغًا أو null.
6. إذا كان أي نص غير واضح أو مكتوبًا بخط يد صعب القراءة أو مبتورًا بين صفحتين، أضف ملاحظة واضحة باللغة العربية في reviewNote وسجّل اسم الحقل في uncertainFields.
7. لا تكتب أي نص خارج كائن JSON المطابق للمخطط.

${buildCatalogContextText(params.catalog)}`;

  const parts = buildMultimodalParts(promptText, params.bundle);
  const { data: raw, modelUsed } = await callGeminiJson<{
    title?: string;
    description?: string;
    instructions?: string;
    subjectNameRaw?: string;
    gradeNameRaw?: string;
    termNameRaw?: string;
    durationMinutes?: number | null;
    extractionNotes?: string[];
    questions?: Array<{
      orderIndex?: number;
      type?: string;
      prompt?: string;
      options?: string[];
      correctAnswerText?: string | null;
      hasExplicitAnswerInFile?: boolean;
      marks?: number | null;
      skillTag?: string;
      difficulty?: string;
      explanation?: string;
      sourcePage?: number | null;
      uncertainFields?: string[];
      reviewNote?: string;
    }>;
  }>({
    operationName: 'smart_import_assessment',
    operationId: params.operationId,
    timeoutMs: 75_000,
    request: {
      contents: [{ role: 'user', parts: parts as never }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: ASSESSMENT_SCHEMA as never,
      },
    },
  });

  const normalizedQuestions = (raw.questions || []).map((q, idx) => ({
    orderIndex: idx + 1,
    type: (q.type || 'mcq') as ExtractedAssessmentDraft['questions'][number]['type'],
    prompt: q.prompt || '',
    options: Array.isArray(q.options) ? q.options : [],
    correctAnswer:
      q.hasExplicitAnswerInFile && q.correctAnswerText !== null && q.correctAnswerText !== undefined
        ? q.correctAnswerText
        : null,
    hasExplicitAnswerInFile: Boolean(q.hasExplicitAnswerInFile && q.correctAnswerText),
    marks: q.marks ?? null,
    skillTag: q.skillTag || 'فهم المفهوم',
    difficulty: (q.difficulty || 'medium') as 'easy' | 'medium' | 'hard',
    explanation: q.explanation || '',
    sourcePage: q.sourcePage ?? null,
    uncertainFields: Array.isArray(q.uncertainFields) ? q.uncertainFields : [],
    reviewNote: q.reviewNote || '',
  }));

  const draft = validateAndEnrichAssessmentDraft(
    {
      title: raw.title || '',
      description: raw.description || '',
      instructions: raw.instructions || '',
      subjectNameRaw: raw.subjectNameRaw || '',
      gradeNameRaw: raw.gradeNameRaw || '',
      termNameRaw: raw.termNameRaw || '',
      durationMinutes: raw.durationMinutes ?? null,
      extractionNotes: raw.extractionNotes || [],
      questions: normalizedQuestions,
    },
    params.catalog
  );

  return { draft, modelUsed };
}

export async function analyzeScheduleDocumentWithAi(params: {
  bundle: ParsedSmartBundle;
  catalog: {
    grades: CatalogGradeRef[];
    subjects: CatalogSubjectRef[];
    lessons?: CatalogLessonRef[];
  };
  operationId?: string | null;
}): Promise<{ draft: ExtractedScheduleDraft; modelUsed: string }> {
  const promptText = `أنت محلل جداول حصص مدرسية ذكي لمنصة FAHEEM AI.
مهمتك قراءة ملف أو صور جدول الحصص (بما في ذلك الجداول ذات الخلايا المدمجة، أو الجداول العربية من اليمين لليسار، أو الجداول المصوّرة/المكتوبة باليد) وتحويلها إلى قائمة منظمة من الحصص الأسبوعية لجدول فصل دراسي واحد مشترك.

قواعد صارمة لمنع الهلوسة:
1. استخرج الصف الدراسي (gradeNameRaw) والفصل الدراسي (termNameRaw) وعنوان الجدول (title) من ترويسة الملف إن وُجدت، ولا تخترعها إن لم تكن موجودة.
2. افهم بنية الجدول بذكاء (سواء كانت الأيام صفوفًا والحصص أعمدة، أو الأيام أعمدة والحصص صفوفًا) وتعامل مع الخلايا المدمجة (مثلاً حصتان متتاليتان لمادة واحدة أو استراحة).
3. لا تدرج الاستراحة/الفسحة أو الطابور الصباحي كحصة دراسية؛ أدرج الحصص الدراسية فقط.
4. لكل حصة، استخرج:
   - dayNameRaw و dayOfWeek (0=الأحد، 1=الاثنين، 2=الثلاثاء، 3=الأربعاء، 4=الخميس، 5=الجمعة، 6=السبت).
   - periodLabel (مثل "الحصة الأولى" أو "1").
   - startTime و endTime بصيغة 24 ساعة HH:MM (مثلاً 08:00 إلى 08:45، و1:15 م تصبح 13:15). إذا لم تكن الأوقات مذكورة في الملف فاترك startTime و endTime فارغين "" ولا تخترع أوقاتًا، وأضف "startTime" في uncertainFields.
   - subjectNameRaw (اسم المادة كما ورد).
   - lessonNameRaw (اسم الدرس إن وُجد في الخلية وإلا "").
   - teacherName (اسم المعلم إن وُجد في الخلية وإلا "").
   - notes (مثل رقم القاعة أو المختبر إن وُجد).
5. رتّب الحصص حسب اليوم ثم حسب الترتيب الزمني للحصص (orderIndex = 1, 2, 3...).
6. إذا كانت أي خلية غير واضحة أو بها تعارض محتمل، دوّن ملاحظة واضحة بالعربية في reviewNote وأضف اسم الحقل في uncertainFields.
7. لا تكتب أي نص خارج كائن JSON المطابق للمخطط.

${buildCatalogContextText(params.catalog)}`;

  const parts = buildMultimodalParts(promptText, params.bundle);
  const { data: raw, modelUsed } = await callGeminiJson<{
    title?: string;
    gradeNameRaw?: string;
    termNameRaw?: string;
    extractionNotes?: string[];
    slots?: Array<{
      orderIndex?: number;
      dayNameRaw?: string;
      dayOfWeek?: number | null;
      periodLabel?: string;
      startTime?: string;
      endTime?: string;
      subjectNameRaw?: string;
      lessonNameRaw?: string;
      teacherName?: string;
      notes?: string;
      sourcePage?: number | null;
      uncertainFields?: string[];
      reviewNote?: string;
    }>;
  }>({
    operationName: 'smart_import_schedule',
    operationId: params.operationId,
    timeoutMs: 75_000,
    request: {
      contents: [{ role: 'user', parts: parts as never }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: SCHEDULE_SCHEMA as never,
      },
    },
  });

  const draft = validateAndEnrichScheduleDraft(
    {
      title: raw.title || '',
      gradeNameRaw: raw.gradeNameRaw || '',
      termNameRaw: raw.termNameRaw || '',
      extractionNotes: raw.extractionNotes || [],
      slots: (raw.slots || []).map((s, idx) => ({
        orderIndex: idx + 1,
        dayOfWeek: s.dayOfWeek ?? null,
        dayNameRaw: s.dayNameRaw || '',
        periodLabel: s.periodLabel || '',
        startTime: s.startTime || '',
        endTime: s.endTime || '',
        subjectNameRaw: s.subjectNameRaw || '',
        subjectId: null,
        lessonNameRaw: s.lessonNameRaw || '',
        lessonId: null,
        teacherName: s.teacherName || '',
        notes: s.notes || '',
        sourcePage: s.sourcePage ?? null,
        uncertainFields: Array.isArray(s.uncertainFields) ? s.uncertainFields : [],
        reviewNote: s.reviewNote || '',
      })),
    },
    params.catalog
  );

  return { draft, modelUsed };
}
