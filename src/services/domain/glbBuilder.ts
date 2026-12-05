import * as THREE from 'three';
import type { Model3dPartMetadata } from '../../db/schema.ts';

export type GlbPrimitiveShape =
  | 'sphere'
  | 'ellipsoid'
  | 'box'
  | 'cylinder'
  | 'tapered_cylinder'
  | 'cone'
  | 'torus'
  | 'capsule'
  | 'octahedron'
  | 'icosahedron'
  | 'ring'
  | 'dome'
  | 'prism'
  | 'tube'
  | 'lathe';

export interface GlbSubMeshSpec {
  shape: GlbPrimitiveShape;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
  size?: [number, number, number]; // [w, h, d] or [radius, height, radialSegments]
  colorHex: string;
  emissiveHex?: string;
  emissiveIntensity?: number;
  roughness?: number;
  metalness?: number;
  opacity?: number;
  doubleSided?: boolean;
  /** Used for tube shape: array of 3D points [x,y,z] */
  points?: Array<[number, number, number]>;
  tubeRadius?: number;
  /** Used for lathe shape: array of 2D profile points [radius, y] */
  profile?: Array<[number, number]>;
  /** Optional partial sphere (for cutaways like Earth layers) */
  phiLength?: number;
  thetaLength?: number;
}

export interface GlbPartSpec {
  id: string;
  nodeName: string;
  labelAr: string;
  labelEn?: string;
  summaryAr: string;
  functionAr?: string;
  factAr?: string;
  colorHex: string;
  explodeOffset?: [number, number, number];
  labelAnchor?: [number, number, number];
  visibleByDefault?: boolean;
  subMeshes: GlbSubMeshSpec[];
}

export interface GlbModelBlueprint {
  titleAr: string;
  titleEn?: string;
  parts: GlbPartSpec[];
}

export interface BuiltGlbResult {
  buffer: Buffer;
  meshCount: number;
  vertexCount: number;
  partsMetadata: Model3dPartMetadata[];
}

export interface GlbValidationResult {
  valid: boolean;
  format?: 'glb' | 'gltf';
  meshCount: number;
  vertexCount: number;
  nodeNames: string[];
  error?: string;
}

export const MAX_3D_MODEL_BYTES = 15 * 1024 * 1024; // 15 MB

const GLB_MAGIC = 0x46546c67; // 'glTF'
const GLB_VERSION = 2;
const CHUNK_TYPE_JSON = 0x4e4f534a; // 'JSON'
const CHUNK_TYPE_BIN = 0x004e4942; // 'BIN\0'

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function parseHexToLinearRgb(hex: string | undefined, fallback = '#0d9488'): [number, number, number] {
  const safe = typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex.trim()) ? hex.trim() : fallback;
  const c = new THREE.Color(safe);
  // glTF PBR baseColorFactor is linear RGB
  c.convertSRGBToLinear();
  return [
    Number(clamp(c.r, 0, 1).toFixed(5)),
    Number(clamp(c.g, 0, 1).toFixed(5)),
    Number(clamp(c.b, 0, 1).toFixed(5)),
  ];
}

function buildGeometryForSubMesh(spec: GlbSubMeshSpec): THREE.BufferGeometry {
  const [s0, s1, s2] = spec.size ?? [0.6, 0.6, 0.6];
  let geom: THREE.BufferGeometry;

  switch (spec.shape) {
    case 'sphere': {
      const r = clamp(s0, 0.04, 6);
      const phiLength = spec.phiLength !== undefined ? clamp(spec.phiLength, 0.2, Math.PI * 2) : Math.PI * 2;
      const thetaLength = spec.thetaLength !== undefined ? clamp(spec.thetaLength, 0.2, Math.PI) : Math.PI;
      geom = new THREE.SphereGeometry(r, 24, 18, 0, phiLength, 0, thetaLength);
      break;
    }
    case 'ellipsoid': {
      const rx = clamp(s0, 0.04, 6);
      const ry = clamp(s1, 0.04, 6);
      const rz = clamp(s2, 0.04, 6);
      geom = new THREE.SphereGeometry(1, 24, 18);
      geom.scale(rx, ry, rz);
      break;
    }
    case 'box': {
      geom = new THREE.BoxGeometry(
        clamp(s0, 0.04, 10),
        clamp(s1, 0.04, 10),
        clamp(s2, 0.04, 10)
      );
      break;
    }
    case 'cylinder': {
      const r = clamp(s0, 0.03, 6);
      const h = clamp(s1, 0.05, 10);
      geom = new THREE.CylinderGeometry(r, r, h, 24);
      break;
    }
    case 'tapered_cylinder': {
      const rTop = clamp(s0, 0.01, 6);
      const rBot = clamp(s1, 0.02, 6);
      const h = clamp(s2, 0.05, 10);
      geom = new THREE.CylinderGeometry(rTop, rBot, h, 24);
      break;
    }
    case 'cone': {
      const r = clamp(s0, 0.04, 6);
      const h = clamp(s1, 0.06, 10);
      geom = new THREE.ConeGeometry(r, h, 24);
      break;
    }
    case 'torus': {
      const major = clamp(s0, 0.08, 8);
      const tube = clamp(s1, 0.015, 2.5);
      geom = new THREE.TorusGeometry(major, tube, 14, 36);
      break;
    }
    case 'capsule': {
      const r = clamp(s0, 0.04, 4);
      const len = clamp(s1, 0.06, 8);
      geom = new THREE.CapsuleGeometry(r, len, 10, 18);
      break;
    }
    case 'octahedron': {
      geom = new THREE.OctahedronGeometry(clamp(s0, 0.05, 6), 0);
      break;
    }
    case 'icosahedron': {
      geom = new THREE.IcosahedronGeometry(clamp(s0, 0.05, 6), 1);
      break;
    }
    case 'ring': {
      const innerR = clamp(s0, 0.05, 7);
      const outerR = clamp(Math.max(s1, innerR + 0.05), 0.1, 8);
      geom = new THREE.RingGeometry(innerR, outerR, 40);
      break;
    }
    case 'dome': {
      const r = clamp(s0, 0.05, 6);
      geom = new THREE.SphereGeometry(r, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52);
      break;
    }
    case 'prism': {
      const r = clamp(s0, 0.05, 6);
      const h = clamp(s1, 0.06, 10);
      const sides = Math.round(clamp(s2 || 6, 3, 12));
      geom = new THREE.CylinderGeometry(r, r, h, sides);
      break;
    }
    case 'tube': {
      const pts =
        Array.isArray(spec.points) && spec.points.length >= 2
          ? spec.points.map(
              (p) =>
                new THREE.Vector3(
                  clamp(p[0], -10, 10),
                  clamp(p[1], -10, 10),
                  clamp(p[2], -10, 10)
                )
            )
          : [new THREE.Vector3(-0.6, 0, 0), new THREE.Vector3(0, 0.4, 0), new THREE.Vector3(0.6, 0, 0)];
      const curve = new THREE.CatmullRomCurve3(pts);
      const radius = clamp(spec.tubeRadius ?? s0 ?? 0.08, 0.015, 1.5);
      geom = new THREE.TubeGeometry(curve, Math.max(18, pts.length * 8), radius, 12, false);
      break;
    }
    case 'lathe': {
      const profile =
        Array.isArray(spec.profile) && spec.profile.length >= 2
          ? spec.profile.map(
              (p) => new THREE.Vector2(clamp(Math.abs(p[0]), 0.01, 6), clamp(p[1], -6, 6))
            )
          : [
              new THREE.Vector2(0.01, -0.5),
              new THREE.Vector2(0.45, -0.2),
              new THREE.Vector2(0.35, 0.35),
              new THREE.Vector2(0.01, 0.55),
            ];
      geom = new THREE.LatheGeometry(profile, 24);
      break;
    }
    default: {
      geom = new THREE.SphereGeometry(0.5, 20, 16);
      break;
    }
  }

  // Apply local sub-mesh transform directly to vertices so parent node cleanly represents the part
  const pos = spec.position ?? [0, 0, 0];
  const rot = spec.rotation ?? [0, 0, 0];
  const scl = spec.scale ?? [1, 1, 1];
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(clamp(pos[0], -12, 12), clamp(pos[1], -12, 12), clamp(pos[2], -12, 12)),
    new THREE.Quaternion().setFromEuler(
      new THREE.Euler(clamp(rot[0], -Math.PI * 4, Math.PI * 4), clamp(rot[1], -Math.PI * 4, Math.PI * 4), clamp(rot[2], -Math.PI * 4, Math.PI * 4))
    ),
    new THREE.Vector3(clamp(scl[0], 0.05, 8), clamp(scl[1], 0.05, 8), clamp(scl[2], 0.05, 8))
  );

  geom.applyMatrix4(matrix);
  geom.computeVertexNormals();
  return geom;
}

function padTo4(buf: Buffer, padByte: number): Buffer {
  const rem = buf.length % 4;
  if (rem === 0) return buf;
  const pad = Buffer.alloc(4 - rem, padByte);
  return Buffer.concat([buf, pad]);
}

function sanitizeNodeName(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return cleaned || fallback;
}

/**
 * Compiles a structured multi-part educational 3D blueprint into a standards-compliant
 * glTF 2.0 binary (.glb) Buffer with real triangle geometry, normals, PBR materials,
 * and named nodes per scientific component. Runs purely in Node.js with zero DOM dependencies.
 */
export function buildGlbFromBlueprint(blueprint: GlbModelBlueprint): BuiltGlbResult {
  if (!blueprint.parts || blueprint.parts.length === 0) {
    throw new Error('لا يمكن بناء ملف ثلاثي الأبعاد بدون مكونات هندسية.');
  }

  const binChunks: Buffer[] = [];
  let binOffset = 0;

  const appendBin = (typed: Float32Array | Uint32Array | Uint16Array): { byteOffset: number; byteLength: number } => {
    const raw = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const padded = padTo4(raw, 0x00);
    const byteOffset = binOffset;
    binChunks.push(padded);
    binOffset += padded.length;
    return { byteOffset, byteLength: raw.length };
  };

  const bufferViews: Array<Record<string, unknown>> = [];
  const accessors: Array<Record<string, unknown>> = [];
  const materials: Array<Record<string, unknown>> = [];
  const meshes: Array<Record<string, unknown>> = [];
  const nodes: Array<Record<string, unknown>> = [];
  const rootChildren: number[] = [];

  const partsMetadata: Model3dPartMetadata[] = [];
  let totalVertexCount = 0;
  let totalMeshCount = 0;

  const usedNodeNames = new Set<string>();

  for (let pIdx = 0; pIdx < blueprint.parts.length; pIdx += 1) {
    const part = blueprint.parts[pIdx];
    const subMeshes = Array.isArray(part.subMeshes) ? part.subMeshes : [];
    if (subMeshes.length === 0) continue;

    let nodeName = sanitizeNodeName(part.nodeName || part.id, `part_${pIdx + 1}`);
    while (usedNodeNames.has(nodeName)) {
      nodeName = `${nodeName}_${pIdx + 1}`;
    }
    usedNodeNames.add(nodeName);

    const partPrimitives: Array<Record<string, unknown>> = [];
    const partBox = new THREE.Box3();

    for (let sIdx = 0; sIdx < subMeshes.length; sIdx += 1) {
      const sub = subMeshes[sIdx];
      const geom = buildGeometryForSubMesh(sub);
      const posAttr = geom.getAttribute('position');
      const normAttr = geom.getAttribute('normal');
      if (!posAttr || posAttr.count === 0) {
        geom.dispose();
        continue;
      }

      const positions = new Float32Array(posAttr.count * 3);
      const normals = new Float32Array(posAttr.count * 3);
      const min: [number, number, number] = [Infinity, Infinity, Infinity];
      const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];

      for (let i = 0; i < posAttr.count; i += 1) {
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        const z = posAttr.getZ(i);
        positions[i * 3] = x;
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = z;
        if (x < min[0]) min[0] = x;
        if (y < min[1]) min[1] = y;
        if (z < min[2]) min[2] = z;
        if (x > max[0]) max[0] = x;
        if (y > max[1]) max[1] = y;
        if (z > max[2]) max[2] = z;
        partBox.expandByPoint(new THREE.Vector3(x, y, z));

        if (normAttr && i < normAttr.count) {
          const nx = normAttr.getX(i);
          const ny = normAttr.getY(i);
          const nz = normAttr.getZ(i);
          const len = Math.hypot(nx, ny, nz) || 1;
          normals[i * 3] = nx / len;
          normals[i * 3 + 1] = ny / len;
          normals[i * 3 + 2] = nz / len;
        } else {
          normals[i * 3] = 0;
          normals[i * 3 + 1] = 1;
          normals[i * 3 + 2] = 0;
        }
      }

      const indexAttr = geom.getIndex();
      let indicesTyped: Uint16Array | Uint32Array;
      let indexComponentType: number;
      if (indexAttr) {
        const useUint32 = posAttr.count > 65535;
        indicesTyped = useUint32
          ? new Uint32Array(indexAttr.count)
          : new Uint16Array(indexAttr.count);
        for (let i = 0; i < indexAttr.count; i += 1) {
          indicesTyped[i] = indexAttr.getX(i);
        }
        indexComponentType = useUint32 ? 5125 : 5123;
      } else {
        const useUint32 = posAttr.count > 65535;
        indicesTyped = useUint32
          ? new Uint32Array(posAttr.count)
          : new Uint16Array(posAttr.count);
        for (let i = 0; i < posAttr.count; i += 1) {
          indicesTyped[i] = i;
        }
        indexComponentType = useUint32 ? 5125 : 5123;
      }

      const posSlice = appendBin(positions);
      const posBvIdx = bufferViews.length;
      bufferViews.push({
        buffer: 0,
        byteOffset: posSlice.byteOffset,
        byteLength: posSlice.byteLength,
        target: 34962, // ARRAY_BUFFER
      });
      const posAccIdx = accessors.length;
      accessors.push({
        bufferView: posBvIdx,
        componentType: 5126, // FLOAT
        count: posAttr.count,
        type: 'VEC3',
        min,
        max,
      });

      const normSlice = appendBin(normals);
      const normBvIdx = bufferViews.length;
      bufferViews.push({
        buffer: 0,
        byteOffset: normSlice.byteOffset,
        byteLength: normSlice.byteLength,
        target: 34962,
      });
      const normAccIdx = accessors.length;
      accessors.push({
        bufferView: normBvIdx,
        componentType: 5126,
        count: posAttr.count,
        type: 'VEC3',
      });

      const idxSlice = appendBin(indicesTyped);
      const idxBvIdx = bufferViews.length;
      bufferViews.push({
        buffer: 0,
        byteOffset: idxSlice.byteOffset,
        byteLength: idxSlice.byteLength,
        target: 34963, // ELEMENT_ARRAY_BUFFER
      });
      const idxAccIdx = accessors.length;
      accessors.push({
        bufferView: idxBvIdx,
        componentType: indexComponentType,
        count: indicesTyped.length,
        type: 'SCALAR',
      });

      const baseRgb = parseHexToLinearRgb(sub.colorHex || part.colorHex);
      const opacity = clamp(sub.opacity ?? 1, 0.08, 1);
      const roughness = clamp(sub.roughness ?? 0.48, 0.05, 1);
      const metalness = clamp(sub.metalness ?? 0.08, 0, 1);

      const matObj: Record<string, unknown> = {
        name: `${nodeName}_mat_${sIdx}`,
        pbrMetallicRoughness: {
          baseColorFactor: [baseRgb[0], baseRgb[1], baseRgb[2], opacity],
          metallicFactor: metalness,
          roughnessFactor: roughness,
        },
        doubleSided: Boolean(sub.doubleSided || opacity < 0.99 || sub.shape === 'ring' || sub.shape === 'dome'),
      };
      if (opacity < 0.99) {
        matObj.alphaMode = 'BLEND';
      }
      if (sub.emissiveHex && (sub.emissiveIntensity ?? 0) > 0) {
        const emRgb = parseHexToLinearRgb(sub.emissiveHex, '#000000');
        const mult = clamp(sub.emissiveIntensity ?? 0.35, 0, 1);
        matObj.emissiveFactor = [
          Number((emRgb[0] * mult).toFixed(5)),
          Number((emRgb[1] * mult).toFixed(5)),
          Number((emRgb[2] * mult).toFixed(5)),
        ];
      }

      const matIdx = materials.length;
      materials.push(matObj);

      partPrimitives.push({
        attributes: {
          POSITION: posAccIdx,
          NORMAL: normAccIdx,
        },
        indices: idxAccIdx,
        material: matIdx,
        mode: 4, // TRIANGLES
      });

      totalVertexCount += posAttr.count;
      geom.dispose();
    }

    if (partPrimitives.length === 0) continue;

    const meshIdx = meshes.length;
    meshes.push({
      name: `${nodeName}_mesh`,
      primitives: partPrimitives,
    });
    totalMeshCount += 1;

    const center = new THREE.Vector3();
    if (!partBox.isEmpty()) {
      partBox.getCenter(center);
    }

    const labelAnchor: [number, number, number] = part.labelAnchor ?? [
      Number(center.x.toFixed(3)),
      Number(center.y.toFixed(3)),
      Number(center.z.toFixed(3)),
    ];

    const explodeOffset: [number, number, number] = part.explodeOffset ?? [
      Number((center.x * 0.45).toFixed(3)),
      Number((center.y * 0.45).toFixed(3)),
      Number((center.z * 0.45).toFixed(3)),
    ];

    const nodeIdx = nodes.length;
    nodes.push({
      name: nodeName,
      mesh: meshIdx,
      extras: {
        partId: part.id,
        labelAr: part.labelAr,
        summaryAr: part.summaryAr,
      },
    });
    rootChildren.push(nodeIdx);

    partsMetadata.push({
      id: part.id,
      nodeName,
      labelAr: part.labelAr,
      labelEn: part.labelEn,
      summaryAr: part.summaryAr,
      functionAr: part.functionAr,
      factAr: part.factAr,
      colorHex: part.colorHex,
      explodeOffset,
      labelAnchor,
      visibleByDefault: part.visibleByDefault !== false,
    });
  }

  if (totalMeshCount === 0 || totalVertexCount === 0) {
    throw new Error('فشل تجميع الأشكال الهندسية لنموذج 3D صالح.');
  }

  const rootNodeIdx = nodes.length;
  nodes.push({
    name: 'FaheemModelRoot',
    children: rootChildren,
  });

  const binBuffer = Buffer.concat(binChunks);

  const gltfJson = {
    asset: {
      version: '2.0',
      generator: 'FAHEEM AI 3D Smart Educational Library Compiler',
    },
    scene: 0,
    scenes: [
      {
        name: blueprint.titleEn || blueprint.titleAr || 'EducationalScene',
        nodes: [rootNodeIdx],
      },
    ],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [
      {
        byteLength: binBuffer.length,
      },
    ],
  };

  const jsonBytes = padTo4(Buffer.from(JSON.stringify(gltfJson), 'utf8'), 0x20);
  const binBytes = padTo4(binBuffer, 0x00);

  const totalLength = 12 + 8 + jsonBytes.length + 8 + binBytes.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(GLB_VERSION, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonChunkHeader = Buffer.alloc(8);
  jsonChunkHeader.writeUInt32LE(jsonBytes.length, 0);
  jsonChunkHeader.writeUInt32LE(CHUNK_TYPE_JSON, 4);

  const binChunkHeader = Buffer.alloc(8);
  binChunkHeader.writeUInt32LE(binBytes.length, 0);
  binChunkHeader.writeUInt32LE(CHUNK_TYPE_BIN, 4);

  const glbBuffer = Buffer.concat([
    header,
    jsonChunkHeader,
    jsonBytes,
    binChunkHeader,
    binBytes,
  ]);

  return {
    buffer: glbBuffer,
    meshCount: totalMeshCount,
    vertexCount: totalVertexCount,
    partsMetadata,
  };
}

/**
 * Strictly validates uploaded or AI-generated .glb / .gltf files.
 * Rejects corrupted headers, non-3D disguised files, external unbundled .bin URIs,
 * empty geometry, or oversized files.
 */
export function validateGlbOrGltfBuffer(
  buffer: Buffer,
  filename: string
): GlbValidationResult {
  if (!buffer || buffer.length === 0) {
    return {
      valid: false,
      meshCount: 0,
      vertexCount: 0,
      nodeNames: [],
      error: 'ملف النموذج ثلاثي الأبعاد فارغ.',
    };
  }

  if (buffer.length > MAX_3D_MODEL_BYTES) {
    return {
      valid: false,
      meshCount: 0,
      vertexCount: 0,
      nodeNames: [],
      error: 'حجم ملف النموذج ثلاثي الأبعاد يتجاوز الحد الأقصى المسموح به (15 ميجابايت).',
    };
  }

  const lowerName = (filename || '').trim().toLowerCase();
  const isGlbExt = lowerName.endsWith('.glb');
  const isGltfExt = lowerName.endsWith('.gltf');

  if (!isGlbExt && !isGltfExt) {
    return {
      valid: false,
      meshCount: 0,
      vertexCount: 0,
      nodeNames: [],
      error: 'صيغة الملف غير مدعومة. الصيغ المعتمدة للمكتبة ثلاثية الأبعاد هي GLB و GLTF فقط.',
    };
  }

  let parsedJson: Record<string, unknown>;
  let format: 'glb' | 'gltf';

  if (isGlbExt) {
    format = 'glb';
    if (buffer.length < 28) {
      return {
        valid: false,
        meshCount: 0,
        vertexCount: 0,
        nodeNames: [],
        error: 'ملف GLB تالف أو مبتور (الترويسة الثنائية غير مكتملة).',
      };
    }

    const magic = buffer.readUInt32LE(0);
    const version = buffer.readUInt32LE(4);
    const declaredLength = buffer.readUInt32LE(8);

    if (magic !== GLB_MAGIC) {
      return {
        valid: false,
        meshCount: 0,
        vertexCount: 0,
        nodeNames: [],
        error: 'الملف ليس نموذج GLB ثلاثي الأبعاد صالحاً (ترويسة glTF الثنائية غير صحيحة).',
      };
    }

    if (version !== GLB_VERSION) {
      return {
        valid: false,
        meshCount: 0,
        vertexCount: 0,
        nodeNames: [],
        error: `إصدار ملف GLB (${version}) غير مدعوم. يجب أن يكون glTF 2.0.`,
      };
    }

    if (declaredLength > buffer.length || declaredLength < 28) {
      return {
        valid: false,
        meshCount: 0,
        vertexCount: 0,
        nodeNames: [],
        error: 'ملف GLB تالف: الطول المصرّح به في الترويسة لا يطابق حجم الملف الفعلي.',
      };
    }

    const chunk0Length = buffer.readUInt32LE(12);
    const chunk0Type = buffer.readUInt32LE(16);
    if (chunk0Type !== CHUNK_TYPE_JSON || 20 + chunk0Length > declaredLength) {
      return {
        valid: false,
        meshCount: 0,
        vertexCount: 0,
        nodeNames: [],
        error: 'ملف GLB تالف: مقطع البيانات الوصفية (JSON) غير صالح.',
      };
    }

    try {
      const jsonStr = buffer.subarray(20, 20 + chunk0Length).toString('utf8');
      parsedJson = JSON.parse(jsonStr) as Record<string, unknown>;
    } catch {
      return {
        valid: false,
        meshCount: 0,
        vertexCount: 0,
        nodeNames: [],
        error: 'ملف GLB تالف: تعذر تحليل بنية JSON الداخلية للنموذج.',
      };
    }

    // Verify optional BIN chunk bounds if present
    const nextOffset = 20 + chunk0Length;
    if (nextOffset + 8 <= declaredLength) {
      const chunk1Length = buffer.readUInt32LE(nextOffset);
      const chunk1Type = buffer.readUInt32LE(nextOffset + 4);
      if (chunk1Type === CHUNK_TYPE_BIN && nextOffset + 8 + chunk1Length > declaredLength) {
        return {
          valid: false,
          meshCount: 0,
          vertexCount: 0,
          nodeNames: [],
          error: 'ملف GLB تالف: مقطع الهندسة الثنائية (BIN) مبتور.',
        };
      }
    }
  } else {
    format = 'gltf';
    try {
      parsedJson = JSON.parse(buffer.toString('utf8')) as Record<string, unknown>;
    } catch {
      return {
        valid: false,
        meshCount: 0,
        vertexCount: 0,
        nodeNames: [],
        error: 'ملف GLTF تالف: تعذر قراءة بنية JSON.',
      };
    }

    // Reject external relative .bin / image URIs that would fail when served standalone
    const buffers = Array.isArray(parsedJson.buffers) ? parsedJson.buffers : [];
    for (const b of buffers) {
      const uri = typeof (b as { uri?: unknown })?.uri === 'string' ? (b as { uri: string }).uri : '';
      if (uri && !uri.startsWith('data:')) {
        return {
          valid: false,
          meshCount: 0,
          vertexCount: 0,
          nodeNames: [],
          error:
            'ملف GLTF يعتمد على ملفات خارجية منفصلة (.bin). يرجى تصديره بصيغة GLB مدمجة أو GLTF مضمّن بالكامل.',
        };
      }
    }
  }

  const asset = parsedJson.asset as { version?: string } | undefined;
  if (!asset || typeof asset.version !== 'string' || !asset.version.startsWith('2.')) {
    return {
      valid: false,
      meshCount: 0,
      vertexCount: 0,
      nodeNames: [],
      error: 'ملف النموذج لا يتوافق مع معيار glTF 2.0.',
    };
  }

  const meshes = Array.isArray(parsedJson.meshes) ? parsedJson.meshes : [];
  const accessors = Array.isArray(parsedJson.accessors) ? parsedJson.accessors : [];
  const nodes = Array.isArray(parsedJson.nodes) ? parsedJson.nodes : [];

  if (meshes.length === 0) {
    return {
      valid: false,
      meshCount: 0,
      vertexCount: 0,
      nodeNames: [],
      error: 'ملف النموذج ثلاثي الأبعاد لا يحتوي على أي مجسمات هندسية (meshes).',
    };
  }

  let validPrimitives = 0;
  let totalVertices = 0;

  for (const m of meshes) {
    const primitives = Array.isArray((m as { primitives?: unknown[] })?.primitives)
      ? ((m as { primitives: Array<{ attributes?: Record<string, number> }> }).primitives)
      : [];
    for (const prim of primitives) {
      const posAccIdx = prim?.attributes?.POSITION;
      if (typeof posAccIdx === 'number' && posAccIdx >= 0 && posAccIdx < accessors.length) {
        const acc = accessors[posAccIdx] as { count?: number };
        if (typeof acc?.count === 'number' && acc.count > 0) {
          validPrimitives += 1;
          totalVertices += acc.count;
        }
      }
    }
  }

  if (validPrimitives === 0 || totalVertices === 0) {
    return {
      valid: false,
      meshCount: 0,
      vertexCount: 0,
      nodeNames: [],
      error: 'ملف النموذج لا يحتوي على بيانات نقاط ثلاثية الأبعاد (POSITION) صالحة.',
    };
  }

  const nodeNames = nodes
    .map((n) => (typeof (n as { name?: unknown })?.name === 'string' ? (n as { name: string }).name.trim() : ''))
    .filter((name) => name.length > 0 && name !== 'FaheemModelRoot');

  return {
    valid: true,
    format,
    meshCount: meshes.length,
    vertexCount: totalVertices,
    nodeNames,
  };
}
