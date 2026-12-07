import { describe, expect, it } from 'vitest';
import {
  buildHopfPreset,
  computeProjectedHopfCircle,
  hopfPointOnS3,
  stereographicProject,
} from '../src/exhibits/hopf-fibration/hopfMath';

describe('Hopf Fibration mathematics', () => {
  it('places every fiber sample cleanly on the unit 3-sphere S^3', () => {
    for (const theta of [0.3, 0.9, 1.5, 2.2]) {
      for (const phi of [0, 1.1, 2.7, 5.1]) {
        for (const t of [0, 0.8, 2.3, 4.9]) {
          const p = hopfPointOnS3(theta, phi, t);
          const normSq = p.x1 * p.x1 + p.x2 * p.x2 + p.x3 * p.x3 + p.x4 * p.x4;
          expect(normSq).toBeCloseTo(1, 10);
        }
      }
    }
  });

  it('stereographically projects Hopf fibers onto exact Euclidean circles in R^3', () => {
    const circle = computeProjectedHopfCircle(1.05, 1.7);
    expect(Number.isFinite(circle.radius)).toBe(true);
    expect(circle.radius).toBeGreaterThan(0.2);

    for (let i = 0; i < 16; i++) {
      const t = (i / 16) * Math.PI * 2;
      const pt = stereographicProject(hopfPointOnS3(1.05, 1.7, t));
      const distToCenter = pt.distanceTo(circle.center);
      expect(distToCenter).toBeCloseTo(circle.radius, 5);
      const planeOffset = Math.abs(pt.clone().sub(circle.center).dot(circle.normal));
      expect(planeOffset).toBeLessThan(1e-5);
    }
  });

  it('produces finite circles for all default presets', () => {
    for (const preset of ['nested-tori', 'meridian-ribbon', 'golden-spiral', 'linked-pair'] as const) {
      const pts = buildHopfPreset(preset);
      expect(pts.length).toBeGreaterThanOrEqual(2);
      for (const pt of pts) {
        const circle = computeProjectedHopfCircle(pt.theta, pt.phi);
        expect(Number.isFinite(circle.radius)).toBe(true);
        expect(circle.radius).toBeLessThan(20);
      }
    }
  });
});
