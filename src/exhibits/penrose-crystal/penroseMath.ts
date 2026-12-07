export const GOLDEN_RATIO = (1 + Math.sqrt(5)) / 2;
const INV_PHI = 1 / GOLDEN_RATIO;
const INV_PHI2 = 1 / (GOLDEN_RATIO * GOLDEN_RATIO);
const TAU = Math.PI * 2;

export type ConwayStarType =
  | 'Sun'
  | 'Star'
  | 'Ace'
  | 'Deuce'
  | 'Jack'
  | 'Queen'
  | 'King';

export type PenroseRhombKind = 'thick' | 'thin';

export interface PenrosePoint {
  x: number;
  y: number;
}

export interface PenroseRhomb {
  id: number;
  kind: PenroseRhombKind;
  /** Counter-clockwise quad vertices for crack-free polygon rendering */
  vertices: [PenrosePoint, PenrosePoint, PenrosePoint, PenrosePoint];
  A: PenrosePoint;
  B1: PenrosePoint;
  C: PenrosePoint;
  B2: PenrosePoint;
  center: PenrosePoint;
  /** Angle of the primary symmetry diagonal for directional marquetry sheen */
  axisAngle: number;
}

export interface PenroseVertexStar {
  id: number;
  x: number;
  y: number;
  starType: ConwayStarType;
  motifLabel: string;
  /** Exact cyclic local tile neighborhood signature */
  signature: string;
  /** Exact canonical orientation angle in [0, 2*PI) */
  theta: number;
  /** Incident rhomb IDs ordered counter-clockwise around this vertex */
  rhombIds: number[];
  degree: number;
  symmetryFold: 1 | 5;
}

export interface AmmannLine {
  family: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PenroseTilingData {
  generations: number;
  edgeLength: number;
  outerRadius: number;
  decagonVertices: PenrosePoint[];
  rhombs: PenroseRhomb[];
  thickCount: number;
  thinCount: number;
  thickToThinRatio: number;
  interiorVertices: PenroseVertexStar[];
  verticesBySignature: Map<string, PenroseVertexStar[]>;
  ammannLines: AmmannLine[];
}

interface RobinsonTriangle {
  kind: 'T' | 't';
  A: PenrosePoint;
  B: PenrosePoint;
  C: PenrosePoint;
}

type ArrowedCornerRole = 'TA' | 'TB' | 'TC' | 'tA' | 'tB' | 'tC';

interface IncidentCorner {
  role: ArrowedCornerRole;
  units36: number;
  bisector: number;
  rhombId: number;
}

export function normalizeAngle2Pi(angle: number): number {
  let mod = angle % TAU;
  if (mod < 0) mod += TAU;
  if (mod >= TAU - 1e-12) mod = 0;
  return mod;
}

function lerpPoint(p: PenrosePoint, q: PenrosePoint, t: number): PenrosePoint {
  return {
    x: p.x + (q.x - p.x) * t,
    y: p.y + (q.y - p.y) * t,
  };
}

function pointKey(p: PenrosePoint): string {
  return `${Math.round(p.x * 1e5)},${Math.round(p.y * 1e5)}`;
}

function undirectedEdgeKey(p: PenrosePoint, q: PenrosePoint): string {
  const kp = pointKey(p);
  const kq = pointKey(q);
  return kp < kq ? `${kp}|${kq}` : `${kq}|${kp}`;
}

/**
 * Build initial 20-triangle decagonal Sun wheel (5 central thick rhombs = 10 obtuse
 * Robinson triangles, plus 5 valley thin rhombs = 10 acute Robinson triangles completing
 * a regular convex decagon of outer radius phi * baseRadius).
 */
function createDecagonalSunWheel(baseRadius: number): {
  triangles: RobinsonTriangle[];
  outerRadius: number;
  decagonVertices: PenrosePoint[];
} {
  const triangles: RobinsonTriangle[] = [];
  const origin: PenrosePoint = { x: 0, y: 0 };
  const outerRadius = GOLDEN_RATIO * baseRadius;

  for (let k = 0; k < 5; k++) {
    const ang = (TAU * k) / 5;
    const angNext = (TAU * (k + 1)) / 5;
    const angMid = ang + Math.PI / 5;
    const angPrevMid = ang - Math.PI / 5;

    const C0: PenrosePoint = {
      x: outerRadius * Math.cos(ang),
      y: outerRadius * Math.sin(ang),
    };
    const C1: PenrosePoint = {
      x: outerRadius * Math.cos(angNext),
      y: outerRadius * Math.sin(angNext),
    };
    const B: PenrosePoint = {
      x: baseRadius * Math.cos(angMid),
      y: baseRadius * Math.sin(angMid),
    };
    const BPrev: PenrosePoint = {
      x: baseRadius * Math.cos(angPrevMid),
      y: baseRadius * Math.sin(angPrevMid),
    };
    const D: PenrosePoint = {
      x: outerRadius * Math.cos(angMid),
      y: outerRadius * Math.sin(angMid),
    };

    // Inner thick rhomb k (two obtuse 36-108-36 Robinson triangles sharing long diagonal O-C0)
    triangles.push({ kind: 'T', A: origin, B, C: C0 });
    triangles.push({ kind: 'T', A: origin, B: BPrev, C: C0 });

    // Valley thin rhomb k (two acute 72-36-72 Robinson triangles sharing short diagonal B-D)
    triangles.push({ kind: 't', A: B, B: C0, C: D });
    triangles.push({ kind: 't', A: B, B: C1, C: D });
  }

  const decagonVertices: PenrosePoint[] = [];
  for (let m = 0; m < 10; m++) {
    const a = (TAU * m) / 10;
    decagonVertices.push({
      x: outerRadius * Math.cos(a),
      y: outerRadius * Math.sin(a),
    });
  }

  return { triangles, outerRadius, decagonVertices };
}

/**
 * Perform one exact generation of P3 Robinson triangle deflation (scaling by 1 / phi):
 *   Thick half T(A, B, C) -> T(B, Q, A) + T(C, R, Q) + t(R, Q, B)
 *   Thin half  t(A, B, C) -> T(B, P, C) + t(P, C, A)
 */
function deflateRobinsonOnce(triangles: RobinsonTriangle[]): RobinsonTriangle[] {
  const next: RobinsonTriangle[] = new Array(triangles.length * 3);
  let outIdx = 0;

  for (let i = 0; i < triangles.length; i++) {
    const tr = triangles[i];
    const { A, B, C } = tr;
    if (tr.kind === 'T') {
      const Q = lerpPoint(A, C, INV_PHI2);
      const R = lerpPoint(C, B, INV_PHI);
      next[outIdx++] = { kind: 'T', A: B, B: Q, C: A };
      next[outIdx++] = { kind: 'T', A: C, B: R, C: Q };
      next[outIdx++] = { kind: 't', A: R, B: Q, C: B };
    } else {
      const P = lerpPoint(B, A, INV_PHI);
      next[outIdx++] = { kind: 'T', A: B, B: P, C: C };
      next[outIdx++] = { kind: 't', A: P, B: C, C: A };
    }
  }

  next.length = outIdx;
  return next;
}

function classifyVertexCorners(corners: IncidentCorner[]): {
  starType: ConwayStarType;
  motifLabel: string;
  signature: string;
  theta: number;
  symmetryFold: 1 | 5;
} {
  const roles = corners.map((c) => c.role);
  const n = corners.length;

  // Canonical dihedral role string for lookup
  let canonical = '';
  for (let s = 0; s < n; s++) {
    const fwd = roles.slice(s).concat(roles.slice(0, s)).join('-');
    if (!canonical || fwd < canonical) canonical = fwd;
    const revArr = roles.slice().reverse();
    const rev = revArr.slice(s).concat(revArr.slice(0, s)).join('-');
    if (rev < canonical) canonical = rev;
  }

  if (canonical === 'TC-TC-TC-TC-TC') {
    let minTheta = TAU;
    for (const c of corners) {
      const a = normalizeAngle2Pi(c.bisector);
      if (a < minTheta) minTheta = a;
    }
    return {
      starType: 'Sun',
      motifLabel: 'Sun',
      signature: '2-2-2-2-2:Sun',
      theta: minTheta === TAU ? 0 : minTheta,
      symmetryFold: 5,
    };
  }

  if (canonical === 'TA-TA-TA-TA-TA') {
    let minTheta = TAU;
    for (const c of corners) {
      const a = normalizeAngle2Pi(c.bisector);
      if (a < minTheta) minTheta = a;
    }
    return {
      starType: 'Star',
      motifLabel: 'Star',
      signature: '2-2-2-2-2:Star',
      theta: minTheta === TAU ? 0 : minTheta,
      symmetryFold: 5,
    };
  }

  if (canonical === 'TB-TB-tA') {
    const unique = corners.find((c) => c.role === 'tA') ?? corners[0];
    return {
      starType: 'Ace',
      motifLabel: 'Ace',
      signature: '3-3-4:Ace',
      theta: normalizeAngle2Pi(unique.bisector),
      symmetryFold: 1,
    };
  }

  if (canonical === 'TA-tC-tC') {
    const unique = corners.find((c) => c.role === 'TA') ?? corners[0];
    return {
      starType: 'Deuce',
      motifLabel: 'Deuce',
      signature: '2-4-4:Deuce',
      theta: normalizeAngle2Pi(unique.bisector),
      symmetryFold: 1,
    };
  }

  if (canonical === 'TB-TB-tB-TC-tB') {
    const unique = corners.find((c) => c.role === 'TC') ?? corners[0];
    return {
      starType: 'Jack',
      motifLabel: 'Jack',
      signature: '1-2-1-3-3:Jack',
      theta: normalizeAngle2Pi(unique.bisector),
      symmetryFold: 1,
    };
  }

  if (canonical === 'TC-TC-TC-TC-tB-tB') {
    const thinSpikes = corners.filter((c) => c.role === 'tB');
    const sx = thinSpikes.reduce((acc, c) => acc + Math.cos(c.bisector), 0);
    const sy = thinSpikes.reduce((acc, c) => acc + Math.sin(c.bisector), 0);
    return {
      starType: 'Queen',
      motifLabel: 'Queen',
      signature: '1-1-2-2-2-2:Queen',
      theta: normalizeAngle2Pi(Math.atan2(sy, sx)),
      symmetryFold: 1,
    };
  }

  if (canonical === 'TA-TA-TA-tC') {
    const thinBase = corners.find((c) => c.role === 'tC') ?? corners[0];
    return {
      starType: 'Queen',
      motifLabel: 'Crown',
      signature: '2-2-2-4:Crown',
      theta: normalizeAngle2Pi(thinBase.bisector + Math.PI),
      symmetryFold: 1,
    };
  }

  if (canonical === 'TC-TC-tB-tB-TC-tB-tB') {
    let isolated = corners[0];
    for (let i = 0; i < n; i++) {
      const prev = corners[(i - 1 + n) % n];
      const curr = corners[i];
      const next = corners[(i + 1) % n];
      if (curr.role === 'TC' && prev.role === 'tB' && next.role === 'tB') {
        isolated = curr;
        break;
      }
    }
    return {
      starType: 'King',
      motifLabel: 'King',
      signature: '1-1-2-1-1-2-2:King',
      theta: normalizeAngle2Pi(isolated.bisector),
      symmetryFold: 1,
    };
  }

  return {
    starType: 'Jack',
    motifLabel: 'Motif',
    signature: canonical,
    theta: normalizeAngle2Pi(corners[0]?.bisector ?? 0),
    symmetryFold: 1,
  };
}

/**
 * Clip infinite straight line { p : dot(p, normal) = offset } against a convex polygon.
 */
function clipLineToConvexPolygon(
  nx: number,
  ny: number,
  offset: number,
  polygon: PenrosePoint[]
): [PenrosePoint, PenrosePoint] | null {
  const tx = -ny;
  const ty = nx;
  const x0 = nx * offset;
  const y0 = ny * offset;

  let tMin = -Infinity;
  let tMax = Infinity;
  const m = polygon.length;

  for (let i = 0; i < m; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % m];
    // Inward left-hand normal of CCW polygon edge a -> b
    const enx = -(b.y - a.y);
    const eny = b.x - a.x;
    const numer = (a.x - x0) * enx + (a.y - y0) * eny;
    const denom = tx * enx + ty * eny;

    if (Math.abs(denom) < 1e-11) {
      if (numer > 1e-9) return null;
    } else {
      const tHit = numer / denom;
      if (denom > 0) {
        // Entering polygon half-plane: t >= tHit
        if (tHit > tMin) tMin = tHit;
      } else {
        // Exiting polygon half-plane: t <= tHit
        if (tHit < tMax) tMax = tHit;
      }
    }
  }

  if (tMax - tMin <= 1e-5) return null;
  return [
    { x: x0 + tx * tMin, y: y0 + ty * tMin },
    { x: x0 + tx * tMax, y: y0 + ty * tMax },
  ];
}

/**
 * Build the 5 families of straight Fibonacci-spaced Ammann quasilattice lines
 * (L / S = phi) clipped cleanly to the regular convex decagon boundary.
 */
function buildAmmannQuasilattice(
  edgeLength: number,
  outerRadius: number,
  decagonVertices: PenrosePoint[]
): AmmannLine[] {
  const shortStep = (Math.sqrt(5) * 0.5) * edgeLength;
  const longStep = GOLDEN_RATIO * shortStep;

  // Generate positive 1D Sturmian Fibonacci offsets: x(0) = L/2 so across 0 spacing is L,
  // followed by S, L, L, S, L, S... with strict L/S = phi and zero SS pairs.
  const positiveOffsets: number[] = [];
  for (let m = 0; m < 64; m++) {
    const pos =
      0.5 * longStep +
      m * shortStep +
      Math.floor((m * INV_PHI) + 1e-9) * (longStep - shortStep);
    if (pos >= outerRadius * 0.995) break;
    positiveOffsets.push(pos);
  }

  const lines: AmmannLine[] = [];
  for (let family = 0; family < 5; family++) {
    const angle = (TAU * family) / 5;
    const nx = Math.cos(angle);
    const ny = Math.sin(angle);

    for (const mag of positiveOffsets) {
      for (const sign of [-1, 1] as const) {
        const clipped = clipLineToConvexPolygon(nx, ny, sign * mag, decagonVertices);
        if (clipped) {
          lines.push({
            family,
            x1: clipped[0].x,
            y1: clipped[0].y,
            x2: clipped[1].x,
            y2: clipped[1].y,
          });
        }
      }
    }
  }

  return lines;
}

/**
 * Generate a complete, crack-free P3 Penrose Rhomb tiling via Robinson triangle deflation
 * (default 6 generations -> 3,010 rhombs inside a convex decagon) and build the full
 * interior Conway vertex-star adjacency graph.
 */
export function generatePenroseTiling(
  generations = 6,
  baseRadius = 100
): PenroseTilingData {
  const { triangles: seedTriangles, outerRadius, decagonVertices } =
    createDecagonalSunWheel(baseRadius);

  let triangles = seedTriangles;
  for (let g = 0; g < generations; g++) {
    triangles = deflateRobinsonOnce(triangles);
  }

  const edgeLength = baseRadius * Math.pow(INV_PHI, generations);

  // Pair triangles sharing their base AC into complete 4-sided thick and thin rhombs
  const pendingBases = new Map<string, RobinsonTriangle>();
  const rhombs: PenroseRhomb[] = [];
  let thickCount = 0;
  let thinCount = 0;

  for (let i = 0; i < triangles.length; i++) {
    const tr = triangles[i];
    const baseKey = `${tr.kind}:${undirectedEdgeKey(tr.A, tr.C)}`;
    const partner = pendingBases.get(baseKey);

    if (!partner) {
      pendingBases.set(baseKey, tr);
      continue;
    }

    pendingBases.delete(baseKey);
    const kind: PenroseRhombKind = tr.kind === 'T' ? 'thick' : 'thin';
    if (kind === 'thick') thickCount++;
    else thinCount++;

    const A = tr.A;
    const B1 = tr.B;
    const C = tr.C;
    const B2 = partner.B;

    // Ensure counter-clockwise polygon winding for Canvas2D rendering
    const quad: [PenrosePoint, PenrosePoint, PenrosePoint, PenrosePoint] = [A, B1, C, B2];
    const cross =
      (quad[1].x - quad[0].x) * (quad[2].y - quad[0].y) -
      (quad[1].y - quad[0].y) * (quad[2].x - quad[0].x);
    if (cross < 0) {
      quad.reverse();
    }

    const center: PenrosePoint = {
      x: 0.25 * (A.x + B1.x + C.x + B2.x),
      y: 0.25 * (A.y + B1.y + C.y + B2.y),
    };

    const axisAngle =
      kind === 'thick'
        ? Math.atan2(C.y - A.y, C.x - A.x)
        : Math.atan2(B2.y - B1.y, B2.x - B1.x);

    rhombs.push({
      id: rhombs.length,
      kind,
      vertices: quad,
      A,
      B1,
      C,
      B2,
      center,
      axisAngle,
    });
  }

  // Build vertex -> incident rhomb corner adjacency map
  const rawVertices = new Map<
    string,
    { x: number; y: number; corners: IncidentCorner[] }
  >();

  const addCorner = (
    pt: PenrosePoint,
    opposite: PenrosePoint,
    role: ArrowedCornerRole,
    units36: number,
    rhombId: number
  ) => {
    const key = pointKey(pt);
    let entry = rawVertices.get(key);
    if (!entry) {
      entry = { x: pt.x, y: pt.y, corners: [] };
      rawVertices.set(key, entry);
    }
    entry.corners.push({
      role,
      units36,
      bisector: Math.atan2(opposite.y - pt.y, opposite.x - pt.x),
      rhombId,
    });
  };

  for (let i = 0; i < rhombs.length; i++) {
    const r = rhombs[i];
    if (r.kind === 'thick') {
      addCorner(r.A, r.C, 'TA', 2, r.id);
      addCorner(r.B1, r.B2, 'TB', 3, r.id);
      addCorner(r.C, r.A, 'TC', 2, r.id);
      addCorner(r.B2, r.B1, 'TB', 3, r.id);
    } else {
      addCorner(r.A, r.C, 'tA', 4, r.id);
      addCorner(r.B1, r.B2, 'tB', 1, r.id);
      addCorner(r.C, r.A, 'tC', 4, r.id);
      addCorner(r.B2, r.B1, 'tB', 1, r.id);
    }
  }

  const interiorVertices: PenroseVertexStar[] = [];
  const verticesBySignature = new Map<string, PenroseVertexStar[]>();

  for (const entry of rawVertices.values()) {
    const angleSumUnits = entry.corners.reduce((sum, c) => sum + c.units36, 0);
    // Interior vertices cover a full 360 deg = 10 * 36 deg
    if (angleSumUnits !== 10) continue;

    entry.corners.sort((a, b) => a.bisector - b.bisector);
    const classified = classifyVertexCorners(entry.corners);

    const star: PenroseVertexStar = {
      id: interiorVertices.length,
      x: entry.x,
      y: entry.y,
      starType: classified.starType,
      motifLabel: classified.motifLabel,
      signature: classified.signature,
      theta: classified.theta,
      rhombIds: entry.corners.map((c) => c.rhombId),
      degree: entry.corners.length,
      symmetryFold: classified.symmetryFold,
    };

    interiorVertices.push(star);
    let group = verticesBySignature.get(star.signature);
    if (!group) {
      group = [];
      verticesBySignature.set(star.signature, group);
    }
    group.push(star);
  }

  const ammannLines = buildAmmannQuasilattice(edgeLength, outerRadius, decagonVertices);

  return {
    generations,
    edgeLength,
    outerRadius,
    decagonVertices,
    rhombs,
    thickCount,
    thinCount,
    thickToThinRatio: thickCount / Math.max(1, thinCount),
    interiorVertices,
    verticesBySignature,
    ammannLines,
  };
}

export function findNearestVertexStar(
  tiling: PenroseTilingData,
  worldX: number,
  worldY: number,
  maxDist = tiling.edgeLength * 0.95
): PenroseVertexStar | null {
  let best: PenroseVertexStar | null = null;
  let bestDistSq = maxDist * maxDist;

  for (let i = 0; i < tiling.interiorVertices.length; i++) {
    const v = tiling.interiorVertices[i];
    const dx = v.x - worldX;
    const dy = v.y - worldY;
    const dSq = dx * dx + dy * dy;
    if (dSq <= bestDistSq) {
      bestDistSq = dSq;
      best = v;
    }
  }
  return best;
}

export function findCongruentVertexStars(
  tiling: PenroseTilingData,
  vertexId: number
): {
  target: PenroseVertexStar;
  matches: PenroseVertexStar[];
  distinctOrientations: number;
} | null {
  const target = tiling.interiorVertices[vertexId];
  if (!target) return null;

  const matches = tiling.verticesBySignature.get(target.signature) ?? [target];
  const angleBins = new Set<number>();
  const step = Math.PI / 5; // 36 deg crystal orientation quantum
  for (let i = 0; i < matches.length; i++) {
    const bin = ((Math.round(matches[i].theta / step) % 10) + 10) % 10;
    angleBins.add(bin);
  }

  return {
    target,
    matches,
    distinctOrientations: angleBins.size,
  };
}
