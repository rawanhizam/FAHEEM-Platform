import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  InteractiveSceneSpec,
  MaterialPreset,
  ScenePartInfo,
  SceneSubElement,
} from '../services/domain/sceneCatalog';

export interface ProjectedPartLabel {
  partId: string;
  labelAr: string;
  colorHex: string;
  x: number;
  y: number;
  visible: boolean;
}

export interface SceneControllerCallbacks {
  onSelectPart?: (partId: string | null) => void;
  onHoverPart?: (partId: string | null) => void;
  onProjectLabels?: (labels: ProjectedPartLabel[]) => void;
}

export interface EducationalSceneController {
  loadScene: (spec: InteractiveSceneSpec) => void;
  setExplodeFactor: (factor: number) => void;
  setSimulationScale: (scale: number) => void;
  setLabelsEnabled: (enabled: boolean) => void;
  setPlaying: (playing: boolean) => void;
  setAutoRotate: (enabled: boolean) => void;
  focusPart: (partId: string | null) => void;
  resetCamera: () => void;
  dispose: () => void;
}

function detectSoftwareWebGL(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
      if (/SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(renderer)) {
        return true;
      }
    }
  } catch {
    // ignore
  }
  return false;
}

function makeGridTexture(baseHex: string, lineHex: string, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = lineHex;
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 512; i += 32) {
    ctx.globalAlpha = i % 128 === 0 ? 0.32 : 0.12;
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

function makePlanetTexture(
  primaryHex: string,
  secondaryHex: string,
  accentHex: string,
  banded: boolean,
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, secondaryHex);
  grad.addColorStop(0.5, primaryHex);
  grad.addColorStop(1, secondaryHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  if (banded) {
    for (let y = 14; y < 245; y += 18) {
      ctx.fillStyle = y % 36 === 0 ? accentHex : secondaryHex;
      ctx.globalAlpha = 0.28 + (y % 5) * 0.05;
      ctx.fillRect(0, y, 512, 8 + (y % 7));
    }
  } else {
    ctx.globalAlpha = 0.35;
    for (let i = 0; i < 42; i++) {
      const x = (i * 97) % 512;
      const y = 24 + ((i * 53) % 208);
      const r = 10 + (i % 5) * 9;
      ctx.fillStyle = i % 3 === 0 ? accentHex : secondaryHex;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.4, r * 0.75, 0.2 * i, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

function makeContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 124);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.32)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.12)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeMaterialPresetTexture(
  preset: MaterialPreset,
  baseHex: string,
  maxAniso: number
): THREE.CanvasTexture | null {
  if (preset === 'matte' || preset === 'glass' || preset === 'glow' || preset === 'ceramic') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const base = new THREE.Color(baseHex || '#0F766E');
  const lighter = base.clone().lerp(new THREE.Color('#FFFFFF'), 0.24);
  const darker = base.clone().lerp(new THREE.Color('#0F172A'), 0.26);

  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, 256, 256);

  if (preset === 'organic') {
    // Subtle biological tissue / vascular stippling
    for (let i = 0; i < 65; i++) {
      const x = (i * 73) % 256;
      const y = (i * 41) % 256;
      const r = 6 + (i % 5) * 4;
      ctx.fillStyle = i % 2 === 0 ? `#${lighter.getHexString()}` : `#${darker.getHexString()}`;
      ctx.globalAlpha = 0.14;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.3, r * 0.85, (i * 0.4) % Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = `#${darker.getHexString()}`;
    ctx.globalAlpha = 0.16;
    ctx.lineWidth = 1.4;
    for (let v = 0; v < 10; v++) {
      ctx.beginPath();
      ctx.moveTo((v * 29) % 256, 0);
      ctx.bezierCurveTo((v * 47) % 256, 85, (v * 61) % 256, 170, (v * 37) % 256, 256);
      ctx.stroke();
    }
  } else if (preset === 'rocky') {
    // Layered geological strata and mineral grain
    for (let y = 0; y < 256; y += 14) {
      ctx.fillStyle = y % 28 === 0 ? `#${darker.getHexString()}` : `#${lighter.getHexString()}`;
      ctx.globalAlpha = 0.22;
      ctx.fillRect(0, y, 256, 6 + (y % 5));
    }
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = i % 3 === 0 ? `#${lighter.getHexString()}` : `#${darker.getHexString()}`;
      ctx.globalAlpha = 0.18;
      ctx.fillRect((i * 53) % 256, (i * 89) % 256, 3 + (i % 4), 2 + (i % 3));
    }
  } else if (preset === 'leaf') {
    // Botanical central midrib and lateral veins
    ctx.strokeStyle = `#${lighter.getHexString()}`;
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(128, 0);
    ctx.lineTo(128, 256);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    for (let y = 16; y < 250; y += 22) {
      ctx.beginPath();
      ctx.moveTo(128, y);
      ctx.lineTo(24, y - 16);
      ctx.moveTo(128, y);
      ctx.lineTo(232, y - 16);
      ctx.stroke();
    }
  } else if (preset === 'water') {
    // Soft caustic wave bands
    for (let y = 8; y < 256; y += 20) {
      ctx.strokeStyle = `#${lighter.getHexString()}`;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let x = 0; x <= 256; x += 16) {
        const wy = y + Math.sin((x / 256) * Math.PI * 4 + y) * 5;
        if (x === 0) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();
    }
  } else if (preset === 'metallic') {
    // Brushed metallic horizontal micro-streaks
    for (let y = 0; y < 256; y += 4) {
      ctx.fillStyle = y % 8 === 0 ? `#${lighter.getHexString()}` : `#${darker.getHexString()}`;
      ctx.globalAlpha = 0.12;
      ctx.fillRect(0, y, 256, 2);
    }
  }

  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

interface PartEntry {
  id: string;
  labelAr: string;
  colorHex: string;
  group: THREE.Group;
  basePos: THREE.Vector3;
  baseScale: THREE.Vector3;
  explodeOffset: THREE.Vector3;
  localLabelOffset: THREE.Vector3;
  materials: THREE.MeshStandardMaterial[];
  baseEmissive: THREE.Color[];
  baseEmissiveIntensity: number[];
}

export function createEducationalSceneController(
  container: HTMLDivElement,
  callbacks: SceneControllerCallbacks = {}
): EducationalSceneController {
  // Detect software WebGL before constructing renderer
  const probeCanvas = document.createElement('canvas');
  const probeGl =
    (probeCanvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
    (probeCanvas.getContext('webgl') as WebGLRenderingContext | null);
  const isSoftwareGl = probeGl ? detectSoftwareWebGL(probeGl) : false;

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(container.clientWidth || 640, container.clientHeight || 420);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  container.innerHTML = '';
  container.appendChild(renderer.domElement);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';

  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#EDF4F7');

  // Studio PMREM environment for physically based reflections on every device
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envRT = pmrem.fromScene(roomEnv, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.72;
  roomEnv.dispose();

  const camera = new THREE.PerspectiveCamera(
    44,
    (container.clientWidth || 640) / Math.max(1, container.clientHeight || 420),
    0.1,
    180
  );
  camera.position.set(0, 6, 11);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = 3.2;
  controls.maxDistance = 34;
  controls.maxPolarAngle = Math.PI * 0.49;

  // Studio 3-point lighting rig
  const hemiLight = new THREE.HemisphereLight(0xdceeff, 0x3b4856, 0.85);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
  keyLight.position.set(10, 16, 12);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 42;
    keyLight.shadow.camera.left = -12;
    keyLight.shadow.camera.right = 12;
    keyLight.shadow.camera.top = 12;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.025;
  }
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x9ad1ff, 0.65);
  rimLight.position.set(-10, 8, -10);
  scene.add(rimLight);

  let rootGroup = new THREE.Group();
  scene.add(rootGroup);

  const ownedDisposables: Array<{ dispose: () => void }> = [];
  const partEntries = new Map<string, PartEntry>();
  const animatedUpdaters: Array<(elapsed: number, dt: number) => void> = [];

  let currentSpec: InteractiveSceneSpec | null = null;
  let targetExplode = 0;
  let currentExplode = 0;
  let simulationScale = 1.0;
  let labelsEnabled = true;
  let lastLabelEmitMs = 0;
  let isPlaying = true;
  let selectedPartId: string | null = null;
  let hoveredPartId: string | null = null;
  let disposed = false;
  let rafId = 0;
  let syncTimerId = 0;
  let selectionHalo: THREE.Mesh | null = null;

  // Camera & projection scratch vectors (zero GC inside render loop)
  let cameraTransitionActive = false;
  const desiredCamPos = new THREE.Vector3();
  const desiredCamTarget = new THREE.Vector3();
  const defaultCamPos = new THREE.Vector3(0, 6, 11);
  const defaultCamTarget = new THREE.Vector3(0, 1, 0);
  const _tmpVec = new THREE.Vector3();
  const _projVec = new THREE.Vector3();
  const _bbox = new THREE.Box3();
  const _raycaster = new THREE.Raycaster();
  const _pointer = new THREE.Vector2();

  const track = <T extends { dispose: () => void }>(item: T): T => {
    ownedDisposables.push(item);
    return item;
  };

  const makeMat = (params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial =>
    track(new THREE.MeshStandardMaterial(params));

  const tagPart = (group: THREE.Group, partId: string, partSpec?: ScenePartInfo) => {
    const mats: THREE.MeshStandardMaterial[] = [];
    const baseEmissive: THREE.Color[] = [];
    const baseEmissiveIntensity: number[] = [];

    group.traverse((child) => {
      child.userData.partId = partId;
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = !isSoftwareGl;
        if (mesh.material instanceof THREE.MeshStandardMaterial) {
          mats.push(mesh.material);
          baseEmissive.push(mesh.material.emissive.clone());
          baseEmissiveIntensity.push(mesh.material.emissiveIntensity);
        }
      }
    });

    const offset = partSpec?.explodeOffset ?? [0, 0.8, 0];
    _bbox.setFromObject(group);
    const localAnchorY = _bbox.isEmpty()
      ? 0.9
      : Math.max(0.45, (_bbox.max.y - group.position.y) + 0.28);
    const localLabelOffset = partSpec?.labelAnchor
      ? new THREE.Vector3(
          partSpec.labelAnchor[0] - group.position.x,
          partSpec.labelAnchor[1] - group.position.y,
          partSpec.labelAnchor[2] - group.position.z
        )
      : new THREE.Vector3(0, localAnchorY, 0);

    partEntries.set(partId, {
      id: partId,
      labelAr: partSpec?.labelAr || partId,
      colorHex: partSpec?.colorHex || '#0F766E',
      group,
      basePos: group.position.clone(),
      baseScale: group.scale.clone(),
      explodeOffset: new THREE.Vector3(offset[0], offset[1], offset[2]),
      localLabelOffset,
      materials: mats,
      baseEmissive,
      baseEmissiveIntensity,
    });
  };

  const addGroundPedestal = (radius: number, darkTheme: boolean) => {
    const matTex = track(
      makeGridTexture(
        darkTheme ? '#182438' : '#E9EFF5',
        darkTheme ? '#38BDF8' : '#64748B',
        maxAniso
      )
    );
    const discGeo = track(new THREE.CylinderGeometry(radius, radius + 0.28, 0.24, 48));
    const discMat = makeMat({
      map: matTex,
      roughness: 0.78,
      metalness: 0.08,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.y = -0.14;
    disc.receiveShadow = !isSoftwareGl;
    rootGroup.add(disc);

    const rimGeo = track(new THREE.TorusGeometry(radius + 0.05, 0.045, 12, 64));
    const rimMat = makeMat({
      color: darkTheme ? '#38BDF8' : '#0F766E',
      roughness: 0.35,
      metalness: 0.45,
    });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.02;
    rootGroup.add(rim);

    const shadowTex = track(makeContactShadowTexture());
    const shadowGeo = track(new THREE.PlaneGeometry(radius * 2.5, radius * 2.5));
    const shadowMat = track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      })
    );
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.27;
    rootGroup.add(shadowPlane);
  };

  const addStarfield = () => {
    const count = 420;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 26 + ((i * 37) % 28);
      const theta = ((i * 137.5) % 360) * (Math.PI / 180);
      const phi = Math.acos(1 - 2 * ((i + 0.5) / count));
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = track(
      new THREE.PointsMaterial({
        color: 0xe2e8f0,
        size: 0.16,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.78,
      })
    );
    const stars = new THREE.Points(geo, mat);
    rootGroup.add(stars);
  };

  const clearCurrentScene = () => {
    scene.remove(rootGroup);
    rootGroup = new THREE.Group();
    scene.add(rootGroup);
    partEntries.clear();
    animatedUpdaters.length = 0;
    while (ownedDisposables.length > 0) {
      const item = ownedDisposables.pop();
      try {
        item?.dispose();
      } catch {
        // ignore
      }
    }
    selectedPartId = null;
    hoveredPartId = null;
    currentExplode = 0;
    targetExplode = 0;
    simulationScale = 1.0;
    selectionHalo = null;
  };

  const findPartSpec = (spec: InteractiveSceneSpec, id: string) =>
    spec.parts.find((p) => p.id === id);

  // =========================================================================
  // 1. SOLAR SYSTEM
  // =========================================================================
  const buildSolarSystem = (spec: InteractiveSceneSpec) => {
    addStarfield();

    // Sun with glowing corona + point light
    const sunGroup = new THREE.Group();
    const sunTex = track(makePlanetTexture('#F59E0B', '#F97316', '#FEF08A', false, maxAniso));
    const sunCore = new THREE.Mesh(
      track(new THREE.SphereGeometry(1.55, 36, 36)),
      makeMat({
        map: sunTex,
        emissive: new THREE.Color('#F59E0B'),
        emissiveIntensity: 0.75,
        roughness: 0.35,
      })
    );
    sunGroup.add(sunCore);

    const corona = new THREE.Mesh(
      track(new THREE.SphereGeometry(1.78, 28, 28)),
      track(
        new THREE.MeshBasicMaterial({
          color: '#FDE68A',
          transparent: true,
          opacity: 0.22,
          side: THREE.BackSide,
        })
      )
    );
    sunGroup.add(corona);

    const sunLight = new THREE.PointLight(0xfff1c1, 3.2, 40, 1.1);
    sunGroup.add(sunLight);
    rootGroup.add(sunGroup);
    tagPart(sunGroup, 'sun', findPartSpec(spec, 'sun'));

    const planets: Array<{
      id: string;
      orbit: number;
      radius: number;
      speed: number;
      angle: number;
      c1: string;
      c2: string;
      c3: string;
      banded: boolean;
      hasRings?: boolean;
      hasMoon?: boolean;
    }> = [
      { id: 'mercury', orbit: 2.8, radius: 0.28, speed: 0.78, angle: 0.4, c1: '#94A3B8', c2: '#64748B', c3: '#CBD5E1', banded: false },
      { id: 'venus', orbit: 4.2, radius: 0.44, speed: 0.56, angle: 1.8, c1: '#EAB308', c2: '#CA8A04', c3: '#FEF08A', banded: true },
      { id: 'earth', orbit: 6.0, radius: 0.52, speed: 0.42, angle: 0.0, c1: '#0284C7', c2: '#15803D', c3: '#F8FAFC', banded: false, hasMoon: true },
      { id: 'mars', orbit: 7.6, radius: 0.38, speed: 0.33, angle: 2.9, c1: '#DC2626', c2: '#991B1B', c3: '#FCA5A5', banded: false },
      { id: 'jupiter', orbit: 9.8, radius: 0.96, speed: 0.21, angle: 4.2, c1: '#D97706', c2: '#92400E', c3: '#FDE68A', banded: true },
      { id: 'saturn', orbit: 12.4, radius: 0.82, speed: 0.15, angle: 5.4, c1: '#FACC15', c2: '#B45309', c3: '#FEF9C3', banded: true, hasRings: true },
    ];

    for (const p of planets) {
      const orbitRing = new THREE.Mesh(
        track(new THREE.TorusGeometry(p.orbit, 0.022, 10, 96)),
        track(
          new THREE.MeshBasicMaterial({
            color: '#64748B',
            transparent: true,
            opacity: 0.36,
          })
        )
      );
      orbitRing.rotation.x = Math.PI / 2;
      rootGroup.add(orbitRing);

      const group = new THREE.Group();
      const tex = track(makePlanetTexture(p.c1, p.c2, p.c3, p.banded, maxAniso));
      const mesh = new THREE.Mesh(
        track(new THREE.SphereGeometry(p.radius, 32, 32)),
        makeMat({ map: tex, roughness: 0.62, metalness: 0.06 })
      );
      group.add(mesh);

      if (p.hasMoon) {
        const moonPivot = new THREE.Group();
        const moon = new THREE.Mesh(
          track(new THREE.SphereGeometry(0.14, 18, 18)),
          makeMat({ color: '#CBD5E1', roughness: 0.85 })
        );
        moon.position.set(0.95, 0.12, 0);
        moonPivot.add(moon);
        group.add(moonPivot);
        animatedUpdaters.push((t) => {
          moonPivot.rotation.y = t * 1.9;
        });
      }

      if (p.hasRings) {
        const ring = new THREE.Mesh(
          track(new THREE.RingGeometry(1.12, 1.88, 64)),
          makeMat({
            color: '#E7D39C',
            roughness: 0.65,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.84,
          })
        );
        ring.rotation.x = Math.PI * 0.42;
        ring.rotation.y = 0.28;
        group.add(ring);
      }

      group.position.set(Math.cos(p.angle) * p.orbit, 0, Math.sin(p.angle) * p.orbit);
      rootGroup.add(group);
      tagPart(group, p.id, findPartSpec(spec, p.id));

      const entry = partEntries.get(p.id)!;
      animatedUpdaters.push((t) => {
        const a = p.angle + t * p.speed;
        entry.basePos.set(Math.cos(a) * p.orbit, 0, Math.sin(a) * p.orbit);
        mesh.rotation.y = t * 0.6;
      });
    }

    animatedUpdaters.push((t) => {
      sunCore.rotation.y = t * 0.18;
    });
  };

  // =========================================================================
  // 2. WATER CYCLE
  // =========================================================================
  const buildWaterCycle = (spec: InteractiveSceneSpec) => {
    addGroundPedestal(5.6, false);

    // Sun Energy
    const sunGroup = new THREE.Group();
    const sunOrb = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.95, 28, 28)),
      makeMat({
        color: '#F59E0B',
        emissive: new THREE.Color('#F59E0B'),
        emissiveIntensity: 0.65,
        roughness: 0.25,
      })
    );
    sunGroup.add(sunOrb);
    for (let i = 0; i < 8; i++) {
      const ray = new THREE.Mesh(
        track(new THREE.ConeGeometry(0.12, 0.55, 8)),
        makeMat({ color: '#FDE047', emissive: new THREE.Color('#F59E0B'), emissiveIntensity: 0.4 })
      );
      const a = (i / 8) * Math.PI * 2;
      ray.position.set(Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0);
      ray.rotation.z = a - Math.PI / 2;
      sunGroup.add(ray);
    }
    sunGroup.position.set(-4.0, 5.0, -2.0);
    rootGroup.add(sunGroup);
    tagPart(sunGroup, 'sun_energy', findPartSpec(spec, 'sun_energy'));

    // Ocean basin
    const oceanGroup = new THREE.Group();
    const seabed = new THREE.Mesh(
      track(new THREE.BoxGeometry(4.6, 0.45, 5.8)),
      makeMat({ color: '#0369A1', roughness: 0.72 })
    );
    seabed.position.set(-2.1, 0.22, 0);
    oceanGroup.add(seabed);

    const waterSurface = new THREE.Mesh(
      track(new THREE.BoxGeometry(4.56, 0.28, 5.74)),
      makeMat({
        color: '#0EA5E9',
        roughness: 0.18,
        metalness: 0.15,
        transparent: true,
        opacity: 0.88,
      })
    );
    waterSurface.position.set(-2.1, 0.52, 0);
    oceanGroup.add(waterSurface);
    rootGroup.add(oceanGroup);
    tagPart(oceanGroup, 'ocean', findPartSpec(spec, 'ocean'));

    // Mountain & River terrain
    const mountainGroup = new THREE.Group();
    const landBase = new THREE.Mesh(
      track(new THREE.BoxGeometry(4.4, 0.8, 5.8)),
      makeMat({ color: '#15803D', roughness: 0.82 })
    );
    landBase.position.set(2.2, 0.4, 0);
    mountainGroup.add(landBase);

    const aquifer = new THREE.Mesh(
      track(new THREE.BoxGeometry(4.42, 0.22, 5.82)),
      makeMat({ color: '#0284C7', roughness: 0.4, transparent: true, opacity: 0.75 })
    );
    aquifer.position.set(2.2, 0.12, 0);
    mountainGroup.add(aquifer);

    const peak1 = new THREE.Mesh(
      track(new THREE.ConeGeometry(1.75, 3.2, 7)),
      makeMat({ color: '#64748B', roughness: 0.86 })
    );
    peak1.position.set(3.0, 2.2, -1.1);
    mountainGroup.add(peak1);

    const snowCap = new THREE.Mesh(
      track(new THREE.ConeGeometry(0.68, 1.15, 7)),
      makeMat({ color: '#F8FAFC', roughness: 0.55 })
    );
    snowCap.position.set(3.0, 3.3, -1.1);
    mountainGroup.add(snowCap);

    const peak2 = new THREE.Mesh(
      track(new THREE.ConeGeometry(1.35, 2.4, 6)),
      makeMat({ color: '#475569', roughness: 0.88 })
    );
    peak2.position.set(2.4, 1.85, 1.25);
    mountainGroup.add(peak2);

    // River curve flowing down to ocean
    const riverCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(2.8, 1.8, -0.5),
      new THREE.Vector3(1.6, 0.92, 0.2),
      new THREE.Vector3(0.4, 0.82, 0.4),
      new THREE.Vector3(-0.3, 0.62, 0.2),
    ]);
    const river = new THREE.Mesh(
      track(new THREE.TubeGeometry(riverCurve, 28, 0.24, 10, false)),
      makeMat({ color: '#38BDF8', roughness: 0.22, metalness: 0.15 })
    );
    mountainGroup.add(river);

    // Mini trees on hillside
    for (const [tx, tz] of [[1.1, -1.7], [1.6, -2.0], [1.2, 1.8], [3.5, 1.7]]) {
      const trunk = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.06, 0.09, 0.42, 8)),
        makeMat({ color: '#78350F', roughness: 0.9 })
      );
      trunk.position.set(tx, 1.0, tz);
      const canopy = new THREE.Mesh(
        track(new THREE.ConeGeometry(0.32, 0.72, 7)),
        makeMat({ color: '#059669', roughness: 0.75 })
      );
      canopy.position.set(tx, 1.45, tz);
      mountainGroup.add(trunk, canopy);
    }

    rootGroup.add(mountainGroup);
    tagPart(mountainGroup, 'mountain_river', findPartSpec(spec, 'mountain_river'));

    // Evaporation rising columns
    const evapGroup = new THREE.Group();
    const vaporSpheres: THREE.Mesh[] = [];
    const vaporMat = makeMat({
      color: '#BAE6FD',
      emissive: new THREE.Color('#38BDF8'),
      emissiveIntensity: 0.28,
      roughness: 0.35,
      transparent: true,
      opacity: 0.72,
    });
    for (let i = 0; i < 12; i++) {
      const drop = new THREE.Mesh(track(new THREE.SphereGeometry(0.16, 14, 14)), vaporMat);
      drop.position.set(
        -3.2 + (i % 4) * 0.75,
        1.0 + Math.floor(i / 4) * 0.85,
        -1.2 + (i % 3) * 1.1
      );
      evapGroup.add(drop);
      vaporSpheres.push(drop);
    }
    rootGroup.add(evapGroup);
    tagPart(evapGroup, 'evaporation', findPartSpec(spec, 'evaporation'));

    // Clouds (Condensation)
    const cloudGroup = new THREE.Group();
    const cloudMat = makeMat({ color: '#F8FAFC', roughness: 0.62 });
    const cloudPuffs: Array<[number, number, number, number]> = [
      [0.0, 4.4, -0.4, 0.82],
      [0.75, 4.55, -0.2, 0.92],
      [1.55, 4.45, 0.1, 0.86],
      [2.25, 4.35, -0.2, 0.74],
      [0.95, 4.95, -0.3, 0.72],
      [1.75, 4.88, -0.1, 0.68],
    ];
    for (const [cx, cy, cz, cr] of cloudPuffs) {
      const puff = new THREE.Mesh(track(new THREE.SphereGeometry(cr, 20, 20)), cloudMat);
      puff.position.set(cx, cy, cz);
      cloudGroup.add(puff);
    }
    rootGroup.add(cloudGroup);
    tagPart(cloudGroup, 'clouds', findPartSpec(spec, 'clouds'));

    // Precipitation raindrops
    const rainGroup = new THREE.Group();
    const rainMat = makeMat({
      color: '#2563EB',
      emissive: new THREE.Color('#3B82F6'),
      emissiveIntensity: 0.3,
      roughness: 0.2,
    });
    const raindrops: THREE.Mesh[] = [];
    for (let i = 0; i < 18; i++) {
      const drop = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.055, 0.18, 6, 10)), rainMat);
      drop.position.set(
        0.9 + (i % 5) * 0.42,
        1.6 + ((i * 0.67) % 2.4),
        -0.7 + (i % 3) * 0.65
      );
      rainGroup.add(drop);
      raindrops.push(drop);
    }
    rootGroup.add(rainGroup);
    tagPart(rainGroup, 'precipitation', findPartSpec(spec, 'precipitation'));

    animatedUpdaters.push((t) => {
      sunGroup.rotation.z = t * 0.22;
      waterSurface.position.y = 0.52 + Math.sin(t * 2.1) * 0.04;
      for (let i = 0; i < vaporSpheres.length; i++) {
        const v = vaporSpheres[i];
        v.position.y = 0.9 + ((t * 0.85 + i * 0.37) % 2.9);
      }
      for (let i = 0; i < raindrops.length; i++) {
        const d = raindrops[i];
        d.position.y = 3.9 - ((t * 1.9 + i * 0.31) % 2.5);
      }
    });
  };

  // =========================================================================
  // 3. PLANT CELL
  // =========================================================================
  const buildPlantCell = (spec: InteractiveSceneSpec) => {
    addGroundPedestal(5.4, false);

    // Hexagonal Cell Wall
    const wallGroup = new THREE.Group();
    const outerShape = new THREE.Shape();
    const hexR = 3.8;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const x = Math.cos(a) * hexR;
      const y = Math.sin(a) * hexR;
      if (i === 0) outerShape.moveTo(x, y);
      else outerShape.lineTo(x, y);
    }
    outerShape.closePath();

    const wallMesh = new THREE.Mesh(
      track(
        new THREE.ExtrudeGeometry(outerShape, {
          depth: 0.72,
          bevelEnabled: true,
          bevelThickness: 0.14,
          bevelSize: 0.14,
          bevelSegments: 3,
        })
      ),
      makeMat({ color: '#15803D', roughness: 0.55, metalness: 0.06 })
    );
    wallMesh.rotation.x = -Math.PI / 2;
    wallMesh.position.y = 0.08;
    wallGroup.add(wallMesh);

    // Inner cytoplasm floor
    const cytoShape = new THREE.Shape();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const x = Math.cos(a) * (hexR - 0.38);
      const y = Math.sin(a) * (hexR - 0.38);
      if (i === 0) cytoShape.moveTo(x, y);
      else cytoShape.lineTo(x, y);
    }
    cytoShape.closePath();
    const cyto = new THREE.Mesh(
      track(new THREE.ExtrudeGeometry(cytoShape, { depth: 0.78, bevelEnabled: false })),
      makeMat({ color: '#BBF7D0', roughness: 0.42 })
    );
    cyto.rotation.x = -Math.PI / 2;
    cyto.position.y = 0.12;
    wallGroup.add(cyto);

    rootGroup.add(wallGroup);
    tagPart(wallGroup, 'cell_wall', findPartSpec(spec, 'cell_wall'));

    // Nucleus + Nucleolus
    const nucGroup = new THREE.Group();
    const nuclearEnvelope = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.95, 32, 32)),
      makeMat({ color: '#7C3AED', roughness: 0.38, metalness: 0.1 })
    );
    const nucleolus = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.36, 22, 22)),
      makeMat({ color: '#4C1D95', emissive: new THREE.Color('#6D28D9'), emissiveIntensity: 0.25, roughness: 0.3 })
    );
    nucleolus.position.set(0.32, 0.38, 0.42);
    nucGroup.add(nuclearEnvelope, nucleolus);
    nucGroup.position.set(-1.35, 1.35, 0.35);
    rootGroup.add(nucGroup);
    tagPart(nucGroup, 'nucleus', findPartSpec(spec, 'nucleus'));

    // Central Vacuole
    const vacGroup = new THREE.Group();
    const vac = new THREE.Mesh(
      track(new THREE.SphereGeometry(1.18, 28, 28)),
      makeMat({
        color: '#38BDF8',
        roughness: 0.15,
        metalness: 0.08,
        transparent: true,
        opacity: 0.82,
      })
    );
    vac.scale.set(1.25, 0.72, 1.05);
    vacGroup.add(vac);
    vacGroup.position.set(1.05, 1.22, -0.35);
    rootGroup.add(vacGroup);
    tagPart(vacGroup, 'vacuole', findPartSpec(spec, 'vacuole'));

    // Chloroplasts (3 composite capsules with grana rings)
    const chloroGroup = new THREE.Group();
    const chloroMat = makeMat({ color: '#10B981', roughness: 0.32, metalness: 0.08 });
    const granaMat = makeMat({ color: '#065F46', roughness: 0.45 });
    for (const [cx, cz, ry] of [[-1.6, -1.35, 0.4], [-0.4, -2.05, -0.5], [-2.2, 1.4, 1.1]]) {
      const cItem = new THREE.Group();
      const body = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.28, 0.56, 8, 16)), chloroMat);
      body.rotation.z = Math.PI / 2;
      cItem.add(body);
      for (const ox of [-0.22, 0, 0.22]) {
        const disc = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 14)), granaMat);
        disc.position.set(ox, 0.2, 0);
        cItem.add(disc);
      }
      cItem.position.set(cx, 1.15, cz);
      cItem.rotation.y = ry;
      chloroGroup.add(cItem);
    }
    rootGroup.add(chloroGroup);
    tagPart(chloroGroup, 'chloroplasts', findPartSpec(spec, 'chloroplasts'));

    // Mitochondria (2 folded-cristae organelles)
    const mitoGroup = new THREE.Group();
    const mitoMat = makeMat({ color: '#EA580C', roughness: 0.38 });
    const cristaeMat = makeMat({ color: '#FDBA74', roughness: 0.45 });
    for (const [mx, mz, ry] of [[1.65, 1.35, -0.6], [2.15, -1.55, 0.9]]) {
      const m = new THREE.Group();
      const shell = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.24, 0.62, 8, 16)), mitoMat);
      shell.rotation.z = Math.PI / 2;
      const ridge = new THREE.Mesh(track(new THREE.TorusGeometry(0.16, 0.045, 8, 20)), cristaeMat);
      ridge.position.y = 0.18;
      m.add(shell, ridge);
      m.position.set(mx, 1.12, mz);
      m.rotation.y = ry;
      mitoGroup.add(m);
    }
    rootGroup.add(mitoGroup);
    tagPart(mitoGroup, 'mitochondria', findPartSpec(spec, 'mitochondria'));

    // Golgi Apparatus
    const golgiGroup = new THREE.Group();
    const golgiMat = makeMat({ color: '#D97706', roughness: 0.42 });
    for (let i = 0; i < 4; i++) {
      const arc = new THREE.Mesh(
        track(new THREE.TorusGeometry(0.45 + i * 0.14, 0.065, 10, 24, Math.PI * 0.78)),
        golgiMat
      );
      arc.rotation.x = Math.PI / 2;
      arc.position.y = 1.05 + i * 0.05;
      golgiGroup.add(arc);
    }
    golgiGroup.position.set(0.0, 0.05, 1.55);
    rootGroup.add(golgiGroup);
    tagPart(golgiGroup, 'golgi', findPartSpec(spec, 'golgi'));

    animatedUpdaters.push((t) => {
      nucGroup.rotation.y = t * 0.25;
      vac.scale.y = 0.72 + Math.sin(t * 1.4) * 0.03;
    });
  };

  // =========================================================================
  // 4. ATOM MODEL (Carbon-12)
  // =========================================================================
  const buildAtomModel = (spec: InteractiveSceneSpec) => {
    addStarfield();

    const protonGroup = new THREE.Group();
    const neutronGroup = new THREE.Group();
    const protonMat = makeMat({
      color: '#EF4444',
      emissive: new THREE.Color('#B91C1C'),
      emissiveIntensity: 0.28,
      roughness: 0.28,
      metalness: 0.22,
    });
    const neutronMat = makeMat({
      color: '#94A3B8',
      roughness: 0.35,
      metalness: 0.35,
    });

    const offsets: Array<[number, number, number]> = [
      [0.36, 0.22, 0.18], [-0.36, -0.22, -0.18], [0.18, -0.36, 0.24],
      [-0.18, 0.36, -0.24], [0.24, 0.12, -0.36], [-0.24, -0.12, 0.36],
      [0.0, 0.42, 0.0], [0.0, -0.42, 0.0], [0.42, -0.12, -0.12],
      [-0.42, 0.12, 0.12], [0.05, 0.05, 0.44], [-0.05, -0.05, -0.44],
    ];
    offsets.forEach((pos, idx) => {
      const sphere = new THREE.Mesh(
        track(new THREE.SphereGeometry(0.32, 22, 22)),
        idx % 2 === 0 ? protonMat : neutronMat
      );
      sphere.position.set(pos[0], pos[1], pos[2]);
      if (idx % 2 === 0) protonGroup.add(sphere);
      else neutronGroup.add(sphere);
    });
    rootGroup.add(protonGroup, neutronGroup);
    tagPart(protonGroup, 'protons', findPartSpec(spec, 'protons'));
    tagPart(neutronGroup, 'neutrons', findPartSpec(spec, 'neutrons'));

    // Inner K Shell (2 electrons)
    const innerGroup = new THREE.Group();
    const innerRing = new THREE.Mesh(
      track(new THREE.TorusGeometry(2.2, 0.032, 12, 84)),
      makeMat({ color: '#38BDF8', emissive: new THREE.Color('#0284C7'), emissiveIntensity: 0.4, roughness: 0.25 })
    );
    innerGroup.add(innerRing);
    const eMatInner = makeMat({
      color: '#7DD3FC',
      emissive: new THREE.Color('#38BDF8'),
      emissiveIntensity: 0.85,
      roughness: 0.15,
    });
    const innerElectrons: THREE.Mesh[] = [];
    for (let i = 0; i < 2; i++) {
      const e = new THREE.Mesh(track(new THREE.SphereGeometry(0.22, 20, 20)), eMatInner);
      innerGroup.add(e);
      innerElectrons.push(e);
    }
    innerGroup.rotation.set(0.75, 0.2, 0.25);
    rootGroup.add(innerGroup);
    tagPart(innerGroup, 'inner_shell', findPartSpec(spec, 'inner_shell'));

    // Outer L Shell (4 valence electrons on 2 angled rings)
    const outerGroup = new THREE.Group();
    const outerRingMat = makeMat({
      color: '#818CF8',
      emissive: new THREE.Color('#4F46E5'),
      emissiveIntensity: 0.38,
      roughness: 0.28,
    });
    const ringA = new THREE.Mesh(track(new THREE.TorusGeometry(3.6, 0.032, 12, 96)), outerRingMat);
    const ringB = new THREE.Mesh(track(new THREE.TorusGeometry(3.6, 0.032, 12, 96)), outerRingMat);
    ringA.rotation.set(Math.PI / 3, 0.4, 0);
    ringB.rotation.set(-Math.PI / 3, -0.5, 0.6);
    outerGroup.add(ringA, ringB);

    const eMatOuter = makeMat({
      color: '#C7D2FE',
      emissive: new THREE.Color('#818CF8'),
      emissiveIntensity: 0.8,
      roughness: 0.15,
    });
    const outerE: Array<{ mesh: THREE.Mesh; parent: THREE.Mesh; offset: number }> = [];
    for (let i = 0; i < 2; i++) {
      const ea = new THREE.Mesh(track(new THREE.SphereGeometry(0.21, 18, 18)), eMatOuter);
      ringA.add(ea);
      outerE.push({ mesh: ea, parent: ringA, offset: i * Math.PI });
      const eb = new THREE.Mesh(track(new THREE.SphereGeometry(0.21, 18, 18)), eMatOuter);
      ringB.add(eb);
      outerE.push({ mesh: eb, parent: ringB, offset: i * Math.PI + Math.PI / 2 });
    }
    rootGroup.add(outerGroup);
    tagPart(outerGroup, 'outer_shell', findPartSpec(spec, 'outer_shell'));

    animatedUpdaters.push((t) => {
      protonGroup.rotation.y = t * 0.45;
      neutronGroup.rotation.y = t * 0.45;
      innerElectrons.forEach((el, idx) => {
        const a = t * 2.1 + idx * Math.PI;
        el.position.set(Math.cos(a) * 2.2, Math.sin(a) * 2.2, 0);
      });
      outerE.forEach((item, idx) => {
        const a = t * (1.35 + (idx % 2) * 0.15) + item.offset;
        item.mesh.position.set(Math.cos(a) * 3.6, Math.sin(a) * 3.6, 0);
      });
    });
  };

  // =========================================================================
  // 5. GEOMETRY SOLIDS
  // =========================================================================
  const buildGeometrySolids = (spec: InteractiveSceneSpec) => {
    addGroundPedestal(5.6, false);

    const addEdgeHighlight = (geo: THREE.BufferGeometry, parent: THREE.Group, color = '#0F172A') => {
      const edges = track(new THREE.EdgesGeometry(geo));
      const line = new THREE.LineSegments(
        edges,
        track(new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.35 }))
      );
      parent.add(line);
    };

    // Cube
    const cubeGroup = new THREE.Group();
    const cubeGeo = track(new THREE.BoxGeometry(1.75, 1.75, 1.75));
    cubeGroup.add(new THREE.Mesh(cubeGeo, makeMat({ color: '#0F766E', roughness: 0.35, metalness: 0.12 })));
    addEdgeHighlight(cubeGeo, cubeGroup, '#FFFFFF');
    cubeGroup.position.set(-3.4, 1.0, 0.4);
    rootGroup.add(cubeGroup);
    tagPart(cubeGroup, 'cube', findPartSpec(spec, 'cube'));

    // Cylinder
    const cylGroup = new THREE.Group();
    const cylGeo = track(new THREE.CylinderGeometry(0.85, 0.85, 2.1, 36));
    cylGroup.add(new THREE.Mesh(cylGeo, makeMat({ color: '#0284C7', roughness: 0.3, metalness: 0.18 })));
    const topCap = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.85, 0.04, 10, 36)),
      makeMat({ color: '#E0F2FE', roughness: 0.25, metalness: 0.45 })
    );
    topCap.rotation.x = Math.PI / 2;
    topCap.position.y = 1.05;
    cylGroup.add(topCap);
    cylGroup.position.set(-1.1, 1.15, -1.0);
    rootGroup.add(cylGroup);
    tagPart(cylGroup, 'cylinder', findPartSpec(spec, 'cylinder'));

    // Square Pyramid
    const pyrGroup = new THREE.Group();
    const pyrGeo = track(new THREE.ConeGeometry(1.28, 2.05, 4));
    pyrGroup.add(new THREE.Mesh(pyrGeo, makeMat({ color: '#D97706', roughness: 0.38, metalness: 0.14 })));
    addEdgeHighlight(pyrGeo, pyrGroup, '#FEF3C7');
    pyrGroup.rotation.y = Math.PI / 4;
    pyrGroup.position.set(1.2, 1.12, 0.9);
    rootGroup.add(pyrGroup);
    tagPart(pyrGroup, 'pyramid', findPartSpec(spec, 'pyramid'));

    // Cone
    const coneGroup = new THREE.Group();
    const coneGeo = track(new THREE.ConeGeometry(0.92, 2.15, 36));
    coneGroup.add(new THREE.Mesh(coneGeo, makeMat({ color: '#7C3AED', roughness: 0.32, metalness: 0.16 })));
    coneGroup.position.set(3.4, 1.15, -0.4);
    rootGroup.add(coneGroup);
    tagPart(coneGroup, 'cone', findPartSpec(spec, 'cone'));

    // Sphere
    const sphereGroup = new THREE.Group();
    const sphMesh = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.95, 36, 36)),
      makeMat({ color: '#E11D48', roughness: 0.22, metalness: 0.22 })
    );
    const equator = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.97, 0.025, 10, 48)),
      makeMat({ color: '#FFE4E6', roughness: 0.3 })
    );
    equator.rotation.x = Math.PI / 2;
    sphereGroup.add(sphMesh, equator);
    sphereGroup.position.set(0, 1.05, 2.2);
    rootGroup.add(sphereGroup);
    tagPart(sphereGroup, 'sphere', findPartSpec(spec, 'sphere'));

    animatedUpdaters.push((t) => {
      cubeGroup.rotation.y = t * 0.35;
      pyrGroup.rotation.y = Math.PI / 4 + t * 0.3;
      sphereGroup.rotation.y = t * 0.45;
    });
  };

  // =========================================================================
  // 6. HUMAN HEART
  // =========================================================================
  const buildHumanHeart = (spec: InteractiveSceneSpec) => {
    addGroundPedestal(4.6, false);

    const heartRoot = new THREE.Group();
    heartRoot.position.y = 1.6;
    rootGroup.add(heartRoot);

    const raGroup = new THREE.Group();
    const raMesh = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.88, 28, 28)),
      makeMat({ color: '#2563EB', roughness: 0.36, metalness: 0.08 })
    );
    raMesh.scale.set(1.0, 1.08, 0.92);
    const venaCava = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.28, 0.32, 1.25, 20)),
      makeMat({ color: '#1E40AF', roughness: 0.42 })
    );
    venaCava.position.set(-0.22, 1.05, 0);
    raGroup.add(raMesh, venaCava);
    raGroup.position.set(-0.98, 1.05, 0.15);
    heartRoot.add(raGroup);
    tagPart(raGroup, 'right_atrium', findPartSpec(spec, 'right_atrium'));

    const rvGroup = new THREE.Group();
    const rvMesh = new THREE.Mesh(
      track(new THREE.CapsuleGeometry(0.74, 1.05, 12, 24)),
      makeMat({ color: '#1D4ED8', roughness: 0.38, metalness: 0.06 })
    );
    rvMesh.rotation.z = -0.28;
    rvGroup.add(rvMesh);
    rvGroup.position.set(-0.76, -0.45, 0.25);
    heartRoot.add(rvGroup);
    tagPart(rvGroup, 'right_ventricle', findPartSpec(spec, 'right_ventricle'));

    const laGroup = new THREE.Group();
    const laMesh = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.86, 28, 28)),
      makeMat({ color: '#EF4444', roughness: 0.34, metalness: 0.08 })
    );
    laGroup.add(laMesh);
    laGroup.position.set(0.95, 1.08, 0.15);
    heartRoot.add(laGroup);
    tagPart(laGroup, 'left_atrium', findPartSpec(spec, 'left_atrium'));

    const lvGroup = new THREE.Group();
    const lvMesh = new THREE.Mesh(
      track(new THREE.CapsuleGeometry(0.86, 1.25, 12, 24)),
      makeMat({ color: '#B91C1C', roughness: 0.32, metalness: 0.08 })
    );
    lvMesh.rotation.z = 0.28;
    lvGroup.add(lvMesh);
    lvGroup.position.set(0.75, -0.52, 0.25);
    heartRoot.add(lvGroup);
    tagPart(lvGroup, 'left_ventricle', findPartSpec(spec, 'left_ventricle'));

    const aortaGroup = new THREE.Group();
    const aortaCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.45, 0.85, 0.1),
      new THREE.Vector3(0.65, 2.25, 0.0),
      new THREE.Vector3(-0.05, 2.85, -0.15),
      new THREE.Vector3(-0.68, 2.32, -0.35),
      new THREE.Vector3(-0.65, 1.25, -0.45),
    ]);
    const aortaTube = new THREE.Mesh(
      track(new THREE.TubeGeometry(aortaCurve, 36, 0.32, 16, false)),
      makeMat({ color: '#DC2626', roughness: 0.3, metalness: 0.1 })
    );
    aortaGroup.add(aortaTube);
    for (const bx of [-0.25, 0.05, 0.35]) {
      const branch = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.11, 0.13, 0.65, 14)),
        makeMat({ color: '#EF4444', roughness: 0.34 })
      );
      branch.position.set(bx, 3.05, -0.12);
      aortaGroup.add(branch);
    }
    heartRoot.add(aortaGroup);
    tagPart(aortaGroup, 'aorta', findPartSpec(spec, 'aorta'));

    // Realistic lub-dub rhythmic pulse
    animatedUpdaters.push((t) => {
      const phase = (t * 1.15) % 1;
      const beat =
        phase < 0.14
          ? Math.sin((phase / 0.14) * Math.PI) * 0.065
          : phase > 0.22 && phase < 0.34
            ? Math.sin(((phase - 0.22) / 0.12) * Math.PI) * 0.04
            : 0;
      const s = 1 + beat;
      heartRoot.scale.set(s, s, s);
    });
  };

  // =========================================================================
  // 7. ELECTRIC CIRCUIT
  // =========================================================================
  const buildElectricCircuit = (spec: InteractiveSceneSpec) => {
    addGroundPedestal(5.6, true);

    // Battery
    const batGroup = new THREE.Group();
    const batBody = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.62, 0.62, 2.05, 28)),
      makeMat({ color: '#0F766E', roughness: 0.32, metalness: 0.25 })
    );
    batBody.rotation.z = Math.PI / 2;
    const batTopBand = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.64, 0.64, 0.42, 28)),
      makeMat({ color: '#F59E0B', roughness: 0.28, metalness: 0.55 })
    );
    batTopBand.rotation.z = Math.PI / 2;
    batTopBand.position.x = 0.72;
    const posCap = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.24, 0.24, 0.24, 20)),
      makeMat({ color: '#CBD5E1', roughness: 0.22, metalness: 0.75 })
    );
    posCap.rotation.z = Math.PI / 2;
    posCap.position.x = 1.12;
    batGroup.add(batBody, batTopBand, posCap);
    batGroup.position.set(-3.1, 0.75, 0);
    batGroup.rotation.y = Math.PI / 2;
    rootGroup.add(batGroup);
    tagPart(batGroup, 'battery', findPartSpec(spec, 'battery'));

    // Closed rectangular loop of copper wire
    const wireGroup = new THREE.Group();
    const loopPts = [
      new THREE.Vector3(-3.1, 0.35, 1.05),
      new THREE.Vector3(-3.1, 0.35, 2.2),
      new THREE.Vector3(3.1, 0.35, 2.2),
      new THREE.Vector3(3.1, 0.35, -2.2),
      new THREE.Vector3(-3.1, 0.35, -2.2),
      new THREE.Vector3(-3.1, 0.35, -1.05),
    ];
    const wireCurve = new THREE.CatmullRomCurve3(loopPts, false, 'catmullrom', 0.08);
    const wireMesh = new THREE.Mesh(
      track(new THREE.TubeGeometry(wireCurve, 96, 0.095, 12, false)),
      makeMat({ color: '#D97706', roughness: 0.28, metalness: 0.72 })
    );
    wireGroup.add(wireMesh);

    // Animated electron/current pulses
    const chargeMat = makeMat({
      color: '#FEF08A',
      emissive: new THREE.Color('#FACC15'),
      emissiveIntensity: 0.95,
      roughness: 0.15,
    });
    const charges: THREE.Mesh[] = [];
    for (let i = 0; i < 12; i++) {
      const c = new THREE.Mesh(track(new THREE.SphereGeometry(0.14, 14, 14)), chargeMat);
      wireGroup.add(c);
      charges.push(c);
    }
    rootGroup.add(wireGroup);
    tagPart(wireGroup, 'wires', findPartSpec(spec, 'wires'));

    // Switch
    const switchGroup = new THREE.Group();
    const baseBlock = new THREE.Mesh(
      track(new THREE.BoxGeometry(1.5, 0.26, 0.75)),
      makeMat({ color: '#334155', roughness: 0.6 })
    );
    const lever = new THREE.Mesh(
      track(new THREE.BoxGeometry(1.15, 0.1, 0.14)),
      makeMat({ color: '#CBD5E1', roughness: 0.25, metalness: 0.75 })
    );
    lever.position.set(0, 0.24, 0);
    const knob = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.18, 16, 16)),
      makeMat({ color: '#EF4444', roughness: 0.35 })
    );
    knob.position.set(0.55, 0.32, 0);
    switchGroup.add(baseBlock, lever, knob);
    switchGroup.position.set(0, 0.36, 2.2);
    rootGroup.add(switchGroup);
    tagPart(switchGroup, 'switch', findPartSpec(spec, 'switch'));

    // Light Bulb
    const bulbGroup = new THREE.Group();
    const socket = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.56, 0.64, 0.42, 24)),
      makeMat({ color: '#475569', roughness: 0.45, metalness: 0.45 })
    );
    socket.position.y = 0.22;
    const brassBase = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.36, 0.36, 0.44, 24)),
      makeMat({ color: '#F59E0B', roughness: 0.28, metalness: 0.72 })
    );
    brassBase.position.y = 0.58;
    const glass = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.74, 28, 28)),
      makeMat({
        color: '#FEF9C3',
        emissive: new THREE.Color('#FACC15'),
        emissiveIntensity: 0.72,
        roughness: 0.12,
        transparent: true,
        opacity: 0.88,
      })
    );
    glass.position.y = 1.38;
    const filament = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.22, 0.04, 10, 24)),
      makeMat({ color: '#FFFFFF', emissive: new THREE.Color('#FEF08A'), emissiveIntensity: 1.4 })
    );
    filament.position.y = 1.38;
    const bulbLight = new THREE.PointLight(0xfef08a, 2.4, 10, 1.5);
    bulbLight.position.y = 1.45;
    bulbGroup.add(socket, brassBase, glass, filament, bulbLight);
    bulbGroup.position.set(3.1, 0.2, 0);
    rootGroup.add(bulbGroup);
    tagPart(bulbGroup, 'bulb', findPartSpec(spec, 'bulb'));

    // Resistor
    const resGroup = new THREE.Group();
    const resBody = new THREE.Mesh(
      track(new THREE.CapsuleGeometry(0.26, 0.92, 10, 20)),
      makeMat({ color: '#D6B88D', roughness: 0.45 })
    );
    resBody.rotation.z = Math.PI / 2;
    for (const [bx, col] of [[-0.28, '#DC2626'], [0, '#1D4ED8'], [0.28, '#F59E0B']] as const) {
      const band = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.275, 0.275, 0.11, 20)),
        makeMat({ color: col, roughness: 0.4 })
      );
      band.rotation.z = Math.PI / 2;
      band.position.x = bx;
      resGroup.add(band);
    }
    resGroup.add(resBody);
    resGroup.position.set(0, 0.56, -2.2);
    rootGroup.add(resGroup);
    tagPart(resGroup, 'resistor', findPartSpec(spec, 'resistor'));

    animatedUpdaters.push((t) => {
      for (let i = 0; i < charges.length; i++) {
        const u = (t * 0.24 + i / charges.length) % 1;
        wireCurve.getPointAt(u, _tmpVec);
        charges[i].position.copy(_tmpVec);
      }
      glass.material.emissiveIntensity = 0.65 + Math.sin(t * 3.2) * 0.1;
    });
  };

  // =========================================================================
  // 8. DYNAMIC COMPOSITE 3D SCIENTIFIC BLUEPRINT BUILDER
  // =========================================================================
  const buildSubElementMesh = (
    el: SceneSubElement,
    fallbackColor: string,
    fallbackPreset: MaterialPreset | undefined,
    texCache: Map<string, THREE.CanvasTexture | null>
  ): THREE.Object3D => {
    const colorHex = el.colorHex || fallbackColor || '#0F766E';
    const preset = el.materialPreset || fallbackPreset || 'matte';
    const cacheKey = `${preset}:${colorHex}`;
    let surfaceTex = texCache.get(cacheKey);
    if (surfaceTex === undefined) {
      surfaceTex = makeMaterialPresetTexture(preset, colorHex, maxAniso);
      if (surfaceTex) track(surfaceTex);
      texCache.set(cacheKey, surfaceTex);
    }

    const isGlass = preset === 'glass' || (el.opacity !== undefined && el.opacity < 0.96);
    const isGlow = preset === 'glow' || Boolean(el.emissiveHex && el.emissiveHex !== '#000000');

    const matParams: THREE.MeshStandardMaterialParameters = {
      color: colorHex,
      roughness:
        el.roughness ??
        (preset === 'glass' || preset === 'water'
          ? 0.16
          : preset === 'metallic'
            ? 0.26
            : preset === 'rocky'
              ? 0.86
              : preset === 'organic'
                ? 0.52
                : 0.42),
      metalness:
        el.metalness ??
        (preset === 'metallic' ? 0.72 : preset === 'ceramic' ? 0.18 : 0.1),
      emissive: isGlow
        ? new THREE.Color(el.emissiveHex || colorHex)
        : new THREE.Color(0x000000),
      emissiveIntensity: isGlow ? (preset === 'glow' ? 0.58 : 0.35) : 0,
      transparent: isGlass,
      opacity: isGlass ? Math.min(0.92, el.opacity ?? 0.55) : 1,
      side: el.shape === 'dome' || el.shape === 'lathe' ? THREE.DoubleSide : THREE.FrontSide,
    };
    if (surfaceTex) {
      matParams.map = surfaceTex;
    }
    const mat = makeMat(matParams);

    const containerGroup = new THREE.Group();
    let geo: THREE.BufferGeometry;

    switch (el.shape) {
      case 'tube': {
        const pts = (el.tubePoints || []).map((pt) => new THREE.Vector3(pt[0], pt[1], pt[2]));
        if (pts.length >= 2) {
          const curve = new THREE.CatmullRomCurve3(pts);
          const radius = el.tubeRadius ?? 0.16;
          geo = track(new THREE.TubeGeometry(curve, Math.max(20, pts.length * 10), radius, 14, false));
          const tubeMesh = new THREE.Mesh(geo, mat);
          containerGroup.add(tubeMesh);
          // Smooth spherical end-caps so vessels/bronchi never look hollow-cut
          const capGeo = track(new THREE.SphereGeometry(radius, 12, 12));
          const startCap = new THREE.Mesh(capGeo, mat);
          startCap.position.copy(pts[0]);
          const endCap = new THREE.Mesh(capGeo, mat);
          endCap.position.copy(pts[pts.length - 1]);
          containerGroup.add(startCap, endCap);
          containerGroup.position.set(el.position[0], el.position[1], el.position[2]);
          containerGroup.scale.set(el.scale[0], el.scale[1], el.scale[2]);
          containerGroup.rotation.set(el.rotation[0], el.rotation[1], el.rotation[2]);
          return containerGroup;
        }
        geo = track(new THREE.CapsuleGeometry(0.28, 0.75, 10, 20));
        break;
      }
      case 'lathe': {
        const pts = (el.latheProfile || []).map(([r, y]) => new THREE.Vector2(Math.max(0.01, r), y));
        if (pts.length >= 3) {
          geo = track(new THREE.LatheGeometry(pts, 32));
        } else {
          geo = track(new THREE.SphereGeometry(0.7, 28, 28));
        }
        break;
      }
      case 'box':
        geo = track(new THREE.BoxGeometry(1.1, 1.1, 1.1));
        break;
      case 'cylinder':
        geo = track(new THREE.CylinderGeometry(0.5, 0.5, 1.25, 28));
        break;
      case 'tapered_cylinder': {
        const ratio = el.topRadiusRatio ?? 0.62;
        geo = track(new THREE.CylinderGeometry(0.5 * ratio, 0.5, 1.25, 28));
        break;
      }
      case 'cone': {
        const segs = Math.max(3, Math.min(32, el.radialSegments ?? 28));
        geo = track(new THREE.ConeGeometry(0.72, 1.4, segs));
        if (segs <= 6) {
          const mesh = new THREE.Mesh(geo, mat);
          containerGroup.add(mesh);
          const edges = track(new THREE.EdgesGeometry(geo));
          const line = new THREE.LineSegments(
            edges,
            track(new THREE.LineBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.4 }))
          );
          containerGroup.add(line);
          containerGroup.position.set(el.position[0], el.position[1], el.position[2]);
          containerGroup.scale.set(el.scale[0], el.scale[1], el.scale[2]);
          containerGroup.rotation.set(el.rotation[0], el.rotation[1], el.rotation[2]);
          return containerGroup;
        }
        break;
      }
      case 'torus':
        geo = track(new THREE.TorusGeometry(0.62, 0.16, 16, 36));
        break;
      case 'capsule':
        geo = track(new THREE.CapsuleGeometry(0.38, 0.72, 10, 22));
        break;
      case 'octahedron':
        geo = track(new THREE.OctahedronGeometry(0.68, 0));
        break;
      case 'ring':
        geo = track(new THREE.TorusGeometry(0.85, 0.065, 12, 48));
        break;
      case 'dome':
        geo = track(new THREE.SphereGeometry(0.82, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.55));
        break;
      case 'prism': {
        const segs = Math.max(3, Math.min(8, el.radialSegments ?? 6));
        geo = track(new THREE.CylinderGeometry(0.65, 0.65, 1.2, segs));
        const mesh = new THREE.Mesh(geo, mat);
        containerGroup.add(mesh);
        const edges = track(new THREE.EdgesGeometry(geo));
        const line = new THREE.LineSegments(
          edges,
          track(new THREE.LineBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.35 }))
        );
        containerGroup.add(line);
        containerGroup.position.set(el.position[0], el.position[1], el.position[2]);
        containerGroup.scale.set(el.scale[0], el.scale[1], el.scale[2]);
        containerGroup.rotation.set(el.rotation[0], el.rotation[1], el.rotation[2]);
        return containerGroup;
      }
      case 'ellipsoid':
      case 'sphere':
      default:
        geo = track(new THREE.SphereGeometry(0.68, 28, 28));
        break;
    }

    const mesh = new THREE.Mesh(geo, mat);
    containerGroup.add(mesh);
    containerGroup.position.set(el.position[0], el.position[1], el.position[2]);
    containerGroup.scale.set(el.scale[0], el.scale[1], el.scale[2]);
    containerGroup.rotation.set(el.rotation[0], el.rotation[1], el.rotation[2]);
    return containerGroup;
  };

  const buildDynamicBlueprint = (spec: InteractiveSceneSpec) => {
    const bgColor = new THREE.Color(spec.backgroundHex || '#EAF2F8');
    const isDark = bgColor.r * 0.299 + bgColor.g * 0.587 + bgColor.b * 0.114 < 0.35;
    if (isDark) addStarfield();
    addGroundPedestal(5.8, isDark);

    const texCache = new Map<string, THREE.CanvasTexture | null>();
    const modelGroup = new THREE.Group();
    rootGroup.add(modelGroup);

    for (const part of spec.parts) {
      const group = new THREE.Group();
      const pos = part.position ?? part.focusTarget ?? [0, 1.6, 0];
      const scl = part.scale ?? [1, 1, 1];
      const rot = part.rotation ?? [0, 0, 0];

      if (Array.isArray(part.elements) && part.elements.length > 0) {
        for (const sub of part.elements) {
          const subObj = buildSubElementMesh(sub, part.colorHex, part.materialPreset, texCache);
          group.add(subObj);
        }
      } else {
        // Legacy single-shape compatibility
        const fallbackSub: SceneSubElement = {
          shape: part.shape || 'sphere',
          position: [0, 0, 0],
          scale: [1, 1, 1],
          rotation: [0, 0, 0],
          colorHex: part.colorHex,
          emissiveHex: part.emissiveHex,
          metalness: part.metalness,
          roughness: part.roughness,
          materialPreset: part.materialPreset,
        };
        group.add(buildSubElementMesh(fallbackSub, part.colorHex, part.materialPreset, texCache));
      }

      group.position.set(pos[0], pos[1], pos[2]);
      group.scale.set(scl[0], scl[1], scl[2]);
      group.rotation.set(rot[0], rot[1], rot[2]);

      modelGroup.add(group);
      tagPart(group, part.id, part);

      const entry = partEntries.get(part.id)!;
      const anim = part.animation;
      if (anim && anim.kind !== 'none') {
        const phase = anim.phaseOffset ?? 0;
        const amp = anim.amplitude ?? 0.08;
        const speed = anim.speed ?? 1.0;
        const initX = pos[0];
        const initY = pos[1];
        const initZ = pos[2];
        const initAngle = Math.atan2(initZ, initX);

        if (anim.kind === 'breathe') {
          animatedUpdaters.push((t) => {
            const wave = Math.sin(t * speed * simulationScale * 1.6 + phase);
            const sx = entry.baseScale.x * (1 + wave * amp);
            const sy = entry.baseScale.y * (1 + wave * amp * 0.75);
            const sz = entry.baseScale.z * (1 + wave * amp);
            group.scale.set(sx, sy, sz);
          });
        } else if (anim.kind === 'pulse') {
          animatedUpdaters.push((t) => {
            const cyc = ((t * speed * simulationScale * 0.95 + phase * 0.2) % 1 + 1) % 1;
            const beat =
              cyc < 0.14
                ? Math.sin((cyc / 0.14) * Math.PI) * amp
                : cyc > 0.22 && cyc < 0.34
                  ? Math.sin(((cyc - 0.22) / 0.12) * Math.PI) * amp * 0.6
                  : 0;
            const s = 1 + beat;
            group.scale.set(
              entry.baseScale.x * s,
              entry.baseScale.y * s,
              entry.baseScale.z * s
            );
          });
        } else if (anim.kind === 'spin') {
          animatedUpdaters.push((t) => {
            const v = t * speed * simulationScale;
            if (anim.axis === 'x') group.rotation.x = rot[0] + v;
            else if (anim.axis === 'z') group.rotation.z = rot[2] + v;
            else group.rotation.y = rot[1] + v;
          });
        } else if (anim.kind === 'orbit') {
          const radius = anim.orbitRadius ?? Math.max(1.2, Math.hypot(initX, initZ));
          animatedUpdaters.push((t) => {
            const a = initAngle + t * speed * simulationScale;
            entry.basePos.set(Math.cos(a) * radius, initY, Math.sin(a) * radius);
          });
        } else if (anim.kind === 'oscillate' || anim.kind === 'bob') {
          animatedUpdaters.push((t) => {
            const offset = Math.sin(t * speed * simulationScale * 1.8 + phase) * amp;
            if (anim.axis === 'x') entry.basePos.set(initX + offset, initY, initZ);
            else if (anim.axis === 'z') entry.basePos.set(initX, initY, initZ + offset);
            else entry.basePos.set(initX, initY + offset, initZ);
          });
        } else if (anim.kind === 'rise') {
          animatedUpdaters.push((t) => {
            const cyc = ((t * speed * simulationScale * 0.35 + phase * 0.15) % 1 + 1) % 1;
            entry.basePos.set(initX, initY + cyc * Math.max(0.4, amp * 4), initZ);
          });
        }
      } else if (part.orbitRadius && part.orbitSpeed) {
        const radius = part.orbitRadius;
        const speed = part.orbitSpeed;
        const baseY = pos[1];
        const initA = Math.atan2(pos[2], pos[0]);
        animatedUpdaters.push((t) => {
          const a = initA + t * speed * simulationScale;
          entry.basePos.set(Math.cos(a) * radius, baseY, Math.sin(a) * radius);
        });
      }
    }

    // Dynamic Scientific Process Flow Paths (airflow, oxygenated/deoxygenated blood, electrons, water, etc.)
    const flowPaths = spec.flowPaths || [];
    for (const fp of flowPaths) {
      if (!fp.points || fp.points.length < 2) continue;
      const curvePts = fp.points.map((pt) => new THREE.Vector3(pt[0], pt[1], pt[2]));
      const curve = new THREE.CatmullRomCurve3(curvePts);

      if (fp.showTube) {
        const channelGeo = track(
          new THREE.TubeGeometry(curve, Math.max(24, curvePts.length * 12), fp.radius * 1.35, 10, false)
        );
        const channelMat = makeMat({
          color: fp.tubeColorHex || fp.colorHex,
          roughness: 0.25,
          metalness: 0.08,
          transparent: true,
          opacity: fp.tubeOpacity ?? 0.24,
          depthWrite: false,
        });
        const channelMesh = new THREE.Mesh(channelGeo, channelMat);
        modelGroup.add(channelMesh);
      }

      const particleGeo = track(new THREE.SphereGeometry(fp.radius, 12, 12));
      const particleMat = makeMat({
        color: fp.colorHex,
        emissive: new THREE.Color(fp.colorHex),
        emissiveIntensity: 0.78,
        roughness: 0.2,
      });

      const particles: THREE.Mesh[] = [];
      for (let i = 0; i < fp.particleCount; i++) {
        const m = new THREE.Mesh(particleGeo, particleMat);
        modelGroup.add(m);
        particles.push(m);
      }

      animatedUpdaters.push((t) => {
        for (let i = 0; i < particles.length; i++) {
          const u = ((t * fp.speed * simulationScale + i / particles.length) % 1 + 1) % 1;
          curve.getPointAt(u, _tmpVec);
          particles[i].position.copy(_tmpVec);
        }
      });
    }

    // Auto-ground dynamic assembly so NO part or molecule ever clips below the stage floor (y=0)
    const assemblyBox = new THREE.Box3();
    for (const entry of partEntries.values()) {
      entry.group.updateMatrixWorld(true);
      assemblyBox.expandByObject(entry.group);
    }
    if (isFinite(assemblyBox.min.y) && assemblyBox.min.y < 0.25) {
      const liftY = 0.28 - assemblyBox.min.y;
      modelGroup.position.y += liftY;
      defaultCamTarget.y += liftY * 0.8;
      defaultCamPos.y += liftY * 0.8;
      desiredCamTarget.copy(defaultCamTarget);
      desiredCamPos.copy(defaultCamPos);
      camera.position.copy(defaultCamPos);
      controls.target.copy(defaultCamTarget);
      controls.update();
    }

    // Visual selection halo ring (highlights selected part smoothly)
    const haloGeo = track(new THREE.TorusGeometry(0.95, 0.035, 10, 48));
    const haloMat = track(
      new THREE.MeshBasicMaterial({
        color: '#38BDF8',
        transparent: true,
        opacity: 0.85,
      })
    );
    selectionHalo = new THREE.Mesh(haloGeo, haloMat);
    selectionHalo.rotation.x = Math.PI / 2;
    selectionHalo.visible = false;
    rootGroup.add(selectionHalo);
  };

  // =========================================================================
  // Highlight & Raycasting
  // =========================================================================
  const updatePartHighlights = () => {
    for (const [id, entry] of partEntries.entries()) {
      const isSelected = id === selectedPartId;
      const isHovered = id === hoveredPartId;
      for (let i = 0; i < entry.materials.length; i++) {
        const mat = entry.materials[i];
        if (isSelected) {
          mat.emissive.set('#38BDF8');
          mat.emissiveIntensity = Math.max(0.42, entry.baseEmissiveIntensity[i] + 0.35);
        } else if (isHovered) {
          mat.emissive.set('#FDE68A');
          mat.emissiveIntensity = Math.max(0.24, entry.baseEmissiveIntensity[i] + 0.18);
        } else {
          mat.emissive.copy(entry.baseEmissive[i]);
          mat.emissiveIntensity = entry.baseEmissiveIntensity[i];
        }
      }
    }
  };

  let downX = 0;
  let downY = 0;

  const pickPartAtEvent = (e: PointerEvent): string | null => {
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_pointer, camera);
    const hits = _raycaster.intersectObjects(rootGroup.children, true);
    for (const hit of hits) {
      const pid = hit.object.userData?.partId as string | undefined;
      if (pid && partEntries.has(pid)) {
        return pid;
      }
    }
    return null;
  };

  const onPointerDown = (e: PointerEvent) => {
    downX = e.clientX;
    downY = e.clientY;
    cameraTransitionActive = false;
  };

  const onPointerUp = (e: PointerEvent) => {
    const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
    if (dist > 7) return; // orbit drag, not click
    const picked = pickPartAtEvent(e);
    selectedPartId = picked;
    updatePartHighlights();
    if (picked) {
      focusPartInternal(picked);
    }
    callbacks.onSelectPart?.(picked);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (isSoftwareGl) return; // skip hover raycast on software WebGL for snappy frame pacing
    const picked = pickPartAtEvent(e);
    if (picked !== hoveredPartId) {
      hoveredPartId = picked;
      renderer.domElement.style.cursor = picked ? 'pointer' : 'grab';
      updatePartHighlights();
      callbacks.onHoverPart?.(picked);
    }
  };

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointermove', onPointerMove);

  const focusPartInternal = (partId: string | null) => {
    if (!partId || !partEntries.has(partId)) {
      desiredCamPos.copy(defaultCamPos);
      desiredCamTarget.copy(defaultCamTarget);
      cameraTransitionActive = true;
      return;
    }
    const entry = partEntries.get(partId)!;
    const worldCenter = entry.group.getWorldPosition(_tmpVec);
    desiredCamTarget.copy(worldCenter);
    desiredCamPos.set(worldCenter.x + 3.8, worldCenter.y + 2.6, worldCenter.z + 5.2);
    cameraTransitionActive = true;
  };

  // ResizeObserver for crisp responsive viewport
  const resizeObserver = new ResizeObserver(() => {
    if (disposed) return;
    const w = Math.max(240, container.clientWidth);
    const h = Math.max(200, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });
  resizeObserver.observe(container);

  // =========================================================================
  // Animation Loop with Software-WebGL GPU-Fence Pacing (per threejs SKILL.md)
  // =========================================================================
  let lastTime = performance.now();
  let simElapsed = 0;

  const afterDraw = (next: () => void) => {
    if (disposed) return;
    if (!isSoftwareGl) {
      rafId = requestAnimationFrame(next);
      return;
    }
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        if (sync && gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) {
          syncTimerId = window.setTimeout(poll, 12);
        } else {
          if (sync) gl.deleteSync(sync);
          syncTimerId = window.setTimeout(next, 80);
        }
      };
      syncTimerId = window.setTimeout(poll, 0);
    } else {
      syncTimerId = window.setTimeout(next, 90);
    }
  };

  const emitProjectedLabels = (force = false) => {
    if (!callbacks.onProjectLabels) return;
    if (!labelsEnabled || partEntries.size === 0) {
      if (force) callbacks.onProjectLabels([]);
      return;
    }
    const now = performance.now();
    if (!force && now - lastLabelEmitMs < 110) return;
    lastLabelEmitMs = now;

    const w = renderer.domElement.clientWidth || container.clientWidth || 640;
    const h = renderer.domElement.clientHeight || container.clientHeight || 420;
    const projected: ProjectedPartLabel[] = [];

    for (const entry of partEntries.values()) {
      entry.group.getWorldPosition(_projVec);
      _projVec.add(entry.localLabelOffset);
      _projVec.project(camera);

      const inFront = _projVec.z >= -1 && _projVec.z <= 1;
      const x = (_projVec.x * 0.5 + 0.5) * w;
      const y = (-_projVec.y * 0.5 + 0.5) * h;
      const inBounds = inFront && x > 28 && x < w - 28 && y > 56 && y < h - 78;

      projected.push({
        partId: entry.id,
        labelAr: entry.labelAr,
        colorHex: entry.colorHex,
        x: Math.round(x),
        y: Math.round(y),
        visible: inBounds,
      });
    }
    callbacks.onProjectLabels(projected);
  };

  const tick = () => {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    if (isPlaying) {
      simElapsed += dt;
      for (let i = 0; i < animatedUpdaters.length; i++) {
        animatedUpdaters[i](simElapsed, dt);
      }
    }

    // Smooth exploded view interpolation
    currentExplode = THREE.MathUtils.damp(currentExplode, targetExplode, 6, dt);
    for (const entry of partEntries.values()) {
      entry.group.position.set(
        entry.basePos.x + entry.explodeOffset.x * currentExplode,
        entry.basePos.y + entry.explodeOffset.y * currentExplode,
        entry.basePos.z + entry.explodeOffset.z * currentExplode
      );
    }

    // Update selection halo indicator around selected part
    if (selectionHalo) {
      if (selectedPartId && partEntries.has(selectedPartId)) {
        const selEntry = partEntries.get(selectedPartId)!;
        selEntry.group.getWorldPosition(_tmpVec);
        selectionHalo.position.copy(_tmpVec);
        selectionHalo.visible = true;
        selectionHalo.rotation.z = simElapsed * 1.4;
      } else {
        selectionHalo.visible = false;
      }
    }

    // Smooth camera focus transition
    if (cameraTransitionActive) {
      camera.position.lerp(desiredCamPos, 1 - Math.exp(-5 * dt));
      controls.target.lerp(desiredCamTarget, 1 - Math.exp(-5 * dt));
      if (
        camera.position.distanceTo(desiredCamPos) < 0.06 &&
        controls.target.distanceTo(desiredCamTarget) < 0.06
      ) {
        cameraTransitionActive = false;
      }
    }

    controls.update();
    renderer.render(scene, camera);
    emitProjectedLabels(false);
    afterDraw(tick);
  };

  const loadScene = (spec: InteractiveSceneSpec) => {
    clearCurrentScene();
    currentSpec = spec;
    const bgHex = spec.backgroundHex || '#EAF2F8';
    const bgColor = new THREE.Color(bgHex);
    scene.background = bgColor;
    scene.fog = new THREE.Fog(bgColor, 26, 64);

    defaultCamPos.set(
      spec.cameraPosition[0],
      spec.cameraPosition[1],
      spec.cameraPosition[2]
    );
    defaultCamTarget.set(
      spec.cameraTarget[0],
      spec.cameraTarget[1],
      spec.cameraTarget[2]
    );
    camera.position.copy(defaultCamPos);
    controls.target.copy(defaultCamTarget);
    cameraTransitionActive = false;
    controls.update();

    if (spec.visualizable === false) {
      renderer.render(scene, camera);
      emitProjectedLabels(true);
      return;
    }

    switch (spec.templateId) {
      case 'solar_system':
        buildSolarSystem(spec);
        break;
      case 'water_cycle':
        buildWaterCycle(spec);
        break;
      case 'plant_cell':
        buildPlantCell(spec);
        break;
      case 'atom_model':
        buildAtomModel(spec);
        break;
      case 'geometry_solids':
        buildGeometrySolids(spec);
        break;
      case 'human_heart':
        buildHumanHeart(spec);
        break;
      case 'electric_circuit':
        buildElectricCircuit(spec);
        break;
      case 'dynamic_blueprint':
      case 'custom_assembly':
      default:
        buildDynamicBlueprint(spec);
        break;
    }

    renderer.render(scene, camera);
    emitProjectedLabels(true);
  };

  // Start render loop
  afterDraw(tick);

  return {
    loadScene,
    setExplodeFactor: (factor: number) => {
      targetExplode = Math.max(0, Math.min(1, factor));
    },
    setSimulationScale: (scale: number) => {
      simulationScale = Math.max(0.2, Math.min(3.0, scale));
    },
    setLabelsEnabled: (enabled: boolean) => {
      labelsEnabled = enabled;
      emitProjectedLabels(true);
    },
    setPlaying: (playing: boolean) => {
      isPlaying = playing;
    },
    setAutoRotate: (enabled: boolean) => {
      controls.autoRotate = enabled;
      controls.autoRotateSpeed = 1.1;
    },
    focusPart: (partId: string | null) => {
      selectedPartId = partId;
      updatePartHighlights();
      focusPartInternal(partId);
      emitProjectedLabels(true);
    },
    resetCamera: () => {
      selectedPartId = null;
      updatePartHighlights();
      desiredCamPos.copy(defaultCamPos);
      desiredCamTarget.copy(defaultCamTarget);
      cameraTransitionActive = true;
      emitProjectedLabels(true);
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(syncTimerId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      clearCurrentScene();
      envRT.dispose();
      pmrem.dispose();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
