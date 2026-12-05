import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGlbFromBlueprint,
  validateGlbOrGltfBuffer,
} from './glbBuilder.ts';
import {
  CURATED_3D_MODELS,
  canEditOrDeleteModel3d,
  canManage3dLibrary,
  canViewModel3d,
  computeConceptFingerprint,
  sanitizeAi3dGenerationPayload,
  scoreLessonToModelRelevance,
  scoreModelSearchRelevance,
} from './library3d.ts';

describe('GLB 2.0 Compiler & Strict Binary Validator', () => {
  it('compiles all curated educational 3D models into valid binary .glb files with real meshes and named parts', () => {
    assert.ok(CURATED_3D_MODELS.length >= 8);
    for (const seed of CURATED_3D_MODELS) {
      const built = buildGlbFromBlueprint(seed.blueprint);
      assert.ok(built.buffer.length > 500, `${seed.slug} buffer should be non-trivial`);
      assert.equal(built.buffer.readUInt32LE(0), 0x46546c67, 'GLB magic must equal glTF');
      assert.equal(built.buffer.readUInt32LE(4), 2, 'GLB version must be 2');
      assert.equal(built.buffer.readUInt32LE(8), built.buffer.length, 'GLB length must match buffer');
      assert.ok(built.meshCount >= 3, `${seed.slug} should have >= 3 named meshes`);
      assert.ok(built.vertexCount >= 200, `${seed.slug} should have >= 200 vertices`);
      assert.equal(built.partsMetadata.length, built.meshCount);

      const validation = validateGlbOrGltfBuffer(built.buffer, `${seed.slug}.glb`);
      assert.equal(validation.valid, true, `${seed.slug} must validate cleanly: ${validation.error}`);
      assert.equal(validation.format, 'glb');
      assert.equal(validation.meshCount, built.meshCount);
      assert.equal(validation.vertexCount, built.vertexCount);
      assert.ok(validation.nodeNames.length >= built.meshCount);
    }
  });

  it('rejects corrupted, disguised, truncated, external-URI, and unsupported files', () => {
    const fakePngAsGlb = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const r1 = validateGlbOrGltfBuffer(fakePngAsGlb, 'fake_model.glb');
    assert.equal(r1.valid, false);
    assert.match(r1.error || '', /GLB|glTF/);

    const validBuilt = buildGlbFromBlueprint(CURATED_3D_MODELS[0].blueprint);
    const truncated = validBuilt.buffer.subarray(0, 64);
    const r2 = validateGlbOrGltfBuffer(truncated, 'truncated.glb');
    assert.equal(r2.valid, false);

    const unsupported = validateGlbOrGltfBuffer(validBuilt.buffer, 'model.obj');
    assert.equal(unsupported.valid, false);

    const externalUriGltf = Buffer.from(
      JSON.stringify({
        asset: { version: '2.0' },
        buffers: [{ uri: 'external.bin', byteLength: 100 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
        accessors: [{ count: 3 }],
      }),
      'utf8'
    );
    const r3 = validateGlbOrGltfBuffer(externalUriGltf, 'scene.gltf');
    assert.equal(r3.valid, false);
    assert.match(r3.error || '', /خارجية|GLB/);
  });
});

describe('Search, Lesson Matching, Concept Fingerprinting & AI Sanitizer', () => {
  it('returns relevant matches for Arabic queries and zero score for unrelated queries', () => {
    const plantCell = {
      id: 1,
      titleAr: CURATED_3D_MODELS[0].titleAr,
      titleEn: CURATED_3D_MODELS[0].titleEn,
      descriptionAr: CURATED_3D_MODELS[0].descriptionAr,
      scientificSummaryAr: CURATED_3D_MODELS[0].scientificSummaryAr,
      scientificCategory: CURATED_3D_MODELS[0].scientificCategory,
      modelType: CURATED_3D_MODELS[0].modelType,
      keywordsJson: CURATED_3D_MODELS[0].keywords,
      partsJson: buildGlbFromBlueprint(CURATED_3D_MODELS[0].blueprint).partsMetadata,
    };

    assert.ok(scoreModelSearchRelevance(plantCell, 'خلية نباتية') > 50);
    assert.ok(scoreModelSearchRelevance(plantCell, 'البلاستيدات الخضراء') > 20);
    assert.equal(scoreModelSearchRelevance(plantCell, 'معركة بدر التاريخية'), 0);
    assert.equal(scoreModelSearchRelevance(plantCell, 'قواعد النحو والإعراب'), 0);

    assert.ok(
      scoreLessonToModelRelevance(
        { title: 'تركيب الخلية النباتية والبناء الضوئي', unitTitle: 'الخلايا الحية' },
        plantCell
      ) >= 40
    );
    assert.equal(
      scoreLessonToModelRelevance(
        { title: 'الفاعل ونائب الفاعل', unitTitle: 'القواعد النحوية' },
        plantCell
      ),
      0
    );
  });

  it('computes consistent duplicate concept fingerprints', () => {
    const fp1 = computeConceptFingerprint('الخلية النباتية', 'biology', ['النواة', 'البلاستيدات']);
    const fp2 = computeConceptFingerprint('خلية نباتية', 'biology', ['البلاستيدات', 'النواة']);
    assert.equal(fp1, fp2);
  });

  it('rejects non-visualizable AI payloads honestly and accepts valid multi-part payloads', () => {
    const nonVis = sanitizeAi3dGenerationPayload({
      visualizable: false,
      rejectionReasonAr: 'هذا مفهوم لغوي مجرد لا يملك بنية مجسمة ثلاثية الأبعاد.',
    });
    assert.equal(nonVis.valid, false);
    assert.equal(nonVis.visualizable, false);

    const validRes = sanitizeAi3dGenerationPayload({
      visualizable: true,
      titleAr: 'ذرة الهيدروجين',
      titleEn: 'Hydrogen Atom',
      descriptionAr: 'نموذج لذرة الهيدروجين.',
      scientificCategory: 'chemistry',
      modelType: 'atom',
      keywords: ['هيدروجين', 'بروتون', 'إلكترون'],
      parts: [
        {
          id: 'proton',
          nodeName: 'ProtonCore',
          labelAr: 'البروتون',
          summaryAr: 'نواة الذرة الموجبة.',
          colorHex: '#ef4444',
          subMeshes: [{ shape: 'sphere', size: [0.4, 0.4, 0.4], colorHex: '#ef4444' }],
        },
        {
          id: 'electron',
          nodeName: 'ElectronOrbit',
          labelAr: 'الإلكترون',
          summaryAr: 'إلكترون سالب يدور حول النواة.',
          colorHex: '#0ea5e9',
          subMeshes: [
            { shape: 'torus', size: [1.2, 0.03, 1.2], colorHex: '#38bdf8' },
            { shape: 'sphere', position: [1.2, 0, 0], size: [0.12, 0.12, 0.12], colorHex: '#0284c7' },
          ],
        },
      ],
    });
    assert.equal(validRes.valid, true);
    assert.ok(validRes.blueprint);
    const compiled = buildGlbFromBlueprint(validRes.blueprint!);
    assert.equal(validateGlbOrGltfBuffer(compiled.buffer, 'ai_hydrogen.glb').valid, true);
  });
});

describe('3D Library RBAC & Personal Privacy Isolation', () => {
  const privateDraft = {
    libraryScope: 'personal',
    isPublished: false,
    reviewStatus: 'draft',
    ownerUserId: 101,
    ownerStudentId: 501,
  };
  const pendingReviewModel = {
    ...privateDraft,
    reviewStatus: 'pending_review',
  };
  const publicApproved = {
    libraryScope: 'public',
    isPublished: true,
    reviewStatus: 'approved',
    ownerUserId: 1,
    ownerStudentId: null,
  };

  const studentA = { userId: 101, roles: ['learner' as const], studentProfileId: 501 };
  const studentB = { userId: 102, roles: ['learner' as const], studentProfileId: 502 };
  const contentMgr = { userId: 20, roles: ['content_manager' as const], studentProfileId: null };

  it('strictly isolates personal models between students while permitting owner and review access', () => {
    assert.equal(canViewModel3d(privateDraft, studentA), true);
    assert.equal(canViewModel3d(privateDraft, studentB), false);
    assert.equal(canEditOrDeleteModel3d(privateDraft, studentA), true);
    assert.equal(canEditOrDeleteModel3d(privateDraft, studentB), false);

    // Content manager cannot view untouched private student drafts, only pending/reviewed submissions
    assert.equal(canViewModel3d(privateDraft, contentMgr), false);
    assert.equal(canViewModel3d(pendingReviewModel, contentMgr), true);

    // Both students can view approved public models, neither can edit/delete them
    assert.equal(canViewModel3d(publicApproved, studentA), true);
    assert.equal(canViewModel3d(publicApproved, studentB), true);
    assert.equal(canEditOrDeleteModel3d(publicApproved, studentA), false);

    assert.equal(canManage3dLibrary(contentMgr.roles), true);
    assert.equal(canManage3dLibrary(studentA.roles), false);
  });
});
