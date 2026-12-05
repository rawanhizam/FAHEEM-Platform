import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Box,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import heroLearningImg from '../assets/images/faheem_hero_learning_1795964937555.jpg';
import onboardingLabImg from '../assets/images/faheem_onboarding_lab_1795964938840.jpg';
import {
  isLastOnboardingSlide,
  nextOnboardingSlide,
  prevOnboardingSlide,
} from '../services/domain/entryFlow';
import { BrandLogo } from './BrandLogo';

interface OnboardingFlowProps {
  onComplete: () => void;
  onSkip: () => void;
}

interface OnboardingSlide {
  id: string;
  stepLabel: string;
  kicker: string;
  title: string;
  subtitle: string;
  highlights: Array<{ label: string; detail: string }>;
  imageSrc?: string;
  imageAlt: string;
  fallbackIcon: 'book' | 'lab' | 'shield';
}

const ONBOARDING_SLIDES: OnboardingSlide[] = [
  {
    id: 'identity',
    stepLabel: '01',
    kicker: 'مرحباً بك في فَهيم · FAHEEM AI',
    title: 'تعلّم بطريقتك، وتقدّم بثقة',
    subtitle:
      'منصة تعليمية عربية ذكية تنظّم الرحلة الدراسية من الصف الأول الابتدائي حتى الثالث الثانوي، وتربط كل درس بمحتواه المعتمد لتجعل الفهم أعمق وأوضح.',
    highlights: [
      {
        label: '12 صفاً دراسياً و24 فصلاً مستقلاً',
        detail: 'مناهج وكتب ودروس مرتبة حسب الصف والترم لكل طالب.',
      },
      {
        label: 'محتوى معتمد ومراجع تربوياً',
        detail: 'يستمد النظام شروحاته وتدريباته من المقررات المنشورة بدقة.',
      },
      {
        label: 'تجربة واضحة على كل الأجهزة',
        detail: 'يعمل بسلاسة على الحاسوب والأجهزة اللوحية والهواتف وتطبيق الويب.',
      },
    ],
    imageSrc: heroLearningImg,
    imageAlt: 'بيئة التعلم الذكية في منصة فَهيم مع الكتاب المدرسي والنماذج العلمية التفاعلية',
    fallbackIcon: 'book',
  },
  {
    id: 'ai_3d_tutor',
    stepLabel: '02',
    kicker: 'المعلم الذكي · المختبر العلمي ثلاثي الأبعاد',
    title: 'شروحات تفاعلية ومجسمات ثلاثية الأبعاد لكل درس',
    subtitle:
      'يحوّل المساعد الذكي فَهيم دروس العلوم والرياضيات والجغرافيا والرسوم المرفقة إلى نماذج 3D تفاعلية يمكنك تدويرها واستكشاف أجزائها، مع شرح صوتي مباشر.',
    highlights: [
      {
        label: 'نماذج 3D مُولَّدة من محتوى الدرس ورسومه',
        detail: 'افحص الأجزاء وتفاعل مع المحاكاة العلمية واسأل فَهيم عن أي مكوّن.',
      },
      {
        label: 'شرح صوتي مباشر ونقاش سياقي',
        detail: 'اطرح أسئلتك بالصوت أو النص واحصل على شرح متدرج يناسب صفك.',
      },
      {
        label: 'تدريبات فورية مرتبطة بأهداف الدرس',
        detail: 'تحقق من فهمك مباشرة بعد كل مفهوم بخطوات منظمة.',
      },
    ],
    imageSrc: onboardingLabImg,
    imageAlt: 'المختبر العلمي ثلاثي الأبعاد في منصة فَهيم يعرض الجزيئات والمدارات والمجسمات الهندسية',
    fallbackIcon: 'lab',
  },
  {
    id: 'family_assessments',
    stepLabel: '03',
    kicker: 'التقييم الموثّق · متابعة ولي الأمر',
    title: 'تقييم عادل وشهادات موثّقة وإشراف عائلي مطمئن',
    subtitle:
      'يوفر فَهيم اختبارات موضوعية تُصحح بدقة على الخادم، ولوحة مخصصة لولي الأمر لإدارة حسابات الأبناء ومتابعة التقدم والتواصل المباشر مع الإدارة.',
    highlights: [
      {
        label: 'حسابات مستقلة للأبناء تحت إشراف ولي الأمر',
        detail: 'تحديد الصف الدراسي لكل ابن والتبديل الآمن بين الملفات.',
      },
      {
        label: 'تحليلات دقيقة وشهادات برمز تحقق',
        detail: 'تتبع نقاط القوة والمهارات التي تحتاج مراجعة مع شهادات قابلة للتحقق.',
      },
      {
        label: 'خصوصية وأمان كامل للأدوار',
        detail: 'صلاحيات منفصلة للطالب وولي الأمر ومسؤول المحتوى ومدير المنصة.',
      },
    ],
    imageAlt: 'لوحة متابعة ولي الأمر والتقييمات والشهادات الموثقة في فَهيم',
    fallbackIcon: 'shield',
  },
];

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  onComplete,
  onSkip,
}) => {
  const [slideIndex, setSlideIndex] = useState(0);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const totalSlides = ONBOARDING_SLIDES.length;
  const current = ONBOARDING_SLIDES[slideIndex];
  const isLast = isLastOnboardingSlide(slideIndex, totalSlides);

  const handleNext = () => {
    if (isLast) {
      onComplete();
    } else {
      setSlideIndex((prev) => nextOnboardingSlide(prev, totalSlides));
    }
  };

  const handlePrev = () => {
    setSlideIndex((prev) => prevOnboardingSlide(prev));
  };

  return (
    <div
      className="min-h-screen bg-[#F6F8FB] text-slate-900 flex flex-col"
      dir="rtl"
      data-testid="onboarding-screen"
    >
      {/* Clean Top Bar */}
      <header className="w-full max-w-6xl mx-auto px-6 sm:px-10 py-6 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 shrink-0">
          <BrandLogo size="md" />
          <span className="text-lg font-bold text-slate-900 whitespace-nowrap shrink-0">
            فَهيم | FAHEEM AI
          </span>
        </div>

        <div className="flex items-center gap-6 shrink-0">
          <span className="text-sm text-slate-500 tabular-nums whitespace-nowrap">
            الخطوة {slideIndex + 1} من {totalSlides}
          </span>
          {!isLast && (
            <button
              type="button"
              onClick={onSkip}
              className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-200/60 transition-colors whitespace-nowrap shrink-0"
            >
              تخطي
            </button>
          )}
        </div>
      </header>

      {/* Main Centered Editorial Frame */}
      <main className="flex-1 flex items-center justify-center px-6 sm:px-10 py-4 pb-10">
        <div className="w-full max-w-6xl bg-white border border-slate-200 rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          {/* Text Column */}
          <div className="lg:col-span-6 p-8 sm:p-12 flex flex-col justify-between">
            <div>
              <p className="text-xs font-semibold text-teal-700 mb-3">
                {current.kicker}
              </p>

              <h1
                className="text-3xl sm:text-4xl font-bold text-slate-900 leading-tight mb-4"
                style={{ textWrap: 'balance' }}
              >
                {current.title}
              </h1>

              <p className="text-base text-slate-600 leading-relaxed mb-8 max-w-xl">
                {current.subtitle}
              </p>

              <div className="divide-y divide-slate-100 border-t border-b border-slate-100">
                {current.highlights.map((item, idx) => (
                  <div key={item.label} className="py-4 flex items-start gap-4">
                    <span
                      dir="ltr"
                      className="text-xs font-semibold text-teal-700 font-mono-tabular pt-1 shrink-0"
                    >
                      0{idx + 1}.
                    </span>
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900 mb-1">
                        {item.label}
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Footer Controls */}
            <div className="pt-8 mt-8 flex flex-wrap items-center justify-between gap-4">
              {/* Slide Stepper Indicators */}
              <div className="flex items-center gap-2" role="tablist" aria-label="خطوات الجولة التعريفية">
                {ONBOARDING_SLIDES.map((s, idx) => {
                  const active = idx === slideIndex;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={`الانتقال إلى الشاشة ${idx + 1}: ${s.title}`}
                      onClick={() => setSlideIndex(idx)}
                      className={`h-2.5 rounded-full transition-all ${
                        active
                          ? 'w-8 bg-teal-700'
                          : 'w-2.5 bg-slate-300 hover:bg-slate-400'
                      }`}
                    />
                  );
                })}
              </div>

              {/* Navigation Buttons */}
              <div className="flex items-center gap-3">
                {slideIndex > 0 && (
                  <button
                    type="button"
                    onClick={handlePrev}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-semibold transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <ArrowRight className="w-4 h-4" />
                    <span>السابق</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleNext}
                  className="px-6 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <span>{isLast ? 'ابدأ الآن' : 'التالي'}</span>
                  {!isLast && <ArrowLeft className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {/* Visual Showcase Column */}
          <div className="lg:col-span-6 bg-[#F1F5F9] relative min-h-[300px] lg:min-h-[560px] flex items-center justify-center overflow-hidden border-t lg:border-t-0 lg:border-r border-slate-200">
            {current.imageSrc && !brokenImages[current.id] ? (
              <img
                src={current.imageSrc}
                alt={current.imageAlt}
                referrerPolicy="no-referrer"
                onError={() =>
                  setBrokenImages((prev) => ({ ...prev, [current.id]: true }))
                }
                className="w-full h-full object-cover"
              />
            ) : (
              /* Slide 3 & Fallback Clean Architectural Illustration */
              <div className="w-full h-full p-10 flex flex-col justify-between bg-gradient-to-br from-[#ECFDF5] via-[#F8FAFC] to-[#FEF7E6]">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>منظومة التقييم والمتابعة</span>
                  <span dir="ltr" className="font-mono-tabular">03 / 03</span>
                </div>

                <div className="my-auto py-8 space-y-5 max-w-md mx-auto w-full">
                  <div className="w-16 h-16 rounded-2xl bg-teal-700 text-white flex items-center justify-center">
                    {current.fallbackIcon === 'lab' ? (
                      <Box className="w-8 h-8" />
                    ) : current.fallbackIcon === 'book' ? (
                      <BookOpen className="w-8 h-8" />
                    ) : (
                      <ShieldCheck className="w-8 h-8" />
                    )}
                  </div>

                  <div className="space-y-3">
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          حسابات الأبناء والصفوف الدراسية
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          ربط آمن ومتابعة فورية لمستوى الإتقان
                        </div>
                      </div>
                      <CheckCircle2 className="w-5 h-5 text-teal-700 shrink-0" />
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          تصحيح موضوعي على الخادم
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          نتائج دقيقة وتحليل للمهارات التي تحتاج دعماً
                        </div>
                      </div>
                      <CheckCircle2 className="w-5 h-5 text-teal-700 shrink-0" />
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          شهادات إتمام رقمية موثّقة
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          رمز تحقق فريد لكل شهادة صادرة من المنصة
                        </div>
                      </div>
                      <CheckCircle2 className="w-5 h-5 text-amber-600 shrink-0" />
                    </div>
                  </div>
                </div>

                <div className="text-xs text-slate-500">
                  فَهيم · حماية البيانات والأدوار التعليمية
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
