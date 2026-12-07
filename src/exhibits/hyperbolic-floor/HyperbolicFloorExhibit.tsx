import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw as RotateLeftIcon, RotateCw as RotateRightIcon } from 'lucide-react';
import { ExhibitHUD } from '../../components/ExhibitHUD';
import { cAbs, type Complex } from '../../engine/math';
import { WebGL2FullscreenPass } from '../../engine/webgl2';
import type { ExhibitProps } from '../types';
import {
  applyHyperbolicDrag,
  applyHyperbolicNudge,
  clampDiskPoint,
  createIdentityCamera,
  HYPERBOLIC_TILINGS,
  MAX_QUOTIENT_DARTS,
  type HyperbolicTilingId,
  type MobiusCamera,
  wrapAngle,
} from './hyperbolicMath';
import { POINCARE_FRAGMENT_SHADER } from './poincareShader';

interface DiskLayout {
  centerXCss: number;
  centerYBottomCss: number;
  radiusCss: number;
}

const TILING_OPTIONS: { id: HyperbolicTilingId; label: string; detail: string }[] = [
  { id: '7-3', label: '{7, 3}', detail: 'Heptagons' },
  { id: '5-4', label: '{5, 4}', detail: 'Pentagons' },
  { id: '8-3', label: '{8, 3}', detail: 'Octagons' },
];

function computeDiskLayout(widthCss: number, heightCss: number): DiskLayout {
  const safeW = Math.max(1, widthCss);
  const safeH = Math.max(1, heightCss);
  const topClearance = safeH < 560 ? 54 : 68;
  const bottomClearance = safeH < 560 ? 84 : 102;
  const usableH = Math.max(safeH * 0.56, safeH - topClearance - bottomClearance);
  const usableW = safeW * 0.90;
  // Leave margin for the 1.052x brass bezel ring
  const radiusCss = Math.max(48, (Math.min(usableW, usableH) * 0.5) / 1.075);
  const centerXCss = safeW * 0.5;
  const centerYBottomCss = bottomClearance + usableH * 0.5;
  return { centerXCss, centerYBottomCss, radiusCss };
}

export default function HyperbolicFloorExhibit({
  reducedMotion,
  paused,
  onTogglePause,
  resetToken,
  onOpenInfo,
  onInteractionChange,
}: ExhibitProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tilingId, setTilingId] = useState<HyperbolicTilingId>('7-3');
  const [webglError, setWebglError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<{ hops: number; absA: number }>({
    hops: 0,
    absA: 0,
  });

  const tilingIdRef = useRef<HyperbolicTilingId>(tilingId);
  const cameraRef = useRef<MobiusCamera>(createIdentityCamera());
  const velocityRef = useRef<{ vx: number; vy: number; vTheta: number }>({
    vx: 0,
    vy: 0,
    vTheta: 0,
  });
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const draggingRef = useRef<{
    active: boolean;
    pointerId: number;
    lastDiskPt: Complex;
    lastMoveTime: number;
  }>({
    active: false,
    pointerId: -1,
    lastDiskPt: { re: 0, im: 0 },
    lastMoveTime: 0,
  });
  const pausedRef = useRef(paused);
  const reducedMotionRef = useRef(reducedMotion);
  const driftPhaseRef = useRef(0.35);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  const syncTelemetry = useCallback((cam: MobiusCamera) => {
    const absA = cAbs(cam.a);
    setTelemetry((prev) => {
      if (prev.hops === cam.hopCount && Math.abs(prev.absA - absA) < 0.004) {
        return prev;
      }
      return { hops: cam.hopCount, absA };
    });
  }, []);

  const resetFloor = useCallback(() => {
    tilingIdRef.current = '7-3';
    setTilingId('7-3');
    cameraRef.current = createIdentityCamera();
    velocityRef.current = { vx: 0, vy: 0, vTheta: 0 };
    syncTelemetry(cameraRef.current);
  }, [syncTelemetry]);

  const handleSelectTiling = useCallback(
    (nextId: HyperbolicTilingId) => {
      tilingIdRef.current = nextId;
      setTilingId(nextId);
      cameraRef.current = createIdentityCamera();
      velocityRef.current = { vx: 0, vy: 0, vTheta: 0 };
      syncTelemetry(cameraRef.current);
    },
    [syncTelemetry]
  );

  useEffect(() => {
    if (resetToken === 0) return;
    resetFloor();
  }, [resetToken, resetFloor]);

  const nudgeRotation = useCallback((dir: number) => {
    velocityRef.current.vTheta = clampVal(velocityRef.current.vTheta + dir * 0.95, -2.8, 2.8);
  }, []);

  // Keyboard navigation: arrows pan hyperbolically, Q/E rotate, 1/2/3 select tiling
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
      } else if (e.key.toLowerCase() === 'q') {
        e.preventDefault();
        pressedKeysRef.current.add('q');
      } else if (e.key.toLowerCase() === 'e') {
        e.preventDefault();
        pressedKeysRef.current.add('e');
      } else if (e.key === '1') {
        handleSelectTiling('7-3');
      } else if (e.key === '2') {
        handleSelectTiling('5-4');
      } else if (e.key === '3') {
        handleSelectTiling('8-3');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      pressedKeysRef.current.delete(e.key);
      pressedKeysRef.current.delete(e.key.toLowerCase());
    };

    const onBlur = () => {
      pressedKeysRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [handleSelectTiling]);

  // Pre-build padded uniform buffers for each tiling's quotient permutation & 5-coloring
  const uniformTables = useMemo(() => {
    const buildPadded = (id: HyperbolicTilingId) => {
      const spec = HYPERBOLIC_TILINGS[id];
      const sigmaPad = new Int32Array(MAX_QUOTIENT_DARTS);
      const colorPad = new Int32Array(MAX_QUOTIENT_DARTS);
      for (let i = 0; i < MAX_QUOTIENT_DARTS; i++) {
        if (i < spec.quotient.numDarts) {
          sigmaPad[i] = spec.quotient.sigma[i];
          colorPad[i] = spec.quotient.dartColors[i];
        } else {
          sigmaPad[i] = 0;
          colorPad[i] = 0;
        }
      }
      return { sigmaPad, colorPad };
    };
    return {
      '7-3': buildPadded('7-3'),
      '5-4': buildPadded('5-4'),
      '8-3': buildPadded('8-3'),
    };
  }, []);

  // Main WebGL2 rendering & pointer direct-manipulation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let pass: WebGL2FullscreenPass;
    try {
      pass = new WebGL2FullscreenPass(canvas, {
        fragmentShader: POINCARE_FRAGMENT_SHADER,
      });
      setWebglError(null);
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'Unable to initialize WebGL2.');
      return;
    }

    const { gl } = pass;

    const screenToDisk = (clientX: number, clientY: number): { pt: Complex; rawRadius: number } => {
      const rect = canvas.getBoundingClientRect();
      const layout = computeDiskLayout(rect.width, rect.height);
      const xCss = clientX - rect.left;
      const yBottomCss = rect.height - (clientY - rect.top);
      const raw: Complex = {
        re: (xCss - layout.centerXCss) / layout.radiusCss,
        im: (yBottomCss - layout.centerYBottomCss) / layout.radiusCss,
      };
      return {
        pt: clampDiskPoint(raw, 0.968),
        rawRadius: cAbs(raw),
      };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const { pt, rawRadius } = screenToDisk(e.clientX, e.clientY);
      if (rawRadius > 1.08) return;

      canvas.setPointerCapture(e.pointerId);
      draggingRef.current = {
        active: true,
        pointerId: e.pointerId,
        lastDiskPt: pt,
        lastMoveTime: performance.now(),
      };
      velocityRef.current = { vx: 0, vy: 0, vTheta: 0 };
      onInteractionChange?.(true);
    };

    const onPointerMove = (e: PointerEvent) => {
      const drag = draggingRef.current;
      if (!drag.active || drag.pointerId !== e.pointerId) return;

      const now = performance.now();
      const dt = Math.max(0.004, Math.min(0.06, (now - drag.lastMoveTime) / 1000));
      const { pt } = screenToDisk(e.clientX, e.clientY);
      const spec = HYPERBOLIC_TILINGS[tilingIdRef.current];

      cameraRef.current = applyHyperbolicDrag(cameraRef.current, drag.lastDiskPt, pt, spec);

      // Estimate hyperbolic tangent velocity scaled by conformal factor near disk rim
      const rMid = Math.min(
        0.93,
        0.5 * (cAbs(drag.lastDiskPt) + cAbs(pt))
      );
      const conformalBoost = 1 / Math.max(0.16, 1 - rMid * rMid);
      const instVx = clampVal(((pt.re - drag.lastDiskPt.re) / dt) * conformalBoost * 0.55, -2.4, 2.4);
      const instVy = clampVal(((pt.im - drag.lastDiskPt.im) / dt) * conformalBoost * 0.55, -2.4, 2.4);

      velocityRef.current.vx = velocityRef.current.vx * 0.45 + instVx * 0.55;
      velocityRef.current.vy = velocityRef.current.vy * 0.45 + instVy * 0.55;

      drag.lastDiskPt = pt;
      drag.lastMoveTime = now;
    };

    const finishPointer = (e: PointerEvent) => {
      const drag = draggingRef.current;
      if (!drag.active || drag.pointerId !== e.pointerId) return;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      // Decay velocity if user paused stationary before lifting finger
      if (performance.now() - drag.lastMoveTime > 90) {
        velocityRef.current.vx *= 0.2;
        velocityRef.current.vy *= 0.2;
      }
      drag.active = false;
      drag.pointerId = -1;
      onInteractionChange?.(false);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', finishPointer);
    canvas.addEventListener('pointercancel', finishPointer);

    let uploadedTiling: HyperbolicTilingId | null = null;
    let rafId = 0;
    let lastTime = performance.now();
    let elapsedTime = 0;
    let lastTelemetryPush = 0;

    const renderFrame = (now: number) => {
      rafId = requestAnimationFrame(renderFrame);
      const dt = Math.min(0.05, Math.max(0.0005, (now - lastTime) / 1000));
      lastTime = now;

      const activeId = tilingIdRef.current;
      const spec = HYPERBOLIC_TILINGS[activeId];
      const keys = pressedKeysRef.current;

      // Keyboard hyperbolic pan & rotation impulses
      let keyVx = 0;
      let keyVy = 0;
      let keyVTheta = 0;
      if (keys.has('ArrowLeft')) keyVx += 0.72;
      if (keys.has('ArrowRight')) keyVx -= 0.72;
      if (keys.has('ArrowDown')) keyVy += 0.72;
      if (keys.has('ArrowUp')) keyVy -= 0.72;
      if (keys.has('q')) keyVTheta -= 1.25;
      if (keys.has('e')) keyVTheta += 1.25;

      if (keyVx !== 0 || keyVy !== 0 || keyVTheta !== 0) {
        const blend = 1 - Math.exp(-10 * dt);
        if (keyVx !== 0 || keyVy !== 0) {
          velocityRef.current.vx += (keyVx - velocityRef.current.vx) * blend;
          velocityRef.current.vy += (keyVy - velocityRef.current.vy) * blend;
        }
        if (keyVTheta !== 0) {
          velocityRef.current.vTheta += (keyVTheta - velocityRef.current.vTheta) * blend;
        }
      }

      if (!draggingRef.current.active) {
        const vel = velocityRef.current;
        const speed = Math.hypot(vel.vx, vel.vy) + Math.abs(vel.vTheta);

        if (speed > 0.002) {
          cameraRef.current = applyHyperbolicNudge(
            cameraRef.current,
            { re: vel.vx * dt, im: vel.vy * dt },
            vel.vTheta * dt,
            spec
          );
          const dampFactor = Math.exp(-4.6 * dt);
          vel.vx *= dampFactor;
          vel.vy *= dampFactor;
          vel.vTheta *= dampFactor;
        } else if (!pausedRef.current && !reducedMotionRef.current) {
          // Gentle cathedral-calm geodesic drift across infinite tiles
          elapsedTime += dt;
          driftPhaseRef.current += dt * 0.16;
          const driftSpeed = 0.115;
          const dx = Math.cos(driftPhaseRef.current) * driftSpeed * dt;
          const dy = Math.sin(driftPhaseRef.current * 0.73) * driftSpeed * dt;
          const dTheta = 0.055 * dt;
          cameraRef.current = applyHyperbolicNudge(
            cameraRef.current,
            { re: dx, im: dy },
            dTheta,
            spec
          );
        }
      }

      if (now - lastTelemetryPush > 90) {
        lastTelemetryPush = now;
        syncTelemetry(cameraRef.current);
      }

      const { width, height, dpr } = pass.resizeToDisplaySize(2);
      const widthCss = width / dpr;
      const heightCss = height / dpr;
      const layout = computeDiskLayout(widthCss, heightCss);

      pass.use();

      if (uploadedTiling !== activeId) {
        uploadedTiling = activeId;
        const tables = uniformTables[activeId];
        gl.uniform1i(pass.getUniform('uP'), spec.p);
        gl.uniform1i(pass.getUniform('uQ'), spec.q);
        gl.uniform1f(pass.getUniform('uXc'), spec.mirror.xc);
        gl.uniform1f(pass.getUniform('uR'), spec.mirror.R);
        gl.uniform1f(pass.getUniform('uNeighborB'), spec.mirror.neighborCenter);
        gl.uniform1f(pass.getUniform('uInradius'), spec.mirror.inradius);
        gl.uniform1iv(pass.getUniform('uSigma[0]'), tables.sigmaPad);
        gl.uniform1iv(pass.getUniform('uDartColor[0]'), tables.colorPad);
      }

      const cam = cameraRef.current;
      gl.uniform2f(pass.getUniform('uResolution'), width, height);
      gl.uniform2f(
        pass.getUniform('uDiskCenter'),
        layout.centerXCss * dpr,
        layout.centerYBottomCss * dpr
      );
      gl.uniform1f(pass.getUniform('uDiskRadius'), layout.radiusCss * dpr);
      gl.uniform2f(pass.getUniform('uMobiusA'), cam.a.re, cam.a.im);
      gl.uniform1f(pass.getUniform('uMobiusTheta'), wrapAngle(cam.theta));
      gl.uniform1i(pass.getUniform('uCameraDart'), cam.cameraDart);
      gl.uniform1f(pass.getUniform('uTime'), elapsedTime);

      pass.draw();
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', finishPointer);
      canvas.removeEventListener('pointercancel', finishPointer);
      pass.dispose();
    };
  }, [onInteractionChange, syncTelemetry, uniformTables]);

  const activeSpec = HYPERBOLIC_TILINGS[tilingId];

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {webglError ? (
        <div className="stage-loading" role="alert">
          <div>{webglError}</div>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          className="exhibit-canvas"
          style={{ cursor: 'grab' }}
          aria-label={`Interactive Poincare disk ${activeSpec.label} stained-glass hyperbolic tessellation`}
        />
      )}

      {/* Quiet architectural telemetry plaque */}
      <div
        className="museum-plate"
        aria-live="polite"
        style={{
          position: 'fixed',
          left: 'max(16px, env(safe-area-inset-left))',
          bottom: 'max(92px, calc(env(safe-area-inset-bottom) + 84px))',
          zIndex: 22,
          padding: '8px 13px',
          borderRadius: '14px',
          pointerEvents: 'none',
          display: 'flex',
          flexDirection: 'column',
          gap: '3px',
        }}
      >
        <div
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '11px',
            letterSpacing: '0.06em',
            color: 'var(--accent-gold)',
          }}
        >
          {activeSpec.label} · {activeSpec.polygonName}
        </div>
        <div
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '11px',
            color: 'var(--text-secondary)',
          }}
        >
          Domain Folds: {telemetry.hops} · |a| = {telemetry.absA.toFixed(3)}
        </div>
      </div>

      <ExhibitHUD
        firstActionHint="Grab any tiny tile near the brass rim and drag it into the center"
        paused={paused}
        onTogglePause={onTogglePause}
        onReset={resetFloor}
        onOpenInfo={onOpenInfo}
        primaryControls={
          <div className="hud-select-row" role="group" aria-label="Hyperbolic tessellation {p, q}">
            {TILING_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`hud-chip${tilingId === opt.id ? ' is-active' : ''}`}
                onClick={() => handleSelectTiling(opt.id)}
                title={`${opt.label} ${opt.detail}`}
              >
                {opt.label} {opt.detail}
              </button>
            ))}
          </div>
        }
        secondaryControls={
          <>
            <button
              type="button"
              className="hud-btn"
              onClick={() => nudgeRotation(-1)}
              aria-label="Rotate floor counter-clockwise"
              title="Rotate counter-clockwise (Q)"
            >
              <RotateLeftIcon size={13} />
              <span>Q</span>
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={() => nudgeRotation(1)}
              aria-label="Rotate floor clockwise"
              title="Rotate clockwise (E)"
            >
              <RotateRightIcon size={13} />
              <span>E</span>
            </button>
          </>
        }
      />
    </div>
  );
}

function clampVal(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
