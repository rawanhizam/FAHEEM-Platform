import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
  Compass,
  Layers,
  Tag,
  MessageCircleQuestion,
  SendHorizontal,
  ImagePlus,
  ShieldCheck,
  Info,
  SlidersHorizontal,
  RefreshCw,
  Mic,
  BookOpen,
} from 'lucide-react';
import {
  EDUCATIONAL_SCENE_CATALOG,
  SCENE_CATALOG_LIST,
  type InteractiveSceneSpec,
  type PresetSceneTemplateId,
  type ScenePartInfo,
} from '../services/domain/sceneCatalog';
import {
  createEducationalSceneController,
  type EducationalSceneController,
  type ProjectedPartLabel,
} from '../three/educationalScenes';

export interface Scene3DAskResponse {
  reply: string;
  highlightPartId?: string | null;
  focusPartId?: string | null;
  suggestedExplodeFactor?: number | null;
  suggestedSimulationScale?: number | null;
  followUpSuggestions: string[];
}

export interface Generate3DSceneInput {
  conceptPrompt?: string;
  referenceImageBase64?: string;
  referenceImageMimeType?: string;
  referenceImageTitle?: string;
}

interface Interactive3DLabProps {
  activeScene: InteractiveSceneSpec | null;
  savedScenes?: Array<{ id: number; scene: InteractiveSceneSpec }>;
  lessonVisualAssets?: Array<{ id: number; title: string; filename: string; mimeType: string }>;
  generating?: boolean;
  onSelectScene: (scene: InteractiveSceneSpec) => void;
  onGenerateAiScene: (input: Generate3DSceneInput) => Promise<void>;
  onAskAbout3D?: (params: {
    question: string;
    selectedPartId: string | null;
  }) => Promise<Scene3DAskResponse>;
  onSpeakText?: (text: string) => Promise<void>;
  speakingText?: boolean;
  lessonTitle?: string | null;
  onSwitchToChat?: () => void;
  onSwitchToVoice?: () => void;
}

export const Interactive3DLab: React.FC<Interactive3DLabProps> = ({
  activeScene,
  savedScenes = [],
  lessonVisualAssets = [],
  generating = false,
  onSelectScene,
  onGenerateAiScene,
  onAskAbout3D,
  onSpeakText,
  speakingText = false,
  lessonTitle,
  onSwitchToChat,
  onSwitchToVoice,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<EducationalSceneController | null>(null);
  const diagramInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [simScale, setSimScale] = useState(1.0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [labelsEnabled, setLabelsEnabled] = useState(true);
  const [projectedLabels, setProjectedLabels] = useState<ProjectedPartLabel[]>([]);
  const [activeStepIdx, setActiveStepIdx] = useState<number>(-1);
  const [dockExpanded, setDockExpanded] = useState(false);
  const [showRefCatalog, setShowRefCatalog] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [conceptPrompt, setConceptPrompt] = useState('');
  const [pendingImage, setPendingImage] = useState<{
    base64: string;
    mimeType: string;
    title: string;
  } | null>(null);

  // Contextual 3D Q&A panel state
  const [qaOpen, setQaOpen] = useState(false);
  const [qaInput, setQaInput] = useState('');
  const [qaLoading, setQaLoading] = useState(false);
  const [qaError, setQaError] = useState<string | null>(null);
  const [qaEntries, setQaEntries] = useState<
    Array<{
      id: string;
      question: string;
      reply: string;
      followUps: string[];
      highlightPartId?: string | null;
    }>
  >([]);

  const hasVisualizableStage = Boolean(activeScene && activeScene.visualizable !== false);

  // Initialize Three.js WebGL stage whenever entering visualizable stage
  useEffect(() => {
    if (!hasVisualizableStage) return;
    const el = mountRef.current;
    if (!el) return;

    const ctrl = createEducationalSceneController(el, {
      onSelectPart: (partId) => {
        setSelectedPartId(partId);
      },
      onProjectLabels: (labels) => {
        setProjectedLabels(labels);
      },
    });
    controllerRef.current = ctrl;
    ctrl.setAutoRotate(true);
    ctrl.setLabelsEnabled(labelsEnabled);
    if (activeScene) {
      ctrl.loadScene(activeScene);
    }

    return () => {
      ctrl.dispose();
      controllerRef.current = null;
      setProjectedLabels([]);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasVisualizableStage]);

  // Reload 3D scene whenever activeScene changes
  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl || !activeScene || activeScene.visualizable === false) return;
    const defaultSim = activeScene.simulationControls?.[0]?.defaultValue ?? 1.0;
    ctrl.loadScene(activeScene);
    ctrl.setExplodeFactor(0);
    ctrl.setSimulationScale(defaultSim);
    ctrl.setLabelsEnabled(labelsEnabled);
    setSelectedPartId(null);
    setActiveStepIdx(-1);
    setExplodeFactor(0);
    setSimScale(defaultSim);
    setQaEntries([]);
    setQaError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeScene]);

  useEffect(() => {
    controllerRef.current?.setExplodeFactor(explodeFactor);
  }, [explodeFactor]);

  useEffect(() => {
    controllerRef.current?.setSimulationScale(simScale);
  }, [simScale]);

  useEffect(() => {
    controllerRef.current?.setLabelsEnabled(labelsEnabled);
    if (!labelsEnabled) setProjectedLabels([]);
  }, [labelsEnabled]);

  useEffect(() => {
    controllerRef.current?.setPlaying(isPlaying);
  }, [isPlaying]);

  useEffect(() => {
    controllerRef.current?.setAutoRotate(autoRotate);
  }, [autoRotate]);

  const primarySimControl = activeScene?.simulationControls?.[0] ?? null;

  const selectedPart: ScenePartInfo | null =
    activeScene?.parts.find((p) => p.id === selectedPartId) ?? null;

  const activeStep =
    activeScene && activeStepIdx >= 0 && activeStepIdx < activeScene.steps.length
      ? activeScene.steps[activeStepIdx]
      : null;

  const handleSelectStep = (idx: number) => {
    if (!activeScene) return;
    const step = activeScene.steps[idx];
    if (!step) return;
    setActiveStepIdx(idx);
    setSelectedPartId(step.highlightPartId);
    setExplodeFactor(step.explodeFactor);
    controllerRef.current?.focusPart(step.highlightPartId);
  };

  const handleSelectPartFromUi = (partId: string) => {
    setSelectedPartId(partId);
    controllerRef.current?.focusPart(partId);
  };

  const handlePickDiagramFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setQaError('يرجى اختيار صورة بصيغة PNG أو JPG أو WebP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setQaError('حجم الصورة يجب ألا يتجاوز 5 ميجابايت.');
      return;
    }
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    setPendingImage({
      base64: btoa(binary),
      mimeType: file.type,
      title: file.name,
    });
    setQaError(null);
    if (diagramInputRef.current) diagramInputRef.current.value = '';
  };

  const handleSubmitAiScene = async (e: React.FormEvent) => {
    e.preventDefault();
    await onGenerateAiScene({
      conceptPrompt: conceptPrompt.trim() || undefined,
      referenceImageBase64: pendingImage?.base64,
      referenceImageMimeType: pendingImage?.mimeType,
      referenceImageTitle: pendingImage?.title,
    });
    setConceptPrompt('');
    setPendingImage(null);
    setDockExpanded(false);
  };

  const handleAskQuestion = async (questionText?: string) => {
    if (!onAskAbout3D || !activeScene) return;
    const q = (questionText ?? qaInput).trim();
    if (!q) return;
    setQaOpen(true);
    setQaLoading(true);
    setQaError(null);
    try {
      const res = await onAskAbout3D({
        question: q,
        selectedPartId,
      });
      setQaEntries((prev) => [
        {
          id: `${Date.now()}`,
          question: q,
          reply: res.reply,
          followUps: res.followUpSuggestions || [],
          highlightPartId: res.highlightPartId,
        },
        ...prev.slice(0, 4),
      ]);
      if (!questionText) setQaInput('');
      if (res.highlightPartId) {
        setSelectedPartId(res.highlightPartId);
        controllerRef.current?.focusPart(res.focusPartId || res.highlightPartId);
      }
      if (res.suggestedExplodeFactor !== null && res.suggestedExplodeFactor !== undefined) {
        setExplodeFactor(res.suggestedExplodeFactor);
      }
      if (res.suggestedSimulationScale !== null && res.suggestedSimulationScale !== undefined) {
        setSimScale(res.suggestedSimulationScale);
      }
    } catch (err: unknown) {
      setQaError(err instanceof Error ? err.message : 'تعذر الإجابة عن السؤال حالياً.');
    } finally {
      setQaLoading(false);
    }
  };

  const isDarkStage = (() => {
    const hex = (activeScene?.backgroundHex || '#EAF2F8').replace('#', '');
    if (hex.length !== 6) return false;
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return r * 0.299 + g * 0.587 + b * 0.114 < 110;
  })();

  // =========================================================================
  // STATE A: Honest Non-Visualizable Lesson Explanation (Never fake a 3D model)
  // =========================================================================
  if (activeScene && activeScene.visualizable === false) {
    return (
      <div
        className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5"
        dir="rtl"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
              <Info className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[11px] font-bold text-amber-700">
                تقييم علمي صادق · {activeScene.subjectTagAr}
              </div>
              <h3 className="text-base font-bold text-slate-900 mt-0.5">
                {activeScene.titleAr}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed mt-1 max-w-2xl">
                {activeScene.notVisualizableReasonAr || activeScene.descriptionAr}
              </p>
            </div>
          </div>

          {onSpeakText && (
            <button
              type="button"
              disabled={speakingText}
              onClick={() =>
                onSpeakText(
                  `${activeScene.titleAr}. ${activeScene.notVisualizableReasonAr || ''}. ${(activeScene.alternativePointsAr || []).join('. ')}`
                )
              }
              className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{speakingText ? 'جارٍ القراءة...' : 'استمع للملخص الصوتي'}</span>
            </button>
          )}
        </div>

        <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3">
          <div className="text-sm font-bold text-slate-900">
            {activeScene.alternativeTitleAr || 'الطريقة الأنسب لفهم هذا الدرس'}
          </div>
          {activeScene.alternativeSummaryAr && (
            <p className="text-xs text-slate-600 leading-relaxed">
              {activeScene.alternativeSummaryAr}
            </p>
          )}
          {activeScene.alternativePointsAr && activeScene.alternativePointsAr.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              {activeScene.alternativePointsAr.map((pt, i) => (
                <div
                  key={i}
                  className="p-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 flex items-start gap-2.5"
                >
                  <span className="w-5 h-5 rounded-lg bg-teal-50 text-teal-800 font-bold text-[11px] flex items-center justify-center shrink-0">
                    {i + 1}
                  </span>
                  <span className="leading-relaxed">{pt}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onSwitchToChat && (
            <button
              type="button"
              onClick={onSwitchToChat}
              className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>العودة للشرح التفاعلي والأمثلة</span>
            </button>
          )}
          {onSwitchToVoice && (
            <button
              type="button"
              onClick={onSwitchToVoice}
              className="px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold flex items-center gap-1.5"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>التدرّب عبر الشرح الصوتي المباشر</span>
            </button>
          )}
        </div>

        {/* Allow visualizing a specific concrete scientific concept or uploaded diagram if student wants */}
        <form
          onSubmit={handleSubmitAiScene}
          className="pt-4 border-t border-slate-100 flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            value={conceptPrompt}
            onChange={(e) => setConceptPrompt(e.target.value)}
            placeholder="أو اكتب مفهوماً علمياً ملموساً تريد تجسيمه ثلاثي الأبعاد (مثال: الرئتان، الذرة، طبقات الأرض)..."
            className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs text-slate-800 focus:outline-none focus:border-teal-600"
          />
          <button
            type="submit"
            disabled={generating || (!conceptPrompt.trim() && !pendingImage)}
            className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{generating ? 'جارٍ التصميم...' : 'تجسيم مفهوم علمي'}</span>
          </button>
        </form>
      </div>
    );
  }

  // =========================================================================
  // STATE B: Initial Empty / Generating Lesson-Specific 3D Scene
  // =========================================================================
  if (!activeScene) {
    return (
      <div
        className="rounded-2xl border border-slate-200 bg-gradient-to-b from-[#0F172A] to-[#1E293B] text-white p-8 min-h-[460px] flex flex-col items-center justify-center text-center space-y-4"
        dir="rtl"
      >
        <div className="w-16 h-16 rounded-2xl bg-teal-600/25 border border-teal-400/40 flex items-center justify-center text-teal-300">
          {generating ? (
            <RefreshCw className="w-7 h-7 animate-spin" />
          ) : (
            <Box className="w-7 h-7" />
          )}
        </div>
        <div className="space-y-1.5 max-w-lg">
          <h3 className="text-lg font-bold">
            {generating
              ? 'جارٍ تحليل الدرس وبناء نموذج ثلاثي الأبعاد مخصص...'
              : lessonTitle
                ? `المختبر العلمي 3D لدرس: ${lessonTitle}`
                : 'المختبر العلمي التفاعلي ثلاثي الأبعاد'}
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            {generating
              ? lessonVisualAssets.length > 0
                ? `يقرأ فَهيم الآن محتوى الدرس ويحلل ${lessonVisualAssets.length} من الرسومات والملفات المرفقة لبناء مجسم ثلاثي الأبعاد مطابق علمياً.`
                : 'يقرأ فَهيم الآن أهداف الدرس وشرحه وتعاريفه لتصميم مجسم ثلاثي الأبعاد مخصص وتفاعلي.'
              : 'يقوم فَهيم بتوليد نموذج ثلاثي الأبعاد ديناميكي مخصص لكل درس بناءً على محتواه الفعلي وصوره العلمية.'}
          </p>
        </div>

        {!generating && (
          <button
            type="button"
            onClick={() => onGenerateAiScene({})}
            className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-2"
          >
            <Sparkles className="w-4 h-4" />
            <span>تحليل الدرس وتوليد النموذج 3D الآن</span>
          </button>
        )}
      </div>
    );
  }

  // =========================================================================
  // STATE C: Active Interactive 3D Scientific Stage
  // =========================================================================
  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-slate-950 flex flex-col'
          : 'relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-900'
      }
      dir="rtl"
    >
      {/* Full-bleed WebGL Stage */}
      <div
        className={`relative w-full ${
          isFullscreen ? 'flex-1 min-h-0' : 'h-[500px] sm:h-[550px]'
        }`}
      >
        <div ref={mountRef} className="w-full h-full" />

        {/* Generating Overlay (when regenerating while a scene is already visible) */}
        {generating && (
          <div className="absolute inset-0 z-30 bg-[#0F172AE0] flex flex-col items-center justify-center text-white text-center p-6 space-y-3">
            <RefreshCw className="w-8 h-8 text-teal-400 animate-spin" />
            <div className="text-sm font-bold">
              جارٍ تحليل الدرس والرسومات وبناء النموذج ثلاثي الأبعاد...
            </div>
            <p className="text-xs text-slate-300 max-w-md">
              يُصمَّم النموذج ديناميكياً ليطابق التراكيب والعمليات العلمية في هذا الدرس.
            </p>
          </div>
        )}

        {/* Projected 3D Arabic Part Callout Labels (solid surface, ZERO backdrop-filter) */}
        {labelsEnabled && !generating && projectedLabels.length > 0 && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
            {projectedLabels
              .filter((lbl) => lbl.visible)
              .map((lbl) => {
                const isSelected = lbl.partId === selectedPartId;
                return (
                  <button
                    key={lbl.partId}
                    type="button"
                    onClick={() => handleSelectPartFromUi(lbl.partId)}
                    style={{
                      left: `${lbl.x}px`,
                      top: `${lbl.y}px`,
                      transform: 'translate(-50%, -100%)',
                    }}
                    className={`pointer-events-auto absolute px-2 py-0.5 rounded-lg text-[11px] font-bold border shadow-md flex items-center gap-1.5 whitespace-nowrap transition-transform ${
                      isSelected
                        ? 'bg-teal-700 text-white border-teal-300 scale-105 z-20'
                        : isDarkStage
                          ? 'bg-[#0F172AF0] text-slate-100 border-slate-600 hover:border-teal-400'
                          : 'bg-[#FFFFFFF5] text-slate-900 border-slate-300 hover:border-teal-600'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: lbl.colorHex }}
                    />
                    <span>{lbl.labelAr}</span>
                  </button>
                );
              })}
          </div>
        )}

        {/* Compact Top Title & Accuracy Strip (solid/semi-opaque, ZERO backdrop-filter) */}
        <div className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex items-start justify-between gap-2">
          <div
            className={`pointer-events-auto rounded-xl px-3.5 py-2 max-w-[66%] border ${
              isDarkStage
                ? 'bg-[#0F172AF0] border-slate-700 text-white'
                : 'bg-[#FFFFFFF5] border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
              <span className="text-teal-600 flex items-center gap-1">
                <Box className="w-3.5 h-3.5 shrink-0" />
                <span>{activeScene.subjectTagAr}</span>
              </span>

              {/* Scientific Representation Accuracy Indicator */}
              <span
                title={activeScene.representationNoteAr || ''}
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1 ${
                  activeScene.representationLevel === 'scientifically_accurate'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-sky-600 text-white'
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                <span>
                  {activeScene.representationLevel === 'scientifically_accurate'
                    ? 'نموذج علمي دقيق'
                    : 'نموذج تعليمي مبسّط'}
                </span>
              </span>

              {activeScene.sourceImageUsed && (
                <span
                  title={activeScene.sourceImageSummaryAr || 'تم تحليل صورة/رسم الدرس'}
                  className="px-1.5 py-0.5 rounded-md bg-violet-600 text-white text-[10px] font-bold"
                >
                  مستند لرسم الدرس
                </span>
              )}
            </div>
            <h3 className="text-sm font-bold leading-snug mt-0.5">{activeScene.titleAr}</h3>
          </div>

          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
            {onAskAbout3D && (
              <button
                type="button"
                onClick={() => setQaOpen((v) => !v)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border ${
                  qaOpen
                    ? 'bg-violet-600 border-violet-400 text-white'
                    : 'bg-[#0F172AF0] hover:bg-slate-800 border-slate-700 text-white'
                }`}
              >
                <MessageCircleQuestion className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">اسأل فَهيم</span>
              </button>
            )}
            {onSpeakText && (
              <button
                type="button"
                disabled={speakingText}
                onClick={() =>
                  onSpeakText(
                    activeStep
                      ? `${activeStep.titleAr}. ${activeStep.narrationAr}`
                      : selectedPart
                        ? `${selectedPart.labelAr}. ${selectedPart.summaryAr} ${selectedPart.functionAr || ''}`
                        : `${activeScene.titleAr}. ${activeScene.descriptionAr}`
                  )
                }
                title="استمع للشرح الصوتي"
                className="px-3 py-2 rounded-xl bg-[#0F766EF2] hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 border border-teal-500 disabled:opacity-60"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {speakingText ? 'جارٍ القراءة...' : 'استمع'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setLabelsEnabled((v) => !v)}
              title={labelsEnabled ? 'إخفاء التسميات ثلاثية الأبعاد' : 'إظهار التسميات ثلاثية الأبعاد'}
              className={`p-2 rounded-xl border ${
                labelsEnabled
                  ? 'bg-teal-700 border-teal-500 text-white'
                  : 'bg-[#0F172AF0] border-slate-700 text-slate-300'
              }`}
            >
              <Tag className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                controllerRef.current?.resetCamera();
                setSelectedPartId(null);
                setActiveStepIdx(-1);
                setExplodeFactor(0);
              }}
              title="إعادة ضبط الكاميرا"
              className="p-2 rounded-xl bg-[#0F172AF0] hover:bg-slate-800 text-white border border-slate-700"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              title={isFullscreen ? 'تصغير العرض' : 'ملء الشاشة'}
              className="p-2 rounded-xl bg-[#0F172AF0] hover:bg-slate-800 text-white border border-slate-700"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Focused Part / Guided Step Inspector Card (top-right) */}
        {(selectedPart || activeStep) && (
          <div className="absolute top-20 right-3 z-20 w-72 max-w-[calc(100%-1.5rem)] rounded-2xl bg-[#FFFFFFF7] border border-slate-200 p-3.5 text-slate-900 shadow-lg space-y-2 max-h-[58%] overflow-y-auto">
            <div className="flex items-start justify-between gap-2">
              <div>
                {activeStep && (
                  <div className="text-[11px] font-bold text-violet-700">
                    الخطوة {activeStep.stepNumber} من {activeScene.steps.length}: {activeStep.titleAr}
                  </div>
                )}
                {selectedPart && (
                  <div className="flex items-center gap-2 mt-0.5">
                    <span
                      className="w-3 h-3 rounded-full shrink-0 border border-slate-300"
                      style={{ backgroundColor: selectedPart.colorHex }}
                    />
                    <span className="text-sm font-bold text-slate-900">{selectedPart.labelAr}</span>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedPartId(null);
                  setActiveStepIdx(-1);
                }}
                className="text-slate-400 hover:text-slate-700 p-0.5"
                aria-label="إغلاق البطاقة"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-700 leading-relaxed">
              {activeStep ? activeStep.narrationAr : selectedPart?.summaryAr}
            </p>

            {selectedPart?.functionAr && (
              <div className="p-2 rounded-xl bg-sky-50 border border-sky-200 text-[11px] text-sky-950">
                <strong>الوظيفة العلمية:</strong> {selectedPart.functionAr}
              </div>
            )}

            {selectedPart?.factAr && (
              <div className="p-2 rounded-xl bg-[#ECFDF5] border border-emerald-200 text-[11px] text-teal-900">
                <strong>معلومة إثرائية:</strong> {selectedPart.factAr}
              </div>
            )}

            {/* Quick Contextual AI Questions for this exact part */}
            {onAskAbout3D && selectedPart && (
              <div className="flex flex-wrap gap-1 pt-1">
                <button
                  type="button"
                  disabled={qaLoading}
                  onClick={() =>
                    handleAskQuestion(`ما وظيفة «${selectedPart.labelAr}» وكيف يعمل داخل هذا النظام؟`)
                  }
                  className="px-2 py-1 rounded-lg bg-violet-50 hover:bg-violet-100 border border-violet-200 text-[10px] font-bold text-violet-900"
                >
                  ما وظيفته؟
                </button>
                <button
                  type="button"
                  disabled={qaLoading}
                  onClick={() =>
                    handleAskQuestion(`أرني ماذا يحدث إذا تغيّر «${selectedPart.labelAr}» أو زاد نشاطه؟`)
                  }
                  className="px-2 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 border border-teal-200 text-[10px] font-bold text-teal-900"
                >
                  ماذا يحدث إذا تغيّر؟
                </button>
              </div>
            )}

            {activeScene.steps.length > 0 && (
              <div className="flex items-center justify-between pt-1.5 border-t border-slate-100">
                <button
                  type="button"
                  disabled={activeStepIdx <= 0}
                  onClick={() => handleSelectStep(Math.max(0, activeStepIdx - 1))}
                  className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 disabled:opacity-40"
                >
                  السابق
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleSelectStep(
                      activeStepIdx + 1 < activeScene.steps.length ? activeStepIdx + 1 : 0
                    )
                  }
                  className="text-[11px] font-semibold text-teal-700 hover:text-teal-900"
                >
                  {activeStepIdx < 0
                    ? 'بدء الجولة التفاعلية'
                    : activeStepIdx + 1 < activeScene.steps.length
                      ? 'الخطوة التالية'
                      : 'إعادة الجولة'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Contextual 3D AI Q&A Panel (top-left) */}
        {qaOpen && onAskAbout3D && (
          <div className="absolute top-20 left-3 z-20 w-80 max-w-[calc(100%-1.5rem)] rounded-2xl bg-[#FFFFFFF7] border border-slate-200 p-3.5 text-slate-900 shadow-xl flex flex-col gap-2.5 max-h-[62%]">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-violet-800">
                <MessageCircleQuestion className="w-4 h-4" />
                <span>اسأل فَهيم عن هذا النموذج</span>
              </div>
              <button
                type="button"
                onClick={() => setQaOpen(false)}
                className="text-slate-400 hover:text-slate-700"
                aria-label="إغلاق نافذة الأسئلة"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick question starters */}
            {qaEntries.length === 0 && (
              <div className="flex flex-wrap gap-1.5">
                {[
                  selectedPart ? `ما وظيفة ${selectedPart.labelAr}؟` : 'كيف تعمل هذه العملية العلمية؟',
                  'فكّك الأجزاء واشرح التركيب الداخلي',
                  'أرني ماذا يحدث إذا زادت سرعة العملية',
                ].map((q, i) => (
                  <button
                    key={i}
                    type="button"
                    disabled={qaLoading}
                    onClick={() => handleAskQuestion(q)}
                    className="px-2.5 py-1 rounded-lg bg-[#F8FAFC] hover:bg-teal-50 border border-slate-200 text-[11px] font-semibold text-slate-700 text-right"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}

            {qaError && (
              <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px]">
                {qaError}
              </div>
            )}

            {/* Q&A Answers List */}
            <div className="flex-1 overflow-y-auto space-y-2.5 pr-0.5">
              {qaLoading && (
                <div className="text-[11px] text-violet-700 font-semibold py-2">
                  يحلل فَهيم النموذج والدرس للإجابة...
                </div>
              )}
              {qaEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="p-2.5 rounded-xl bg-[#F8FAFC] border border-slate-200/80 space-y-1.5 text-xs"
                >
                  <div className="font-bold text-teal-900 text-[11px]">{entry.question}</div>
                  <p className="text-slate-700 leading-relaxed text-[11px]">{entry.reply}</p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {onSpeakText && (
                      <button
                        type="button"
                        onClick={() => onSpeakText(entry.reply)}
                        className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] font-semibold text-teal-800 flex items-center gap-1"
                      >
                        <Volume2 className="w-3 h-3" />
                        <span>استمع</span>
                      </button>
                    )}
                    {entry.followUps.slice(0, 2).map((f, fIdx) => (
                      <button
                        key={fIdx}
                        type="button"
                        disabled={qaLoading}
                        onClick={() => handleAskQuestion(f)}
                        className="px-2 py-0.5 rounded-md bg-violet-50 border border-violet-200 text-[10px] font-semibold text-violet-900"
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAskQuestion();
              }}
              className="flex items-center gap-1.5 pt-1 border-t border-slate-100"
            >
              <input
                type="text"
                value={qaInput}
                onChange={(e) => setQaInput(e.target.value)}
                disabled={qaLoading}
                placeholder="اكتب سؤالك عن النموذج..."
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-violet-500"
              />
              <button
                type="submit"
                disabled={qaLoading || !qaInput.trim()}
                className="w-8 h-8 rounded-lg bg-violet-600 hover:bg-violet-700 text-white flex items-center justify-center disabled:opacity-40 shrink-0"
                aria-label="إرسال السؤال"
              >
                <SendHorizontal className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}

        {/* Single Collapsible Bottom Control Dock (solid dark surface, ZERO backdrop-filter) */}
        <div className="absolute bottom-3 right-3 left-3 z-20">
          <div className="rounded-2xl bg-[#0F172AF5] border border-slate-700/90 text-white px-3.5 py-2.5 space-y-2.5">
            {/* Compact Primary Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsPlaying((v) => !v)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{isPlaying ? 'إيقاف' : 'تشغيل'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAutoRotate((v) => !v)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 ${
                    autoRotate ? 'bg-teal-700 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Compass className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">دوران</span>
                </button>
                {activeScene.steps.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      handleSelectStep(activeStepIdx < 0 ? 0 : (activeStepIdx + 1) % activeScene.steps.length)
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-xs font-semibold"
                  >
                    {activeStepIdx < 0 ? 'جولة الشرح' : `خطوة ${activeStepIdx + 1}/${activeScene.steps.length}`}
                  </button>
                )}
              </div>

              {/* Explode & Interactive Simulation Sliders */}
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-200">
                <div className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                  <span className="hidden sm:inline">تفكيك:</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={explodeFactor}
                    onChange={(e) => setExplodeFactor(Number(e.target.value))}
                    className="w-16 sm:w-24 accent-teal-500"
                    aria-label="تفكيك أجزاء النموذج ثلاثي الأبعاد"
                  />
                </div>

                {primarySimControl && (
                  <div className="flex items-center gap-1.5" title={primarySimControl.descriptionAr}>
                    <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="hidden md:inline">{primarySimControl.labelAr}:</span>
                    <input
                      type="range"
                      min={primarySimControl.min}
                      max={primarySimControl.max}
                      step={0.1}
                      value={simScale}
                      onChange={(e) => setSimScale(Number(e.target.value))}
                      className="w-16 sm:w-24 accent-amber-400"
                      aria-label={primarySimControl.labelAr}
                    />
                    <span className="tabular-nums text-[10px] text-amber-300 font-bold">
                      {simScale.toFixed(1)}
                      {primarySimControl.unitAr}
                    </span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setDockExpanded((v) => !v)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1 text-teal-300"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>تخصيص وتوليد 3D</span>
                {dockExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* Expandable Drawer: Inspectable Parts + Lesson Diagram Analysis + Regeneration + Optional Reference Models */}
            {dockExpanded && (
              <div className="pt-2.5 border-t border-slate-700/80 space-y-3 max-h-72 overflow-y-auto">
                {/* Representation & Source Image Note */}
                {(activeScene.representationNoteAr || activeScene.sourceImageSummaryAr) && (
                  <div className="p-2.5 rounded-xl bg-slate-800/90 border border-slate-700 text-[11px] text-slate-200 space-y-1">
                    {activeScene.representationNoteAr && (
                      <div>
                        <strong className="text-teal-300">نطاق الدقة العلمية:</strong>{' '}
                        {activeScene.representationNoteAr}
                      </div>
                    )}
                    {activeScene.sourceImageSummaryAr && (
                      <div>
                        <strong className="text-violet-300">تحليل رسم الدرس المرفق:</strong>{' '}
                        {activeScene.sourceImageSummaryAr}
                      </div>
                    )}
                  </div>
                )}

                {/* Clickable Parts */}
                <div>
                  <div className="text-[11px] text-slate-400 font-semibold mb-1.5">
                    مكوّنات النموذج ({activeScene.parts.length}) — اضغط للتركيز والفحص:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeScene.parts.map((part) => (
                      <button
                        key={part.id}
                        type="button"
                        onClick={() => handleSelectPartFromUi(part.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-colors ${
                          selectedPartId === part.id
                            ? 'bg-teal-600 text-white'
                            : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: part.colorHex }}
                        />
                        <span>{part.labelAr}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Dynamic AI Regeneration + Diagram Image Upload */}
                <form onSubmit={handleSubmitAiScene} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
                    <span>
                      توليد نموذج 3D جديد من محتوى الدرس
                      {lessonVisualAssets.length > 0
                        ? ` (+ ${lessonVisualAssets.length} مرفق بصري مرتبط بالدرس تلقائياً)`
                        : ''}
                    </span>
                    <button
                      type="button"
                      disabled={generating}
                      onClick={() => {
                        void onGenerateAiScene({});
                        setDockExpanded(false);
                      }}
                      className="text-teal-300 hover:text-teal-200 font-semibold flex items-center gap-1 disabled:opacity-50"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>إعادة توليد نموذج الدرس</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={conceptPrompt}
                      onChange={(e) => setConceptPrompt(e.target.value)}
                      placeholder={
                        lessonTitle
                          ? `صف زاوية أو تفصيلاً محدداً لدرس «${lessonTitle}» أو أي مفهوم علمي...`
                          : 'صف مفهوماً علمياً ليصممه فَهيم ثلاثي الأبعاد...'
                      }
                      className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-teal-500"
                    />

                    <input
                      ref={diagramInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handlePickDiagramFile}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => diagramInputRef.current?.click()}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 ${
                        pendingImage
                          ? 'bg-violet-700 border-violet-400 text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                      }`}
                      title="ارفع صورة رسم أو مخطط علمي ليحلله فَهيم ويبني منه نموذجاً ثلاثي الأبعاد"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>{pendingImage ? pendingImage.title.slice(0, 14) : 'تحويل رسم/صورة لـ 3D'}</span>
                    </button>

                    <button
                      type="submit"
                      disabled={generating}
                      className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{generating ? 'جارٍ التصميم...' : 'توليد النموذج'}</span>
                    </button>
                  </div>
                </form>

                {/* Saved Lesson AI Scenes synced from DB */}
                {savedScenes.length > 0 && (
                  <div>
                    <div className="text-[11px] text-slate-400 font-semibold mb-1.5">
                      النماذج المولَّدة لهذا الدرس (محفوظة عبر أجهزتك):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {savedScenes.slice(0, 6).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onSelectScene(item.scene);
                            setDockExpanded(false);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-900/70 hover:bg-emerald-800 text-emerald-100 text-[11px] font-semibold"
                        >
                          {item.scene.titleAr}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Secondary Collapsible Optional Reference Models (never forced as default) */}
                <div className="pt-1 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowRefCatalog((v) => !v)}
                    className="text-[11px] text-slate-400 hover:text-slate-200 font-semibold flex items-center gap-1"
                  >
                    <span>نماذج مرجعية اختيارية للاستكشاف العام</span>
                    {showRefCatalog ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>
                  {showRefCatalog && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {SCENE_CATALOG_LIST.map((sc) => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => {
                            onSelectScene(
                              EDUCATIONAL_SCENE_CATALOG[sc.templateId as PresetSceneTemplateId]
                            );
                            setDockExpanded(false);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 text-[11px] font-semibold"
                        >
                          {sc.titleAr}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
