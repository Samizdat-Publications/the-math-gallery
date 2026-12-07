import {
  c,
  cAbs,
  cAbs2,
  cAdd,
  cConj,
  cDiv,
  cMul,
  cSqrt,
  cSub,
  type Complex,
} from '../../engine/math';

export interface MobiusMatrix {
  a: Complex;
  b: Complex;
  c: Complex;
  d: Complex;
}

export interface MirrorCircle {
  center: Complex;
  r: number;
  round: number;
  tag: number;
}

export type KleinianPresetId =
  | 'grandmas-spiral'
  | 'apollonian-gasket'
  | 'maskit-frost'
  | 'nautilus-web';

export interface KleinianGroupSpec {
  id: KleinianPresetId;
  label: string;
  subtitle: string;
  a: MobiusMatrix;
  b: MobiusMatrix;
  ta: Complex;
  tb: Complex;
  tab: Complex;
  viewCenter: Complex;
  viewRadius: number;
}

export function mobiusIdentity(): MobiusMatrix {
  return { a: c(1, 0), b: c(0, 0), c: c(0, 0), d: c(1, 0) };
}

export function mobiusDet(m: MobiusMatrix): Complex {
  return cSub(cMul(m.a, m.d), cMul(m.b, m.c));
}

export function mobiusTrace(m: MobiusMatrix): Complex {
  return cAdd(m.a, m.d);
}

export function mobiusNormalize(m: MobiusMatrix): MobiusMatrix {
  const det = mobiusDet(m);
  const scale = cSqrt(det);
  if (cAbs2(scale) < 1e-24) {
    return m;
  }
  return {
    a: cDiv(m.a, scale),
    b: cDiv(m.b, scale),
    c: cDiv(m.c, scale),
    d: cDiv(m.d, scale),
  };
}

export function mobiusMul(m1: MobiusMatrix, m2: MobiusMatrix): MobiusMatrix {
  return {
    a: cAdd(cMul(m1.a, m2.a), cMul(m1.b, m2.c)),
    b: cAdd(cMul(m1.a, m2.b), cMul(m1.b, m2.d)),
    c: cAdd(cMul(m1.c, m2.a), cMul(m1.d, m2.c)),
    d: cAdd(cMul(m1.c, m2.b), cMul(m1.d, m2.d)),
  };
}

export function mobiusInv(m: MobiusMatrix): MobiusMatrix {
  const det = mobiusDet(m);
  return {
    a: cDiv(m.d, det),
    b: cDiv(c(-m.b.re, -m.b.im), det),
    c: cDiv(c(-m.c.re, -m.c.im), det),
    d: cDiv(m.a, det),
  };
}

export function mobiusCommutator(a: MobiusMatrix, b: MobiusMatrix): MobiusMatrix {
  const A = mobiusInv(a);
  const B = mobiusInv(b);
  return mobiusMul(mobiusMul(a, b), mobiusMul(A, B));
}

export function mobiusApply(m: MobiusMatrix, z: Complex): Complex | null {
  const den = cAdd(cMul(m.c, z), m.d);
  if (cAbs2(den) < 1e-20) {
    return null;
  }
  const num = cAdd(cMul(m.a, z), m.b);
  return cDiv(num, den);
}

/**
 * Returns [attractingFixedPoint, repellingFixedPoint] of M(z) = (az + b)/(cz + d).
 * For parabolic elements (tr = +/-2), both entries equal the unique parabolic fixed point.
 */
export function mobiusFixedPoints(m: MobiusMatrix): [Complex, Complex] {
  if (cAbs(m.c) < 1e-11) {
    const diff = cSub(m.d, m.a);
    if (cAbs(diff) < 1e-11) {
      return [c(0, 0), c(0, 0)];
    }
    const zFix = cDiv(m.b, diff);
    return [zFix, zFix];
  }

  const dMinusA = cSub(m.d, m.a);
  const disc = cAdd(cMul(dMinusA, dMinusA), cMul(c(4, 0), cMul(m.b, m.c)));
  const root = cSqrt(disc);
  const twoC = cMul(c(2, 0), m.c);
  const aMinusD = cSub(m.a, m.d);

  const z1 = cDiv(cAdd(aMinusD, root), twoC);
  const z2 = cDiv(cSub(aMinusD, root), twoC);

  // Derivative at fixed point z is 1 / (c*z + d)^2, so larger |c*z + d|^2 is attracting
  const mult1 = cAbs2(cAdd(cMul(m.c, z1), m.d));
  const mult2 = cAbs2(cAdd(cMul(m.c, z2), m.d));

  return mult1 >= mult2 ? [z1, z2] : [z2, z1];
}

/**
 * Exact closed-form image of a Euclidean circle under M in SL(2, C)
 * (Indra's Pearls, Box 9, p. 91). Returns null if the image degenerates near a line.
 */
export function mobiusMapCircle(
  m: MobiusMatrix,
  circle: { center: Complex; r: number }
): { center: Complex; r: number } | null {
  const P = circle.center;
  const r = circle.r;
  const r2 = r * r;

  const cPplusD = cAdd(cMul(m.c, P), m.d);
  const denom = cAbs2(cPplusD) - cAbs2(m.c) * r2;

  if (Math.abs(denom) < 1e-9) {
    return null;
  }

  const aPplusB = cAdd(cMul(m.a, P), m.b);
  const term1 = cMul(aPplusB, cConj(cPplusD));
  const term2 = cMul(cMul(m.a, cConj(m.c)), c(r2, 0));
  const num = cSub(term1, term2);

  const detMag = cAbs(mobiusDet(m));
  const newCenter = c(num.re / denom, num.im / denom);
  const newR = (detMag * r) / Math.abs(denom);

  if (!Number.isFinite(newCenter.re) || !Number.isFinite(newCenter.im) || !Number.isFinite(newR)) {
    return null;
  }

  return { center: newCenter, r: newR };
}

/**
 * Solves x^2 - ta*tb*x + ta^2 + tb^2 = 0 for tab = tr(ab)
 * so that tr(a * b * a^-1 * b^-1) = -2 (parabolic commutator).
 */
export function solveParabolicCommutatorTab(
  ta: Complex,
  tb: Complex,
  chooseMinus = true
): Complex {
  const prod = cMul(ta, tb);
  const sumSq = cAdd(cMul(ta, ta), cMul(tb, tb));
  const disc = cSub(cMul(prod, prod), cMul(c(4, 0), sumSq));
  const root = cSqrt(disc);
  const num = chooseMinus ? cSub(prod, root) : cAdd(prod, root);
  return c(num.re * 0.5, num.im * 0.5);
}

/**
 * Indra's Pearls Chapter 8 (Box 21, p. 229): Grandma's Special Parabolic Commutator Recipe.
 * Produces two SL(2, C) matrices (a, b) with det(a) = 1, det(b) = 1,
 * tr(a) = ta, tr(b) = tb, tr(ab) = tab, and tr(a*b*A*B) = -2.
 */
export function grandmasSpecialRecipe(
  ta: Complex,
  tb: Complex,
  chooseMinus = true
): { a: MobiusMatrix; b: MobiusMatrix; tab: Complex } {
  const tab = solveParabolicCommutatorTab(ta, tb, chooseMinus);

  // z0 = ((tab - 2) * tb) / (tb * tab - 2 * ta + 2i * tab)
  const z0Num = cMul(cSub(tab, c(2, 0)), tb);
  const z0Den = cAdd(
    cSub(cMul(tb, tab), cMul(c(2, 0), ta)),
    cMul(c(0, 2), tab)
  );
  const z0 = cDiv(z0Num, z0Den);

  const halfTa = c(ta.re * 0.5, ta.im * 0.5);
  const halfTb = c(tb.re * 0.5, tb.im * 0.5);

  const taTabMinus2Tb = cSub(cMul(ta, tab), cMul(c(2, 0), tb));
  const twoTab = c(tab.re * 2, tab.im * 2);

  const a12 = cDiv(
    cAdd(taTabMinus2Tb, c(0, 4)),
    cMul(cAdd(twoTab, c(4, 0)), z0)
  );
  const a21 = cDiv(
    cMul(cSub(taTabMinus2Tb, c(0, 4)), z0),
    cSub(twoTab, c(4, 0))
  );

  const a: MobiusMatrix = mobiusNormalize({
    a: halfTa,
    b: a12,
    c: a21,
    d: halfTa,
  });

  const b: MobiusMatrix = mobiusNormalize({
    a: c( (tb.re) * 0.5, (tb.im - 2) * 0.5 ),
    b: halfTb,
    c: halfTb,
    d: c( (tb.re) * 0.5, (tb.im + 2) * 0.5 ),
  });

  return { a, b, tab };
}

/**
 * Classical Schottky circle-pairing generator in SL(2, C) mapping
 * exterior of circle `fromCircle` onto interior of circle `toCircle` with phase twist `theta`.
 */
export function createSchottkyPairGenerator(
  fromCircle: { center: Complex; r: number },
  toCircle: { center: Complex; r: number },
  theta = Math.PI
): MobiusMatrix {
  const P2 = fromCircle.center;
  const P1 = toCircle.center;
  const rProd = fromCircle.r * toCircle.r;
  const phase = c(Math.cos(theta), Math.sin(theta));
  const halfPhase = c(Math.cos(theta * 0.5), Math.sin(theta * 0.5));
  const scale = cMul(c(Math.sqrt(rProd), 0), halfPhase);

  const topRight = cSub(c(0, 0), cAdd(cMul(P1, P2), cMul(c(rProd, 0), phase)));

  return mobiusNormalize({
    a: cDiv(P1, scale),
    b: cDiv(topRight, scale),
    c: cDiv(c(1, 0), scale),
    d: cDiv(c(-P2.re, -P2.im), scale),
  });
}

/**
 * Symmetric 4-tangent kissing-Schottky Apollonian Gasket group in SL(2, C).
 * Four circles of radius 1 centered at (+/-sqrt(2), 0) and (0, +/-sqrt(2)) kiss
 * at (+/-1/sqrt(2), +/-1/sqrt(2)), with tr(a*b*A*B) = -2.
 */
export function buildApollonianSchottkyGroup(): {
  a: MobiusMatrix;
  b: MobiusMatrix;
  ta: Complex;
  tb: Complex;
  tab: Complex;
} {
  const s2 = Math.SQRT2;
  const a = createSchottkyPairGenerator(
    { center: c(-s2, 0), r: 1 },
    { center: c(s2, 0), r: 1 },
    0
  );
  const b = createSchottkyPairGenerator(
    { center: c(0, -s2), r: 1 },
    { center: c(0, s2), r: 1 },
    Math.PI
  );

  return {
    a,
    b,
    ta: mobiusTrace(a),
    tb: mobiusTrace(b),
    tab: mobiusTrace(mobiusMul(a, b)),
  };
}

function makeGrandmaSpec(
  id: KleinianPresetId,
  label: string,
  subtitle: string,
  ta: Complex,
  tb: Complex,
  chooseMinus: boolean,
  viewCenter: Complex,
  viewRadius: number
): KleinianGroupSpec {
  const { a, b, tab } = grandmasSpecialRecipe(ta, tb, chooseMinus);
  return {
    id,
    label,
    subtitle,
    a,
    b,
    ta,
    tb,
    tab,
    viewCenter,
    viewRadius,
  };
}

export const KLEINIAN_PRESETS: readonly KleinianGroupSpec[] = [
  makeGrandmaSpec(
    'grandmas-spiral',
    "Grandma's Spiral",
    'Spiral parabolic lace with double-coiled silver tendrils',
    c(1.91, 0.05),
    c(1.91, -0.05),
    true,
    c(0.02, -0.16),
    2.22
  ),
  (() => {
    const ap = buildApollonianSchottkyGroup();
    return {
      id: 'apollonian-gasket' as const,
      label: 'Apollonian Gasket',
      subtitle: 'Four kissing Schottky mirrors nesting into circular fractal lace',
      a: ap.a,
      b: ap.b,
      ta: ap.ta,
      tb: ap.tb,
      tab: ap.tab,
      viewCenter: c(0.0, 0.0),
      viewRadius: 2.46,
    };
  })(),
  makeGrandmaSpec(
    'maskit-frost',
    'Maskit Frost',
    'Branching dendritic frost filaments along a parabolic cusp',
    c(1.74, 0.52),
    c(1.97, -0.02),
    true,
    c(0.02, -0.18),
    3.35
  ),
  makeGrandmaSpec(
    'nautilus-web',
    'Nautilus Web',
    'Asymmetric chambered hyperbolic shell web',
    c(1.87, 0.18),
    c(2.14, -0.06),
    true,
    c(0.03, -0.26),
    1.96
  ),
];

export function getKleinianPreset(id: KleinianPresetId): KleinianGroupSpec {
  return KLEINIAN_PRESETS.find((p) => p.id === id) ?? KLEINIAN_PRESETS[0];
}

/**
 * Extracts the 4 fundamental Ford isometric mirror circles for [a, b, A, B].
 * For generator g_i = [[a, b], [c, d]], the target isometric circle I(g_i^-1)
 * has center a / c and radius 1 / |c|.
 */
export function getFundamentalMirrorCircles(
  a: MobiusMatrix,
  b: MobiusMatrix
): MirrorCircle[] {
  const A = mobiusInv(a);
  const B = mobiusInv(b);
  const gens = [a, b, A, B];
  const circles: MirrorCircle[] = [];

  for (let tag = 0; tag < 4; tag++) {
    const g = gens[tag];
    const cMag = cAbs(g.c);
    if (cMag < 1e-8) continue;
    const center = cDiv(g.a, g.c);
    const r = 1 / cMag;
    if (r > 0 && r < 25) {
      circles.push({ center, r, round: 0, tag });
    }
  }
  return circles;
}

/**
 * Computes construction rounds 0..maxRound (0 <= maxRound <= 5) of reflected mirror circles.
 */
export function computeConstructionCircles(
  spec: KleinianGroupSpec,
  maxRound: number
): MirrorCircle[] {
  const clampedRound = Math.max(0, Math.min(5, Math.floor(maxRound)));
  const A = mobiusInv(spec.a);
  const B = mobiusInv(spec.b);
  const gens = [spec.a, spec.b, A, B];

  const round0 = getFundamentalMirrorCircles(spec.a, spec.b);
  const allCircles: MirrorCircle[] = [...round0];
  let frontier: MirrorCircle[] = round0;

  const maxAllowedR = spec.viewRadius * 2.2;
  const minAllowedR = spec.viewRadius * 0.0012;
  const maxCenterDist = spec.viewRadius * 3.2;

  for (let round = 1; round <= clampedRound; round++) {
    const nextFrontier: MirrorCircle[] = [];
    for (const parent of frontier) {
      for (let tag = 0; tag < 4; tag++) {
        // Reduced word constraint: skip inverse generator that unwraps parent back outward
        if (parent.tag === (tag + 2) % 4) continue;

        const mapped = mobiusMapCircle(gens[tag], parent);
        if (!mapped) continue;

        if (
          mapped.r < minAllowedR ||
          mapped.r > maxAllowedR ||
          mapped.r >= parent.r * 0.992
        ) {
          continue;
        }

        const distFromView = cAbs(cSub(mapped.center, spec.viewCenter));
        if (distFromView - mapped.r > maxCenterDist) {
          continue;
        }

        const entry: MirrorCircle = {
          center: mapped.center,
          r: mapped.r,
          round,
          tag,
        };
        nextFrontier.push(entry);
        allCircles.push(entry);

        if (allCircles.length >= 1800) {
          return allCircles;
        }
      }
    }
    frontier = nextFrontier;
  }

  return allCircles;
}

export function toneMapSilverpoint(density: number, exposure = 1.0): number {
  if (density <= 0) return 0;
  return Math.min(1, Math.log1p(density * 2.4 * exposure) / Math.log1p(28));
}

interface DFSStackNode {
  mat: MobiusMatrix;
  tag: number;
  depth: number;
}

interface RefinementStage {
  epsFactor: number;
  maxDepth: number;
  passIndex: number;
}

const REFINEMENT_STAGES: readonly RefinementStage[] = [
  { epsFactor: 0.022, maxDepth: 10, passIndex: 0 }, // Fast (<8ms) starter trace on mount
  { epsFactor: 0.0095, maxDepth: 17, passIndex: 1 },
  { epsFactor: 0.0042, maxDepth: 25, passIndex: 2 },
  { epsFactor: 0.0018, maxDepth: 34, passIndex: 3 },
  { epsFactor: 0.0008, maxDepth: 44, passIndex: 4 },
];

/**
 * Progressive non-blocking DFS word-tree limit-set weaver using Indra's Pearls
 * continuous parabolic commutator fixed-point pruning: |T(z_fix_1) - T(z_fix_2)| < eps.
 */
export class KleinianDFSWeaver {
  private readonly gens: [MobiusMatrix, MobiusMatrix, MobiusMatrix, MobiusMatrix];
  private readonly preStart: [Complex, Complex, Complex, Complex];
  private readonly preMid: [Complex, Complex, Complex, Complex];
  private readonly preEnd: [Complex, Complex, Complex, Complex];

  private viewCenter: Complex;
  private viewRadius: number;

  private stageIndex = 0;
  private stack: DFSStackNode[] = [];
  public totalStrands = 0;
  public finishedAllStages = false;

  constructor(spec: KleinianGroupSpec, viewCenter?: Complex, viewRadius?: number) {
    const a = spec.a;
    const b = spec.b;
    const A = mobiusInv(a);
    const B = mobiusInv(b);
    this.gens = [a, b, A, B];

    this.viewCenter = viewCenter ?? spec.viewCenter;
    this.viewRadius = viewRadius ?? spec.viewRadius;

    // 4 cyclic commutator parabolic words: P0 = abAB, P1 = bABa, P2 = ABab, P3 = BabA
    const P0 = mobiusMul(mobiusMul(a, b), mobiusMul(A, B));
    const P1 = mobiusMul(mobiusMul(b, A), mobiusMul(B, a));
    const P2 = mobiusMul(mobiusMul(A, B), mobiusMul(a, b));
    const P3 = mobiusMul(mobiusMul(B, a), mobiusMul(b, A));

    const z0 = mobiusFixedPoints(P0)[0];
    const z1 = mobiusFixedPoints(P1)[0];
    const z2 = mobiusFixedPoints(P2)[0];
    const z3 = mobiusFixedPoints(P3)[0];

    // Pre-image commutator endpoints so T(preStart[tag]) -> T(preEnd[tag]) concatenates continuously
    this.preStart = [z2, z3, z0, z1];
    this.preEnd = [z1, z2, z3, z0];
    this.preMid = [
      mobiusFixedPoints(a)[0],
      mobiusFixedPoints(b)[0],
      mobiusFixedPoints(A)[0],
      mobiusFixedPoints(B)[0],
    ];

    this.initStage(0);
  }

  public get currentPassIndex(): number {
    return this.stageIndex;
  }

  private initStage(stageIdx: number): void {
    this.stageIndex = stageIdx;
    if (stageIdx >= REFINEMENT_STAGES.length) {
      this.stack = [];
      this.finishedAllStages = true;
      return;
    }
    this.finishedAllStages = false;
    // Push roots 3, 2, 1, 0 so 0, 1, 2, 3 pop in continuous cyclic loop order
    this.stack = [
      { mat: this.gens[3], tag: 3, depth: 1 },
      { mat: this.gens[2], tag: 2, depth: 1 },
      { mat: this.gens[1], tag: 1, depth: 1 },
      { mat: this.gens[0], tag: 0, depth: 1 },
    ];
  }

  /**
   * Advances the chunked DFS traversal and returns packed world-space segments
   * [x1, y1, x2, y2, ...] together with the pass index for subtle silverpoint stroke weighting.
   */
  public stepChunk(
    maxNodes = 2200,
    maxSegments = 1600
  ): { segments: Float32Array; count: number; passIndex: number } {
    if (this.finishedAllStages) {
      return { segments: new Float32Array(0), count: 0, passIndex: this.stageIndex };
    }

    if (this.stack.length === 0) {
      this.initStage(this.stageIndex + 1);
      if (this.finishedAllStages) {
        return { segments: new Float32Array(0), count: 0, passIndex: this.stageIndex };
      }
    }

    const stage = REFINEMENT_STAGES[this.stageIndex];
    const eps = this.viewRadius * stage.epsFactor;
    const maxDepth = stage.maxDepth;
    const cullLimit = this.viewRadius * 4.2;
    const maxJumpSpan = this.viewRadius * 1.4;

    const coords: number[] = [];
    let nodesVisited = 0;
    let segCount = 0;

    while (this.stack.length > 0 && nodesVisited < maxNodes && segCount < maxSegments) {
      const node = this.stack.pop()!;
      nodesVisited++;

      const tag = node.tag;
      const p1 = mobiusApply(node.mat, this.preStart[tag]);
      const pMid = mobiusApply(node.mat, this.preMid[tag]);
      const p2 = mobiusApply(node.mat, this.preEnd[tag]);

      if (!p1 || !pMid || !p2) {
        continue;
      }

      const d1 = Math.hypot(pMid.re - p1.re, pMid.im - p1.im);
      const d2 = Math.hypot(p2.re - pMid.re, p2.im - pMid.im);
      const dDirect = Math.hypot(p2.re - p1.re, p2.im - p1.im);
      const span = Math.max(d1, d2, dDirect);

      // Cull subtrees far outside the active viewport once sufficiently localized
      if (node.depth > 4 && span < this.viewRadius * 1.1) {
        const distCenter = Math.hypot(
          pMid.re - this.viewCenter.re,
          pMid.im - this.viewCenter.im
        );
        if (distCenter - span > cullLimit) {
          continue;
        }
      }

      if (span <= eps || node.depth >= maxDepth) {
        if (d1 < maxJumpSpan && d1 > 1e-9) {
          coords.push(p1.re, p1.im, pMid.re, pMid.im);
          segCount++;
        }
        if (d2 < maxJumpSpan && d2 > 1e-9) {
          coords.push(pMid.re, pMid.im, p2.re, p2.im);
          segCount++;
        }
        continue;
      }

      // Valid reduced-word children in exact continuous commutator order: (tag+3)%4, tag, (tag+1)%4
      // Push in reverse onto LIFO stack
      const cFirst = (tag + 3) % 4;
      const cMid = tag;
      const cLast = (tag + 1) % 4;
      const nextDepth = node.depth + 1;

      this.stack.push({
        mat: mobiusMul(node.mat, this.gens[cLast]),
        tag: cLast,
        depth: nextDepth,
      });
      this.stack.push({
        mat: mobiusMul(node.mat, this.gens[cMid]),
        tag: cMid,
        depth: nextDepth,
      });
      this.stack.push({
        mat: mobiusMul(node.mat, this.gens[cFirst]),
        tag: cFirst,
        depth: nextDepth,
      });
    }

    this.totalStrands += segCount;

    if (this.stack.length === 0 && this.stageIndex + 1 < REFINEMENT_STAGES.length) {
      this.initStage(this.stageIndex + 1);
    } else if (this.stack.length === 0) {
      this.finishedAllStages = true;
    }

    return {
      segments: new Float32Array(coords),
      count: segCount,
      passIndex: stage.passIndex,
    };
  }

  /**
   * Runs the entire Pass 0 starter trace synchronously so the opening frame
   * already reveals a delicate ghostly trace of the limit set.
   */
  public runStarterTrace(): { segments: Float32Array; count: number } {
    const all: number[] = [];
    let count = 0;
    let safety = 0;
    while (this.stageIndex === 0 && !this.finishedAllStages && safety < 5 && count < 3600) {
      safety++;
      const chunk = this.stepChunk(2600, 2200);
      for (let i = 0; i < chunk.segments.length; i++) {
        all.push(chunk.segments[i]);
      }
      count += chunk.count;
    }
    return {
      segments: new Float32Array(all),
      count,
    };
  }
}
