import type { Model3dPartMetadata } from '../../db/schema.ts';
import type { UserRole } from '../../types.ts';
import type { GlbModelBlueprint, GlbPartSpec, GlbPrimitiveShape, GlbSubMeshSpec } from './glbBuilder.ts';

export type ScientificCategory =
  | 'biology'
  | 'physics'
  | 'chemistry'
  | 'mathematics'
  | 'geography'
  | 'general_science';

export type Model3dType =
  | 'cell'
  | 'organ'
  | 'system'
  | 'plant'
  | 'atom'
  | 'molecule'
  | 'circuit'
  | 'mechanics'
  | 'geometry'
  | 'terrain'
  | 'astronomy'
  | 'experiment'
  | 'other';

export type Model3dLibraryScope = 'public' | 'personal';
export type Model3dSourceType = 'curated' | 'uploaded' | 'ai_generated';
export type Model3dReviewStatus = 'draft' | 'pending_review' | 'approved' | 'rejected';

export interface ScientificCategoryMeta {
  id: ScientificCategory;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
}

export const SCIENTIFIC_CATEGORIES: ScientificCategoryMeta[] = [
  {
    id: 'biology',
    labelAr: 'الأحياء',
    labelEn: 'Biology',
    descriptionAr: 'الخلايا، الأعضاء الحيوية، أجهزة الجسم، والنباتات',
  },
  {
    id: 'physics',
    labelAr: 'الفيزياء',
    labelEn: 'Physics',
    descriptionAr: 'الدوائر الكهربائية، الميكانيكا، القوى، والبصريات',
  },
  {
    id: 'chemistry',
    labelAr: 'الكيمياء',
    labelEn: 'Chemistry',
    descriptionAr: 'بنية الذرة، الجزيئات، الروابط الكيميائية، والتفاعلات',
  },
  {
    id: 'mathematics',
    labelAr: 'الرياضيات',
    labelEn: 'Mathematics',
    descriptionAr: 'المجسمات ثلاثية الأبعاد، الهندسة الفراغية، والحجوم',
  },
  {
    id: 'geography',
    labelAr: 'الجغرافيا وعلوم الأرض',
    labelEn: 'Geography & Earth',
    descriptionAr: 'طبقات الأرض، التضاريس، والبراكين والمناخ',
  },
  {
    id: 'general_science',
    labelAr: 'العلوم العامة والفلك',
    labelEn: 'General Science & Astronomy',
    descriptionAr: 'النظام الشمسي، الظواهر الطبيعية، والتجارب العلمية',
  },
];

export const MODEL_TYPES: Array<{ id: Model3dType; labelAr: string }> = [
  { id: 'cell', labelAr: 'خلية' },
  { id: 'organ', labelAr: 'عضو حيوي' },
  { id: 'system', labelAr: 'جهاز حيوي' },
  { id: 'plant', labelAr: 'نبات' },
  { id: 'atom', labelAr: 'ذرة' },
  { id: 'molecule', labelAr: 'جزيء وروابط' },
  { id: 'circuit', labelAr: 'دائرة كهربائية' },
  { id: 'mechanics', labelAr: 'ميكانيكا وحركة' },
  { id: 'geometry', labelAr: 'مجسمات هندسية' },
  { id: 'terrain', labelAr: 'طبقات الأرض والتضاريس' },
  { id: 'astronomy', labelAr: 'فلك ومجموعة شمسية' },
  { id: 'experiment', labelAr: 'تجربة عملية' },
  { id: 'other', labelAr: 'نموذج علمي' },
];

export const VALID_CATEGORIES = new Set<string>(SCIENTIFIC_CATEGORIES.map((c) => c.id));
export const VALID_MODEL_TYPES = new Set<string>(MODEL_TYPES.map((t) => t.id));
const VALID_SHAPES = new Set<GlbPrimitiveShape>([
  'sphere',
  'ellipsoid',
  'box',
  'cylinder',
  'tapered_cylinder',
  'cone',
  'torus',
  'capsule',
  'octahedron',
  'icosahedron',
  'ring',
  'dome',
  'prism',
  'tube',
  'lathe',
]);

export function normalizeArabicSearchText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // Arabic diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeSearchText(raw: string): string[] {
  const norm = normalizeArabicSearchText(raw);
  if (!norm) return [];
  const stopWords = new Set([
    'في',
    'من',
    'الي',
    'عن',
    'علي',
    'مع',
    'انشئ',
    'اصنع',
    'نموذج',
    'نموذجا',
    'ثلاثي',
    'الابعاد',
    'يوضح',
    'مع',
    'لكل',
    'مكون',
    'تسميات',
    'the',
    'of',
    'and',
    'for',
    '3d',
    'model',
    'create',
    'show',
  ]);
  return Array.from(
    new Set(
      norm
        .split(' ')
        .map((t) => (t.startsWith('ال') && t.length > 3 ? t.slice(2) : t))
        .filter((t) => t.length >= 2 && !stopWords.has(t))
    )
  );
}

export function computeConceptFingerprint(
  titleAr: string,
  scientificCategory: string,
  keywords: string[] = []
): string {
  const tokens = tokenizeSearchText([titleAr, ...keywords.slice(0, 4)].join(' '))
    .sort()
    .slice(0, 6);
  return `${scientificCategory}:${tokens.join('_')}`;
}

export interface SearchableModel3d {
  id: number;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  scientificSummaryAr?: string;
  scientificCategory: string;
  modelType: string;
  keywordsJson?: string[] | null;
  partsJson?: Model3dPartMetadata[] | null;
  subjectName?: string | null;
  unitTitle?: string | null;
  lessonTitle?: string | null;
}

/**
 * Strict search relevance scorer.
 * Returns 0 when no genuine match exists — never returns unrelated filler results.
 */
export function scoreModelSearchRelevance(model: SearchableModel3d, query: string): number {
  const qNorm = normalizeArabicSearchText(query);
  if (!qNorm) return 1;

  const titleArNorm = normalizeArabicSearchText(model.titleAr);
  const titleEnNorm = normalizeArabicSearchText(model.titleEn);
  const descNorm = normalizeArabicSearchText(model.descriptionAr);
  const summaryNorm = normalizeArabicSearchText(model.scientificSummaryAr || '');
  const keywordsNorm = (model.keywordsJson || []).map(normalizeArabicSearchText);
  const partLabelsNorm = (model.partsJson || []).map((p) =>
    normalizeArabicSearchText(`${p.labelAr} ${p.labelEn || ''}`)
  );
  const catMeta = SCIENTIFIC_CATEGORIES.find((c) => c.id === model.scientificCategory);
  const catNorm = normalizeArabicSearchText(`${catMeta?.labelAr || ''} ${catMeta?.labelEn || ''}`);
  const curriculumNorm = normalizeArabicSearchText(
    `${model.subjectName || ''} ${model.unitTitle || ''} ${model.lessonTitle || ''}`
  );

  let score = 0;

  if (titleArNorm === qNorm || titleEnNorm === qNorm) score += 100;
  else if (titleArNorm.includes(qNorm) || titleEnNorm.includes(qNorm)) score += 65;

  if (keywordsNorm.some((k) => k === qNorm || k.includes(qNorm))) score += 45;
  if (partLabelsNorm.some((p) => p.includes(qNorm))) score += 35;
  if (catNorm.includes(qNorm) || curriculumNorm.includes(qNorm)) score += 25;
  if (descNorm.includes(qNorm) || summaryNorm.includes(qNorm)) score += 20;

  const tokens = tokenizeSearchText(query);
  if (tokens.length > 0) {
    let matchedTokens = 0;
    let strongFieldHits = 0;

    const splitWords = (text: string) =>
      text
        .split(' ')
        .map((w) => (w.startsWith('ال') && w.length > 3 ? w.slice(2) : w))
        .filter((w) => w.length >= 2);

    const hasTokenMatch = (words: string[], tok: string) =>
      words.some((w) => w === tok || (tok.length >= 4 && w.startsWith(tok)) || (w.length >= 4 && tok.startsWith(w)));

    const titleWords = splitWords(`${titleArNorm} ${titleEnNorm}`);
    const keywordWords = splitWords(keywordsNorm.join(' '));
    const partWords = splitWords(partLabelsNorm.join(' '));
    const metaWords = splitWords(`${catNorm} ${curriculumNorm}`);
    const bodyWords = splitWords(`${descNorm} ${summaryNorm}`);

    for (const tok of tokens) {
      if (hasTokenMatch(titleWords, tok)) {
        score += 24;
        matchedTokens += 1;
        strongFieldHits += 1;
      } else if (hasTokenMatch(keywordWords, tok)) {
        score += 18;
        matchedTokens += 1;
        strongFieldHits += 1;
      } else if (hasTokenMatch(partWords, tok)) {
        score += 15;
        matchedTokens += 1;
        strongFieldHits += 1;
      } else if (hasTokenMatch(metaWords, tok)) {
        score += 12;
        matchedTokens += 1;
      } else if (hasTokenMatch(bodyWords, tok)) {
        score += 8;
        matchedTokens += 1;
      }
    }

    // Require meaningful token coverage for multi-word queries so random single-word prose hits (e.g. 'نحو') never pollute search
    const directPhraseMatch =
      titleArNorm.includes(qNorm) ||
      titleEnNorm.includes(qNorm) ||
      keywordsNorm.some((k) => k === qNorm || k.includes(qNorm)) ||
      partLabelsNorm.some((p) => p.includes(qNorm));

    if (!directPhraseMatch) {
      if (tokens.length >= 2) {
        const minRequired = Math.ceil(tokens.length * 0.5);
        if (matchedTokens < minRequired || (strongFieldHits === 0 && matchedTokens < 2)) {
          return 0;
        }
      } else if (tokens.length === 1 && strongFieldHits === 0 && matchedTokens === 0) {
        return 0;
      }
    }
  }

  return score;
}

/**
 * Matches a curriculum lesson against a published 3D model when no explicit link exists yet.
 * Requires strong genuine topical overlap (score >= 38) so unrelated models are never attached.
 */
export function scoreLessonToModelRelevance(
  lesson: {
    title: string;
    subjectTitle?: string | null;
    unitTitle?: string | null;
    explanation?: string | null;
  },
  model: SearchableModel3d
): number {
  const titleScore = scoreModelSearchRelevance(model, lesson.title);
  if (titleScore >= 45) return titleScore + 25;

  // Check if the model's exact Arabic title appears inside the lesson title or unit title
  const lessonHeadingNorm = normalizeArabicSearchText(
    `${lesson.title} ${lesson.unitTitle || ''}`
  );
  const modelTitleNorm = normalizeArabicSearchText(model.titleAr);
  if (modelTitleNorm.length >= 4 && lessonHeadingNorm.includes(modelTitleNorm)) {
    return 70;
  }

  // Require at least 2 distinct specific keywords inside the lesson title/unit heading itself
  const keyHits = (model.keywordsJson || []).filter((kw) => {
    const k = normalizeArabicSearchText(kw);
    return k.length >= 4 && lessonHeadingNorm.includes(k);
  });
  if (keyHits.length >= 2) {
    return 48 + keyHits.length * 6;
  }

  return 0;
}

export interface Model3dAccessActor {
  userId: number;
  roles: UserRole[];
  studentProfileId: number | null;
}

export interface Model3dAccessRecord {
  libraryScope: string;
  isPublished: boolean;
  reviewStatus: string;
  ownerUserId: number | null;
  ownerStudentId: number | null;
}

export function canManage3dLibrary(roles: UserRole[]): boolean {
  return roles.includes('admin') || roles.includes('content_manager');
}

export function isModelOwner(model: Model3dAccessRecord, actor: Model3dAccessActor): boolean {
  if (model.ownerUserId && model.ownerUserId === actor.userId) return true;
  if (
    model.ownerStudentId &&
    actor.studentProfileId &&
    model.ownerStudentId === actor.studentProfileId
  ) {
    return true;
  }
  return false;
}

/**
 * Strict RBAC access check for viewing a 3D model or downloading its .glb/.gltf binary.
 */
export function canViewModel3d(model: Model3dAccessRecord, actor: Model3dAccessActor): boolean {
  // Published & approved public library models are accessible to authenticated learners and staff
  if (
    model.libraryScope === 'public' &&
    model.isPublished &&
    model.reviewStatus === 'approved'
  ) {
    return true;
  }

  // Personal models are strictly private to their owner
  if (isModelOwner(model, actor)) {
    return true;
  }

  // Content Managers and Platform Admins can view public drafts and student models submitted for review
  if (canManage3dLibrary(actor.roles)) {
    if (model.libraryScope === 'public') return true;
    if (
      model.reviewStatus === 'pending_review' ||
      model.reviewStatus === 'approved' ||
      model.reviewStatus === 'rejected'
    ) {
      return true;
    }
  }

  return false;
}

export function canEditOrDeleteModel3d(
  model: Model3dAccessRecord,
  actor: Model3dAccessActor
): boolean {
  if (canManage3dLibrary(actor.roles)) {
    // Staff can manage public library models or submitted models, but not silently delete a student's untouched private draft unless admin
    if (model.libraryScope === 'public' || model.reviewStatus !== 'draft') {
      return true;
    }
  }
  // Students can edit/delete their own personal models while still in personal scope
  if (model.libraryScope === 'personal' && isModelOwner(model, actor)) {
    return true;
  }
  return false;
}

export interface SanitizedAi3dBlueprintResult {
  valid: boolean;
  visualizable: boolean;
  rejectionReasonAr?: string;
  titleAr?: string;
  titleEn?: string;
  descriptionAr?: string;
  scientificSummaryAr?: string;
  scientificCategory?: ScientificCategory;
  modelType?: Model3dType;
  keywords?: string[];
  blueprint?: GlbModelBlueprint;
}

function toVec3(val: unknown, fallback: [number, number, number]): [number, number, number] {
  if (!Array.isArray(val) || val.length < 3) return fallback;
  const x = Number(val[0]);
  const y = Number(val[1]);
  const z = Number(val[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return fallback;
  return [x, y, z];
}

function toSafeHex(val: unknown, fallback = '#0d9488'): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
    return val.trim();
  }
  return fallback;
}

/**
 * Validates and sanitizes Gemini's structured JSON output into a buildable GlbModelBlueprint.
 * Rejects non-visualizable concepts or empty/malformed structures honestly.
 */
export function sanitizeAi3dGenerationPayload(raw: unknown): SanitizedAi3dBlueprintResult {
  if (!raw || typeof raw !== 'object') {
    return {
      valid: false,
      visualizable: false,
      rejectionReasonAr: 'تعذر تفسير مخرجات الذكاء الاصطناعي لتوليد النموذج ثلاثي الأبعاد.',
    };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.visualizable === false) {
    return {
      valid: false,
      visualizable: false,
      rejectionReasonAr:
        typeof obj.rejectionReasonAr === 'string' && obj.rejectionReasonAr.trim()
          ? obj.rejectionReasonAr.trim()
          : 'المفهوم المطلوب مجرد أو غير قابل للتمثيل كنموذج ثلاثي الأبعاد حقيقي بمكونات واضحة.',
    };
  }

  const titleAr = typeof obj.titleAr === 'string' ? obj.titleAr.trim().slice(0, 120) : '';
  const titleEn = typeof obj.titleEn === 'string' ? obj.titleEn.trim().slice(0, 120) : '';
  const descriptionAr =
    typeof obj.descriptionAr === 'string' ? obj.descriptionAr.trim().slice(0, 800) : '';
  const scientificSummaryAr =
    typeof obj.scientificSummaryAr === 'string'
      ? obj.scientificSummaryAr.trim().slice(0, 800)
      : descriptionAr;

  const rawCat = typeof obj.scientificCategory === 'string' ? obj.scientificCategory.trim() : '';
  const scientificCategory: ScientificCategory = VALID_CATEGORIES.has(rawCat)
    ? (rawCat as ScientificCategory)
    : 'general_science';

  const rawType = typeof obj.modelType === 'string' ? obj.modelType.trim() : '';
  const modelType: Model3dType = VALID_MODEL_TYPES.has(rawType)
    ? (rawType as Model3dType)
    : 'other';

  const keywords = Array.isArray(obj.keywords)
    ? obj.keywords
        .map((k) => (typeof k === 'string' ? k.trim() : ''))
        .filter((k) => k.length >= 2)
        .slice(0, 12)
    : [];

  const rawParts = Array.isArray(obj.parts) ? obj.parts : [];
  const parts: GlbPartSpec[] = [];

  for (let i = 0; i < Math.min(rawParts.length, 16); i += 1) {
    const p = rawParts[i] as Record<string, unknown>;
    if (!p || typeof p !== 'object') continue;
    const labelAr = typeof p.labelAr === 'string' ? p.labelAr.trim().slice(0, 80) : '';
    const summaryAr = typeof p.summaryAr === 'string' ? p.summaryAr.trim().slice(0, 420) : '';
    if (!labelAr) continue;

    const partColor = toSafeHex(p.colorHex, '#0d9488');
    const rawSubs = Array.isArray(p.subMeshes) ? p.subMeshes : [];
    const subMeshes: GlbSubMeshSpec[] = [];

    for (let j = 0; j < Math.min(rawSubs.length, 8); j += 1) {
      const s = rawSubs[j] as Record<string, unknown>;
      if (!s || typeof s !== 'object') continue;
      const shapeStr = typeof s.shape === 'string' ? (s.shape.trim() as GlbPrimitiveShape) : 'sphere';
      const shape: GlbPrimitiveShape = VALID_SHAPES.has(shapeStr) ? shapeStr : 'sphere';

      const sub: GlbSubMeshSpec = {
        shape,
        position: toVec3(s.position, [0, 0, 0]),
        rotation: toVec3(s.rotation, [0, 0, 0]),
        scale: toVec3(s.scale, [1, 1, 1]),
        size: toVec3(s.size, [0.55, 0.55, 0.55]),
        colorHex: toSafeHex(s.colorHex, partColor),
        roughness: typeof s.roughness === 'number' ? s.roughness : 0.45,
        metalness: typeof s.metalness === 'number' ? s.metalness : 0.08,
        opacity: typeof s.opacity === 'number' ? s.opacity : 1,
      };
      if (typeof s.emissiveHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.emissiveHex)) {
        sub.emissiveHex = s.emissiveHex;
        sub.emissiveIntensity = typeof s.emissiveIntensity === 'number' ? s.emissiveIntensity : 0.3;
      }
      if (shape === 'tube' && Array.isArray(s.points) && s.points.length >= 2) {
        sub.points = s.points
          .slice(0, 10)
          .map((pt) => toVec3(pt, [0, 0, 0]));
        sub.tubeRadius = typeof s.tubeRadius === 'number' ? s.tubeRadius : 0.08;
      }
      subMeshes.push(sub);
    }

    if (subMeshes.length === 0) continue;

    parts.push({
      id: typeof p.id === 'string' && p.id.trim() ? p.id.trim().slice(0, 48) : `part_${i + 1}`,
      nodeName:
        typeof p.nodeName === 'string' && p.nodeName.trim()
          ? p.nodeName.trim().slice(0, 48)
          : `part_${i + 1}`,
      labelAr,
      labelEn: typeof p.labelEn === 'string' ? p.labelEn.trim().slice(0, 80) : undefined,
      summaryAr: summaryAr || `مكون علمي أساسي في ${titleAr || 'النموذج'}.`,
      functionAr: typeof p.functionAr === 'string' ? p.functionAr.trim().slice(0, 260) : undefined,
      factAr: typeof p.factAr === 'string' ? p.factAr.trim().slice(0, 260) : undefined,
      colorHex: partColor,
      explodeOffset: Array.isArray(p.explodeOffset) ? toVec3(p.explodeOffset, [0, 0, 0]) : undefined,
      labelAnchor: Array.isArray(p.labelAnchor) ? toVec3(p.labelAnchor, [0, 0, 0]) : undefined,
      visibleByDefault: true,
      subMeshes,
    });
  }

  if (!titleAr || parts.length < 2) {
    return {
      valid: false,
      visualizable: false,
      rejectionReasonAr:
        'تعذر بناء نموذج ثلاثي الأبعاد مكتمل بمكونات كافية لهذا الطلب. يرجى توضيح اسم المجسم العلمي ومكوناته الرئيسية.',
    };
  }

  return {
    valid: true,
    visualizable: true,
    titleAr,
    titleEn,
    descriptionAr: descriptionAr || `نموذج تعليمي ثلاثي الأبعاد تفاعلي يوضح تركيب ${titleAr} ومكوناته.`,
    scientificSummaryAr:
      scientificSummaryAr || `يستعرض هذا النموذج التركيب البنيوي الدقيق لـ ${titleAr}.`,
    scientificCategory,
    modelType,
    keywords: keywords.length > 0 ? keywords : tokenizeSearchText(titleAr),
    blueprint: {
      titleAr,
      titleEn,
      parts,
    },
  };
}

// ---------------------------------------------------------------------------
// Curated Public 3D Educational Library Models (Compiled to Genuine .glb)
// ---------------------------------------------------------------------------

export interface Curated3dModelSeed {
  slug: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  scientificSummaryAr: string;
  scientificCategory: ScientificCategory;
  modelType: Model3dType;
  keywords: string[];
  blueprint: GlbModelBlueprint;
}

export const CURATED_3D_MODELS: Curated3dModelSeed[] = [
  {
    slug: 'curated-plant-cell-3d',
    titleAr: 'الخلية النباتية',
    titleEn: 'Plant Cell',
    descriptionAr:
      'نموذج ثلاثي الأبعاد تفاعلي للخلية النباتية يُظهر الجدار الخلوي والغشاء البلازمي والفجوة العصارية المركزية والنواة والبلاستيدات الخضراء والميتوكوندريا.',
    scientificSummaryAr:
      'تتميز الخلية النباتية بوجود الجدار الخلوي السليولوزي والبلاستيدات الخضراء المسؤولة عن البناء الضوئي والفجوة المركزية الكبيرة التي تحفظ امتلاء الخلية.',
    scientificCategory: 'biology',
    modelType: 'cell',
    keywords: ['خلية نباتية', 'البناء الضوئي', 'البلاستيدات الخضراء', 'الجدار الخلوي', 'النواة', 'الفجوة العصارية', 'أحياء', 'الخلايا'],
    blueprint: {
      titleAr: 'الخلية النباتية',
      titleEn: 'Plant Cell',
      parts: [
        {
          id: 'cell_wall',
          nodeName: 'CellWall',
          labelAr: 'الجدار الخلوي',
          labelEn: 'Cell Wall',
          summaryAr: 'طبقة خارجية صلبة مكوّنة من السليولوز تحيط بالخلية النباتية وتمنحها شكلاً هندسياً ثابتاً وحماية ميكانيكية.',
          functionAr: 'الحماية والدعم الهيكلي والحفاظ على شكل الخلية النباتية.',
          factAr: 'لا يوجد الجدار الخلوي في الخلايا الحيوانية، وهو ما يمنح النباتات صلابتها.',
          colorHex: '#15803d',
          explodeOffset: [0, -0.55, 0],
          labelAnchor: [2.1, 0.35, 0],
          subMeshes: [
            { shape: 'box', position: [0, -0.62, 0], size: [4.2, 0.24, 3.0], colorHex: '#15803d', roughness: 0.65 },
            { shape: 'box', position: [0, 0.05, -1.42], size: [4.2, 1.32, 0.2], colorHex: '#166534', roughness: 0.65 },
            { shape: 'box', position: [-2.02, 0.05, 0], size: [0.2, 1.32, 2.84], colorHex: '#15803d', roughness: 0.65 },
            { shape: 'box', position: [2.02, 0.05, 0], size: [0.2, 1.32, 2.84], colorHex: '#15803d', roughness: 0.65 },
            { shape: 'box', position: [0, -0.25, 1.42], size: [4.2, 0.72, 0.18], colorHex: '#16a34a', opacity: 0.55, roughness: 0.5 },
          ],
        },
        {
          id: 'plasma_membrane',
          nodeName: 'PlasmaMembrane',
          labelAr: 'الغشاء البلازمي والسيتوبلازم',
          labelEn: 'Plasma Membrane & Cytoplasm',
          summaryAr: 'غشاء رقيق شبه منفذ يبطن الجدار الخلوي ويحيط بالسيتوبلازم الهلامي الذي تسبح فيه جميع العضيات.',
          functionAr: 'تنظيم دخول وخروج الماء والأملاح والمواد الغذائية عبر الخلية.',
          factAr: 'يتكون الغشاء البلازمي من طبقة مزدوجة من الدهون المفسفرة.',
          colorHex: '#bef264',
          explodeOffset: [0, -0.25, 0],
          labelAnchor: [-1.75, 0.35, 1.15],
          subMeshes: [
            { shape: 'box', position: [0, -0.45, 0], size: [3.8, 0.18, 2.6], colorHex: '#bef264', opacity: 0.75, roughness: 0.35 },
          ],
        },
        {
          id: 'central_vacuole',
          nodeName: 'CentralVacuole',
          labelAr: 'الفجوة العصارية المركزية',
          labelEn: 'Central Vacuole',
          summaryAr: 'كيس مائي ضخم يشغل النسبة الأكبر من حجم الخلية النباتية الناضجة ويخزن الماء والأملاح والعصارة الخلوية.',
          functionAr: 'تخزين الماء والغذاء وتوليد ضغط الامتلاء الذي يبقي السيقان والأوراق منتصبة.',
          factAr: 'قد تشغل الفجوة المركزية حتى 80% من حجم الخلية النباتية.',
          colorHex: '#38bdf8',
          explodeOffset: [-0.7, 0.55, 0],
          labelAnchor: [-0.65, 0.65, 0],
          subMeshes: [
            { shape: 'ellipsoid', position: [-0.62, 0.15, -0.05], size: [1.05, 0.55, 0.85], colorHex: '#38bdf8', opacity: 0.72, roughness: 0.18, metalness: 0.05 },
          ],
        },
        {
          id: 'nucleus',
          nodeName: 'Nucleus',
          labelAr: 'النواة والنوية',
          labelEn: 'Nucleus & Nucleolus',
          summaryAr: 'مركز التحكم والقيادة في الخلية، تحفظ المادة الوراثية (DNA) وتوجه انقسام الخلية وإنتاج البروتينات.',
          functionAr: 'تنظيم العمليات الحيوية ونقل الصفات الوراثية.',
          factAr: 'تحتوي النوية داخل النواة على مركز تصنيع الريبوسومات.',
          colorHex: '#7c3aed',
          explodeOffset: [0.85, 0.65, -0.25],
          labelAnchor: [1.05, 0.78, -0.2],
          subMeshes: [
            { shape: 'sphere', position: [1.05, 0.22, -0.25], size: [0.56, 0.56, 0.56], colorHex: '#7c3aed', opacity: 0.85, roughness: 0.32 },
            { shape: 'sphere', position: [1.05, 0.22, -0.25], size: [0.24, 0.24, 0.24], colorHex: '#4c1d95', emissiveHex: '#a78bfa', emissiveIntensity: 0.35, roughness: 0.25 },
          ],
        },
        {
          id: 'chloroplasts',
          nodeName: 'Chloroplasts',
          labelAr: 'البلاستيدات الخضراء',
          labelEn: 'Chloroplasts',
          summaryAr: 'عضيات تحتوي على صبغة الكلوروفيل الخضراء لتحويل الطاقة الضوئية والماء وثاني أكسيد الكربون إلى غذاء (جلوكوز) وأكسجين.',
          functionAr: 'تنفيذ عملية البناء الضوئي لإنتاج غذاء النبات.',
          factAr: 'تحتوي البلاستيدات الخضراء على أقراص ثايلاكويد مرتبة في مجموعات تسمى الغرانا.',
          colorHex: '#10b981',
          explodeOffset: [0.5, 0.85, 0.7],
          labelAnchor: [0.9, 0.45, 0.85],
          subMeshes: [
            { shape: 'capsule', position: [0.95, 0.05, 0.82], rotation: [0, 0.4, Math.PI / 2], size: [0.18, 0.36, 0.18], colorHex: '#10b981', roughness: 0.3 },
            { shape: 'capsule', position: [-1.45, 0.12, 0.75], rotation: [0.2, -0.5, Math.PI / 2], size: [0.18, 0.34, 0.18], colorHex: '#059669', roughness: 0.3 },
            { shape: 'capsule', position: [0.25, 0.08, -0.95], rotation: [0, 0.9, Math.PI / 2], size: [0.17, 0.34, 0.17], colorHex: '#10b981', roughness: 0.3 },
            { shape: 'capsule', position: [1.48, 0.14, 0.42], rotation: [0.1, -0.3, Math.PI / 2], size: [0.16, 0.32, 0.16], colorHex: '#059669', roughness: 0.3 },
          ],
        },
        {
          id: 'mitochondria',
          nodeName: 'Mitochondria',
          labelAr: 'الميتوكوندريا',
          labelEn: 'Mitochondria',
          summaryAr: 'محطات توليد الطاقة في الخلية التي تحرر الطاقة الكيميائية (ATP) عبر عملية التنفس الخلوي.',
          functionAr: 'تحويل السكريات إلى طاقة قابلة للاستخدام الحيوي.',
          factAr: 'للميتوكوندريا غشاء داخلي مثني يسمى الأعراف لزيادة مساحة إنتاج الطاقة.',
          colorHex: '#f97316',
          explodeOffset: [-0.55, 0.75, 0.6],
          labelAnchor: [-0.35, 0.32, 0.95],
          subMeshes: [
            { shape: 'capsule', position: [-0.32, 0.02, 0.92], rotation: [0.1, 0.6, Math.PI / 2], size: [0.14, 0.3, 0.14], colorHex: '#f97316', roughness: 0.35 },
            { shape: 'capsule', position: [1.38, -0.04, -0.88], rotation: [-0.15, -0.7, Math.PI / 2], size: [0.13, 0.28, 0.13], colorHex: '#ea580c', roughness: 0.35 },
          ],
        },
        {
          id: 'golgi_er',
          nodeName: 'GolgiApparatus',
          labelAr: 'جهاز جولجي والشبكة الإندوبلازمية',
          labelEn: 'Golgi Apparatus & ER',
          summaryAr: 'شبكة أغشية وأكياس مفلطحة تعدّل البروتينات والدهون وتغلفها لتوزيعها داخل الخلية وخارجها.',
          functionAr: 'تعديل ونقل وتغليف البروتينات والمواد الخلوية.',
          factAr: 'يعمل جهاز جولجي كمركز بريد وتوزيع داخل الخلية.',
          colorHex: '#eab308',
          explodeOffset: [0.25, 0.7, -0.6],
          labelAnchor: [0.42, 0.42, 0.22],
          subMeshes: [
            { shape: 'torus', position: [0.42, 0.06, 0.2], rotation: [Math.PI / 2, 0.2, 0], size: [0.28, 0.055, 0.28], colorHex: '#eab308', roughness: 0.4 },
            { shape: 'torus', position: [0.42, 0.18, 0.2], rotation: [Math.PI / 2, 0.2, 0], size: [0.22, 0.048, 0.22], colorHex: '#f59e0b', roughness: 0.4 },
            { shape: 'torus', position: [0.42, -0.06, 0.2], rotation: [Math.PI / 2, 0.2, 0], size: [0.24, 0.05, 0.24], colorHex: '#d97706', roughness: 0.4 },
          ],
        },
      ],
    },
  },
  {
    slug: 'curated-human-heart-3d',
    titleAr: 'القلب البشري',
    titleEn: 'Human Heart',
    descriptionAr:
      'نموذج تشريحي ثلاثي الأبعاد للقلب البشري يبرز الحجرات الأربع (الأذينان والبطينان) والشريان الأبهر والوريد الأجوف والشريان الرئوي.',
    scientificSummaryAr:
      'يعمل القلب كمضخة عضلية مزدوجة تدفع الدم غير المؤكسج إلى الرئتين عبر البطين الأيمن، وتضخ الدم المؤكسج إلى سائر أنحاء الجسم عبر البطين الأيسر والشريان الأبهر.',
    scientificCategory: 'biology',
    modelType: 'organ',
    keywords: ['القلب', 'الجهاز الدوري', 'الدم', 'الشريان الأبهر', 'البطين', 'الأذين', 'الأوعية الدموية', 'أحياء', 'جسم الإنسان'],
    blueprint: {
      titleAr: 'القلب البشري',
      titleEn: 'Human Heart',
      parts: [
        {
          id: 'left_ventricle',
          nodeName: 'LeftVentricle',
          labelAr: 'البطين الأيسر',
          labelEn: 'Left Ventricle',
          summaryAr: 'أقوى حجرات القلب وأسمكها جداراً؛ يضخ الدم الغني بالأكسجين عبر الشريان الأبهر إلى جميع أعضاء الجسم.',
          functionAr: 'ضخ الدم المؤكسج في الدورة الدموية الكبرى.',
          factAr: 'جدار البطين الأيسر أسمك بثلاث مرات تقريباً من البطين الأيمن.',
          colorHex: '#dc2626',
          explodeOffset: [0.55, -0.35, 0.15],
          labelAnchor: [0.6, -0.45, 0.25],
          subMeshes: [
            { shape: 'ellipsoid', position: [0.42, -0.42, 0.08], rotation: [0, 0, -0.22], size: [0.68, 0.92, 0.62], colorHex: '#dc2626', roughness: 0.36 },
          ],
        },
        {
          id: 'right_ventricle',
          nodeName: 'RightVentricle',
          labelAr: 'البطين الأيمن',
          labelEn: 'Right Ventricle',
          summaryAr: 'يستقبل الدم قليل الأكسجين من الأذين الأيمن ويضخه عبر الشريان الرئوي إلى الرئتين للتنقية والأكسجة.',
          functionAr: 'ضخ الدم غير المؤكسج نحو الرئتين (الدورة الدموية الصغرى).',
          colorHex: '#b91c1c',
          explodeOffset: [-0.55, -0.3, 0.25],
          labelAnchor: [-0.55, -0.35, 0.3],
          subMeshes: [
            { shape: 'ellipsoid', position: [-0.36, -0.36, 0.18], rotation: [0, 0, 0.25], size: [0.6, 0.82, 0.56], colorHex: '#b91c1c', roughness: 0.38 },
          ],
        },
        {
          id: 'left_atrium',
          nodeName: 'LeftAtrium',
          labelAr: 'الأذين الأيسر',
          labelEn: 'Left Atrium',
          summaryAr: 'الحجرة العلوية اليسرى التي تستقبل الدم المؤكسج العائد من الرئتين عبر الأوردة الرئوية.',
          functionAr: 'تجميع الدم المؤكسج ودفعه نحو البطين الأيسر.',
          colorHex: '#ef4444',
          explodeOffset: [0.65, 0.4, -0.15],
          labelAnchor: [0.72, 0.55, -0.1],
          subMeshes: [
            { shape: 'sphere', position: [0.54, 0.42, -0.1], size: [0.44, 0.44, 0.44], colorHex: '#ef4444', roughness: 0.36 },
          ],
        },
        {
          id: 'right_atrium',
          nodeName: 'RightAtrium',
          labelAr: 'الأذين الأيمن',
          labelEn: 'Right Atrium',
          summaryAr: 'يستقبل الدم العائد من جميع أنحاء الجسم عبر الوريدين الأجوفين العلوي والسفلي.',
          functionAr: 'استقبال الدم غير المؤكسج وتحويله إلى البطين الأيمن.',
          colorHex: '#991b1b',
          explodeOffset: [-0.65, 0.4, 0.05],
          labelAnchor: [-0.72, 0.48, 0.12],
          subMeshes: [
            { shape: 'sphere', position: [-0.56, 0.38, 0.08], size: [0.45, 0.45, 0.45], colorHex: '#991b1b', roughness: 0.4 },
          ],
        },
        {
          id: 'aorta',
          nodeName: 'Aorta',
          labelAr: 'الشريان الأبهر (الأورطي)',
          labelEn: 'Aorta',
          summaryAr: 'أكبر شريان في جسم الإنسان؛ ينطلق مقوساً من البطين الأيسر ليوزع الدم المؤكسج إلى كافة الشرايين.',
          functionAr: 'نقل الدم المؤكسج عالي الضغط إلى الدماغ والأطراف والأعضاء.',
          factAr: 'يتفرع من قوس الأبهر ثلاثة شرايين رئيسية تغذي الرأس والذراعين.',
          colorHex: '#f43f5e',
          explodeOffset: [0.15, 0.95, 0],
          labelAnchor: [0.1, 1.38, 0],
          subMeshes: [
            {
              shape: 'tube',
              points: [
                [0.12, 0.45, 0],
                [0.18, 1.15, 0],
                [-0.08, 1.48, -0.05],
                [-0.32, 1.12, -0.22],
                [-0.25, 0.1, -0.35],
              ],
              tubeRadius: 0.2,
              colorHex: '#f43f5e',
              roughness: 0.32,
            },
            { shape: 'cylinder', position: [0.15, 1.56, -0.02], size: [0.075, 0.38, 0.075], colorHex: '#f43f5e', roughness: 0.32 },
            { shape: 'cylinder', position: [-0.04, 1.62, -0.05], size: [0.07, 0.36, 0.07], colorHex: '#f43f5e', roughness: 0.32 },
            { shape: 'cylinder', position: [-0.22, 1.54, -0.1], size: [0.07, 0.34, 0.07], colorHex: '#f43f5e', roughness: 0.32 },
          ],
        },
        {
          id: 'vena_cava',
          nodeName: 'SuperiorVenaCava',
          labelAr: 'الوريد الأجوف العلوي',
          labelEn: 'Superior Vena Cava',
          summaryAr: 'وريد رئيسي كبير يعيد الدم غير المؤكسج من الرأس والذراعين والجزء العلوي من الجسم إلى الأذين الأيمن.',
          functionAr: 'إعادة الدم الوريدي إلى الجانب الأيمن من القلب.',
          colorHex: '#2563eb',
          explodeOffset: [-0.85, 0.75, 0],
          labelAnchor: [-0.72, 1.18, 0.08],
          subMeshes: [
            { shape: 'cylinder', position: [-0.66, 0.98, 0.08], size: [0.18, 1.05, 0.18], colorHex: '#2563eb', roughness: 0.36 },
          ],
        },
        {
          id: 'pulmonary_artery',
          nodeName: 'PulmonaryArtery',
          labelAr: 'الشريان الرئوي',
          labelEn: 'Pulmonary Artery',
          summaryAr: 'ينقل الدم غير المؤكسج من البطين الأيمن ويتفرع إلى الرئتين اليمنى واليسرى.',
          functionAr: 'نقل الدم إلى الرئتين للتخلص من ثاني أكسيد الكربون وامتصاص الأكسجين.',
          colorHex: '#3b82f6',
          explodeOffset: [0, 0.6, 0.65],
          labelAnchor: [0.05, 0.85, 0.55],
          subMeshes: [
            {
              shape: 'tube',
              points: [
                [-0.18, 0.25, 0.36],
                [-0.08, 0.82, 0.36],
                [0.58, 0.92, 0.22],
              ],
              tubeRadius: 0.15,
              colorHex: '#3b82f6',
              roughness: 0.34,
            },
            {
              shape: 'tube',
              points: [
                [-0.08, 0.82, 0.36],
                [-0.65, 0.88, 0.28],
              ],
              tubeRadius: 0.14,
              colorHex: '#3b82f6',
              roughness: 0.34,
            },
          ],
        },
      ],
    },
  },
  {
    slug: 'curated-atom-model-3d',
    titleAr: 'بنية الذرة (نموذج بور)',
    titleEn: 'Bohr Atom Model',
    descriptionAr:
      'نموذج ثلاثي الأبعاد للذرة يوضح النواة المكونة من البروتونات الموجبة والنيوترونات المتعادلة، ومستويات الطاقة التي تدور فيها الإلكترونات السالبة.',
    scientificSummaryAr:
      'تتركز كتلة الذرة في النواة المركزية الموجبة، بينما تتحرك الإلكترونات السالبة في مدارات ومستويات طاقة محددة تحدد السلوك الكيميائي للعنصر.',
    scientificCategory: 'chemistry',
    modelType: 'atom',
    keywords: ['الذرة', 'البروتونات', 'النيوترونات', 'الإلكترونات', 'نموذج بور', 'مستويات الطاقة', 'كيمياء', 'العناصر'],
    blueprint: {
      titleAr: 'بنية الذرة',
      titleEn: 'Atom Model',
      parts: [
        {
          id: 'protons',
          nodeName: 'Protons',
          labelAr: 'البروتونات الموجبة (+)',
          labelEn: 'Protons',
          summaryAr: 'جسيمات دون ذرية موجبة الشحنة داخل النواة يحدد عددها العدد الذري وهوية العنصر الكيميائي.',
          functionAr: 'تحديد نوع العنصر في الجدول الدوري وشحنة النواة الموجبة.',
          factAr: 'ذرة الكربون تحتوي دائماً على 6 بروتونات في نواتها.',
          colorHex: '#ef4444',
          explodeOffset: [0, 0.2, 0.35],
          labelAnchor: [0.35, 0.32, 0.25],
          subMeshes: [
            { shape: 'sphere', position: [0.18, 0.12, 0.1], size: [0.22, 0.22, 0.22], colorHex: '#ef4444', roughness: 0.25, metalness: 0.15 },
            { shape: 'sphere', position: [-0.18, -0.1, 0.15], size: [0.22, 0.22, 0.22], colorHex: '#dc2626', roughness: 0.25, metalness: 0.15 },
            { shape: 'sphere', position: [0.02, -0.18, -0.16], size: [0.22, 0.22, 0.22], colorHex: '#ef4444', roughness: 0.25, metalness: 0.15 },
            { shape: 'sphere', position: [-0.12, 0.19, -0.12], size: [0.22, 0.22, 0.22], colorHex: '#dc2626', roughness: 0.25, metalness: 0.15 },
          ],
        },
        {
          id: 'neutrons',
          nodeName: 'Neutrons',
          labelAr: 'النيوترونات المتعادلة (0)',
          labelEn: 'Neutrons',
          summaryAr: 'جسيمات متعادلة الشحنة داخل النواة تسهم في استقرارها عبر القوة النووية القوية ومنع تنافر البروتونات.',
          functionAr: 'تثبيت النواة وزيادة كتلتها الذرية.',
          colorHex: '#64748b',
          explodeOffset: [0, -0.2, -0.35],
          labelAnchor: [-0.35, -0.22, -0.2],
          subMeshes: [
            { shape: 'sphere', position: [-0.16, 0.08, 0.18], size: [0.22, 0.22, 0.22], colorHex: '#94a3b8', roughness: 0.35, metalness: 0.25 },
            { shape: 'sphere', position: [0.16, -0.14, 0.12], size: [0.22, 0.22, 0.22], colorHex: '#64748b', roughness: 0.35, metalness: 0.25 },
            { shape: 'sphere', position: [0.14, 0.14, -0.18], size: [0.22, 0.22, 0.22], colorHex: '#94a3b8', roughness: 0.35, metalness: 0.25 },
            { shape: 'sphere', position: [-0.08, -0.15, -0.15], size: [0.22, 0.22, 0.22], colorHex: '#64748b', roughness: 0.35, metalness: 0.25 },
          ],
        },
        {
          id: 'shell_k',
          nodeName: 'InnerShellK',
          labelAr: 'مستوى الطاقة الأول (K)',
          labelEn: 'K-Shell Orbital',
          summaryAr: 'أقرب المدارات إلى النواة ويتسع لـ 2 إلكترون كحد أقصى.',
          functionAr: 'حمل الإلكترونات الداخلية الأعلى ارتباطاً بالنواة.',
          colorHex: '#0ea5e9',
          explodeOffset: [0, 0.45, 0],
          labelAnchor: [1.15, 0.2, 0],
          subMeshes: [
            { shape: 'torus', position: [0, 0, 0], rotation: [Math.PI / 3, 0.25, 0], size: [1.15, 0.025, 1.15], colorHex: '#38bdf8', roughness: 0.2, metalness: 0.4 },
            { shape: 'sphere', position: [1.12, 0.2, 0.12], size: [0.12, 0.12, 0.12], colorHex: '#0284c7', emissiveHex: '#38bdf8', emissiveIntensity: 0.55 },
            { shape: 'sphere', position: [-1.12, -0.2, -0.12], size: [0.12, 0.12, 0.12], colorHex: '#0284c7', emissiveHex: '#38bdf8', emissiveIntensity: 0.55 },
          ],
        },
        {
          id: 'shell_l',
          nodeName: 'OuterShellL',
          labelAr: 'مستوى الطاقة الثاني وإلكترونات التكافؤ (L)',
          labelEn: 'L-Shell Valence Electrons',
          summaryAr: 'مستوى الطاقة الخارجي الذي يحتوي على إلكترونات التكافؤ المسؤولة عن تكوين الروابط الكيميائية.',
          functionAr: 'المشاركة في التفاعلات الكيميائية وتكوين الروابط الأيونية والتساهمية.',
          factAr: 'تميل الذرات إلى امتلاك 8 إلكترونات في مدارها الخارجي لتحقيق الاستقرار.',
          colorHex: '#14b8a6',
          explodeOffset: [0, -0.45, 0],
          labelAnchor: [0, 1.65, 0.75],
          subMeshes: [
            { shape: 'torus', position: [0, 0, 0], rotation: [-Math.PI / 4, 0.65, 0.2], size: [1.85, 0.028, 1.85], colorHex: '#2dd4bf', roughness: 0.2, metalness: 0.4 },
            { shape: 'torus', position: [0, 0, 0], rotation: [Math.PI / 2.2, -0.55, 0.3], size: [1.85, 0.028, 1.85], colorHex: '#14b8a6', roughness: 0.2, metalness: 0.4 },
            { shape: 'sphere', position: [0, 1.32, 1.28], size: [0.13, 0.13, 0.13], colorHex: '#0d9488', emissiveHex: '#5eead4', emissiveIntensity: 0.6 },
            { shape: 'sphere', position: [0, -1.32, -1.28], size: [0.13, 0.13, 0.13], colorHex: '#0d9488', emissiveHex: '#5eead4', emissiveIntensity: 0.6 },
            { shape: 'sphere', position: [-1.52, 0.92, -0.45], size: [0.13, 0.13, 0.13], colorHex: '#0d9488', emissiveHex: '#5eead4', emissiveIntensity: 0.6 },
            { shape: 'sphere', position: [1.52, -0.92, 0.45], size: [0.13, 0.13, 0.13], colorHex: '#0d9488', emissiveHex: '#5eead4', emissiveIntensity: 0.6 },
          ],
        },
      ],
    },
  },
  {
    slug: 'curated-water-molecule-3d',
    titleAr: 'جزيء الماء والروابط التساهمية (H₂O)',
    titleEn: 'Water Molecule H2O',
    descriptionAr:
      'نموذج ثلاثي الأبعاد لجزيء الماء يوضح ذرة الأكسجين المركزية وذرتي الهيدروجين بزاوية رابطة دقيقة (104.5°) وزوجي الإلكترونات غير الرابطين.',
    scientificSummaryAr:
      'يرتبط الأكسجين مع ذرتي الهيدروجين برابطتين تساهميتين قطبيتين، ويدفع زوجا الإلكترونات غير الرابطين الرابطتين لتشكيل زاوية 104.5° تمنح الماء قطبيته الفريدة.',
    scientificCategory: 'chemistry',
    modelType: 'molecule',
    keywords: ['جزيء الماء', 'الروابط التساهمية', 'H2O', 'الأكسجين', 'الهيدروجين', 'القطبية', 'كيمياء', 'الجزيئات'],
    blueprint: {
      titleAr: 'جزيء الماء',
      titleEn: 'Water Molecule H2O',
      parts: [
        {
          id: 'oxygen_atom',
          nodeName: 'OxygenAtom',
          labelAr: 'ذرة الأكسجين (O)',
          labelEn: 'Oxygen Atom',
          summaryAr: 'ذرة مركزية ذات سالبية كهربائية عالية تجذب إلكترونات الرابطة نحوها، فتكتسب شحنة جزئية سالبة (δ-).',
          functionAr: 'الربط التساهمي مع ذرتي الهيدروجين وتكوين القطبية الجزيئية.',
          colorHex: '#ef4444',
          explodeOffset: [0, 0.4, 0],
          labelAnchor: [0, 0.78, 0],
          subMeshes: [
            { shape: 'sphere', position: [0, 0.32, 0], size: [0.68, 0.68, 0.68], colorHex: '#ef4444', roughness: 0.22, metalness: 0.12 },
          ],
        },
        {
          id: 'hydrogen_atoms',
          nodeName: 'HydrogenAtoms',
          labelAr: 'ذرتا الهيدروجين (H)',
          labelEn: 'Hydrogen Atoms',
          summaryAr: 'ذرتان خفيفتان ترتبطان بالأكسجين وتكتسب كل منهما شحنة جزئية موجبة (δ+)، مما يمكّن الماء من تكوين روابط هيدروجينية.',
          functionAr: 'إكمال التركيب الجزيئي للماء وتكوين الروابط الهيدروجينية بين الجزيئات.',
          factAr: 'الزاوية بين ذرتي الهيدروجين في جزيء الماء تساوي 104.5 درجة.',
          colorHex: '#e2e8f0',
          explodeOffset: [0, -0.65, 0],
          labelAnchor: [1.18, -0.58, 0],
          subMeshes: [
            { shape: 'sphere', position: [-1.05, -0.48, 0], size: [0.42, 0.42, 0.42], colorHex: '#f1f5f9', roughness: 0.25, metalness: 0.08 },
            { shape: 'sphere', position: [1.05, -0.48, 0], size: [0.42, 0.42, 0.42], colorHex: '#f1f5f9', roughness: 0.25, metalness: 0.08 },
          ],
        },
        {
          id: 'covalent_bonds',
          nodeName: 'CovalentBonds',
          labelAr: 'الروابط التساهمية القطبية',
          labelEn: 'Polar Covalent Bonds',
          summaryAr: 'رابطتان تتشارك فيهما ذرة الأكسجين وكل ذرة هيدروجين بزوج من الإلكترونات.',
          functionAr: 'تثبيت ذرات الجزيء بقوة مع توزيع غير متماثل للشحنة.',
          colorHex: '#0ea5e9',
          explodeOffset: [0, -0.25, 0.45],
          labelAnchor: [-0.55, -0.1, 0.25],
          subMeshes: [
            { shape: 'cylinder', position: [-0.52, -0.08, 0], rotation: [0, 0, -0.92], size: [0.11, 1.15, 0.11], colorHex: '#38bdf8', roughness: 0.3, metalness: 0.25 },
            { shape: 'cylinder', position: [0.52, -0.08, 0], rotation: [0, 0, 0.92], size: [0.11, 1.15, 0.11], colorHex: '#38bdf8', roughness: 0.3, metalness: 0.25 },
          ],
        },
        {
          id: 'lone_pairs',
          nodeName: 'LoneElectronPairs',
          labelAr: 'أزواج الإلكترونات غير الرابطة',
          labelEn: 'Lone Electron Pairs',
          summaryAr: 'زوجان من الإلكترونات الحرة فوق ذرة الأكسجين يتنافران مع الروابط التساهمية فيعطيان الجزيء شكله المنحني.',
          functionAr: 'تحديد الشكل الفراغي المنحني لجزيء الماء.',
          colorHex: '#f59e0b',
          explodeOffset: [0, 0.85, 0],
          labelAnchor: [0, 1.15, 0.55],
          subMeshes: [
            { shape: 'ellipsoid', position: [0, 0.88, 0.58], rotation: [0.65, 0, 0], size: [0.24, 0.38, 0.24], colorHex: '#fbbf24', opacity: 0.62, roughness: 0.2 },
            { shape: 'ellipsoid', position: [0, 0.88, -0.58], rotation: [-0.65, 0, 0], size: [0.24, 0.38, 0.24], colorHex: '#fbbf24', opacity: 0.62, roughness: 0.2 },
            { shape: 'sphere', position: [-0.08, 0.98, 0.68], size: [0.07, 0.07, 0.07], colorHex: '#f59e0b', emissiveHex: '#fde68a', emissiveIntensity: 0.65 },
            { shape: 'sphere', position: [0.08, 0.98, 0.68], size: [0.07, 0.07, 0.07], colorHex: '#f59e0b', emissiveHex: '#fde68a', emissiveIntensity: 0.65 },
          ],
        },
      ],
    },
  },
  {
    slug: 'curated-electric-circuit-3d',
    titleAr: 'الدائرة الكهربائية البسيطة',
    titleEn: 'Simple Electric Circuit',
    descriptionAr:
      'نموذج ثلاثي الأبعاد لدائرة كهربائية مغلقة يضم البطارية (مصدر الجهد) والمفتاح الكهربائي والمصباح والمقاومة وأسلاك التوصيل النحاسية.',
    scientificSummaryAr:
      'يسري التيار الكهربائي في الدائرة المغلقة عند غلق المفتاح الكهربائي، فتتحول الطاقة الكيميائية في البطارية إلى طاقة كهربائية ثم إلى ضوء وحرارة في المصباح.',
    scientificCategory: 'physics',
    modelType: 'circuit',
    keywords: ['الدائرة الكهربائية', 'التيار الكهربائي', 'البطارية', 'المصباح', 'المفتاح الكهربائي', 'المقاومة', 'فيزياء', 'الكهرباء'],
    blueprint: {
      titleAr: 'الدائرة الكهربائية البسيطة',
      titleEn: 'Electric Circuit',
      parts: [
        {
          id: 'circuit_board',
          nodeName: 'InsulatingBase',
          labelAr: 'لوح القاعدة العازل',
          labelEn: 'Insulating Board',
          summaryAr: 'قاعدة خشبية أو بلاستيكية عازلة للكهرباء تثبّت عليها عناصر الدائرة بأمان.',
          functionAr: 'تثبيت المكونات ومنع تسرب التيار الكهربائي.',
          colorHex: '#334155',
          explodeOffset: [0, -0.55, 0],
          labelAnchor: [0, -0.32, 1.5],
          subMeshes: [
            { shape: 'box', position: [0, -0.22, 0], size: [4.6, 0.22, 3.1], colorHex: '#334155', roughness: 0.72 },
          ],
        },
        {
          id: 'battery',
          nodeName: 'BatterySource',
          labelAr: 'البطارية (مصدر الجهد)',
          labelEn: 'Battery',
          summaryAr: 'مصدر فرق الجهد الكهربائي الذي يدفع الشحنات الكهربائية للحركة عبر الدائرة من القطب السالب إلى الموجب.',
          functionAr: 'تزويد الدائرة بالطاقة الكهربائية المستمرة (DC).',
          factAr: 'الرمز العلمي للبطارية يتكون من خط طويل (موجب) وخط قصير سميك (سالب).',
          colorHex: '#f59e0b',
          explodeOffset: [-0.75, 0.5, 0],
          labelAnchor: [-1.55, 0.72, 0],
          subMeshes: [
            { shape: 'cylinder', position: [-1.55, 0.35, 0], rotation: [Math.PI / 2, 0, 0], size: [0.38, 1.25, 0.38], colorHex: '#1e293b', roughness: 0.35, metalness: 0.3 },
            { shape: 'cylinder', position: [-1.55, 0.35, 0.5], rotation: [Math.PI / 2, 0, 0], size: [0.385, 0.32, 0.385], colorHex: '#f59e0b', roughness: 0.28, metalness: 0.45 },
            { shape: 'cylinder', position: [-1.55, 0.35, 0.7], rotation: [Math.PI / 2, 0, 0], size: [0.14, 0.14, 0.14], colorHex: '#cbd5e1', roughness: 0.2, metalness: 0.85 },
          ],
        },
        {
          id: 'light_bulb',
          nodeName: 'IncandescentBulb',
          labelAr: 'المصباح الكهربائي',
          labelEn: 'Light Bulb',
          summaryAr: 'حمل كهربائي يحول الطاقة الكهربائية المارة عبر فتيله إلى طاقة ضوئية وحرارية.',
          functionAr: 'إظهار سريان التيار الكهربائي وتحويله إلى إضاءة.',
          colorHex: '#fde047',
          explodeOffset: [0.75, 0.65, 0],
          labelAnchor: [1.55, 1.15, 0],
          subMeshes: [
            { shape: 'cylinder', position: [1.55, 0.14, 0], size: [0.34, 0.46, 0.34], colorHex: '#94a3b8', roughness: 0.25, metalness: 0.8 },
            { shape: 'sphere', position: [1.55, 0.72, 0], size: [0.44, 0.44, 0.44], colorHex: '#fef08a', opacity: 0.72, emissiveHex: '#facc15', emissiveIntensity: 0.55, roughness: 0.12 },
            { shape: 'torus', position: [1.55, 0.68, 0], rotation: [0, 0, 0], size: [0.14, 0.03, 0.14], colorHex: '#f97316', emissiveHex: '#fb923c', emissiveIntensity: 0.85 },
          ],
        },
        {
          id: 'switch',
          nodeName: 'ToggleSwitch',
          labelAr: 'المفتاح الكهربائي',
          labelEn: 'Switch',
          summaryAr: 'أداة للتحكم بفتح الدائرة (إيقاف التيار) أو إغلاقها (السماح بمرور التيار).',
          functionAr: 'تشغيل وإيقاف الدائرة الكهربائية بأمان.',
          colorHex: '#0ea5e9',
          explodeOffset: [0, 0.6, 0.65],
          labelAnchor: [0, 0.55, 1.0],
          subMeshes: [
            { shape: 'box', position: [0, 0.04, 0.96], size: [0.95, 0.26, 0.45], colorHex: '#0284c7', roughness: 0.4 },
            { shape: 'box', position: [0.08, 0.26, 0.96], rotation: [0, 0, -0.28], size: [0.68, 0.08, 0.14], colorHex: '#e2e8f0', roughness: 0.22, metalness: 0.85 },
          ],
        },
        {
          id: 'resistor',
          nodeName: 'Resistor',
          labelAr: 'المقاومة الكهربائية',
          labelEn: 'Resistor',
          summaryAr: 'عنصر يحد من شدة التيار الكهربائي المار في الدائرة لحماية المصباح والمكونات الحساسة.',
          functionAr: 'التحكم في شدة التيار وتطبيق قانون أوم (V = I × R).',
          colorHex: '#d97706',
          explodeOffset: [0, 0.6, -0.65],
          labelAnchor: [0, 0.42, -0.96],
          subMeshes: [
            { shape: 'cylinder', position: [0, 0.18, -0.96], rotation: [0, 0, Math.PI / 2], size: [0.16, 0.85, 0.16], colorHex: '#fde68a', roughness: 0.45 },
            { shape: 'cylinder', position: [-0.2, 0.18, -0.96], rotation: [0, 0, Math.PI / 2], size: [0.17, 0.08, 0.17], colorHex: '#dc2626', roughness: 0.35 },
            { shape: 'cylinder', position: [0, 0.18, -0.96], rotation: [0, 0, Math.PI / 2], size: [0.17, 0.08, 0.17], colorHex: '#16a34a', roughness: 0.35 },
            { shape: 'cylinder', position: [0.2, 0.18, -0.96], rotation: [0, 0, Math.PI / 2], size: [0.17, 0.08, 0.17], colorHex: '#d97706', roughness: 0.35 },
          ],
        },
        {
          id: 'copper_wires',
          nodeName: 'CopperWires',
          labelAr: 'أسلاك التوصيل النحاسية',
          labelEn: 'Copper Wires',
          summaryAr: 'مسار موصل من النحاس يسمح بحركة الإلكترونات بحرية بين البطارية والمفتاح والمصباح والمقاومة.',
          functionAr: 'توصيل التيار الكهربائي وإكمال المسار المغلق للدائرة.',
          colorHex: '#b45309',
          explodeOffset: [0, 0.2, 0],
          labelAnchor: [-0.85, 0.25, 0.96],
          subMeshes: [
            { shape: 'cylinder', position: [-0.82, 0.1, 0.96], rotation: [0, 0, Math.PI / 2], size: [0.05, 1.45, 0.05], colorHex: '#dc2626', roughness: 0.35 },
            { shape: 'cylinder', position: [0.82, 0.1, 0.96], rotation: [0, 0, Math.PI / 2], size: [0.05, 1.45, 0.05], colorHex: '#dc2626', roughness: 0.35 },
            { shape: 'cylinder', position: [-0.82, 0.1, -0.96], rotation: [0, 0, Math.PI / 2], size: [0.05, 1.45, 0.05], colorHex: '#2563eb', roughness: 0.35 },
            { shape: 'cylinder', position: [0.82, 0.1, -0.96], rotation: [0, 0, Math.PI / 2], size: [0.05, 1.45, 0.05], colorHex: '#2563eb', roughness: 0.35 },
            { shape: 'cylinder', position: [-1.55, 0.1, 0.85], rotation: [Math.PI / 2, 0, 0], size: [0.05, 0.32, 0.05], colorHex: '#dc2626', roughness: 0.35 },
            { shape: 'cylinder', position: [-1.55, 0.1, -0.82], rotation: [Math.PI / 2, 0, 0], size: [0.05, 0.36, 0.05], colorHex: '#2563eb', roughness: 0.35 },
            { shape: 'cylinder', position: [1.55, 0.1, 0.56], rotation: [Math.PI / 2, 0, 0], size: [0.05, 0.86, 0.05], colorHex: '#dc2626', roughness: 0.35 },
            { shape: 'cylinder', position: [1.55, 0.1, -0.56], rotation: [Math.PI / 2, 0, 0], size: [0.05, 0.86, 0.05], colorHex: '#2563eb', roughness: 0.35 },
          ],
        },
      ],
    },
  },
  {
    slug: 'curated-geometry-solids-3d',
    titleAr: 'المجسمات الهندسية ثلاثية الأبعاد',
    titleEn: '3D Geometric Solids',
    descriptionAr:
      'مجموعة تعليمية تفاعلية للمجسمات الهندسية الأساسية: المكعب، الكرة، الأسطوانة، المخروط، الهرم الرباعي، والمنشور السداسي لمقارنة الأوجه والأحرف والحجوم.',
    scientificSummaryAr:
      'تُصنّف المجسمات ثلاثية الأبعاد وفق عدد الأوجه والأحرف والرؤوس، وتُحسب حجومها ومساحاتها السطحية بقوانين هندسية دقيقة.',
    scientificCategory: 'mathematics',
    modelType: 'geometry',
    keywords: ['المجسمات', 'الهندسة الفراغية', 'المكعب', 'الأسطوانة', 'المخروط', 'الكرة', 'الهرم', 'المنشور', 'رياضيات', 'الحجوم'],
    blueprint: {
      titleAr: 'المجسمات الهندسية',
      titleEn: '3D Geometric Solids',
      parts: [
        {
          id: 'cube',
          nodeName: 'CubeSolid',
          labelAr: 'المكعب',
          labelEn: 'Cube',
          summaryAr: 'مجسم منتظم له 6 أوجه مربعة متطابقة، و12 حرفاً متساوية، و8 رؤوس. الحجم = طول الضلع³.',
          functionAr: 'وحدة قياس أساسية للحجوم والمساحة السطحية (6 × ضلع²).',
          colorHex: '#0d9488',
          explodeOffset: [-0.45, 0.35, 0.3],
          labelAnchor: [-1.85, 0.72, 0.65],
          subMeshes: [
            { shape: 'box', position: [-1.85, 0, 0.65], size: [0.95, 0.95, 0.95], colorHex: '#0d9488', roughness: 0.32, metalness: 0.1 },
          ],
        },
        {
          id: 'sphere',
          nodeName: 'SphereSolid',
          labelAr: 'الكرة',
          labelEn: 'Sphere',
          summaryAr: 'مجسم دائري متماثل تماماً ليس له أوجه مستوية أو أحرف أو رؤوس. الحجم = (4/3) × π × نق³.',
          functionAr: 'أصغر مساحة سطحية ممكنة لحجم معين في الفراغ.',
          colorHex: '#2563eb',
          explodeOffset: [0, 0.45, 0.4],
          labelAnchor: [0, 0.78, 0.85],
          subMeshes: [
            { shape: 'sphere', position: [0, 0.05, 0.85], size: [0.58, 0.58, 0.58], colorHex: '#2563eb', roughness: 0.24, metalness: 0.15 },
          ],
        },
        {
          id: 'cylinder',
          nodeName: 'CylinderSolid',
          labelAr: 'الأسطوانة',
          labelEn: 'Cylinder',
          summaryAr: 'مجسم له قاعدتان دائريتان متطابقتان ومتوازيتان وسطح جانبي منحنٍ. الحجم = π × نق² × الارتفاع.',
          functionAr: 'تمثيل الأوعية والأنابيب وحساب سعتها الحجمية.',
          colorHex: '#f59e0b',
          explodeOffset: [0.45, 0.35, 0.3],
          labelAnchor: [1.85, 0.8, 0.65],
          subMeshes: [
            { shape: 'cylinder', position: [1.85, 0.08, 0.65], size: [0.48, 1.15, 0.48], colorHex: '#f59e0b', roughness: 0.3, metalness: 0.12 },
          ],
        },
        {
          id: 'cone',
          nodeName: 'ConeSolid',
          labelAr: 'المخروط',
          labelEn: 'Cone',
          summaryAr: 'مجسم له قاعدة دائرية واحدة ورأس واحد. حجم المخروط يساوي ثلث حجم الأسطوانة المشتركة معه في القاعدة والارتفاع.',
          functionAr: 'تطبيق قاعدة (1/3) × π × نق² × الارتفاع.',
          colorHex: '#ec4899',
          explodeOffset: [-0.45, 0.35, -0.45],
          labelAnchor: [-1.45, 0.85, -0.95],
          subMeshes: [
            { shape: 'cone', position: [-1.45, 0.1, -0.95], size: [0.56, 1.2, 0.56], colorHex: '#ec4899', roughness: 0.32, metalness: 0.08 },
          ],
        },
        {
          id: 'pyramid',
          nodeName: 'SquarePyramid',
          labelAr: 'الهرم الرباعي',
          labelEn: 'Square Pyramid',
          summaryAr: 'مجسم قاعدته مربعة وأوجهه الجانبية أربعة مثلثات تلتقي في رأس واحد. له 5 أوجه و8 أحرف و5 رؤوس.',
          functionAr: 'حساب الحجم = (1/3) × مساحة القاعدة × الارتفاع.',
          colorHex: '#8b5cf6',
          explodeOffset: [0, 0.45, -0.5],
          labelAnchor: [0, 0.85, -1.05],
          subMeshes: [
            { shape: 'prism', position: [0, 0.1, -1.05], rotation: [0, Math.PI / 4, 0], size: [0.68, 1.15, 4], colorHex: '#8b5cf6', roughness: 0.34 },
            { shape: 'cone', position: [0, 0.12, -1.05], rotation: [0, Math.PI / 4, 0], size: [0.68, 1.2, 4], colorHex: '#7c3aed', roughness: 0.34 },
          ],
        },
        {
          id: 'hex_prism',
          nodeName: 'HexagonalPrism',
          labelAr: 'المنشور السداسي',
          labelEn: 'Hexagonal Prism',
          summaryAr: 'منشور له قاعدتان سداسيتان منتظمتان و6 أوجه جانبية مستطيلة. الحجم = مساحة القاعدة السداسية × الارتفاع.',
          functionAr: 'دراسة التماثل السداسي وحساب المساحة الجانبية والكلية.',
          colorHex: '#10b981',
          explodeOffset: [0.45, 0.35, -0.45],
          labelAnchor: [1.45, 0.82, -0.95],
          subMeshes: [
            { shape: 'prism', position: [1.45, 0.08, -0.95], size: [0.54, 1.15, 6], colorHex: '#10b981', roughness: 0.3, metalness: 0.12 },
          ],
        },
      ],
    },
  },
  {
    slug: 'curated-earth-layers-3d',
    titleAr: 'طبقات كوكب الأرض',
    titleEn: 'Earth Internal Layers',
    descriptionAr:
      'نموذج مقطعي ثلاثي الأبعاد لكوكب الأرض يكشف القشرة الأرضية والمحيطات والوشاح واللب الخارجي السائل واللب الداخلي الصلب.',
    scientificSummaryAr:
      'يتكون باطن الأرض من أربع طبقات متحدة المركز تزداد فيها درجة الحرارة والضغط والكثافة كلما اتجهنا نحو المركز.',
    scientificCategory: 'geography',
    modelType: 'terrain',
    keywords: ['طبقات الأرض', 'القشرة الأرضية', 'الوشاح', 'اللب الخارجي', 'اللب الداخلي', 'جغرافيا', 'علوم الأرض', 'الجيولوجيا'],
    blueprint: {
      titleAr: 'طبقات كوكب الأرض',
      titleEn: 'Earth Layers',
      parts: [
        {
          id: 'earth_crust',
          nodeName: 'EarthCrustAndOceans',
          labelAr: 'القشرة الأرضية والمحيطات',
          labelEn: 'Crust & Oceans',
          summaryAr: 'الطبقة الخارجية الرقيقة الصلبة التي نعيش عليها، وتنقسم إلى قشرة قارية سميكة وقشرة محيطية رقيقة.',
          functionAr: 'تكوين الصفائح التكتونية والقارات وقيعان المحيطات.',
          factAr: 'يتراوح سمك القشرة الأرضية بين 5 كم تحت المحيطات و70 كم تحت الجبال.',
          colorHex: '#0284c7',
          explodeOffset: [-0.35, 0.25, -0.25],
          labelAnchor: [-1.45, 1.15, 0.4],
          subMeshes: [
            { shape: 'sphere', position: [0, 0, 0], size: [1.75, 1.75, 1.75], phiLength: Math.PI * 1.5, colorHex: '#0284c7', roughness: 0.42, doubleSided: true },
            { shape: 'ellipsoid', position: [-1.15, 0.72, 1.05], size: [0.55, 0.42, 0.35], colorHex: '#16a34a', roughness: 0.65 },
            { shape: 'ellipsoid', position: [-0.65, -0.82, 1.25], size: [0.48, 0.52, 0.32], colorHex: '#15803d', roughness: 0.65 },
            { shape: 'ellipsoid', position: [-1.42, -0.22, -0.82], size: [0.5, 0.62, 0.42], colorHex: '#22c55e', roughness: 0.65 },
          ],
        },
        {
          id: 'earth_mantle',
          nodeName: 'EarthMantle',
          labelAr: 'طبقة الوشاح (الستار)',
          labelEn: 'Mantle',
          summaryAr: 'أسمك طبقات الأرض (نحو 2900 كم)، تتكون من صخور سيليكاتية شديدة السخونة تتحرك ببطء بفعل تيارات الحمل الحراري.',
          functionAr: 'تحريك الصفائح التكتونية وتوليد النشاط البركاني والزلزالي.',
          colorHex: '#ea580c',
          explodeOffset: [0.22, 0.15, 0.22],
          labelAnchor: [1.18, 0.65, 0.65],
          subMeshes: [
            { shape: 'sphere', position: [0, 0, 0], size: [1.56, 1.56, 1.56], phiLength: Math.PI * 1.58, colorHex: '#ea580c', roughness: 0.52, doubleSided: true },
          ],
        },
        {
          id: 'outer_core',
          nodeName: 'OuterCore',
          labelAr: 'اللب الخارجي السائل',
          labelEn: 'Liquid Outer Core',
          summaryAr: 'طبقة منصهرة من الحديد والنيكل تحيط باللب الداخلي، وتولد حركتها الدوامية المجال المغناطيسي للأرض.',
          functionAr: 'إنتاج المجال المغناطيسي الذي يحمي الأرض من الرياح الشمسية.',
          colorHex: '#f59e0b',
          explodeOffset: [0.42, 0.08, 0.42],
          labelAnchor: [0.85, 0.15, 0.72],
          subMeshes: [
            { shape: 'sphere', position: [0, 0, 0], size: [1.02, 1.02, 1.02], phiLength: Math.PI * 1.66, colorHex: '#f59e0b', emissiveHex: '#f59e0b', emissiveIntensity: 0.35, roughness: 0.32, doubleSided: true },
          ],
        },
        {
          id: 'inner_core',
          nodeName: 'InnerCore',
          labelAr: 'اللب الداخلي الصلب',
          labelEn: 'Solid Inner Core',
          summaryAr: 'كرة معدنية صلبة في مركز الأرض من الحديد والنيكل، تبقى صلبة رغم تجاوز حرارتها 5400°م بسبب الضغط الهائل.',
          functionAr: 'توفير مصدر حراري داخلي يحرك تيارات الحمل في اللب الخارجي.',
          colorHex: '#fef08a',
          explodeOffset: [0.68, 0, 0.68],
          labelAnchor: [0.45, -0.35, 0.45],
          subMeshes: [
            { shape: 'sphere', position: [0, 0, 0], size: [0.56, 0.56, 0.56], colorHex: '#fef08a', emissiveHex: '#fde047', emissiveIntensity: 0.65, roughness: 0.2 },
          ],
        },
      ],
    },
  },
  {
    slug: 'curated-solar-system-3d',
    titleAr: 'المجموعة الشمسية',
    titleEn: 'Solar System',
    descriptionAr:
      'نموذج ثلاثي الأبعاد للنظام الشمسي يعرض الشمس والكواكب الصخرية الداخلية والكواكب الغازية العملاقة وحلقات زحل والمدارات الإهليلجية.',
    scientificSummaryAr:
      'تدور الكواكب الثمانية حول الشمس بفعل قوة الجاذبية؛ وتضم أربعة كواكب صخرية قريبة من الشمس وأربعة كواكب عملاقة غازية وجليدية في المدارات الخارجية.',
    scientificCategory: 'general_science',
    modelType: 'astronomy',
    keywords: ['المجموعة الشمسية', 'الشمس', 'الكواكب', 'الأرض', 'زحل', 'المشتري', 'الفضاء', 'الفلك', 'علوم'],
    blueprint: {
      titleAr: 'المجموعة الشمسية',
      titleEn: 'Solar System',
      parts: [
        {
          id: 'sun',
          nodeName: 'SunStar',
          labelAr: 'الشمس',
          labelEn: 'Sun',
          summaryAr: 'النجم المركزي للمجموعة الشمسية؛ تشكل أكثر من 99.8% من كتلة النظام الشمسي وتمد الكواكب بالضوء والحرارة.',
          functionAr: 'توليد الطاقة بالاندماج النووي وجذب الكواكب في مداراتها.',
          colorHex: '#f59e0b',
          explodeOffset: [0, 0.45, 0],
          labelAnchor: [0, 0.95, 0],
          subMeshes: [
            { shape: 'sphere', position: [0, 0, 0], size: [0.78, 0.78, 0.78], colorHex: '#fbbf24', emissiveHex: '#f97316', emissiveIntensity: 0.75, roughness: 0.25 },
          ],
        },
        {
          id: 'inner_planets',
          nodeName: 'InnerRockyPlanets',
          labelAr: 'الكواكب الصخرية الداخلية (عطارد، الزهرة، الأرض، المريخ)',
          labelEn: 'Inner Rocky Planets',
          summaryAr: 'أربعة كواكب صلبة قريبة من الشمس ذات أسطح صخرية وكثافة عالية، ومنها كوكب الأرض الوحيد المعروف بالحياة.',
          functionAr: 'مقارنة الخصائص الصخرية والغلاف الجوي للكواكب الداخلية.',
          colorHex: '#2563eb',
          explodeOffset: [0.35, 0.3, 0.35],
          labelAnchor: [1.65, 0.35, 0.55],
          subMeshes: [
            { shape: 'torus', position: [0, 0, 0], rotation: [Math.PI / 2, 0, 0], size: [1.15, 0.014, 1.15], colorHex: '#64748b', opacity: 0.45 },
            { shape: 'sphere', position: [1.15, 0, 0], size: [0.1, 0.1, 0.1], colorHex: '#94a3b8', roughness: 0.6 },
            { shape: 'torus', position: [0, 0, 0], rotation: [Math.PI / 2, 0, 0], size: [1.48, 0.014, 1.48], colorHex: '#64748b', opacity: 0.45 },
            { shape: 'sphere', position: [-1.05, 0, 1.04], size: [0.15, 0.15, 0.15], colorHex: '#eab308', roughness: 0.5 },
            { shape: 'torus', position: [0, 0, 0], rotation: [Math.PI / 2, 0, 0], size: [1.85, 0.015, 1.85], colorHex: '#38bdf8', opacity: 0.55 },
            { shape: 'sphere', position: [1.55, 0, 1.0], size: [0.17, 0.17, 0.17], colorHex: '#2563eb', roughness: 0.35 },
            { shape: 'torus', position: [0, 0, 0], rotation: [Math.PI / 2, 0, 0], size: [2.22, 0.014, 2.22], colorHex: '#64748b', opacity: 0.45 },
            { shape: 'sphere', position: [-1.92, 0, -1.1], size: [0.13, 0.13, 0.13], colorHex: '#dc2626', roughness: 0.55 },
          ],
        },
        {
          id: 'jupiter',
          nodeName: 'JupiterPlanet',
          labelAr: 'كوكب المشتري',
          labelEn: 'Jupiter',
          summaryAr: 'أكبر كواكب المجموعة الشمسية؛ كوكب غازي عملاق يتميز بأحزمته السحابية وبقعته الحمراء العظيمة.',
          functionAr: 'جذب العديد من الكويكبات وحماية الكواكب الداخلية بجاذبيته القوية.',
          colorHex: '#d97706',
          explodeOffset: [-0.45, 0.4, 0.35],
          labelAnchor: [-2.75, 0.55, 0.65],
          subMeshes: [
            { shape: 'torus', position: [0, 0, 0], rotation: [Math.PI / 2, 0, 0], size: [2.82, 0.016, 2.82], colorHex: '#94a3b8', opacity: 0.42 },
            { shape: 'sphere', position: [-2.72, 0, 0.72], size: [0.38, 0.38, 0.38], colorHex: '#d97706', roughness: 0.42 },
          ],
        },
        {
          id: 'saturn',
          nodeName: 'SaturnAndRings',
          labelAr: 'كوكب زحل وحلقاته',
          labelEn: 'Saturn & Rings',
          summaryAr: 'ثاني أكبر كواكب المجموعة الشمسية؛ يشتهر بنظام حلقاته الجليدية والصخرية الواسعة الساطعة.',
          functionAr: 'دراسة ديناميكيات الحلقات الكوكبية والأقمار الجليدية.',
          colorHex: '#eab308',
          explodeOffset: [0.55, 0.45, -0.45],
          labelAnchor: [3.1, 0.55, -1.65],
          subMeshes: [
            { shape: 'torus', position: [0, 0, 0], rotation: [Math.PI / 2, 0, 0], size: [3.52, 0.016, 3.52], colorHex: '#94a3b8', opacity: 0.4 },
            { shape: 'sphere', position: [3.05, 0, -1.75], size: [0.31, 0.31, 0.31], colorHex: '#fde047', roughness: 0.44 },
            { shape: 'ring', position: [3.05, 0, -1.75], rotation: [Math.PI / 2.4, 0.2, 0], size: [0.42, 0.72, 0.42], colorHex: '#d4d4d8', opacity: 0.8, doubleSided: true },
          ],
        },
        {
          id: 'ice_giants',
          nodeName: 'IceGiants',
          labelAr: 'العملاقان الجليديان (أورانوس ونبتون)',
          labelEn: 'Uranus & Neptune',
          summaryAr: 'أبعد كواكب المجموعة الشمسية؛ تتكون أغلفتها من غازات ومركبات جليدية تمنحهما اللونين الأزرق والسماوي.',
          functionAr: 'استكشاف الحدود الخارجية للنظام الشمسي.',
          colorHex: '#0284c7',
          explodeOffset: [-0.45, 0.4, -0.45],
          labelAnchor: [-3.2, 0.45, -2.5],
          subMeshes: [
            { shape: 'torus', position: [0, 0, 0], rotation: [Math.PI / 2, 0, 0], size: [4.1, 0.014, 4.1], colorHex: '#64748b', opacity: 0.35 },
            { shape: 'sphere', position: [0.85, 0, 4.0], size: [0.22, 0.22, 0.22], colorHex: '#67e8f9', roughness: 0.38 },
            { shape: 'torus', position: [0, 0, 0], rotation: [Math.PI / 2, 0, 0], size: [4.62, 0.014, 4.62], colorHex: '#64748b', opacity: 0.35 },
            { shape: 'sphere', position: [-3.35, 0, -3.18], size: [0.22, 0.22, 0.22], colorHex: '#1d4ed8', roughness: 0.36 },
          ],
        },
      ],
    },
  },
  {
    slug: 'curated-volcano-cross-section-3d',
    titleAr: 'تركيب البركان الطبقي',
    titleEn: 'Volcano Cross-Section',
    descriptionAr:
      'نموذج ثلاثي الأبعاد مقطعي للبركان يوضح حجرة الصهارة (الماجما) والمدخنة الرئيسية والفوهة وتدفق الحمم البركانية وطبقات الصخور والرماد.',
    scientificSummaryAr:
      'ينشأ البركان عندما تندفع الصهارة المنصهرة من باطن الأرض عبر شقوق القشرة الأرضية نحو السطح مكونة المخروط البركاني وتدفقات اللافا والرماد.',
    scientificCategory: 'geography',
    modelType: 'terrain',
    keywords: ['البركان', 'الصهارة', 'الحمم البركانية', 'الفوهة', 'الماجما', 'التضاريس', 'جغرافيا', 'علوم الأرض'],
    blueprint: {
      titleAr: 'تركيب البركان',
      titleEn: 'Volcano Cross-Section',
      parts: [
        {
          id: 'earth_strata',
          nodeName: 'EarthStrataBase',
          labelAr: 'طبقات الصخور الرسوبية والبركانية',
          labelEn: 'Rock Strata',
          summaryAr: 'طبقات متعاقبة من الصخور والرماد البركاني المتصلب تشكل جسم الجبل البركاني وقشرته.',
          functionAr: 'تشكيل المخروط البركاني وحفظ سجل الثورانات السابقة.',
          colorHex: '#78716c',
          explodeOffset: [0, -0.45, 0],
          labelAnchor: [-1.4, -0.35, 0.7],
          subMeshes: [
            { shape: 'box', position: [0, -0.82, 0], size: [3.6, 0.55, 2.8], colorHex: '#57534e', roughness: 0.85 },
            { shape: 'tapered_cylinder', position: [0, 0.18, 0], size: [0.48, 1.65, 1.55], colorHex: '#78716c', roughness: 0.82 },
          ],
        },
        {
          id: 'magma_chamber',
          nodeName: 'MagmaChamber',
          labelAr: 'حجرة الصهارة (الماجما)',
          labelEn: 'Magma Chamber',
          summaryAr: 'خزان جوفي هائل للصخور المنصهرة والغازات تحت ضغط وحرارة مرتفعة أسفل البركان.',
          functionAr: 'تغذية البركان بالصهارة عند ارتفاع الضغط الداخلي.',
          colorHex: '#ea580c',
          explodeOffset: [0, -0.75, 0.4],
          labelAnchor: [0, -0.95, 1.15],
          subMeshes: [
            { shape: 'ellipsoid', position: [0, -0.78, 0.42], size: [1.15, 0.42, 0.82], colorHex: '#ea580c', emissiveHex: '#f97316', emissiveIntensity: 0.65, roughness: 0.3 },
          ],
        },
        {
          id: 'main_vent',
          nodeName: 'MainVentConduit',
          labelAr: 'المدخنة الرئيسية والفوهة',
          labelEn: 'Main Vent & Crater',
          summaryAr: 'قناة عمودية تصعد عبرها الصهارة من الحجرة الجوفية إلى الفوهة في قمة البركان.',
          functionAr: 'توصيل الصهارة والغازات البركانية إلى سطح الأرض.',
          colorHex: '#ef4444',
          explodeOffset: [0, 0.45, 0.35],
          labelAnchor: [0, 0.75, 0.65],
          subMeshes: [
            { shape: 'cylinder', position: [0, 0.15, 0.38], size: [0.22, 1.72, 0.22], colorHex: '#ef4444', emissiveHex: '#dc2626', emissiveIntensity: 0.6, roughness: 0.28 },
            { shape: 'torus', position: [0, 0.96, 0], rotation: [Math.PI / 2, 0, 0], size: [0.46, 0.12, 0.46], colorHex: '#44403c', roughness: 0.8 },
          ],
        },
        {
          id: 'lava_flow',
          nodeName: 'LavaFlowAndAsh',
          labelAr: 'تدفق الحمم (اللافا) وسحابة الرماد',
          labelEn: 'Lava Flow & Ash Plume',
          summaryAr: 'صهارة منصهرة تندفع خارج الفوهة على سفح البركان مرفقة بسحابة من الرماد والغازات.',
          functionAr: 'تكوين صخور نارية جديدة وتغيير معالم التضاريس المحيطة.',
          colorHex: '#f97316',
          explodeOffset: [0.35, 0.85, 0.25],
          labelAnchor: [0.55, 1.48, 0.3],
          subMeshes: [
            {
              shape: 'tube',
              points: [
                [0.12, 0.95, 0.28],
                [0.55, 0.55, 0.62],
                [0.98, 0.02, 0.92],
                [1.35, -0.45, 1.05],
              ],
              tubeRadius: 0.12,
              colorHex: '#f97316',
              emissiveHex: '#fb923c',
              emissiveIntensity: 0.75,
              roughness: 0.25,
            },
            { shape: 'sphere', position: [0, 1.52, 0], size: [0.42, 0.42, 0.42], colorHex: '#94a3b8', opacity: 0.72, roughness: 0.85 },
            { shape: 'sphere', position: [0.32, 1.82, -0.1], size: [0.48, 0.48, 0.48], colorHex: '#cbd5e1', opacity: 0.68, roughness: 0.85 },
            { shape: 'sphere', position: [-0.28, 1.78, 0.12], size: [0.38, 0.38, 0.38], colorHex: '#94a3b8', opacity: 0.68, roughness: 0.85 },
          ],
        },
      ],
    },
  },
];
