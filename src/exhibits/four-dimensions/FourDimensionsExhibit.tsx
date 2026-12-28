import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Box } from 'lucide-react';
import { ExhibitHUD } from '../../components/ExhibitHUD';
import { clamp } from '../../engine/math';
import type { ExhibitProps } from '../types';
import {
  DEFAULT_OBLIQUE_ROTATION_DEG,
  DEG_TO_RAD,
  getPolytope,
  project4DGhostPoint,
  rotatePolytope,
  slicePolytope,
  type PolytopeId,
} from './polytopeMath';

const MAX_TRI_VERTS = 1024;
const MAX_SLICE_EDGE_VERTS = 512;
const MAX_JEWEL_VERTS = 256;
const MAX_GHOST_EDGE_VERTS = 256;
const MAX_GHOST_POINT_VERTS = 64;

const BASE_CAMERA_POS = new THREE.Vector3(2.75, 2.05, 5.15);

const CRYSTAL_VERTEX_SHADER = `
varying vec3 vNormalView;
varying vec3 vWorldNormal;
varying vec3 vViewPos;
varying vec3 vLocalPos;

void main() {
  vLocalPos = position;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mvPosition.xyz;
  vNormalView = normalize(normalMatrix * normal);
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const CRYSTAL_FRAGMENT_SHADER = `
uniform float uIsFront;

varying vec3 vNormalView;
varying vec3 vWorldNormal;
varying vec3 vViewPos;
varying vec3 vLocalPos;

void main() {
  vec3 N = normalize(vNormalView);
  if (!gl_FrontFacing) {
    N = -N;
  }
  vec3 V = normalize(vViewPos);
  vec3 Nw = normalize(vWorldNormal);

  // Studio 3-point lighting: diamond zenith key, cyan-ice fill, warm brass floor kick
  vec3 L1 = normalize(vec3(0.52, 0.82, 0.58));
  vec3 L2 = normalize(vec3(-0.76, 0.24, 0.54));
  vec3 L3 = normalize(vec3(0.34, -0.78, 0.46));

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  vec3 H3 = normalize(L3 + V);

  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0);
  float diff3 = max(dot(N, L3), 0.0);

  float NdotV = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fresnel = pow(1.0 - NdotV, 2.45);

  float specSharp = pow(max(dot(N, H1), 0.0), 86.0);
  float specSheen = pow(max(dot(N, H1), 0.0), 18.0);
  float specIce = pow(max(dot(N, H2), 0.0), 34.0);
  float specGold = pow(max(dot(N, H3), 0.0), 28.0);

  // Subtle world-normal facet signature so every newly born polygon face reads distinctly
  float facetTone = 0.5 + 0.5 * dot(Nw, normalize(vec3(0.62, 0.54, -0.57)));
  float dispersion = 0.5 + 0.5 * sin(dot(vLocalPos, vec3(2.1, -1.7, 1.9)) + NdotV * 3.1);

  vec3 deepQuartz = vec3(0.08, 0.20, 0.34);
  vec3 cyanIce = vec3(0.42, 0.79, 0.98);
  vec3 warmGold = vec3(0.93, 0.76, 0.45);
  vec3 diamondWhite = vec3(0.98, 0.99, 1.0);

  vec3 bodyColor = mix(deepQuartz, cyanIce, 0.24 + 0.34 * diff2 + 0.18 * facetTone);
  bodyColor += cyanIce * (0.20 * diff1 + 0.14 * specSheen);
  bodyColor += warmGold * (0.16 * diff3 + 0.07 * (1.0 - facetTone));

  // Optical dispersion & dual cyan-ice / warm-gold rim glints
  float goldRimMix = clamp(0.28 + 0.52 * diff3 + 0.22 * dispersion, 0.0, 1.0);
  vec3 rimTint = mix(vec3(0.56, 0.88, 1.0), warmGold, goldRimMix);
  vec3 rimLight = rimTint * fresnel * (uIsFront > 0.5 ? 0.92 : 0.48);

  vec3 specular =
    diamondWhite * specSharp * (uIsFront > 0.5 ? 1.05 : 0.32) +
    cyanIce * specIce * 0.28 +
    warmGold * specGold * (uIsFront > 0.5 ? 0.42 : 0.24);

  vec3 col = bodyColor * (uIsFront > 0.5 ? 0.95 : 0.68) + rimLight + specular;

  float alpha = uIsFront > 0.5
    ? clamp(0.22 + 0.44 * fresnel + 0.38 * specSharp + 0.08 * diff1, 0.20, 0.86)
    : clamp(0.14 + 0.22 * fresnel + 0.10 * diff2, 0.12, 0.44);

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const EDGE_VERTEX_SHADER = `
attribute vec3 aEdgeNormal;

varying vec3 vEdgeNormalView;
varying vec3 vViewPos;

void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mvPosition.xyz;
  vEdgeNormalView = normalize(normalMatrix * aEdgeNormal);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const EDGE_FRAGMENT_SHADER = `
varying vec3 vEdgeNormalView;
varying vec3 vViewPos;

void main() {
  vec3 N = normalize(vEdgeNormalView);
  vec3 V = normalize(vViewPos);
  float facing = dot(N, V);
  float frontMask = smoothstep(-0.24, 0.26, facing);
  float rimBoost = 1.0 - clamp(abs(facing), 0.0, 1.0);

  vec3 rearColor = vec3(0.30, 0.63, 0.86);
  float warmHint = clamp(0.38 * N.x - 0.48 * N.y + 0.25, 0.0, 1.0);
  vec3 frontColor = mix(vec3(0.84, 0.95, 1.0), vec3(0.97, 0.85, 0.59), warmHint * 0.55 + rimBoost * 0.25);

  vec3 col = mix(rearColor, frontColor, frontMask);
  float alpha = mix(0.26, 0.95, frontMask);

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const JEWEL_VERTEX_SHADER = `
attribute vec3 aVertexNormal;
uniform float uPixelRatio;

varying float vFacing;

void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vec3 V = normalize(-mvPosition.xyz);
  vec3 N = normalize(normalMatrix * aVertexNormal);
  vFacing = dot(N, V);

  float dist = max(1.6, -mvPosition.z);
  float baseSize = mix(19.0, 29.0, smoothstep(-0.25, 0.35, vFacing));
  gl_PointSize = clamp((baseSize / dist) * uPixelRatio, 3.5 * uPixelRatio, 10.5 * uPixelRatio);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const JEWEL_FRAGMENT_SHADER = `
varying float vFacing;

void main() {
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(uv, uv);
  if (r2 > 1.0) discard;

  float frontMask = smoothstep(-0.28, 0.28, vFacing);
  float core = exp(-r2 * 10.5);
  float halo = exp(-r2 * 3.1) * (1.0 - r2);

  vec3 col = mix(vec3(0.45, 0.80, 0.98), vec3(0.96, 0.82, 0.54), 0.55 * frontMask) * halo
           + vec3(1.0, 0.98, 0.93) * core;
  float alpha = (core * 0.95 + halo * 0.58) * mix(0.32, 0.96, frontMask);

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const GHOST_LINE_VERTEX_SHADER = `
attribute vec3 aColor;
attribute float aAlpha;

varying vec3 vColor;
varying float vAlpha;

void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const GHOST_LINE_FRAGMENT_SHADER = `
varying vec3 vColor;
varying float vAlpha;

void main() {
  gl_FragColor = vec4(vColor, vAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const GHOST_POINT_VERTEX_SHADER = `
attribute float aActive;
uniform float uPixelRatio;

varying float vActive;

void main() {
  vActive = aActive;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float dist = max(1.8, -mvPosition.z);
  gl_PointSize = clamp(((14.0 + 6.0 * aActive) / dist) * uPixelRatio, 2.5 * uPixelRatio, 7.0 * uPixelRatio);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const GHOST_POINT_FRAGMENT_SHADER = `
varying float vActive;

void main() {
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(uv, uv);
  if (r2 > 1.0) discard;

  float glow = exp(-r2 * 4.5);
  vec3 col = mix(vec3(0.38, 0.56, 0.76), vec3(0.92, 0.76, 0.45), vActive);
  float alpha = glow * mix(0.28, 0.78, vActive);

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

interface TelemetrySnapshot {
  polytopeShort: string;
  shapeLabel: string;
  vertices: number;
  edges: number;
  faces: number;
  wNorm: number;
  w0: number;
  activeEdges4D: number;
  totalEdges4D: number;
}

function computeResponsiveCameraGoal(aspect: number): THREE.Vector3 {
  const aspectBoost = aspect < 1 ? Math.min(1.42, 1 / Math.pow(Math.max(0.4, aspect), 0.42)) : 1;
  return BASE_CAMERA_POS.clone().multiplyScalar(aspectBoost);
}

export default function FourDimensionsExhibit({
  reducedMotion,
  paused,
  onTogglePause,
  resetToken,
  onOpenInfo,
  onInteractionChange,
}: ExhibitProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [polytopeId, setPolytopeId] = useState<PolytopeId>('tesseract');
  const [xwDeg, setXwDeg] = useState<number>(DEFAULT_OBLIQUE_ROTATION_DEG.xw);
  const [ywDeg, setYwDeg] = useState<number>(DEFAULT_OBLIQUE_ROTATION_DEG.yw);
  const [zwDeg, setZwDeg] = useState<number>(DEFAULT_OBLIQUE_ROTATION_DEG.zw);
  const [wNorm, setWNorm] = useState<number>(0);
  const [showGhost, setShowGhost] = useState<boolean>(false);
  const [isOrbiting, setIsOrbiting] = useState<boolean>(false);

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(() => {
    const poly = getPolytope('tesseract');
    const rot = rotatePolytope(poly, {
      xw: DEFAULT_OBLIQUE_ROTATION_DEG.xw * DEG_TO_RAD,
      yw: DEFAULT_OBLIQUE_ROTATION_DEG.yw * DEG_TO_RAD,
      zw: DEFAULT_OBLIQUE_ROTATION_DEG.zw * DEG_TO_RAD,
    });
    const slice = slicePolytope(rot, 0);
    return {
      polytopeShort: poly.shortLabel,
      shapeLabel: slice.shapeLabel,
      vertices: slice.vertices.length,
      edges: slice.edges.length,
      faces: slice.faces.length,
      wNorm: 0,
      w0: 0,
      activeEdges4D: slice.activePolytopeEdgeCount,
      totalEdges4D: poly.edges.length,
    };
  });

  // Mutable simulation refs read directly by the 60fps Three.js render loop
  const polytopeIdRef = useRef<PolytopeId>(polytopeId);
  const xwDegRef = useRef<number>(xwDeg);
  const ywDegRef = useRef<number>(ywDeg);
  const zwDegRef = useRef<number>(zwDeg);
  const wNormRef = useRef<number>(wNorm);
  const showGhostRef = useRef<boolean>(showGhost);
  const pausedRef = useRef<boolean>(paused);
  const reducedMotionRef = useRef<boolean>(reducedMotion);
  const isScrubbingWRef = useRef<boolean>(false);
  const sweepPhaseRef = useRef<number>(0);
  const geometryDirtyRef = useRef<boolean>(true);
  const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const aspectRef = useRef<number>(1.4);
  const didInitReducedMotionRef = useRef<boolean>(false);

  // Respect reducedMotion on initial load even if mounted outside GalleryShell
  useEffect(() => {
    if (!didInitReducedMotionRef.current) {
      didInitReducedMotionRef.current = true;
      if (reducedMotion && !paused) {
        onTogglePause();
      }
    }
  }, [reducedMotion, paused, onTogglePause]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    polytopeIdRef.current = polytopeId;
    geometryDirtyRef.current = true;
  }, [polytopeId]);

  useEffect(() => {
    xwDegRef.current = xwDeg;
    geometryDirtyRef.current = true;
  }, [xwDeg]);

  useEffect(() => {
    ywDegRef.current = ywDeg;
    geometryDirtyRef.current = true;
  }, [ywDeg]);

  useEffect(() => {
    zwDegRef.current = zwDeg;
    geometryDirtyRef.current = true;
  }, [zwDeg]);

  useEffect(() => {
    showGhostRef.current = showGhost;
    geometryDirtyRef.current = true;
  }, [showGhost]);

  const setManualWNorm = useCallback((nextValue: number) => {
    const clamped = clamp(nextValue, -1, 1);
    wNormRef.current = clamped;
    sweepPhaseRef.current = Math.asin(clamp(clamped / 1.025, -1, 1));
    geometryDirtyRef.current = true;
    setWNorm(clamped);
  }, []);

  const handleReset = useCallback(() => {
    setPolytopeId('tesseract');
    setXwDeg(DEFAULT_OBLIQUE_ROTATION_DEG.xw);
    setYwDeg(DEFAULT_OBLIQUE_ROTATION_DEG.yw);
    setZwDeg(DEFAULT_OBLIQUE_ROTATION_DEG.zw);
    setShowGhost(false);
    polytopeIdRef.current = 'tesseract';
    xwDegRef.current = DEFAULT_OBLIQUE_ROTATION_DEG.xw;
    ywDegRef.current = DEFAULT_OBLIQUE_ROTATION_DEG.yw;
    zwDegRef.current = DEFAULT_OBLIQUE_ROTATION_DEG.zw;
    showGhostRef.current = false;
    wNormRef.current = 0;
    sweepPhaseRef.current = 0;
    setWNorm(0);
    geometryDirtyRef.current = true;
    cameraGoalRef.current = {
      pos: computeResponsiveCameraGoal(aspectRef.current),
      target: new THREE.Vector3(0, 0, 0),
    };
  }, []);

  useEffect(() => {
    if (resetToken === 0) return;
    handleReset();
  }, [resetToken, handleReset]);

  // Keyboard shortcuts: ArrowLeft/Right scrub slice w, ArrowUp/Down rotate XW
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 0.015 : 0.045;
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        setManualWNorm(wNormRef.current + dir * step);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const step = e.shiftKey ? 1 : 3;
        const dir = e.key === 'ArrowUp' ? 1 : -1;
        setXwDeg((prev) => {
          const next = clamp(prev + dir * step, -90, 90);
          xwDegRef.current = next;
          geometryDirtyRef.current = true;
          return next;
        });
      } else if (e.key === '4' || e.key.toLowerCase() === 'v') {
        e.preventDefault();
        setShowGhost((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setManualWNorm]);

  // Initialize Three.js scene and preallocated GPU buffers once
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const width = mount.clientWidth || window.innerWidth;
    const height = mount.clientHeight || window.innerHeight;
    const initialAspect = width / Math.max(1, height);
    aspectRef.current = initialAspect;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setClearColor(0x06080e, 1);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x06080e, 0.032);

    const camera = new THREE.PerspectiveCamera(40, initialAspect, 0.1, 80);
    camera.position.copy(computeResponsiveCameraGoal(initialAspect));

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.minDistance = 2.6;
    controls.maxDistance = 15;
    controls.enablePan = false;

    controls.addEventListener('start', () => {
      cameraGoalRef.current = null;
      setIsOrbiting(true);
      onInteractionChange?.(true);
    });
    controls.addEventListener('end', () => {
      setIsOrbiting(false);
      onInteractionChange?.(false);
    });

    // Subtle obsidian-museum spatial pedestal rings for depth grounding
    const outerHaloGeo = new THREE.RingGeometry(3.45, 3.47, 128);
    const outerHaloMat = new THREE.MeshBasicMaterial({
      color: 0xe2bd76,
      transparent: true,
      opacity: 0.075,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outerHalo = new THREE.Mesh(outerHaloGeo, outerHaloMat);
    outerHalo.rotation.x = Math.PI * 0.5;
    outerHalo.position.y = -2.35;
    scene.add(outerHalo);

    const innerHaloGeo = new THREE.RingGeometry(2.15, 2.165, 96);
    const innerHaloMat = new THREE.MeshBasicMaterial({
      color: 0x6ac0f0,
      transparent: true,
      opacity: 0.05,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const innerHalo = new THREE.Mesh(innerHaloGeo, innerHaloMat);
    innerHalo.rotation.x = Math.PI * 0.5;
    innerHalo.position.y = -2.35;
    scene.add(innerHalo);

    const crystalGroup = new THREE.Group();
    crystalGroup.rotation.y = 0.22;
    scene.add(crystalGroup);

    // 1. Preallocated Crystal Faces Geometry (shared by BackSide & FrontSide passes)
    const facePositions = new Float32Array(MAX_TRI_VERTS * 3);
    const faceNormals = new Float32Array(MAX_TRI_VERTS * 3);
    const faceGeo = new THREE.BufferGeometry();
    const facePosAttr = new THREE.BufferAttribute(facePositions, 3);
    const faceNormAttr = new THREE.BufferAttribute(faceNormals, 3);
    facePosAttr.setUsage(THREE.DynamicDrawUsage);
    faceNormAttr.setUsage(THREE.DynamicDrawUsage);
    faceGeo.setAttribute('position', facePosAttr);
    faceGeo.setAttribute('normal', faceNormAttr);
    faceGeo.setDrawRange(0, 0);

    const crystalBackMat = new THREE.ShaderMaterial({
      vertexShader: CRYSTAL_VERTEX_SHADER,
      fragmentShader: CRYSTAL_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      uniforms: {
        uIsFront: { value: 0.0 },
      },
    });
    const crystalFrontMat = new THREE.ShaderMaterial({
      vertexShader: CRYSTAL_VERTEX_SHADER,
      fragmentShader: CRYSTAL_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      uniforms: {
        uIsFront: { value: 1.0 },
      },
    });

    const crystalBackMesh = new THREE.Mesh(faceGeo, crystalBackMat);
    crystalBackMesh.renderOrder = 2;
    crystalBackMesh.frustumCulled = false;
    crystalGroup.add(crystalBackMesh);

    const crystalFrontMesh = new THREE.Mesh(faceGeo, crystalFrontMat);
    crystalFrontMesh.renderOrder = 3;
    crystalFrontMesh.frustumCulled = false;
    crystalGroup.add(crystalFrontMesh);

    // 2. Preallocated Razor-Sharp Crystal Edges
    const edgePositions = new Float32Array(MAX_SLICE_EDGE_VERTS * 3);
    const edgeNormals = new Float32Array(MAX_SLICE_EDGE_VERTS * 3);
    const edgeGeo = new THREE.BufferGeometry();
    const edgePosAttr = new THREE.BufferAttribute(edgePositions, 3);
    const edgeNormAttr = new THREE.BufferAttribute(edgeNormals, 3);
    edgePosAttr.setUsage(THREE.DynamicDrawUsage);
    edgeNormAttr.setUsage(THREE.DynamicDrawUsage);
    edgeGeo.setAttribute('position', edgePosAttr);
    edgeGeo.setAttribute('aEdgeNormal', edgeNormAttr);
    edgeGeo.setDrawRange(0, 0);

    const edgeMat = new THREE.ShaderMaterial({
      vertexShader: EDGE_VERTEX_SHADER,
      fragmentShader: EDGE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
    });
    const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
    edgeLines.renderOrder = 4;
    edgeLines.frustumCulled = false;
    crystalGroup.add(edgeLines);

    // 3. Preallocated Subtle Vertex Jewel Points
    const jewelPositions = new Float32Array(MAX_JEWEL_VERTS * 3);
    const jewelNormals = new Float32Array(MAX_JEWEL_VERTS * 3);
    const jewelGeo = new THREE.BufferGeometry();
    const jewelPosAttr = new THREE.BufferAttribute(jewelPositions, 3);
    const jewelNormAttr = new THREE.BufferAttribute(jewelNormals, 3);
    jewelPosAttr.setUsage(THREE.DynamicDrawUsage);
    jewelNormAttr.setUsage(THREE.DynamicDrawUsage);
    jewelGeo.setAttribute('position', jewelPosAttr);
    jewelGeo.setAttribute('aVertexNormal', jewelNormAttr);
    jewelGeo.setDrawRange(0, 0);

    const jewelMat = new THREE.ShaderMaterial({
      vertexShader: JEWEL_VERTEX_SHADER,
      fragmentShader: JEWEL_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: pixelRatio },
      },
    });
    const jewelPoints = new THREE.Points(jewelGeo, jewelMat);
    jewelPoints.renderOrder = 5;
    jewelPoints.frustumCulled = false;
    crystalGroup.add(jewelPoints);

    // 4. Preallocated 4D Wireframe Ghost (Edges + Projected 4D Nodes)
    const ghostEdgePositions = new Float32Array(MAX_GHOST_EDGE_VERTS * 3);
    const ghostEdgeColors = new Float32Array(MAX_GHOST_EDGE_VERTS * 3);
    const ghostEdgeAlphas = new Float32Array(MAX_GHOST_EDGE_VERTS);
    const ghostEdgeGeo = new THREE.BufferGeometry();
    const ghostEdgePosAttr = new THREE.BufferAttribute(ghostEdgePositions, 3);
    const ghostEdgeColAttr = new THREE.BufferAttribute(ghostEdgeColors, 3);
    const ghostEdgeAlphaAttr = new THREE.BufferAttribute(ghostEdgeAlphas, 1);
    ghostEdgePosAttr.setUsage(THREE.DynamicDrawUsage);
    ghostEdgeColAttr.setUsage(THREE.DynamicDrawUsage);
    ghostEdgeAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    ghostEdgeGeo.setAttribute('position', ghostEdgePosAttr);
    ghostEdgeGeo.setAttribute('aColor', ghostEdgeColAttr);
    ghostEdgeGeo.setAttribute('aAlpha', ghostEdgeAlphaAttr);
    ghostEdgeGeo.setDrawRange(0, 0);

    const ghostEdgeMat = new THREE.ShaderMaterial({
      vertexShader: GHOST_LINE_VERTEX_SHADER,
      fragmentShader: GHOST_LINE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
    });
    const ghostEdgeLines = new THREE.LineSegments(ghostEdgeGeo, ghostEdgeMat);
    ghostEdgeLines.renderOrder = 1;
    ghostEdgeLines.frustumCulled = false;
    crystalGroup.add(ghostEdgeLines);

    const ghostPtPositions = new Float32Array(MAX_GHOST_POINT_VERTS * 3);
    const ghostPtActive = new Float32Array(MAX_GHOST_POINT_VERTS);
    const ghostPtGeo = new THREE.BufferGeometry();
    const ghostPtPosAttr = new THREE.BufferAttribute(ghostPtPositions, 3);
    const ghostPtActiveAttr = new THREE.BufferAttribute(ghostPtActive, 1);
    ghostPtPosAttr.setUsage(THREE.DynamicDrawUsage);
    ghostPtActiveAttr.setUsage(THREE.DynamicDrawUsage);
    ghostPtGeo.setAttribute('position', ghostPtPosAttr);
    ghostPtGeo.setAttribute('aActive', ghostPtActiveAttr);
    ghostPtGeo.setDrawRange(0, 0);

    const ghostPtMat = new THREE.ShaderMaterial({
      vertexShader: GHOST_POINT_VERTEX_SHADER,
      fragmentShader: GHOST_POINT_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uPixelRatio: { value: pixelRatio },
      },
    });
    const ghostPoints = new THREE.Points(ghostPtGeo, ghostPtMat);
    ghostPoints.renderOrder = 1;
    ghostPoints.frustumCulled = false;
    crystalGroup.add(ghostPoints);

    const rebuildCrystalBuffers = (): TelemetrySnapshot => {
      const polytope = getPolytope(polytopeIdRef.current);
      const rotated = rotatePolytope(polytope, {
        xw: xwDegRef.current * DEG_TO_RAD,
        yw: ywDegRef.current * DEG_TO_RAD,
        zw: zwDegRef.current * DEG_TO_RAD,
      });

      const midW = 0.5 * (rotated.minW + rotated.maxW);
      const halfSpanW = 0.5 * (rotated.maxW - rotated.minW);
      const w0 = midW + wNormRef.current * halfSpanW;
      const slice = slicePolytope(rotated, w0);

      // Populate crystal triangle fan buffers
      let triVertCount = 0;
      for (let fIdx = 0; fIdx < slice.faces.length; fIdx++) {
        const face = slice.faces[fIdx];
        const verts = face.vertices;
        const [nx, ny, nz] = face.normal;
        const v0 = verts[0];

        for (let i = 1; i < verts.length - 1; i++) {
          if (triVertCount + 3 > MAX_TRI_VERTS) break;
          const v1 = verts[i];
          const v2 = verts[i + 1];

          const base0 = triVertCount * 3;
          facePositions[base0] = v0[0];
          facePositions[base0 + 1] = v0[1];
          facePositions[base0 + 2] = v0[2];
          faceNormals[base0] = nx;
          faceNormals[base0 + 1] = ny;
          faceNormals[base0 + 2] = nz;

          const base1 = (triVertCount + 1) * 3;
          facePositions[base1] = v1[0];
          facePositions[base1 + 1] = v1[1];
          facePositions[base1 + 2] = v1[2];
          faceNormals[base1] = nx;
          faceNormals[base1 + 1] = ny;
          faceNormals[base1 + 2] = nz;

          const base2 = (triVertCount + 2) * 3;
          facePositions[base2] = v2[0];
          facePositions[base2 + 1] = v2[1];
          facePositions[base2 + 2] = v2[2];
          faceNormals[base2] = nx;
          faceNormals[base2 + 1] = ny;
          faceNormals[base2 + 2] = nz;

          triVertCount += 3;
        }
      }
      facePosAttr.needsUpdate = true;
      faceNormAttr.needsUpdate = true;
      faceGeo.setDrawRange(0, triVertCount);

      // Populate outer crystal edges
      let edgeVertCount = 0;
      for (let eIdx = 0; eIdx < slice.edges.length; eIdx++) {
        if (edgeVertCount + 2 > MAX_SLICE_EDGE_VERTS) break;
        const edge = slice.edges[eIdx];
        const [nx, ny, nz] = edge.normal;

        const b0 = edgeVertCount * 3;
        edgePositions[b0] = edge.a[0];
        edgePositions[b0 + 1] = edge.a[1];
        edgePositions[b0 + 2] = edge.a[2];
        edgeNormals[b0] = nx;
        edgeNormals[b0 + 1] = ny;
        edgeNormals[b0 + 2] = nz;

        const b1 = (edgeVertCount + 1) * 3;
        edgePositions[b1] = edge.b[0];
        edgePositions[b1 + 1] = edge.b[1];
        edgePositions[b1 + 2] = edge.b[2];
        edgeNormals[b1] = nx;
        edgeNormals[b1 + 1] = ny;
        edgeNormals[b1 + 2] = nz;

        edgeVertCount += 2;
      }
      edgePosAttr.needsUpdate = true;
      edgeNormAttr.needsUpdate = true;
      edgeGeo.setDrawRange(0, edgeVertCount);

      // Populate vertex jewel pinpoints (including exact birth/vanishing tip points)
      let jewelCount = 0;
      if (slice.vertices.length > 0) {
        for (let i = 0; i < slice.vertices.length; i++) {
          if (jewelCount >= MAX_JEWEL_VERTS) break;
          const v = slice.vertices[i];
          const n = slice.vertexNormals[i];
          const base = jewelCount * 3;
          jewelPositions[base] = v[0];
          jewelPositions[base + 1] = v[1];
          jewelPositions[base + 2] = v[2];
          jewelNormals[base] = n[0];
          jewelNormals[base + 1] = n[1];
          jewelNormals[base + 2] = n[2];
          jewelCount++;
        }
      } else if (slice.tipPoints.length > 0) {
        for (let i = 0; i < slice.tipPoints.length; i++) {
          if (jewelCount >= MAX_JEWEL_VERTS) break;
          const v = slice.tipPoints[i];
          const base = jewelCount * 3;
          jewelPositions[base] = v[0];
          jewelPositions[base + 1] = v[1];
          jewelPositions[base + 2] = v[2];
          const len = Math.hypot(v[0], v[1], v[2]) || 1;
          jewelNormals[base] = v[0] / len;
          jewelNormals[base + 1] = v[1] / len;
          jewelNormals[base + 2] = v[2] / len;
          jewelCount++;
        }
      }
      jewelPosAttr.needsUpdate = true;
      jewelNormAttr.needsUpdate = true;
      jewelGeo.setDrawRange(0, jewelCount);

      // Populate optional 4D Wireframe Ghost
      const ghostVisible = showGhostRef.current;
      ghostEdgeLines.visible = ghostVisible;
      ghostPoints.visible = ghostVisible;

      if (ghostVisible) {
        const projected = rotated.vertices.map((v) => project4DGhostPoint(v, w0));
        const vertexIsSliced = new Array<boolean>(rotated.vertices.length).fill(false);

        let gEdgeVerts = 0;
        for (let eIdx = 0; eIdx < polytope.edges.length; eIdx++) {
          if (gEdgeVerts + 2 > MAX_GHOST_EDGE_VERTS) break;
          const [ia, ib] = polytope.edges[eIdx];
          const pa = projected[ia];
          const pb = projected[ib];
          const active = slice.activePolytopeEdges[eIdx];

          if (active) {
            vertexIsSliced[ia] = true;
            vertexIsSliced[ib] = true;
          }

          const cr = active ? 0.91 : 0.34;
          const cg = active ? 0.75 : 0.50;
          const cb = active ? 0.45 : 0.68;
          const alpha = active ? 0.68 : 0.16;

          const b0 = gEdgeVerts * 3;
          ghostEdgePositions[b0] = pa[0];
          ghostEdgePositions[b0 + 1] = pa[1];
          ghostEdgePositions[b0 + 2] = pa[2];
          ghostEdgeColors[b0] = cr;
          ghostEdgeColors[b0 + 1] = cg;
          ghostEdgeColors[b0 + 2] = cb;
          ghostEdgeAlphas[gEdgeVerts] = alpha;

          const b1 = (gEdgeVerts + 1) * 3;
          ghostEdgePositions[b1] = pb[0];
          ghostEdgePositions[b1 + 1] = pb[1];
          ghostEdgePositions[b1 + 2] = pb[2];
          ghostEdgeColors[b1] = cr;
          ghostEdgeColors[b1 + 1] = cg;
          ghostEdgeColors[b1 + 2] = cb;
          ghostEdgeAlphas[gEdgeVerts + 1] = alpha;

          gEdgeVerts += 2;
        }
        ghostEdgePosAttr.needsUpdate = true;
        ghostEdgeColAttr.needsUpdate = true;
        ghostEdgeAlphaAttr.needsUpdate = true;
        ghostEdgeGeo.setDrawRange(0, gEdgeVerts);

        const gPtCount = Math.min(projected.length, MAX_GHOST_POINT_VERTS);
        for (let i = 0; i < gPtCount; i++) {
          const p = projected[i];
          const base = i * 3;
          ghostPtPositions[base] = p[0];
          ghostPtPositions[base + 1] = p[1];
          ghostPtPositions[base + 2] = p[2];
          ghostPtActive[i] = vertexIsSliced[i] ? 1.0 : 0.0;
        }
        ghostPtPosAttr.needsUpdate = true;
        ghostPtActiveAttr.needsUpdate = true;
        ghostPtGeo.setDrawRange(0, gPtCount);
      }

      return {
        polytopeShort: polytope.shortLabel,
        shapeLabel: slice.shapeLabel,
        vertices: slice.vertices.length,
        edges: slice.edges.length,
        faces: slice.faces.length,
        wNorm: wNormRef.current,
        w0,
        activeEdges4D: slice.activePolytopeEdgeCount,
        totalEdges4D: polytope.edges.length,
      };
    };

    const onResize = () => {
      if (!mount) return;
      const w = mount.clientWidth || window.innerWidth;
      const h = mount.clientHeight || window.innerHeight;
      const nextAspect = w / Math.max(1, h);
      aspectRef.current = nextAspect;
      camera.aspect = nextAspect;
      camera.updateProjectionMatrix();
      const pr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(pr);
      renderer.setSize(w, h);
      jewelMat.uniforms.uPixelRatio.value = pr;
      ghostPtMat.uniforms.uPixelRatio.value = pr;
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(mount);

    let rafId = 0;
    let lastTime = performance.now();
    let lastUiSyncTime = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      let sweptThisFrame = false;
      if (!pausedRef.current && !isScrubbingWRef.current) {
        sweepPhaseRef.current += dt * 0.54;
        wNormRef.current = clamp(Math.sin(sweepPhaseRef.current) * 1.025, -1, 1);
        geometryDirtyRef.current = true;
        sweptThisFrame = true;

        if (!reducedMotionRef.current) {
          crystalGroup.rotation.y += dt * 0.11;
        }
      }

      if (cameraGoalRef.current) {
        const alpha = 1 - Math.exp(-4.5 * dt);
        camera.position.lerp(cameraGoalRef.current.pos, alpha);
        controls.target.lerp(cameraGoalRef.current.target, alpha);
        if (camera.position.distanceTo(cameraGoalRef.current.pos) < 0.025) {
          cameraGoalRef.current = null;
        }
      }

      if (geometryDirtyRef.current) {
        geometryDirtyRef.current = false;
        const snap = rebuildCrystalBuffers();
        if (!sweptThisFrame || now - lastUiSyncTime > 36) {
          lastUiSyncTime = now;
          if (sweptThisFrame) {
            setWNorm(snap.wNorm);
          }
          setTelemetry(snap);
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      outerHaloGeo.dispose();
      outerHaloMat.dispose();
      innerHaloGeo.dispose();
      innerHaloMat.dispose();
      faceGeo.dispose();
      crystalBackMat.dispose();
      crystalFrontMat.dispose();
      edgeGeo.dispose();
      edgeMat.dispose();
      jewelGeo.dispose();
      jewelMat.dispose();
      ghostEdgeGeo.dispose();
      ghostEdgeMat.dispose();
      ghostPtGeo.dispose();
      ghostPtMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [onInteractionChange]);

  const polytopeOptions = useMemo(
    () => [
      { id: 'tesseract' as const, label: '8-Cell', title: 'Tesseract (8 cubic 3-cells, 16 vertices)' },
      { id: '16-cell' as const, label: '16-Cell', title: 'Orthoplex (16 tetrahedral 3-cells, 8 vertices)' },
      { id: '24-cell' as const, label: '24-Cell', title: 'Icositetrachoron (24 octahedral 3-cells, 24 vertices)' },
    ],
    []
  );

  const formattedW = wNorm >= 0 ? `+${wNorm.toFixed(2)}` : wNorm.toFixed(2);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div
        ref={mountRef}
        className="exhibit-canvas"
        aria-label="Interactive 3D cross-section of a rotating 4D polytope"
      />

      {/* Quiet Museum Topology Telemetry Plaque */}
      <div
        className="museum-plate"
        aria-live="off"
        style={{
          position: 'fixed',
          top: 'max(64px, calc(env(safe-area-inset-top) + 54px))',
          left: 'max(16px, env(safe-area-inset-left))',
          zIndex: 22,
          pointerEvents: 'none',
          display: 'flex',
          flexDirection: 'column',
          gap: 3,
          padding: '8px 13px',
          borderRadius: 14,
          background: 'rgba(10, 12, 18, 0.72)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          border: '1px solid rgba(255, 255, 255, 0.09)',
          boxShadow: '0 14px 36px rgba(0, 0, 0, 0.45)',
          opacity: isOrbiting ? 0.32 : 1,
          transition: 'opacity 0.28s var(--ease-museum)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            fontSize: 11,
            fontFamily: 'var(--font-mono)',
            letterSpacing: '0.07em',
            textTransform: 'uppercase',
            color: 'var(--accent-gold)',
          }}
        >
          <span>{telemetry.polytopeShort}</span>
          <span style={{ opacity: 0.45 }}>·</span>
          <span style={{ color: 'var(--text-primary)' }}>{telemetry.shapeLabel}</span>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            fontFamily: 'var(--font-mono)',
            fontSize: 11.5,
            color: 'var(--text-secondary)',
          }}
        >
          <span>
            w <span style={{ color: 'var(--accent-gold)' }}>{formattedW}</span>
          </span>
          <span style={{ opacity: 0.35 }}>|</span>
          <span>
            <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{telemetry.vertices}</strong>V ·{' '}
            <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{telemetry.edges}</strong>E ·{' '}
            <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{telemetry.faces}</strong>F
          </span>
          {showGhost && (
            <>
              <span style={{ opacity: 0.35 }}>|</span>
              <span style={{ color: 'var(--accent-gold)' }}>
                {telemetry.activeEdges4D}/{telemetry.totalEdges4D} 4D edges
              </span>
            </>
          )}
        </div>
      </div>

      <ExhibitHUD
        firstActionHint={
          showGhost
            ? 'Gold 4D ghost edges show where the hyperplane w = w0 pierces the 4D polytope'
            : 'Scrub Slice w to pass a 4D crystal through our 3D world, or tilt XW and ZW'
        }
        paused={paused}
        onTogglePause={onTogglePause}
        onReset={handleReset}
        onOpenInfo={onOpenInfo}
        receded={isOrbiting}
        primaryControls={
          <>
            <label className="hud-slider-group" title="4D Hyperplane Slice Position w (-1..+1)">
              <span className="hud-slider-label">Slice w</span>
              <input
                type="range"
                className="hud-range"
                min={-1}
                max={1}
                step={0.005}
                value={wNorm}
                aria-label="4D slice position w"
                onPointerDown={() => {
                  isScrubbingWRef.current = true;
                }}
                onPointerUp={() => {
                  isScrubbingWRef.current = false;
                }}
                onPointerCancel={() => {
                  isScrubbingWRef.current = false;
                }}
                onBlur={() => {
                  isScrubbingWRef.current = false;
                }}
                onChange={(e) => setManualWNorm(parseFloat(e.target.value))}
              />
              <span className="hud-mono-val">{formattedW}</span>
            </label>

            <label className="hud-slider-group" title="Rotate in the 4D XW plane (ArrowUp / ArrowDown)">
              <span className="hud-slider-label">XW</span>
              <input
                type="range"
                className="hud-range"
                style={{ width: 78 }}
                min={-90}
                max={90}
                step={1}
                value={xwDeg}
                aria-label="4D XW plane rotation in degrees"
                onChange={(e) => setXwDeg(parseFloat(e.target.value))}
              />
              <span className="hud-mono-val" style={{ minWidth: 34 }}>
                {Math.round(xwDeg)}°
              </span>
            </label>

            <label className="hud-slider-group" title="Rotate in the 4D ZW plane">
              <span className="hud-slider-label">ZW</span>
              <input
                type="range"
                className="hud-range"
                style={{ width: 78 }}
                min={-90}
                max={90}
                step={1}
                value={zwDeg}
                aria-label="4D ZW plane rotation in degrees"
                onChange={(e) => setZwDeg(parseFloat(e.target.value))}
              />
              <span className="hud-mono-val" style={{ minWidth: 34 }}>
                {Math.round(zwDeg)}°
              </span>
            </label>
          </>
        }
        secondaryControls={
          <>
            <div className="hud-select-row" role="group" aria-label="4D Polytope selection">
              {polytopeOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`hud-chip${polytopeId === opt.id ? ' is-active' : ''}`}
                  title={opt.title}
                  onClick={() => setPolytopeId(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`hud-btn${showGhost ? ' is-active' : ''}`}
              onClick={() => setShowGhost((prev) => !prev)}
              aria-pressed={showGhost}
              title="Toggle 4D wireframe shadow and active sliced edges (V)"
            >
              <Box size={13} />
              <span>4D Ghost</span>
            </button>
          </>
        }
      />
    </div>
  );
}
