import {
  c,
  cAbs,
  cArg,
  cDiv,
  cMul,
  cSub,
  type Complex,
} from '../../engine/math';

export type MarkerKind = 'zero' | 'pole';

export interface ComplexMarker {
  id: string;
  kind: MarkerKind;
  z: Complex;
}

export interface CancelledPair {
  id: string;
  position: Complex;
  zeroZ: Complex;
  poleZ: Complex;
}

export type DomainPresetId =
  | 'dipole'
  | 'cubic-pinwheel'
  | 'quadrupole'
  | 'double-vortex';

export interface DomainViewport {
  width: number;
  height: number;
  center: Complex;
  scale: number;
}

export const MAX_USER_FACTORS = 6;
export const SHADER_MAX_FACTORS = 8;
export const MAGNETIC_HALO_RADIUS = 0.14;
export const MAGNETIC_SNAP_RADIUS = 0.08;

export const DEFAULT_DOMAIN_SCALE = 1.78;
export const DEFAULT_DOMAIN_CENTER: Complex = { re: 0, im: 0 };

let markerCounter = 1;
export function createMarkerId(kind: MarkerKind): string {
  markerCounter += 1;
  return `${kind}-${markerCounter}`;
}

export function domainComplexToScreen(
  z: Complex,
  view: DomainViewport
): { x: number; y: number } {
  const minDim = Math.max(1, Math.min(view.width, view.height));
  const halfMin = 0.5 * minDim;
  return {
    x: 0.5 * view.width + ((z.re - view.center.re) / view.scale) * halfMin,
    y: 0.5 * view.height - ((z.im - view.center.im) / view.scale) * halfMin,
  };
}

export function domainScreenToComplex(
  x: number,
  y: number,
  view: DomainViewport
): Complex {
  const minDim = Math.max(1, Math.min(view.width, view.height));
  const halfMin = 0.5 * minDim;
  return {
    re: view.center.re + ((x - 0.5 * view.width) / halfMin) * view.scale,
    im: view.center.im + ((0.5 * view.height - y) / halfMin) * view.scale,
  };
}

export function buildDomainPreset(preset: DomainPresetId): {
  zeros: ComplexMarker[];
  poles: ComplexMarker[];
} {
  switch (preset) {
    case 'cubic-pinwheel': {
      const r = 0.84;
      const s = Math.sqrt(3) * 0.5;
      return {
        zeros: [
          { id: createMarkerId('zero'), kind: 'zero', z: c(r, 0) },
          { id: createMarkerId('zero'), kind: 'zero', z: c(-0.5 * r, s * r) },
          { id: createMarkerId('zero'), kind: 'zero', z: c(-0.5 * r, -s * r) },
        ],
        poles: [{ id: createMarkerId('pole'), kind: 'pole', z: c(0, 0) }],
      };
    }
    case 'quadrupole':
      return {
        zeros: [
          { id: createMarkerId('zero'), kind: 'zero', z: c(-0.68, 0) },
          { id: createMarkerId('zero'), kind: 'zero', z: c(0.68, 0) },
        ],
        poles: [
          { id: createMarkerId('pole'), kind: 'pole', z: c(0, 0.68) },
          { id: createMarkerId('pole'), kind: 'pole', z: c(0, -0.68) },
        ],
      };
    case 'double-vortex':
      return {
        zeros: [
          { id: createMarkerId('zero'), kind: 'zero', z: c(-0.78, 0) },
          { id: createMarkerId('zero'), kind: 'zero', z: c(0.78, 0) },
        ],
        poles: [
          { id: createMarkerId('pole'), kind: 'pole', z: c(0, 0) },
          { id: createMarkerId('pole'), kind: 'pole', z: c(0, 0) },
        ],
      };
    case 'dipole':
    default:
      return {
        zeros: [{ id: createMarkerId('zero'), kind: 'zero', z: c(-0.56, 0) }],
        poles: [{ id: createMarkerId('pole'), kind: 'pole', z: c(0.56, 0) }],
      };
  }
}

/**
 * Evaluates f(z) = prod_{j=1..Nz}(z - z_j) / prod_{k=1..Np}(z - p_k).
 * Empty products evaluate to 1 + 0i.
 */
export function evaluateRational(
  z: Complex,
  zeros: readonly Complex[],
  poles: readonly Complex[]
): {
  value: Complex;
  isPole: boolean;
  magnitude: number;
  log2Magnitude: number;
  argument: number;
} {
  let numerator = c(1, 0);
  for (const zj of zeros) {
    numerator = cMul(numerator, cSub(z, zj));
  }

  let denominator = c(1, 0);
  for (const pk of poles) {
    denominator = cMul(denominator, cSub(z, pk));
  }

  const denomMag = cAbs(denominator);
  if (denomMag < 1e-13) {
    return {
      value: c(Infinity, 0),
      isPole: true,
      magnitude: Infinity,
      log2Magnitude: Infinity,
      argument: 0,
    };
  }

  const value = cDiv(numerator, denominator);
  const magnitude = cAbs(value);
  const log2Magnitude = magnitude > 0 ? Math.log2(magnitude) : -Infinity;
  const argument = magnitude > 0 ? cArg(value) : 0;

  return {
    value,
    isPole: false,
    magnitude,
    log2Magnitude,
    argument,
  };
}

/**
 * Algebraically cancels a matching zero-pole pair within the given snap tolerance,
 * preserving f(z) identically across all z != a via (z - a)/(z - a) = 1.
 */
export function cancelMatchingZeroPolePair(
  zeros: readonly Complex[],
  poles: readonly Complex[],
  snapTolerance = MAGNETIC_HALO_RADIUS
): {
  zeros: Complex[];
  poles: Complex[];
  cancelledAt: Complex | null;
} {
  let bestZeroIdx = -1;
  let bestPoleIdx = -1;
  let bestDist = snapTolerance;

  for (let i = 0; i < zeros.length; i++) {
    for (let j = 0; j < poles.length; j++) {
      const dist = cAbs(cSub(zeros[i], poles[j]));
      if (dist <= bestDist) {
        bestDist = dist;
        bestZeroIdx = i;
        bestPoleIdx = j;
      }
    }
  }

  if (bestZeroIdx === -1 || bestPoleIdx === -1) {
    return {
      zeros: [...zeros],
      poles: [...poles],
      cancelledAt: null,
    };
  }

  const zMatch = zeros[bestZeroIdx];
  const pMatch = poles[bestPoleIdx];
  const midpoint: Complex = {
    re: 0.5 * (zMatch.re + pMatch.re),
    im: 0.5 * (zMatch.im + pMatch.im),
  };

  return {
    zeros: zeros.filter((_, idx) => idx !== bestZeroIdx),
    poles: poles.filter((_, idx) => idx !== bestPoleIdx),
    cancelledAt: midpoint,
  };
}

/**
 * Finds the closest opposite-kind marker within magnetic halo distance while dragging.
 */
export function findMagneticPartner(
  active: ComplexMarker,
  zeros: readonly ComplexMarker[],
  poles: readonly ComplexMarker[],
  haloRadius = MAGNETIC_HALO_RADIUS
): {
  partner: ComplexMarker;
  distance: number;
  withinImmediateSnap: boolean;
} | null {
  const candidates = active.kind === 'zero' ? poles : zeros;
  let best: ComplexMarker | null = null;
  let bestDist = haloRadius;

  for (const cand of candidates) {
    const d = cAbs(cSub(active.z, cand.z));
    if (d <= bestDist) {
      bestDist = d;
      best = cand;
    }
  }

  if (!best) return null;

  return {
    partner: best,
    distance: bestDist,
    withinImmediateSnap: bestDist <= MAGNETIC_SNAP_RADIUS,
  };
}

/**
 * Picks a visible, well-separated complex position when adding a new Zero or Pole.
 */
export function pickNewFactorPosition(
  kind: MarkerKind,
  zeros: readonly ComplexMarker[],
  poles: readonly ComplexMarker[]
): Complex {
  const all = [...zeros, ...poles];
  const total = all.length;
  const baseAngle = kind === 'zero' ? 0.45 : Math.PI + 0.45;
  const goldenAngle = 2.399963229728653;

  for (let attempt = 0; attempt < 24; attempt++) {
    const idx = total + attempt;
    const radius = 0.44 + ((idx * 0.21) % 0.66);
    const angle = baseAngle + idx * goldenAngle;
    const candidate: Complex = {
      re: Number((radius * Math.cos(angle)).toFixed(2)),
      im: Number((radius * Math.sin(angle)).toFixed(2)),
    };

    const tooClose = all.some((m) => cAbs(cSub(m.z, candidate)) < 0.24);
    if (!tooClose) {
      return candidate;
    }
  }

  return kind === 'zero' ? c(-0.45, 0.45) : c(0.45, -0.45);
}

const SUPERSCRIPTS = ['', '', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸'];

function formatSingleFactor(root: Complex, count: number): string {
  const re = Math.abs(root.re) < 0.005 ? 0 : root.re;
  const im = Math.abs(root.im) < 0.005 ? 0 : root.im;
  const exp = SUPERSCRIPTS[Math.min(count, 8)] ?? `^${count}`;

  if (re === 0 && im === 0) {
    return `z${exp}`;
  }

  let inner = 'z';
  if (re !== 0) {
    const signRe = re > 0 ? ' − ' : ' + ';
    inner += `${signRe}${Math.abs(re).toFixed(2)}`;
  }
  if (im !== 0) {
    const signIm = im > 0 ? ' − ' : ' + ';
    const absIm = Math.abs(im);
    const coeff = Math.abs(absIm - 1) < 0.005 ? '' : absIm.toFixed(2);
    inner += `${signIm}${coeff}i`;
  }

  return `(${inner})${exp}`;
}

function formatFactorProduct(roots: readonly Complex[]): string {
  if (roots.length === 0) return '1';

  const grouped: Array<{ root: Complex; count: number }> = [];
  for (const r of roots) {
    const existing = grouped.find((g) => cAbs(cSub(g.root, r)) < 0.015);
    if (existing) {
      existing.count += 1;
    } else {
      grouped.push({ root: r, count: 1 });
    }
  }

  return grouped.map((g) => formatSingleFactor(g.root, g.count)).join('');
}

/**
 * Formats a clean monospace algebraic formula chip string f(z) = ...
 */
export function formatRationalFormula(
  zeros: readonly Complex[],
  poles: readonly Complex[]
): string {
  if (zeros.length === 0 && poles.length === 0) {
    return 'f(z) = 1';
  }
  const num = formatFactorProduct(zeros);
  if (poles.length === 0) {
    return `f(z) = ${num}`;
  }
  const den = formatFactorProduct(poles);
  return `f(z) = ${num} / ${den}`;
}
