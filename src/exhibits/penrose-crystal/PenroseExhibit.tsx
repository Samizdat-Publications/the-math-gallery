import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Grid3x3, Sparkles, X, ZoomIn, ZoomOut } from 'lucide-react';
import { ExhibitHUD } from '../../components/ExhibitHUD';
import { clamp } from '../../engine/math';
import type { ExhibitProps } from '../types';
import {
  findCongruentVertexStars,
  findNearestVertexStar,
  generatePenroseTiling,
  GOLDEN_RATIO,
  type PenroseRhomb,
  type PenroseVertexStar,
} from './penroseMath';

interface Camera2D {
  /** World point positioned at viewport center */
  x: number;
  y: number;
  /** Zoom multiplier relative to auto-fit decagon scale */
  zoom: number;
}

interface RhombVisualPrecomp {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  fillHalfA: string;
  fillHalfB: string;
  fillHiHalfA: string;
  fillHiHalfB: string;
}

const MOTIF_PRESETS: { label: string; signature: string }[] = [
  { label: 'Star', signature: '2-2-2-2-2:Star' },
  { label: 'Sun', signature: '2-2-2-2-2:Sun' },
  { label: 'King', signature: '1-1-2-1-1-2-2:King' },
  { label: 'Queen', signature: '1-1-2-2-2-2:Queen' },
  { label: 'Jack', signature: '1-2-1-3-3:Jack' },
];

const AMMANN_FAMILY_COLORS = [
  'rgba(244, 212, 142, 0.56)',
  'rgba(154, 214, 232, 0.46)',
  'rgba(236, 185, 118, 0.50)',
  'rgba(176, 202, 238, 0.46)',
  'rgba(230, 198, 148, 0.50)',
];

function computeMarquetryShades(rhomb: PenroseRhomb): RhombVisualPrecomp {
  const [v0, v1, v2, v3] = rhomb.vertices;
  const minX = Math.min(v0.x, v1.x, v2.x, v3.x);
  const maxX = Math.max(v0.x, v1.x, v2.x, v3.x);
  const minY = Math.min(v0.y, v1.y, v2.y, v3.y);
  const maxY = Math.max(v0.y, v1.y, v2.y, v3.y);

  // Overhead studio spotlight direction (-38 deg) for anisotropic gold leaf & brushed slate
  const lightAngle = -0.68;
  const sheen = Math.cos(rhomb.axisAngle - lightAngle);
  const crossSheen = Math.sin(rhomb.axisAngle * 2.0 + 0.4);

  if (rhomb.kind === 'thick') {
    // 24k Gold Leaf marquetry with subtle two-facet jewel bevel
    const lBase = 53 + sheen * 8.5 + crossSheen * 2.2;
    const sat = 56 + sheen * 6;
    const fillHalfA = `hsl(41, ${sat.toFixed(1)}%, ${(lBase + 2.8).toFixed(1)}%)`;
    const fillHalfB = `hsl(39, ${(sat - 3).toFixed(1)}%, ${(lBase - 3.0).toFixed(1)}%)`;
    const fillHiHalfA = `hsl(43, 78%, ${(Math.min(77, lBase + 16)).toFixed(1)}%)`;
    const fillHiHalfB = `hsl(41, 72%, ${(Math.min(71, lBase + 10)).toFixed(1)}%)`;
    return { minX, maxX, minY, maxY, fillHalfA, fillHalfB, fillHiHalfA, fillHiHalfB };
  }

  // Brushed Graphite Slate marquetry
  const lSlate = 15.5 + sheen * 3.4 + crossSheen * 1.1;
  const fillHalfA = `hsl(222, 18%, ${(lSlate + 1.4).toFixed(1)}%)`;
  const fillHalfB = `hsl(224, 16%, ${(lSlate - 1.3).toFixed(1)}%)`;
  const fillHiHalfA = `hsl(218, 25%, ${(lSlate + 15.5).toFixed(1)}%)`;
  const fillHiHalfB = `hsl(220, 22%, ${(lSlate + 11.5).toFixed(1)}%)`;
  return { minX, maxX, minY, maxY, fillHalfA, fillHalfB, fillHiHalfA, fillHiHalfB };
}

export default function PenroseExhibit({
  reducedMotion,
  paused,
  onTogglePause,
  resetToken,
  onOpenInfo,
  onInteractionChange,
}: ExhibitProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const tiling = useMemo(() => generatePenroseTiling(6, 100), []);
  const rhombVisuals = useMemo(
    () => tiling.rhombs.map((r) => computeMarquetryShades(r)),
    [tiling]
  );

  const [selectedVertexId, setSelectedVertexId] = useState<number | null>(null);
  const [showAmmann, setShowAmmann] = useState<boolean>(false);
  const [inViewMatchCount, setInViewMatchCount] = useState<number>(0);

  const cameraRef = useRef<Camera2D>({ x: 0, y: 0, zoom: 1.35 });
  const targetZoomRef = useRef<number>(1.35);
  const panVelRef = useRef<{ vx: number; vy: number }>({ vx: 0, vy: 0 });
  const hoveredVertexIdRef = useRef<number | null>(null);
  const selectedVertexIdRef = useRef<number | null>(selectedVertexId);
  const showAmmannRef = useRef<boolean>(showAmmann);
  const reducedMotionRef = useRef<boolean>(reducedMotion);
  const pressedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    selectedVertexIdRef.current = selectedVertexId;
  }, [selectedVertexId]);

  useEffect(() => {
    showAmmannRef.current = showAmmann;
  }, [showAmmann]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  const activeMatchGroup = useMemo(() => {
    if (selectedVertexId === null) return null;
    return findCongruentVertexStars(tiling, selectedVertexId);
  }, [tiling, selectedVertexId]);

  const activeMatchGroupRef = useRef(activeMatchGroup);
  useEffect(() => {
    activeMatchGroupRef.current = activeMatchGroup;
  }, [activeMatchGroup]);

  // Precompute Set of highlighted rhomb IDs whenever active motif changes
  const highlightedRhombSet = useMemo(() => {
    const set = new Set<number>();
    if (!activeMatchGroup) return set;
    for (let i = 0; i < activeMatchGroup.matches.length; i++) {
      const star = activeMatchGroup.matches[i];
      for (let j = 0; j < star.rhombIds.length; j++) {
        set.add(star.rhombIds[j]);
      }
    }
    return set;
  }, [activeMatchGroup]);

  const highlightedRhombSetRef = useRef(highlightedRhombSet);
  useEffect(() => {
    highlightedRhombSetRef.current = highlightedRhombSet;
  }, [highlightedRhombSet]);

  const handleReset = useCallback(() => {
    cameraRef.current = { x: 0, y: 0, zoom: 1.35 };
    targetZoomRef.current = 1.35;
    panVelRef.current = { vx: 0, vy: 0 };
    setSelectedVertexId(null);
    setShowAmmann(false);
  }, []);

  useEffect(() => {
    if (resetToken === 0) return;
    handleReset();
  }, [resetToken, handleReset]);

  const selectPresetMotif = useCallback(
    (signature: string) => {
      const list = tiling.verticesBySignature.get(signature);
      if (!list || list.length === 0) return;
      // Pick the copy closest to the current camera center so the visitor sees it immediately
      const cx = cameraRef.current.x;
      const cy = cameraRef.current.y;
      let best: PenroseVertexStar = list[0];
      let bestDist = Infinity;
      for (let i = 0; i < list.length; i++) {
        const d = Math.hypot(list[i].x - cx, list[i].y - cy);
        if (d < bestDist) {
          bestDist = d;
          best = list[i];
        }
      }
      setSelectedVertexId((prev) => (prev === best.id ? null : best.id));
    },
    [tiling]
  );

  const stepZoom = useCallback((factor: number) => {
    const next = clamp(targetZoomRef.current * factor, 0.85, 6.5);
    targetZoomRef.current = next;
    if (reducedMotionRef.current) {
      cameraRef.current.zoom = next;
    }
  }, []);

  // Keyboard controls: arrows pan, +/- zoom, A toggles Ammann bars, Escape clears selection
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        pressedKeysRef.current.add(e.key);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        stepZoom(1.22);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        stepZoom(1 / 1.22);
      } else if (e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setShowAmmann((v) => !v);
      } else if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setSelectedVertexId(null);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      pressedKeysRef.current.delete(e.key);
    };

    const onBlur = () => pressedKeysRef.current.clear();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [stepZoom]);

  // High-DPI Canvas2D render & pointer interaction loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const computeBaseScale = (wCss: number, hCss: number): number => {
      const usable = Math.min(wCss * 0.92, Math.max(240, hCss - 150));
      return usable / (tiling.outerRadius * 2.04);
    };

    const screenToWorld = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const wCss = Math.max(1, rect.width);
      const hCss = Math.max(1, rect.height);
      const scale = computeBaseScale(wCss, hCss) * cameraRef.current.zoom;
      const sx = clientX - rect.left - wCss * 0.5;
      const sy = clientY - rect.top - hCss * 0.485;
      return {
        x: cameraRef.current.x + sx / scale,
        y: cameraRef.current.y + sy / scale,
        scale,
      };
    };

    const activePointers = new Map<number, { x: number; y: number }>();
    let dragStartScreen = { x: 0, y: 0 };
    let prevMidpoint = { x: 0, y: 0 };
    let prevPinchSpan = 0;
    let maxTravelPx = 0;
    let lastDragTime = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      canvas.setPointerCapture(e.pointerId);
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 1) {
        dragStartScreen = { x: e.clientX, y: e.clientY };
        prevMidpoint = { x: e.clientX, y: e.clientY };
        maxTravelPx = 0;
        panVelRef.current = { vx: 0, vy: 0 };
        lastDragTime = performance.now();
        onInteractionChange?.(true);
      } else if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        prevMidpoint = {
          x: 0.5 * (pts[0].x + pts[1].x),
          y: 0.5 * (pts[0].y + pts[1].y),
        };
        prevPinchSpan = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        maxTravelPx = 999; // prevent pinch from triggering vertex tap
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!activePointers.has(e.pointerId)) {
        // Hover feedback for mouse users
        if (e.pointerType === 'mouse') {
          const world = screenToWorld(e.clientX, e.clientY);
          const near = findNearestVertexStar(tiling, world.x, world.y, tiling.edgeLength * 0.72);
          hoveredVertexIdRef.current = near ? near.id : null;
          canvas.style.cursor = near ? 'pointer' : 'grab';
        }
        return;
      }

      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const rect = canvas.getBoundingClientRect();
      const baseScale = computeBaseScale(rect.width, rect.height);
      const now = performance.now();
      const dt = Math.max(0.004, Math.min(0.06, (now - lastDragTime) / 1000));

      if (activePointers.size === 1) {
        const travel = Math.hypot(
          e.clientX - dragStartScreen.x,
          e.clientY - dragStartScreen.y
        );
        if (travel > maxTravelPx) maxTravelPx = travel;

        const dxPx = e.clientX - prevMidpoint.x;
        const dyPx = e.clientY - prevMidpoint.y;
        const scale = baseScale * cameraRef.current.zoom;
        const dWorldX = -dxPx / scale;
        const dWorldY = -dyPx / scale;

        const bound = tiling.outerRadius * 0.92;
        cameraRef.current.x = clamp(cameraRef.current.x + dWorldX, -bound, bound);
        cameraRef.current.y = clamp(cameraRef.current.y + dWorldY, -bound, bound);

        panVelRef.current.vx = panVelRef.current.vx * 0.4 + (dWorldX / dt) * 0.6;
        panVelRef.current.vy = panVelRef.current.vy * 0.4 + (dWorldY / dt) * 0.6;

        prevMidpoint = { x: e.clientX, y: e.clientY };
        lastDragTime = now;
        if (maxTravelPx > 6) {
          canvas.style.cursor = 'grabbing';
        }
      } else if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        const mid = {
          x: 0.5 * (pts[0].x + pts[1].x),
          y: 0.5 * (pts[0].y + pts[1].y),
        };
        const span = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);

        if (prevPinchSpan > 8 && span > 8) {
          const factor = span / prevPinchSpan;
          const nextZoom = clamp(cameraRef.current.zoom * factor, 0.85, 6.5);
          cameraRef.current.zoom = nextZoom;
          targetZoomRef.current = nextZoom;
        }

        const scale = baseScale * cameraRef.current.zoom;
        const bound = tiling.outerRadius * 0.92;
        cameraRef.current.x = clamp(
          cameraRef.current.x - (mid.x - prevMidpoint.x) / scale,
          -bound,
          bound
        );
        cameraRef.current.y = clamp(
          cameraRef.current.y - (mid.y - prevMidpoint.y) / scale,
          -bound,
          bound
        );

        prevMidpoint = mid;
        prevPinchSpan = span;
        lastDragTime = now;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!activePointers.has(e.pointerId)) return;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      activePointers.delete(e.pointerId);

      if (activePointers.size === 0) {
        if (performance.now() - lastDragTime > 90) {
          panVelRef.current = { vx: 0, vy: 0 };
        }
        onInteractionChange?.(false);
        canvas.style.cursor = hoveredVertexIdRef.current !== null ? 'pointer' : 'grab';

        // Tap gesture -> select nearest starburst vertex!
        if (maxTravelPx <= 7) {
          panVelRef.current = { vx: 0, vy: 0 };
          const world = screenToWorld(e.clientX, e.clientY);
          const hit = findNearestVertexStar(
            tiling,
            world.x,
            world.y,
            tiling.edgeLength * 0.95
          );
          if (hit) {
            setSelectedVertexId((prev) => (prev === hit.id ? null : hit.id));
          } else {
            setSelectedVertexId(null);
          }
        }
      } else if (activePointers.size === 1) {
        const remaining = Array.from(activePointers.values())[0];
        prevMidpoint = { x: remaining.x, y: remaining.y };
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const wCss = Math.max(1, rect.width);
      const hCss = Math.max(1, rect.height);
      const baseScale = computeBaseScale(wCss, hCss);

      const zoomFactor = Math.exp(-e.deltaY * 0.0014);
      const oldZoom = cameraRef.current.zoom;
      const newZoom = clamp(targetZoomRef.current * zoomFactor, 0.85, 6.5);
      targetZoomRef.current = newZoom;

      // Anchor zoom around pointer position
      const sx = e.clientX - rect.left - wCss * 0.5;
      const sy = e.clientY - rect.top - hCss * 0.485;
      const worldUnderCursorX = cameraRef.current.x + sx / (baseScale * oldZoom);
      const worldUnderCursorY = cameraRef.current.y + sy / (baseScale * oldZoom);

      cameraRef.current.zoom = newZoom;
      const bound = tiling.outerRadius * 0.92;
      cameraRef.current.x = clamp(worldUnderCursorX - sx / (baseScale * newZoom), -bound, bound);
      cameraRef.current.y = clamp(worldUnderCursorY - sy / (baseScale * newZoom), -bound, bound);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    let rafId = 0;
    let lastTime = performance.now();
    let pulseClock = 0;
    let lastViewCountSync = 0;
    let lastSyncedGroup: typeof activeMatchGroupRef.current = null;

    const render = (now: number) => {
      rafId = requestAnimationFrame(render);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      if (!reducedMotionRef.current) {
        pulseClock += dt;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const wCss = Math.max(1, canvas.clientWidth);
      const hCss = Math.max(1, canvas.clientHeight);
      const wPx = Math.round(wCss * dpr);
      const hPx = Math.round(hCss * dpr);
      if (canvas.width !== wPx || canvas.height !== hPx) {
        canvas.width = wPx;
        canvas.height = hPx;
      }

      // Smooth zoom & keyboard/drag pan inertia
      const cam = cameraRef.current;
      const zoomAlpha = reducedMotionRef.current ? 1 : 1 - Math.exp(-12 * dt);
      cam.zoom += (targetZoomRef.current - cam.zoom) * zoomAlpha;

      const keys = pressedKeysRef.current;
      const keyPanSpeed = (78 / Math.max(0.5, cam.zoom)) * dt;
      const bound = tiling.outerRadius * 0.92;
      if (keys.has('ArrowLeft')) cam.x = clamp(cam.x - keyPanSpeed, -bound, bound);
      if (keys.has('ArrowRight')) cam.x = clamp(cam.x + keyPanSpeed, -bound, bound);
      if (keys.has('ArrowUp')) cam.y = clamp(cam.y - keyPanSpeed, -bound, bound);
      if (keys.has('ArrowDown')) cam.y = clamp(cam.y + keyPanSpeed, -bound, bound);

      if (activePointers.size === 0) {
        const vel = panVelRef.current;
        if (Math.hypot(vel.vx, vel.vy) > 0.05) {
          cam.x = clamp(cam.x + vel.vx * dt, -bound, bound);
          cam.y = clamp(cam.y + vel.vy * dt, -bound, bound);
          const dampFactor = Math.exp(-5.5 * dt);
          vel.vx *= dampFactor;
          vel.vy *= dampFactor;
        }
      }

      const baseScale = computeBaseScale(wCss, hCss);
      const scale = baseScale * cam.zoom;
      const centerX = wCss * 0.5;
      const centerY = hCss * 0.485;

      const halfWorldW = (wCss * 0.5) / scale + tiling.edgeLength * 2;
      const halfWorldH = (hCss * 0.5) / scale + tiling.edgeLength * 2;
      const viewMinX = cam.x - halfWorldW;
      const viewMaxX = cam.x + halfWorldW;
      const viewMinY = cam.y - halfWorldH;
      const viewMaxY = cam.y + halfWorldH;

      // Clear deep obsidian museum gallery floor
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#08090c';
      ctx.fillRect(0, 0, wCss, hCss);

      // Apply world-to-screen transform
      ctx.save();
      ctx.translate(centerX - cam.x * scale, centerY - cam.y * scale);
      ctx.scale(scale, scale);

      // Draw subtle architectural brass frame around the convex decagon
      const dec = tiling.decagonVertices;
      ctx.beginPath();
      ctx.moveTo(dec[0].x, dec[0].y);
      for (let i = 1; i < dec.length; i++) {
        ctx.lineTo(dec[i].x, dec[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = '#0b0d13';
      ctx.fill();
      ctx.lineWidth = 1.6 / scale;
      ctx.strokeStyle = 'rgba(226, 189, 118, 0.28)';
      ctx.stroke();

      const matchGroup = activeMatchGroupRef.current;
      const hiSet = highlightedRhombSetRef.current;
      const hasSelection = matchGroup !== null;
      const groutWidth = Math.max(0.55, Math.min(1.15, 0.72 * Math.sqrt(cam.zoom))) / scale;

      // Pass 1: Render 24k Gold Leaf & Brushed Graphite Marquetry Rhombs
      ctx.lineJoin = 'round';
      for (let i = 0; i < tiling.rhombs.length; i++) {
        const vis = rhombVisuals[i];
        if (
          vis.maxX < viewMinX ||
          vis.minX > viewMaxX ||
          vis.maxY < viewMinY ||
          vis.minY > viewMaxY
        ) {
          continue;
        }

        const r = tiling.rhombs[i];
        const isHi = hasSelection && hiSet.has(r.id);

        // Two-facet marquetry fill (split along symmetry diagonal A-C)
        ctx.globalAlpha = hasSelection && !isHi ? 0.34 : 1.0;

        ctx.beginPath();
        ctx.moveTo(r.A.x, r.A.y);
        ctx.lineTo(r.B1.x, r.B1.y);
        ctx.lineTo(r.C.x, r.C.y);
        ctx.closePath();
        ctx.fillStyle = isHi ? vis.fillHiHalfA : vis.fillHalfA;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(r.A.x, r.A.y);
        ctx.lineTo(r.C.x, r.C.y);
        ctx.lineTo(r.B2.x, r.B2.y);
        ctx.closePath();
        ctx.fillStyle = isHi ? vis.fillHiHalfB : vis.fillHalfB;
        ctx.fill();

        // Hair-thin dark obsidian grout border
        const q = r.vertices;
        ctx.beginPath();
        ctx.moveTo(q[0].x, q[0].y);
        ctx.lineTo(q[1].x, q[1].y);
        ctx.lineTo(q[2].x, q[2].y);
        ctx.lineTo(q[3].x, q[3].y);
        ctx.closePath();
        ctx.lineWidth = isHi ? groutWidth * 1.25 : groutWidth;
        ctx.strokeStyle = isHi ? 'rgba(255, 232, 168, 0.72)' : '#090b10';
        ctx.stroke();
      }
      ctx.globalAlpha = 1.0;

      // Pass 2: Optional Ammann Bars Quasilattice Overlay (5 Fibonacci-spaced families)
      if (showAmmannRef.current) {
        ctx.lineWidth = 1.25 / scale;
        for (let f = 0; f < 5; f++) {
          ctx.beginPath();
          ctx.strokeStyle = AMMANN_FAMILY_COLORS[f];
          for (let i = 0; i < tiling.ammannLines.length; i++) {
            const ln = tiling.ammannLines[i];
            if (ln.family !== f) continue;
            ctx.moveTo(ln.x1, ln.y1);
            ctx.lineTo(ln.x2, ln.y2);
          }
          ctx.stroke();
        }
      }

      // Pass 3: Subtle hover ring under cursor
      const hovId = hoveredVertexIdRef.current;
      if (hovId !== null && hovId !== selectedVertexIdRef.current) {
        const hv = tiling.interiorVertices[hovId];
        if (hv) {
          ctx.beginPath();
          ctx.arc(hv.x, hv.y, tiling.edgeLength * 0.36, 0, Math.PI * 2);
          ctx.lineWidth = 1.35 / scale;
          ctx.strokeStyle = 'rgba(246, 223, 173, 0.72)';
          ctx.stroke();
        }
      }

      // Pass 4: Highlight ALL rotated congruent copies of the tapped Conway vertex star
      let visibleMatches = 0;
      if (matchGroup) {
        const ringRadius = tiling.edgeLength * 0.44;
        const pulse = 1 + 0.06 * Math.sin(pulseClock * 3.1);
        const matches = matchGroup.matches;

        for (let i = 0; i < matches.length; i++) {
          const star = matches[i];
          const isInViewport =
            star.x >= cam.x - (wCss * 0.5) / scale &&
            star.x <= cam.x + (wCss * 0.5) / scale &&
            star.y >= cam.y - (hCss * 0.5) / scale &&
            star.y <= cam.y + (hCss * 0.5) / scale;
          if (isInViewport) visibleMatches++;

          if (
            star.x < viewMinX ||
            star.x > viewMaxX ||
            star.y < viewMinY ||
            star.y > viewMaxY
          ) {
            continue;
          }

          const isPrimary = star.id === matchGroup.target.id;

          // Warm golden ambient halo disc
          ctx.beginPath();
          ctx.arc(star.x, star.y, ringRadius * (isPrimary ? 1.55 * pulse : 1.25), 0, Math.PI * 2);
          ctx.fillStyle = isPrimary
            ? 'rgba(248, 214, 130, 0.26)'
            : 'rgba(226, 189, 118, 0.16)';
          ctx.fill();

          // Precision compass halo ring
          ctx.beginPath();
          ctx.arc(star.x, star.y, ringRadius, 0, Math.PI * 2);
          ctx.lineWidth = (isPrimary ? 1.9 : 1.3) / scale;
          ctx.strokeStyle = isPrimary ? '#fff0c2' : 'rgba(246, 218, 150, 0.92)';
          ctx.stroke();

          if (isPrimary) {
            ctx.beginPath();
            ctx.arc(star.x, star.y, ringRadius * 1.32 * pulse, 0, Math.PI * 2);
            ctx.lineWidth = 1.1 / scale;
            ctx.strokeStyle = 'rgba(246, 218, 150, 0.55)';
            ctx.stroke();
          }

          // Radial orientation tick mark(s) showing rotated canonical angle theta!
          if (star.symmetryFold === 5) {
            for (let k = 0; k < 5; k++) {
              const ang = star.theta + (k * Math.PI * 2) / 5;
              const rIn = ringRadius * (k === 0 ? 0.55 : 0.78);
              const rOut = ringRadius * (k === 0 ? 1.38 : 1.16);
              ctx.beginPath();
              ctx.moveTo(star.x + Math.cos(ang) * rIn, star.y + Math.sin(ang) * rIn);
              ctx.lineTo(star.x + Math.cos(ang) * rOut, star.y + Math.sin(ang) * rOut);
              ctx.lineWidth = (k === 0 ? 1.8 : 1.05) / scale;
              ctx.strokeStyle = k === 0 ? '#fff2c6' : 'rgba(242, 208, 136, 0.72)';
              ctx.stroke();
            }
          } else {
            const cs = Math.cos(star.theta);
            const sn = Math.sin(star.theta);
            ctx.beginPath();
            ctx.moveTo(star.x + cs * ringRadius * 0.32, star.y + sn * ringRadius * 0.32);
            ctx.lineTo(star.x + cs * ringRadius * 1.46, star.y + sn * ringRadius * 1.46);
            ctx.lineWidth = 1.85 / scale;
            ctx.strokeStyle = '#fff2c6';
            ctx.stroke();
          }

          // Center jewel pin
          ctx.beginPath();
          ctx.arc(star.x, star.y, (isPrimary ? 2.8 : 2.0) / scale, 0, Math.PI * 2);
          ctx.fillStyle = '#fff3cc';
          ctx.fill();
        }
      }

      ctx.restore();

      if (matchGroup !== lastSyncedGroup || now - lastViewCountSync > 110) {
        lastSyncedGroup = matchGroup;
        lastViewCountSync = now;
        setInViewMatchCount((prev) => (prev === visibleMatches ? prev : visibleMatches));
      }
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [onInteractionChange, rhombVisuals, tiling]);

  const selectedAngleDeg = activeMatchGroup
    ? Math.round((activeMatchGroup.target.theta * 180) / Math.PI)
    : 0;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <canvas
        ref={canvasRef}
        className="exhibit-canvas"
        style={{ cursor: 'grab' }}
        aria-label="Interactive aperiodic Penrose P3 gold and graphite marquetry floor"
      />

      {/* Quiet Museum Readout Plaque */}
      <div
        className="museum-plate"
        aria-live="polite"
        style={{
          position: 'fixed',
          left: 'max(16px, env(safe-area-inset-left))',
          bottom: 'max(92px, calc(env(safe-area-inset-bottom) + 84px))',
          zIndex: 22,
          padding: '9px 14px',
          borderRadius: '14px',
          pointerEvents: 'none',
          display: 'flex',
          flexDirection: 'column',
          gap: '3px',
          maxWidth: 'calc(100vw - 32px)',
        }}
      >
        {activeMatchGroup ? (
          <>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '11.5px',
                letterSpacing: '0.05em',
                color: 'var(--accent-gold)',
              }}
            >
              Conway {activeMatchGroup.target.motifLabel} Motif · {inViewMatchCount} rotated{' '}
              {inViewMatchCount === 1 ? 'copy' : 'copies'} in view
            </div>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '11px',
                color: 'var(--text-secondary)',
              }}
            >
              {activeMatchGroup.matches.length} across patch ·{' '}
              {activeMatchGroup.distinctOrientations} crystal orientations · θ = {selectedAngleDeg}°
            </div>
          </>
        ) : (
          <>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '11px',
                letterSpacing: '0.06em',
                color: 'var(--accent-gold)',
              }}
            >
              {tiling.rhombs.length.toLocaleString()} P3 Rhombs · Thick / Thin ={' '}
              {tiling.thickToThinRatio.toFixed(3)}
            </div>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '11px',
                color: 'var(--text-secondary)',
              }}
            >
              Golden Limit φ = {GOLDEN_RATIO.toFixed(3)} · Tap any vertex starburst
            </div>
          </>
        )}
      </div>

      <ExhibitHUD
        firstActionHint={
          activeMatchGroup
            ? 'Notice the radial tick marks: identical local stars recur at rotated angles without a repeating grid'
            : 'Tap any starburst vertex on the floor to illuminate every rotated copy of that local motif'
        }
        paused={paused}
        onTogglePause={onTogglePause}
        onReset={handleReset}
        onOpenInfo={onOpenInfo}
        showPause={false}
        primaryControls={
          <>
            <button
              type="button"
              className={`hud-btn${showAmmann ? ' is-active' : ' is-primary'}`}
              aria-pressed={showAmmann}
              onClick={() => setShowAmmann((v) => !v)}
              title="Reveal hidden Fibonacci Ammann quasilattice bars (A)"
            >
              <Grid3x3 size={14} />
              <span>Ammann Bars</span>
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={() => stepZoom(1 / 1.28)}
              aria-label="Zoom out"
              title="Zoom out (-)"
            >
              <ZoomOut size={14} />
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={() => stepZoom(1.28)}
              aria-label="Zoom in"
              title="Zoom in (+)"
            >
              <ZoomIn size={14} />
            </button>
          </>
        }
        secondaryControls={
          <div className="hud-select-row" role="group" aria-label="Conway vertex star presets">
            <Sparkles
              size={12}
              style={{ marginLeft: 7, marginRight: 2, color: 'var(--accent-gold)', opacity: 0.85 }}
              aria-hidden="true"
            />
            {MOTIF_PRESETS.map((preset) => {
              const isSelected = activeMatchGroup?.target.signature === preset.signature;
              return (
                <button
                  key={preset.signature}
                  type="button"
                  className={`hud-chip${isSelected ? ' is-active' : ''}`}
                  onClick={() => selectPresetMotif(preset.signature)}
                >
                  {preset.label}
                </button>
              );
            })}
            {activeMatchGroup && (
              <button
                type="button"
                className="hud-chip"
                onClick={() => setSelectedVertexId(null)}
                aria-label="Clear vertex highlight"
                title="Clear highlight (C)"
              >
                <X size={12} style={{ verticalAlign: 'middle' }} />
              </button>
            )}
          </div>
        }
      />
    </div>
  );
}
