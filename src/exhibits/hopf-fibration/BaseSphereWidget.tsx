import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { hopfColorFromS2, type S2Point } from './hopfMath';

interface BaseSphereWidgetProps {
  points: S2Point[];
  selectedIds: string[];
  onAddPoint: (pt: S2Point) => void;
  onStartStroke?: () => void;
}

export function BaseSphereWidget({
  points,
  selectedIds,
  onAddPoint,
  onStartStroke,
}: BaseSphereWidgetProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [backHemisphere, setBackHemisphere] = useState(false);
  const draggingRef = useRef(false);
  const lastAddPosRef = useRef<{ theta: number; phi: number } | null>(null);
  const strokeCounterRef = useRef(0);

  // Project S^2 point to 2D widget coordinates with north pole up, viewed along +Z (or -Z)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = canvas.clientWidth || 124;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);

    const cx = size * 0.5;
    const cy = size * 0.5;
    const r = size * 0.42;

    // Translucent obsidian-glass sphere backdrop
    const sphereGrad = ctx.createRadialGradient(
      cx - r * 0.32,
      cy - r * 0.34,
      r * 0.08,
      cx,
      cy,
      r
    );
    sphereGrad.addColorStop(0, 'rgba(98, 126, 168, 0.32)');
    sphereGrad.addColorStop(0.58, 'rgba(20, 26, 40, 0.85)');
    sphereGrad.addColorStop(1, 'rgba(8, 10, 16, 0.96)');

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = sphereGrad;
    ctx.fill();

    // Subtle latitude/longitude graticule
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.lineWidth = 0.8;
    for (const latFrac of [-0.5, 0, 0.5]) {
      const ry = Math.sqrt(1 - latFrac * latFrac) * r;
      const yOff = cy - latFrac * r;
      ctx.beginPath();
      ctx.ellipse(cx, yOff, ry, ry * 0.22, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.38, r, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Outer glass rim
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(226, 189, 118, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Draw S^2 fiber base points sorted back-to-front
    const yawOffset = backHemisphere ? Math.PI : 0;
    const projected = points.map((pt) => {
      const sinT = Math.sin(pt.theta);
      const x = sinT * Math.sin(pt.phi + yawOffset);
      const y = Math.cos(pt.theta);
      const z = sinT * Math.cos(pt.phi + yawOffset);
      return { pt, x, y, z };
    });
    projected.sort((a, b) => a.z - b.z);

    for (const item of projected) {
      const px = cx + item.x * r;
      const py = cy - item.y * r;
      const isSelected = selectedIds.includes(item.pt.id);
      const front = item.z >= -0.05;
      const alpha = isSelected ? 1 : front ? 0.95 : 0.22;
      const radius = isSelected ? 4.4 : front ? 2.8 : 2.1;
      const [cr, cg, cb] = item.pt.color;

      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${Math.round(cr * 255)}, ${Math.round(cg * 255)}, ${Math.round(cb * 255)}, ${alpha})`;
      ctx.fill();

      if (isSelected) {
        ctx.beginPath();
        ctx.arc(px, py, radius + 2.4, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
  }, [points, selectedIds, backHemisphere]);

  const mapPointerToS2 = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const cx = rect.width * 0.5;
    const cy = rect.height * 0.5;
    const r = rect.width * 0.42;

    let nx = (clientX - rect.left - cx) / r;
    let ny = -(clientY - rect.top - cy) / r;
    const d2 = nx * nx + ny * ny;
    if (d2 > 1) {
      const inv = 1 / Math.sqrt(d2);
      nx *= inv;
      ny *= inv;
    }
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    const theta = Math.max(0.2, Math.min(Math.PI - 0.42, Math.acos(Math.max(-1, Math.min(1, ny)))));
    let phi = Math.atan2(nx, nz);
    if (backHemisphere) {
      phi += Math.PI;
    }
    phi = ((phi % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    return { theta, phi };
  };

  const emitPoint = (clientX: number, clientY: number, force = false) => {
    const mapped = mapPointerToS2(clientX, clientY);
    if (!mapped) return;

    const prev = lastAddPosRef.current;
    if (!force && prev) {
      const dTheta = mapped.theta - prev.theta;
      const dPhi = Math.atan2(
        Math.sin(mapped.phi - prev.phi),
        Math.cos(mapped.phi - prev.phi)
      );
      if (Math.hypot(dTheta, dPhi) < 0.085) {
        return;
      }
    }

    lastAddPosRef.current = mapped;
    strokeCounterRef.current += 1;
    onAddPoint({
      id: `drawn-${Date.now()}-${strokeCounterRef.current}`,
      theta: mapped.theta,
      phi: mapped.phi,
      color: hopfColorFromS2(mapped.theta, mapped.phi),
    });
  };

  return (
    <div className="hopf-globe-card">
      <div
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: 9.5,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: 'var(--text-secondary)',
        }}
      >
        Base Globe S^2
      </div>

      <canvas
        ref={canvasRef}
        aria-label="Draw on the S^2 base sphere to add Hopf rings"
        className="hopf-globe-canvas"
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingRef.current = true;
          lastAddPosRef.current = null;
          onStartStroke?.();
          emitPoint(e.clientX, e.clientY, true);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          e.stopPropagation();
          emitPoint(e.clientX, e.clientY, false);
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          lastAddPosRef.current = null;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
      />

      <button
        type="button"
        className="hud-chip"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          fontSize: 11,
          color: 'var(--text-secondary)',
        }}
        onClick={() => setBackHemisphere((v) => !v)}
        title="Flip base sphere between front and far hemisphere"
      >
        <RefreshCw size={11} />
        <span>{backHemisphere ? 'Far Side' : 'Front Side'}</span>
      </button>
    </div>
  );
}
