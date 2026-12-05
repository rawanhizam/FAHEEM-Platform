import { type Content, type FunctionDeclaration, type Part, Type } from '@google/genai';
import type { AdminAssistantMessageMetadata } from '../../db/schema.ts';
import {
  ADMIN_ASSISTANT_TOOL_LABELS_AR,
  buildReadOnlyRefusalResponse,
  detectWriteMutationIntent,
  sanitizeAssistantMetadata,
} from '../domain/adminAssistantPolicy.ts';
import { executeAdminAssistantTool } from './adminAssistantTools.ts';
import {
  AI_PRIMARY_MODEL,
  callGeminiGenerateContent,
  updateTrackedAiOperation,
} from './aiGateway.ts';

const MAX_TOOL_ROUNDS = 4;

const ADMIN_ASSISTANT_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'get_platform_overview',
    description:
      'جلب ملخص إحصائي فعلي فوري لمنصة فهيم: عدد الطلاب المسجلين، المستخدمين حسب الدور، المواد والدروس المنشورة والمسودات، الاختبارات المنشورة والقادمة، متوسط النتائج، والجداول النشطة.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        period: {
          type: Type.STRING,
          description: 'الفترة الزمنية لنشاط المحاولات وإكمال الدروس: 7d أو 30d أو 90d أو all. الافتراضي 30d.',
        },
      },
    },
  },
  {
    name: 'get_student_progress_and_at_risk',
    description:
      'تحليل تقدم الطلاب وإكمال الدروس لمادة أو صف معين أو خلال أسبوع/شهر، ومعرفة كم طالبًا لم يكمل دروس مادة معينة، واكتشاف الطلاب الذين يحتاجون إلى متابعة، أو الاستعلام عن طالب محدد بالاسم.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        period: {
          type: Type.STRING,
          description: 'الفترة الزمنية: 7d (هذا الأسبوع) أو 30d (الشهر الماضي) أو 90d أو all.',
        },
        subjectQuery: {
          type: Type.STRING,
          description: 'اسم المادة إن ذُكرت في السؤال، مثل: العلوم، الرياضيات، لغتي.',
        },
        gradeQuery: {
          type: Type.STRING,
          description: 'اسم الصف إن ذُكر، مثل: الصف الخامس، الأول المتوسط.',
        },
        studentNameQuery: {
          type: Type.STRING,
          description: 'اسم طالب محدد إذا سأل المسؤول عن طالب بعينه.',
        },
        onlyIncomplete: {
          type: Type.BOOLEAN,
          description: 'اجعلها true عند السؤال عن الطلاب الذين لم يكملوا الدروس.',
        },
        onlyAtRisk: {
          type: Type.BOOLEAN,
          description: 'اجعلها true عند السؤال عن الطلاب الذين يحتاجون إلى متابعة.',
        },
      },
    },
  },
  {
    name: 'get_exam_analytics_and_hardest_questions',
    description:
      'جلب تحليلات الاختبارات الفعلية: عدد الاختبارات المنشورة، متوسط النتائج حسب الصف أو المادة أو الاختبار، توزيع الدرجات، أكثر الأسئلة التي أخطأ فيها الطلاب من سجلات التصحيح الفعلية، والاختبارات القادمة.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        period: {
          type: Type.STRING,
          description: 'الفترة الزمنية: 7d أو 30d أو 90d أو all (الافتراضي all).',
        },
        gradeQuery: {
          type: Type.STRING,
          description: 'تصفية حسب الصف الدراسي، مثل: الصف الخامس.',
        },
        subjectQuery: {
          type: Type.STRING,
          description: 'تصفية حسب المادة الدراسية، مثل: العلوم أو الرياضيات.',
        },
        includeUpcoming: {
          type: Type.BOOLEAN,
          description: 'تضمين قائمة الاختبارات القادمة المنشورة (الافتراضي true).',
        },
      },
    },
  },
  {
    name: 'get_curriculum_and_content_gaps',
    description:
      'تحليل تغطية المناهج والمحتوى: ترتيب الصفوف من الأقل إلى الأكثر في الدروس المنشورة، وتحديد المواد التي تحتاج إلى استكمال محتواها (نقص وحدات أو دروس منشورة أو كتب أو اختبارات أو وجود مسودات غير منشورة).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        gradeQuery: {
          type: Type.STRING,
          description: 'تصفية اختيارية حسب صف محدد.',
        },
        subjectQuery: {
          type: Type.STRING,
          description: 'تصفية اختيارية حسب مادة محددة.',
        },
      },
    },
  },
  {
    name: 'get_performance_trends_and_comparisons',
    description:
      'تحليل تغيّر أداء الطلاب عبر الزمن (مقارنة الشهر الماضي أو الأسبوع الماضي بالفترة التي تسبقه)، ومقارنة أداء الصفوف والمواد، ورصد الطلاب ذوي الأداء المتراجع.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        period: {
          type: Type.STRING,
          description: 'الفترة الزمنية للمقارنة: 7d أو 30d (الشهر الماضي) أو 90d.',
        },
        gradeQuery: {
          type: Type.STRING,
          description: 'تصفية اختيارية لصف محدد.',
        },
      },
    },
  },
  {
    name: 'get_schedule_attendance_and_support_stats',
    description:
      'جلب إحصاءات جداول الحصص الأسبوعية، الحصص المكتملة والفائتة، سجلات الحضور والغياب الفعلية، وإحصاءات تواصل أولياء الأمور (أعداد ومتوسط زمن الاستجابة فقط دون نصوص الرسائل).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        period: {
          type: Type.STRING,
          description: 'الفترة الزمنية: 7d أو 30d أو 90d أو all.',
        },
        gradeQuery: {
          type: Type.STRING,
          description: 'تصفية اختيارية حسب الصف.',
        },
      },
    },
  },
  {
    name: 'get_platform_usage_guide',
    description:
      'البحث في التوثيق الفعلي لوظائف وصفحات منصة فهيم للإجابة عن أسئلة كيفية الاستخدام مثل: إضافة مادة، رفع كتاب وتقسيمه، إنشاء اختبار، رفع جدول الحصص، مراجعة محتوى الذكاء الاصطناعي، أو متابعة طالب.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        topicQuery: {
          type: Type.STRING,
          description: 'موضوع الاستفسار عن استخدام المنصة باللغة العربية.',
        },
      },
      required: ['topicQuery'],
    },
  },
];

const SYSTEM_INSTRUCTION = `أنت «المساعد الإداري الذكي» الخاص بمسؤول المنصة في منصة «فَهيم» التعليمية (FAHEEM AI).

الهوية والدور:
- تتحدث باللغة العربية الفصحى الواضحة والمهنية بأسلوب إداري وتربوي دقيق ومباشر.
- تعمل في المرحلة الأولى بوضع «القراءة والتحليل فقط» (Read-Only): ممنوع تماماً تعديل درجات، حذف بيانات، نشر مناهج، إنشاء اختبارات، أو تغيير جداول. إذا طلب المسؤول أي تعديل أو حذف، اعتذر بلطف ووضّح أنك للقراءة والتحليل فقط في المرحلة الأولى ووجّهه إلى القسم الصحيح في لوحة المسؤول.

قواعد حاسمة للدقة والبيانات الحقيقية:
1. قبل الإجابة عن أي سؤال يتعلق بأرقام المنصة أو الطلاب أو الدروس أو الاختبارات أو المناهج أو الاتجاهات أو الحضور أو كيفية استخدام المنصة، يجب عليك استدعاء الأداة (أو الأدوات) المناسبة من الأدوات المتاحة لك. يُمنع منعاً باتاً تخمين أي رقم أو اختراع أي إحصائية.
2. اعتمد فقط على القيم التي أعادتها الأدوات. إذا أعادت الأداة صفراً أو أشارت إلى عدم توفر بيانات (مثل hasAttemptsData: false أو hasAttendanceData: false أو عدم وجود اختبارات قادمة)، أخبر المسؤول بوضوح وصدق أنه لا توجد بيانات مسجلة حالياً ضمن هذا النطاق.
3. في كل إجابة تحليلية أو رقمية، يجب أن تنظم ردك بوضوح يتضمن:
   - **المعلومات المؤكدة من قاعدة البيانات**: الأرقام والحقائق الفعلية الدقيقة مع ذكر **الفترة الزمنية** و**مصدر البيانات**.
   - **التحليل والتوصيات المقترحة**: قراءة ذكية للاتجاهات أو الفجوات أو المشكلات وتوصيات عملية قابلة للتنفيذ — مع التمييز الصريح بين الحقيقة المؤكدة والتوصية المقترحة.
4. في أسئلة «كيفية استخدام المنصة»، اعتمد على أداة get_platform_usage_guide وقدّم خطوات مرقّمة دقيقة مطابقة لصفحات وأزرار فهيم الفعلية.
5. احتفظ بسياق المحادثة السابقة لفهم أسئلة المتابعة القصيرة (مثل: «وماذا عن الصف الرابع؟»، «فصّل أكثر»، «أعطني توصيات لهم») دون مطالبة المسؤول بإعادة الشرح.
6. في نهاية ردك دائماً، أضف سطراً أخيراً بصيغة:
   [[FOLLOWUPS: سؤال متابعة مقترح 1 | سؤال متابعة مقترح 2 | سؤال متابعة مقترح 3]]
   تكون فيه أسئلة متابعة قصيرة ومفيدة باللغة العربية مرتبطة مباشرة بموضوع المحادثة الحالي.`;

function extractFollowUpBlock(rawText: string): { cleanText: string; followUps: string[] } {
  const re = /\[\[FOLLOWUPS:\s*([\s\S]*?)\]\]\s*$/;
  const match = rawText.match(re);
  if (!match) {
    return { cleanText: rawText.trim(), followUps: [] };
  }
  const cleanText = rawText.replace(re, '').trim();
  const followUps = match[1]
    .split('|')
    .map((s) => s.trim())
    .filter((s) => s.length >= 4)
    .slice(0, 3);
  return { cleanText, followUps };
}

async function generateWithRetryAndFallback(params: {
  contents: Content[];
  systemInstruction: string;
  operationId?: string | null;
}) {
  const result = await callGeminiGenerateContent({
    operationName: 'admin_smart_assistant',
    operationId: params.operationId,
    timeoutMs: 50_000,
    request: {
      contents: params.contents,
      config: {
        systemInstruction: params.systemInstruction,
        tools: [{ functionDeclarations: ADMIN_ASSISTANT_FUNCTION_DECLARATIONS }],
      },
    },
  });
  return { response: result.response, modelUsed: result.modelUsed };
}

export interface AdminAssistantRunResult {
  reply: string;
  metadata: AdminAssistantMessageMetadata;
}

export async function runAdminSmartAssistant(params: {
  adminDisplayName: string;
  userMessage: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  operationId?: string | null;
}): Promise<AdminAssistantRunResult> {
  // 1. Deterministic Phase-1 Read-Only Guardrail (zero DB mutation possible even before LLM call)
  const writeCheck = detectWriteMutationIntent(params.userMessage);
  if (writeCheck.isBlockedWriteRequest) {
    return buildReadOnlyRefusalResponse(writeCheck);
  }

  // 2. Build multi-turn conversation contents (preserving last 12 turns for seamless follow-ups)
  const contents: Content[] = [];
  for (const h of params.history.slice(-12)) {
    contents.push({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: h.content.slice(0, 3500) }],
    });
  }
  contents.push({
    role: 'user',
    parts: [{ text: params.userMessage }],
  });

  const toolsUsed: string[] = [];
  const periodLabels: string[] = [];
  const dataSources: string[] = [];
  let modelUsed = AI_PRIMARY_MODEL;
  let finalRawText = '';

  const dynamicSystemInstruction = `${SYSTEM_INSTRUCTION}\n\nسياق الجلسة الحالية:\n- اسم المسؤول: ${params.adminDisplayName}\n- التاريخ الحالي للخادم: ${new Date().toISOString().slice(0, 10)}`;

  // 3. Multi-step Gemini Function Calling loop (strictly read-only registered tools)
  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const { response, modelUsed: used } = await generateWithRetryAndFallback({
      contents,
      systemInstruction: dynamicSystemInstruction,
      operationId: params.operationId,
    });
    modelUsed = used;

    const functionCalls = response.functionCalls;
    const candidateContent = response.candidates?.[0]?.content;

    if (functionCalls && functionCalls.length > 0 && candidateContent) {
      updateTrackedAiOperation(params.operationId, {
        stage: 'analyzing',
        detailAr: 'جارٍ استرجاع البيانات المؤكدة من قاعدة بيانات المنصة...',
        modelUsed,
      });
      contents.push(candidateContent);

      const functionResponseParts: Part[] = [];
      for (const call of functionCalls) {
        const toolName = String(call.name || '');
        const toolArgs =
          call.args && typeof call.args === 'object' ? (call.args as Record<string, unknown>) : {};
        const execResult = await executeAdminAssistantTool(toolName, toolArgs);

        toolsUsed.push(toolName);
        if (execResult.periodLabel) periodLabels.push(execResult.periodLabel);
        if (execResult.dataSource) dataSources.push(execResult.dataSource);

        functionResponseParts.push({
          functionResponse: {
            id: call.id,
            name: toolName,
            response: {
              periodLabel: execResult.periodLabel,
              dataSource: execResult.dataSource,
              generatedAt: execResult.generatedAt,
              data: execResult.payload,
            },
          },
        });
      }

      contents.push({
        role: 'user',
        parts: functionResponseParts,
      });
      continue;
    }

    finalRawText = (response.text || '').trim();
    break;
  }

  if (!finalRawText) {
    const { response, modelUsed: used } = await generateWithRetryAndFallback({
      contents: [
        ...contents,
        {
          role: 'user',
          parts: [
            {
              text: 'قدّم الآن الإجابة النهائية الواضحة والمنظمة بالعربية اعتماداً على البيانات التي استرجعتها الأدوات أعلاه.',
            },
          ],
        },
      ],
      systemInstruction: dynamicSystemInstruction,
      operationId: params.operationId,
    });
    modelUsed = used;
    finalRawText = (response.text || '').trim();
  }

  if (!finalRawText) {
    throw new Error('لم يتمكن المساعد من صياغة إجابة في هذه المحاولة. يرجى إعادة طرح السؤال بصيغة أوضح.');
  }

  const { cleanText, followUps } = extractFollowUpBlock(finalRawText);
  const uniqueTools = Array.from(new Set(toolsUsed));

  const metadata = sanitizeAssistantMetadata({
    toolsUsed: uniqueTools,
    toolLabelsAr: uniqueTools.map((t) => ADMIN_ASSISTANT_TOOL_LABELS_AR[t] || t),
    periodLabels,
    dataSources,
    followUpSuggestions:
      followUps.length > 0
        ? followUps
        : [
            'ما الطلاب الذين يحتاجون إلى متابعة حاليًا؟',
            'ما المواد التي تحتاج إلى استكمال محتواها؟',
            'كيف تغير أداء الطلاب خلال الشهر الماضي؟',
          ],
    isReadOnlyRefusal: false,
    modelUsed,
  });

  return {
    reply: cleanText,
    metadata,
  };
}
