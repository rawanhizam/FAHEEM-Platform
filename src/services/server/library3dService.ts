import crypto from 'crypto';
import { Type } from '@google/genai';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  aiRuns,
  lessons,
  model3dLessonLinks,
  models3d,
  subjects,
  units,
  type Model3dPartMetadata,
} from '../../db/schema.ts';
import {
  buildGlbFromBlueprint,
  validateGlbOrGltfBuffer,
} from '../domain/glbBuilder.ts';
import {
  CURATED_3D_MODELS,
  computeConceptFingerprint,
  sanitizeAi3dGenerationPayload,
  scoreLessonToModelRelevance,
  type ScientificCategory,
} from '../domain/library3d.ts';
import { AI_PRIMARY_MODEL, callGeminiJson } from './aiGateway.ts';
import { savePersistentFile } from './fileStorage.ts';

const PRIMARY_3D_GEMINI_MODEL = 'gemini-4-hydrogen';
const FALLBACK_3D_GEMINI_MODEL = 'gemini-3.1-flash-lite';

function makeSafeStorageKey(prefix: string, ext: 'glb' | 'gltf'): string {
  const cleanPrefix = prefix
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const rand = crypto.randomBytes(6).toString('hex');
  return `model3d_${cleanPrefix || 'asset'}_${rand}.${ext}`;
}

export function makeUniqueSlug(base: string): string {
  const clean = base
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const rand = crypto.randomBytes(4).toString('hex');
  return `${clean || 'model-3d'}-${rand}`;
}

/**
 * Idempotently compiles and persists all curated public 3D educational models as genuine
 * validated binary .glb files, and links them to matching existing published curriculum lessons.
 */
export async function ensureCurated3dLibrarySeeded(): Promise<{
  seededCount: number;
  linkedLessonsCount: number;
}> {
  let seededCount = 0;
  let linkedLessonsCount = 0;

  const existingSubjects = await db.select().from(subjects);
  const existingUnits = await db.select().from(units);
  const existingLessons = await db
    .select()
    .from(lessons)
    .where(eq(lessons.status, 'published'));

  const subjectById = new Map(existingSubjects.map((s) => [s.id, s]));
  const unitById = new Map(existingUnits.map((u) => [u.id, u]));

  for (const seed of CURATED_3D_MODELS) {
    const existing = await db
      .select()
      .from(models3d)
      .where(eq(models3d.slug, seed.slug))
      .limit(1);

    let modelRow = existing[0];

    if (!modelRow) {
      const built = buildGlbFromBlueprint(seed.blueprint);
      const validation = validateGlbOrGltfBuffer(built.buffer, `${seed.slug}.glb`);
      if (!validation.valid) {
        console.error(`[3D Seed] Curated model ${seed.slug} failed GLB validation:`, validation.error);
        continue;
      }

      const storageKey = `model3d_${seed.slug.replace(/[^a-z0-9_-]+/gi, '_')}.glb`;
      const saved = await savePersistentFile({
        storageKey,
        buffer: built.buffer,
        mimeType: 'model/gltf-binary',
        requirePdfHeader: false,
      });

      const fingerprint = computeConceptFingerprint(
        seed.titleAr,
        seed.scientificCategory,
        seed.keywords
      );

      // Find best matching existing subject if present in DB
      const matchedSubject = existingSubjects.find((s) => {
        const title = `${s.title} ${s.description || ''}`;
        if (seed.scientificCategory === 'mathematics') return /رياضيات/i.test(title);
        if (seed.scientificCategory === 'geography') return /جغرافيا|دراسات|علوم/i.test(title);
        if (seed.scientificCategory === 'biology') return /أحياء|علوم/i.test(title);
        if (seed.scientificCategory === 'chemistry') return /كيمياء|علوم/i.test(title);
        if (seed.scientificCategory === 'physics') return /فيزياء|علوم/i.test(title);
        return /علوم/i.test(title);
      });

      const inserted = await db
        .insert(models3d)
        .values({
          slug: seed.slug,
          titleAr: seed.titleAr,
          titleEn: seed.titleEn,
          descriptionAr: seed.descriptionAr,
          scientificSummaryAr: seed.scientificSummaryAr,
          scientificCategory: seed.scientificCategory,
          modelType: seed.modelType,
          keywordsJson: seed.keywords,
          partsJson: built.partsMetadata,
          gradeLevelId: matchedSubject?.gradeLevelId ?? null,
          subjectId: matchedSubject?.id ?? null,
          fileFormat: 'glb',
          originalFilename: `${seed.slug}.glb`,
          storageKey,
          storageProvider: saved.storageProvider,
          mimeType: 'model/gltf-binary',
          sizeBytes: saved.sizeBytes,
          sha256: saved.sha256,
          meshCount: built.meshCount,
          vertexCount: built.vertexCount,
          libraryScope: 'public',
          sourceType: 'curated',
          ownerUserId: null,
          ownerStudentId: null,
          conceptFingerprint: fingerprint,
          reviewStatus: 'approved',
          isPublished: true,
          publishedAt: new Date(),
        })
        .returning();

      modelRow = inserted[0];
      seededCount += 1;
    }

    if (!modelRow) continue;

    // Auto-link to genuinely matching published lessons without inventing fake lessons
    const searchable = {
      id: modelRow.id,
      titleAr: modelRow.titleAr,
      titleEn: modelRow.titleEn,
      descriptionAr: modelRow.descriptionAr,
      scientificSummaryAr: modelRow.scientificSummaryAr,
      scientificCategory: modelRow.scientificCategory,
      modelType: modelRow.modelType,
      keywordsJson: modelRow.keywordsJson,
      partsJson: modelRow.partsJson,
    };

    for (const lesson of existingLessons) {
      const subj = subjectById.get(lesson.subjectId);
      const unit = unitById.get(lesson.unitId);
      const rel = scoreLessonToModelRelevance(
        {
          title: lesson.title,
          subjectTitle: subj?.title,
          unitTitle: unit?.title,
          explanation: lesson.explanation,
        },
        searchable
      );
      if (rel >= 48) {
        try {
          const linked = await db
            .insert(model3dLessonLinks)
            .values({
              modelId: modelRow.id,
              lessonId: lesson.id,
              subjectId: lesson.subjectId,
              unitId: lesson.unitId,
              gradeLevelId: subj?.gradeLevelId ?? null,
              createdBy: null,
            })
            .onConflictDoNothing()
            .returning({ id: model3dLessonLinks.id });
          if (linked.length > 0) {
            linkedLessonsCount += 1;
          }
        } catch {
          // Ignore duplicate race
        }
      } else {
        // Prune stale low-relevance auto-links created previously while preserving manual staff links
        await db
          .delete(model3dLessonLinks)
          .where(
            and(
              eq(model3dLessonLinks.modelId, modelRow.id),
              eq(model3dLessonLinks.lessonId, lesson.id),
              isNull(model3dLessonLinks.createdBy)
            )
          )
          .catch(() => {});
      }
    }
  }

  return { seededCount, linkedLessonsCount };
}

export class Ai3dGenerationError extends Error {
  status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.name = 'Ai3dGenerationError';
    this.status = status;
  }
}

export interface GenerateAi3dModelParams {
  prompt: string;
  ownerUserId: number;
  ownerStudentId: number | null;
  lessonId?: number | null;
  subjectId?: number | null;
  scientificCategoryHint?: ScientificCategory | null;
}

export interface GenerateAi3dModelResult {
  model: typeof models3d.$inferSelect;
  duplicateNoticeAr: string | null;
  validationSummary: {
    fileFormat: 'glb';
    meshCount: number;
    vertexCount: number;
    sizeBytes: number;
    partsCount: number;
  };
}

/**
 * Real AI-powered 3D model generator:
 * 1. Sends prompt + optional curriculum lesson context to Gemini (gemini-4-hydrogen with fallback).
 * 2. Verifies concept is genuinely visualizable in 3D (rejects abstract/non-3D concepts honestly).
 * 3. Compiles structured multi-part 3D geometry blueprint into a real binary glTF 2.0 (.glb) file.
 * 4. Strictly validates the compiled .glb binary.
 * 5. Persists the validated .glb in persistent storage and saves it strictly to the student's
 *    PERSONAL library (libraryScope = 'personal', isPublished = false, reviewStatus = 'draft').
 */
export async function generateAi3dModelToPersonalLibrary(
  params: GenerateAi3dModelParams
): Promise<GenerateAi3dModelResult> {
  const cleanPrompt = params.prompt.trim();
  if (cleanPrompt.length < 4) {
    throw new Ai3dGenerationError('يرجى كتابة وصف علمي واضح للنموذج ثلاثي الأبعاد المطلوب.', 400);
  }

  // Resolve optional lesson/subject context from DB (real records only)
  let verifiedLesson: typeof lessons.$inferSelect | null = null;
  let verifiedSubject: typeof subjects.$inferSelect | null = null;
  let verifiedUnit: typeof units.$inferSelect | null = null;

  if (params.lessonId) {
    const lRows = await db
      .select()
      .from(lessons)
      .where(eq(lessons.id, params.lessonId))
      .limit(1);
    verifiedLesson = lRows[0] ?? null;
    if (verifiedLesson) {
      const [sRows, uRows] = await Promise.all([
        db.select().from(subjects).where(eq(subjects.id, verifiedLesson.subjectId)).limit(1),
        db.select().from(units).where(eq(units.id, verifiedLesson.unitId)).limit(1),
      ]);
      verifiedSubject = sRows[0] ?? null;
      verifiedUnit = uRows[0] ?? null;
    }
  } else if (params.subjectId) {
    const sRows = await db
      .select()
      .from(subjects)
      .where(eq(subjects.id, params.subjectId))
      .limit(1);
    verifiedSubject = sRows[0] ?? null;
  }

  const contextLines = [
    verifiedSubject ? `المادة الدراسية: ${verifiedSubject.title}` : '',
    verifiedUnit ? `الوحدة الدراسية: ${verifiedUnit.title}` : '',
    verifiedLesson ? `الدرس المرتبط: ${verifiedLesson.title}` : '',
    params.scientificCategoryHint ? `التصنيف المقترح: ${params.scientificCategoryHint}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const userPrompt = `طلب الطالب لتوليد نموذج تعليمي ثلاثي الأبعاد حقيقي (glTF 2.0 / GLB):
"${cleanPrompt}"
${contextLines ? `\nسياق المنهج:\n${contextLines}` : ''}

تعليمات الهندسة ثلاثية الأبعاد الصارمة:
1. قيّم بصدق أولاً: هل هذا المفهوم يمتلك بنية مجسمة قابلة للتمثيل ثلاثي الأبعاد فعلياً (مثل خلية، عضو، جهاز حيوي، ذرة، جزيء، دائرة كهربائية، آلة ميكانيكية، مجسم هندسي، تضاريس، كواكب، تجربة علمية)؟
   - إذا كان الطلب مفهوماً مجرداً غير مجسم (مثل قواعد نحو، قصيدة شعرية، تواريخ، كلام عشوائي، أو طلب غير علمي)، أعد visualizable=false مع rejectionReasonAr صادق وواضح باللغة العربية.
2. إذا كان قابلاً للتمثيل (visualizable=true):
   - صمّم من 4 إلى 9 مكونات (parts) مميزة وواضحة علمياً تشكل مجسماً ثلاثي الأبعاد متماسكاً وواقعي النسب حول المركز [0, 0, 0] ضمن نطاق إحداثيات [-2.5 .. +2.5].
   - لكل مكون (part): اسم عربي دقيق (labelAr)، اسم إنجليزي تقني للعقدة بدون مسافات (nodeName)، شرح علمي موجز (summaryAr)، وظيفة (functionAr)، معلومة إثرائية (factAr)، لون Hex متناسق (colorHex)، متجه إزاحة للتفكيك (explodeOffset)، و1 إلى 4 أشكال هندسية فرعية (subMeshes) من الأنواع: sphere, ellipsoid, box, cylinder, tapered_cylinder, cone, torus, capsule, octahedron, icosahedron, ring, dome, prism, tube.
   - اجعل الأشكال مترابطة فراغياً (لا تجعل كل الأجزاء مكدسة في [0,0,0] بنفس الحجم!). استخدم الشفافية (opacity: 0.45 - 0.75) للأغشية أو الأغلفة الخارجية حتى تظهر المكونات الداخلية بوضوح.`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      visualizable: { type: Type.BOOLEAN },
      rejectionReasonAr: { type: Type.STRING },
      titleAr: { type: Type.STRING },
      titleEn: { type: Type.STRING },
      descriptionAr: { type: Type.STRING },
      scientificSummaryAr: { type: Type.STRING },
      scientificCategory: {
        type: Type.STRING,
        description: 'biology | physics | chemistry | mathematics | geography | general_science',
      },
      modelType: {
        type: Type.STRING,
        description:
          'cell | organ | system | plant | atom | molecule | circuit | mechanics | geometry | terrain | astronomy | experiment | other',
      },
      keywords: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      parts: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            nodeName: { type: Type.STRING },
            labelAr: { type: Type.STRING },
            labelEn: { type: Type.STRING },
            summaryAr: { type: Type.STRING },
            functionAr: { type: Type.STRING },
            factAr: { type: Type.STRING },
            colorHex: { type: Type.STRING },
            explodeOffset: {
              type: Type.ARRAY,
              items: { type: Type.NUMBER },
            },
            labelAnchor: {
              type: Type.ARRAY,
              items: { type: Type.NUMBER },
            },
            subMeshes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  shape: {
                    type: Type.STRING,
                    description:
                      'One of: sphere, ellipsoid, box, cylinder, tapered_cylinder, cone, torus, capsule, octahedron, icosahedron, ring, dome, prism, tube',
                  },
                  position: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  rotation: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  scale: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  size: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  colorHex: { type: Type.STRING },
                  emissiveHex: { type: Type.STRING },
                  emissiveIntensity: { type: Type.NUMBER },
                  roughness: { type: Type.NUMBER },
                  metalness: { type: Type.NUMBER },
                  opacity: { type: Type.NUMBER },
                  tubeRadius: { type: Type.NUMBER },
                },
                required: ['shape', 'position', 'size', 'colorHex'],
              },
            },
          },
          required: ['id', 'nodeName', 'labelAr', 'summaryAr', 'colorHex', 'subMeshes'],
        },
      },
    },
    required: ['visualizable', 'titleAr', 'descriptionAr', 'scientificCategory', 'modelType', 'parts'],
  };

  let usedModel = AI_PRIMARY_MODEL;
  let sanitized: ReturnType<typeof sanitizeAi3dGenerationPayload> | null = null;

  const { data: parsedPayload, modelUsed } = await callGeminiJson<Record<string, unknown>>({
    operationName: 'library_3d_generate_glb',
    timeoutMs: 65_000,
    request: {
      contents: userPrompt,
      config: {
        systemInstruction:
          'أنت مهندس نماذج تعليمية ثلاثية الأبعاد (glTF 2.0) في منصة فَهيم التعليمية. تنتج فقط مخططات هندسية ثلاثية الأبعاد دقيقة ومتكاملة قابلة للتحويل إلى ملفات GLB حقيقية (من 4 إلى 8 أجزاء لكل مجسم علمي)، وترفض بصدق المفاهيم غير القابلة للتمثيل ثلاثي الأبعاد بإرجاع visualizable=false و parts=[].',
        responseMimeType: 'application/json',
        responseSchema,
      },
    },
    validate: (val) => {
      if (!val || typeof val !== 'object') return { valid: false, reason: 'not object' };
      if (val.visualizable === false) return { valid: true };
      const check = sanitizeAi3dGenerationPayload(val);
      return check.valid && check.visualizable && check.blueprint
        ? { valid: true }
        : { valid: false, reason: 'incomplete 3D parts blueprint' };
    },
  });
  usedModel = modelUsed;
  sanitized = sanitizeAi3dGenerationPayload(parsedPayload);

  if (!sanitized.valid || !sanitized.visualizable || !sanitized.blueprint) {
    throw new Ai3dGenerationError(
      sanitized.rejectionReasonAr ||
        'لا يمكن تمثيل هذا الطلب كنموذج ثلاثي الأبعاد حقيقي بمكونات واضحة.',
      422
    );
  }

  // Compile genuine binary .glb 3D file server-side
  let built;
  try {
    built = buildGlbFromBlueprint(sanitized.blueprint);
  } catch (err) {
    throw new Ai3dGenerationError(
      `فشل تجميع ملف GLB ثلاثي الأبعاد: ${err instanceof Error ? err.message : 'خطأ هندسي'}. لم يتم حفظ النموذج.`,
      422
    );
  }

  const slug = makeUniqueSlug(sanitized.titleEn || sanitized.scientificCategory || 'ai-3d');
  const filename = `${slug}.glb`;

  // Strictly validate the compiled .glb binary before saving!
  const validation = validateGlbOrGltfBuffer(built.buffer, filename);
  if (!validation.valid) {
    throw new Ai3dGenerationError(
      `فشل التحقق من سلامة ملف النموذج ثلاثي الأبعاد المولّد (${validation.error || 'بنية غير صالحة'}). لم يتم حفظه.`,
      422
    );
  }

  const fingerprint = computeConceptFingerprint(
    sanitized.titleAr!,
    sanitized.scientificCategory!,
    sanitized.keywords || []
  );

  // Duplicate awareness check (checks existing public or personal models with same concept)
  let duplicateNoticeAr: string | null = null;
  const similarPublic = await db
    .select({ id: models3d.id, titleAr: models3d.titleAr })
    .from(models3d)
    .where(
      and(
        eq(models3d.conceptFingerprint, fingerprint),
        eq(models3d.libraryScope, 'public'),
        eq(models3d.isPublished, true)
      )
    )
    .limit(1);

  if (similarPublic[0]) {
    duplicateNoticeAr = `ملاحظة: يوجد نموذج مشابه جاهز في المكتبة العامة بعنوان «${similarPublic[0].titleAr}»، وتم حفظ نسختك المخصصة في مكتبتك الخاصة.`;
  }

  const storageKey = makeSafeStorageKey(slug, 'glb');
  const saved = await savePersistentFile({
    storageKey,
    buffer: built.buffer,
    mimeType: 'model/gltf-binary',
    requirePdfHeader: false,
  });

  // Always save student AI-generated models strictly to their PERSONAL library (never auto-published!)
  const inserted = await db
    .insert(models3d)
    .values({
      slug,
      titleAr: sanitized.titleAr!,
      titleEn: sanitized.titleEn || '',
      descriptionAr: sanitized.descriptionAr!,
      scientificSummaryAr: sanitized.scientificSummaryAr!,
      scientificCategory: sanitized.scientificCategory!,
      modelType: sanitized.modelType!,
      keywordsJson: sanitized.keywords || [],
      partsJson: built.partsMetadata as Model3dPartMetadata[],
      gradeLevelId: verifiedSubject?.gradeLevelId ?? null,
      subjectId: verifiedSubject?.id ?? null,
      unitId: verifiedUnit?.id ?? null,
      lessonId: verifiedLesson?.id ?? null,
      fileFormat: 'glb',
      originalFilename: filename,
      storageKey,
      storageProvider: saved.storageProvider,
      mimeType: 'model/gltf-binary',
      sizeBytes: saved.sizeBytes,
      sha256: saved.sha256,
      meshCount: built.meshCount,
      vertexCount: built.vertexCount,
      libraryScope: 'personal',
      sourceType: 'ai_generated',
      ownerUserId: params.ownerUserId,
      ownerStudentId: params.ownerStudentId,
      aiPrompt: cleanPrompt,
      conceptFingerprint: fingerprint,
      reviewStatus: 'draft',
      isPublished: false,
      publishedAt: null,
    })
    .returning();

  const createdModel = inserted[0];

  if (verifiedLesson) {
    await db
      .insert(model3dLessonLinks)
      .values({
        modelId: createdModel.id,
        lessonId: verifiedLesson.id,
        subjectId: verifiedLesson.subjectId,
        unitId: verifiedLesson.unitId,
        gradeLevelId: verifiedSubject?.gradeLevelId ?? null,
        createdBy: params.ownerUserId,
      })
      .onConflictDoNothing();
  }

  try {
    await db.insert(aiRuns).values({
      userId: params.ownerUserId,
      studentProfileId: params.ownerStudentId,
      agentMode: 'student_agent',
      prompt: cleanPrompt.slice(0, 500),
      planSummary: `GLB generated via ${usedModel}: ${createdModel.titleAr} (${built.meshCount} meshes, ${built.vertexCount} vertices, ${saved.sizeBytes} bytes)`,
      toolName: 'generate_3d_glb_model',
      toolArgs: {
        lessonId: verifiedLesson?.id ?? null,
        subjectId: verifiedSubject?.id ?? null,
        scientificCategory: sanitized.scientificCategory,
      },
      resultDraft: {
        modelId: createdModel.id,
        slug: createdModel.slug,
        meshCount: built.meshCount,
        vertexCount: built.vertexCount,
        sizeBytes: saved.sizeBytes,
      },
      status: 'completed',
    });
  } catch {
    // Non-blocking audit telemetry
  }

  return {
    model: createdModel,
    duplicateNoticeAr,
    validationSummary: {
      fileFormat: 'glb',
      meshCount: built.meshCount,
      vertexCount: built.vertexCount,
      sizeBytes: saved.sizeBytes,
      partsCount: built.partsMetadata.length,
    },
  };
}
