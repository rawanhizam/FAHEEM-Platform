import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SCENE_CATALOG_LIST,
  resolveSceneTemplateForLesson,
  sanitizeAiSceneSpec,
} from './sceneCatalog.ts';

describe('Educational 3D Scene Catalog & Dynamic Blueprint Sanitizer', () => {
  it('provides 7 optional reference scenes with valid Arabic parts and steps', () => {
    assert.equal(SCENE_CATALOG_LIST.length, 7);
    for (const scene of SCENE_CATALOG_LIST) {
      assert.ok(scene.titleAr.length > 0);
      assert.ok(scene.parts.length >= 4, `Scene ${scene.templateId} should have >=4 parts`);
      assert.ok(scene.steps.length >= 3, `Scene ${scene.templateId} should have >=3 steps`);
      for (const step of scene.steps) {
        assert.ok(
          scene.parts.some((p) => p.id === step.highlightPartId),
          `Step ${step.stepNumber} in ${scene.templateId} must reference a valid part`
        );
      }
    }
  });

  it('matches Arabic and English lesson titles accurately without false substring collisions', () => {
    assert.equal(
      resolveSceneTemplateForLesson({ lessonTitle: 'المجموعة الشمسية والكواكب', subjectTitle: 'العلوم' }),
      'solar_system'
    );
    assert.equal(
      resolveSceneTemplateForLesson({ lessonTitle: 'دورة الماء والتبخر والتكاثف', subjectTitle: 'العلوم' }),
      'water_cycle'
    );
    assert.equal(
      resolveSceneTemplateForLesson({ lessonTitle: 'تركيب الخلية النباتية والبناء الضوئي', subjectTitle: 'الأحياء' }),
      'plant_cell'
    );
    assert.equal(
      resolveSceneTemplateForLesson({ lessonTitle: 'الذرة والإلكترونات والمدارات', subjectTitle: 'الكيمياء' }),
      'atom_model'
    );
    assert.equal(
      resolveSceneTemplateForLesson({ lessonTitle: 'حجم المكعب والأسطوانة والمخروط', subjectTitle: 'الرياضيات' }),
      'geometry_solids'
    );
    assert.equal(
      resolveSceneTemplateForLesson({ lessonTitle: 'القلب والدورة الدموية', subjectTitle: 'الأحياء' }),
      'human_heart'
    );
    assert.equal(
      resolveSceneTemplateForLesson({ lessonTitle: 'الدائرة الكهربائية وقانون أوم', subjectTitle: 'الفيزياء' }),
      'electric_circuit'
    );
  });

  it('sanitizes dynamic composite 3D blueprints with sub-elements, tubes, animations, and flow paths', () => {
    const clean = sanitizeAiSceneSpec(
      {
        visualizable: true,
        templateId: 'dynamic_blueprint',
        titleAr: 'الجهاز التنفسي والرئتان',
        representationLevel: 'scientifically_accurate',
        sourceImageUsed: true,
        sourceImageSummaryAr: 'رسم تشريحي يظهر القصبة الهوائية والشعبتين الهوائيتين والرئتين والحجاب الحاجز.',
        backgroundHex: '#EAF4F8',
        parts: [
          {
            id: 'trachea',
            labelAr: 'القصبة الهوائية',
            summaryAr: 'أنبوب غضروفي ينقل الهواء إلى الرئتين.',
            functionAr: 'توصيل الهواء وتنقيته قبل وصوله للشعب الهوائية.',
            colorHex: '#E2E8F0',
            materialPreset: 'organic',
            position: [0, 3.2, 0],
            elements: [
              { shape: 'cylinder', position: [0, 0, 0], scale: [0.28, 1.8, 0.28], rotation: [0, 0, 0] },
              { shape: 'torus', position: [0, 0.4, 0], scale: [0.34, 0.34, 0.34], rotation: [1.57, 0, 0] },
            ],
          },
          {
            id: 'bronchi',
            labelAr: 'الشعبتان الهوائيتان',
            summaryAr: 'تفرعان ينقلان الهواء إلى الرئة اليمنى واليسرى.',
            colorHex: '#CBD5E1',
            position: [0, 2.2, 0],
            elements: [
              {
                shape: 'tube',
                position: [0, 0, 0],
                scale: [1, 1, 1],
                rotation: [0, 0, 0],
                tubePoints: [[0, 0.2, 0], [-0.8, -0.3, 0], [-1.3, -0.6, 0]],
                tubeRadius: 0.16,
              },
            ],
          },
          {
            id: 'right_lung',
            labelAr: 'الرئة اليمنى',
            summaryAr: 'تتكون من ثلاثة فصوص وتتم فيها عملية تبادل الغازات.',
            colorHex: '#F472B6',
            materialPreset: 'organic',
            position: [-1.5, 1.8, 0],
            animation: { kind: 'breathe', speed: 1.2, amplitude: 0.09 },
            elements: [
              { shape: 'ellipsoid', position: [0, 0.3, 0], scale: [0.9, 1.5, 0.75], rotation: [0, 0, 0.1] },
            ],
          },
        ],
        flowPaths: [
          {
            id: 'inhale_right',
            labelAr: 'مسار دخول الأكسجين',
            processKind: 'airflow',
            points: [[0, 4.2, 0], [0, 2.3, 0], [-1.3, 1.7, 0]],
            colorHex: '#38BDF8',
            particleCount: 12,
            speed: 0.65,
            radius: 0.08,
            showTube: true,
          },
        ],
        simulationControls: [
          {
            id: 'breathing_rate',
            labelAr: 'معدل التنفس',
            descriptionAr: 'زيادة معدل الشهيق والزفير كما يحدث أثناء التمارين الرياضية.',
            min: 0.5,
            max: 2.5,
            defaultValue: 1.0,
            unitAr: '×',
            affects: 'animation_speed',
          },
        ],
        steps: [
          { titleAr: 'دخول الهواء', narrationAr: 'يمر الهواء عبر القصبة الهوائية.', highlightPartId: 'trachea', explodeFactor: 0 },
          { titleAr: 'تمدد الرئة', narrationAr: 'تتوسع الرئة عند الشهيق.', highlightPartId: 'right_lung', explodeFactor: 0.25 },
        ],
      },
      'الجهاز التنفسي',
      { lessonId: 42, gradeLevelAr: 'الصف الثامن', sourceImageUsed: true }
    );

    assert.equal(clean.templateId, 'dynamic_blueprint');
    assert.equal(clean.visualizable, true);
    assert.equal(clean.dynamicBlueprintVersion, 2);
    assert.equal(clean.representationLevel, 'scientifically_accurate');
    assert.equal(clean.sourceImageUsed, true);
    assert.equal(clean.lessonId, 42);
    assert.equal(clean.parts.length, 3);
    assert.equal(clean.parts[0].elements?.length, 2);
    assert.equal(clean.parts[1].elements?.[0].shape, 'tube');
    assert.equal(clean.parts[1].elements?.[0].tubePoints?.length, 3);
    assert.equal(clean.parts[2].animation?.kind, 'breathe');
    assert.equal(clean.flowPaths?.length, 1);
    assert.equal(clean.simulationControls?.length, 1);
  });

  it('clamps legacy custom_assembly coordinates and shapes safely', () => {
    const clean = sanitizeAiSceneSpec(
      {
        templateId: 'custom_assembly',
        titleAr: 'طبقات الأرض الداخلية',
        backgroundHex: 'invalid-color',
        parts: [
          {
            id: 'core!',
            labelAr: 'اللب الداخلي',
            summaryAr: 'مركز الأرض الصلب',
            shape: 'sphere',
            position: [0, 1.5, 0],
            scale: [999, 0.01, 1],
            colorHex: '#EF4444',
          },
          {
            id: 'mantle',
            labelAr: 'الوشاح',
            summaryAr: 'طبقة صخرية منصهرة',
            shape: 'unknown_shape',
            position: [200, -100, 0],
            colorHex: '#F97316',
          },
          {
            id: 'crust',
            labelAr: 'القشرة الأرضية',
            summaryAr: 'الطبقة الخارجية التي نعيش عليها',
            shape: 'torus',
            position: [0, 1.5, 0],
            colorHex: '#059669',
          },
        ],
        steps: [
          { titleAr: 'ابدأ بالمركز', narrationAr: 'اللب الداخلي شديد الحرارة', highlightPartId: 'nonexistent' },
        ],
      },
      'طبقات الأرض'
    );

    assert.equal(clean.templateId, 'custom_assembly');
    assert.equal(clean.backgroundHex, '#EAF2F8');
    assert.equal(clean.parts.length, 3);
    assert.equal(clean.parts[0].id, 'core');
    assert.equal(clean.parts[0].scale?.[0], 3.2);
    assert.equal(clean.parts[0].scale?.[1], 0.2);
    assert.equal(clean.parts[1].shape, 'sphere');
    assert.equal(clean.parts[1].position?.[0], 6);
    assert.equal(clean.parts[1].position?.[1], -6);
    assert.equal(clean.steps[0].highlightPartId, 'core');
  });

  it('returns an honest non-visualizable response instead of substituting an unrelated 3D preset', () => {
    const nonViz = sanitizeAiSceneSpec(
      {
        visualizable: false,
        titleAr: 'الحروف الهجائية والحركات القصيرة',
        notVisualizableReasonAr: 'هذا درس لغوي يركز على نطق الحروف والحركات ولا يمثله نموذج علمي ثلاثي الأبعاد.',
        alternativePointsAr: ['الفتحة تُنطق بفتح الفم', 'الضمة تُنطق بضم الشفتين', 'الكسرة تُنطق بكسر الحرف'],
      },
      'الحروف الهجائية'
    );
    assert.equal(nonViz.visualizable, false);
    assert.equal(nonViz.parts.length, 0);
    assert.ok(nonViz.notVisualizableReasonAr?.includes('لغوي'));
    assert.equal(nonViz.alternativePointsAr?.length, 3);

    // Malformed single-part AI output also does NOT silently substitute water_cycle or electric_circuit
    const malformed = sanitizeAiSceneSpec(
      { templateId: 'dynamic_blueprint', parts: [{ id: 'only_one', labelAr: 'عنصر واحد' }] },
      'مفهوم غير مكتمل'
    );
    assert.equal(malformed.visualizable, false);
    assert.equal(malformed.parts.length, 0);
  });

  it('preserves type/kind shape aliases and infers tube/lathe/pyramid geometry cleanly', () => {
    const clean = sanitizeAiSceneSpec(
      {
        visualizable: true,
        templateId: 'dynamic_blueprint',
        titleAr: 'اختبار الأشكال المركبة',
        parts: [
          {
            id: 'trachea',
            labelAr: 'القصبة الهوائية',
            position: [0, 3, 0],
            elements: [
              { type: 'cylinder', scale: [0.3, 1.2, 0.3] },
              { kind: 'torus', position: [0, 0.3, 0], rotation: [1.57, 0, 0] },
            ],
          },
          {
            id: 'bronchi',
            labelAr: 'الشعبتان',
            position: [0, 2, 0],
            elements: [
              { type: 'wire', points: [[0, 0, 0], [-1, -0.6, 0]], radius: 0.14 },
              { type: 'square_pyramid', position: [1, 0, 0] },
            ],
          },
        ],
      },
      'اختبار'
    );

    assert.equal(clean.parts[0].elements?.[0].shape, 'cylinder');
    assert.equal(clean.parts[0].elements?.[1].shape, 'torus');
    assert.equal(clean.parts[1].elements?.[0].shape, 'tube');
    assert.equal(clean.parts[1].elements?.[0].tubePoints?.length, 2);
    assert.equal(clean.parts[1].elements?.[1].shape, 'cone');
    assert.equal(clean.parts[1].elements?.[1].radialSegments, 4);
  });
});
