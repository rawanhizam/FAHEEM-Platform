import React, { useState } from 'react';
import {
  Award,
  BookOpen,
  Box,
  Compass,
  LogIn,
  Target,
  UserPlus,
} from 'lucide-react';
import heroLearningImg from '../assets/images/faheem_hero_learning_1795964937555.jpg';
import onboardingLabImg from '../assets/images/faheem_onboarding_lab_1795964938840.jpg';
import { PWAInstallButton } from './PWAInstallButton';
import { BrandLogo } from './BrandLogo';

interface MainHomeScreenProps {
  onOpenLogin: () => void;
  onOpenRegister: () => void;
  onOpenVerifyCert: () => void;
}

const CAPABILITIES = [
  {
    index: '01.',
    title: 'هيكلة دراسية كاملة عبر 12 صفاً و24 فصلاً',
    description:
      'تنظيم دقيق للمواد والكتب المدرسية والدروس من الصف الأول الابتدائي حتى الثالث الثانوي، بحيث يرى كل طالب محتوى صفه المعتمد بوضوح.',
  },
  {
    index: '02.',
    title: 'المعلم الذكي والمختبر العلمي ثلاثي الأبعاد',
    description:
      'شرح تفاعلي مرتبط بالدرس المعتمد، مع توليد ديناميكي لنماذج علمية ثلاثية الأبعاد من نصوص ورسومات الدرس، ودعم الشرح الصوتي المباشر.',
  },
  {
    index: '03.',
    title: 'تقييمات موضوعية وشهادات رقمية موثّقة',
    description:
      'اختبارات وتدريبات فورية تُصحّح حتمياً على الخادم، وتقارير مهارية تحدد نقاط القوة والموضوعات التي تحتاج مراجعة مع شهادات برمز تحقق.',
  },
  {
    index: '04.',
    title: 'لوحة ولي الأمر والتواصل الإداري المباشر',
    description:
      'إدارة ملفات الأبناء وتحديد الصفوف الدراسية والتبديل الآمن بين الحسابات، مع متابعة التقدم والتواصل المباشر مع إدارة المنصة.',
  },
];

export const MainHomeScreen: React.FC<MainHomeScreenProps> = ({
  onOpenLogin,
  onOpenRegister,
  onOpenVerifyCert,
}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [labImgFailed, setLabImgFailed] = useState(false);

  return (
    <div
      className="min-h-screen bg-[#F6F8FB] text-slate-900 flex flex-col"
      dir="rtl"
      data-testid="main-home-screen"
    >
      {/* Top Navigation Bar — strict 3-zone contract */}
      <header className="sticky top-0 z-30 bg-[#F6F8FB]/95 border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-6 sm:px-10 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#top"
            className="flex items-center gap-3 text-slate-900 font-bold text-lg whitespace-nowrap shrink-0"
          >
            <BrandLogo size="md" />
            <span>فَهيم | FAHEEM AI</span>
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav
            aria-label="التنقل الرئيسي"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#about"
              className="hover:text-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              عن المنصة
            </a>
            <a
              href="#mission-vision"
              className="hover:text-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              الرسالة والرؤية
            </a>
            <a
              href="#capabilities"
              className="hover:text-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              القدرات
            </a>
            <button
              type="button"
              onClick={onOpenVerifyCert}
              className="hover:text-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              التحقق من شهادة
            </button>
          </nav>

          {/* Zone 3: Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenLogin}
              className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              تسجيل الدخول
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Section */}
        <section
          id="about"
          className="max-w-6xl mx-auto px-6 sm:px-10 pt-12 pb-16 lg:pt-16 lg:pb-20"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            {/* Hero Identity & Actions */}
            <div className="lg:col-span-6 flex flex-col justify-center">
              <div className="flex items-center gap-4 mb-6">
                <BrandLogo size="xl" />
                <div className="space-y-1">
                  <div className="text-base text-slate-600">
                    <span className="font-bold text-slate-900">فَهيم</span>
                    <span className="mx-2 text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono-tabular text-teal-800 font-semibold">
                      FAHEEM AI
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-amber-700">
                    تعليم أذكى .. لمستقبل أروع
                  </p>
                </div>
              </div>

              <h1
                className="text-4xl sm:text-5xl font-bold text-slate-900 leading-[1.2] tracking-tight mb-5"
                style={{ textWrap: 'balance' }}
              >
                تعلّم بطريقتك، وتقدّم بثقة
              </h1>

              <p className="text-base sm:text-lg text-slate-600 leading-relaxed mb-8 max-w-xl">
                فَهيم منصة تعليمية ذكية تجمع بين المناهج المدرسية المنظّمة عبر 12 صفاً دراسياً،
                والمساعد الذكي المرتبط بالدرس المعتمد، والمختبر العلمي ثلاثي الأبعاد، ومتابعة ولي
                الأمر في تجربة عربية موثوقة ومصممة لفهم أعمق.
              </p>

              {/* Primary & Secondary Auth Entry Actions */}
              <div className="flex flex-wrap items-center gap-3.5 mb-8">
                <button
                  type="button"
                  onClick={onOpenLogin}
                  data-testid="home-login-button"
                  className="px-6 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm sm:text-base font-semibold transition-colors flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>تسجيل الدخول</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenRegister}
                  data-testid="home-register-button"
                  className="px-6 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-900 border border-slate-300 text-sm sm:text-base font-semibold transition-colors flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 text-teal-700" />
                  <span>إنشاء حساب</span>
                </button>

                <PWAInstallButton variant="card" />
              </div>

              {/* Clean Unboxed Platform Facts */}
              <div className="pt-6 border-t border-slate-200 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:text-sm text-slate-500">
                <span className="tabular-nums font-medium text-slate-700">12 صفاً دراسياً</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums font-medium text-slate-700">24 فصلاً مستقلاً</span>
                <span aria-hidden="true">·</span>
                <span>مختبر علمي 3D تفاعلي</span>
                <span aria-hidden="true">·</span>
                <span>إشراف ولي الأمر</span>
              </div>
            </div>

            {/* Hero Editorial Visual Anchor */}
            <div className="lg:col-span-6">
              <div className="w-full h-full min-h-[320px] lg:min-h-[440px] rounded-3xl overflow-hidden border border-slate-200 bg-white">
                {!heroImgFailed ? (
                  <img
                    src={heroLearningImg}
                    alt="تجربة التعلم التفاعلي في منصة فَهيم مع المناهج المعتمدة والمجسمات العلمية ثلاثية الأبعاد"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full p-10 bg-gradient-to-br from-[#ECFDF5] via-white to-[#FEF7E6] flex flex-col items-center justify-center text-center gap-4">
                    <div className="w-16 h-16 rounded-2xl bg-teal-700 text-white flex items-center justify-center">
                      <BookOpen className="w-8 h-8" />
                    </div>
                    <p className="text-base font-semibold text-slate-900">
                      منصة فَهيم التعليمية الذكية
                    </p>
                    <p className="text-sm text-slate-600 max-w-sm">
                      مناهج منظمة، شرح تفاعلي، ومختبر علمي ثلاثي الأبعاد
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Mission & Vision Section */}
        <section
          id="mission-vision"
          className="bg-white border-y border-slate-200 py-16 lg:py-20"
        >
          <div className="max-w-6xl mx-auto px-6 sm:px-10">
            <div className="max-w-2xl mb-10">
              <p className="text-xs font-semibold text-teal-700 mb-2">
                الهوية التربوية للمنصة
              </p>
              <h2
                className="text-2xl sm:text-3xl font-bold text-slate-900 leading-snug"
                style={{ textWrap: 'balance' }}
              >
                رسالتنا ورؤيتنا في بناء تعلم عربي متقن
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {/* Mission */}
              <article className="p-8 rounded-2xl bg-[#F8FAFC] border border-slate-200">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
                    <Target className="w-5 h-5" />
                  </div>
                  <h3 className="text-xl font-bold text-slate-900">الرسالة</h3>
                </div>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                  تمكين كل طالب من فهم دروسه المدرسية بعمق وثقة عبر تعليم تفاعلي مخصص يرتبط
                  بالمناهج المعتمدة، ويحوّل المفاهيم العلمية إلى نماذج ثلاثية الأبعاد وتدريبات
                  عملية دقيقة، مع إشراك ولي الأمر في متابعة التقدم الدراسي بشفافية.
                </p>
              </article>

              {/* Vision */}
              <article className="p-8 rounded-2xl bg-[#F8FAFC] border border-slate-200">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
                    <Compass className="w-5 h-5" />
                  </div>
                  <h3 className="text-xl font-bold text-slate-900">الرؤية</h3>
                </div>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                  أن نكون المنصة التعليمية العربية الرائدة في التعليم الذكي والتصوير العلمي
                  التفاعلي، حيث يجد كل متعلّم من الصف الأول حتى الثالث الثانوي بيئة تعليمية
                  منظمة تجمّع بين دقة المحتوى التربوي وابتكار التقنية الحديثة.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* Core Platform Capabilities Section */}
        <section
          id="capabilities"
          className="max-w-6xl mx-auto px-6 sm:px-10 py-16 lg:py-20"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            {/* Editorial Visual & Callout */}
            <div className="lg:col-span-5 space-y-6">
              <div>
                <p className="text-xs font-semibold text-teal-700 mb-2">
                  لماذا منصة فَهيم؟
                </p>
                <h2
                  className="text-2xl sm:text-3xl font-bold text-slate-900 leading-snug mb-3"
                  style={{ textWrap: 'balance' }}
                >
                  بيئة واحدة تجمع الطالب وولي الأمر وإدارة المناهج
                </h2>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                  صُممت كل أداة داخل فَهيم لتخدم الفهم الحقيقي دون تشتيت، مع صلاحيات واضحة تحفظ
                  خصوصية كل حساب وتضمن جودة المحتوى المنشور.
                </p>
              </div>

              <div className="rounded-2xl overflow-hidden border border-slate-200 bg-white aspect-[16/10]">
                {!labImgFailed ? (
                  <img
                    src={onboardingLabImg}
                    alt="استوديو النماذج العلمية ثلاثية الأبعاد في فَهيم"
                    referrerPolicy="no-referrer"
                    onError={() => setLabImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-[#ECFDF5] flex flex-col items-center justify-center gap-3 p-6 text-center">
                    <Box className="w-8 h-8 text-teal-700" />
                    <span className="text-sm font-semibold text-teal-900">
                      المختبر العلمي ثلاثي الأبعاد
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Numbered Editorial Capabilities List */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 divide-y divide-slate-100">
              {CAPABILITIES.map((cap) => (
                <div key={cap.index} className="py-5 first:pt-1 last:pb-1 flex items-start gap-5">
                  <span
                    dir="ltr"
                    className="text-sm font-semibold text-teal-700 font-mono-tabular pt-0.5 shrink-0"
                  >
                    {cap.index}
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 mb-1.5">
                      {cap.title}
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      {cap.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Closing Action Strip */}
        <section className="max-w-6xl mx-auto px-6 sm:px-10 pb-16">
          <div className="bg-slate-900 text-white rounded-3xl p-8 sm:p-12 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
            <div className="max-w-xl">
              <h2
                className="text-2xl sm:text-3xl font-bold mb-2.5"
                style={{ textWrap: 'balance' }}
              >
                ابدأ رحلتك التعليمية في فَهيم اليوم
              </h2>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                سجّل الدخول للوصول إلى لوحتك الدراسية أو أنشئ حساباً جديداً لإدارة ومتابعة أبنائك
                بسهولة وأمان.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={onOpenLogin}
                className="px-6 py-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                تسجيل الدخول
              </button>
              <button
                type="button"
                onClick={onOpenRegister}
                className="px-6 py-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                إنشاء حساب
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="bg-white border-t border-slate-200">
        <div className="max-w-6xl mx-auto px-6 sm:px-10 py-6 flex flex-wrap items-center justify-between gap-4 text-xs sm:text-sm text-slate-500">
          <div className="flex items-center gap-2.5">
            <BrandLogo size="xs" />
            <span className="font-semibold text-slate-800">فَهيم | FAHEEM AI</span>
            <span aria-hidden="true">·</span>
            <span>منصة التعلم الذكية</span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={onOpenVerifyCert}
              className="text-teal-700 hover:text-teal-900 font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Award className="w-4 h-4" />
              <span>التحقق من شهادة</span>
            </button>
            <button
              type="button"
              onClick={onOpenLogin}
              className="hover:text-slate-900 whitespace-nowrap cursor-pointer"
            >
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={onOpenRegister}
              className="hover:text-slate-900 whitespace-nowrap cursor-pointer"
            >
              إنشاء حساب
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
