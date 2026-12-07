import {
  c,
  cAbs,
  cAbs2,
  cAdd,
  cDiv,
  cMul,
  cSub,
  type Complex,
} from '../../engine/math';

export type CubicRoots = [Complex, Complex, Complex];

export type NewtonRootPresetId = 'equilateral' | 'asymmetric' | 'close-pair';

export interface ViewportTransform {
  width: number;
  height: number;
  center: Complex;
  scale: number;
}

export interface NewtonOrbit {
  points: Complex[];
  rootIndex: 0 | 1 | 2 | -1;
  stepsToConverge: number;
  converged: boolean;
}

export interface BoundaryPair {
  pinA: Complex;
  pinB: Complex;
  rootA: 0 | 1 | 2;
  rootB: 0 | 1 | 2;
  separation: number;
}

export const DEFAULT_VIEW_SCALE = 1.82;
export const DEFAULT_VIEW_CENTER: Complex = { re: 0, im: 0 };

export const ROOT_BASIN_COLORS: readonly [string, string, string] = [
  '#3b7bf6', // Basin 1: Royal Cobalt
  '#e2b45a', // Basin 2: Burnished Antique Gold
  '#d9435a', // Basin 3: Venetian Crimson
];

export const ROOT_LABELS: readonly [string, string, string] = ['r₁', 'r₂', 'r₃'];

export function buildNewtonRootPreset(preset: NewtonRootPresetId): CubicRoots {
  switch (preset) {
    case 'asymmetric':
      return [c(1.08, 0.16), c(-0.68, 0.92), c(-0.42, -0.78)];
    case 'close-pair':
      return [c(1.05, 0.0), c(-0.55, 0.36), c(-0.55, -0.36)];
    case 'equilateral':
    default: {
      const s = Math.sqrt(3) * 0.5;
      return [c(1.0, 0.0), c(-0.5, s), c(-0.5, -s)];
    }
  }
}

/**
 * Exact conformal mapping from complex world coordinates to CSS screen coordinates.
 * Matches the GLSL fragment shader pixel-for-pixel across all aspect ratios.
 */
export function complexToScreen(
  z: Complex,
  view: ViewportTransform
): { x: number; y: number } {
  const minDim = Math.max(1, Math.min(view.width, view.height));
  const halfMin = 0.5 * minDim;
  const nx = (z.re - view.center.re) / view.scale;
  const ny = (z.im - view.center.im) / view.scale;
  return {
    x: 0.5 * view.width + nx * halfMin,
    y: 0.5 * view.height - ny * halfMin,
  };
}

/**
 * Exact inverse mapping from CSS screen coordinates to complex world coordinates.
 */
export function screenToComplex(
  x: number,
  y: number,
  view: ViewportTransform
): Complex {
  const minDim = Math.max(1, Math.min(view.width, view.height));
  const halfMin = 0.5 * minDim;
  return {
    re: view.center.re + ((x - 0.5 * view.width) / halfMin) * view.scale,
    im: view.center.im + ((0.5 * view.height - y) / halfMin) * view.scale,
  };
}

/**
 * Evaluates p(z) = (z - r1)(z - r2)(z - r3) and p'(z) in factored form
 * to avoid catastrophic cancellation near roots, returning one Newton step.
 */
export function newtonCubicStep(
  z: Complex,
  roots: readonly [Complex, Complex, Complex]
): { next: Complex; p: Complex; pPrime: Complex; stationary: boolean } {
  const d0 = cSub(z, roots[0]);
  const d1 = cSub(z, roots[1]);
  const d2 = cSub(z, roots[2]);

  const d12 = cMul(d1, d2);
  const p = cMul(d0, d12);
  const pPrime = cAdd(d12, cMul(d0, cAdd(d1, d2)));

  if (cAbs2(pPrime) < 1e-22) {
    return { next: z, p, pPrime, stationary: true };
  }

  const delta = cDiv(p, pPrime);
  return {
    next: cSub(z, delta),
    p,
    pPrime,
    stationary: false,
  };
}

function closestRootInfo(
  z: Complex,
  roots: readonly [Complex, Complex, Complex]
): { index: 0 | 1 | 2; dist: number } {
  const d0 = cAbs(cSub(z, roots[0]));
  const d1 = cAbs(cSub(z, roots[1]));
  const d2 = cAbs(cSub(z, roots[2]));
  if (d0 <= d1 && d0 <= d2) return { index: 0, dist: d0 };
  if (d1 <= d0 && d1 <= d2) return { index: 1, dist: d1 };
  return { index: 2, dist: d2 };
}

/**
 * Computes the exact step-by-step Newton iteration trajectory z_{n+1} = z_n - p(z_n)/p'(z_n)
 * for cubic p(z) = (z - r1)(z - r2)(z - r3).
 */
export function computeNewtonOrbit(
  z0: Complex,
  roots: readonly [Complex, Complex, Complex],
  maxSteps = 64,
  tolerance = 1e-5
): NewtonOrbit {
  const points: Complex[] = [{ re: z0.re, im: z0.im }];
  const initialCheck = closestRootInfo(z0, roots);
  if (initialCheck.dist <= tolerance) {
    return {
      points,
      rootIndex: initialCheck.index,
      stepsToConverge: 0,
      converged: true,
    };
  }

  let current = z0;
  for (let step = 1; step <= maxSteps; step++) {
    const { next, stationary } = newtonCubicStep(current, roots);
    if (stationary || !Number.isFinite(next.re) || !Number.isFinite(next.im)) {
      const check = closestRootInfo(current, roots);
      if (check.dist <= 1e-3) {
        return {
          points,
          rootIndex: check.index,
          stepsToConverge: step - 1,
          converged: true,
        };
      }
      return {
        points,
        rootIndex: -1,
        stepsToConverge: maxSteps,
        converged: false,
      };
    }

    points.push(next);
    current = next;

    const check = closestRootInfo(current, roots);
    if (check.dist <= tolerance) {
      return {
        points,
        rootIndex: check.index,
        stepsToConverge: step,
        converged: true,
      };
    }
  }

  const finalCheck = closestRootInfo(current, roots);
  if (finalCheck.dist <= 1e-3) {
    return {
      points,
      rootIndex: finalCheck.index,
      stepsToConverge: maxSteps,
      converged: true,
    };
  }

  return {
    points,
    rootIndex: -1,
    stepsToConverge: maxSteps,
    converged: false,
  };
}

/**
 * Bisects a bracket [a, b] whose endpoints converge to distinct roots down to
 * targetSeparation (~0.008) right across a fractal Wada ridge.
 */
function bisectBoundarySegment(
  startA: Complex,
  rootStartA: 0 | 1 | 2,
  startB: Complex,
  rootStartB: 0 | 1 | 2,
  roots: readonly [Complex, Complex, Complex],
  targetSeparation: number
): BoundaryPair {
  let a = startA;
  let b = startB;
  let rA: 0 | 1 | 2 = rootStartA;
  let rB: 0 | 1 | 2 = rootStartB;

  for (let iter = 0; iter < 24; iter++) {
    const dist = cAbs(cSub(b, a));
    if (dist <= targetSeparation) {
      break;
    }

    const mid: Complex = {
      re: 0.5 * (a.re + b.re),
      im: 0.5 * (a.im + b.im),
    };
    let midOrbit = computeNewtonOrbit(mid, roots, 64);

    if (!midOrbit.converged || midOrbit.rootIndex === -1) {
      // Nudge slightly orthogonal to segment if exact critical point hit
      const dx = b.re - a.re;
      const dy = b.im - a.im;
      const nudged: Complex = {
        re: mid.re - dy * 0.02,
        im: mid.im + dx * 0.02,
      };
      midOrbit = computeNewtonOrbit(nudged, roots, 64);
      if (midOrbit.converged && midOrbit.rootIndex !== -1) {
        if (midOrbit.rootIndex !== rA) {
          b = nudged;
          rB = midOrbit.rootIndex;
          continue;
        }
        if (midOrbit.rootIndex !== rB) {
          a = nudged;
          rA = midOrbit.rootIndex;
          continue;
        }
      }
      break;
    }

    if (midOrbit.rootIndex !== rA) {
      b = mid;
      rB = midOrbit.rootIndex;
    } else {
      a = mid;
      rA = midOrbit.rootIndex;
    }
  }

  // Normalize exact separation around the boundary midpoint when bracket got tighter than targetSeparation * 0.65
  let dist = cAbs(cSub(b, a));
  if (dist > 1e-9 && dist < targetSeparation * 0.72) {
    const mid = { re: 0.5 * (a.re + b.re), im: 0.5 * (a.im + b.im) };
    const ux = (b.re - a.re) / dist;
    const uy = (b.im - a.im) / dist;
    const half = 0.5 * targetSeparation;
    const candA = { re: mid.re - ux * half, im: mid.im - uy * half };
    const candB = { re: mid.re + ux * half, im: mid.im + uy * half };
    const orbA = computeNewtonOrbit(candA, roots, 64);
    const orbB = computeNewtonOrbit(candB, roots, 64);
    if (
      orbA.converged &&
      orbB.converged &&
      orbA.rootIndex !== -1 &&
      orbB.rootIndex !== -1 &&
      orbA.rootIndex !== orbB.rootIndex
    ) {
      a = candA;
      b = candB;
      rA = orbA.rootIndex;
      rB = orbB.rootIndex;
      dist = cAbs(cSub(b, a));
    }
  }

  return {
    pinA: a,
    pinB: b,
    rootA: rA,
    rootB: rB,
    separation: dist,
  };
}

/**
 * Deterministically locates a "Hair's Breadth" pair of starting pins (~0.008 apart)
 * straddling a fractal basin boundary so Pin A and Pin B converge to DIFFERENT roots,
 * even when roots are dragged into arbitrary positions.
 */
export function findBoundaryPair(
  roots: readonly [Complex, Complex, Complex],
  targetSeparation = 0.008
): BoundaryPair {
  const centroid: Complex = {
    re: (roots[0].re + roots[1].re + roots[2].re) / 3,
    im: (roots[0].im + roots[1].im + roots[2].im) / 3,
  };

  const r0Dist = cAbs(cSub(roots[0], centroid));
  const r1Dist = cAbs(cSub(roots[1], centroid));
  const r2Dist = cAbs(cSub(roots[2], centroid));
  const radiusScale = Math.max(0.18, (r0Dist + r1Dist + r2Dist) / 3);

  // Probe concentric rings around the triple-junction centroid to pick an expressive multi-step ridge
  const ringFactors = [0.34, 0.48, 0.22, 0.64];
  const angularSamples = 24;

  let bestBracket: {
    a: Complex;
    rA: 0 | 1 | 2;
    b: Complex;
    rB: 0 | 1 | 2;
    score: number;
  } | null = null;

  for (const factor of ringFactors) {
    const rad = radiusScale * factor;
    let prevPt: Complex | null = null;
    let prevOrb: NewtonOrbit | null = null;
    let firstPt: Complex | null = null;
    let firstOrb: NewtonOrbit | null = null;

    for (let k = 0; k < angularSamples; k++) {
      const angle = (k / angularSamples) * Math.PI * 2 + 0.37;
      const pt: Complex = {
        re: centroid.re + rad * Math.cos(angle),
        im: centroid.im + rad * Math.sin(angle),
      };
      const orb = computeNewtonOrbit(pt, roots, 64);

      if (k === 0) {
        firstPt = pt;
        firstOrb = orb;
      }

      if (
        prevPt &&
        prevOrb &&
        prevOrb.converged &&
        orb.converged &&
        prevOrb.rootIndex !== -1 &&
        orb.rootIndex !== -1 &&
        prevOrb.rootIndex !== orb.rootIndex
      ) {
        const combinedSteps = prevOrb.stepsToConverge + orb.stepsToConverge;
        // Favor trajectories with 10..24 total steps so stepping (+1) tells a dramatic visual story
        const dramaBonus = 24 - Math.abs(combinedSteps - 15);
        if (!bestBracket || dramaBonus > bestBracket.score) {
          bestBracket = {
            a: prevPt,
            rA: prevOrb.rootIndex,
            b: pt,
            rB: orb.rootIndex,
            score: dramaBonus,
          };
        }
      }

      prevPt = pt;
      prevOrb = orb;
    }

    if (
      prevPt &&
      prevOrb &&
      firstPt &&
      firstOrb &&
      prevOrb.converged &&
      firstOrb.converged &&
      prevOrb.rootIndex !== -1 &&
      firstOrb.rootIndex !== -1 &&
      prevOrb.rootIndex !== firstOrb.rootIndex
    ) {
      const combinedSteps = prevOrb.stepsToConverge + firstOrb.stepsToConverge;
      const dramaBonus = 24 - Math.abs(combinedSteps - 15);
      if (!bestBracket || dramaBonus > bestBracket.score) {
        bestBracket = {
          a: prevPt,
          rA: prevOrb.rootIndex,
          b: firstPt,
          rB: firstOrb.rootIndex,
          score: dramaBonus,
        };
      }
    }

    if (bestBracket && bestBracket.score >= 16) {
      break;
    }
  }

  if (bestBracket) {
    return bisectBoundarySegment(
      bestBracket.a,
      bestBracket.rA,
      bestBracket.b,
      bestBracket.rB,
      roots,
      targetSeparation
    );
  }

  // Topological fallback: connect root 0 directly to root 1 (guaranteed to change basin!)
  const pairs: Array<[0 | 1 | 2, 0 | 1 | 2]> = [
    [0, 1],
    [1, 2],
    [0, 2],
  ];
  for (const [i, j] of pairs) {
    if (cAbs(cSub(roots[i], roots[j])) > 1e-5) {
      return bisectBoundarySegment(roots[i], i, roots[j], j, roots, targetSeparation);
    }
  }

  // Degenerate case where all 3 roots coincide at one point
  return {
    pinA: { re: roots[0].re - targetSeparation * 0.5, im: roots[0].im },
    pinB: { re: roots[0].re + targetSeparation * 0.5, im: roots[0].im },
    rootA: 0,
    rootB: 0,
    separation: targetSeparation,
  };
}

/**
 * Drops a fresh pair of nearby pins (~0.008 apart) around a clicked/tapped complex point.
 * If a fractal ridge lies within a small local capture radius (0.045), straddles the ridge
 * cleanly so tapping near a glowing filament rewards the user with a split trajectory;
 * otherwise drops the pair right around the tap point inside that basin.
 */
export function dropPairAroundPoint(
  tap: Complex,
  roots: readonly [Complex, Complex, Complex],
  targetSeparation = 0.008
): { pinA: Complex; pinB: Complex } {
  const centerOrb = computeNewtonOrbit(tap, roots, 64);
  const localRadii = [0.012, 0.026, 0.045];

  if (centerOrb.converged && centerOrb.rootIndex !== -1) {
    for (const rad of localRadii) {
      for (let k = 0; k < 12; k++) {
        const angle = (k / 12) * Math.PI * 2;
        const probe: Complex = {
          re: tap.re + rad * Math.cos(angle),
          im: tap.im + rad * Math.sin(angle),
        };
        const probeOrb = computeNewtonOrbit(probe, roots, 64);
        if (
          probeOrb.converged &&
          probeOrb.rootIndex !== -1 &&
          probeOrb.rootIndex !== centerOrb.rootIndex
        ) {
          const split = bisectBoundarySegment(
            tap,
            centerOrb.rootIndex,
            probe,
            probeOrb.rootIndex,
            roots,
            targetSeparation
          );
          return { pinA: split.pinA, pinB: split.pinB };
        }
      }
    }
  }

  const half = targetSeparation * 0.5;
  return {
    pinA: { re: tap.re - half * 0.85, im: tap.im + half * 0.52 },
    pinB: { re: tap.re + half * 0.85, im: tap.im - half * 0.52 },
  };
}
