import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, Layers, Sparkles } from 'lucide-react';
import { ExhibitHUD } from '../../components/ExhibitHUD';
import { c, clamp, damp, type Complex } from '../../engine/math';
import type { ExhibitProps } from '../types';
import {
  KLEINIAN_PRESETS,
  KleinianDFSWeaver,
  computeConstructionCircles,
  getKleinianPreset,
  toneMapSilverpoint,
  type KleinianGroupSpec,
  type KleinianPresetId,
  type MirrorCircle,
} from './kleinianMath';

interface ViewTransform {
  center: Complex;
  radius: number;
}

function worldToScreen(
  wx: number,
  wy: number,
  view: ViewTransform,
  width: number,
  height: number
): [number, number] {
  const minDim = Math.min(width, height);
  const scale = (minDim * 0.44) / view.radius;
  const sx = width * 0.5 + (wx - view.center.re) * scale;
  const sy = height * 0.5 - (wy - view.center.im) * scale;
  return [sx, sy];
}

function worldRadiusToScreen(r: number, view: ViewTransform, width: number, height: number): number {
  const minDim = Math.min(width, height);
  return (r * minDim * 0.44) / view.radius;
}

function buildIndigoBackdrop(width: number, height: number): HTMLCanvasElement {
  const bg = document.createElement('canvas');
  bg.width = width;
  bg.height = height;
  const ctx = bg.getContext('2d');
  if (!ctx) return bg;

  const cx = width * 0.5;
  const cy = height * 0.48;
  const maxR = Math.hypot(width, height) * 0.62;

  const grad = ctx.createRadialGradient(cx, cy, maxR * 0.04, cx, cy, maxR);
  grad.addColorStop(0, '#0e172e');
  grad.addColorStop(0.46, '#080e1d');
  grad.addColorStop(0.82, '#050812');
  grad.addColorStop(1, '#03050a');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle archival indigo-vellum micro-grain to eliminate gradient banding
  const tileSize = 128;
  const grainTile = document.createElement('canvas');
  grainTile.width = tileSize;
  grainTile.height = tileSize;
  const gCtx = grainTile.getContext('2d');
  if (gCtx) {
    const img = gCtx.createImageData(tileSize, tileSize);
    const data = img.data;
    let seed = 1337;
    for (let i = 0; i < data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const v = (seed >>> 24) & 0xff;
      data[i] = 195;
      data[i + 1] = 212;
      data[i + 2] = 245;
      data[i + 3] = v < 128 ? 0 : Math.min(8, (v - 128) >> 4);
    }
    gCtx.putImageData(img, 0, 0);
    const pattern = ctx.createPattern(grainTile, 'repeat');
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
    }
  }

  return bg;
}

export default function KleinianExhibit({
  reducedMotion,
  paused,
  onTogglePause,
  resetToken,
  onOpenInfo,
  onInteractionChange,
}: ExhibitProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [presetId, setPresetId] = useState<KleinianPresetId>('grandmas-spiral');
  const [round, setRound] = useState<number>(1);
  const [showMirrors, setShowMirrors] = useState<boolean>(true);
  const [isHoldingDeepen, setIsHoldingDeepen] = useState<boolean>(false);
  const [strandCount, setStrandCount] = useState<number>(0);
  const [activePass, setActivePass] = useState<number>(0);
  const [isFinished, setIsFinished] = useState<boolean>(false);

  const spec = useMemo<KleinianGroupSpec>(() => getKleinianPreset(presetId), [presetId]);
  const circles = useMemo<MirrorCircle[]>(
    () => computeConstructionCircles(spec, round),
    [spec, round]
  );

  const viewRef = useRef<ViewTransform>({
    center: spec.viewCenter,
    radius: spec.viewRadius,
  });

  const weaverRef = useRef<KleinianDFSWeaver | null>(null);
  const accumCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const accumViewRef = useRef<ViewTransform>({
    center: spec.viewCenter,
    radius: spec.viewRadius,
  });
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const pointerHoldRef = useRef<boolean>(false);
  const keyHoldRef = useRef<boolean>(false);
  const pausedRef = useRef<boolean>(paused);
  const reducedMotionRef = useRef<boolean>(reducedMotion);
  const circlesRef = useRef<MirrorCircle[]>(circles);
  const roundRef = useRef<number>(round);
  const showMirrorsRef = useRef<boolean>(showMirrors);
  const specRef = useRef<KleinianGroupSpec>(spec);

  const needsRedrawRef = useRef<boolean>(true);
  const circleOpacityRef = useRef<number>(1.0);
  const shimmerTimeRef = useRef<number>(0);

  // Drag-to-pan & wheel-zoom refs
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startCenter: Complex;
    moved: boolean;
  } | null>(null);
  const zoomDebounceRef = useRef<number | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    circlesRef.current = circles;
    roundRef.current = round;
    needsRedrawRef.current = true;
  }, [circles, round]);

  useEffect(() => {
    showMirrorsRef.current = showMirrors;
    needsRedrawRef.current = true;
  }, [showMirrors]);

  useEffect(() => {
    specRef.current = spec;
  }, [spec]);

  const syncHoldingState = useCallback(() => {
    const active = pointerHoldRef.current || keyHoldRef.current;
    setIsHoldingDeepen(active);
  }, []);

  const drawBatchOntoAccum = useCallback(
    (segments: Float32Array, passIndex: number, dpr: number) => {
      const accum = accumCanvasRef.current;
      if (!accum || segments.length < 4) return;
      const ctx = accum.getContext('2d');
      if (!ctx) return;

      const w = accum.width;
      const h = accum.height;
      const view = accumViewRef.current;

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.lineCap = 'round';

      // Logarithmic / filmic tone-mapped exposure weights per refinement depth pass
      const baseDensity = passIndex === 0 ? 1.15 : Math.max(0.32, 0.92 - passIndex * 0.17);
      const coreAlpha = clamp(toneMapSilverpoint(baseDensity, 0.95) * 0.72, 0.075, 0.27);
      const haloAlpha = clamp(coreAlpha * 0.24, 0.018, 0.06);

      const haloWidth = Math.max(0.85, (1.85 - passIndex * 0.24) * dpr);
      const coreWidth = Math.max(0.42, (0.76 - passIndex * 0.08) * dpr);

      // Build batched path once and stroke soft sapphire frost halo + razor-sharp silverpoint core
      ctx.beginPath();
      for (let i = 0; i < segments.length; i += 4) {
        const [x1, y1] = worldToScreen(segments[i], segments[i + 1], view, w, h);
        const [x2, y2] = worldToScreen(segments[i + 2], segments[i + 3], view, w, h);
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }

      ctx.strokeStyle = `rgba(116, 172, 248, ${haloAlpha.toFixed(4)})`;
      ctx.lineWidth = haloWidth;
      ctx.stroke();

      ctx.strokeStyle = `rgba(236, 243, 255, ${coreAlpha.toFixed(4)})`;
      ctx.lineWidth = coreWidth;
      ctx.stroke();

      ctx.restore();
    },
    []
  );

  const rebuildAccumulation = useCallback(
    (targetSpec: KleinianGroupSpec, targetView: ViewTransform) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round((canvas.clientWidth || window.innerWidth) * dpr));
      const h = Math.max(1, Math.round((canvas.clientHeight || window.innerHeight) * dpr));

      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      if (!bgCanvasRef.current || bgCanvasRef.current.width !== w || bgCanvasRef.current.height !== h) {
        bgCanvasRef.current = buildIndigoBackdrop(w, h);
      }

      let accum = accumCanvasRef.current;
      if (!accum) {
        accum = document.createElement('canvas');
        accumCanvasRef.current = accum;
      }
      if (accum.width !== w || accum.height !== h) {
        accum.width = w;
        accum.height = h;
      }

      const aCtx = accum.getContext('2d');
      if (aCtx) {
        aCtx.globalCompositeOperation = 'source-over';
        aCtx.fillStyle = '#000000';
        aCtx.fillRect(0, 0, w, h);
      }

      accumViewRef.current = {
        center: c(targetView.center.re, targetView.center.im),
        radius: targetView.radius,
      };

      const weaver = new KleinianDFSWeaver(targetSpec, targetView.center, targetView.radius);
      const starter = weaver.runStarterTrace();
      drawBatchOntoAccum(starter.segments, 0, dpr);

      weaverRef.current = weaver;
      setStrandCount(weaver.totalStrands);
      setActivePass(weaver.currentPassIndex);
      setIsFinished(weaver.finishedAllStages);
      needsRedrawRef.current = true;
    },
    [drawBatchOntoAccum]
  );

  const applyPreset = useCallback(
    (nextId: KleinianPresetId, nextRound = 1) => {
      const nextSpec = getKleinianPreset(nextId);
      const nextView: ViewTransform = {
        center: c(nextSpec.viewCenter.re, nextSpec.viewCenter.im),
        radius: nextSpec.viewRadius,
      };
      viewRef.current = nextView;
      setPresetId(nextId);
      setRound(nextRound);
      setShowMirrors(true);
      rebuildAccumulation(nextSpec, nextView);
    },
    [rebuildAccumulation]
  );

  const handleReset = useCallback(() => {
    const currSpec = specRef.current;
    const defaultView: ViewTransform = {
      center: c(currSpec.viewCenter.re, currSpec.viewCenter.im),
      radius: currSpec.viewRadius,
    };
    viewRef.current = defaultView;
    setRound(1);
    setShowMirrors(true);
    rebuildAccumulation(currSpec, defaultView);
  }, [rebuildAccumulation]);

  useEffect(() => {
    if (resetToken === 0) return;
    handleReset();
  }, [resetToken, handleReset]);

  const handleStepRound = useCallback(() => {
    setShowMirrors(true);
    setRound((prev) => (prev + 1) % 6);
  }, []);

  // Keyboard shortcuts: Enter (hold) to deepen, Left/Right arrows step mirror rounds
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Enter') {
        // Allow Enter to hold-deepen unless another button unrelated to deepening is focused
        const isOtherButton =
          target?.tagName === 'BUTTON' && !target.hasAttribute('data-deepen-btn');
        if (!isOtherButton) {
          e.preventDefault();
          if (!keyHoldRef.current) {
            keyHoldRef.current = true;
            syncHoldingState();
          }
        }
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        setShowMirrors(true);
        setRound((r) => (r + 1) % 6);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        setShowMirrors(true);
        setRound((r) => (r + 5) % 6);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && keyHoldRef.current) {
        keyHoldRef.current = false;
        syncHoldingState();
      }
    };

    const onBlur = () => {
      if (pointerHoldRef.current || keyHoldRef.current) {
        pointerHoldRef.current = false;
        keyHoldRef.current = false;
        syncHoldingState();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [syncHoldingState]);

  // Main render & progressive DFS animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    rebuildAccumulation(specRef.current, viewRef.current);

    const onResize = () => {
      rebuildAccumulation(specRef.current, viewRef.current);
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(canvas);

    let rafId = 0;
    let lastTime = performance.now();

    const compositeFrame = (shimmerPhase: number, mirrorOpacity: number) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      // 1. Indigo vellum backdrop
      if (bgCanvasRef.current) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(bgCanvasRef.current, 0, 0);
      } else {
        ctx.fillStyle = '#060a14';
        ctx.fillRect(0, 0, w, h);
      }

      // 2. Composite offscreen silverpoint frost accumulation canvas
      // Supports smooth live pan/zoom transform before rebuild completes
      const accum = accumCanvasRef.current;
      const liveView = viewRef.current;
      const bakedView = accumViewRef.current;
      if (accum) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        const scaleRatio = bakedView.radius / liveView.radius;
        const minDim = Math.min(w, h);
        const liveScale = (minDim * 0.44) / liveView.radius;
        const dx = (bakedView.center.re - liveView.center.re) * liveScale;
        const dy = -(bakedView.center.im - liveView.center.im) * liveScale;

        if (Math.abs(scaleRatio - 1) < 1e-4 && Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
          ctx.drawImage(accum, 0, 0);
        } else {
          const drawW = w * scaleRatio;
          const drawH = h * scaleRatio;
          const drawX = (w - drawW) * 0.5 + dx;
          const drawY = (h - drawH) * 0.5 + dy;
          ctx.drawImage(accum, drawX, drawY, drawW, drawH);
        }
        ctx.restore();
      }

      // 3. Luminous silver-cyan & antique-gold construction mirror compass circles
      if (showMirrorsRef.current && mirrorOpacity > 0.01) {
        const list = circlesRef.current;
        const activeMaxRound = roundRef.current;

        ctx.save();
        ctx.globalCompositeOperation = 'source-over';

        // Group circles by round so we batch strokes cleanly and cheaply
        for (let rIdx = 0; rIdx <= activeMaxRound; rIdx++) {
          const isPrimary = rIdx === 0;
          const isNewestRound = rIdx === activeMaxRound;
          const shimmerBoost = isNewestRound ? 0.08 * Math.sin(shimmerPhase * 1.8) : 0;

          if (isPrimary) {
            // Subtle inner glass fill on the 4 primary Round-0 mirrors
            ctx.beginPath();
            for (const item of list) {
              if (item.round !== 0) continue;
              const [cx, cy] = worldToScreen(item.center.re, item.center.im, liveView, w, h);
              const sr = worldRadiusToScreen(item.r, liveView, w, h);
              if (sr < 0.8 || sr > Math.max(w, h) * 3) continue;
              ctx.moveTo(cx + sr, cy);
              ctx.arc(cx, cy, sr, 0, Math.PI * 2);
            }
            ctx.fillStyle = `rgba(130, 178, 240, ${(0.022 * mirrorOpacity).toFixed(4)})`;
            ctx.fill();
          }

          ctx.beginPath();
          for (const item of list) {
            if (item.round !== rIdx) continue;
            const [cx, cy] = worldToScreen(item.center.re, item.center.im, liveView, w, h);
            const sr = worldRadiusToScreen(item.r, liveView, w, h);
            if (sr < 0.45 || sr > Math.max(w, h) * 3.5) continue;
            ctx.moveTo(cx + sr, cy);
            ctx.arc(cx, cy, sr, 0, Math.PI * 2);
          }

          const baseAlpha = isPrimary
            ? 0.48
            : Math.max(0.14, 0.42 - rIdx * 0.055) + shimmerBoost;
          const alpha = clamp(baseAlpha * mirrorOpacity, 0, 0.85);

          if (isPrimary) {
            ctx.strokeStyle = `rgba(226, 198, 138, ${alpha.toFixed(4)})`;
            ctx.lineWidth = 1.25 * dpr;
          } else {
            ctx.strokeStyle = `rgba(154, 208, 252, ${alpha.toFixed(4)})`;
            ctx.lineWidth = Math.max(0.55, 1.05 - rIdx * 0.11) * dpr;
          }
          ctx.stroke();

          // Tiny compass center crosshairs for Round-0 primary mirrors
          if (isPrimary) {
            const tick = 3.2 * dpr;
            ctx.beginPath();
            for (const item of list) {
              if (item.round !== 0) continue;
              const [cx, cy] = worldToScreen(item.center.re, item.center.im, liveView, w, h);
              ctx.moveTo(cx - tick, cy);
              ctx.lineTo(cx + tick, cy);
              ctx.moveTo(cx, cy - tick);
              ctx.lineTo(cx, cy + tick);
            }
            ctx.strokeStyle = `rgba(226, 189, 118, ${(0.34 * mirrorOpacity).toFixed(4)})`;
            ctx.lineWidth = 0.85 * dpr;
            ctx.stroke();
          }
        }

        ctx.restore();
      }
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const holding = pointerHoldRef.current || keyHoldRef.current;
      const weaver = weaverRef.current;

      // Smoothly dim mirror overlay while holding Deepen so fine frost lace shines clearly
      const targetOpacity = holding ? 0.32 : 1.0;
      const prevOpacity = circleOpacityRef.current;
      circleOpacityRef.current = damp(prevOpacity, targetOpacity, 7.5, dt);
      if (Math.abs(circleOpacityRef.current - prevOpacity) > 0.002) {
        needsRedrawRef.current = true;
      }

      if (!pausedRef.current && !reducedMotionRef.current) {
        shimmerTimeRef.current += dt;
        if (showMirrorsRef.current) {
          needsRedrawRef.current = true;
        }
      }

      if (weaver && !weaver.finishedAllStages) {
        if (holding) {
          // High-speed progressive DFS deepening while held (~1,600 strands/frame)
          const chunk = weaver.stepChunk(2600, 1750);
          if (chunk.count > 0) {
            drawBatchOntoAccum(chunk.segments, chunk.passIndex, dpr);
            setStrandCount(weaver.totalStrands);
            setActivePass(weaver.currentPassIndex);
            needsRedrawRef.current = true;
          }
          if (weaver.finishedAllStages) {
            setIsFinished(true);
          }
        } else if (
          !pausedRef.current &&
          !reducedMotionRef.current &&
          weaver.totalStrands < 5200 &&
          dragStateRef.current === null
        ) {
          // Gentle ambient frost pulse when active and unpaused
          const chunk = weaver.stepChunk(65, 36);
          if (chunk.count > 0) {
            drawBatchOntoAccum(chunk.segments, chunk.passIndex, dpr);
            setStrandCount(weaver.totalStrands);
            setActivePass(weaver.currentPassIndex);
            needsRedrawRef.current = true;
          }
        }
      }

      if (needsRedrawRef.current) {
        needsRedrawRef.current = false;
        compositeFrame(shimmerTimeRef.current, circleOpacityRef.current);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      if (zoomDebounceRef.current !== null) {
        window.clearTimeout(zoomDebounceRef.current);
      }
    };
  }, [drawBatchOntoAccum, rebuildAccumulation]);

  // Direct canvas pan & wheel-zoom handlers so visitors can inspect sub-spirals and deepen locally
  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStateRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startCenter: c(viewRef.current.center.re, viewRef.current.center.im),
        moved: false,
      };
      onInteractionChange?.(true);
    },
    [onInteractionChange]
  );

  const handleCanvasPointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = dragStateRef.current;
    const canvas = canvasRef.current;
    if (!st || st.pointerId !== e.pointerId || !canvas) return;

    const dxCss = e.clientX - st.startX;
    const dyCss = e.clientY - st.startY;
    if (!st.moved && Math.hypot(dxCss, dyCss) < 3) return;
    st.moved = true;

    const rect = canvas.getBoundingClientRect();
    const minDim = Math.max(1, Math.min(rect.width, rect.height));
    const worldPerPx = viewRef.current.radius / (minDim * 0.44);

    viewRef.current = {
      center: c(st.startCenter.re - dxCss * worldPerPx, st.startCenter.im + dyCss * worldPerPx),
      radius: viewRef.current.radius,
    };
    needsRedrawRef.current = true;
  }, []);

  const handleCanvasPointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const st = dragStateRef.current;
      if (!st || st.pointerId !== e.pointerId) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      const didMove = st.moved;
      dragStateRef.current = null;
      onInteractionChange?.(false);

      if (didMove) {
        rebuildAccumulation(specRef.current, viewRef.current);
      }
    },
    [onInteractionChange, rebuildAccumulation]
  );

  const handleCanvasWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const zoomFactor = Math.exp(clamp(e.deltaY, -120, 120) * 0.0014);
      const prevView = viewRef.current;
      const nextRadius = clamp(prevView.radius * zoomFactor, 0.04, 8.5);

      const minDim = Math.min(rect.width, rect.height);
      const px = e.clientX - rect.left - rect.width * 0.5;
      const py = -(e.clientY - rect.top - rect.height * 0.5);

      const worldX = prevView.center.re + (px * prevView.radius) / (minDim * 0.44);
      const worldY = prevView.center.im + (py * prevView.radius) / (minDim * 0.44);

      const nextCenter = c(
        worldX - (px * nextRadius) / (minDim * 0.44),
        worldY - (py * nextRadius) / (minDim * 0.44)
      );

      viewRef.current = { center: nextCenter, radius: nextRadius };
      needsRedrawRef.current = true;

      if (zoomDebounceRef.current !== null) {
        window.clearTimeout(zoomDebounceRef.current);
      }
      zoomDebounceRef.current = window.setTimeout(() => {
        rebuildAccumulation(specRef.current, viewRef.current);
      }, 150);
    },
    [rebuildAccumulation]
  );

  const startHoldDeepen = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      pointerHoldRef.current = true;
      syncHoldingState();
    },
    [syncHoldingState]
  );

  const stopHoldDeepen = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (pointerHoldRef.current) {
        pointerHoldRef.current = false;
        syncHoldingState();
      }
    },
    [syncHoldingState]
  );

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <canvas
        ref={canvasRef}
        className="exhibit-canvas"
        style={{ cursor: 'grab' }}
        aria-label="Interactive Kleinian group mirror reflections and silverpoint limit set"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        onWheel={handleCanvasWheel}
      />

      {/* Quiet Museum Telemetry Plaque */}
      <div
        className="museum-plate"
        aria-live="polite"
        style={{
          position: 'fixed',
          left: 'max(16px, env(safe-area-inset-left))',
          top: 'max(64px, calc(env(safe-area-inset-top) + 56px))',
          zIndex: 22,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '6px 13px',
          borderRadius: 'var(--radius-pill)',
          fontSize: 12,
          color: 'var(--text-secondary)',
          pointerEvents: 'none',
        }}
      >
        <span>
          Mirrors{' '}
          <strong style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-primary)' }}>
            R{round}/5
          </strong>{' '}
          <span style={{ color: 'var(--text-muted)' }}>({circles.length})</span>
        </span>
        <span
          aria-hidden="true"
          style={{ width: 1, height: 13, background: 'var(--border-hairline)' }}
        />
        <span>
          Frost{' '}
          <strong style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-gold)' }}>
            {strandCount.toLocaleString()}
          </strong>{' '}
          strands
          {isHoldingDeepen && !isFinished ? ` · Pass ${Math.min(activePass + 1, 5)}` : ''}
        </span>
      </div>

      <ExhibitHUD
        firstActionHint="Step through mirror rounds, then hold Deepen to weave the limit set"
        paused={paused}
        onTogglePause={onTogglePause}
        onReset={handleReset}
        onOpenInfo={onOpenInfo}
        primaryControls={
          <>
            <button
              type="button"
              className="hud-btn"
              onClick={handleStepRound}
              title="Step reflection depth 0 -> 5 (Left / Right arrows)"
            >
              <Layers size={14} />
              <span>+1 Round ({round}/5)</span>
            </button>

            <button
              type="button"
              data-deepen-btn="true"
              className={`hud-btn ${isHoldingDeepen ? 'is-active' : 'is-primary'}`}
              disabled={isFinished}
              onPointerDown={startHoldDeepen}
              onPointerUp={stopHoldDeepen}
              onPointerCancel={stopHoldDeepen}
              title="Press and hold (or hold Enter) to weave deeper fractal frost strands"
            >
              <Sparkles size={14} />
              <span>
                {isFinished
                  ? `Complete (${strandCount.toLocaleString()})`
                  : isHoldingDeepen
                    ? `Weaving... (${strandCount.toLocaleString()})`
                    : 'Hold to Deepen'}
              </span>
            </button>

            <button
              type="button"
              className={`hud-btn${!showMirrors ? ' is-active' : ''}`}
              onClick={() => setShowMirrors((v) => !v)}
              aria-label={showMirrors ? 'Hide mirror circles' : 'Show mirror circles'}
              title={showMirrors ? 'Hide construction mirrors to inspect pure limit set' : 'Show construction mirrors'}
            >
              {showMirrors ? <Eye size={14} /> : <EyeOff size={14} />}
              <span>{showMirrors ? 'Mirrors' : 'Frost Only'}</span>
            </button>
          </>
        }
        secondaryControls={
          <div className="hud-select-row" role="group" aria-label="Kleinian group presets">
            {KLEINIAN_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`hud-chip${presetId === p.id ? ' is-active' : ''}`}
                onClick={() => applyPreset(p.id, 1)}
                title={p.subtitle}
              >
                {p.label}
              </button>
            ))}
          </div>
        }
      />
    </div>
  );
}
