import { describe, expect, it } from 'vitest';
import { c, cAbs, cAdd, cMul, cSub } from '../src/engine/math';
import {
  GRAY_SCOTT_DT,
  GRAY_SCOTT_DU,
  GRAY_SCOTT_DV,
  LAP_CARDINAL,
  LAP_CENTER,
  LAP_DIAGONAL,
  RD_DISPLAY_FRAGMENT_SHADER,
  RD_MATERIALS,
  RD_PRESETS,
  RD_SEED_FRAGMENT_SHADER,
  RD_SIM_FRAGMENT_SHADER,
} from '../src/exhibits/reaction-diffusion/rdShaders';
import {
  KLEINIAN_PRESETS,
  KleinianDFSWeaver,
  computeConstructionCircles,
  getFundamentalMirrorCircles,
  grandmasSpecialRecipe,
  mobiusApply,
  mobiusCommutator,
  mobiusDet,
  mobiusFixedPoints,
  mobiusInv,
  mobiusMapCircle,
  mobiusMul,
  mobiusTrace,
  solveParabolicCommutatorTab,
} from '../src/exhibits/kleinian-mirrors/kleinianMath';

describe('Exhibit 04: Gray-Scott Reaction-Diffusion (rdShaders)', () => {
  it('validates all curated Gray-Scott preset parameter ranges (0 < F < 0.1, 0 < k < 0.1)', () => {
    expect(RD_PRESETS.map((p) => p.id)).toEqual([
      'coral',
      'maze',
      'spots',
      'mitosis',
      'waves',
    ]);

    for (const preset of RD_PRESETS) {
      expect(preset.feed).toBeGreaterThan(0);
      expect(preset.feed).toBeLessThan(0.1);
      expect(preset.kill).toBeGreaterThan(0);
      expect(preset.kill).toBeLessThan(0.1);
    }
  });

  it('uses exact Gray-Scott diffusion constants and zero-sum 9-point isotropic Laplacian stencil', () => {
    expect(GRAY_SCOTT_DU).toBe(1.0);
    expect(GRAY_SCOTT_DV).toBe(0.5);
    expect(GRAY_SCOTT_DT).toBe(1.0);

    expect(LAP_CENTER).toBe(-1.0);
    expect(LAP_CARDINAL).toBe(0.2);
    expect(LAP_DIAGONAL).toBe(0.05);

    const stencilSum = LAP_CENTER + 4 * LAP_CARDINAL + 4 * LAP_DIAGONAL;
    expect(stencilSum).toBeCloseTo(0, 12);
  });

  it('defines three distinct tactile display materials and WebGL2 ES 3.00 shaders', () => {
    expect(RD_MATERIALS.map((m) => m.id)).toEqual([
      'sumi-ink',
      'petri-dish',
      'indigo-dye',
    ]);
    expect(new Set(RD_MATERIALS.map((m) => m.shaderIndex)).size).toBe(3);

    for (const src of [
      RD_SEED_FRAGMENT_SHADER,
      RD_SIM_FRAGMENT_SHADER,
      RD_DISPLAY_FRAGMENT_SHADER,
    ]) {
      expect(src.startsWith('#version 300 es')).toBe(true);
    }
  });
});

describe("Exhibit 07: Kleinian Group Limit Sets & Grandma's Recipe (kleinianMath)", () => {
  it("constructs SL(2, C) generators via Grandma's recipe with det ~ 1 and commutator trace ~ -2", () => {
    const testCases = [
      { ta: c(1.91, 0.05), tb: c(1.91, -0.05), chooseMinus: true },
      { ta: c(1.66, 0.66), tb: c(1.97, -0.02), chooseMinus: true },
      { ta: c(1.87, 0.18), tb: c(2.14, -0.06), chooseMinus: true },
      { ta: c(1.95, -0.08), tb: c(2.02, 0.04), chooseMinus: false },
    ];

    for (const tc of testCases) {
      const tab = solveParabolicCommutatorTab(tc.ta, tc.tb, tc.chooseMinus);
      // Verify Markov quadratic: tab^2 - ta*tb*tab + ta^2 + tb^2 = 0
      const quad = cAdd(
        cSub(cMul(tab, tab), cMul(cMul(tc.ta, tc.tb), tab)),
        cAdd(cMul(tc.ta, tc.ta), cMul(tc.tb, tc.tb))
      );
      expect(cAbs(quad)).toBeLessThan(1e-10);

      const { a, b } = grandmasSpecialRecipe(tc.ta, tc.tb, tc.chooseMinus);

      const detA = mobiusDet(a);
      const detB = mobiusDet(b);
      expect(detA.re).toBeCloseTo(1, 9);
      expect(detA.im).toBeCloseTo(0, 9);
      expect(detB.re).toBeCloseTo(1, 9);
      expect(detB.im).toBeCloseTo(0, 9);

      const trA = mobiusTrace(a);
      const trB = mobiusTrace(b);
      const trAB = mobiusTrace(mobiusMul(a, b));
      expect(cAbs(cSub(trA, tc.ta))).toBeLessThan(1e-9);
      expect(cAbs(cSub(trB, tc.tb))).toBeLessThan(1e-9);
      expect(cAbs(cSub(trAB, tab))).toBeLessThan(1e-9);

      // Commutator a * b * A * B has parabolic trace -2
      const A = mobiusInv(a);
      const B = mobiusInv(b);
      const comm = mobiusMul(mobiusMul(a, b), mobiusMul(A, B));
      const trComm = mobiusTrace(comm);
      expect(trComm.re).toBeCloseTo(-2, 8);
      expect(trComm.im).toBeCloseTo(0, 8);
    }
  });

  it('validates all 4 curated Kleinian presets and their round-by-round mirror reflections', () => {
    expect(KLEINIAN_PRESETS.map((p) => p.id)).toEqual([
      'grandmas-spiral',
      'apollonian-gasket',
      'maskit-frost',
      'nautilus-web',
    ]);

    for (const preset of KLEINIAN_PRESETS) {
      const detA = mobiusDet(preset.a);
      const detB = mobiusDet(preset.b);
      expect(detA.re).toBeCloseTo(1, 9);
      expect(detA.im).toBeCloseTo(0, 9);
      expect(detB.re).toBeCloseTo(1, 9);
      expect(detB.im).toBeCloseTo(0, 9);

      const trComm = mobiusTrace(mobiusCommutator(preset.a, preset.b));
      expect(trComm.re).toBeCloseTo(-2, 8);
      expect(trComm.im).toBeCloseTo(0, 8);

      const round0 = getFundamentalMirrorCircles(preset.a, preset.b);
      expect(round0.length).toBe(4);

      const round1 = computeConstructionCircles(preset, 1);
      const round2 = computeConstructionCircles(preset, 2);
      expect(round1.length).toBeGreaterThan(round0.length);
      expect(round2.length).toBeGreaterThan(round1.length);

      const weaver = new KleinianDFSWeaver(preset);
      const starter = weaver.runStarterTrace();
      expect(starter.count).toBeGreaterThan(350);
      expect(starter.segments.length).toBe(starter.count * 4);
      for (let i = 0; i < starter.segments.length; i++) {
        expect(Number.isFinite(starter.segments[i])).toBe(true);
      }

      // Fixed points actually remain invariant under their generator
      const [fixA] = mobiusFixedPoints(preset.a);
      const mappedFixA = mobiusApply(preset.a, fixA);
      expect(mappedFixA).not.toBeNull();
      expect(cAbs(cSub(mappedFixA!, fixA))).toBeLessThan(1e-8);
    }
  });

  it('maps Euclidean circles exactly under SL(2, C) Mobius transformations and weaves limit set strands', () => {
    const preset = KLEINIAN_PRESETS[0];
    const testCircle = { center: c(0.6, -0.35), r: 0.25 };
    const mapped = mobiusMapCircle(preset.a, testCircle);
    expect(mapped).not.toBeNull();

    // Every sample point on original circle maps onto the image circle boundary
    for (let k = 0; k < 8; k++) {
      const angle = (k * Math.PI) / 4;
      const zOnCircle = c(
        testCircle.center.re + testCircle.r * Math.cos(angle),
        testCircle.center.im + testCircle.r * Math.sin(angle)
      );
      const w = mobiusApply(preset.a, zOnCircle)!;
      const distToImageCenter = cAbs(cSub(w, mapped!.center));
      expect(distToImageCenter).toBeCloseTo(mapped!.r, 8);
    }

    const weaver = new KleinianDFSWeaver(preset);
    const starter = weaver.runStarterTrace();
    expect(starter.count).toBeGreaterThan(200);
    expect(starter.segments.length).toBe(starter.count * 4);

    // Next progressive deepening chunk weaves finer strands cleanly
    const deeper = weaver.stepChunk(800, 600);
    expect(deeper.count).toBeGreaterThan(0);
    expect(deeper.passIndex).toBeGreaterThanOrEqual(1);
  });
});
