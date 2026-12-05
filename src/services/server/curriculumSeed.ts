import { and, asc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  academicTerms,
  assessmentQuestions,
  assessments,
  enrollments,
  gradeLevels,
  lessons,
  questions,
  studentProfiles,
  subjects,
  units,
  users,
} from '../../db/schema.ts';

interface SeedQuestionSpec {
  type: 'mcq' | 'true_false';
  prompt: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  skillTag: string;
  difficulty: 'easy' | 'medium' | 'hard';
}

interface SeedLessonSpec {
  title: string;
  description: string;
  objectives: string[];
  explanation: string;
  definitions: Array<{ term: string; definition: string }>;
  examples: Array<{ title: string; content: string }>;
  activities: Array<{ title: string; prompt: string; type: string }>;
  estimatedMinutes: number;
  questions: SeedQuestionSpec[];
}

interface SeedSubjectSpec {
  gradeOrder: number;
  termNumber: 1 | 2;
  title: string;
  description: string;
  icon: string;
  color: string;
  unitTitle: string;
  unitObjective: string;
  lessons: SeedLessonSpec[];
}

const CORE_CURRICULA_SEEDS: SeedSubjectSpec[] = [
  // Grade 1 — Term 1 (Active for ياسين and Grade 1 learners)
  {
    gradeOrder: 1,
    termNumber: 1,
    title: 'لغتي الجميلة',
    description: 'تأسيس مهارات القراءة والكتابة والحروف الهجائية والحركات القصيرة للصف الأول.',
    icon: 'BookOpen',
    color: '#0F766E',
    unitTitle: 'الوحدة الأولى: أسرتي وحروفي',
    unitObjective: 'تمييز الحروف الهجائية بأصواتها القصيرة وتركيب كلمات ثلاثية بسيطة.',
    lessons: [
      {
        title: 'الحروف الهجائية والحركات القصيرة (الفتحة والضمة والكسرة)',
        description: 'التعرف على صوت الحرف مع الحركات الثلاث القصيرة وقراءة كلمات مألوفة.',
        objectives: [
          'نطق الحروف م، ب، ل، د مع الفتحة والضمة والكسرة نطقاً صحيحاً',
          'التمييز البصري والسمعي بين الحركات القصيرة الثلاث',
          'قراءة كلمات بسيطة من ثلاثة أحرف مثل: مَدَرَ، بَلَدُ',
        ],
        explanation:
          'الحركات القصيرة هي علامات توضع فوق الحرف أو تحته لتحدد صوته. الفتحة (ـَ) نفتح بها الفم مثل: مَ، بَ. الضمة (ـُ) نضم بها الشفتين مثل: مُ، بُ. والكسرة (ـِ) توضع تحت الحرف ونخفض بها الصوت مثل: مِ، بِ. عندما نجمع حروفاً محركة نحصل على كلمات جميلة نقرؤها بسهولة.',
        definitions: [
          { term: 'الفتحة (ـَ)', definition: 'شرطة مائلة فوق الحرف تُنطق بفتح الفم.' },
          { term: 'الضمة (ـُ)', definition: 'واو صغيرة فوق الحرف تُنطق بضم الشفتين.' },
          { term: 'الكسرة (ـِ)', definition: 'شرطة مائلة تحت الحرف تُنطق بخفض الصوت.' },
        ],
        examples: [
          { title: 'مثال حرف الميم', content: 'مَ (مَدرسة) — مُ (مُعلم) — مِ (مِفتاح).' },
          { title: 'مثال حرف الباء', content: 'بَ (بَيت) — بُ (بُستان) — بِ (بِنت).' },
        ],
        activities: [
          {
            title: 'نشاط نطق الحركات',
            prompt: 'اقرأ بصوت واضح: مَ، مُ، مِ ثم اذكر كلمة تبدأ بكل صوت.',
            type: 'interactive',
          },
        ],
        estimatedMinutes: 15,
        questions: [
          {
            type: 'mcq',
            prompt: 'أين توضع حركة الكسرة بالنسبة للحرف؟',
            options: ['تحت الحرف', 'فوق الحرف', 'بجانب الحرف', 'في نهاية الجملة'],
            correctAnswer: 'تحت الحرف',
            explanation: 'الكسرة هي الحركة القصيرة الوحيدة التي تُكتب أسفل الحرف.',
            skillTag: 'الحركات القصيرة',
            difficulty: 'easy',
          },
          {
            type: 'true_false',
            prompt: 'تُنطق الضمة بضم الشفتين مثل الصوت (مُ) في كلمة مُعلم.',
            options: ['صواب', 'خطأ'],
            correctAnswer: 'صواب',
            explanation: 'الضمة تُنطق بضم الشفتين وتُرسم كواو صغيرة فوق الحرف.',
            skillTag: 'الأصوات القصيرة',
            difficulty: 'easy',
          },
        ],
      },
    ],
  },
  {
    gradeOrder: 1,
    termNumber: 1,
    title: 'الرياضيات الممتعة',
    description: 'العد والجمع والطرح والأشكال الهندسية البسيطة للصف الأول الابتدائي.',
    icon: 'Calculator',
    color: '#0284C7',
    unitTitle: 'الوحدة الأولى: الأعداد والأشكال الهندسية',
    unitObjective: 'إتقان الجمع البسيط والتعرف على المجسمات والأشكال في البيئة.',
    lessons: [
      {
        title: 'المجسمات الهندسية في حياتنا (المكعب والكرة والأسطوانة)',
        description: 'التعرف على المجسمات ثلاثية الأبعاد وخصائصها البسيطة ومطابقتها بأشياء يومية.',
        objectives: [
          'التمييز بين المكعب والكرة والأسطوانة والمخروط',
          'ذكر مثال من البيئة المحيطة لكل مجسم هندسي',
        ],
        explanation:
          'تحيط بنا مجسمات ثلاثية الأبعاد في كل مكان. المكعب له 6 أوجه مربعة متساوية مثل صندوق الهدايا وحجر النرد. الكرة مستديرة بالكامل وتتدحرج في كل الاتجاهات مثل كرة القدم. الأسطوانة لها قاعدتان دائريتان مثل علبة العصير. والمخروط له قاعدة دائرية وقمة مدببة مثل قبعة الحفلة.',
        definitions: [
          { term: 'المكعب', definition: 'مجسم له 6 أوجه مربعة متطابقة.' },
          { term: 'الكرة', definition: 'مجسم مستدير ليس له أوجه مستوية ويتدحرج بسهولة.' },
          { term: 'الأسطوانة', definition: 'مجسم له قاعدتان دائريتان وسطح منحني.' },
        ],
        examples: [
          { title: 'أمثلة من المنزل', content: 'حجر النرد = مكعب، البرتقالة = كرة، كوب الماء = أسطوانة.' },
        ],
        activities: [
          {
            title: 'استكشف المجسمات ثلاثية الأبعاد',
            prompt: 'افتح المختبر ثلاثي الأبعاد واضغط على المكعب والكرة والأسطوانة للمقارنة بينها.',
            type: '3d_lab',
          },
        ],
        estimatedMinutes: 15,
        questions: [
          {
            type: 'mcq',
            prompt: 'أي مجسم له 6 أوجه مربعة متساوية؟',
            options: ['المكعب', 'الكرة', 'المخروط', 'الدائرة'],
            correctAnswer: 'المكعب',
            explanation: 'المكعب يتكون من 6 أوجه مربعة متطابقة تماماً.',
            skillTag: 'المجسمات الهندسية',
            difficulty: 'easy',
          },
          {
            type: 'true_false',
            prompt: 'تستطيع الكرة أن تتدحرج لأن سطحها منحنٍ بالكامل دون أوجه مستوية.',
            options: ['صواب', 'خطأ'],
            correctAnswer: 'صواب',
            explanation: 'الكرة ليس لها أوجه أو أحرف أو رؤوس لذا تتدحرج بحرية.',
            skillTag: 'خصائص المجسمات',
            difficulty: 'easy',
          },
        ],
      },
    ],
  },

  // Grade 5 — Term 1 & Term 2 (Active for محمد and Grade 5 learners)
  {
    gradeOrder: 5,
    termNumber: 1,
    title: 'العلوم الطبيعية',
    description: 'دورة الماء والخلية النباتية والمجموعة الشمسية وتفاعلات البيئة للصف الخامس.',
    icon: 'FlaskConical',
    color: '#0F766E',
    unitTitle: 'الوحدة الأولى: الأنظمة البيئية والفضاء',
    unitObjective: 'فهم دورة الماء في الطبيعة وتركيب الخلية النباتية ونظام المجموعة الشمسية.',
    lessons: [
      {
        title: 'دورة الماء في الطبيعة (التبخر والتكاثف والهطول)',
        description: 'شرح تفاعلي لمراحل حركة الماء المستمرة بين المحيطات والغلاف الجوي واليابسة.',
        objectives: [
          'توضيح دور طاقة الشمس في تسخين المياه وحدوث التبخر',
          'تفسير عملية التكاثف وتكوّن السحب في طبقات الجو الباردة',
          'التمييز بين الهطول والجريان السطحي والمياه الجوفية',
        ],
        explanation:
          'دورة الماء هي الحركة المستمرة للماء بين سطح الأرض والغلاف الجوي. تبدأ الدورة عندما تسخّن أشعة الشمس مياه البحار والمحيطات والأنهار فيتحول الماء السائل إلى بخار ماء يصعد للأعلى (التبخر). عندما يرتفع البخار يبرد فيطبقات الجو العليا ويتحول إلى قطيرات دقيقة تتجمع مكونة السحب (التكاثف). وحين تثقل القطرات تسقط بفعل الجاذبية على شكل مطر أو ثلج أو برد (الهطول)، ثم تنساب المياه في الأنهار أو تتسرب للتربة لتعود إلى المحيطات من جديد.',
        definitions: [
          { term: 'التبخر', definition: 'تحول الماء من الحالة السائلة إلى الحالة الغازية بفعل حرارة الشمس.' },
          { term: 'التكاثف', definition: 'تحول بخار الماء الغازي إلى قطيرات ماء سائلة عند التبريد مكوناً السحب.' },
          { term: 'الهطول', definition: 'سقوط الماء من السحب نحو سطح الأرض مطراً أو ثلجاً أو برداً.' },
        ],
        examples: [
          {
            title: 'مثال من المطبخ',
            content: 'عند غلي الماء يتصاعد البخار (تبخر)، وعندما يلامس غطاء القدر البارد تتكون قطرات ماء (تكاثف) ثم تسقط (هطول).',
          },
        ],
        activities: [
          {
            title: 'تجربة المشهد ثلاثي الأبعاد',
            prompt: 'افتح نموذج دورة الماء ثلاثي الأبعاد وتتبع الخطوات الأربع بالتسلسل.',
            type: '3d_lab',
          },
        ],
        estimatedMinutes: 20,
        questions: [
          {
            type: 'mcq',
            prompt: 'ما المصدر الرئيسي للطاقة الذي يسبب تبخر مياه المحيطات؟',
            options: ['أشعة الشمس', 'الرياح الباردة', 'ضوء القمر', 'الأمواج فقط'],
            correctAnswer: 'أشعة الشمس',
            explanation: 'تسخن طاقة الشمس المسطحات المائية فترتفع جزيئات الماء على هيئة بخار.',
            skillTag: 'دورة الماء',
            difficulty: 'easy',
          },
          {
            type: 'mcq',
            prompt: 'ماذا تسمى عملية تحول بخار الماء البارد في السماء إلى سحب؟',
            options: ['التكاثف', 'التبخر', 'الجريان السطحي', 'التجمد'],
            correctAnswer: 'التكاثف',
            explanation: 'التكاثف هو تحول البخار إلى قطرات ماء دقيقة تكوّن السحب عند انخفاض الحرارة.',
            skillTag: 'التكاثف وتكون السحب',
            difficulty: 'medium',
          },
          {
            type: 'true_false',
            prompt: 'تساعد الجاذبية الأرضية على سقوط الأمطار من السحب وجريان الأنهار نحو البحار.',
            options: ['صواب', 'خطأ'],
            correctAnswer: 'صواب',
            explanation: 'الجاذبية تسحب قطرات المطر الثقيلة إلى الأرض وتوجه المياه نحو المناطق المنخفضة.',
            skillTag: 'الهطول والجريان',
            difficulty: 'easy',
          },
        ],
      },
      {
        title: 'تركيب الخلية النباتية وعملية البناء الضوئي',
        description: 'التعرف على الجدار الخلوي والنواة والبلاستيدات الخضراء والميتوكوندريا ووظيفة كل منها.',
        objectives: [
          'تحديد الأجزاء الرئيسية في الخلية النباتية',
          'المقارنة بين وظيفة البلاستيدات الخضراء والميتوكوندريا',
          'شرح دور الفجوة العصارية والجدار الخلوي في دعم النبات',
        ],
        explanation:
          'الخلية هي وحدة البناء الأساسية في جميع الكائنات الحية. وتتميز الخلية النباتية بوجود جدار خلوي صلب يمنحها الدعامة والشكل الثابت، وبلاستيدات خضراء تحتوي على صبغة الكلوروفيل التي تمتص ضوء الشمس لصنع الغذاء في عملية البناء الضوئي. كما تضم النواة التي تدير أنشطة الخلية، والميتوكوندريا التي تولد الطاقة، وفجوة عصارية مركزية كبيرة تخزن الماء والأملاح.',
        definitions: [
          { term: 'البلاستيدات الخضراء', definition: 'عضيات تصنع غذاء النبات باستخدام ضوء الشمس والماء وثاني أكسيد الكربون.' },
          { term: 'الجدار الخلوي', definition: 'غلاف صلب خارجي يحيط بالخلية النباتية ويحميها.' },
          { term: 'النواة', definition: 'مركز التحكم في الخلية وتحتوي على المادة الوراثية.' },
        ],
        examples: [
          {
            title: 'مصنع الغذاء الأخضر',
            content: 'أوراق النبات خضراء لأنها غنية بالبلاستيدات الخضراء التي تلتقط أشعة الشمس.',
          },
        ],
        activities: [
          {
            title: 'تفكيك الخلية النباتية 3D',
            prompt: 'استخدم منزلق التفكيك في المختبر ثلاثي الأبعاد لفحص كل عضية داخل الخلية النباتية.',
            type: '3d_lab',
          },
        ],
        estimatedMinutes: 25,
        questions: [
          {
            type: 'mcq',
            prompt: 'ما العضية المسؤولة عن صنع الغذاء في الخلية النباتية بعملية البناء الضوئي؟',
            options: ['البلاستيدات الخضراء', 'الميتوكوندريا', 'الفجوة العصارية', 'جهاز جولجي'],
            correctAnswer: 'البلاستيدات الخضراء',
            explanation: 'تحتوي البلاستيدات الخضراء على الكلوروفيل وتقوم بعملية البناء الضوئي.',
            skillTag: 'عضيات الخلية',
            difficulty: 'easy',
          },
          {
            type: 'true_false',
            prompt: 'تُعرف الميتوكوندريا بأنها محطة توليد الطاقة في الخلية الحية.',
            options: ['صواب', 'خطأ'],
            correctAnswer: 'صواب',
            explanation: 'تحول الميتوكوندريا الغذاء إلى طاقة حيوية تحتاجها الخلية للقيام بوظائفها.',
            skillTag: 'وظائف العضيات',
            difficulty: 'easy',
          },
        ],
      },
      {
        title: 'المجموعة الشمسية وحركة الكواكب في مداراتها',
        description: 'استكشاف الشمس والكواكب الصخرية الداخلية والعمالقة الغازية الخارجية.',
        objectives: [
          'ترتيب الكواكب حسب بعدها عن الشمس',
          'التمييز بين الكواكب الصخرية والكواكب الغازية',
          'شرح سبب بقاء الكواكب في مداراتها حول الشمس',
        ],
        explanation:
          'تتكون المجموعة الشمسية من نجم واحد هو الشمس، وتدور حولها ثمانية كواكب في مدارات إهليلجية بفعل قوة جاذبية الشمس. الكواكب الأربعة الداخلية صخرية وهي: عطارد، الزهرة، الأرض، والمريخ. أما الكواكب الخارجية فهي عمالقة غازية وجليدية أكبر حجماً وأبعد عن الشمس مثل المشتري وزحل بحلقاته المميزة.',
        definitions: [
          { term: 'المدار', definition: 'المسار المنحني الذي يسلكه الكوكب أثناء دورانه حول الشمس.' },
          { term: 'الجاذبية الشمسية', definition: 'القوة التي تجذب بها الشمس الكواكب فتحافظ على دورانها المنتظم.' },
        ],
        examples: [
          { title: 'كوكب الأرض', content: 'يقع الأرض في الترتيب الثالث من الشمس بدرجة حرارة مناسبة لوجود الماء السائل والحياة.' },
        ],
        activities: [
          {
            title: 'رحلة في المجموعة الشمسية 3D',
            prompt: 'شغّل نموذج المجموعة الشمسية ثلاثي الأبعاد واضغط على الأرض وزحل والمشتري.',
            type: '3d_lab',
          },
        ],
        estimatedMinutes: 20,
        questions: [
          {
            type: 'mcq',
            prompt: 'أي كوكب يشتهر بحلقاته الجليدية الواضحة حوله؟',
            options: ['زحل', 'عطارد', 'المريخ', 'الزهرة'],
            correctAnswer: 'زحل',
            explanation: 'زحل عملاق غازي تحيط به حلقات واسعة وواضحة من الجليد والصخور.',
            skillTag: 'المجموعة الشمسية',
            difficulty: 'easy',
          },
          {
            type: 'mcq',
            prompt: 'ما القوة التي تبقي الكواكب تدور في مداراتها حول الشمس؟',
            options: ['قوة الجاذبية', 'قوة الرياح', 'قوة الاحتكاك', 'الطاقة الصوتية'],
            correctAnswer: 'قوة الجاذبية',
            explanation: 'تُمسك جاذبية الشمس الهائلة بالكواكب وتبقيها في مداراتها.',
            skillTag: 'حركة الكواكب',
            difficulty: 'medium',
          },
        ],
      },
    ],
  },
  {
    gradeOrder: 5,
    termNumber: 1,
    title: 'الرياضيات للصف الخامس',
    description: 'الهندسة ثلاثية الأبعاد، حساب الحجوم والمساحات، والكسور العشرية.',
    icon: 'Shapes',
    color: '#7C3AED',
    unitTitle: 'الوحدة الأولى: الأشكال والمجسمات الهندسية',
    unitObjective: 'تحليل خصائص المجسمات وحساب حجم المكعب والأسطوانة والمنشور.',
    lessons: [
      {
        title: 'المجسمات ثلاثية الأبعاد وحساب الحجم',
        description: 'التعرف على الأوجه والأحرف والرؤوس وتطبيق قوانين حساب الحجم للمكعب والأسطوانة والهرم.',
        objectives: [
          'تحديد عدد الأوجه والأحرف والرؤوس للمكعب والهرم الرباعي',
          'حساب حجم المكعب والأسطوانة بدقة',
          'الربط بين حجم المخروط وحجم الأسطوانة',
        ],
        explanation:
          'المجسم ثلاثي الأبعاد له طول وعرض وارتفاع، ويشغل حيزاً في الفراغ يسمى الحجم. للمكعب 6 أوجه مربعة و12 حرفاً و8 رؤوس، وحجمه يساوي طول الضلع × نفسه × نفسه. وللأسطوانة قاعدتان دائريتان وحجمها يساوي مساحة القاعدة × الارتفاع. أما المخروط والهرم فحجم كل منهما يساوي ثلث حجم المجسم المقابل له بنفس القاعدة والارتفاع.',
        definitions: [
          { term: 'الحجم', definition: 'مقدار الحيز الذي يشغله المجسم ثلاثي الأبعاد في الفراغ.' },
          { term: 'الحرف', definition: 'القطعة المستقيمة الناتجة عن التقاء وجهين في المجسم.' },
        ],
        examples: [
          { title: 'حجم مكعب طول ضلعه 3 سم', content: 'الحجم = 3 × 3 × 3 = 27 سنتيمتراً مكعباً.' },
        ],
        activities: [
          {
            title: 'مختبر المجسمات 3D',
            prompt: 'قارن بين المكعب والأسطوانة والمخروط والهرم في النموذج ثلاثي الأبعاد.',
            type: '3d_lab',
          },
        ],
        estimatedMinutes: 20,
        questions: [
          {
            type: 'mcq',
            prompt: 'ما حجم مكعب طول ضلعه 4 سم؟',
            options: ['64 سم³', '16 سم³', '12 سم³', '24 سم³'],
            correctAnswer: '64 سم³',
            explanation: 'حجم المكعب = 4 × 4 × 4 = 64 سنتيمتراً مكعباً.',
            skillTag: 'حساب الحجم',
            difficulty: 'medium',
          },
          {
            type: 'true_false',
            prompt: 'حجم المخروط يساوي ثلث حجم الأسطوانة المساوية له في القاعدة والارتفاع.',
            options: ['صواب', 'خطأ'],
            correctAnswer: 'صواب',
            explanation: 'العلاقة الهندسية بين المخروط والأسطوانة هي 1 إلى 3 عند تساوي القاعدة والارتفاع.',
            skillTag: 'العلاقات الهندسية',
            difficulty: 'medium',
          },
        ],
      },
    ],
  },
  {
    gradeOrder: 5,
    termNumber: 2,
    title: 'العلوم — الفصل الثاني',
    description: 'الكهرباء والمغناطيسية والدوائر الكهربائية البسيطة والطاقة.',
    icon: 'Zap',
    color: '#D97706',
    unitTitle: 'الوحدة الأولى: الكهرباء والدوائر الكهربائية',
    unitObjective: 'بناء دائرة كهربائية مغلقة وفهم دور البطارية والمفتاح والمقاومة.',
    lessons: [
      {
        title: 'الدائرة الكهربائية المغلقة وسريان التيار',
        description: 'فهم مكونات الدائرة الكهربائية البسيطة والفرق بين الدائرة المفتوحة والمغلقة.',
        objectives: [
          'تسمية المكونات الأربع للدائرة الكهربائية البسيطة',
          'تفسير سبب إضاءة المصباح عند إغلاق المفتاح وانطفائه عند فتحه',
        ],
        explanation:
          'لكي يضيء المصباح الكهربائي يجب أن تتحرك الشحنات الكهربائية في مسار متصل ومغلق يسمى الدائرة الكهربائية. تتكون الدائرة من بطارية تمدها بالطاقة الكهربائية، وأسلاك نحاسية موصلة، ومفتاح للتحكم في الفتح والإغلاق، ومصباح يحول الطاقة الكهربائية إلى ضوء. وتساعد المقاومة في تنظيم شدة التيار لحماية المصباح.',
        definitions: [
          { term: 'الدائرة الكهربائية المغلقة', definition: 'مسار موصل كامل لا يوجد به قطع يسمح بسريان التيار الكهربائي.' },
          { term: 'المواد الموصلة', definition: 'مواد تسمح بمرور الكهرباء خلالها بسهولة مثل النحاس والألمنيوم.' },
        ],
        examples: [
          { title: 'مفتاح الغرفة', content: 'عند الضغط على مفتاح الإضاءة تُغلق الدائرة فيسري التيار ويضيء المصباح فوراً.' },
        ],
        activities: [
          {
            title: 'فحص الدائرة الكهربائية 3D',
            prompt: 'افتح نموذج الدائرة الكهربائية ثلاثي الأبعاد وتتبع حركة الشحنات من البطارية للمصباح.',
            type: '3d_lab',
          },
        ],
        estimatedMinutes: 20,
        questions: [
          {
            type: 'mcq',
            prompt: 'ماذا يحدث للمصباح إذا فُتح المفتاح في الدائرة الكهربائية؟',
            options: ['ينطفئ المصباح لتوقف سريان التيار', 'تزداد شدة إضاءته', 'تفرغ البطارية فوراً', 'لا يتغير شيء'],
            correctAnswer: 'ينطفئ المصباح لتوقف سريان التيار',
            explanation: 'فتح المفتاح يقطع المسار المغلق فيتوقف تدفق الشحنات الكهربائية.',
            skillTag: 'الدوائر الكهربائية',
            difficulty: 'easy',
          },
        ],
      },
    ],
  },

  // Middle School (Grade 8 — Term 1)
  {
    gradeOrder: 8,
    termNumber: 1,
    title: 'العلوم — الصف الثامن',
    description: 'تركيب الذرة والجدول الدوري وأجهزة جسم الإنسان.',
    icon: 'Atom',
    color: '#0284C7',
    unitTitle: 'الوحدة الأولى: المادة والذرة',
    unitObjective: 'فهم بنية الذرة ومستويات الطاقة وتوزيع الإلكترونات.',
    lessons: [
      {
        title: 'بنية الذرة والمدارات الإلكترونية',
        description: 'دراسة النواة والبروتونات والنيوترونات وتوزيع الإلكترونات في مستويات الطاقة.',
        objectives: [
          'تحديد شحنة وموقع البروتون والنيوترون والإلكترون في الذرة',
          'التمييز بين العدد الذري والعدد الكتلي',
          'توضيح دور إلكترونات التكافؤ في التفاعلات الكيميائية',
        ],
        explanation:
          'تتكون الذرة من نواة مركزية صغيرة جداً وكثيفة تحتوي على بروتونات موجبة الشحنة ونيوترونات متعادلة الشحنة. وتدور حول النواة إلكترونات سالبة الشحنة في مستويات طاقة محددة (K, L, M). يتساوى عدد البروتونات مع عدد الإلكترونات في الذرة المتعادلة كهربائياً، وتحدد إلكترونات المستوى الأخير كيفية ارتباط الذرة بغيرها.',
        definitions: [
          { term: 'البروتون', definition: 'جسيم موجب الشحنة داخل النواة يحدد هوية العنصر.' },
          { term: 'الإلكترون', definition: 'جسيم سالب الشحنة خفيف جداً يدور حول النواة.' },
        ],
        examples: [
          { title: 'ذرة الكربون', content: 'تمتلك 6 بروتونات و6 نيوترونات في النواة و6 إلكترونات موزعة (2 في K و4 في L).' },
        ],
        activities: [
          {
            title: 'استكشاف الذرة ثلاثية الأبعاد',
            prompt: 'افتح نموذج الذرة في المختبر ثلاثي الأبعاد وفحص مستويات الطاقة K و L.',
            type: '3d_lab',
          },
        ],
        estimatedMinutes: 25,
        questions: [
          {
            type: 'mcq',
            prompt: 'ما الجسيمات التي تحمل شحنة موجبة داخل نواة الذرة؟',
            options: ['البروتونات', 'الإلكترونات', 'النيوترونات', 'الفوتونات'],
            correctAnswer: 'البروتونات',
            explanation: 'البروتونات شحنتها موجبة (+1) وتوجد داخل النواة.',
            skillTag: 'بنية الذرة',
            difficulty: 'easy',
          },
          {
            type: 'mcq',
            prompt: 'كم إلكتروناً يتسع له مستوى الطاقة الأول (K) كحد أقصى؟',
            options: ['إلكترونان (2)', '8 إلكترونات', '4 إلكترونات', '18 إلكتروناً'],
            correctAnswer: 'إلكترونان (2)',
            explanation: 'المستوى الأول K يستوعب إلكترونين فقط وفق القاعدة 2n².',
            skillTag: 'مستويات الطاقة',
            difficulty: 'medium',
          },
        ],
      },
    ],
  },

  // High School (Grade 10 — Term 1)
  {
    gradeOrder: 10,
    termNumber: 1,
    title: 'الأحياء — الصف الأول الثانوي',
    description: 'أجهزة جسم الإنسان، جهاز الدوران والقلب، والتنظيم الحيوي.',
    icon: 'HeartPulse',
    color: '#DC2626',
    unitTitle: 'الوحدة الأولى: جهاز الدوران والنقل في الإنسان',
    unitObjective: 'تحليل بنية القلب الأربع حجرات ومسار الدورتين الدمويتين الصغرى والكبرى.',
    lessons: [
      {
        title: 'القلب والدورة الدموية الصغرى والكبرى',
        description: 'تشريح حجرات القلب الأربع وصماماته وآلية ضخ الدم المؤكسج وغير المؤكسج.',
        objectives: [
          'وصف وظيفة الأذينين والبطينين والشريان الأورطي',
          'تتبع مسار الدم في الدورة الدموية الصغرى (الرئوية) والكبرى (الجهازية)',
          'تفسير سبب زيادة سمك جدار البطين الأيسر مقارنة بالبطين الأيمن',
        ],
        explanation:
          'القلب مضخة عضلية مزدوجة تتكون من أربع حجرات: أذينان علويان لاستقبال الدم وبطينان سفليان لضخه. يستقبل الجانب الأيمن الدم غير المؤكسج من الجسم ويضخه عبر الشريان الرئوي إلى الرئتين للتزود بالأكسجين (الدورة الصغرى). ويعود الدم المؤكسج إلى الأذين الأيسر ثم البطين الأيسر الذي يتميز بجداره العضلي السميك ليضخ الدم عبر الشريان الأورطي إلى كافة خلايا الجسم (الدورة الكبرى).',
        definitions: [
          { term: 'الشريان الأورطي', definition: 'أكبر شريان في الجسم ينقل الدم المؤكسج من البطين الأيسر لجميع الأعضاء.' },
          { term: 'الدورة الدموية الصغرى', definition: 'مسار الدم من البطين الأيمن إلى الرئتين لتبادل الغازات ثم عودته للأذين الأيسر.' },
        ],
        examples: [
          { title: 'نبض القلب', content: 'ينبض قلب الإنسان السليم بمعدل 60 إلى 100 نبضة في الدقيقة أثناء الراحة.' },
        ],
        activities: [
          {
            title: 'فحص القلب ثلاثي الأبعاد',
            prompt: 'افتح نموذج القلب ثلاثي الأبعاد واستعرض الأذينين والبطينين والشريان الأورطي.',
            type: '3d_lab',
          },
        ],
        estimatedMinutes: 25,
        questions: [
          {
            type: 'mcq',
            prompt: 'أي حجرة من حجرات القلب تمتلك أسمك جدار عضلي لضخ الدم إلى كامل الجسم؟',
            options: ['البطين الأيسر', 'الأذين الأيمن', 'الأذين الأيسر', 'البطين الأيمن'],
            correctAnswer: 'البطين الأيسر',
            explanation: 'يضخ البطين الأيسر الدم لمسافات بعيدة عبر الشريان الأورطي لذلك جداره هو الأسمك.',
            skillTag: 'تشريح القلب',
            difficulty: 'medium',
          },
          {
            type: 'true_false',
            prompt: 'يحمل الجانب الأيمن من القلب الدم غير المؤكسج ويضخه نحو الرئتين.',
            options: ['صواب', 'خطأ'],
            correctAnswer: 'صواب',
            explanation: 'الأذين الأيمن والبطين الأيمن مسؤولان عن الدورة الدموية الرئوية.',
            skillTag: 'الدورة الدموية',
            difficulty: 'easy',
          },
        ],
      },
    ],
  },
];

let seededOnce = false;

export async function ensureCoreCurriculaSeeded(): Promise<void> {
  if (seededOnce) return;

  const adminRows = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, 'admin'))
    .limit(1);
  const creatorId = adminRows[0]?.id;
  if (!creatorId) return;

  const [allGrades, allTerms, existingSubjects, allStudents] = await Promise.all([
    db.select().from(gradeLevels).orderBy(asc(gradeLevels.orderIndex)),
    db.select().from(academicTerms),
    db.select().from(subjects),
    db.select().from(studentProfiles),
  ]);

  const gradeByOrder = new Map(allGrades.map((g) => [g.orderIndex, g]));

  for (const spec of CORE_CURRICULA_SEEDS) {
    const grade = gradeByOrder.get(spec.gradeOrder);
    if (!grade) continue;
    const term = allTerms.find(
      (t) => t.gradeLevelId === grade.id && t.termNumber === spec.termNumber
    );
    if (!term) continue;

    // Idempotency: check if subject already exists for this grade & term with same title
    let subject = existingSubjects.find(
      (s) =>
        s.gradeLevelId === grade.id &&
        s.academicTermId === term.id &&
        s.title.trim() === spec.title.trim()
    );

    if (!subject) {
      const insertedSubj = await db
        .insert(subjects)
        .values({
          gradeLevelId: grade.id,
          academicTermId: term.id,
          title: spec.title,
          description: spec.description,
          gradeLevel: grade.name,
          icon: spec.icon,
          color: spec.color,
          status: 'published',
          createdBy: creatorId,
        })
        .returning();
      subject = insertedSubj[0];
    }

    // Ensure students in this grade are enrolled in the published subject
    for (const st of allStudents) {
      if (st.gradeLevelId === grade.id) {
        await db
          .insert(enrollments)
          .values({ studentId: st.id, subjectId: subject.id })
          .onConflictDoNothing();
      }
    }

    // Check existing units & lessons for this subject
    const existingUnits = await db
      .select()
      .from(units)
      .where(eq(units.subjectId, subject.id));
    let unit = existingUnits[0];
    if (!unit) {
      const uRows = await db
        .insert(units)
        .values({
          subjectId: subject.id,
          academicTermId: term.id,
          title: spec.unitTitle,
          generalObjective: spec.unitObjective,
          sortOrder: 1,
        })
        .returning();
      unit = uRows[0];
    }

    const existingLessons = await db
      .select()
      .from(lessons)
      .where(eq(lessons.subjectId, subject.id));

    let sortOrder = existingLessons.length + 1;
    for (const lSpec of spec.lessons) {
      const alreadyLesson = existingLessons.find((l) => l.title.trim() === lSpec.title.trim());
      if (alreadyLesson) continue;

      const lRows = await db
        .insert(lessons)
        .values({
          subjectId: subject.id,
          unitId: unit.id,
          title: lSpec.title,
          description: lSpec.description,
          objectives: lSpec.objectives,
          explanation: lSpec.explanation,
          definitions: lSpec.definitions,
          examples: lSpec.examples,
          activities: lSpec.activities,
          estimatedMinutes: lSpec.estimatedMinutes,
          status: 'published',
          approvedBy: creatorId,
          publishedAt: new Date(),
          sortOrder: sortOrder++,
          createdBy: creatorId,
        })
        .returning();
      const lesson = lRows[0];

      // Create published assessment with questions for this lesson if none exists
      if (lSpec.questions.length > 0) {
        const existingAsm = await db
          .select()
          .from(assessments)
          .where(and(eq(assessments.subjectId, subject.id), eq(assessments.lessonId, lesson.id)))
          .limit(1);

        if (!existingAsm[0]) {
          const asmRows = await db
            .insert(assessments)
            .values({
              subjectId: subject.id,
              unitId: unit.id,
              lessonId: lesson.id,
              title: `اختبار فهم الدرس: ${lSpec.title}`,
              description: `تقييم تفاعلي مُصحَّح آلياً على الخادم لقياس إتقان أهداف درس ${lSpec.title}.`,
              durationMinutes: 10,
              maxAttempts: 5,
              passingScore: 60,
              status: 'published',
              isPractice: false,
              createdBy: creatorId,
            })
            .returning();

          let qOrder = 1;
          for (const qSpec of lSpec.questions) {
            const qRows = await db
              .insert(questions)
              .values({
                subjectId: subject.id,
                unitId: unit.id,
                lessonId: lesson.id,
                type: qSpec.type,
                prompt: qSpec.prompt,
                options: qSpec.options,
                correctAnswer: qSpec.correctAnswer,
                explanation: qSpec.explanation,
                skillTag: qSpec.skillTag,
                difficulty: qSpec.difficulty,
                marks: 1,
                status: 'published',
                createdBy: creatorId,
              })
              .returning();

            await db.insert(assessmentQuestions).values({
              assessmentId: asmRows[0].id,
              questionId: qRows[0].id,
              sortOrder: qOrder++,
            });
          }
        }
      }
    }
  }

  seededOnce = true;
}
