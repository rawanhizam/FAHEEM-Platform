export type SceneTemplateId =
  | 'dynamic_blueprint'
  | 'solar_system'
  | 'water_cycle'
  | 'plant_cell'
  | 'atom_model'
  | 'geometry_solids'
  | 'human_heart'
  | 'electric_circuit'
  | 'custom_assembly';

export type PresetSceneTemplateId = Exclude<
  SceneTemplateId,
  'dynamic_blueprint' | 'custom_assembly'
>;

export type PrimitiveShape =
  | 'sphere'
  | 'ellipsoid'
  | 'box'
  | 'cylinder'
  | 'tapered_cylinder'
  | 'cone'
  | 'torus'
  | 'capsule'
  | 'octahedron'
  | 'ring'
  | 'dome'
  | 'prism'
  | 'tube'
  | 'lathe';

export type MaterialPreset =
  | 'organic'
  | 'metallic'
  | 'glass'
  | 'matte'
  | 'rocky'
  | 'water'
  | 'leaf'
  | 'glow'
  | 'ceramic';

export type PartAnimationKind =
  | 'none'
  | 'pulse'
  | 'breathe'
  | 'spin'
  | 'orbit'
  | 'oscillate'
  | 'rise'
  | 'bob';

export type RepresentationLevel =
  | 'scientifically_accurate'
  | 'simplified_illustration';

export interface SceneSubElement {
  shape: PrimitiveShape;
  position: [number, number, number];
  scale: [number, number, number];
  rotation: [number, number, number];
  colorHex?: string;
  emissiveHex?: string;
  metalness?: number;
  roughness?: number;
  opacity?: number;
  materialPreset?: MaterialPreset;
  tubePoints?: Array<[number, number, number]>;
  tubeRadius?: number;
  latheProfile?: Array<[number, number]>;
  topRadiusRatio?: number;
  radialSegments?: number;
}

export interface ScenePartAnimation {
  kind: PartAnimationKind;
  speed: number;
  amplitude: number;
  axis?: 'x' | 'y' | 'z';
  orbitRadius?: number;
  phaseOffset?: number;
}

export interface SceneFlowPath {
  id: string;
  labelAr: string;
  processKind:
    | 'airflow'
    | 'blood_oxygenated'
    | 'blood_deoxygenated'
    | 'electrons'
    | 'water_flow'
    | 'vapor'
    | 'nutrients'
    | 'light'
    | 'signal'
    | 'custom';
  points: Array<[number, number, number]>;
  colorHex: string;
  particleCount: number;
  speed: number;
  radius: number;
  showTube: boolean;
  tubeColorHex?: string;
  tubeOpacity?: number;
}

export interface SceneSimulationControl {
  id: string;
  labelAr: string;
  descriptionAr: string;
  min: number;
  max: number;
  defaultValue: number;
  unitAr: string;
  affects: 'animation_speed' | 'flow_speed' | 'breathe_amplitude' | 'explode';
}

export interface ScenePartInfo {
  id: string;
  labelAr: string;
  summaryAr: string;
  functionAr?: string;
  factAr?: string;
  colorHex: string;
  focusTarget: [number, number, number];
  explodeOffset: [number, number, number];
  labelAnchor?: [number, number, number];
  materialPreset?: MaterialPreset;
  animation?: ScenePartAnimation;
  // Composite multi-geometry blueprint for dynamic_blueprint
  elements?: SceneSubElement[];
  // Legacy single-shape fields (still supported for v1 custom_assembly)
  shape?: PrimitiveShape;
  position?: [number, number, number];
  scale?: [number, number, number];
  rotation?: [number, number, number];
  metalness?: number;
  roughness?: number;
  emissiveHex?: string;
  orbitRadius?: number;
  orbitSpeed?: number;
}

export interface SceneGuidedStep {
  stepNumber: number;
  titleAr: string;
  narrationAr: string;
  highlightPartId: string;
  explodeFactor: number;
}

export interface InteractiveSceneSpec {
  id: string;
  templateId: SceneTemplateId;
  titleAr: string;
  subtitleAr: string;
  subjectTagAr: string;
  descriptionAr: string;
  backgroundHex: string;
  accentHex: string;
  cameraPosition: [number, number, number];
  cameraTarget: [number, number, number];
  parts: ScenePartInfo[];
  steps: SceneGuidedStep[];
  flowPaths?: SceneFlowPath[];
  simulationControls?: SceneSimulationControl[];
  generatedByAi?: boolean;
  dynamicBlueprintVersion?: number;
  visualizable?: boolean;
  notVisualizableReasonAr?: string;
  alternativeTitleAr?: string;
  alternativeSummaryAr?: string;
  alternativePointsAr?: string[];
  representationLevel?: RepresentationLevel;
  representationNoteAr?: string;
  sourceImageUsed?: boolean;
  sourceImageSummaryAr?: string;
  lessonId?: number | null;
  gradeLevelAr?: string;
  scientificConceptAr?: string;
}

export const EDUCATIONAL_SCENE_CATALOG: Record<
  PresetSceneTemplateId,
  InteractiveSceneSpec
> = {
  solar_system: {
    id: 'preset-solar-system',
    templateId: 'solar_system',
    titleAr: 'المجموعة الشمسية وحركة الكواكب',
    subtitleAr: 'نموذج تفاعلي للشمس والكواكب ومداراتها الإهليلجية',
    subjectTagAr: 'العلوم والفلك',
    descriptionAr:
      'استكشف كيف تدور الكواكب حول الشمس بفعل الجاذبية، واضغط على أي كوكب لمعرفة خصائصه ومسافته عن الشمس.',
    backgroundHex: '#0B1220',
    accentHex: '#F59E0B',
    cameraPosition: [0, 8.5, 16.5],
    cameraTarget: [0, 0, 0],
    visualizable: true,
    representationLevel: 'simplified_illustration',
    representationNoteAr: 'نموذج تعليمي مبسّط لترتيب الكواكب وحركتها المدارية (المسافات والأحجام ليست بمقياس حقيقي).',
    parts: [
      {
        id: 'sun',
        labelAr: 'الشمس',
        summaryAr: 'نجم متوسط الحجم في مركز المجموعة الشمسية، يمد الكواكب بالضوء والحرارة ويمسك بها بجاذبيته.',
        functionAr: 'توليد الضوء والحرارة وإبقاء الكواكب في مداراتها بفعل الجاذبية.',
        factAr: 'تشكل الشمس أكثر من 99.8% من كتلة المجموعة الشمسية بأكملها.',
        colorHex: '#F59E0B',
        focusTarget: [0, 0, 0],
        explodeOffset: [0, 0.8, 0],
      },
      {
        id: 'mercury',
        labelAr: 'كوكب عطارد',
        summaryAr: 'أقرب الكواكب إلى الشمس وأصغرها حجماً، سطحه صخري مليء بالفوهات.',
        factAr: 'يدور حول الشمس في 88 يوماً أرضياً فقط.',
        colorHex: '#94A3B8',
        focusTarget: [2.8, 0, 0],
        explodeOffset: [0.5, 0.4, 0],
      },
      {
        id: 'venus',
        labelAr: 'كوكب الزهرة',
        summaryAr: 'ثاني الكواكب بعداً عن الشمس وأكثرها سخونة بسبب غلافه الجوي الكثيف.',
        factAr: 'يدور الزهرة حول نفسه بعكس اتجاه معظم الكواكب الأخرى.',
        colorHex: '#EAB308',
        focusTarget: [4.2, 0, 0],
        explodeOffset: [0.8, 0.6, 0],
      },
      {
        id: 'earth',
        labelAr: 'كوكب الأرض والقمر',
        summaryAr: 'الكوكب الثالث عن الشمس والوحيد المعروف بوجود الماء السائل والحياة، ويدور حوله القمر.',
        factAr: 'تغطي المياه نحو 71% من سطح كوكب الأرض.',
        colorHex: '#0EA5E9',
        focusTarget: [6.0, 0, 0],
        explodeOffset: [1.1, 0.9, 0],
      },
      {
        id: 'mars',
        labelAr: 'كوكب المريخ',
        summaryAr: 'يُعرف بالكوكب الأحمر بسبب أكسيد الحديد المنتشر على سطحه الصخري.',
        factAr: 'يضم جبل أوليمبوس، وهو أعلى بركان في المجموعة الشمسية.',
        colorHex: '#DC2626',
        focusTarget: [7.6, 0, 0],
        explodeOffset: [1.4, 0.6, 0],
      },
      {
        id: 'jupiter',
        labelAr: 'كوكب المشتري',
        summaryAr: 'أكبر كواكب المجموعة الشمسية، وهو عملاق غازي يتميز بالبقعة الحمراء العظيمة.',
        factAr: 'يتسع حجمه لأكثر من 1300 كرة أرضية.',
        colorHex: '#D97706',
        focusTarget: [9.8, 0, 0],
        explodeOffset: [1.8, 1.1, 0],
      },
      {
        id: 'saturn',
        labelAr: 'كوكب زحل وحلقاته',
        summaryAr: 'عملاق غازي يشتهر بحلقاته البديعة المكونة من الجليد والصخور.',
        factAr: 'كثافة زحل أقل من كثافة الماء.',
        colorHex: '#FACC15',
        focusTarget: [12.4, 0, 0],
        explodeOffset: [2.2, 1.3, 0],
      },
    ],
    steps: [
      {
        stepNumber: 1,
        titleAr: 'مركز الطاقة: الشمس',
        narrationAr: 'تقع الشمس في المركز وتولد طاقة هائلة تبقي الكواكب في مداراتها المستقرة.',
        highlightPartId: 'sun',
        explodeFactor: 0,
      },
      {
        stepNumber: 2,
        titleAr: 'الكواكب الصخرية الداخلية',
        narrationAr: 'عطارد والزهرة والأرض والمريخ كواكب صخرية قريبة نسبياً من الشمس.',
        highlightPartId: 'earth',
        explodeFactor: 0.2,
      },
      {
        stepNumber: 3,
        titleAr: 'العمالقة الغازية وحلقات زحل',
        narrationAr: 'المشتري وزحل كوكبان غازيان ضخمان في المدارات الخارجية، ويتميز زحل بحلقاته الجليدية.',
        highlightPartId: 'saturn',
        explodeFactor: 0.45,
      },
    ],
  },

  water_cycle: {
    id: 'preset-water-cycle',
    templateId: 'water_cycle',
    titleAr: 'دورة الماء في الطبيعة',
    subtitleAr: 'التبخر والتكاثف والهطول والجريان السطحي في مشهد ثلاثي الأبعاد',
    subjectTagAr: 'العلوم الطبيعية',
    descriptionAr:
      'شاهد كيف يتحول الماء باستمرار بين المحيطات والغلاف الجوي واليابسة بفعل طاقة الشمس والجاذبية.',
    backgroundHex: '#DCEFF8',
    accentHex: '#0284C7',
    cameraPosition: [9.5, 6.8, 11.5],
    cameraTarget: [0, 1.4, 0],
    visualizable: true,
    representationLevel: 'simplified_illustration',
    representationNoteAr: 'نموذج تعليمي مبسّط يوضح المراحل الأربع الرئيسية لدورة الماء في الطبيعة.',
    parts: [
      {
        id: 'sun_energy',
        labelAr: 'طاقة الشمس',
        summaryAr: 'المحرك الأساسي لدورة الماء؛ تسخّن أشعتها مياه البحار والمحيطات فتبدأ عملية التبخر.',
        factAr: 'تتبخر مليارات الأطنان من المياه يومياً بفعل حرارة الشمس.',
        colorHex: '#F59E0B',
        focusTarget: [-4.2, 5.2, -2.5],
        explodeOffset: [-1.0, 1.4, -0.5],
      },
      {
        id: 'ocean',
        labelAr: 'المحيط والمسطح المائي',
        summaryAr: 'المخزون الأكبر للمياه على سطح الأرض ومنه ينطلق معظم بخار الماء إلى الجو.',
        factAr: 'تحتوي المحيطات على نحو 97% من مياه كوكب الأرض.',
        colorHex: '#0284C7',
        focusTarget: [-2.4, 0.2, 0.5],
        explodeOffset: [-0.8, -0.4, 0.4],
      },
      {
        id: 'evaporation',
        labelAr: 'التبخر وصعود البخار',
        summaryAr: 'يتحول الماء السائل إلى غاز (بخار ماء) خفيف يصعد إلى طبقات الجو العليا.',
        factAr: 'تشارك النباتات أيضاً عبر عملية النتح في إطلاق بخار الماء.',
        colorHex: '#38BDF8',
        focusTarget: [-2.4, 2.3, 0.2],
        explodeOffset: [-0.4, 0.9, 0],
      },
      {
        id: 'clouds',
        labelAr: 'التكاثف وتكوّن السحب',
        summaryAr: 'عندما يبرد بخار الماء في الأعلى يتحول إلى قطيرات دقيقة تتجمع مكونة السحب.',
        factAr: 'يحدث التكاثف عندما تنخفض درجة حرارة الهواء الرطب إلى نقطة الندى.',
        colorHex: '#F8FAFC',
        focusTarget: [1.0, 4.4, -0.4],
        explodeOffset: [0.4, 1.6, 0],
      },
      {
        id: 'precipitation',
        labelAr: 'الهطول (الأمطار)',
        summaryAr: 'تثقل قطرات الماء داخل السحب فتسقط نحو الأرض على شكل مطر أو برد أو ثلج.',
        factAr: 'تسحب الجاذبية الأرضية القطرات الثقيلة نحو الجبال والسهول.',
        colorHex: '#2563EB',
        focusTarget: [2.2, 2.8, 0.2],
        explodeOffset: [0.8, 0.8, 0.3],
      },
      {
        id: 'mountain_river',
        labelAr: 'الجبال والجريان السطحي',
        summaryAr: 'تنساب مياه الأمطار فوق سفوح الجبال مكونة الجداول والأنهار التي تعود إلى البحر.',
        factAr: 'يتسرب جزء من المياه إلى باطن الأرض ليكون المياه الجوفية العذبة.',
        colorHex: '#059669',
        focusTarget: [2.8, 1.2, 0.5],
        explodeOffset: [1.2, 0.4, 0.4],
      },
    ],
    steps: [
      {
        stepNumber: 1,
        titleAr: 'المرحلة الأولى: التبخر',
        narrationAr: 'تسخن الشمس مياه المحيط فيتحول الماء إلى بخار غير مرئي يصعد نحو السماء.',
        highlightPartId: 'evaporation',
        explodeFactor: 0,
      },
      {
        stepNumber: 2,
        titleAr: 'المرحلة الثانية: التكاثف',
        narrationAr: 'في طبقات الجو الباردة يتكاثف البخار حول ذرات الغبار مكوناً السحب البيضاء والركامية.',
        highlightPartId: 'clouds',
        explodeFactor: 0.35,
      },
      {
        stepNumber: 3,
        titleAr: 'المرحلة الثالثة: الهطول',
        narrationAr: 'عندما تكبر القطرات داخل السحب وتصبح ثقيلة، تهطل أمطاراً تروي اليابسة والجبال.',
        highlightPartId: 'precipitation',
        explodeFactor: 0.45,
      },
      {
        stepNumber: 4,
        titleAr: 'المرحلة الرابعة: الجريان والعودة',
        narrationAr: 'تجري المياه في الأنهار وتغذي المياه الجوفية ثم تعود للمحيط لتتكرر الدورة من جديد.',
        highlightPartId: 'mountain_river',
        explodeFactor: 0.15,
      },
    ],
  },

  plant_cell: {
    id: 'preset-plant-cell',
    templateId: 'plant_cell',
    titleAr: 'الخلية النباتية وعضياتها',
    subtitleAr: 'مقطع تشريحي ثلاثي الأبعاد يوضح الجدار الخلوي والعضيات الداخلية',
    subjectTagAr: 'الأحياء والعلوم',
    descriptionAr:
      'تفحّص أجزاء الخلية النباتية وفكّك طبقاتها لتتعرف على وظيفة النواة والبلاستيدات الخضراء والفجوة العصارية.',
    backgroundHex: '#EAF6F0',
    accentHex: '#059669',
    cameraPosition: [7.5, 6.2, 8.8],
    cameraTarget: [0, 0.6, 0],
    visualizable: true,
    representationLevel: 'scientifically_accurate',
    representationNoteAr: 'مقطع تشريحي يبرز العضيات الأساسية للخلية النباتية حقيقية النواة.',
    parts: [
      {
        id: 'cell_wall',
        labelAr: 'الجدار الخلوي',
        summaryAr: 'طبقة خارجية صلبة من السيليلوز تحمي الخلية النباتية وتعطيها شكلها الهندسي الثابت.',
        factAr: 'لا يوجد جدار خلوي في الخلية الحيوانية، وهو ما يميز النباتات.',
        colorHex: '#15803D',
        focusTarget: [0, 0.5, 0],
        explodeOffset: [0, -0.8, 0],
      },
      {
        id: 'nucleus',
        labelAr: 'النواة والنوية',
        summaryAr: 'مركز التحكم في الخلية، تحتوي على المادة الوراثية (DNA) وتنظم جميع الأنشطة الحيوية.',
        factAr: 'تُحاط النواة بغلاف نووي به ثقوب دقيقة لتبادل المواد.',
        colorHex: '#7C3AED',
        focusTarget: [-1.4, 1.3, 0.4],
        explodeOffset: [-1.2, 1.8, 0.6],
      },
      {
        id: 'vacuole',
        labelAr: 'الفجوة العصارية المركزية',
        summaryAr: 'كيس كبير ممتلئ بالماء والأملاح يحافظ على امتلاء الخلية وضغطها الداخلي.',
        factAr: 'قد تشغل الفجوة العصارية أكثر من نصف حجم الخلية النباتية الناضجة.',
        colorHex: '#38BDF8',
        focusTarget: [1.1, 1.1, -0.3],
        explodeOffset: [1.2, 1.6, -0.4],
      },
      {
        id: 'chloroplasts',
        labelAr: 'البلاستيدات الخضراء',
        summaryAr: 'مصانع الغذاء في النبات؛ تحتوي على الكلوروفيل وتقوم بعملية البناء الضوئي.',
        factAr: 'تحوّل الطاقة الضوئية والماء وثاني أكسيد الكربون إلى سكر وأكسجين.',
        colorHex: '#10B981',
        focusTarget: [-1.6, 1.0, -1.3],
        explodeOffset: [-1.5, 1.2, -1.2],
      },
      {
        id: 'mitochondria',
        labelAr: 'الميتوكوندريا',
        summaryAr: 'محطات توليد الطاقة في الخلية؛ تحول الغذاء إلى طاقة كيميائية (ATP) قابلة للاستخدام.',
        factAr: 'تسمى الميتوكوندريا "بيوت الطاقة" في جميع الخلايا الحية.',
        colorHex: '#EA580C',
        focusTarget: [1.7, 1.0, 1.3],
        explodeOffset: [1.5, 1.1, 1.2],
      },
      {
        id: 'golgi',
        labelAr: 'جهاز جولجي',
        summaryAr: 'يعالج البروتينات ويغلفها ويوجهها إلى مواقع استخدامها داخل الخلية أو خارجها.',
        factAr: 'يتكون من أكياس غشائية مسطحة ومتراصة.',
        colorHex: '#D97706',
        focusTarget: [0.0, 1.0, 1.5],
        explodeOffset: [0, 1.4, 1.5],
      },
    ],
    steps: [
      {
        stepNumber: 1,
        titleAr: 'الدعامة والحماية: الجدار الخلوي',
        narrationAr: 'يحيط الجدار الخلوي بالخلية النباتية ليمنحها صلابة وقدرة على الوقوف ومقاومة الضغوط.',
        highlightPartId: 'cell_wall',
        explodeFactor: 0,
      },
      {
        stepNumber: 2,
        titleAr: 'مركز القيادة: النواة',
        narrationAr: 'تدير النواة جميع العمليات الحيوية وتحتفظ بالتعليمات الوراثية للخلية.',
        highlightPartId: 'nucleus',
        explodeFactor: 0.4,
      },
      {
        stepNumber: 3,
        titleAr: 'مصنع الغذاء والطاقة',
        narrationAr: 'تصنع البلاستيدات الخضراء الغذاء بالبناء الضوئي، وتطلق الميتوكوندريا الطاقة اللازمة للحياة.',
        highlightPartId: 'chloroplasts',
        explodeFactor: 0.65,
      },
    ],
  },

  atom_model: {
    id: 'preset-atom-model',
    templateId: 'atom_model',
    titleAr: 'بنية الذرة والمدارات الإلكترونية',
    subtitleAr: 'نموذج تفاعلي للنواة (بروتونات ونيوترونات) ومستويات الطاقة',
    subjectTagAr: 'الكيمياء والفيزياء',
    descriptionAr:
      'اكتشف تركيب ذرة الكربون ثلاثي الأبعاد: النواة الموجبة في المركز والإلكترونات السالبة في مداراتها.',
    backgroundHex: '#0F172A',
    accentHex: '#38BDF8',
    cameraPosition: [0, 4.2, 9.8],
    cameraTarget: [0, 0, 0],
    visualizable: true,
    representationLevel: 'simplified_illustration',
    representationNoteAr: 'تمثيل بوهر التعليمي لمستويات الطاقة لتوضيح توزيع الإلكترونات حول النواة.',
    parts: [
      {
        id: 'protons',
        labelAr: 'البروتونات (شحنة موجبة +)',
        summaryAr: 'جسيمات موجبة الشحنة داخل النواة يحدد عددها نوع العنصر الكيميائي وعدده الذري.',
        factAr: 'تمتلك ذرة الكربون 6 بروتونات في نواتها.',
        colorHex: '#EF4444',
        focusTarget: [0.2, 0.2, 0],
        explodeOffset: [-0.8, 0.8, 0],
      },
      {
        id: 'neutrons',
        labelAr: 'النيوترونات (متعادلة الشحنة)',
        summaryAr: 'جسيمات غير مشحونة كهربائياً داخل النواة تساعد في استقرار النواة وتماسكها.',
        factAr: 'كتلة النيوترون قريبة جداً من كتلة البروتون.',
        colorHex: '#94A3B8',
        focusTarget: [-0.2, -0.2, 0],
        explodeOffset: [0.8, -0.8, 0],
      },
      {
        id: 'inner_shell',
        labelAr: 'مستوى الطاقة الأول (K)',
        summaryAr: 'أقرب مدار للنواة ويتسع لإلكترونين فقط في الحالة المستقرة.',
        factAr: 'الإلكترونات في المدار الأقرب تكون مرتبطة بقوة أكبر بالنواة.',
        colorHex: '#38BDF8',
        focusTarget: [2.2, 0, 0],
        explodeOffset: [0, 0.7, 0.7],
      },
      {
        id: 'outer_shell',
        labelAr: 'مستوى الطاقة الثاني (L - إلكترونات التكافؤ)',
        summaryAr: 'المدار الخارجي وتحدد إلكتروناته كيفية ارتباط الذرة وتفاعلها مع الذرات الأخرى.',
        factAr: 'تحتوي ذرة الكربون على 4 إلكترونات تكافؤ تمكنها من تكوين 4 روابط.',
        colorHex: '#818CF8',
        focusTarget: [3.6, 0, 0],
        explodeOffset: [0, -0.7, -0.7],
      },
    ],
    steps: [
      {
        stepNumber: 1,
        titleAr: 'قلب الذرة: النواة',
        narrationAr: 'تتركز معظم كتلة الذرة في النواة المركزية المكونة من بروتونات موجبة ونيوترونات متعادلة.',
        highlightPartId: 'protons',
        explodeFactor: 0,
      },
      {
        stepNumber: 2,
        titleAr: 'المدار الأول (K)',
        narrationAr: 'يدور إلكترونان سالبا الشحنة بسرعة فائقة في مستوى الطاقة الأقرب إلى النواة.',
        highlightPartId: 'inner_shell',
        explodeFactor: 0.35,
      },
      {
        stepNumber: 3,
        titleAr: 'مدار التكافؤ والتفاعلات الكيميائية',
        narrationAr: 'إلكترونات المدار الخارجي هي المسؤولة عن الروابط الكيميائية وتكوين الجزيئات.',
        highlightPartId: 'outer_shell',
        explodeFactor: 0.5,
      },
    ],
  },

  geometry_solids: {
    id: 'preset-geometry-solids',
    templateId: 'geometry_solids',
    titleAr: 'المجسمات الهندسية ثلاثية الأبعاد',
    subtitleAr: 'مقارنة الأوجه والأحرف والرؤوس والحجوم على منصة قياس تفاعلية',
    subjectTagAr: 'الرياضيات والهندسة',
    descriptionAr:
      'استكشف خصائص المكعب والأسطوانة والمخروط والهرم الرباعي والكرة وقارن بين قوانين المساحة والحجم.',
    backgroundHex: '#F3F6FA',
    accentHex: '#0F766E',
    cameraPosition: [0, 5.8, 11.2],
    cameraTarget: [0, 1.0, 0],
    visualizable: true,
    representationLevel: 'scientifically_accurate',
    representationNoteAr: 'مجسمات هندسية دقيقة النسب لمقارنة الأوجه والأحرف والرؤوس وقوانين الحجم.',
    parts: [
      {
        id: 'cube',
        labelAr: 'المكعب',
        summaryAr: 'مجسم منتظم له 6 أوجه مربعة متطابقة، و12 حرفاً، و8 رؤوس. الحجم = طول الضلع³.',
        factAr: 'المساحة السطحية للمكعب تساوي 6 × (طول الضلع)².',
        colorHex: '#0F766E',
        focusTarget: [-3.4, 1.1, 0.4],
        explodeOffset: [-1.0, 0.9, 0.5],
      },
      {
        id: 'cylinder',
        labelAr: 'الأسطوانة',
        summaryAr: 'مجسم له قاعدتان دائريتان متوازيتان وسطح جانبي منحني. الحجم = π × نق² × ع.',
        factAr: 'عند فرد السطح الجانبي للأسطوانة نحصل على مستطيل.',
        colorHex: '#0284C7',
        focusTarget: [-1.1, 1.2, -1.0],
        explodeOffset: [-0.4, 1.2, -0.6],
      },
      {
        id: 'pyramid',
        labelAr: 'الهرم الرباعي',
        summaryAr: 'له قاعدة مربعة و4 أوجه جانبية مثلثة تلتقي في قمة واحدة. الحجم = ⅓ × مساحة القاعدة × ع.',
        factAr: 'حجم الهرم يساوي ثلث حجم المنشور الذي يشاركه نفس القاعدة والارتفاع.',
        colorHex: '#D97706',
        focusTarget: [1.2, 1.1, 0.9],
        explodeOffset: [0.4, 1.1, 0.8],
      },
      {
        id: 'cone',
        labelAr: 'المخروط',
        summaryAr: 'له قاعدة دائرية واحدة ورأس مدبب واحد. الحجم = ⅓ × π × نق² × ع.',
        factAr: 'حجم المخروط يساوي ثلث حجم الأسطوانة المساوية له في القاعدة والارتفاع.',
        colorHex: '#7C3AED',
        focusTarget: [3.4, 1.1, -0.4],
        explodeOffset: [1.0, 1.2, -0.4],
      },
      {
        id: 'sphere',
        labelAr: 'الكرة',
        summaryAr: 'مجسم متماثل تماماً ليس له أوجه أو أحرف أو رؤوس؛ جميع نقاط سطحه تبعد مسافة متساوية عن المركز.',
        factAr: 'حجم الكرة = (4/3) × π × نق³.',
        colorHex: '#E11D48',
        focusTarget: [0, 1.1, 2.2],
        explodeOffset: [0, 1.4, 1.2],
      },
    ],
    steps: [
      {
        stepNumber: 1,
        titleAr: 'المجسمات متعددة الأوجه',
        narrationAr: 'المكعب والهرم لهما أوجه مستوية وأحرف مستقيمة ورؤوس واضحة يمكن عدّها بسهولة.',
        highlightPartId: 'cube',
        explodeFactor: 0,
      },
      {
        stepNumber: 2,
        titleAr: 'المجسمات الدورانية',
        narrationAr: 'الأسطوانة والمخروط والكرة مجسمات ذات سطوح منحنية وتعتمد قوانينها على الثابت π.',
        highlightPartId: 'cylinder',
        explodeFactor: 0.35,
      },
      {
        stepNumber: 3,
        titleAr: 'علاقة الثلث بين الحجوم',
        narrationAr: 'لاحظ أن حجم المخروط ثلث حجم الأسطوانة، وحجم الهرم ثلث حجم المنشور الموازي له.',
        highlightPartId: 'cone',
        explodeFactor: 0.5,
      },
    ],
  },

  human_heart: {
    id: 'preset-human-heart',
    templateId: 'human_heart',
    titleAr: 'القلب والدورة الدموية',
    subtitleAr: 'نموذج تشريحي مبسّط للحجرات الأربع والأوعية الدموية الكبرى',
    subjectTagAr: 'الأحياء والعلوم الصحية',
    descriptionAr:
      'تعرّف على كيفية ضخ القلب للدم المؤكسج وغير المؤكسج عبر الأذينين والبطينين والشريان الأورطي.',
    backgroundHex: '#FDF2F2',
    accentHex: '#DC2626',
    cameraPosition: [0, 2.4, 9.2],
    cameraTarget: [0, 0.5, 0],
    visualizable: true,
    representationLevel: 'simplified_illustration',
    representationNoteAr: 'تمثيل تشريحي مبسّط لحجرات القلب الأربع والأوعية الكبرى لتوضيح مسار الدم.',
    parts: [
      {
        id: 'right_atrium',
        labelAr: 'الأذين الأيمن',
        summaryAr: 'يستقبل الدم غير المؤكسج القادم من جميع أنحاء الجسم عبر الوريد الأجوف.',
        factAr: 'ينقبض الأذين الأيمن لدفع الدم نحو البطين الأيمن.',
        colorHex: '#2563EB',
        focusTarget: [-1.1, 1.3, 0.2],
        explodeOffset: [-1.0, 0.6, 0.2],
      },
      {
        id: 'right_ventricle',
        labelAr: 'البطين الأيمن',
        summaryAr: 'يضخ الدم غير المؤكسج عبر الشريان الرئوي إلى الرئتين للتزود بالأكسجين.',
        factAr: 'الدورة الدموية الصغرى تربط القلب بالرئتين.',
        colorHex: '#1D4ED8',
        focusTarget: [-0.9, -0.5, 0.4],
        explodeOffset: [-1.0, -0.7, 0.3],
      },
      {
        id: 'left_atrium',
        labelAr: 'الأذين الأيسر',
        summaryAr: 'يستقبل الدم الغني بالأكسجين العائد من الرئتين عبر الأوردة الرئوية.',
        factAr: 'يتميز الدم المؤكسج بلونه الأحمر القاني.',
        colorHex: '#EF4444',
        focusTarget: [1.1, 1.3, 0.2],
        explodeOffset: [1.0, 0.6, 0.2],
      },
      {
        id: 'left_ventricle',
        labelAr: 'البطين الأيسر',
        summaryAr: 'أقوى حجرات القلب وأكثرها سمكاً، يضخ الدم المؤكسج إلى كافة أعضاء الجسم.',
        factAr: 'جدار البطين الأيسر أسمك بنحو 3 أضعاف من البطين الأيمن.',
        colorHex: '#B91C1C',
        focusTarget: [0.9, -0.6, 0.4],
        explodeOffset: [1.0, -0.7, 0.3],
      },
      {
        id: 'aorta',
        labelAr: 'الشريان الأورطي (الأبهر)',
        summaryAr: 'أكبر شريان في جسم الإنسان، يوزع الدم الغني بالأكسجين من البطين الأيسر لكل الجسم.',
        factAr: 'ينبض القلب نحو 100,000 مرة في اليوم الواحد.',
        colorHex: '#DC2626',
        focusTarget: [0.3, 2.7, 0],
        explodeOffset: [0.4, 1.3, 0],
      },
    ],
    steps: [
      {
        stepNumber: 1,
        titleAr: 'الجانب الأيمن: استقبال الدم وضخه للرئتين',
        narrationAr: 'يدخل الدم الفقير بالأكسجين للأذين الأيمن ثم البطين الأيمن ليذهب للرئتين ويتنقى.',
        highlightPartId: 'right_atrium',
        explodeFactor: 0,
      },
      {
        stepNumber: 2,
        titleAr: 'الجانب الأيسر: ضخ الدم المؤكسج',
        narrationAr: 'يعود الدم محملاً بالأكسجين للأذين الأيسر ثم إلى البطين الأيسر القوي.',
        highlightPartId: 'left_ventricle',
        explodeFactor: 0.4,
      },
      {
        stepNumber: 3,
        titleAr: 'التوزيع عبر الشريان الأورطي',
        narrationAr: 'يندفع الدم عبر الشريان الأورطي المقوّس ليصل بالغذاء والأكسجين لكل خلية في الجسم.',
        highlightPartId: 'aorta',
        explodeFactor: 0.55,
      },
    ],
  },

  electric_circuit: {
    id: 'preset-electric-circuit',
    templateId: 'electric_circuit',
    titleAr: 'الدائرة الكهربائية البسيطة',
    subtitleAr: 'مصدر الجهد والأسلاك والمفتاح والمصباح وحركة الشحنات',
    subjectTagAr: 'الفيزياء والكهرباء',
    descriptionAr:
      'استكشف مسار التيار الكهربائي المغلق وتعرف على دور البطارية والمفتاح والمقاومة في إضاءة المصباح.',
    backgroundHex: '#131C2B',
    accentHex: '#FACC15',
    cameraPosition: [0, 6.4, 9.6],
    cameraTarget: [0, 0.6, 0],
    visualizable: true,
    representationLevel: 'scientifically_accurate',
    representationNoteAr: 'نموذج فيزيائي لدائرة كهربائية مغلقة توضح عناصر الدائرة ومسار التيار.',
    parts: [
      {
        id: 'battery',
        labelAr: 'البطارية (مصدر الطاقة)',
        summaryAr: 'تحول الطاقة الكيميائية إلى طاقة كهربائية وتولد فرق جهد يدفع الإلكترونات في الدائرة.',
        factAr: 'للبطارية قطبان: موجب (+) وسالب (-).',
        colorHex: '#0F766E',
        focusTarget: [-3.2, 0.8, 0],
        explodeOffset: [-1.2, 0.8, 0],
      },
      {
        id: 'wires',
        labelAr: 'الأسلاك النحاسية الموصلة',
        summaryAr: 'مسار معدني من النحاس يسمح بمرور الشحنات الكهربائية بسهولة لمقاومته المنخفضة.',
        factAr: 'تُغطى الأسلاك بالبلاستيك العازل لحماية المستخدمين.',
        colorHex: '#D97706',
        focusTarget: [0, 0.4, 2.0],
        explodeOffset: [0, 0.4, 0.6],
      },
      {
        id: 'switch',
        labelAr: 'المفتاح الكهربائي',
        summaryAr: 'يتحكم في فتح الدائرة وإغلاقها؛ لا يمر التيار الكهربائي إلا عندما تكون الدائرة مغلقة.',
        factAr: 'فتح المفتاح يقطع المسار فيتوقف تدفق التيار فوراً.',
        colorHex: '#64748B',
        focusTarget: [0, 0.7, 2.3],
        explodeOffset: [0, 1.2, 1.0],
      },
      {
        id: 'bulb',
        labelAr: 'المصباح الكهربائي',
        summaryAr: 'يحول الطاقة الكهربائية إلى طاقة ضوئية وحرارية عند مرور التيار عبر فتيله.',
        factAr: 'تزداد شدة الإضاءة بزيادة القدرة الكهربائية المارة فيه.',
        colorHex: '#FACC15',
        focusTarget: [3.2, 1.3, 0],
        explodeOffset: [1.2, 1.2, 0],
      },
      {
        id: 'resistor',
        labelAr: 'المقاومة الكهربائية',
        summaryAr: 'عنصر ينظم شدة التيار المار في الدائرة لحماية المصباح والمكونات الحساسة.',
        factAr: 'يربط قانون أوم بين الجهد والتيار والمقاومة: الجهد = التيار × المقاومة.',
        colorHex: '#B45309',
        focusTarget: [0, 0.7, -2.3],
        explodeOffset: [0, 1.1, -1.0],
      },
    ],
    steps: [
      {
        stepNumber: 1,
        titleAr: 'مصدر فرق الجهد',
        narrationAr: 'تبدأ الدائرة من البطارية التي توفر القوة الدافعة الكهربائية لتحريك الشحنات.',
        highlightPartId: 'battery',
        explodeFactor: 0,
      },
      {
        stepNumber: 2,
        titleAr: 'إغلاق المسار وسريان التيار',
        narrationAr: 'عند إغلاق المفتاح تنتقل الشحنات عبر الأسلاك النحاسية وتنظم المقاومة شدتها.',
        highlightPartId: 'switch',
        explodeFactor: 0.3,
      },
      {
        stepNumber: 3,
        titleAr: 'تحويل الطاقة وإضاءة المصباح',
        narrationAr: 'يصل التيار إلى المصباح فيتوهج محولاً الطاقة الكهربائية إلى ضوء مرئي.',
        highlightPartId: 'bulb',
        explodeFactor: 0.45,
      },
    ],
  },
};

export const SCENE_CATALOG_LIST: InteractiveSceneSpec[] = Object.values(
  EDUCATIONAL_SCENE_CATALOG
);

function matchTemplateInText(text: string): PresetSceneTemplateId | null {
  const haystack = text.toLowerCase();
  if (/(قلب|شريان|وريد|أذين|بطين|دورة دموية|heart|circulat|blood)/.test(haystack)) {
    return 'human_heart';
  }
  if (
    /((?:^|[^\u0621-\u064A])(?:ال)?خلي[ةه]|نباتي|بلاستيد|ميتوكوندريا|بناء ضوئي|عضيات|cell|chloroplast)/.test(
      haystack
    )
  ) {
    return 'plant_cell';
  }
  if (
    /((?:^|[^\u0621-\u064A])(?:ال)?ذر[ةه]|إلكترون|بروتون|نيوترون|جزيء|ذري|atom|electron|proton)/.test(
      haystack
    )
  ) {
    return 'atom_model';
  }
  if (/(شمس|كوكب|كواكب|فضاء|فلك|قمر|المشتري|زحل|الأرض|المريخ|solar|planet)/.test(haystack)) {
    return 'solar_system';
  }
  if (/(دورة الماء|تبخر|تكاثف|هطول|مطر|سحب|مياه|محيط|water cycle|evaporat)/.test(haystack)) {
    return 'water_cycle';
  }
  if (/(كهرب|دائر[ةه]|تيار|بطاري|مصباح|مقاوم|أوم|شحن|circuit|electric|volt|ohm)/.test(haystack)) {
    return 'electric_circuit';
  }
  if (/(هندس|مجسم|مكعب|أسطوان|مخروط|هرم|كرة|حجم|مساح|رياضيات|كسور|أشكال|geometry|cube|sphere)/.test(haystack)) {
    return 'geometry_solids';
  }
  return null;
}

export function resolveSceneTemplateForLesson(params: {
  lessonTitle?: string;
  subjectTitle?: string;
  explanation?: string;
}): PresetSceneTemplateId {
  const titleMatch = matchTemplateInText(params.lessonTitle || '');
  if (titleMatch) return titleMatch;

  const combinedMatch = matchTemplateInText(
    `${params.subjectTitle || ''} ${params.explanation || ''}`
  );
  if (combinedMatch) return combinedMatch;

  const haystack = `${params.lessonTitle || ''} ${params.subjectTitle || ''} ${params.explanation || ''}`
    .toLowerCase();
  if (/(كيمياء)/.test(haystack)) return 'atom_model';
  if (/(فيزياء)/.test(haystack)) return 'electric_circuit';
  if (/(أحياء)/.test(haystack)) return 'plant_cell';

  return 'water_cycle';
}

const VALID_SHAPES: PrimitiveShape[] = [
  'sphere',
  'ellipsoid',
  'box',
  'cylinder',
  'tapered_cylinder',
  'cone',
  'torus',
  'capsule',
  'octahedron',
  'ring',
  'dome',
  'prism',
  'tube',
  'lathe',
];

const VALID_MATERIAL_PRESETS: MaterialPreset[] = [
  'organic',
  'metallic',
  'glass',
  'matte',
  'rocky',
  'water',
  'leaf',
  'glow',
  'ceramic',
];

const VALID_ANIM_KINDS: PartAnimationKind[] = [
  'none',
  'pulse',
  'breathe',
  'spin',
  'orbit',
  'oscillate',
  'rise',
  'bob',
];

const VALID_FLOW_KINDS: SceneFlowPath['processKind'][] = [
  'airflow',
  'blood_oxygenated',
  'blood_deoxygenated',
  'electrons',
  'water_flow',
  'vapor',
  'nutrients',
  'light',
  'signal',
  'custom',
];

const VALID_SIM_AFFECTS: SceneSimulationControl['affects'][] = [
  'animation_speed',
  'flow_speed',
  'breathe_amplitude',
  'explode',
];

const FALLBACK_PALETTE = [
  '#0F766E',
  '#0284C7',
  '#D97706',
  '#7C3AED',
  '#DC2626',
  '#059669',
  '#E11D48',
  '#4F46E5',
];

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeVec3(
  raw: unknown,
  min: number,
  max: number,
  fallback: [number, number, number]
): [number, number, number] {
  if (!Array.isArray(raw) || raw.length < 3) return fallback;
  return [
    clampNum(raw[0], min, max, fallback[0]),
    clampNum(raw[1], min, max, fallback[1]),
    clampNum(raw[2], min, max, fallback[2]),
  ];
}

function sanitizeHex(raw: unknown, fallback: string): string {
  const str = String(raw || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(str) ? str : fallback;
}

const SHAPE_ALIASES: Record<string, PrimitiveShape> = {
  cube: 'box',
  cuboid: 'box',
  rectangular_prism: 'box',
  rounded_box: 'box',
  plate: 'box',
  rod: 'cylinder',
  wire: 'tube',
  pipe: 'tube',
  curve: 'tube',
  path: 'tube',
  vessel: 'tube',
  branch: 'tube',
  hemisphere: 'dome',
  half_sphere: 'dome',
  arch: 'dome',
  oval: 'ellipsoid',
  egg: 'ellipsoid',
  lobe: 'ellipsoid',
  disc: 'ring',
  disk: 'ring',
  circle: 'ring',
  pyramid: 'cone',
  square_pyramid: 'cone',
  triangular_pyramid: 'cone',
  tetrahedron: 'cone',
  frustum: 'tapered_cylinder',
  truncated_cone: 'tapered_cylinder',
  pill: 'capsule',
  hexagonal_prism: 'prism',
  triangular_prism: 'prism',
};

function resolvePrimitiveShape(rawObj: Record<string, unknown>): PrimitiveShape {
  const candidate = String(
    rawObj.shape ?? rawObj.type ?? rawObj.kind ?? rawObj.geometry ?? ''
  )
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_');

  if (VALID_SHAPES.includes(candidate as PrimitiveShape)) {
    return candidate as PrimitiveShape;
  }
  if (candidate && candidate in SHAPE_ALIASES) {
    return SHAPE_ALIASES[candidate];
  }
  if (Array.isArray(rawObj.tubePoints) && rawObj.tubePoints.length >= 2) {
    return 'tube';
  }
  if (Array.isArray(rawObj.latheProfile) && rawObj.latheProfile.length >= 3) {
    return 'lathe';
  }
  return 'sphere';
}

function sanitizeSubElement(
  raw: unknown,
  defaultColor: string,
  defaultPreset?: MaterialPreset
): SceneSubElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  const shape = resolvePrimitiveShape(e);

  const rawPreset = String(e.materialPreset || '').toLowerCase().trim() as MaterialPreset;
  const materialPreset: MaterialPreset | undefined = VALID_MATERIAL_PRESETS.includes(rawPreset)
    ? rawPreset
    : defaultPreset;

  // Accept explicit scale OR dimension shortcuts (radius/width/height/depth)
  let fallbackScale: [number, number, number] = [1, 1, 1];
  if (!Array.isArray(e.scale)) {
    const r = typeof e.radius === 'number' && Number.isFinite(e.radius) ? e.radius : null;
    const w = typeof e.width === 'number' && Number.isFinite(e.width) ? e.width : null;
    const h = typeof e.height === 'number' && Number.isFinite(e.height) ? e.height : null;
    const d = typeof e.depth === 'number' && Number.isFinite(e.depth) ? e.depth : null;
    if (r !== null || w !== null || h !== null || d !== null) {
      fallbackScale = [
        clampNum(w ?? (r !== null ? r * 1.6 : 1), 0.12, 3.6, 1),
        clampNum(h ?? (r !== null ? r * 1.6 : 1), 0.12, 3.6, 1),
        clampNum(d ?? (r !== null ? r * 1.6 : 1), 0.12, 3.6, 1),
      ];
    }
  }

  const sub: SceneSubElement = {
    shape,
    position: sanitizeVec3(e.position, -5.5, 5.5, [0, 0, 0]),
    scale: sanitizeVec3(e.scale, 0.12, 3.6, fallbackScale),
    rotation: sanitizeVec3(e.rotation, -Math.PI * 2, Math.PI * 2, [0, 0, 0]),
    colorHex: e.colorHex ? sanitizeHex(e.colorHex, defaultColor) : defaultColor,
    emissiveHex: e.emissiveHex ? sanitizeHex(e.emissiveHex, '#000000') : undefined,
    metalness: e.metalness !== undefined ? clampNum(e.metalness, 0, 0.9, 0.14) : undefined,
    roughness: e.roughness !== undefined ? clampNum(e.roughness, 0.1, 0.98, 0.45) : undefined,
    opacity: e.opacity !== undefined ? clampNum(e.opacity, 0.15, 1, 1) : 1,
    materialPreset,
  };

  if (shape === 'tube') {
    const rawPts = Array.isArray(e.tubePoints)
      ? e.tubePoints.slice(0, 14)
      : Array.isArray(e.points)
        ? e.points.slice(0, 14)
        : [];
    const pts: Array<[number, number, number]> = [];
    for (const pt of rawPts) {
      if (Array.isArray(pt) && pt.length >= 3) {
        pts.push(sanitizeVec3(pt, -6, 6, [0, 0, 0]));
      }
    }
    if (pts.length >= 2) {
      sub.tubePoints = pts;
      sub.tubeRadius = clampNum(e.tubeRadius ?? e.radius, 0.04, 0.85, 0.16);
    } else {
      // Degenerate tube falls back cleanly to a capsule
      sub.shape = 'capsule';
    }
  }

  if (shape === 'lathe') {
    const rawProfile = Array.isArray(e.latheProfile)
      ? e.latheProfile.slice(0, 16)
      : Array.isArray(e.profile)
        ? e.profile.slice(0, 16)
        : [];
    const profile: Array<[number, number]> = [];
    for (const pair of rawProfile) {
      if (Array.isArray(pair) && pair.length >= 2) {
        profile.push([
          clampNum(pair[0], 0.02, 2.6, 0.5),
          clampNum(pair[1], -2.8, 2.8, 0),
        ]);
      }
    }
    if (profile.length >= 3) {
      sub.latheProfile = profile;
    } else {
      sub.shape = 'ellipsoid';
    }
  }

  if (shape === 'tapered_cylinder') {
    sub.topRadiusRatio = clampNum(e.topRadiusRatio, 0.15, 2.5, 0.65);
  }

  if (shape === 'prism' || shape === 'cone') {
    const rawCandidate = String(e.shape ?? e.type ?? e.kind ?? '').toLowerCase();
    if (e.radialSegments !== undefined) {
      sub.radialSegments = Math.round(clampNum(e.radialSegments, 3, 28, shape === 'prism' ? 6 : 28));
    } else if (rawCandidate.includes('square_pyramid') || rawCandidate === 'pyramid') {
      sub.radialSegments = 4;
    } else if (rawCandidate.includes('triangular') || rawCandidate.includes('tetrahedron')) {
      sub.radialSegments = 3;
    } else if (shape === 'prism') {
      sub.radialSegments = 6;
    }
  }

  return sub;
}

function computeAutoCamera(parts: ScenePartInfo[]): {
  cameraPosition: [number, number, number];
  cameraTarget: [number, number, number];
} {
  if (parts.length === 0) {
    return { cameraPosition: [0, 5.2, 10.5], cameraTarget: [0, 1.8, 0] };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const p of parts) {
    const base = p.position ?? p.focusTarget ?? [0, 1.5, 0];
    const pts: Array<[number, number, number]> = [base];
    if (Array.isArray(p.elements)) {
      for (const el of p.elements) {
        pts.push([base[0] + el.position[0], base[1] + el.position[1], base[2] + el.position[2]]);
      }
    }
    for (const [x, y, z] of pts) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }

  const cx = (minX + maxX) * 0.5;
  const cy = Math.max(0.8, (minY + maxY) * 0.5);
  const cz = (minZ + maxZ) * 0.5;
  const span = Math.max(2.8, maxX - minX, maxY - minY, maxZ - minZ);
  const dist = clampNum(span * 1.65 + 3.2, 7.5, 16.5, 10.5);

  return {
    cameraTarget: [Number(cx.toFixed(2)), Number(cy.toFixed(2)), Number(cz.toFixed(2))],
    cameraPosition: [
      Number((cx + dist * 0.28).toFixed(2)),
      Number(clampNum(cy + dist * 0.42, 2.8, 12, 5.4).toFixed(2)),
      Number((cz + dist * 0.94).toFixed(2)),
    ],
  };
}

export function buildNonVisualizableSceneSpec(params: {
  lessonTitle: string;
  subjectTagAr?: string;
  reasonAr: string;
  alternativeTitleAr?: string;
  alternativeSummaryAr?: string;
  alternativePointsAr?: string[];
  lessonId?: number | null;
  gradeLevelAr?: string;
}): InteractiveSceneSpec {
  return {
    id: `ai-nonviz-${Date.now()}`,
    templateId: 'dynamic_blueprint',
    titleAr: params.lessonTitle || 'توضيح تعليمي بديل',
    subtitleAr: 'هذا المفهوم يُفهم بشكل أفضل عبر الشرح التفاعلي والأمثلة النصية والصوتية',
    subjectTagAr: params.subjectTagAr || 'مفهوم غير مجسّم',
    descriptionAr: params.reasonAr,
    backgroundHex: '#F8FAFC',
    accentHex: '#0F766E',
    cameraPosition: [0, 5, 10],
    cameraTarget: [0, 1.5, 0],
    parts: [],
    steps: [],
    flowPaths: [],
    simulationControls: [],
    generatedByAi: true,
    dynamicBlueprintVersion: 2,
    visualizable: false,
    notVisualizableReasonAr: params.reasonAr,
    alternativeTitleAr: params.alternativeTitleAr || `خريطة فهم سريعة: ${params.lessonTitle}`,
    alternativeSummaryAr:
      params.alternativeSummaryAr ||
      'لأن هذا الدرس يعتمد على مهارات لغوية أو مفاهيم مجردة لا يمثلها مجسم ثلاثي الأبعاد بدقة، أعددنا لك النقاط الجوهرية التالية بدلاً من عرض نموذج غير مرتبط.',
    alternativePointsAr:
      params.alternativePointsAr && params.alternativePointsAr.length > 0
        ? params.alternativePointsAr
        : [
            'راجع أهداف الدرس الأساسية والأمثلة المحلولة خطوة بخطوة.',
            'استخدم «الشرح الصوتي المباشر» للاستماع إلى النطق والتطبيقات العملية.',
            'جرّب «اختبرني الآن» للتحقق من إتقانك لمهارات الدرس.',
          ],
    representationLevel: 'simplified_illustration',
    representationNoteAr: 'تم توضيح عدم ملاءمة التمثيل ثلاثي الأبعاد بصدق بدلاً من عرض مجسم غير ذي صلة.',
    lessonId: params.lessonId ?? null,
    gradeLevelAr: params.gradeLevelAr,
  };
}

export function sanitizeAiSceneSpec(
  raw: unknown,
  fallbackLessonTitle = 'نموذج تعليمي ثلاثي الأبعاد',
  context?: {
    lessonId?: number | null;
    gradeLevelAr?: string;
    subjectTagAr?: string;
    sourceImageUsed?: boolean;
  }
): InteractiveSceneSpec {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  // 1. Honest non-visualizable response (never substitute an unrelated 3D model!)
  if (obj.visualizable === false) {
    const reason =
      String(obj.notVisualizableReasonAr || obj.descriptionAr || '').trim() ||
      'هذا الدرس يركز على مهارات نصية أو لغوية مجردة لا يعبر عنها نموذج علمي ثلاثي الأبعاد بشكل دقيق.';
    const altPoints = Array.isArray(obj.alternativePointsAr)
      ? obj.alternativePointsAr.map((p) => String(p || '').trim()).filter(Boolean).slice(0, 6)
      : [];
    return buildNonVisualizableSceneSpec({
      lessonTitle: String(obj.titleAr || fallbackLessonTitle).trim(),
      subjectTagAr: String(obj.subjectTagAr || context?.subjectTagAr || 'شرح تعليمي بديل').trim(),
      reasonAr: reason,
      alternativeTitleAr: obj.alternativeTitleAr ? String(obj.alternativeTitleAr).trim() : undefined,
      alternativeSummaryAr: obj.alternativeSummaryAr
        ? String(obj.alternativeSummaryAr).trim()
        : undefined,
      alternativePointsAr: altPoints,
      lessonId: context?.lessonId ?? null,
      gradeLevelAr: context?.gradeLevelAr,
    });
  }

  // 2. If explicitly requesting a legacy catalog template WITHOUT custom parts
  const requestedTemplate = String(obj.templateId || 'dynamic_blueprint').trim() as SceneTemplateId;
  const rawParts = Array.isArray(obj.parts) ? obj.parts.slice(0, 14) : [];

  if (
    rawParts.length === 0 &&
    requestedTemplate !== 'dynamic_blueprint' &&
    requestedTemplate !== 'custom_assembly' &&
    requestedTemplate in EDUCATIONAL_SCENE_CATALOG
  ) {
    const base = EDUCATIONAL_SCENE_CATALOG[requestedTemplate as PresetSceneTemplateId];
    return {
      ...base,
      id: `ai-${requestedTemplate}-${Date.now()}`,
      titleAr: String(obj.titleAr || '').trim() || base.titleAr,
      subtitleAr: String(obj.subtitleAr || '').trim() || base.subtitleAr,
      descriptionAr: String(obj.descriptionAr || '').trim() || base.descriptionAr,
      generatedByAi: true,
      dynamicBlueprintVersion: 2,
      visualizable: true,
      lessonId: context?.lessonId ?? null,
      gradeLevelAr: context?.gradeLevelAr,
    };
  }

  // 3. Dynamic multi-part procedural 3D blueprint
  const seenIds = new Set<string>();
  const cleanParts: ScenePartInfo[] = rawParts.map((item, idx) => {
    const p = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const shape = resolvePrimitiveShape(p);
    const angle = (idx / Math.max(1, rawParts.length)) * Math.PI * 2;
    const defaultPos: [number, number, number] =
      idx === 0
        ? [0, 1.8, 0]
        : [
            Number((Math.cos(angle) * 2.4).toFixed(2)),
            Number((1.4 + (idx % 3) * 0.65).toFixed(2)),
            Number((Math.sin(angle) * 2.2).toFixed(2)),
          ];
    const pos = sanitizeVec3(p.position, -6, 6, defaultPos);
    const colorHex = sanitizeHex(p.colorHex, FALLBACK_PALETTE[idx % FALLBACK_PALETTE.length]);

    let baseId =
      String(p.id || `part_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '') || `part_${idx + 1}`;
    if (seenIds.has(baseId)) {
      baseId = `${baseId}_${idx + 1}`;
    }
    seenIds.add(baseId);

    const rawPreset = String(p.materialPreset || '').toLowerCase().trim() as MaterialPreset;
    const materialPreset: MaterialPreset = VALID_MATERIAL_PRESETS.includes(rawPreset)
      ? rawPreset
      : 'matte';

    const rawElements = Array.isArray(p.elements) ? p.elements.slice(0, 6) : [];
    const cleanElements: SceneSubElement[] = rawElements
      .map((el) => sanitizeSubElement(el, colorHex, materialPreset))
      .filter((el): el is SceneSubElement => el !== null);

    // Parse animation spec
    let animation: ScenePartAnimation | undefined;
    if (p.animation && typeof p.animation === 'object') {
      const a = p.animation as Record<string, unknown>;
      const kind = String(a.kind || 'none').toLowerCase().trim() as PartAnimationKind;
      if (VALID_ANIM_KINDS.includes(kind) && kind !== 'none') {
        const axisRaw = String(a.axis || 'y').toLowerCase();
        animation = {
          kind,
          speed: clampNum(a.speed, 0.1, 6, 1.0),
          amplitude: clampNum(a.amplitude, 0.02, 1.5, 0.08),
          axis: axisRaw === 'x' || axisRaw === 'z' ? axisRaw : 'y',
          orbitRadius: a.orbitRadius !== undefined ? clampNum(a.orbitRadius, 0.5, 6.5, 2.2) : undefined,
          phaseOffset: a.phaseOffset !== undefined ? clampNum(a.phaseOffset, 0, Math.PI * 2, idx * 0.5) : idx * 0.5,
        };
      }
    } else if (p.orbitRadius && p.orbitSpeed) {
      animation = {
        kind: 'orbit',
        speed: clampNum(p.orbitSpeed, 0.1, 3, 0.6),
        amplitude: 0,
        orbitRadius: clampNum(p.orbitRadius, 0.5, 6.5, 2.5),
        phaseOffset: idx * 0.7,
      };
    }

    const scale = sanitizeVec3(p.scale, 0.2, 3.2, [1, 1, 1]);
    const labelAnchor = p.labelAnchor
      ? sanitizeVec3(p.labelAnchor, -6.5, 6.5, [pos[0], pos[1] + 0.8, pos[2]])
      : ([pos[0], Number((pos[1] + 0.75 * scale[1]).toFixed(2)), pos[2]] as [number, number, number]);

    return {
      id: baseId,
      labelAr: String(p.labelAr || `الجزء ${idx + 1}`).trim(),
      summaryAr:
        String(p.summaryAr || 'عنصر علمي تفاعلي داخل النموذج لتوضيح المفهوم.').trim(),
      functionAr: p.functionAr ? String(p.functionAr).trim() : undefined,
      factAr: p.factAr ? String(p.factAr).trim() : undefined,
      colorHex,
      focusTarget: pos,
      explodeOffset: sanitizeVec3(p.explodeOffset, -3.5, 3.5, [
        Number((pos[0] * 0.42).toFixed(2)),
        Number((0.55 + (idx % 3) * 0.25).toFixed(2)),
        Number((pos[2] * 0.42).toFixed(2)),
      ]),
      labelAnchor,
      materialPreset,
      animation,
      elements: cleanElements.length > 0 ? cleanElements : undefined,
      shape,
      position: pos,
      scale,
      rotation: sanitizeVec3(p.rotation, -Math.PI * 2, Math.PI * 2, [0, 0, 0]),
      metalness: clampNum(p.metalness, 0, 0.85, materialPreset === 'metallic' ? 0.72 : 0.15),
      roughness: clampNum(
        p.roughness,
        0.12,
        0.95,
        materialPreset === 'glass' || materialPreset === 'water'
          ? 0.18
          : materialPreset === 'rocky'
            ? 0.84
            : 0.42
      ),
      emissiveHex: p.emissiveHex ? sanitizeHex(p.emissiveHex, '#000000') : undefined,
      orbitRadius: p.orbitRadius !== undefined ? clampNum(p.orbitRadius, 0, 6, 0) : 0,
      orbitSpeed: p.orbitSpeed !== undefined ? clampNum(p.orbitSpeed, 0, 2.5, 0) : 0,
    };
  });

  // Honest fallback if AI produced fewer than 2 valid parts: never substitute an unrelated preset!
  if (cleanParts.length < 2) {
    return buildNonVisualizableSceneSpec({
      lessonTitle: String(obj.titleAr || fallbackLessonTitle).trim(),
      subjectTagAr: String(obj.subjectTagAr || context?.subjectTagAr || 'مفهوم تعليمي').trim(),
      reasonAr:
        'تعذر بناء مجسم ثلاثي الأبعاد مكتمل العناصر لهذا الطلب حالياً. يمكنك إعادة المحاولة بوصف المكونات العلمية المطلوبة أو استخدام الشرح التفاعلي.',
      lessonId: context?.lessonId ?? null,
      gradeLevelAr: context?.gradeLevelAr,
    });
  }

  // Sanitize animated flow paths (airflow, blood flow, electric current, water flow, etc.)
  const rawFlows = Array.isArray(obj.flowPaths) ? obj.flowPaths.slice(0, 6) : [];
  const cleanFlowPaths: SceneFlowPath[] = [];
  rawFlows.forEach((fpRaw, idx) => {
    if (!fpRaw || typeof fpRaw !== 'object') return;
    const fp = fpRaw as Record<string, unknown>;
    const rawPts = Array.isArray(fp.points) ? fp.points.slice(0, 14) : [];
    const pts: Array<[number, number, number]> = [];
    for (const pt of rawPts) {
      if (Array.isArray(pt) && pt.length >= 3) {
        pts.push(sanitizeVec3(pt, -6, 6, [0, 1.5, 0]));
      }
    }
    if (pts.length < 2) return;
    const kindRaw = String(fp.processKind || 'custom').toLowerCase().trim() as SceneFlowPath['processKind'];
    const processKind = VALID_FLOW_KINDS.includes(kindRaw) ? kindRaw : 'custom';
    cleanFlowPaths.push({
      id: String(fp.id || `flow_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '') || `flow_${idx + 1}`,
      labelAr: String(fp.labelAr || 'مسار تدفق').trim(),
      processKind,
      points: pts,
      colorHex: sanitizeHex(fp.colorHex, '#38BDF8'),
      particleCount: Math.round(clampNum(fp.particleCount, 4, 24, 10)),
      speed: clampNum(fp.speed, 0.1, 2.5, 0.45),
      radius: clampNum(fp.radius, 0.04, 0.22, 0.09),
      showTube: fp.showTube !== false,
      tubeColorHex: fp.tubeColorHex ? sanitizeHex(fp.tubeColorHex, '#94A3B8') : undefined,
      tubeOpacity: clampNum(fp.tubeOpacity, 0.1, 0.75, 0.28),
    });
  });

  // Sanitize interactive simulation controls
  const rawControls = Array.isArray(obj.simulationControls) ? obj.simulationControls.slice(0, 2) : [];
  const cleanControls: SceneSimulationControl[] = [];
  rawControls.forEach((ctrlRaw, idx) => {
    if (!ctrlRaw || typeof ctrlRaw !== 'object') return;
    const c = ctrlRaw as Record<string, unknown>;
    const affectsRaw = String(c.affects || 'animation_speed').trim() as SceneSimulationControl['affects'];
    const affects = VALID_SIM_AFFECTS.includes(affectsRaw) ? affectsRaw : 'animation_speed';
    const min = clampNum(c.min, 0.2, 2, 0.4);
    const max = clampNum(c.max, min + 0.4, 3.0, 2.4);
    cleanControls.push({
      id: String(c.id || `sim_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '') || `sim_${idx + 1}`,
      labelAr: String(c.labelAr || 'سرعة المحاكاة').trim(),
      descriptionAr: String(c.descriptionAr || 'عدّل القيمة لملاحظة أثر التغيير على العملية العلمية.').trim(),
      min,
      max,
      defaultValue: clampNum(c.defaultValue, min, max, 1.0),
      unitAr: String(c.unitAr || '×').trim(),
      affects,
    });
  });

  // Sanitize guided steps
  const rawSteps = Array.isArray(obj.steps) ? obj.steps.slice(0, 6) : [];
  const cleanSteps: SceneGuidedStep[] =
    rawSteps.length > 0
      ? rawSteps.map((st, idx) => {
          const s = (st && typeof st === 'object' ? st : {}) as Record<string, unknown>;
          const partId = String(s.highlightPartId || '');
          const matched = cleanParts.some((p) => p.id === partId)
            ? partId
            : cleanParts[idx % cleanParts.length].id;
          return {
            stepNumber: idx + 1,
            titleAr: String(s.titleAr || `الخطوة ${idx + 1}`).trim(),
            narrationAr: String(s.narrationAr || cleanParts[idx % cleanParts.length].summaryAr).trim(),
            highlightPartId: matched,
            explodeFactor: clampNum(s.explodeFactor, 0, 0.85, idx === 0 ? 0 : 0.3),
          };
        })
      : cleanParts.slice(0, 4).map((part, idx) => ({
          stepNumber: idx + 1,
          titleAr: part.labelAr,
          narrationAr: part.functionAr ? `${part.summaryAr} ${part.functionAr}` : part.summaryAr,
          highlightPartId: part.id,
          explodeFactor: idx === 0 ? 0 : 0.3,
        }));

  const autoCam = computeAutoCamera(cleanParts);
  const repRaw = String(obj.representationLevel || '').trim();
  const representationLevel: RepresentationLevel =
    repRaw === 'scientifically_accurate'
      ? 'scientifically_accurate'
      : 'simplified_illustration';

  const hasCompositeElements = cleanParts.some((p) => Array.isArray(p.elements) && p.elements.length > 0);
  const templateId: SceneTemplateId =
    requestedTemplate === 'custom_assembly' && !hasCompositeElements && cleanFlowPaths.length === 0
      ? 'custom_assembly'
      : 'dynamic_blueprint';

  return {
    id: `ai-dynamic-${Date.now()}`,
    templateId,
    titleAr: String(obj.titleAr || fallbackLessonTitle).trim(),
    subtitleAr:
      String(obj.subtitleAr || 'نموذج علمي ثلاثي الأبعاد مُولَّد ديناميكياً من محتوى الدرس').trim(),
    subjectTagAr: String(obj.subjectTagAr || context?.subjectTagAr || 'نموذج علمي تفاعلي').trim(),
    descriptionAr:
      String(obj.descriptionAr || 'اضغط على أي جزء في النموذج أو على التسميات لاستكشاف تركيبه ووظيفته العلمية.').trim(),
    backgroundHex: sanitizeHex(obj.backgroundHex, '#EAF2F8'),
    accentHex: sanitizeHex(obj.accentHex, '#0F766E'),
    cameraPosition: Array.isArray(obj.cameraPosition) && obj.cameraPosition.length >= 3
      ? sanitizeVec3(obj.cameraPosition, -16, 16, autoCam.cameraPosition)
      : autoCam.cameraPosition,
    cameraTarget: Array.isArray(obj.cameraTarget) && obj.cameraTarget.length >= 3
      ? sanitizeVec3(obj.cameraTarget, -5, 5, autoCam.cameraTarget)
      : autoCam.cameraTarget,
    parts: cleanParts,
    steps: cleanSteps,
    flowPaths: cleanFlowPaths,
    simulationControls: cleanControls,
    generatedByAi: true,
    dynamicBlueprintVersion: 2,
    visualizable: true,
    representationLevel,
    representationNoteAr:
      String(obj.representationNoteAr || '').trim() ||
      (representationLevel === 'scientifically_accurate'
        ? 'تمثيل علمي دقيق للبنية والمكونات والعلاقات الوظيفية الواردة في الدرس.'
        : 'تمثيل تعليمي مبسّط يوضح المكونات والعلاقات الأساسية بما يناسب الصف الدراسي.'),
    sourceImageUsed: Boolean(obj.sourceImageUsed || context?.sourceImageUsed),
    sourceImageSummaryAr: obj.sourceImageSummaryAr
      ? String(obj.sourceImageSummaryAr).trim()
      : undefined,
    lessonId: context?.lessonId ?? null,
    gradeLevelAr: context?.gradeLevelAr,
    scientificConceptAr: obj.scientificConceptAr
      ? String(obj.scientificConceptAr).trim()
      : undefined,
  };
}
