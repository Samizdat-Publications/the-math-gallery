import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Crosshair, Pause, Play, StepForward } from 'lucide-react';
import { ExhibitHUD } from '../../components/ExhibitHUD';
import { cAbs, cSub, clamp, lerp, type Complex } from '../../engine/math';
import { WebGL2FullscreenPass } from '../../engine/webgl2';
import type { ExhibitProps } from '../types';
import {
  DEFAULT_VIEW_CENTER,
  DEFAULT_VIEW_SCALE,
  ROOT_BASIN_COLORS,
  ROOT_LABELS,
  buildNewtonRootPreset,
  complexToScreen,
  computeNewtonOrbit,
  dropPairAroundPoint,
  findBoundaryPair,
  screenToComplex,
  type CubicRoots,
  type NewtonOrbit,
  type NewtonRootPresetId,
  type ViewportTransform,
} from './newtonMath';
import { NEWTON_FRAGMENT_SHADER } from './newtonShader';

type DragState =
  | {
      kind: 'root';
      index: 0 | 1 | 2;
      pointerId: number;
      offset: Complex;
    }
  | {
      kind: 'pin';
      pin: 'A' | 'B';
      pointerId: number;
      offset: Complex;
    }
  | {
      kind: 'plane-tap';
      pointerId: number;
      startX: number;
      startY: number;
    };

const PIN_A_COLOR = '#7ce8ff';
const PIN_B_COLOR = '#ffd29d';

function buildPartialPolyline(
  points: Complex[],
  progress: number,
  view: ViewportTransform
): {
  fullPath: string;
  activePath: string;
  visibleDots: Array<{ x: number; y: number; step: number }>;
  head: { x: number; y: number };
} {
  const screenPts = points.map((pt) => complexToScreen(pt, view));
  if (screenPts.length === 0) {
    return { fullPath: '', activePath: '', visibleDots: [], head: { x: 0, y: 0 } };
  }

  const fullPath = screenPts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
    .join(' ');

  const clamped = clamp(progress, 0, Math.max(0, screenPts.length - 1));
  const wholeIdx = Math.floor(clamped);
  const frac = clamped - wholeIdx;

  const activeSegments: string[] = [];
  const visibleDots: Array<{ x: number; y: number; step: number }> = [];

  for (let i = 0; i <= wholeIdx && i < screenPts.length; i++) {
    const p = screenPts[i];
    activeSegments.push(`${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)},${p.y.toFixed(2)}`);
    if (i > 0) {
      visibleDots.push({ x: p.x, y: p.y, step: i });
    }
  }

  let head = screenPts[Math.min(wholeIdx, screenPts.length - 1)];
  if (wholeIdx < screenPts.length - 1 && frac > 0.001) {
    // Smooth ease-out within each discrete Newton jump
    const eased = 1 - Math.pow(1 - frac, 2.4);
    const nextPt = screenPts[wholeIdx + 1];
    head = {
      x: lerp(head.x, nextPt.x, eased),
      y: lerp(head.y, nextPt.y, eased),
    };
    activeSegments.push(`L${head.x.toFixed(2)},${head.y.toFixed(2)}`);
  }

  return {
    fullPath,
    activePath: activeSegments.join(' '),
    visibleDots,
    head,
  };
}

export default function NewtonExhibit({
  reducedMotion,
  paused,
  onTogglePause,
  resetToken,
  onOpenInfo,
  onInteractionChange,
}: ExhibitProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const passRef = useRef<WebGL2FullscreenPass | null>(null);

  const [glError, setGlError] = useState<string | null>(null);
  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1200,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  });

  const [preset, setPreset] = useState<NewtonRootPresetId>('equilateral');
  const [roots, setRoots] = useState<CubicRoots>(() => buildNewtonRootPreset('equilateral'));
  const [pins, setPins] = useState<{ pinA: Complex; pinB: Complex }>(() => {
    const initialRoots = buildNewtonRootPreset('equilateral');
    const pair = findBoundaryPair(initialRoots, 0.008);
    return { pinA: pair.pinA, pinB: pair.pinB };
  });

  // Track orbit reveal progress; followMax=true keeps full trajectory visible during live dragging
  const [stepProgress, setStepProgress] = useState<number>(() => (reducedMotion ? 64 : 0));
  const [followMax, setFollowMax] = useState<boolean>(() => reducedMotion);
  const [dropPulseKey, setDropPulseKey] = useState<number>(0);

  const dragRef = useRef<DragState | null>(null);
  const rootsRef = useRef<CubicRoots>(roots);
  rootsRef.current = roots;

  const pausedRef = useRef<boolean>(paused);
  pausedRef.current = paused;
  const reducedMotionRef = useRef<boolean>(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  const viewTransform: ViewportTransform = useMemo(
    () => ({
      width: Math.max(1, viewport.width),
      height: Math.max(1, viewport.height),
      center: DEFAULT_VIEW_CENTER,
      scale: DEFAULT_VIEW_SCALE,
    }),
    [viewport.width, viewport.height]
  );

  const orbitA: NewtonOrbit = useMemo(
    () => computeNewtonOrbit(pins.pinA, roots, 64),
    [pins.pinA, roots]
  );
  const orbitB: NewtonOrbit = useMemo(
    () => computeNewtonOrbit(pins.pinB, roots, 64),
    [pins.pinB, roots]
  );

  const maxOrbitSteps = useMemo(
    () => Math.max(1, orbitA.points.length - 1, orbitB.points.length - 1),
    [orbitA.points.length, orbitB.points.length]
  );
  const maxOrbitStepsRef = useRef<number>(maxOrbitSteps);
  maxOrbitStepsRef.current = maxOrbitSteps;

  const effectiveProgress = followMax ? maxOrbitSteps : clamp(stepProgress, 0, maxOrbitSteps);

  const resetToPreset = useCallback(
    (nextPreset: NewtonRootPresetId) => {
      const nextRoots = buildNewtonRootPreset(nextPreset);
      const pair = findBoundaryPair(nextRoots, 0.008);
      setPreset(nextPreset);
      setRoots(nextRoots);
      setPins({ pinA: pair.pinA, pinB: pair.pinB });
      setDropPulseKey((k) => k + 1);
      if (pausedRef.current || reducedMotionRef.current) {
        setFollowMax(true);
        setStepProgress(64);
      } else {
        setFollowMax(false);
        setStepProgress(0);
      }
    },
    []
  );

  // Respond to global Reset shortcut (R)
  useEffect(() => {
    if (resetToken === 0) return;
    resetToPreset('equilateral');
  }, [resetToken, resetToPreset]);

  // Drop fresh boundary pair for the current (possibly custom-dragged) roots
  const handleNearbyBoundaryPair = useCallback(() => {
    const pair = findBoundaryPair(rootsRef.current, 0.008);
    setPins({ pinA: pair.pinA, pinB: pair.pinB });
    setDropPulseKey((k) => k + 1);
    if (pausedRef.current || reducedMotionRef.current) {
      setFollowMax(true);
      setStepProgress(64);
    } else {
      setFollowMax(false);
      setStepProgress(0);
    }
  }, []);

  // Discrete +1 step button
  const handleStepForward = useCallback(() => {
    if (!pausedRef.current) {
      onTogglePause();
    }
    const cap = maxOrbitStepsRef.current;
    setFollowMax(false);
    setStepProgress((prev) => {
      const current = followMax ? cap : Math.round(clamp(prev, 0, cap));
      return current >= cap ? 0 : current + 1;
    });
  }, [followMax, onTogglePause]);

  // Keyboard stepping: ArrowRight / ArrowLeft
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (!pausedRef.current) {
          onTogglePause();
        }
        const cap = maxOrbitStepsRef.current;
        setFollowMax(false);
        setStepProgress((prev) => {
          const current = followMax ? cap : Math.floor(clamp(prev, 0, cap) + 1e-4);
          return Math.min(cap, current + 1);
        });
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (!pausedRef.current) {
          onTogglePause();
        }
        const cap = maxOrbitStepsRef.current;
        setFollowMax(false);
        setStepProgress((prev) => {
          const current = followMax ? cap : Math.ceil(clamp(prev, 0, cap) - 1e-4);
          return Math.max(0, current - 1);
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [followMax, onTogglePause]);

  // When user unpauses while sitting at maxOrbitSteps, start clean playback from step 0
  const prevPausedRef = useRef<boolean>(paused);
  useEffect(() => {
    if (prevPausedRef.current && !paused) {
      setFollowMax(false);
      setStepProgress((prev) =>
        followMax || prev >= maxOrbitStepsRef.current - 0.05 ? 0 : prev
      );
    }
    prevPausedRef.current = paused;
  }, [followMax, paused]);

  // Observe container resize for pixel-accurate SVG <-> WebGL2 alignment
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      setViewport({
        width: container.clientWidth || window.innerWidth,
        height: container.clientHeight || window.innerHeight,
      });
    };
    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Initialize WebGL2 shader pass & render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let pass: WebGL2FullscreenPass;
    try {
      pass = new WebGL2FullscreenPass(canvas, {
        fragmentShader: NEWTON_FRAGMENT_SHADER,
      });
      passRef.current = pass;
    } catch (err) {
      setGlError(err instanceof Error ? err.message : 'WebGL2 initialization failed.');
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();
    let holdTimer = 0;

    const renderFrame = (now: number) => {
      rafId = requestAnimationFrame(renderFrame);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      // Advance step-by-step orbit animation when playing
      if (!pausedRef.current && !reducedMotionRef.current && !dragRef.current) {
        const cap = maxOrbitStepsRef.current;
        setFollowMax(false);
        setStepProgress((prev) => {
          const clampedPrev = clamp(prev, 0, cap);
          if (clampedPrev >= cap) {
            holdTimer += dt;
            if (holdTimer >= 2.0) {
              holdTimer = 0;
              return 0;
            }
            return cap;
          }
          holdTimer = 0;
          return Math.min(cap, clampedPrev + dt * 2.15);
        });
      }

      const { width, height } = pass.resizeToDisplaySize(2);
      const gl = pass.gl;
      pass.use();

      const uRes = pass.getUniform('uResolution');
      const uCenter = pass.getUniform('uCenter');
      const uScale = pass.getUniform('uScale');
      const uTime = pass.getUniform('uTime');
      const uRoot0 = pass.getUniform('uRoots[0]');
      const uRoot1 = pass.getUniform('uRoots[1]');
      const uRoot2 = pass.getUniform('uRoots[2]');

      if (uRes) gl.uniform2f(uRes, width, height);
      if (uCenter) gl.uniform2f(uCenter, DEFAULT_VIEW_CENTER.re, DEFAULT_VIEW_CENTER.im);
      if (uScale) gl.uniform1f(uScale, DEFAULT_VIEW_SCALE);
      if (uTime) gl.uniform1f(uTime, now * 0.001);

      const currentRoots = rootsRef.current;
      if (uRoot0) gl.uniform2f(uRoot0, currentRoots[0].re, currentRoots[0].im);
      if (uRoot1) gl.uniform2f(uRoot1, currentRoots[1].re, currentRoots[1].im);
      if (uRoot2) gl.uniform2f(uRoot2, currentRoots[2].re, currentRoots[2].im);

      pass.draw();
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      pass.dispose();
      passRef.current = null;
    };
  }, []);

  const clampToVisiblePlane = useCallback(
    (pt: Complex): Complex => {
      const minDim = Math.max(1, Math.min(viewTransform.width, viewTransform.height));
      const maxRe = (viewTransform.width / minDim) * viewTransform.scale * 0.92;
      const maxIm = (viewTransform.height / minDim) * viewTransform.scale * 0.88;
      return {
        re: clamp(pt.re, -maxRe, maxRe),
        im: clamp(pt.im, -maxIm, maxIm),
      };
    },
    [viewTransform]
  );

  const pointerToWorld = useCallback(
    (e: ReactPointerEvent<SVGElement>): Complex => {
      const container = containerRef.current;
      const rect = container
        ? container.getBoundingClientRect()
        : e.currentTarget.getBoundingClientRect();
      return screenToComplex(e.clientX - rect.left, e.clientY - rect.top, viewTransform);
    },
    [viewTransform]
  );

  const startRootDrag = useCallback(
    (index: 0 | 1 | 2, e: ReactPointerEvent<SVGGElement>) => {
      e.stopPropagation();
      e.preventDefault();
      const svg = e.currentTarget.ownerSVGElement;
      svg?.setPointerCapture(e.pointerId);
      const pointerZ = pointerToWorld(e);
      const targetZ = rootsRef.current[index];
      dragRef.current = {
        kind: 'root',
        index,
        pointerId: e.pointerId,
        offset: cSub(targetZ, pointerZ),
      };
      setFollowMax(true);
      setStepProgress(64);
      onInteractionChange?.(true);
    },
    [onInteractionChange, pointerToWorld]
  );

  const startPinDrag = useCallback(
    (pin: 'A' | 'B', e: ReactPointerEvent<SVGGElement>) => {
      e.stopPropagation();
      e.preventDefault();
      const svg = e.currentTarget.ownerSVGElement;
      svg?.setPointerCapture(e.pointerId);
      const pointerZ = pointerToWorld(e);
      const targetZ = pin === 'A' ? pins.pinA : pins.pinB;
      dragRef.current = {
        kind: 'pin',
        pin,
        pointerId: e.pointerId,
        offset: cSub(targetZ, pointerZ),
      };
      setFollowMax(true);
      setStepProgress(64);
      onInteractionChange?.(true);
    },
    [onInteractionChange, pins.pinA, pins.pinB, pointerToWorld]
  );

  const handleSvgPointerDown = useCallback(
    (e: ReactPointerEvent<SVGSVGElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        kind: 'plane-tap',
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
      };
    },
    []
  );

  const handleSvgPointerMove = useCallback(
    (e: ReactPointerEvent<SVGSVGElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;

      if (drag.kind === 'root') {
        const pointerZ = pointerToWorld(e);
        const nextRoot = clampToVisiblePlane({
          re: pointerZ.re + drag.offset.re,
          im: pointerZ.im + drag.offset.im,
        });
        setRoots((prev) => {
          const updated: CubicRoots = [prev[0], prev[1], prev[2]];
          updated[drag.index] = nextRoot;
          return updated;
        });
      } else if (drag.kind === 'pin') {
        const pointerZ = pointerToWorld(e);
        const nextPin = clampToVisiblePlane({
          re: pointerZ.re + drag.offset.re,
          im: pointerZ.im + drag.offset.im,
        });
        setPins((prev) =>
          drag.pin === 'A' ? { ...prev, pinA: nextPin } : { ...prev, pinB: nextPin }
        );
      }
    },
    [clampToVisiblePlane, pointerToWorld]
  );

  const handleSvgPointerUp = useCallback(
    (e: ReactPointerEvent<SVGSVGElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;

      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      if (drag.kind === 'plane-tap') {
        const moved = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
        if (moved <= 6) {
          const tapZ = clampToVisiblePlane(pointerToWorld(e));
          const nextPair = dropPairAroundPoint(tapZ, rootsRef.current, 0.008);
          setPins(nextPair);
          setDropPulseKey((k) => k + 1);
          if (pausedRef.current || reducedMotionRef.current) {
            setFollowMax(true);
            setStepProgress(64);
          } else {
            setFollowMax(false);
            setStepProgress(0);
          }
        }
      } else {
        onInteractionChange?.(false);
      }

      dragRef.current = null;
    },
    [clampToVisiblePlane, onInteractionChange, pointerToWorld]
  );

  const polyA = useMemo(
    () => buildPartialPolyline(orbitA.points, effectiveProgress, viewTransform),
    [orbitA.points, effectiveProgress, viewTransform]
  );
  const polyB = useMemo(
    () => buildPartialPolyline(orbitB.points, effectiveProgress, viewTransform),
    [orbitB.points, effectiveProgress, viewTransform]
  );

  const screenRoots = useMemo(
    () => roots.map((r) => complexToScreen(r, viewTransform)),
    [roots, viewTransform]
  );
  const screenPinA = useMemo(
    () => complexToScreen(pins.pinA, viewTransform),
    [pins.pinA, viewTransform]
  );
  const screenPinB = useMemo(
    () => complexToScreen(pins.pinB, viewTransform),
    [pins.pinB, viewTransform]
  );

  const pinSeparation = useMemo(() => cAbs(cSub(pins.pinB, pins.pinA)), [pins.pinA, pins.pinB]);
  const splitAcrossRidge =
    orbitA.rootIndex !== -1 &&
    orbitB.rootIndex !== -1 &&
    orbitA.rootIndex !== orbitB.rootIndex;

  // Offset jeweler's callout badges in opposing angles so Pin A & Pin B are always distinct and grabbable even 2px apart
  const flagOffsetA = { dx: -20, dy: -20 };
  const flagOffsetB = { dx: 20, dy: 20 };

  const displayedStep = Math.round(effectiveProgress);

  const rootPresets = useMemo(
    () => [
      { id: 'equilateral' as const, label: 'Equilateral' },
      { id: 'asymmetric' as const, label: 'Warped' },
      { id: 'close-pair' as const, label: 'Close Pair' },
    ],
    []
  );

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: '#08090c',
      }}
    >
      <style>{`
        .newton-telemetry {
          position: fixed;
          top: max(66px, calc(env(safe-area-inset-top) + 56px));
          left: max(16px, env(safe-area-inset-left));
          z-index: 22;
          display: flex;
          flex-direction: column;
          gap: 5px;
          padding: 10px 14px;
          border-radius: 14px;
          pointer-events: none;
          font-family: var(--font-mono);
          font-size: 11.5px;
          color: var(--text-secondary);
          transition: opacity 0.3s var(--ease-museum);
        }
        .newton-telemetry-row {
          display: flex;
          align-items: center;
          gap: 8px;
          white-space: nowrap;
        }
        .newton-badge-split {
          padding: 1px 7px;
          border-radius: 999px;
          font-size: 10px;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          background: rgba(226, 189, 118, 0.16);
          border: 1px solid rgba(226, 189, 118, 0.44);
          color: var(--accent-gold);
        }
        .newton-badge-same {
          padding: 1px 7px;
          border-radius: 999px;
          font-size: 10px;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          background: rgba(255, 255, 255, 0.07);
          border: 1px solid rgba(255, 255, 255, 0.14);
          color: var(--text-secondary);
        }
        .newton-handle {
          cursor: grab;
          transition: filter 0.15s ease;
        }
        .newton-handle:hover {
          filter: brightness(1.16) drop-shadow(0 0 8px rgba(226, 189, 118, 0.55));
        }
        .newton-handle:active {
          cursor: grabbing;
        }
        @keyframes newtonDropRing {
          0% {
            r: 4px;
            opacity: 0.92;
            stroke-width: 2.2px;
          }
          100% {
            r: 34px;
            opacity: 0;
            stroke-width: 0.6px;
          }
        }
        .newton-drop-pulse {
          animation: newtonDropRing 0.75s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @media (max-width: 680px) {
          .newton-telemetry {
            top: max(54px, calc(env(safe-area-inset-top) + 46px));
            left: max(10px, env(safe-area-inset-left));
            padding: 7px 10px;
            font-size: 10.5px;
          }
        }
      `}</style>

      <canvas
        ref={canvasRef}
        className="exhibit-canvas"
        aria-label="Complex Newton fractal basins in vitreous mineral enamel"
      />

      {glError && (
        <div className="stage-loading" style={{ position: 'absolute', inset: 0 }}>
          <div>{glError}</div>
        </div>
      )}

      {/* Interactive SVG Coordinate Overlay */}
      <svg
        width={viewTransform.width}
        height={viewTransform.height}
        viewBox={`0 0 ${viewTransform.width} ${viewTransform.height}`}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          touchAction: 'none',
          userSelect: 'none',
          cursor: 'crosshair',
        }}
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handleSvgPointerUp}
        onPointerCancel={handleSvgPointerUp}
        aria-label="Interactive complex plane with draggable roots r1, r2, r3 and starting pins A and B"
      >
        {/* Faint preview threads when stepping midway through iterations */}
        {effectiveProgress < maxOrbitSteps - 0.05 && (
          <g opacity={0.26} pointerEvents="none">
            <path
              d={polyA.fullPath}
              fill="none"
              stroke={PIN_A_COLOR}
              strokeWidth={1.25}
              strokeDasharray="3 4"
            />
            <path
              d={polyB.fullPath}
              fill="none"
              stroke={PIN_B_COLOR}
              strokeWidth={1.25}
              strokeDasharray="3 4"
            />
          </g>
        )}

        {/* Active Newton Orbit Polylines (obsidian casing + luminous core) */}
        <g pointerEvents="none">
          {polyA.activePath && (
            <>
              <path
                d={polyA.activePath}
                fill="none"
                stroke="rgba(6, 8, 13, 0.86)"
                strokeWidth={4.2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={polyA.activePath}
                fill="none"
                stroke={PIN_A_COLOR}
                strokeWidth={2.0}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}
          {polyB.activePath && (
            <>
              <path
                d={polyB.activePath}
                fill="none"
                stroke="rgba(6, 8, 13, 0.86)"
                strokeWidth={4.2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={polyB.activePath}
                fill="none"
                stroke={PIN_B_COLOR}
                strokeWidth={2.0}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}

          {/* Discrete Newton Step Dots z_1 -> z_2 -> ... */}
          {polyA.visibleDots.map((dot) => (
            <circle
              key={`a-step-${dot.step}`}
              cx={dot.x}
              cy={dot.y}
              r={3.2}
              fill={PIN_A_COLOR}
              stroke="#07090e"
              strokeWidth={1.4}
            />
          ))}
          {polyB.visibleDots.map((dot) => (
            <circle
              key={`b-step-${dot.step}`}
              cx={dot.x}
              cy={dot.y}
              r={3.2}
              fill={PIN_B_COLOR}
              stroke="#07090e"
              strokeWidth={1.4}
            />
          ))}

          {/* Traveling Orbit Heads */}
          {effectiveProgress > 0.01 && (
            <>
              <circle
                cx={polyA.head.x}
                cy={polyA.head.y}
                r={5.4}
                fill={PIN_A_COLOR}
                stroke="#07090e"
                strokeWidth={1.8}
              />
              <circle
                cx={polyB.head.x}
                cy={polyB.head.y}
                r={5.4}
                fill={PIN_B_COLOR}
                stroke="#07090e"
                strokeWidth={1.8}
              />
            </>
          )}
        </g>

        {/* Drop Pulse Feedback Ring */}
        {!reducedMotion && dropPulseKey > 0 && (
          <circle
            key={`pulse-${dropPulseKey}`}
            className="newton-drop-pulse"
            cx={0.5 * (screenPinA.x + screenPinB.x)}
            cy={0.5 * (screenPinA.y + screenPinB.y)}
            r={8}
            fill="none"
            stroke="#f5e3b8"
            pointerEvents="none"
          />
        )}

        {/* 3 Draggable Root Medallions (r1, r2, r3) */}
        {([0, 1, 2] as const).map((idx) => {
          const pos = screenRoots[idx];
          const fillCol = ROOT_BASIN_COLORS[idx];
          return (
            <g
              key={`root-${idx}`}
              className="newton-handle"
              transform={`translate(${pos.x.toFixed(2)}, ${pos.y.toFixed(2)})`}
              onPointerDown={(e) => startRootDrag(idx, e)}
              role="button"
              aria-label={`Root ${idx + 1} medallion`}
            >
              {/* Generous touch target */}
              <circle r={24} fill="transparent" />
              {/* Outer obsidian + brass bezel */}
              <circle
                r={15.5}
                fill="rgba(8, 10, 15, 0.88)"
                stroke="#e2bd76"
                strokeWidth={1.75}
              />
              {/* Enamel jewel ring */}
              <circle
                r={11.5}
                fill={fillCol}
                fillOpacity={0.34}
                stroke={fillCol}
                strokeWidth={1.6}
              />
              <text
                x={0}
                y={1}
                textAnchor="middle"
                dominantBaseline="middle"
                fill="#f7f3ea"
                fontFamily="var(--font-mono)"
                fontSize={11.5}
                fontWeight={600}
                pointerEvents="none"
              >
                {ROOT_LABELS[idx]}
              </text>
            </g>
          );
        })}

        {/* Pin A Jeweler's Callout & Exact Needle Tip */}
        <g
          className="newton-handle"
          onPointerDown={(e) => startPinDrag('A', e)}
          role="button"
          aria-label="Starting Pin A"
        >
          <line
            x1={screenPinA.x}
            y1={screenPinA.y}
            x2={screenPinA.x + flagOffsetA.dx}
            y2={screenPinA.y + flagOffsetA.dy}
            stroke="rgba(6, 8, 13, 0.9)"
            strokeWidth={3.2}
            pointerEvents="none"
          />
          <line
            x1={screenPinA.x}
            y1={screenPinA.y}
            x2={screenPinA.x + flagOffsetA.dx}
            y2={screenPinA.y + flagOffsetA.dy}
            stroke={PIN_A_COLOR}
            strokeWidth={1.5}
            pointerEvents="none"
          />
          <circle
            cx={screenPinA.x}
            cy={screenPinA.y}
            r={3.4}
            fill={PIN_A_COLOR}
            stroke="#06080d"
            strokeWidth={1.4}
          />
          <g
            transform={`translate(${(screenPinA.x + flagOffsetA.dx).toFixed(2)}, ${(
              screenPinA.y + flagOffsetA.dy
            ).toFixed(2)})`}
          >
            <circle r={20} fill="transparent" />
            <circle
              r={11}
              fill="rgba(9, 13, 20, 0.92)"
              stroke={PIN_A_COLOR}
              strokeWidth={1.7}
            />
            <text
              x={0}
              y={0.8}
              textAnchor="middle"
              dominantBaseline="middle"
              fill={PIN_A_COLOR}
              fontFamily="var(--font-mono)"
              fontSize={10.5}
              fontWeight={700}
              pointerEvents="none"
            >
              A
            </text>
          </g>
        </g>

        {/* Pin B Jeweler's Callout & Exact Needle Tip */}
        <g
          className="newton-handle"
          onPointerDown={(e) => startPinDrag('B', e)}
          role="button"
          aria-label="Starting Pin B"
        >
          <line
            x1={screenPinB.x}
            y1={screenPinB.y}
            x2={screenPinB.x + flagOffsetB.dx}
            y2={screenPinB.y + flagOffsetB.dy}
            stroke="rgba(6, 8, 13, 0.9)"
            strokeWidth={3.2}
            pointerEvents="none"
          />
          <line
            x1={screenPinB.x}
            y1={screenPinB.y}
            x2={screenPinB.x + flagOffsetB.dx}
            y2={screenPinB.y + flagOffsetB.dy}
            stroke={PIN_B_COLOR}
            strokeWidth={1.5}
            pointerEvents="none"
          />
          <circle
            cx={screenPinB.x}
            cy={screenPinB.y}
            r={3.4}
            fill={PIN_B_COLOR}
            stroke="#06080d"
            strokeWidth={1.4}
          />
          <g
            transform={`translate(${(screenPinB.x + flagOffsetB.dx).toFixed(2)}, ${(
              screenPinB.y + flagOffsetB.dy
            ).toFixed(2)})`}
          >
            <circle r={20} fill="transparent" />
            <circle
              r={11}
              fill="rgba(16, 12, 10, 0.92)"
              stroke={PIN_B_COLOR}
              strokeWidth={1.7}
            />
            <text
              x={0}
              y={0.8}
              textAnchor="middle"
              dominantBaseline="middle"
              fill={PIN_B_COLOR}
              fontFamily="var(--font-mono)"
              fontSize={10.5}
              fontWeight={700}
              pointerEvents="none"
            >
              B
            </text>
          </g>
        </g>
      </svg>

      {/* Quiet Telemetry Plaque */}
      <div className="newton-telemetry museum-plate" aria-live="polite">
        <div className="newton-telemetry-row">
          <span style={{ color: 'var(--text-primary)' }}>
            |A − B| = {pinSeparation.toFixed(4)}
          </span>
          <span className={splitAcrossRidge ? 'newton-badge-split' : 'newton-badge-same'}>
            {splitAcrossRidge ? 'Split Destinations' : 'Same Basin'}
          </span>
        </div>
        <div className="newton-telemetry-row">
          <span style={{ color: PIN_A_COLOR }}>A</span>
          <span>→</span>
          <span
            style={{
              color:
                orbitA.rootIndex !== -1 ? ROOT_BASIN_COLORS[orbitA.rootIndex] : 'var(--text-muted)',
              fontWeight: 600,
            }}
          >
            {orbitA.rootIndex !== -1 ? ROOT_LABELS[orbitA.rootIndex] : 'Julia ridge'}
          </span>
          <span style={{ color: 'var(--text-muted)' }}>|</span>
          <span style={{ color: PIN_B_COLOR }}>B</span>
          <span>→</span>
          <span
            style={{
              color:
                orbitB.rootIndex !== -1 ? ROOT_BASIN_COLORS[orbitB.rootIndex] : 'var(--text-muted)',
              fontWeight: 600,
            }}
          >
            {orbitB.rootIndex !== -1 ? ROOT_LABELS[orbitB.rootIndex] : 'Julia ridge'}
          </span>
          <span style={{ color: 'var(--text-muted)', marginLeft: 4 }}>
            (step {displayedStep}/{maxOrbitSteps})
          </span>
        </div>
      </div>

      <ExhibitHUD
        firstActionHint="Step (+1) the two hair-width pins, tap any glowing ridge, or drag roots r₁, r₂, r₃"
        paused={paused}
        onTogglePause={onTogglePause}
        onReset={() => resetToPreset('equilateral')}
        onOpenInfo={onOpenInfo}
        showPause={false}
        primaryControls={
          <>
            <button
              type="button"
              className="hud-btn is-primary"
              onClick={handleStepForward}
              title="Advance Newton iteration by +1 step (Right Arrow)"
            >
              <StepForward size={14} />
              <span>Step (+1)</span>
            </button>
            <button
              type="button"
              className={`hud-btn${!paused ? ' is-active' : ''}`}
              onClick={onTogglePause}
              aria-label={paused ? 'Play orbit animation' : 'Pause orbit animation'}
              title={paused ? 'Play orbit animation (Space)' : 'Pause orbit animation (Space)'}
            >
              {paused ? <Play size={14} /> : <Pause size={14} />}
              <span>{paused ? 'Play Orbit' : 'Pause Orbit'}</span>
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={handleNearbyBoundaryPair}
              title="Place Pin A and Pin B ~0.008 apart straddling an active fractal ridge"
            >
              <Crosshair size={14} />
              <span>Nearby Boundary Pair</span>
            </button>
          </>
        }
        secondaryControls={
          <div className="hud-select-row" role="group" aria-label="Cubic root arrangements">
            {rootPresets.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`hud-chip${preset === item.id ? ' is-active' : ''}`}
                onClick={() => resetToPreset(item.id)}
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
