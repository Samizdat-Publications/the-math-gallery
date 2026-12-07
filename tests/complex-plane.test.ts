import { describe, expect, it } from 'vitest';
import { c, cAbs, cSub, type Complex } from '../src/engine/math';
import {
  buildNewtonRootPreset,
  complexToScreen,
  computeNewtonOrbit,
  dropPairAroundPoint,
  findBoundaryPair,
  screenToComplex,
  type CubicRoots,
} from '../src/exhibits/newton-basins/newtonMath';
import {
  MAGNETIC_HALO_RADIUS,
  MAGNETIC_SNAP_RADIUS,
  buildDomainPreset,
  cancelMatchingZeroPolePair,
  domainComplexToScreen,
  domainScreenToComplex,
  evaluateRational,
  findMagneticPartner,
  formatRationalFormula,
} from '../src/exhibits/domain-coloring/domainMath';

describe('Exhibit 06: Complex Newton Basins mathematics', () => {
  it('converges computeNewtonOrbit to the expected root across cubic configurations', () => {
    const presets = ['equilateral', 'asymmetric', 'close-pair'] as const;

    for (const preset of presets) {
      const roots = buildNewtonRootPreset(preset);
      ([0, 1, 2] as const).forEach((expectedIndex) => {
        const root = roots[expectedIndex];
        const perturbed = c(root.re + 0.09, root.im - 0.07);
        const orbit = computeNewtonOrbit(perturbed, roots, 64);

        expect(orbit.converged).toBe(true);
        expect(orbit.rootIndex).toBe(expectedIndex);
        const lastPoint = orbit.points[orbit.points.length - 1];
        expect(cAbs(cSub(lastPoint, root))).toBeLessThan(1e-5);
      });
    }
  });

  it('places findBoundaryPair within dist < 0.02 (~0.008) straddling two distinct root basins', () => {
    const configurations: CubicRoots[] = [
      buildNewtonRootPreset('equilateral'),
      buildNewtonRootPreset('asymmetric'),
      buildNewtonRootPreset('close-pair'),
      [c(0.85, 0.75), c(-1.15, 0.25), c(0.15, -1.05)],
      [c(-0.9, -0.4), c(0.1, 0.8), c(1.2, -0.2)],
    ];

    for (const roots of configurations) {
      const pair = findBoundaryPair(roots, 0.008);
      const dist = cAbs(cSub(pair.pinB, pair.pinA));

      expect(dist).toBeGreaterThan(1e-5);
      expect(dist).toBeLessThan(0.02);

      const orbA = computeNewtonOrbit(pair.pinA, roots, 64);
      const orbB = computeNewtonOrbit(pair.pinB, roots, 64);

      expect(orbA.converged).toBe(true);
      expect(orbB.converged).toBe(true);
      expect(orbA.rootIndex).not.toBe(-1);
      expect(orbB.rootIndex).not.toBe(-1);
      expect(orbA.rootIndex).not.toBe(orbB.rootIndex);
    }
  });

  it('drops a nearby pair around an arbitrary tap point and preserves conformal screen mapping', () => {
    const roots = buildNewtonRootPreset('equilateral');
    const boundary = findBoundaryPair(roots, 0.008);
    const mid = c(
      0.5 * (boundary.pinA.re + boundary.pinB.re),
      0.5 * (boundary.pinA.im + boundary.pinB.im)
    );
    const dropped = dropPairAroundPoint(mid, roots, 0.008);
    expect(cAbs(cSub(dropped.pinB, dropped.pinA))).toBeLessThan(0.02);

    // Conformal round-trip across landscape and mobile portrait viewports
    for (const dims of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const view = { ...dims, center: c(0, 0), scale: 1.82 };
      const sample = c(-0.73, 1.14);
      const px = complexToScreen(sample, view);
      const back = screenToComplex(px.x, px.y, view);
      expect(back.re).toBeCloseTo(sample.re, 10);
      expect(back.im).toBeCloseTo(sample.im, 10);
    }
  });
});

describe('Exhibit 08: Rational Domain Coloring mathematics', () => {
  it('evaluates f(zero) = 0 across all presets and identifies poles cleanly', () => {
    const presets = ['dipole', 'cubic-pinwheel', 'quadrupole', 'double-vortex'] as const;

    for (const presetId of presets) {
      const { zeros, poles } = buildDomainPreset(presetId);
      const zPts = zeros.map((m) => m.z);
      const pPts = poles.map((m) => m.z);

      for (const zero of zPts) {
        const res = evaluateRational(zero, zPts, pPts);
        expect(res.isPole).toBe(false);
        expect(res.magnitude).toBeCloseTo(0, 12);
        expect(res.value.re).toBeCloseTo(0, 12);
        expect(res.value.im).toBeCloseTo(0, 12);
      }

      for (const pole of pPts) {
        const res = evaluateRational(pole, zPts, pPts);
        expect(res.isPole).toBe(true);
        expect(res.magnitude).toBe(Infinity);
      }
    }
  });

  it('preserves f(z) identically across test points when cancelling a matching zero-pole pair', () => {
    const cancelledFactor = c(0.42, -0.31);
    const baseZeros: Complex[] = [c(-0.75, 0.25), c(0.18, 0.88)];
    const basePoles: Complex[] = [c(-0.22, -0.64)];

    const fullZeros = [...baseZeros, cancelledFactor];
    const fullPoles = [...basePoles, cancelledFactor];

    const cancelled = cancelMatchingZeroPolePair(fullZeros, fullPoles);
    expect(cancelled.cancelledAt).not.toBeNull();
    expect(cancelled.zeros).toHaveLength(baseZeros.length);
    expect(cancelled.poles).toHaveLength(basePoles.length);

    const testPoints: Complex[] = [
      c(0, 0),
      c(1.1, 0.4),
      c(-0.9, -0.8),
      c(0.35, 0.55),
      c(-1.4, 0.95),
      c(0.43, -0.29), // right next to the cancelled removable singularity!
    ];

    for (const pt of testPoints) {
      const before = evaluateRational(pt, fullZeros, fullPoles);
      const after = evaluateRational(pt, cancelled.zeros, cancelled.poles);

      expect(before.isPole).toBe(false);
      expect(after.isPole).toBe(false);
      expect(after.value.re).toBeCloseTo(before.value.re, 11);
      expect(after.value.im).toBeCloseTo(before.value.im, 11);
      expect(after.log2Magnitude).toBeCloseTo(before.log2Magnitude, 11);
      expect(after.argument).toBeCloseTo(before.argument, 11);
    }

    // Complete dipole cancellation yields constant calm f(z) = 1 everywhere
    const dipoleCancel = cancelMatchingZeroPolePair([c(0.5, 0)], [c(0.5, 0)]);
    expect(dipoleCancel.zeros).toHaveLength(0);
    expect(dipoleCancel.poles).toHaveLength(0);
    expect(formatRationalFormula(dipoleCancel.zeros, dipoleCancel.poles)).toBe('f(z) = 1');

    for (const pt of testPoints) {
      const calm = evaluateRational(pt, dipoleCancel.zeros, dipoleCancel.poles);
      expect(calm.value.re).toBeCloseTo(1, 12);
      expect(calm.value.im).toBeCloseTo(0, 12);
      expect(calm.log2Magnitude).toBeCloseTo(0, 12);
    }
  });

  it('detects magnetic zero-pole halo & snap thresholds and round-trips screen coordinates', () => {
    const zero = { id: 'z1', kind: 'zero' as const, z: c(0.5, 0.0) };
    const poleHalo = { id: 'p1', kind: 'pole' as const, z: c(0.61, 0.0) }; // dist = 0.11 (< 0.14)
    const poleSnap = { id: 'p2', kind: 'pole' as const, z: c(0.55, 0.0) }; // dist = 0.05 (<= 0.08)

    const haloMatch = findMagneticPartner(zero, [zero], [poleHalo], MAGNETIC_HALO_RADIUS);
    expect(haloMatch).not.toBeNull();
    expect(haloMatch?.withinImmediateSnap).toBe(false);

    const snapMatch = findMagneticPartner(zero, [zero], [poleSnap], MAGNETIC_HALO_RADIUS);
    expect(snapMatch).not.toBeNull();
    expect(snapMatch?.distance).toBeLessThanOrEqual(MAGNETIC_SNAP_RADIUS);
    expect(snapMatch?.withinImmediateSnap).toBe(true);

    // Double Vortex formula formats coinciding poles with superscript
    const dv = buildDomainPreset('double-vortex');
    const formula = formatRationalFormula(
      dv.zeros.map((m) => m.z),
      dv.poles.map((m) => m.z)
    );
    expect(formula).toContain('z²');

    const view = { width: 1280, height: 720, center: c(0, 0), scale: 1.78 };
    const pt = c(0.64, -0.91);
    const scr = domainComplexToScreen(pt, view);
    const inv = domainScreenToComplex(scr.x, scr.y, view);
    expect(inv.re).toBeCloseTo(pt.re, 10);
    expect(inv.im).toBeCloseTo(pt.im, 10);
  });
});
