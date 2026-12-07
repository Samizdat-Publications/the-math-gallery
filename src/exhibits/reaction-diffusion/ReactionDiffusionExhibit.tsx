import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eraser, Sparkles } from 'lucide-react';
import { ExhibitHUD } from '../../components/ExhibitHUD';
import {
  WebGL2FullscreenPass,
  createPingPongFBO,
  createProgram,
  type PingPongBuffer,
} from '../../engine/webgl2';
import { clamp } from '../../engine/math';
import type { ExhibitProps } from '../types';
import {
  GRAY_SCOTT_DT,
  RD_DISPLAY_FRAGMENT_SHADER,
  RD_MATERIALS,
  RD_PRESETS,
  RD_SEED_FRAGMENT_SHADER,
  RD_SIM_FRAGMENT_SHADER,
  getRDPreset,
  type RDMaterialId,
  type RDPresetId,
} from './rdShaders';

const FULLSCREEN_VERTEX_SHADER = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos = vec2(
    float((gl_VertexID & 1) << 2) - 1.0,
    float((gl_VertexID & 2) << 1) - 1.0
  );
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const FEED_MIN = 0.01;
const FEED_MAX = 0.08;
const KILL_MIN = 0.04;
const KILL_MAX = 0.075;
const PARAM_STEP = 0.0005;
const PRE_STEP_ITERATIONS = 220;

interface BrushSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  seed: number;
}

interface GLController {
  reseed: (blank: boolean, feedVal: number, killVal: number) => void;
  renderOnce: () => void;
}

export default function ReactionDiffusionExhibit({
  paused,
  onTogglePause,
  resetToken,
  onOpenInfo,
  onInteractionChange,
}: ExhibitProps) {
  const defaultPreset = getRDPreset('coral');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<GLController | null>(null);

  const [feed, setFeed] = useState<number>(defaultPreset.feed);
  const [kill, setKill] = useState<number>(defaultPreset.kill);
  const [material, setMaterial] = useState<RDMaterialId>('sumi-ink');
  const [isDrawing, setIsDrawing] = useState<boolean>(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const feedRef = useRef<number>(feed);
  const killRef = useRef<number>(kill);
  const materialRef = useRef<RDMaterialId>(material);
  const pausedRef = useRef<boolean>(paused);
  const isBlankRef = useRef<boolean>(false);
  const seedSaltRef = useRef<number>(0);

  const brushQueueRef = useRef<BrushSegment[]>([]);
  const activePointerIdRef = useRef<number | null>(null);
  const lastSimPosRef = useRef<[number, number] | null>(null);

  useEffect(() => {
    feedRef.current = feed;
  }, [feed]);

  useEffect(() => {
    killRef.current = kill;
  }, [kill]);

  useEffect(() => {
    materialRef.current = material;
    controllerRef.current?.renderOnce();
  }, [material]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const activePresetId = useMemo<RDPresetId | null>(() => {
    const found = RD_PRESETS.find(
      (p) => Math.abs(p.feed - feed) < 0.00035 && Math.abs(p.kill - kill) < 0.00035
    );
    return found ? found.id : null;
  }, [feed, kill]);

  const handleSelectPreset = useCallback((id: RDPresetId) => {
    const p = getRDPreset(id);
    feedRef.current = p.feed;
    killRef.current = p.kill;
    setFeed(p.feed);
    setKill(p.kill);
    if (isBlankRef.current) {
      isBlankRef.current = false;
      seedSaltRef.current += 1;
      controllerRef.current?.reseed(false, p.feed, p.kill);
    }
  }, []);

  const handleClear = useCallback(() => {
    brushQueueRef.current.length = 0;
    isBlankRef.current = true;
    controllerRef.current?.reseed(true, feedRef.current, killRef.current);
  }, []);

  const handleReseedCurrent = useCallback(() => {
    brushQueueRef.current.length = 0;
    isBlankRef.current = false;
    seedSaltRef.current += 1;
    controllerRef.current?.reseed(false, feedRef.current, killRef.current);
  }, []);

  const handleReset = useCallback(() => {
    const coral = getRDPreset('coral');
    brushQueueRef.current.length = 0;
    isBlankRef.current = false;
    seedSaltRef.current = 0;
    feedRef.current = coral.feed;
    killRef.current = coral.kill;
    materialRef.current = 'sumi-ink';
    setFeed(coral.feed);
    setKill(coral.kill);
    setMaterial('sumi-ink');
    controllerRef.current?.reseed(false, coral.feed, coral.kill);
  }, []);

  useEffect(() => {
    if (resetToken === 0) return;
    handleReset();
  }, [resetToken, handleReset]);

  // Keyboard: ArrowUp/ArrowDown adjust F, ArrowLeft/ArrowRight adjust k
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFeed((prev) => Number(clamp(prev + PARAM_STEP, FEED_MIN, FEED_MAX).toFixed(4)));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFeed((prev) => Number(clamp(prev - PARAM_STEP, FEED_MIN, FEED_MAX).toFixed(4)));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setKill((prev) => Number(clamp(prev + PARAM_STEP, KILL_MIN, KILL_MAX).toFixed(4)));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setKill((prev) => Number(clamp(prev - PARAM_STEP, KILL_MIN, KILL_MAX).toFixed(4)));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Initialize WebGL2 PingPong PDE solver & Display shader
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let displayPass: WebGL2FullscreenPass | null = null;
    let fbo: PingPongBuffer | null = null;
    let seedProgram: WebGLProgram | null = null;
    let simProgram: WebGLProgram | null = null;
    let simVao: WebGLVertexArrayObject | null = null;
    let rafId = 0;

    try {
      displayPass = new WebGL2FullscreenPass(canvas, {
        vertexShader: FULLSCREEN_VERTEX_SHADER,
        fragmentShader: RD_DISPLAY_FRAGMENT_SHADER,
      });
      const gl = displayPass.gl;

      const minViewportDim = Math.min(window.innerWidth || 1024, window.innerHeight || 768);
      const isNarrow = minViewportDim < 720;
      const simRes = isNarrow ? 768 : 1024;
      const substepsPerFrame = isNarrow ? 10 : 12;

      fbo = createPingPongFBO(gl, simRes, simRes);
      const pack16 = fbo.isFloat ? 0 : 1;

      seedProgram = createProgram(gl, FULLSCREEN_VERTEX_SHADER, RD_SEED_FRAGMENT_SHADER);
      simProgram = createProgram(gl, FULLSCREEN_VERTEX_SHADER, RD_SIM_FRAGMENT_SHADER);
      simVao = gl.createVertexArray();

      // Cache uniforms for seed and simulation programs
      const seedLoc = {
        uPack16: gl.getUniformLocation(seedProgram, 'uPack16'),
        uSeedSalt: gl.getUniformLocation(seedProgram, 'uSeedSalt'),
        uBlank: gl.getUniformLocation(seedProgram, 'uBlank'),
      };

      const simLoc = {
        uState: gl.getUniformLocation(simProgram, 'uState'),
        uFeed: gl.getUniformLocation(simProgram, 'uFeed'),
        uKill: gl.getUniformLocation(simProgram, 'uKill'),
        uDt: gl.getUniformLocation(simProgram, 'uDt'),
        uPack16: gl.getUniformLocation(simProgram, 'uPack16'),
        uBrushActive: gl.getUniformLocation(simProgram, 'uBrushActive'),
        uBrushA: gl.getUniformLocation(simProgram, 'uBrushA'),
        uBrushB: gl.getUniformLocation(simProgram, 'uBrushB'),
        uBrushRadius: gl.getUniformLocation(simProgram, 'uBrushRadius'),
        uBrushNoiseSeed: gl.getUniformLocation(simProgram, 'uBrushNoiseSeed'),
      };

      const activeDisplayPass = displayPass;
      const activeFbo = fbo;
      const activeSeedProgram = seedProgram;
      const activeSimProgram = simProgram;

      const runSimStep = (
        dt: number,
        feedVal: number,
        killVal: number,
        brush: BrushSegment | null
      ) => {
        gl.useProgram(activeSimProgram);
        gl.bindVertexArray(simVao);
        gl.viewport(0, 0, simRes, simRes);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, activeFbo.readTexture);
        gl.uniform1i(simLoc.uState, 0);
        gl.uniform1f(simLoc.uFeed, feedVal);
        gl.uniform1f(simLoc.uKill, killVal);
        gl.uniform1f(simLoc.uDt, dt);
        gl.uniform1i(simLoc.uPack16, pack16);

        if (brush) {
          gl.uniform1i(simLoc.uBrushActive, 1);
          gl.uniform2f(simLoc.uBrushA, brush.ax, brush.ay);
          gl.uniform2f(simLoc.uBrushB, brush.bx, brush.by);
          gl.uniform1f(simLoc.uBrushRadius, 0.0088);
          gl.uniform1f(simLoc.uBrushNoiseSeed, brush.seed);
        } else {
          gl.uniform1i(simLoc.uBrushActive, 0);
        }

        gl.bindFramebuffer(gl.FRAMEBUFFER, activeFbo.writeFramebuffer);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        activeFbo.swap();
      };

      const renderDisplay = () => {
        const { width, height } = activeDisplayPass.resizeToDisplaySize(2);
        const maxDim = Math.max(width, height);
        const scaleX = width / maxDim;
        const scaleY = height / maxDim;

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, width, height);

        activeDisplayPass.use();
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, activeFbo.readTexture);

        const matEntry =
          RD_MATERIALS.find((m) => m.id === materialRef.current) ?? RD_MATERIALS[0];

        gl.uniform1i(activeDisplayPass.getUniform('uState'), 0);
        gl.uniform2f(activeDisplayPass.getUniform('uViewScale'), scaleX, scaleY);
        gl.uniform1i(activeDisplayPass.getUniform('uMaterial'), matEntry.shaderIndex);
        gl.uniform1i(activeDisplayPass.getUniform('uPack16'), pack16);

        activeDisplayPass.draw();
      };

      const reseed = (blank: boolean, feedVal: number, killVal: number) => {
        gl.useProgram(activeSeedProgram);
        gl.bindVertexArray(simVao);
        gl.viewport(0, 0, simRes, simRes);

        gl.uniform1i(seedLoc.uPack16, pack16);
        gl.uniform1f(seedLoc.uSeedSalt, seedSaltRef.current);
        gl.uniform1i(seedLoc.uBlank, blank ? 1 : 0);

        gl.bindFramebuffer(gl.FRAMEBUFFER, activeFbo.writeFramebuffer);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        activeFbo.swap();

        if (!blank) {
          // Pre-step 220 frames synchronously so opening & reset frames immediately bloom
          for (let i = 0; i < PRE_STEP_ITERATIONS; i++) {
            runSimStep(GRAY_SCOTT_DT, feedVal, killVal, null);
          }
        }

        renderDisplay();
      };

      controllerRef.current = {
        reseed,
        renderOnce: renderDisplay,
      };

      // Seed and pre-step 220 iterations synchronously on mount
      reseed(false, feedRef.current, killRef.current);

      const onResize = () => {
        renderDisplay();
      };
      const resizeObserver = new ResizeObserver(onResize);
      resizeObserver.observe(canvas);

      const tick = () => {
        rafId = requestAnimationFrame(tick);

        const queue = brushQueueRef.current;
        const fVal = feedRef.current;
        const kVal = killRef.current;

        if (!pausedRef.current) {
          for (let s = 0; s < substepsPerFrame; s++) {
            const seg = queue.length > 0 ? (queue.shift() ?? null) : null;
            runSimStep(GRAY_SCOTT_DT, fVal, kVal, seg);
          }
          // Drain any remaining coalesced pointer segments without dropping strokes
          while (queue.length > 0) {
            const seg = queue.shift() ?? null;
            runSimStep(0.0, fVal, kVal, seg);
          }
          renderDisplay();
        } else if (queue.length > 0) {
          // Allow direct ink sketching even while simulation motion is paused
          while (queue.length > 0) {
            const seg = queue.shift() ?? null;
            runSimStep(0.0, fVal, kVal, seg);
          }
          renderDisplay();
        }
      };

      rafId = requestAnimationFrame(tick);

      return () => {
        cancelAnimationFrame(rafId);
        resizeObserver.disconnect();
        controllerRef.current = null;
        if (seedProgram) gl.deleteProgram(seedProgram);
        if (simProgram) gl.deleteProgram(simProgram);
        if (simVao) gl.deleteVertexArray(simVao);
        fbo?.dispose();
        displayPass?.dispose();
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to initialize WebGL2 solver.';
      setWebglError(msg);
      return undefined;
    }
  }, []);

  const clientToSimUv = useCallback((clientX: number, clientY: number): [number, number] | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const sx = clamp((clientX - rect.left) / rect.width, 0, 1);
    const sy = clamp(1.0 - (clientY - rect.top) / rect.height, 0, 1);
    const maxDim = Math.max(rect.width, rect.height);
    const scaleX = rect.width / maxDim;
    const scaleY = rect.height / maxDim;

    return [(sx - 0.5) * scaleX + 0.5, (sy - 0.5) * scaleY + 0.5];
  }, []);

  const pushBrushSegment = useCallback((a: [number, number], b: [number, number]) => {
    if (brushQueueRef.current.length > 96) {
      brushQueueRef.current.shift();
    }
    brushQueueRef.current.push({
      ax: a[0],
      ay: a[1],
      bx: b[0],
      by: b[1],
      seed: Math.random() * 100,
    });
    isBlankRef.current = false;
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const pos = clientToSimUv(e.clientX, e.clientY);
      if (!pos) return;

      e.currentTarget.setPointerCapture(e.pointerId);
      activePointerIdRef.current = e.pointerId;
      lastSimPosRef.current = pos;
      pushBrushSegment(pos, pos);

      setIsDrawing(true);
      onInteractionChange?.(true);
    },
    [clientToSimUv, onInteractionChange, pushBrushSegment]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      const nativeEvt = e.nativeEvent;
      const events =
        typeof nativeEvt.getCoalescedEvents === 'function'
          ? nativeEvt.getCoalescedEvents()
          : [nativeEvt];
      const list = events.length > 0 ? events : [nativeEvt];

      for (const item of list) {
        const nextPos = clientToSimUv(item.clientX, item.clientY);
        if (!nextPos) continue;
        const prev = lastSimPosRef.current ?? nextPos;
        const dist = Math.hypot(nextPos[0] - prev[0], nextPos[1] - prev[1]);
        if (dist > 0.0006) {
          pushBrushSegment(prev, nextPos);
          lastSimPosRef.current = nextPos;
        }
      }
    },
    [clientToSimUv, pushBrushSegment]
  );

  const finishPointer = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      activePointerIdRef.current = null;
      lastSimPosRef.current = null;
      setIsDrawing(false);
      onInteractionChange?.(false);
    },
    [onInteractionChange]
  );

  if (webglError) {
    return (
      <div className="stage-loading" role="alert">
        <div>{webglError}</div>
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <canvas
        ref={canvasRef}
        className="exhibit-canvas"
        style={{ cursor: 'crosshair' }}
        aria-label="Interactive Gray-Scott reaction-diffusion drawing surface"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
      />

      <ExhibitHUD
        firstActionHint="Draw any stroke or initials onto the surface and watch it split and grow"
        paused={paused}
        onTogglePause={onTogglePause}
        onReset={handleReset}
        onOpenInfo={onOpenInfo}
        receded={isDrawing}
        primaryControls={
          <>
            <div className="hud-select-row" role="group" aria-label="Reaction-diffusion presets">
              {RD_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`hud-chip${activePresetId === p.id ? ' is-active' : ''}`}
                  onClick={() => handleSelectPreset(p.id)}
                  title={`${p.label} (F=${p.feed}, k=${p.kill})`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <label className="hud-slider-group" title="Feed rate F (Up / Down arrows)">
              <span className="hud-slider-label">Feed F</span>
              <input
                type="range"
                className="hud-range"
                min={FEED_MIN}
                max={FEED_MAX}
                step={PARAM_STEP}
                value={feed}
                aria-label="Feed rate F"
                onChange={(e) => setFeed(Number(e.target.value))}
              />
              <span className="hud-mono-val">{feed.toFixed(4)}</span>
            </label>

            <label className="hud-slider-group" title="Removal rate k (Left / Right arrows)">
              <span className="hud-slider-label">Kill k</span>
              <input
                type="range"
                className="hud-range"
                min={KILL_MIN}
                max={KILL_MAX}
                step={PARAM_STEP}
                value={kill}
                aria-label="Removal rate k"
                onChange={(e) => setKill(Number(e.target.value))}
              />
              <span className="hud-mono-val">{kill.toFixed(4)}</span>
            </label>
          </>
        }
        secondaryControls={
          <>
            <div className="hud-select-row" role="group" aria-label="Surface material">
              {RD_MATERIALS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`hud-chip${material === m.id ? ' is-active' : ''}`}
                  onClick={() => setMaterial(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="hud-btn"
              onClick={handleReseedCurrent}
              title="Re-seed organic bloom with current F and k"
            >
              <Sparkles size={13} />
              <span>Seed</span>
            </button>

            <button
              type="button"
              className="hud-btn"
              onClick={handleClear}
              title="Clear sheet to draw on a blank surface"
            >
              <Eraser size={13} />
              <span>Clear</span>
            </button>
          </>
        }
      />
    </div>
  );
}
