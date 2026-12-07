import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Plus, Undo2 } from 'lucide-react';
import { ExhibitHUD } from '../../components/ExhibitHUD';
import { cAbs, cSub, clamp, type Complex } from '../../engine/math';
import { WebGL2FullscreenPass } from '../../engine/webgl2';
import type { ExhibitProps } from '../types';
import {
  DEFAULT_DOMAIN_CENTER,
  DEFAULT_DOMAIN_SCALE,
  MAGNETIC_HALO_RADIUS,
  MAGNETIC_SNAP_RADIUS,
  MAX_USER_FACTORS,
  SHADER_MAX_FACTORS,
  buildDomainPreset,
  createMarkerId,
  domainComplexToScreen,
  domainScreenToComplex,
  findMagneticPartner,
  formatRationalFormula,
  pickNewFactorPosition,
  type CancelledPair,
  type ComplexMarker,
  type DomainPresetId,
  type DomainViewport,
  type MarkerKind,
} from './domainMath';
import { DOMAIN_COLORING_FRAGMENT_SHADER } from './domainShader';

interface DragMarkerState {
  id: string;
  kind: MarkerKind;
  pointerId: number;
  offset: Complex;
}

const ZERO_RING_COLOR = '#9ce8ff';
const POLE_CROSS_COLOR = '#ffbfa3';

export default function DomainColoringExhibit({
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

  const [preset, setPreset] = useState<DomainPresetId>('dipole');
  const initialFactorState = useMemo(() => buildDomainPreset('dipole'), []);
  const [zeros, setZeros] = useState<ComplexMarker[]>(initialFactorState.zeros);
  const [poles, setPoles] = useState<ComplexMarker[]>(initialFactorState.poles);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialFactorState.zeros[0]?.id ?? null
  );
  const [cancelledPairs, setCancelledPairs] = useState<CancelledPair[]>([]);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [svgFlashList, setSvgFlashList] = useState<Array<{ key: number; pos: Complex }>>([]);

  const dragRef = useRef<DragMarkerState | null>(null);
  const zerosRef = useRef<ComplexMarker[]>(zeros);
  zerosRef.current = zeros;
  const polesRef = useRef<ComplexMarker[]>(poles);
  polesRef.current = poles;
  const reducedMotionRef = useRef<boolean>(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  const shaderFlashRef = useRef<{ center: Complex; startMs: number } | null>(null);
  const flashKeyCounterRef = useRef<number>(1);

  const viewTransform: DomainViewport = useMemo(
    () => ({
      width: Math.max(1, viewport.width),
      height: Math.max(1, viewport.height),
      center: DEFAULT_DOMAIN_CENTER,
      scale: DEFAULT_DOMAIN_SCALE,
    }),
    [viewport.width, viewport.height]
  );

  const clampToPlane = useCallback(
    (pt: Complex): Complex => {
      const minDim = Math.max(1, Math.min(viewTransform.width, viewTransform.height));
      const maxRe = (viewTransform.width / minDim) * viewTransform.scale * 0.91;
      const maxIm = (viewTransform.height / minDim) * viewTransform.scale * 0.86;
      return {
        re: clamp(pt.re, -maxRe, maxRe),
        im: clamp(pt.im, -maxIm, maxIm),
      };
    },
    [viewTransform]
  );

  const triggerHarmonicCancellation = useCallback(
    (zeroMarker: ComplexMarker, poleMarker: ComplexMarker, snapPosition: Complex) => {
      setZeros((prev) => prev.filter((z) => z.id !== zeroMarker.id));
      setPoles((prev) => prev.filter((p) => p.id !== poleMarker.id));
      setCancelledPairs((prev) => [
        ...prev,
        {
          id: `cancel-${Date.now()}-${flashKeyCounterRef.current}`,
          position: snapPosition,
          zeroZ: zeroMarker.z,
          poleZ: poleMarker.z,
        },
      ]);
      setSelectedId(null);
      setActiveDragId(null);

      if (!reducedMotionRef.current) {
        shaderFlashRef.current = {
          center: snapPosition,
          startMs: performance.now(),
        };
        const key = (flashKeyCounterRef.current += 1);
        setSvgFlashList((prev) => [...prev.slice(-3), { key, pos: snapPosition }]);
      }
    },
    []
  );

  const applyPreset = useCallback((nextPreset: DomainPresetId) => {
    const built = buildDomainPreset(nextPreset);
    setPreset(nextPreset);
    setZeros(built.zeros);
    setPoles(built.poles);
    setCancelledPairs([]);
    setSelectedId(built.zeros[0]?.id ?? built.poles[0]?.id ?? null);
    setActiveDragId(null);
    dragRef.current = null;
    shaderFlashRef.current = null;
  }, []);

  // Respond to global Reset shortcut (R)
  useEffect(() => {
    if (resetToken === 0) return;
    applyPreset('dipole');
  }, [resetToken, applyPreset]);

  // Observe container dimensions
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const update = () => {
      setViewport({
        width: container.clientWidth || window.innerWidth,
        height: container.clientHeight || window.innerHeight,
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Initialize WebGL2 domain-coloring shader pass
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let pass: WebGL2FullscreenPass;
    try {
      pass = new WebGL2FullscreenPass(canvas, {
        fragmentShader: DOMAIN_COLORING_FRAGMENT_SHADER,
      });
      passRef.current = pass;
    } catch (err) {
      setGlError(err instanceof Error ? err.message : 'WebGL2 initialization failed.');
      return;
    }

    const zerosBuf = new Float32Array(SHADER_MAX_FACTORS * 2);
    const polesBuf = new Float32Array(SHADER_MAX_FACTORS * 2);

    let rafId = 0;

    const renderFrame = (now: number) => {
      rafId = requestAnimationFrame(renderFrame);

      const { width, height } = pass.resizeToDisplaySize(2);
      const gl = pass.gl;
      pass.use();

      const uRes = pass.getUniform('uResolution');
      const uCenter = pass.getUniform('uCenter');
      const uScale = pass.getUniform('uScale');
      const uZeroCount = pass.getUniform('uZeroCount');
      const uZerosLoc = pass.getUniform('uZeros[0]') ?? pass.getUniform('uZeros');
      const uPoleCount = pass.getUniform('uPoleCount');
      const uPolesLoc = pass.getUniform('uPoles[0]') ?? pass.getUniform('uPoles');
      const uFlashCenter = pass.getUniform('uFlashCenter');
      const uFlashAge = pass.getUniform('uFlashAge');

      if (uRes) gl.uniform2f(uRes, width, height);
      if (uCenter) gl.uniform2f(uCenter, DEFAULT_DOMAIN_CENTER.re, DEFAULT_DOMAIN_CENTER.im);
      if (uScale) gl.uniform1f(uScale, DEFAULT_DOMAIN_SCALE);

      const currentZeros = zerosRef.current;
      const zCount = Math.min(currentZeros.length, SHADER_MAX_FACTORS);
      zerosBuf.fill(0);
      for (let i = 0; i < zCount; i++) {
        zerosBuf[i * 2] = currentZeros[i].z.re;
        zerosBuf[i * 2 + 1] = currentZeros[i].z.im;
      }
      if (uZeroCount) gl.uniform1i(uZeroCount, zCount);
      if (uZerosLoc) gl.uniform2fv(uZerosLoc, zerosBuf);

      const currentPoles = polesRef.current;
      const pCount = Math.min(currentPoles.length, SHADER_MAX_FACTORS);
      polesBuf.fill(0);
      for (let i = 0; i < pCount; i++) {
        polesBuf[i * 2] = currentPoles[i].z.re;
        polesBuf[i * 2 + 1] = currentPoles[i].z.im;
      }
      if (uPoleCount) gl.uniform1i(uPoleCount, pCount);
      if (uPolesLoc) gl.uniform2fv(uPolesLoc, polesBuf);

      const flash = shaderFlashRef.current;
      if (flash) {
        const age = (now - flash.startMs) / 850;
        if (age >= 1.0) {
          shaderFlashRef.current = null;
          if (uFlashAge) gl.uniform1f(uFlashAge, -1.0);
        } else {
          if (uFlashCenter) gl.uniform2f(uFlashCenter, flash.center.re, flash.center.im);
          if (uFlashAge) gl.uniform1f(uFlashAge, age);
        }
      } else if (uFlashAge) {
        gl.uniform1f(uFlashAge, -1.0);
      }

      pass.draw();
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      pass.dispose();
      passRef.current = null;
    };
  }, []);

  const handleAddFactor = useCallback(
    (kind: MarkerKind) => {
      const currentZ = zerosRef.current;
      const currentP = polesRef.current;
      if (kind === 'zero' && currentZ.length >= MAX_USER_FACTORS) return;
      if (kind === 'pole' && currentP.length >= MAX_USER_FACTORS) return;

      const pos = clampToPlane(pickNewFactorPosition(kind, currentZ, currentP));
      const newMarker: ComplexMarker = {
        id: createMarkerId(kind),
        kind,
        z: pos,
      };
      if (kind === 'zero') {
        setZeros((prev) => [...prev, newMarker]);
      } else {
        setPoles((prev) => [...prev, newMarker]);
      }
      setSelectedId(newMarker.id);
    },
    [clampToPlane]
  );

  const handleRestorePair = useCallback(() => {
    setCancelledPairs((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      const offset = 0.26;
      const zPos = clampToPlane({
        re: last.position.re - offset,
        im: last.position.im,
      });
      const pPos = clampToPlane({
        re: last.position.re + offset,
        im: last.position.im,
      });

      const restoredZero: ComplexMarker = {
        id: createMarkerId('zero'),
        kind: 'zero',
        z: zPos,
      };
      const restoredPole: ComplexMarker = {
        id: createMarkerId('pole'),
        kind: 'pole',
        z: pPos,
      };

      setZeros((zList) =>
        zList.length < SHADER_MAX_FACTORS ? [...zList, restoredZero] : zList
      );
      setPoles((pList) =>
        pList.length < SHADER_MAX_FACTORS ? [...pList, restoredPole] : pList
      );
      setSelectedId(restoredZero.id);

      return prev.slice(0, -1);
    });
  }, [clampToPlane]);

  // Keyboard: Arrow keys nudge selected marker (with magnetic snap check)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        return;
      }

      const allMarkers = [...zerosRef.current, ...polesRef.current];
      if (allMarkers.length === 0) return;

      let active = allMarkers.find((m) => m.id === selectedId) ?? allMarkers[0];
      if (selectedId !== active.id) {
        setSelectedId(active.id);
      }

      e.preventDefault();
      const step = e.shiftKey ? 0.02 : 0.055;
      let dRe = 0;
      let dIm = 0;
      if (e.key === 'ArrowLeft') dRe = -step;
      if (e.key === 'ArrowRight') dRe = step;
      if (e.key === 'ArrowUp') dIm = step;
      if (e.key === 'ArrowDown') dIm = -step;

      const nextZ = clampToPlane({
        re: active.z.re + dRe,
        im: active.z.im + dIm,
      });
      const updatedMarker: ComplexMarker = { ...active, z: nextZ };

      const magnetic = findMagneticPartner(
        updatedMarker,
        zerosRef.current,
        polesRef.current,
        MAGNETIC_SNAP_RADIUS
      );
      if (magnetic) {
        const zeroM = updatedMarker.kind === 'zero' ? updatedMarker : magnetic.partner;
        const poleM = updatedMarker.kind === 'pole' ? updatedMarker : magnetic.partner;
        triggerHarmonicCancellation(zeroM, poleM, magnetic.partner.z);
        return;
      }

      if (updatedMarker.kind === 'zero') {
        setZeros((prev) => prev.map((m) => (m.id === updatedMarker.id ? updatedMarker : m)));
      } else {
        setPoles((prev) => prev.map((m) => (m.id === updatedMarker.id ? updatedMarker : m)));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clampToPlane, selectedId, triggerHarmonicCancellation]);

  const pointerToWorld = useCallback(
    (e: ReactPointerEvent<SVGElement>): Complex => {
      const container = containerRef.current;
      const rect = container
        ? container.getBoundingClientRect()
        : e.currentTarget.getBoundingClientRect();
      return domainScreenToComplex(e.clientX - rect.left, e.clientY - rect.top, viewTransform);
    },
    [viewTransform]
  );

  const startMarkerDrag = useCallback(
    (marker: ComplexMarker, e: ReactPointerEvent<SVGGElement>) => {
      e.stopPropagation();
      e.preventDefault();
      const svg = e.currentTarget.ownerSVGElement;
      svg?.setPointerCapture(e.pointerId);
      const pointerZ = pointerToWorld(e);
      dragRef.current = {
        id: marker.id,
        kind: marker.kind,
        pointerId: e.pointerId,
        offset: cSub(marker.z, pointerZ),
      };
      setSelectedId(marker.id);
      setActiveDragId(marker.id);
      onInteractionChange?.(true);
    },
    [onInteractionChange, pointerToWorld]
  );

  const handleSvgPointerMove = useCallback(
    (e: ReactPointerEvent<SVGSVGElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;

      const pointerZ = pointerToWorld(e);
      const nextZ = clampToPlane({
        re: pointerZ.re + drag.offset.re,
        im: pointerZ.im + drag.offset.im,
      });

      const updatedMarker: ComplexMarker = {
        id: drag.id,
        kind: drag.kind,
        z: nextZ,
      };

      const magnetic = findMagneticPartner(
        updatedMarker,
        zerosRef.current,
        polesRef.current,
        MAGNETIC_HALO_RADIUS
      );

      // Immediate snap & algebraic cancellation when dragged inside MAGNETIC_SNAP_RADIUS (< 0.08)
      if (magnetic && magnetic.withinImmediateSnap) {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        dragRef.current = null;
        onInteractionChange?.(false);

        const zeroM = updatedMarker.kind === 'zero' ? updatedMarker : magnetic.partner;
        const poleM = updatedMarker.kind === 'pole' ? updatedMarker : magnetic.partner;
        triggerHarmonicCancellation(zeroM, poleM, magnetic.partner.z);
        return;
      }

      if (drag.kind === 'zero') {
        setZeros((prev) => prev.map((m) => (m.id === drag.id ? updatedMarker : m)));
      } else {
        setPoles((prev) => prev.map((m) => (m.id === drag.id ? updatedMarker : m)));
      }
    },
    [clampToPlane, onInteractionChange, pointerToWorld, triggerHarmonicCancellation]
  );

  const handleSvgPointerUp = useCallback(
    (e: ReactPointerEvent<SVGSVGElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;

      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      // Check if released inside soft magnetic halo (< 0.14): snap & cancel on release!
      const activeList = drag.kind === 'zero' ? zerosRef.current : polesRef.current;
      const activeMarker = activeList.find((m) => m.id === drag.id);
      if (activeMarker) {
        const magnetic = findMagneticPartner(
          activeMarker,
          zerosRef.current,
          polesRef.current,
          MAGNETIC_HALO_RADIUS
        );
        if (magnetic) {
          const zeroM = activeMarker.kind === 'zero' ? activeMarker : magnetic.partner;
          const poleM = activeMarker.kind === 'pole' ? activeMarker : magnetic.partner;
          dragRef.current = null;
          onInteractionChange?.(false);
          triggerHarmonicCancellation(zeroM, poleM, magnetic.partner.z);
          return;
        }
      }

      dragRef.current = null;
      setActiveDragId(null);
      onInteractionChange?.(false);
    },
    [onInteractionChange, triggerHarmonicCancellation]
  );

  // Active magnetic halo state for live SVG attraction cue
  const activeMagnetic = useMemo(() => {
    if (!activeDragId) return null;
    const dragged =
      zeros.find((m) => m.id === activeDragId) ?? poles.find((m) => m.id === activeDragId);
    if (!dragged) return null;
    const found = findMagneticPartner(dragged, zeros, poles, MAGNETIC_HALO_RADIUS);
    if (!found) return null;
    return {
      dragged,
      partner: found.partner,
      distance: found.distance,
    };
  }, [activeDragId, poles, zeros]);

  const formulaText = useMemo(
    () =>
      formatRationalFormula(
        zeros.map((m) => m.z),
        poles.map((m) => m.z)
      ),
    [poles, zeros]
  );

  // Detect coinciding same-kind markers (e.g. Double Vortex) so top medallion displays multiplicity badge (x2)
  const multiplicityBadgeById = useMemo(() => {
    const badges = new Map<string, number>();
    const computeForList = (list: ComplexMarker[]) => {
      const visited = new Set<string>();
      for (let i = list.length - 1; i >= 0; i--) {
        if (visited.has(list[i].id)) continue;
        let count = 1;
        visited.add(list[i].id);
        for (let j = 0; j < i; j++) {
          if (cAbs(cSub(list[i].z, list[j].z)) < 0.028) {
            count += 1;
            visited.add(list[j].id);
          }
        }
        if (count > 1) {
          badges.set(list[i].id, count);
        }
      }
    };
    computeForList(zeros);
    computeForList(poles);
    return badges;
  }, [poles, zeros]);

  const minScreenDim = Math.max(1, Math.min(viewTransform.width, viewTransform.height));
  const haloRadiusPx = (MAGNETIC_HALO_RADIUS / viewTransform.scale) * (0.5 * minScreenDim);

  const presetItems = useMemo(
    () => [
      { id: 'dipole' as const, label: 'Dipole' },
      { id: 'cubic-pinwheel' as const, label: 'Cubic Pinwheel' },
      { id: 'quadrupole' as const, label: 'Quadrupole' },
      { id: 'double-vortex' as const, label: 'Double Vortex' },
    ],
    []
  );

  const isConstantCalm = zeros.length === 0 && poles.length === 0;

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
        .domain-formula-chip {
          position: fixed;
          top: max(66px, calc(env(safe-area-inset-top) + 56px));
          left: max(16px, env(safe-area-inset-left));
          max-width: min(560px, calc(100vw - 32px));
          z-index: 22;
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 10px 15px;
          border-radius: 14px;
          pointer-events: none;
          font-family: var(--font-mono);
        }
        .domain-formula-eq {
          font-size: 12.5px;
          color: var(--text-primary);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .domain-formula-sub {
          font-size: 11px;
          color: var(--text-secondary);
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .domain-marker {
          cursor: grab;
          outline: none;
          transition: filter 0.15s ease;
        }
        .domain-marker:hover,
        .domain-marker:focus-visible {
          filter: brightness(1.18) drop-shadow(0 0 9px rgba(226, 189, 118, 0.65));
        }
        .domain-marker:active {
          cursor: grabbing;
        }
        @keyframes domainHarmonicBurst {
          0% {
            r: 8px;
            opacity: 0.95;
            stroke-width: 2.8px;
          }
          100% {
            r: 92px;
            opacity: 0;
            stroke-width: 0.5px;
          }
        }
        .domain-harmonic-ring {
          animation: domainHarmonicBurst 0.82s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @media (max-width: 680px) {
          .domain-formula-chip {
            top: max(54px, calc(env(safe-area-inset-top) + 46px));
            left: max(10px, env(safe-area-inset-left));
            max-width: calc(100vw - 20px);
            padding: 8px 11px;
          }
          .domain-formula-eq {
            font-size: 11px;
          }
          .domain-formula-sub {
            font-size: 10px;
          }
        }
      `}</style>

      <canvas
        ref={canvasRef}
        className="exhibit-canvas"
        aria-label="Complex rational function domain coloring interference field"
      />

      {glError && (
        <div className="stage-loading" style={{ position: 'absolute', inset: 0 }}>
          <div>{glError}</div>
        </div>
      )}

      {/* Interactive SVG Medallion Overlay */}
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
        }}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handleSvgPointerUp}
        onPointerCancel={handleSvgPointerUp}
        onPointerDown={() => setSelectedId(null)}
        aria-label="Draggable Zero and Pole medallions on the complex plane"
      >
        {/* Soft Magnetic Snap Attraction Halo when Zero & Pole approach (< 0.14) */}
        {activeMagnetic && (() => {
          const p1 = domainComplexToScreen(activeMagnetic.dragged.z, viewTransform);
          const p2 = domainComplexToScreen(activeMagnetic.partner.z, viewTransform);
          return (
            <g pointerEvents="none">
              <circle
                cx={p2.x}
                cy={p2.y}
                r={haloRadiusPx}
                fill="rgba(226, 189, 118, 0.12)"
                stroke="#f5deb0"
                strokeWidth={1.6}
                strokeDasharray="4 4"
              />
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="#f6e3ba"
                strokeWidth={2}
                strokeDasharray="3 3"
              />
            </g>
          );
        })()}

        {/* Harmonic Cancellation Ring Bursts */}
        {!reducedMotion &&
          svgFlashList.map((flash) => {
            const pt = domainComplexToScreen(flash.pos, viewTransform);
            return (
              <circle
                key={`harmonic-${flash.key}`}
                className="domain-harmonic-ring"
                cx={pt.x}
                cy={pt.y}
                r={12}
                fill="none"
                stroke="#f8e5bd"
                pointerEvents="none"
              />
            );
          })}

        {/* Draggable Pole (x) Medallions */}
        {poles.map((pole, idx) => {
          const pt = domainComplexToScreen(pole.z, viewTransform);
          const isSelected = selectedId === pole.id;
          const mult = multiplicityBadgeById.get(pole.id);
          return (
            <g
              key={pole.id}
              className="domain-marker"
              transform={`translate(${pt.x.toFixed(2)}, ${pt.y.toFixed(2)})`}
              onPointerDown={(e) => startMarkerDrag(pole, e)}
              onFocus={() => setSelectedId(pole.id)}
              tabIndex={0}
              role="button"
              aria-label={`Pole ${idx + 1} at ${pole.z.re.toFixed(2)} + ${pole.z.im.toFixed(2)}i`}
            >
              <circle r={24} fill="transparent" />
              {isSelected && (
                <circle
                  r={19}
                  fill="none"
                  stroke="#e2bd76"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                />
              )}
              <circle
                r={14.5}
                fill="rgba(20, 11, 14, 0.90)"
                stroke={isSelected ? '#e2bd76' : POLE_CROSS_COLOR}
                strokeWidth={1.8}
              />
              <line
                x1={-5.2}
                y1={-5.2}
                x2={5.2}
                y2={5.2}
                stroke={POLE_CROSS_COLOR}
                strokeWidth={2.2}
                strokeLinecap="round"
                pointerEvents="none"
              />
              <line
                x1={-5.2}
                y1={5.2}
                x2={5.2}
                y2={-5.2}
                stroke={POLE_CROSS_COLOR}
                strokeWidth={2.2}
                strokeLinecap="round"
                pointerEvents="none"
              />
              {mult && mult > 1 && (
                <g transform="translate(12, -12)" pointerEvents="none">
                  <circle r={8} fill="#14100d" stroke="#e2bd76" strokeWidth={1.3} />
                  <text
                    x={0}
                    y={0.8}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill="#f6dfad"
                    fontFamily="var(--font-mono)"
                    fontSize={9.5}
                    fontWeight={700}
                  >
                    ×{mult}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Draggable Zero (o) Medallions */}
        {zeros.map((zero, idx) => {
          const pt = domainComplexToScreen(zero.z, viewTransform);
          const isSelected = selectedId === zero.id;
          const mult = multiplicityBadgeById.get(zero.id);
          return (
            <g
              key={zero.id}
              className="domain-marker"
              transform={`translate(${pt.x.toFixed(2)}, ${pt.y.toFixed(2)})`}
              onPointerDown={(e) => startMarkerDrag(zero, e)}
              onFocus={() => setSelectedId(zero.id)}
              tabIndex={0}
              role="button"
              aria-label={`Zero ${idx + 1} at ${zero.z.re.toFixed(2)} + ${zero.z.im.toFixed(2)}i`}
            >
              <circle r={24} fill="transparent" />
              {isSelected && (
                <circle
                  r={19}
                  fill="none"
                  stroke="#e2bd76"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                />
              )}
              <circle
                r={14.5}
                fill="rgba(7, 11, 17, 0.90)"
                stroke={isSelected ? '#e2bd76' : ZERO_RING_COLOR}
                strokeWidth={1.8}
              />
              <circle
                r={6.0}
                fill="none"
                stroke={ZERO_RING_COLOR}
                strokeWidth={2.2}
                pointerEvents="none"
              />
              {mult && mult > 1 && (
                <g transform="translate(12, -12)" pointerEvents="none">
                  <circle r={8} fill="#0b1118" stroke="#e2bd76" strokeWidth={1.3} />
                  <text
                    x={0}
                    y={0.8}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill="#f6dfad"
                    fontFamily="var(--font-mono)"
                    fontSize={9.5}
                    fontWeight={700}
                  >
                    ×{mult}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>

      {/* Monospace Algebraic Formula Chip */}
      <div className="domain-formula-chip museum-plate" aria-live="polite">
        <div className="domain-formula-eq" title={formulaText}>
          {formulaText}
        </div>
        <div className="domain-formula-sub">
          {activeMagnetic ? (
            <span style={{ color: 'var(--accent-gold)' }}>
              Magnetic halo active: release or pull closer to cancel (z - a)/(z - a) = 1
            </span>
          ) : isConstantCalm ? (
            <span style={{ color: 'var(--accent-gold)' }}>
              Opposing swirls cancelled flat · f(z) ≡ 1 everywhere
            </span>
          ) : (
            <>
              <span style={{ color: ZERO_RING_COLOR }}>
                ○ {zeros.length} {zeros.length === 1 ? 'zero' : 'zeros'} (+1)
              </span>
              <span style={{ color: 'var(--text-muted)' }}>·</span>
              <span style={{ color: POLE_CROSS_COLOR }}>
                × {poles.length} {poles.length === 1 ? 'pole' : 'poles'} (−1)
              </span>
              {cancelledPairs.length > 0 && (
                <>
                  <span style={{ color: 'var(--text-muted)' }}>·</span>
                  <span style={{ color: 'var(--accent-gold)' }}>
                    {cancelledPairs.length} cancelled
                  </span>
                </>
              )}
            </>
          )}
        </div>
      </div>

      <ExhibitHUD
        firstActionHint={
          isConstantCalm
            ? 'All factors cancelled into smooth flat calm: tap Restore Pair or add a Zero or Pole'
            : 'Drag any Zero (○) onto a Pole (×) until their opposing color swirls snap and cancel flat'
        }
        paused={paused}
        onTogglePause={onTogglePause}
        onReset={() => applyPreset('dipole')}
        onOpenInfo={onOpenInfo}
        showPause={false}
        primaryControls={
          <>
            {cancelledPairs.length > 0 && (
              <button
                type="button"
                className="hud-btn is-primary"
                onClick={handleRestorePair}
                title="Restore the most recently cancelled Zero-Pole pair"
              >
                <Undo2 size={14} />
                <span>
                  Restore Pair{cancelledPairs.length > 1 ? ` (${cancelledPairs.length})` : ''}
                </span>
              </button>
            )}
            <button
              type="button"
              className="hud-btn"
              onClick={() => handleAddFactor('zero')}
              disabled={zeros.length >= MAX_USER_FACTORS}
              title="Add a Zero factor (up to 6)"
            >
              <Plus size={13} />
              <span style={{ color: ZERO_RING_COLOR }}>○</span>
              <span>Zero</span>
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={() => handleAddFactor('pole')}
              disabled={poles.length >= MAX_USER_FACTORS}
              title="Add a Pole factor (up to 6)"
            >
              <Plus size={13} />
              <span style={{ color: POLE_CROSS_COLOR }}>×</span>
              <span>Pole</span>
            </button>
          </>
        }
        secondaryControls={
          <div className="hud-select-row" role="group" aria-label="Rational function presets">
            {presetItems.map((item) => (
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
