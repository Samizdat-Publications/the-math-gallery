import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Link2, Trash2 } from 'lucide-react';
import { ExhibitHUD } from '../../components/ExhibitHUD';
import type { ExhibitProps } from '../types';
import { BaseSphereWidget } from './BaseSphereWidget';
import {
  buildHopfPreset,
  createHopfRingGeometry,
  type HopfPresetId,
  type S2Point,
} from './hopfMath';

const MAX_DRAWN_FIBERS = 90;

const FIBER_VERTEX_SHADER = `
varying vec3 vNormalView;
varying vec3 vViewPos;

void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mvPosition.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const FIBER_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uHighlight;

varying vec3 vNormalView;
varying vec3 vViewPos;

void main() {
  vec3 N = normalize(vNormalView);
  vec3 V = normalize(vViewPos);

  vec3 L1 = normalize(vec3(0.55, 0.85, 0.65));
  vec3 L2 = normalize(vec3(-0.75, -0.35, 0.45));
  vec3 H1 = normalize(L1 + V);

  float diff = max(dot(N, L1), 0.0) * 0.62 + max(dot(N, L2), 0.0) * 0.22 + 0.16;
  float spec = pow(max(dot(N, H1), 0.0), 58.0);
  float fresnel = pow(1.0 - abs(dot(N, V)), 2.5);

  // Depth attenuation makes crossing order immediately clear without washing out colors
  float viewDist = length(vViewPos);
  float depthCue = clamp(1.18 - viewDist * 0.055, 0.38, 1.0);

  vec3 base = uColor * (0.28 + 0.66 * diff);
  vec3 glassRim = mix(uColor, vec3(1.0, 0.96, 0.88), 0.30) * fresnel * (0.48 + 0.55 * uHighlight);
  vec3 specLight = vec3(1.0, 0.97, 0.90) * spec * (0.42 + 0.45 * uHighlight);

  vec3 col = (base + glassRim + specLight) * depthCue * (1.0 + 0.28 * uHighlight);
  gl_FragColor = vec4(col, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

interface FiberEntry {
  point: S2Point;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  targetOpacity: number;
  targetHighlight: number;
}

export default function HopfExhibit({
  reducedMotion,
  paused,
  onTogglePause,
  resetToken,
  onOpenInfo,
  onInteractionChange,
}: ExhibitProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [preset, setPreset] = useState<HopfPresetId>('nested-tori');
  const [points, setPoints] = useState<S2Point[]>(() => buildHopfPreset('nested-tori'));
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isolated, setIsolated] = useState<boolean>(false);

  const fiberMapRef = useRef<Map<string, FiberEntry>>(new Map());
  const groupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const pausedRef = useRef(paused);
  const reducedMotionRef = useRef(reducedMotion);
  const isolatedRef = useRef(isolated);
  const selectedIdsRef = useRef(selectedIds);
  const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    isolatedRef.current = isolated;
  }, [isolated]);

  useEffect(() => {
    selectedIdsRef.current = selectedIds;
  }, [selectedIds]);

  const applyPreset = useCallback((nextPreset: HopfPresetId) => {
    setPreset(nextPreset);
    setPoints(buildHopfPreset(nextPreset));
    setSelectedIds([]);
    setIsolated(false);
    cameraGoalRef.current = {
      pos: new THREE.Vector3(0.4, 2.9, 7.1),
      target: new THREE.Vector3(0, 0, 0),
    };
  }, []);

  // Respond to global Reset trigger
  useEffect(() => {
    if (resetToken === 0) return;
    applyPreset('nested-tori');
  }, [resetToken, applyPreset]);

  const toggleIsolatePair = useCallback(() => {
    setIsolated((prev) => {
      if (prev) {
        cameraGoalRef.current = {
          pos: new THREE.Vector3(0.4, 2.9, 7.1),
          target: new THREE.Vector3(0, 0, 0),
        };
        return false;
      }

      let pair = selectedIdsRef.current;
      if (pair.length < 2 && points.length >= 2) {
        // Pick two rings from well-separated indices so their link is unmistakable
        const idxA = 0;
        const idxB = Math.min(points.length - 1, Math.floor(points.length * 0.58));
        pair = [points[idxA].id, points[idxB].id];
        setSelectedIds(pair);
      }
      if (pair.length >= 2) {
        cameraGoalRef.current = {
          pos: new THREE.Vector3(3.1, 2.2, 4.4),
          target: new THREE.Vector3(0, 0, 0),
        };
        return true;
      }
      return false;
    });
  }, [points]);

  // Keyboard shortcuts: I for isolate pair, arrow keys for smooth orbit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'i') {
        e.preventDefault();
        toggleIsolatePair();
      } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        const cam = cameraRef.current;
        const ctrl = controlsRef.current;
        if (!cam || !ctrl) return;
        e.preventDefault();
        const offset = cam.position.clone().sub(ctrl.target);
        const spherical = new THREE.Spherical().setFromVector3(offset);
        if (e.key === 'ArrowLeft') spherical.theta -= 0.14;
        if (e.key === 'ArrowRight') spherical.theta += 0.14;
        if (e.key === 'ArrowUp') spherical.phi = Math.max(0.2, spherical.phi - 0.12);
        if (e.key === 'ArrowDown') spherical.phi = Math.min(Math.PI - 0.2, spherical.phi + 0.12);
        offset.setFromSpherical(spherical);
        cam.position.copy(ctrl.target).add(offset);
        ctrl.update();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleIsolatePair]);

  // Initialize Three.js scene once
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const width = mount.clientWidth || window.innerWidth;
    const height = mount.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.setClearColor(0x06080d, 1);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x06080d, 0.032);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 80);
    camera.position.set(0.4, 2.9, 7.1);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.4;
    controls.maxDistance = 16;
    controls.enablePan = false;
    controlsRef.current = controls;

    controls.addEventListener('start', () => {
      cameraGoalRef.current = null;
      onInteractionChange?.(true);
    });
    controls.addEventListener('end', () => {
      onInteractionChange?.(false);
    });

    const fibrationGroup = new THREE.Group();
    // Tilt the Hopf axis slightly for sculptural framing
    fibrationGroup.rotation.x = -Math.PI * 0.36;
    fibrationGroup.rotation.z = 0.24;
    scene.add(fibrationGroup);
    groupRef.current = fibrationGroup;

    // Subtle spatial horizon ring for depth reference
    const haloGeo = new THREE.RingGeometry(4.3, 4.32, 128);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xe2bd76,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.rotation.x = Math.PI * 0.5;
    haloMesh.position.y = -2.2;
    scene.add(haloMesh);

    // Raycaster to pick individual rings in 3D
    const raycaster = new THREE.Raycaster();
    const pointerDownPos = new THREE.Vector2();
    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos.set(e.clientX, e.clientY);
    };
    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      const meshes = Array.from(fiberMapRef.current.values()).map((entry) => entry.mesh);
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData.fiberId as string | undefined;
        if (hitId) {
          setSelectedIds((prev) => {
            if (prev.includes(hitId)) {
              const next = prev.filter((id) => id !== hitId);
              if (next.length < 2) setIsolated(false);
              return next;
            }
            const next = [...prev.slice(-1), hitId];
            if (next.length === 2) {
              setIsolated(true);
            }
            return next;
          });
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!mount) return;
      const w = mount.clientWidth || window.innerWidth;
      const h = mount.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(mount);

    let rafId = 0;
    let lastTime = performance.now();

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (!pausedRef.current && !reducedMotionRef.current) {
        fibrationGroup.rotation.y += dt * 0.14;
      }

      if (cameraGoalRef.current) {
        const alpha = 1 - Math.exp(-4.5 * dt);
        camera.position.lerp(cameraGoalRef.current.pos, alpha);
        controls.target.lerp(cameraGoalRef.current.target, alpha);
        if (camera.position.distanceTo(cameraGoalRef.current.pos) < 0.03) {
          cameraGoalRef.current = null;
        }
      }

      // Smooth per-fiber opacity & highlight transitions
      const lerpAlpha = 1 - Math.exp(-8 * dt);
      for (const entry of fiberMapRef.current.values()) {
        const uOp = entry.mesh.material.uniforms.uOpacity;
        const uHi = entry.mesh.material.uniforms.uHighlight;
        uOp.value += (entry.targetOpacity - uOp.value) * lerpAlpha;
        uHi.value += (entry.targetHighlight - uHi.value) * lerpAlpha;
        entry.mesh.material.depthWrite = uOp.value > 0.35;
      }

      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      for (const entry of fiberMapRef.current.values()) {
        entry.mesh.geometry.dispose();
        entry.mesh.material.dispose();
      }
      fiberMapRef.current.clear();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [onInteractionChange]);

  // Sync fiber meshes whenever points, selection, or isolation changes
  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;

    const incomingIds = new Set(points.map((p) => p.id));

    // Remove fibers no longer in points
    for (const [id, entry] of fiberMapRef.current.entries()) {
      if (!incomingIds.has(id)) {
        group.remove(entry.mesh);
        entry.mesh.geometry.dispose();
        entry.mesh.material.dispose();
        fiberMapRef.current.delete(id);
      }
    }

    // Add missing fibers & update opacity/highlight targets
    for (const pt of points) {
      let entry = fiberMapRef.current.get(pt.id);
      if (!entry) {
        const geo = createHopfRingGeometry(pt.theta, pt.phi);
        const col = new THREE.Color().setRGB(pt.color[0], pt.color[1], pt.color[2], THREE.SRGBColorSpace);
        const mat = new THREE.ShaderMaterial({
          vertexShader: FIBER_VERTEX_SHADER,
          fragmentShader: FIBER_FRAGMENT_SHADER,
          transparent: true,
          depthWrite: true,
          uniforms: {
            uColor: { value: col },
            uOpacity: { value: 0.0 },
            uHighlight: { value: 0.0 },
          },
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.userData.fiberId = pt.id;
        group.add(mesh);
        entry = {
          point: pt,
          mesh,
          targetOpacity: 0.94,
          targetHighlight: 0,
        };
        fiberMapRef.current.set(pt.id, entry);
      }

      const isSelected = selectedIds.includes(pt.id);
      if (isolated && selectedIds.length >= 2) {
        entry.targetOpacity = isSelected ? 1.0 : 0.05;
        entry.targetHighlight = isSelected ? 1.0 : 0.0;
      } else {
        entry.targetOpacity = isSelected ? 1.0 : 0.92;
        entry.targetHighlight = isSelected ? 0.8 : 0.0;
      }
    }
  }, [points, selectedIds, isolated]);

  const handleAddDrawnPoint = useCallback((pt: S2Point) => {
    setIsolated(false);
    setSelectedIds([]);
    setPoints((prev) => {
      const next = [...prev, pt];
      if (next.length > MAX_DRAWN_FIBERS + 24) {
        return next.slice(next.length - (MAX_DRAWN_FIBERS + 24));
      }
      return next;
    });
  }, []);

  const handleClear = useCallback(() => {
    setPoints([]);
    setSelectedIds([]);
    setIsolated(false);
  }, []);

  const presetButtons = useMemo(
    () => [
      { id: 'nested-tori' as const, label: 'Nested Tori' },
      { id: 'meridian-ribbon' as const, label: 'Ribbons' },
      { id: 'golden-spiral' as const, label: 'Spiral' },
    ],
    []
  );

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div
        ref={mountRef}
        className="exhibit-canvas"
        aria-label="Interactive 3D Hopf fibration rings"
      />

      <BaseSphereWidget
        points={points}
        selectedIds={selectedIds}
        onAddPoint={handleAddDrawnPoint}
      />

      <ExhibitHUD
        firstActionHint={
          isolated
            ? 'Drag to orbit around the isolated pair and see how the two rings link once'
            : 'Draw on the Base Globe to weave ribbons, or click any two rings to isolate their link'
        }
        paused={paused}
        onTogglePause={onTogglePause}
        onReset={() => applyPreset('nested-tori')}
        onOpenInfo={onOpenInfo}
        primaryControls={
          <>
            <button
              type="button"
              className={`hud-btn ${isolated ? 'is-active' : 'is-primary'}`}
              onClick={toggleIsolatePair}
              disabled={points.length < 2}
              title="Isolate two rings to inspect their link (I)"
            >
              <Link2 size={14} />
              <span>{isolated ? 'Show All Rings' : 'Isolate Linked Pair'}</span>
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={handleClear}
              title="Clear rings and draw from scratch on the globe"
            >
              <Trash2 size={13} />
              <span>Clear</span>
            </button>
          </>
        }
        secondaryControls={
          <div className="hud-select-row" role="group" aria-label="Hopf fibration presets">
            {presetButtons.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`hud-chip${preset === item.id ? ' is-active' : ''}`}
                onClick={() => applyPreset(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        }
      />
    </div>
  );
}
