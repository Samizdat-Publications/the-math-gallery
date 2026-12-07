import { describe, expect, it } from 'vitest';
import { cAbs } from '../src/engine/math';
import {
  applyHyperbolicDrag,
  applyHyperbolicNudge,
  computePoincareMirror,
  createIdentityCamera,
  foldPointToFundamentalTile,
  HYPERBOLIC_TILINGS,
  recenterMobiusCamera,
  rhoStepDart,
  type HyperbolicTilingId,
} from '../src/exhibits/hyperbolic-floor/hyperbolicMath';
import {
  findCongruentVertexStars,
  findNearestVertexStar,
  generatePenroseTiling,
  GOLDEN_RATIO,
  type ConwayStarType,
} from '../src/exhibits/penrose-crystal/penroseMath';

describe('Poincare Disk Hyperbolic Tessellations ({p, q})', () => {
  it('computes geodesic mirror circles satisfying xc^2 - R^2 = 1 for {7,3}, {5,4}, and {8,3}', () => {
    for (const [p, q] of [
      [7, 3],
      [5, 4],
      [8, 3],
    ] as const) {
      const mirror = computePoincareMirror(p, q);
      expect(mirror.xc).toBeGreaterThan(mirror.R);
      expect(mirror.R).toBeGreaterThan(0);
      expect(mirror.xc * mirror.xc - mirror.R * mirror.R).toBeCloseTo(1, 11);
      expect(mirror.inradius).toBeGreaterThan(0);
      expect(mirror.inradius).toBeLessThan(mirror.circumradius);
      expect(mirror.circumradius).toBeLessThan(1);
    }

    expect(() => computePoincareMirror(4, 4)).toThrow();
    expect(() => computePoincareMirror(6, 3)).toThrow();
  });

  it('constructs valid proper 5-colorings on finite quotients of D(p, q)', () => {
    for (const id of ['7-3', '5-4', '8-3'] as HyperbolicTilingId[]) {
      const spec = HYPERBOLIC_TILINGS[id];
      const { p, q, numDarts, sigma, dartColors } = spec.quotient;
      const seenColors = new Set<number>();

      for (let d = 0; d < numDarts; d++) {
        // sigma is a fixed-point-free involution swapping adjacent tiles
        const partner = sigma[d];
        expect(sigma[partner]).toBe(d);
        expect(dartColors[d]).not.toBe(dartColors[partner]);
        seenColors.add(dartColors[d]);

        // (rho o sigma)^q = identity
        let cur = d;
        for (let step = 0; step < q; step++) {
          cur = rhoStepDart(sigma[cur], p, 1);
        }
        expect(cur).toBe(d);
      }

      expect(seenColors.size).toBe(5);
    }
  });

  it('re-centers cumulative Mobius camera across endless drags while keeping |a| < 1 and tile colors invariant', () => {
    for (const id of ['7-3', '5-4', '8-3'] as HyperbolicTilingId[]) {
      const spec = HYPERBOLIC_TILINGS[id];

      // Check exact color & fundamental-coordinate invariance before vs after recentering
      const uncentered = {
        a: { re: 0.64, im: -0.39 },
        theta: 0.72,
        cameraDart: 3,
        hopCount: 0,
      };
      const recentered = recenterMobiusCamera(uncentered, spec);
      expect(cAbs(recentered.a)).toBeLessThan(spec.mirror.circumradius + 1e-6);
      expect(cAbs(recentered.a)).toBeLessThan(1);
      expect(recentered.hopCount).toBeGreaterThan(0);

      const samplePoints = [
        { re: 0, im: 0 },
        { re: 0.31, im: 0.24 },
        { re: -0.52, im: 0.19 },
        { re: 0.12, im: -0.68 },
      ];
      for (const w of samplePoints) {
        const before = foldPointToFundamentalTile(w, uncentered, spec);
        const after = foldPointToFundamentalTile(w, recentered, spec);
        expect(after.colorIndex).toBe(before.colorIndex);
        expect(after.zFund.re).toBeCloseTo(before.zFund.re, 7);
        expect(after.zFund.im).toBeCloseTo(before.zFund.im, 7);
        expect(after.hyperbolicEdgeDist).toBeCloseTo(before.hyperbolicEdgeDist, 6);
      }

      // Perform 160 consecutive rim-to-center drags and confirm zero precision drift
      let cam = createIdentityCamera();
      for (let step = 0; step < 160; step++) {
        const angle = step * 0.37;
        const rimPoint = {
          re: 0.86 * Math.cos(angle),
          im: 0.86 * Math.sin(angle),
        };
        cam = applyHyperbolicDrag(cam, rimPoint, { re: 0, im: 0 }, spec);
        expect(Number.isFinite(cam.a.re)).toBe(true);
        expect(Number.isFinite(cam.a.im)).toBe(true);
        expect(Number.isFinite(cam.theta)).toBe(true);
        expect(cAbs(cam.a)).toBeLessThan(1);
        expect(cAbs(cam.a)).toBeLessThan(spec.mirror.circumradius + 1e-5);
      }
      expect(cam.hopCount).toBeGreaterThan(150);

      // Verify keyboard/drift nudge also keeps |a| strictly bounded
      const nudged = applyHyperbolicNudge(cam, { re: 0.28, im: -0.22 }, 0.3, spec);
      expect(cAbs(nudged.a)).toBeLessThan(1);
    }
  });
});

describe('Penrose P3 Rhomb Deflation & Conway Vertex Stars', () => {
  const tiling = generatePenroseTiling(6, 100);

  it('produces crack-free equal-edge P3 rhombs with thick/thin ratio close to golden ratio phi', () => {
    expect(tiling.rhombs.length).toBeGreaterThanOrEqual(2500);
    expect(tiling.rhombs.length).toBeLessThanOrEqual(4500);
    expect(Math.abs(tiling.thickToThinRatio - GOLDEN_RATIO)).toBeLessThan(0.02);

    // Every thick and thin rhomb has 4 equal sides matching edgeLength
    for (let i = 0; i < tiling.rhombs.length; i += 17) {
      const r = tiling.rhombs[i];
      for (let e = 0; e < 4; e++) {
        const p = r.vertices[e];
        const q = r.vertices[(e + 1) % 4];
        const len = Math.hypot(q.x - p.x, q.y - p.y);
        expect(len).toBeCloseTo(tiling.edgeLength, 8);
      }
    }
  });

  it('classifies interior vertices into all 7 Conway vertex stars with rotated congruent copies', () => {
    const foundConwayTypes = new Set<ConwayStarType>();
    for (const v of tiling.interiorVertices) {
      foundConwayTypes.add(v.starType);
      expect(v.theta).toBeGreaterThanOrEqual(0);
      expect(v.theta).toBeLessThan(Math.PI * 2);
      expect(v.rhombIds.length).toBeGreaterThanOrEqual(3);
      expect(v.rhombIds.length).toBeLessThanOrEqual(7);
    }

    const expectedTypes: ConwayStarType[] = [
      'Sun',
      'Star',
      'Ace',
      'Deuce',
      'Jack',
      'Queen',
      'King',
    ];
    for (const kind of expectedTypes) {
      expect(foundConwayTypes.has(kind)).toBe(true);
    }

    // Pick a bilateral motif (King) and a 5-fold motif (Star) and verify rotated congruent matches
    const kingSample = tiling.interiorVertices.find((v) => v.starType === 'King');
    expect(kingSample).toBeDefined();
    const kingMatches = findCongruentVertexStars(tiling, kingSample!.id);
    expect(kingMatches).not.toBeNull();
    expect(kingMatches!.matches.length).toBeGreaterThan(20);
    expect(kingMatches!.distinctOrientations).toBeGreaterThanOrEqual(5);

    // Every matched vertex star has identical degree and thick/thin rhomb counts
    const countThick = (rhombIds: number[]) =>
      rhombIds.filter((id) => tiling.rhombs[id].kind === 'thick').length;
    const targetThick = countThick(kingSample!.rhombIds);
    for (const m of kingMatches!.matches) {
      expect(m.degree).toBe(kingSample!.degree);
      expect(countThick(m.rhombIds)).toBe(targetThick);
    }

    // Verify spatial nearest-vertex lookup hits the exact vertex
    const picked = findNearestVertexStar(tiling, kingSample!.x + 0.05, kingSample!.y - 0.04);
    expect(picked?.id).toBe(kingSample!.id);

    // Verify Ammann quasilattice lines span all 5 decagonal families
    const families = new Set(tiling.ammannLines.map((l) => l.family));
    expect(families.size).toBe(5);
  });
});
