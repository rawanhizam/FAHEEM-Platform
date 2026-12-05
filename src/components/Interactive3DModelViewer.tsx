import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  Box,
  Download,
  Eye,
  EyeOff,
  Info,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  SlidersHorizontal,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Model3dPartItem } from '../types';
import { downloadProtectedAsset, fetchProtectedArrayBuffer } from '../lib/api';

export interface Interactive3DModelViewerProps {
  titleAr: string;
  titleEn?: string;
  descriptionAr?: string;
  scientificSummaryAr?: string;
  fileUrl?: string;
  localFileBuffer?: ArrayBuffer | null;
  fileFormat?: string;
  originalFilename?: string;
  parts?: Model3dPartItem[];
  meshCount?: number;
  vertexCount?: number;
  heightClass?: string;
  onClose?: () => void;
  compact?: boolean;
}

interface ResolvedPartNode {
  part: Model3dPartItem;
  object3d: THREE.Object3D;
  basePosition: THREE.Vector3;
  explodeVector: THREE.Vector3;
  worldAnchorLocal: THREE.Vector3;
  meshes: THREE.Mesh[];
}

interface ProjectedLabel {
  id: string;
  labelAr: string;
  colorHex: string;
  anchorX: number;
  anchorY: number;
  x: number;
  y: number;
  visible: boolean;
}

function normalizeName(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
}

export const Interactive3DModelViewer: React.FC<Interactive3DModelViewerProps> = ({
  titleAr,
  titleEn,
  descriptionAr,
  scientificSummaryAr,
  fileUrl,
  localFileBuffer,
  fileFormat = 'glb',
  originalFilename,
  parts = [],
  heightClass = 'h-[480px] sm:h-[540px]',
  onClose,
  compact = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [showPartsPanel, setShowPartsPanel] = useState(!compact);
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [resolvedParts, setResolvedParts] = useState<Model3dPartItem[]>([]);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [hiddenPartIds, setHiddenPartIds] = useState<Record<string, boolean>>({});
  const [projectedLabels, setProjectedLabels] = useState<ProjectedLabel[]>([]);
  const [loadedStats, setLoadedStats] = useState<{ meshes: number; parts: number }>({
    meshes: 0,
    parts: 0,
  });

  // Imperative refs for Three.js scene control
  const sceneControllerRef = useRef<{
    resetCamera: () => void;
    zoomBy: (factor: number) => void;
    applyExplode: (val: number) => void;
    applyVisibility: (hiddenMap: Record<string, boolean>) => void;
    applyHighlight: (partId: string | null) => void;
    focusPart: (partId: string) => void;
    requestRender: () => void;
  } | null>(null);

  const selectedPart = useMemo(
    () => resolvedParts.find((p) => p.id === selectedPartId) || null,
    [resolvedParts, selectedPartId]
  );

  // Sync fullscreen state with browser
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else {
        setIsFullscreen((prev) => !prev);
      }
    } catch {
      setIsFullscreen((prev) => !prev);
    }
  }, []);

  // Main Three.js WebGL + GLTFLoader lifecycle
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    if (!fileUrl && !localFileBuffer) {
      setLoadError('لا يوجد ملف نموذج ثلاثي الأبعاد محدد للعرض.');
      setLoading(false);
      return;
    }

    let disposed = false;
    let renderer: THREE.WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let pmrem: THREE.PMREMGenerator | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let rafId: number | null = null;
    let idleTimer: number | null = null;
    let modelRoot: THREE.Group | null = null;
    let partNodes: ResolvedPartNode[] = [];
    const originalEmissiveMap = new Map<THREE.MeshStandardMaterial, { hex: number; intensity: number }>();

    setLoading(true);
    setLoadError(null);
    setContextLost(false);
    setSelectedPartId(null);
    setHiddenPartIds({});
    setExplodeFactor(0);
    setProjectedLabels([]);

    const init = async () => {
      try {
        const buffer = localFileBuffer
          ? localFileBuffer.slice(0)
          : await fetchProtectedArrayBuffer(fileUrl!);

        if (disposed) return;

        const width = Math.max(host.clientWidth || 640, 260);
        const height = Math.max(host.clientHeight || 460, 260);

        renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: false,
          powerPreference: 'high-performance',
        });

        // Detect software WebGL (SwiftShader / llvmpipe) to adapt rendering cost without changing behavior
        const gl = renderer.getContext();
        const rendererStr = String(gl?.getParameter?.(gl.RENDERER) || '');
        const isSoftwareGl = /swiftshader|llvmpipe|software|mesa/i.test(rendererStr);

        renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height, false);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.12;
        renderer.domElement.style.width = '100%';
        renderer.domElement.style.height = '100%';
        renderer.domElement.style.display = 'block';
        renderer.domElement.style.touchAction = 'none';
        renderer.domElement.setAttribute('data-testid', 'viewer-3d-canvas');

        host.innerHTML = '';
        host.appendChild(renderer.domElement);

        const onContextLost = (e: Event) => {
          e.preventDefault();
          if (!disposed) setContextLost(true);
        };
        const onContextRestored = () => {
          if (!disposed) {
            setContextLost(false);
            requestRender();
          }
        };
        renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
        renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#0c1526');

        // Studio environment lighting via RoomEnvironment PMREM
        try {
          pmrem = new THREE.PMREMGenerator(renderer);
          pmrem.compileEquirectangularShader();
          const roomEnv = new RoomEnvironment();
          envTarget = pmrem.fromScene(roomEnv, 0.04);
          scene.environment = envTarget.texture;
          roomEnv.dispose();
        } catch {
          // Graceful fallback to direct lights if PMREM unavailable
        }

        // Balanced 3-point warm/cool scientific studio lighting
        const hemiLight = new THREE.HemisphereLight('#f0f9ff', '#1e293b', 0.95);
        scene.add(hemiLight);

        const keyLight = new THREE.DirectionalLight('#fff7ed', 2.2);
        keyLight.position.set(5, 8, 6);
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight('#bae6fd', 1.15);
        rimLight.position.set(-6, 4, -5);
        scene.add(rimLight);

        const fillLight = new THREE.DirectionalLight('#e2e8f0', 0.65);
        fillLight.position.set(0, -4, 4);
        scene.add(fillLight);

        // Subtle dark laboratory stage disc beneath the model
        const stageGeo = new THREE.CylinderGeometry(3.3, 3.5, 0.08, 48);
        const stageMat = new THREE.MeshStandardMaterial({
          color: '#132038',
          roughness: 0.78,
          metalness: 0.15,
        });
        const stageMesh = new THREE.Mesh(stageGeo, stageMat);
        stageMesh.position.y = -2.05;
        scene.add(stageMesh);

        const stageRingGeo = new THREE.RingGeometry(2.55, 2.6, 64);
        const stageRingMat = new THREE.MeshBasicMaterial({
          color: '#0d9488',
          transparent: true,
          opacity: 0.3,
          side: THREE.DoubleSide,
        });
        const stageRing = new THREE.Mesh(stageRingGeo, stageRingMat);
        stageRing.rotation.x = -Math.PI / 2;
        stageRing.position.y = -2.0;
        scene.add(stageRing);

        const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
        const defaultCamPos = new THREE.Vector3(0, 2.35, 6.2);
        const defaultTarget = new THREE.Vector3(0, 0, 0);
        camera.position.copy(defaultCamPos);

        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = !isSoftwareGl;
        controls.dampingFactor = 0.07;
        controls.enablePan = true;
        controls.minDistance = 1.6;
        controls.maxDistance = 18;
        controls.target.copy(defaultTarget);

        // Parse real binary GLB / GLTF via Three.js GLTFLoader
        const loader = new GLTFLoader();
        const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
          loader.parse(
            buffer,
            '',
            (parsed) => resolve(parsed),
            (err) => reject(err)
          );
        });

        if (disposed) return;

        modelRoot = new THREE.Group();
        modelRoot.name = 'LoadedEducationalModel';
        modelRoot.add(gltf.scene);

        // Compute bounds, center and normalize scale to fit studio stage cleanly
        const rawBox = new THREE.Box3().setFromObject(gltf.scene);
        const rawSize = new THREE.Vector3();
        const rawCenter = new THREE.Vector3();
        rawBox.getSize(rawSize);
        rawBox.getCenter(rawCenter);
        const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.001);
        const normScale = 3.6 / maxDim;

        gltf.scene.scale.setScalar(normScale);
        gltf.scene.position.set(
          -rawCenter.x * normScale,
          -rawCenter.y * normScale,
          -rawCenter.z * normScale
        );

        // Seat stage disc cleanly below normalized model bottom
        const normBox = new THREE.Box3().setFromObject(modelRoot);
        stageMesh.position.y = normBox.min.y - 0.38;
        stageRing.position.y = normBox.min.y - 0.335;

        scene.add(modelRoot);

        // Map glTF nodes/meshes to educational parts metadata for click inspection, visibility & explode
        const candidateObjects: THREE.Object3D[] = [];
        const allMeshes: THREE.Mesh[] = [];
        gltf.scene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            allMeshes.push(mesh);
            // Clone materials per mesh so highlighting one part never mutates shared materials
            if (Array.isArray(mesh.material)) {
              mesh.material = mesh.material.map((m) => m.clone());
            } else if (mesh.material) {
              mesh.material = mesh.material.clone();
            }
          }
          if (obj.name && obj.name !== 'FaheemModelRoot') {
            candidateObjects.push(obj);
          }
        });

        const matchedObjectSet = new Set<THREE.Object3D>();
        const builtNodes: ResolvedPartNode[] = [];

        // Match provided metadata parts to real GLB nodes
        for (let i = 0; i < parts.length; i += 1) {
          const p = parts[i];
          const targetNorm = normalizeName(p.nodeName || p.id);
          const found = candidateObjects.find((o) => {
            if (matchedObjectSet.has(o)) return false;
            const n = normalizeName(o.name);
            return n === targetNorm || (targetNorm.length >= 3 && n.includes(targetNorm));
          });
          if (!found) continue;
          matchedObjectSet.add(found);
          const partMeshes: THREE.Mesh[] = [];
          found.traverse((ch) => {
            if ((ch as THREE.Mesh).isMesh) partMeshes.push(ch as THREE.Mesh);
          });
          if (partMeshes.length === 0) continue;

          const box = new THREE.Box3().setFromObject(found);
          const center = new THREE.Vector3();
          box.getCenter(center);

          const explodeVec = p.explodeOffset
            ? new THREE.Vector3(p.explodeOffset[0], p.explodeOffset[1], p.explodeOffset[2])
            : center.clone().normalize().multiplyScalar(0.65);

          builtNodes.push({
            part: p,
            object3d: found,
            basePosition: found.position.clone(),
            explodeVector: explodeVec,
            worldAnchorLocal: center.clone(),
            meshes: partMeshes,
          });
        }

        // If uploaded GLB has nodes not listed in metadata, expose them automatically too!
        if (builtNodes.length === 0) {
          const fallbackParents: THREE.Object3D[] = [];
          const seen = new Set<THREE.Object3D>();
          for (const mesh of allMeshes) {
            const target = mesh.parent && mesh.parent !== gltf.scene && mesh.parent.name ? mesh.parent : mesh;
            if (!seen.has(target)) {
              seen.add(target);
              fallbackParents.push(target);
            }
          }
          fallbackParents.forEach((obj, idx) => {
            const meshes: THREE.Mesh[] = [];
            obj.traverse((c) => {
              if ((c as THREE.Mesh).isMesh) meshes.push(c as THREE.Mesh);
            });
            const box = new THREE.Box3().setFromObject(obj);
            const center = new THREE.Vector3();
            box.getCenter(center);
            const cleanLabel = obj.name && obj.name !== 'FaheemModelRoot' ? obj.name : `المكون ${idx + 1}`;
            builtNodes.push({
              part: {
                id: `mesh_part_${idx + 1}`,
                nodeName: cleanLabel,
                labelAr: cleanLabel,
                summaryAr: 'مكون ثلاثي الأبعاد داخل النموذج يمكنك النقر عليه أو إخفاؤه لفحص الطبقات الداخلية.',
                colorHex: '#0d9488',
                visibleByDefault: true,
              },
              object3d: obj,
              basePosition: obj.position.clone(),
              explodeVector: center.clone().normalize().multiplyScalar(0.65),
              worldAnchorLocal: center.clone(),
              meshes,
            });
          });
        }

        // Tag every mesh with its owning partId for instant raycasting
        for (const node of builtNodes) {
          for (const m of node.meshes) {
            m.userData.faheemPartId = node.part.id;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) {
              if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                const sm = mat as THREE.MeshStandardMaterial;
                if (!originalEmissiveMap.has(sm)) {
                  originalEmissiveMap.set(sm, {
                    hex: sm.emissive.getHex(),
                    intensity: sm.emissiveIntensity,
                  });
                }
              }
            }
          }
        }

        partNodes = builtNodes;
        setResolvedParts(builtNodes.map((n) => n.part));
        setLoadedStats({ meshes: allMeshes.length, parts: builtNodes.length });
        renderer.domElement.setAttribute('data-loaded', 'true');
        renderer.domElement.setAttribute('data-mesh-count', String(allMeshes.length));

        // Coalesced render loop + 3D-to-2D Arabic label projection
        let renderQueued = false;
        let lastLabelUpdate = 0;

        const updateProjectedLabels = (force = false) => {
          const now = performance.now();
          if (!force && now - lastLabelUpdate < 60) return;
          lastLabelUpdate = now;
          if (!renderer || disposed) return;

          const w = host.clientWidth || width;
          const h = host.clientHeight || height;
          const rawLabels: ProjectedLabel[] = [];
          const tmpVec = new THREE.Vector3();

          for (const node of partNodes) {
            if (!node.object3d.visible) continue;
            const box = new THREE.Box3().setFromObject(node.object3d);
            if (box.isEmpty()) continue;
            box.getCenter(tmpVec);
            tmpVec.project(camera);
            const inFront = tmpVec.z >= -1 && tmpVec.z <= 1;
            const sx = (tmpVec.x * 0.5 + 0.5) * w;
            const sy = (-tmpVec.y * 0.5 + 0.5) * h;
            const inside = inFront && sx > 20 && sx < w - 20 && sy > 20 && sy < h - 56;
            rawLabels.push({
              id: node.part.id,
              labelAr: node.part.labelAr,
              colorHex: node.part.colorHex || '#14b8a6',
              anchorX: Math.round(sx),
              anchorY: Math.round(sy),
              x: sx,
              y: sy - 22,
              visible: inside,
            });
          }

          // Iterative 2D screen-space repulsion so Arabic callout labels never pile on top of each other
          const vis = rawLabels.filter((l) => l.visible);
          const minDx = w < 540 ? 115 : 148;
          const minDy = 32;
          const padX = w < 540 ? 64 : 84;
          const topBound = 36;
          const bottomBound = Math.max(topBound + 40, h - 78);

          // Fan out initial offsets radially away from stage center so leader lines stay short and clean
          const cx = w * 0.5;
          const cy = h * 0.46;
          for (const lbl of vis) {
            const dx = lbl.anchorX - cx;
            const dy = lbl.anchorY - cy;
            const len = Math.hypot(dx, dy) || 1;
            const pushX = (dx / len) * (w < 540 ? 18 : 42);
            const pushY = (dy / len) * (w < 540 ? 16 : 34);
            lbl.x = Math.min(w - padX, Math.max(padX, lbl.anchorX + pushX));
            lbl.y = Math.min(bottomBound, Math.max(topBound, lbl.anchorY + pushY - 14));
          }

          for (let iter = 0; iter < 14; iter += 1) {
            for (let i = 0; i < vis.length; i += 1) {
              for (let j = i + 1; j < vis.length; j += 1) {
                const a = vis[i];
                const b = vis[j];
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                if (Math.abs(dx) < minDx && Math.abs(dy) < minDy) {
                  const pushY = (minDy - Math.abs(dy)) * 0.54 + 1;
                  const dirY = dy >= 0 ? 1 : -1;
                  a.y -= dirY * pushY;
                  b.y += dirY * pushY;

                  if (Math.abs(dx) < minDx * 0.7) {
                    const dirX = dx === 0 ? (i % 2 === 0 ? -1 : 1) : dx > 0 ? 1 : -1;
                    a.x -= dirX * 8;
                    b.x += dirX * 8;
                  }
                }
              }
            }
            for (const lbl of vis) {
              lbl.x = Math.min(w - padX, Math.max(padX, lbl.x));
              lbl.y = Math.min(bottomBound, Math.max(topBound, lbl.y));
            }
          }

          setProjectedLabels(
            rawLabels.map((l) => ({
              ...l,
              x: Math.round(l.x),
              y: Math.round(l.y),
            }))
          );
        };

        const renderFrame = () => {
          renderQueued = false;
          if (disposed || !renderer || !controls) return;
          controls.update();
          renderer.render(scene, camera);
          updateProjectedLabels();
        };

        const requestRender = () => {
          if (disposed || renderQueued) return;
          renderQueued = true;
          rafId = window.requestAnimationFrame(() => {
            if (isSoftwareGl) {
              idleTimer = window.setTimeout(renderFrame, 0);
            } else {
              renderFrame();
            }
          });
        };

        controls.addEventListener('change', requestRender);

        // Raycasting for clicking 3D components (ignores drags > 5px)
        const raycaster = new THREE.Raycaster();
        const pointerDownPos = { x: 0, y: 0 };

        const onPointerDown = (ev: PointerEvent) => {
          pointerDownPos.x = ev.clientX;
          pointerDownPos.y = ev.clientY;
        };

        const onPointerUp = (ev: PointerEvent) => {
          if (!renderer || disposed) return;
          const dist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
          if (dist > 6) return; // User was rotating/panning, not clicking

          const rect = renderer.domElement.getBoundingClientRect();
          const ndc = new THREE.Vector2(
            ((ev.clientX - rect.left) / rect.width) * 2 - 1,
            -((ev.clientY - rect.top) / rect.height) * 2 + 1
          );
          raycaster.setFromCamera(ndc, camera);
          const visibleMeshes = partNodes
            .filter((n) => n.object3d.visible)
            .flatMap((n) => n.meshes);
          const hits = raycaster.intersectObjects(visibleMeshes, false);
          if (hits.length > 0) {
            const hitPartId = hits[0].object.userData.faheemPartId as string | undefined;
            if (hitPartId) {
              setSelectedPartId(hitPartId);
            }
          }
        };

        renderer.domElement.addEventListener('pointerdown', onPointerDown);
        renderer.domElement.addEventListener('pointerup', onPointerUp);

        // ResizeObserver for crisp responsive desktop/tablet/mobile sizing
        resizeObserver = new ResizeObserver(() => {
          if (disposed || !renderer || !host) return;
          const nw = Math.max(host.clientWidth, 240);
          const nh = Math.max(host.clientHeight, 240);
          camera.aspect = nw / nh;
          camera.updateProjectionMatrix();
          renderer.setSize(nw, nh, false);
          requestRender();
        });
        resizeObserver.observe(host);

        // Expose imperative controller to React controls
        sceneControllerRef.current = {
          resetCamera: () => {
            camera.position.copy(defaultCamPos);
            controls?.target.copy(defaultTarget);
            controls?.update();
            requestRender();
          },
          zoomBy: (factor: number) => {
            if (!controls) return;
            const offset = camera.position.clone().sub(controls.target);
            const nextLen = THREE.MathUtils.clamp(offset.length() * factor, 1.8, 16);
            offset.setLength(nextLen);
            camera.position.copy(controls.target).add(offset);
            controls.update();
            requestRender();
          },
          applyExplode: (val: number) => {
            for (const node of partNodes) {
              node.object3d.position.set(
                node.basePosition.x + node.explodeVector.x * val,
                node.basePosition.y + node.explodeVector.y * val,
                node.basePosition.z + node.explodeVector.z * val
              );
            }
            requestRender();
            setTimeout(() => updateProjectedLabels(true), 20);
          },
          applyVisibility: (hiddenMap: Record<string, boolean>) => {
            for (const node of partNodes) {
              node.object3d.visible = !hiddenMap[node.part.id];
            }
            requestRender();
            setTimeout(() => updateProjectedLabels(true), 20);
          },
          applyHighlight: (partId: string | null) => {
            for (const node of partNodes) {
              const isSelected = partId !== null && node.part.id === partId;
              for (const m of node.meshes) {
                const mats = Array.isArray(m.material) ? m.material : [m.material];
                for (const mat of mats) {
                  if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                    const sm = mat as THREE.MeshStandardMaterial;
                    const orig = originalEmissiveMap.get(sm);
                    if (isSelected) {
                      sm.emissive.set('#14b8a6');
                      sm.emissiveIntensity = 0.52;
                    } else if (orig) {
                      sm.emissive.setHex(orig.hex);
                      sm.emissiveIntensity = orig.intensity;
                    }
                  }
                }
              }
            }
            requestRender();
          },
          focusPart: (partId: string) => {
            const targetNode = partNodes.find((n) => n.part.id === partId);
            if (!targetNode || !controls) return;
            const box = new THREE.Box3().setFromObject(targetNode.object3d);
            if (!box.isEmpty()) {
              const center = new THREE.Vector3();
              box.getCenter(center);
              controls.target.lerp(center, 0.55);
              controls.update();
              requestRender();
            }
          },
          requestRender,
        };

        // Initial crisp draw
        renderFrame();
        updateProjectedLabels(true);
        setLoading(false);
      } catch (err) {
        if (!disposed) {
          setLoadError(
            err instanceof Error
              ? err.message
              : 'تعذر تحميل وعرض النموذج ثلاثي الأبعاد. تأكد من سلامة ملف النموذج.'
          );
          setLoading(false);
        }
      }
    };

    init();

    return () => {
      disposed = true;
      sceneControllerRef.current = null;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      resizeObserver?.disconnect();
      controls?.dispose();
      envTarget?.dispose();
      pmrem?.dispose();
      if (modelRoot) {
        modelRoot.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.geometry?.dispose();
            if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
            else m.material?.dispose();
          }
        });
      }
      renderer?.dispose();
      if (host) host.innerHTML = '';
    };
  }, [fileUrl, localFileBuffer, parts]);

  // Apply reactive explode / visibility / highlight updates to active 3D scene
  useEffect(() => {
    sceneControllerRef.current?.applyExplode(explodeFactor);
  }, [explodeFactor]);

  useEffect(() => {
    sceneControllerRef.current?.applyVisibility(hiddenPartIds);
  }, [hiddenPartIds]);

  useEffect(() => {
    sceneControllerRef.current?.applyHighlight(selectedPartId);
  }, [selectedPartId]);

  const togglePartVisibility = (partId: string) => {
    setHiddenPartIds((prev) => ({
      ...prev,
      [partId]: !prev[partId],
    }));
  };

  const showAllParts = () => {
    setHiddenPartIds({});
  };

  const hiddenCount = Object.values(hiddenPartIds).filter(Boolean).length;

  return (
    <div
      ref={containerRef}
      dir="rtl"
      className={`flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 text-white shadow-xl dark:border-slate-700 ${
        isFullscreen ? 'fixed inset-0 z-50 rounded-none border-0' : ''
      }`}
    >
      {/* Top Toolbar (clean solid dark slate — zero backdrop-blur over WebGL) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-600/20 text-teal-400">
            <Box className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold text-white">{titleAr}</h3>
            <p className="truncate text-[11px] text-slate-400">
              {titleEn ? `${titleEn} · ` : ''}
              {fileFormat.toUpperCase()} تفاعلي
              {loadedStats.parts > 0 ? ` · ${loadedStats.parts} مكونات قابلة للفحص` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => sceneControllerRef.current?.zoomBy(0.82)}
            title="تكبير"
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 transition hover:bg-slate-700"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => sceneControllerRef.current?.zoomBy(1.22)}
            title="تصغير"
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 transition hover:bg-slate-700"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setExplodeFactor(0);
              setSelectedPartId(null);
              sceneControllerRef.current?.resetCamera();
            }}
            title="إعادة ضبط الكاميرا"
            className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">إعادة ضبط</span>
          </button>
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              showLabels
                ? 'border-teal-500 bg-teal-600/20 text-teal-300'
                : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">التسميات</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPartsPanel((v) => !v)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              showPartsPanel
                ? 'border-teal-500 bg-teal-600/20 text-teal-300'
                : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">المكونات ({resolvedParts.length})</span>
          </button>
          {fileUrl && (
            <button
              type="button"
              onClick={() =>
                downloadProtectedAsset(fileUrl, originalFilename || `${titleEn || 'model'}.${fileFormat}`)
              }
              title="تنزيل ملف GLB"
              className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 transition hover:bg-slate-700"
            >
              <Download className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 transition hover:bg-slate-700"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="إغلاق العارض"
              className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 transition hover:bg-rose-600 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Viewport + Collapsible Parts Drawer */}
      <div
        className={`relative flex flex-1 flex-col lg:flex-row ${
          isFullscreen ? 'min-h-0 flex-1' : heightClass
        }`}
      >
        {/* 3D WebGL Canvas Stage (dir="ltr" strictly on WebGL mount!) */}
        <div className="relative min-h-[300px] flex-1 overflow-hidden bg-[#0c1526]">
          <div ref={canvasHostRef} dir="ltr" className="h-full w-full cursor-grab active:cursor-grabbing" />

          {/* Floating 3D-Projected Arabic Part Callouts (Leader Lines on Desktop, Clean Hotspots on Mobile) */}
          {!loading && !loadError && showLabels && (
            <div className="pointer-events-none absolute inset-0 overflow-hidden" dir="ltr">
              {/* Desktop SVG leader lines connecting true 3D anchor dot to decluttered callout pill */}
              <svg className="hidden h-full w-full sm:block" aria-hidden="true">
                {projectedLabels.map((lbl) =>
                  lbl.visible ? (
                    <g key={`line-${lbl.id}`}>
                      <line
                        x1={lbl.anchorX}
                        y1={lbl.anchorY}
                        x2={lbl.x}
                        y2={lbl.y}
                        stroke={selectedPartId === lbl.id ? '#2dd4bf' : 'rgba(148,163,184,0.55)'}
                        strokeWidth={selectedPartId === lbl.id ? 1.8 : 1.1}
                        strokeDasharray={selectedPartId === lbl.id ? undefined : '3 2'}
                      />
                      <circle
                        cx={lbl.anchorX}
                        cy={lbl.anchorY}
                        r={selectedPartId === lbl.id ? 4.5 : 3.2}
                        fill={lbl.colorHex}
                        stroke="#0f172a"
                        strokeWidth="1.5"
                      />
                    </g>
                  ) : null
                )}
              </svg>

              {/* Mobile: compact clickable 3D hotspot dots (shows full Arabic label for selected part only) */}
              {projectedLabels.map((lbl) =>
                lbl.visible ? (
                  <button
                    key={`dot-${lbl.id}`}
                    type="button"
                    aria-label={lbl.labelAr}
                    onClick={() => {
                      setSelectedPartId(lbl.id);
                      sceneControllerRef.current?.focusPart(lbl.id);
                    }}
                    style={{
                      left: `${lbl.anchorX}px`,
                      top: `${lbl.anchorY}px`,
                      transform: 'translate(-50%, -50%)',
                    }}
                    className={`pointer-events-auto absolute flex h-5 w-5 items-center justify-center rounded-full border-2 shadow-md transition sm:hidden ${
                      selectedPartId === lbl.id
                        ? 'z-20 scale-125 border-white ring-2 ring-teal-400'
                        : 'z-10 border-slate-900/90'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: lbl.colorHex }}
                    />
                  </button>
                ) : null
              )}

              {/* Desktop decluttered Arabic pills (and selected part pill on mobile) */}
              {projectedLabels.map((lbl) =>
                lbl.visible ? (
                  <button
                    key={lbl.id}
                    type="button"
                    dir="rtl"
                    onClick={() => {
                      setSelectedPartId(lbl.id);
                      sceneControllerRef.current?.focusPart(lbl.id);
                    }}
                    style={{
                      left: `${lbl.x}px`,
                      top: `${lbl.y}px`,
                      transform: 'translate(-50%, -50%)',
                    }}
                    className={`pointer-events-auto absolute items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] font-bold shadow-md transition ${
                      selectedPartId === lbl.id
                        ? 'z-20 flex border-teal-400 bg-teal-950 text-teal-100'
                        : 'z-10 hidden border-slate-600 bg-slate-900/95 text-slate-100 hover:border-teal-400 sm:flex'
                    }`}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: lbl.colorHex }}
                    />
                    <span className="max-w-[132px] truncate">{lbl.labelAr}</span>
                  </button>
                ) : null
              )}
            </div>
          )}

          {/* Loading State */}
          {loading && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-slate-950/95 px-4 text-center">
              <Loader2 className="h-9 w-9 animate-spin text-teal-400" />
              <p className="text-sm font-bold text-white">جاري تحميل النموذج ثلاثي الأبعاد...</p>
              <p className="text-xs text-slate-400">يتم تحليل ملف {fileFormat.toUpperCase()} وبناء المشهد التفاعلي</p>
            </div>
          )}

          {/* Honest Error State */}
          {loadError && !loading && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-slate-950/95 px-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/20 text-rose-400">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <p className="text-sm font-bold text-white">تعذر عرض النموذج ثلاثي الأبعاد</p>
              <p className="max-w-md text-xs text-slate-300">{loadError}</p>
            </div>
          )}

          {/* WebGL Context Lost Notice */}
          {contextLost && (
            <div className="absolute inset-x-4 top-4 z-30 rounded-xl border border-amber-500/60 bg-slate-900 px-3.5 py-2 text-xs text-amber-200">
              تم إيقاف سياق الرسوميات مؤقتاً من المتصفح، جاري استعادته تلقائياً...
            </div>
          )}

          {/* Bottom Controls Bar: Explode Slider & Navigation Hint */}
          {!loading && !loadError && (
            <div className="absolute inset-x-3 bottom-3 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-900/95 px-3 py-2 text-xs">
              <div className="flex items-center gap-2.5">
                <SlidersHorizontal className="h-3.5 w-3.5 text-teal-400" />
                <span className="font-medium text-slate-200">تفكيك الطبقات</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={explodeFactor}
                  onChange={(e) => setExplodeFactor(Number(e.target.value))}
                  aria-label="تفكيك الطبقات"
                  className="h-1.5 w-24 cursor-pointer accent-teal-500 sm:w-32"
                />
                <span className="w-8 text-left text-[11px] font-bold text-teal-300">
                  {Math.round(explodeFactor * 100)}%
                </span>
              </div>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                اسحب للتدوير · عجلة الفأرة للتكبير · انقر على أي مكون لقراءة شرحه العلمي
              </p>
            </div>
          )}

          {/* Selected Part Scientific Info Card */}
          {selectedPart && !loading && !loadError && (
            <div className="absolute right-3 top-3 z-20 w-[calc(100%-1.5rem)] max-w-xs rounded-xl border border-teal-500/60 bg-slate-900/95 p-3.5 shadow-2xl">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="mt-0.5 h-3 w-3 shrink-0 rounded-full"
                    style={{ backgroundColor: selectedPart.colorHex || '#14b8a6' }}
                  />
                  <div>
                    <h4 className="text-sm font-bold text-white">{selectedPart.labelAr}</h4>
                    {selectedPart.labelEn && (
                      <p className="text-[11px] text-slate-400">{selectedPart.labelEn}</p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPartId(null)}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-200">{selectedPart.summaryAr}</p>
              {selectedPart.functionAr && (
                <div className="mt-2 rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] text-teal-200">
                  <span className="font-bold">الوظيفة: </span>
                  {selectedPart.functionAr}
                </div>
              )}
              {selectedPart.factAr && (
                <div className="mt-1.5 rounded-lg bg-slate-800/80 px-2.5 py-1.5 text-[11px] text-amber-200">
                  <span className="font-bold">هل تعلم؟ </span>
                  {selectedPart.factAr}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Interactive Components Visibility & Scientific Overview Side Panel */}
        {showPartsPanel && (
          <aside className="flex max-h-[260px] w-full flex-col border-t border-slate-800 bg-slate-900 lg:max-h-none lg:w-72 lg:border-r lg:border-t-0">
            <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
                <Layers className="h-4 w-4 text-teal-400" />
                <span>مكونات النموذج ({resolvedParts.length})</span>
              </div>
              {hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={showAllParts}
                  className="text-[11px] font-semibold text-teal-400 hover:text-teal-300"
                >
                  إظهار الكل
                </button>
              )}
            </div>

            <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
              {resolvedParts.map((part) => {
                const isHidden = Boolean(hiddenPartIds[part.id]);
                const isSelected = selectedPartId === part.id;
                return (
                  <div
                    key={part.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition ${
                      isSelected
                        ? 'border-teal-500 bg-teal-950/60'
                        : 'border-slate-800 bg-slate-800/60 hover:border-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`select-part-${part.id}`}
                      onClick={() => {
                        setSelectedPartId(part.id);
                        if (isHidden) togglePartVisibility(part.id);
                        sceneControllerRef.current?.focusPart(part.id);
                      }}
                      className={`flex min-w-0 flex-1 items-center gap-2 text-right ${
                        isHidden ? 'opacity-50' : ''
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: part.colorHex || '#14b8a6' }}
                      />
                      <span className="truncate text-xs font-semibold text-slate-100">
                        {part.labelAr}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePartVisibility(part.id)}
                      title={isHidden ? 'إظهار المكون' : 'إخفاء المكون'}
                      aria-label={isHidden ? `إظهار ${part.labelAr}` : `إخفاء ${part.labelAr}`}
                      data-testid={`toggle-part-visibility-${part.id}`}
                      className={`rounded-lg p-1.5 transition ${
                        isHidden
                          ? 'bg-slate-700 text-slate-400 hover:text-white'
                          : 'bg-slate-800 text-teal-300 hover:bg-slate-700'
                      }`}
                    >
                      {isHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                );
              })}

              {(scientificSummaryAr || descriptionAr) && (
                <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-teal-400">
                    <Info className="h-3.5 w-3.5" />
                    <span>الملخص العلمي</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-300">
                    {scientificSummaryAr || descriptionAr}
                  </p>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
