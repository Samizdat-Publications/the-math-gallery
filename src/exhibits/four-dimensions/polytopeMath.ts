export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];

export type PolytopeId = 'tesseract' | '16-cell' | '24-cell';

export interface Cell3D {
  id: number;
  vertices: number[];
  edges: [number, number][];
  normal4D: Vec4;
}

export interface Polytope4D {
  id: PolytopeId;
  name: string;
  shortLabel: string;
  vertices: Vec4[];
  edges: [number, number][];
  cells: Cell3D[];
}

export interface Rotation4D {
  xw: number;
  yw: number;
  zw: number;
}

export interface RotatedPolytope4D {
  polytope: Polytope4D;
  vertices: Vec4[];
  cellNormals: Vec4[];
  minW: number;
  maxW: number;
}

export interface SlicedFace {
  cellId: number;
  vertices: Vec4[];
  vertexIndices: number[];
  centroid: Vec3;
  normal: Vec3;
}

export interface SlicedEdge {
  indices: [number, number];
  a: Vec3;
  b: Vec3;
  normal: Vec3;
}

export interface SliceResult {
  w0: number;
  minW: number;
  maxW: number;
  vertices: Vec4[];
  vertexNormals: Vec3[];
  faces: SlicedFace[];
  edges: SlicedEdge[];
  tipPoints: Vec4[];
  activePolytopeEdges: boolean[];
  activePolytopeEdgeCount: number;
  shapeLabel: string;
}

export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

export const DEFAULT_OBLIQUE_ROTATION_DEG = {
  xw: 38,
  yw: 28,
  zw: 18,
} as const;

export const DEFAULT_OBLIQUE_ROTATION: Rotation4D = {
  xw: DEFAULT_OBLIQUE_ROTATION_DEG.xw * DEG_TO_RAD,
  yw: DEFAULT_OBLIQUE_ROTATION_DEG.yw * DEG_TO_RAD,
  zw: DEFAULT_OBLIQUE_ROTATION_DEG.zw * DEG_TO_RAD,
};

/**
 * Standard 4D body-diagonal rotation aligning (1, 1, 1, 1) with the W axis:
 * w_rot = (x + y + z + w) / 2.
 */
export const TESSERACT_DIAGONAL_ROTATION: Rotation4D = {
  xw: Math.atan(1),
  yw: Math.atan(1 / Math.SQRT2),
  zw: Math.atan(1 / Math.sqrt(3)),
};

const VERTEX_ON_PLANE_EPS = 1e-6;
const DEDUP_EPS = 1e-5;
const DEDUP_EPS_SQ = DEDUP_EPS * DEDUP_EPS;

function distSq4(a: Vec4, b: Vec4): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  const dw = a[3] - b[3];
  return dx * dx + dy * dy + dz * dz + dw * dw;
}

function distSq3FromVec4(a: Vec4, b: Vec4): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
}

function dot4(a: Vec4, b: Vec4): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
}

function normalize3(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z);
  if (len < 1e-12) return [0, 1, 0];
  return [x / len, y / len, z / len];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function buildEdgesByDistanceSq(vertices: Vec4[], targetDistSq: number): [number, number][] {
  const edges: [number, number][] = [];
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      if (Math.abs(distSq4(vertices[i], vertices[j]) - targetDistSq) < 1e-5) {
        edges.push([i, j]);
      }
    }
  }
  return edges;
}

function filterCellEdges(cellVertices: number[], allEdges: [number, number][]): [number, number][] {
  const set = new Set(cellVertices);
  return allEdges.filter(([a, b]) => set.has(a) && set.has(b));
}

/**
 * Tesseract (8-cell): 16 vertices (+/-1, +/-1, +/-1, +/-1), 32 edges, 8 cubic 3-cells.
 */
export function createTesseract(): Polytope4D {
  const vertices: Vec4[] = [];
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      for (const z of [-1, 1]) {
        for (const w of [-1, 1]) {
          vertices.push([x, y, z, w]);
        }
      }
    }
  }

  const edges = buildEdgesByDistanceSq(vertices, 4);
  const cells: Cell3D[] = [];
  let cellId = 0;

  for (let axis = 0; axis < 4; axis++) {
    for (const sign of [-1, 1]) {
      const cellVerts: number[] = [];
      for (let i = 0; i < vertices.length; i++) {
        if (vertices[i][axis] === sign) {
          cellVerts.push(i);
        }
      }
      const normal4D: Vec4 = [0, 0, 0, 0];
      normal4D[axis] = sign;
      cells.push({
        id: cellId++,
        vertices: cellVerts,
        edges: filterCellEdges(cellVerts, edges),
        normal4D,
      });
    }
  }

  return {
    id: 'tesseract',
    name: 'Tesseract (8-Cell)',
    shortLabel: '8-Cell',
    vertices,
    edges,
    cells,
  };
}

/**
 * 16-cell (Orthoplex): 8 vertices (permutations of (+/-2, 0, 0, 0)), 24 edges, 16 tetrahedral 3-cells.
 */
export function create16Cell(): Polytope4D {
  const vertices: Vec4[] = [];
  for (let axis = 0; axis < 4; axis++) {
    for (const sign of [-1, 1]) {
      const v: Vec4 = [0, 0, 0, 0];
      v[axis] = 2 * sign;
      vertices.push(v);
    }
  }

  const edges = buildEdgesByDistanceSq(vertices, 8);
  const cells: Cell3D[] = [];
  let cellId = 0;

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        for (const sw of [-1, 1]) {
          const signs = [sx, sy, sz, sw];
          const cellVerts: number[] = [];
          for (let axis = 0; axis < 4; axis++) {
            const idx = axis * 2 + (signs[axis] === 1 ? 1 : 0);
            cellVerts.push(idx);
          }
          const normal4D: Vec4 = [0.5 * sx, 0.5 * sy, 0.5 * sz, 0.5 * sw];
          cells.push({
            id: cellId++,
            vertices: cellVerts,
            edges: filterCellEdges(cellVerts, edges),
            normal4D,
          });
        }
      }
    }
  }

  return {
    id: '16-cell',
    name: 'Orthoplex (16-Cell)',
    shortLabel: '16-Cell',
    vertices,
    edges,
    cells,
  };
}

/**
 * 24-cell (Icositetrachoron): 24 vertices (permutations of (+/-1, +/-1, 0, 0) * sqrt(2)),
 * 96 edges, 24 octahedral 3-cells.
 */
export function create24Cell(): Polytope4D {
  const s = Math.SQRT2;
  const vertices: Vec4[] = [];

  for (let a = 0; a < 4; a++) {
    for (let b = a + 1; b < 4; b++) {
      for (const sa of [-1, 1]) {
        for (const sb of [-1, 1]) {
          const v: Vec4 = [0, 0, 0, 0];
          v[a] = sa * s;
          v[b] = sb * s;
          vertices.push(v);
        }
      }
    }
  }

  const edges = buildEdgesByDistanceSq(vertices, 4);

  // Dual 24-cell unit normals: 8 axis normals + 16 half-integer (+/-0.5)^4 normals
  const dualNormals: Vec4[] = [];
  for (let axis = 0; axis < 4; axis++) {
    for (const sign of [-1, 1]) {
      const n: Vec4 = [0, 0, 0, 0];
      n[axis] = sign;
      dualNormals.push(n);
    }
  }
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        for (const sw of [-1, 1]) {
          dualNormals.push([0.5 * sx, 0.5 * sy, 0.5 * sz, 0.5 * sw]);
        }
      }
    }
  }

  const cells: Cell3D[] = dualNormals.map((normal4D, cellId) => {
    const cellVerts: number[] = [];
    for (let i = 0; i < vertices.length; i++) {
      // Supporting hyperplane for every 3-cell of this scaled 24-cell is N · v = sqrt(2)
      if (Math.abs(dot4(normal4D, vertices[i]) - Math.SQRT2) < 1e-6) {
        cellVerts.push(i);
      }
    }
    return {
      id: cellId,
      vertices: cellVerts,
      edges: filterCellEdges(cellVerts, edges),
      normal4D,
    };
  });

  return {
    id: '24-cell',
    name: 'Icositetrachoron (24-Cell)',
    shortLabel: '24-Cell',
    vertices,
    edges,
    cells,
  };
}

const POLYTOPE_CACHE: Record<PolytopeId, Polytope4D> = {
  tesseract: createTesseract(),
  '16-cell': create16Cell(),
  '24-cell': create24Cell(),
};

export function getPolytope(id: PolytopeId): Polytope4D {
  return POLYTOPE_CACHE[id];
}

/**
 * Applies exact 4D Givens rotations in XW, YW, and ZW planes (SO(4)).
 */
export function rotateVec4(v: Vec4, rotation: Rotation4D): Vec4 {
  const [x, y, z, w] = v;

  const cxw = Math.cos(rotation.xw);
  const sxw = Math.sin(rotation.xw);
  const x1 = x * cxw - w * sxw;
  const w1 = x * sxw + w * cxw;

  const cyw = Math.cos(rotation.yw);
  const syw = Math.sin(rotation.yw);
  const y2 = y * cyw - w1 * syw;
  const w2 = y * syw + w1 * cyw;

  const czw = Math.cos(rotation.zw);
  const szw = Math.sin(rotation.zw);
  const z3 = z * czw - w2 * szw;
  const w3 = z * szw + w2 * czw;

  return [x1, y2, z3, w3];
}

export function rotatePolytope(polytope: Polytope4D, rotation: Rotation4D): RotatedPolytope4D {
  const vertices = polytope.vertices.map((v) => rotateVec4(v, rotation));
  const cellNormals = polytope.cells.map((c) => rotateVec4(c.normal4D, rotation));

  let minW = Infinity;
  let maxW = -Infinity;
  for (let i = 0; i < vertices.length; i++) {
    const w = vertices[i][3];
    if (w < minW) minW = w;
    if (w > maxW) maxW = w;
  }

  return {
    polytope,
    vertices,
    cellNormals,
    minW,
    maxW,
  };
}

function classifySliceTopology(
  vertexCount: number,
  edgeCount: number,
  faces: SlicedFace[],
  tipCount: number
): string {
  const faceCount = faces.length;
  if (faceCount === 0) {
    return tipCount > 0 ? 'Vertex Tip' : 'Empty Slice';
  }

  let tri = 0;
  let quad = 0;
  let hex = 0;
  for (const f of faces) {
    const n = f.vertices.length;
    if (n === 3) tri++;
    else if (n === 4) quad++;
    else if (n === 6) hex++;
  }

  if (faceCount === 4 && vertexCount === 4 && tri === 4) return 'Tetrahedron';
  if (faceCount === 5 && vertexCount === 5) return 'Pyramid';
  if (faceCount === 5 && vertexCount === 6) return 'Triangular Prism';
  if (faceCount === 6 && vertexCount === 8 && quad === 6) return 'Cuboid / Cube';
  if (faceCount === 8 && vertexCount === 6 && tri === 8) return 'Octahedron';
  if (faceCount === 8 && vertexCount === 12 && tri === 4 && hex === 4) return 'Truncated Tetrahedron';
  if (faceCount === 8 && vertexCount === 12 && quad === 6 && hex === 2) return 'Hexagonal Prism';
  if (faceCount === 8) return 'Beveled Octahedron';
  if (faceCount === 14 && vertexCount === 12 && tri === 8 && quad === 6) return 'Cuboctahedron';
  if (faceCount === 14 && vertexCount === 24 && quad === 6 && hex === 8) return 'Truncated Octahedron';
  if (faceCount === 12 && vertexCount === 12 && edgeCount === 24) return 'Rhombic Dodecahedron';
  if (faceCount === 24 && vertexCount === 24) return '24-Facet Crystal';

  return `${faceCount}-Facet Crystal`;
}

/**
 * Intersects a rotated 4D polytope with the hyperplane w = w0.
 * Produces deduplicated slice vertices, outward-oriented convex polygonal faces,
 * deduplicated outer intersection edges, and active 4D ghost edge flags.
 */
export function slicePolytope(rotated: RotatedPolytope4D, w0: number): SliceResult {
  const { polytope, vertices: rotVerts, cellNormals, minW, maxW } = rotated;

  const activePolytopeEdges = new Array<boolean>(polytope.edges.length).fill(false);
  let activePolytopeEdgeCount = 0;

  if (w0 < minW - VERTEX_ON_PLANE_EPS || w0 > maxW + VERTEX_ON_PLANE_EPS) {
    return {
      w0,
      minW,
      maxW,
      vertices: [],
      vertexNormals: [],
      faces: [],
      edges: [],
      tipPoints: [],
      activePolytopeEdges,
      activePolytopeEdgeCount: 0,
      shapeLabel: 'Empty Slice',
    };
  }

  for (let eIdx = 0; eIdx < polytope.edges.length; eIdx++) {
    const [ia, ib] = polytope.edges[eIdx];
    const wa = rotVerts[ia][3];
    const wb = rotVerts[ib][3];
    const lo = Math.min(wa, wb) - VERTEX_ON_PLANE_EPS;
    const hi = Math.max(wa, wb) + VERTEX_ON_PLANE_EPS;
    if (w0 >= lo && w0 <= hi) {
      activePolytopeEdges[eIdx] = true;
      activePolytopeEdgeCount++;
    }
  }

  const tipPoints: Vec4[] = [];
  for (let i = 0; i < rotVerts.length; i++) {
    if (Math.abs(rotVerts[i][3] - w0) <= VERTEX_ON_PLANE_EPS) {
      const candidate = rotVerts[i];
      let dup = false;
      for (let j = 0; j < tipPoints.length; j++) {
        if (distSq3FromVec4(candidate, tipPoints[j]) < DEDUP_EPS_SQ) {
          dup = true;
          break;
        }
      }
      if (!dup) tipPoints.push(candidate);
    }
  }

  const globalVertices: Vec4[] = [];
  const globalVertexNormalAcc: Vec3[] = [];
  const faces: SlicedFace[] = [];

  const getOrAddGlobalVertex = (pt: Vec4): number => {
    for (let i = 0; i < globalVertices.length; i++) {
      if (distSq3FromVec4(pt, globalVertices[i]) < DEDUP_EPS_SQ) {
        return i;
      }
    }
    globalVertices.push(pt);
    globalVertexNormalAcc.push([0, 0, 0]);
    return globalVertices.length - 1;
  };

  for (let cIdx = 0; cIdx < polytope.cells.length; cIdx++) {
    const cell = polytope.cells[cIdx];
    const n4 = cellNormals[cIdx];
    const n3Len = Math.hypot(n4[0], n4[1], n4[2]);

    // A 3-cell parallel to w = w0 has zero 3D normal component; its 2D boundary
    // facets are already contributed by its adjacent non-parallel 3-cells.
    if (n3Len < 1e-6) {
      continue;
    }

    const normal: Vec3 = [n4[0] / n3Len, n4[1] / n3Len, n4[2] / n3Len];
    const rawPts: Vec4[] = [];

    // 1. Cell vertices lying directly on w = w0 within 1e-6
    for (let k = 0; k < cell.vertices.length; k++) {
      const v = rotVerts[cell.vertices[k]];
      if (Math.abs(v[3] - w0) <= VERTEX_ON_PLANE_EPS) {
        rawPts.push(v);
      }
    }

    // 2. Cell edges strictly crossing w = w0
    for (let k = 0; k < cell.edges.length; k++) {
      const [ia, ib] = cell.edges[k];
      const a = rotVerts[ia];
      const b = rotVerts[ib];
      const da = a[3] - w0;
      const db = b[3] - w0;

      if ((da < -VERTEX_ON_PLANE_EPS && db > VERTEX_ON_PLANE_EPS) ||
          (da > VERTEX_ON_PLANE_EPS && db < -VERTEX_ON_PLANE_EPS)) {
        const t = (w0 - a[3]) / (b[3] - a[3]);
        rawPts.push([
          a[0] + t * (b[0] - a[0]),
          a[1] + t * (b[1] - a[1]),
          a[2] + t * (b[2] - a[2]),
          a[3] + t * (b[3] - a[3]),
        ]);
      }
    }

    if (rawPts.length < 3) continue;

    // 3. Deduplicate polygon vertices within 1e-5
    const uniquePts: Vec4[] = [];
    for (let i = 0; i < rawPts.length; i++) {
      const pt = rawPts[i];
      let dup = false;
      for (let j = 0; j < uniquePts.length; j++) {
        if (distSq3FromVec4(pt, uniquePts[j]) < DEDUP_EPS_SQ) {
          dup = true;
          break;
        }
      }
      if (!dup) uniquePts.push(pt);
    }

    if (uniquePts.length < 3) continue;

    // 4. Compute polygon centroid
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < uniquePts.length; i++) {
      cx += uniquePts[i][0];
      cy += uniquePts[i][1];
      cz += uniquePts[i][2];
    }
    const invN = 1 / uniquePts.length;
    const centroid: Vec3 = [cx * invN, cy * invN, cz * invN];

    // Deduplicate rare ridge-coincident faces when two cells meet purely at w = w0
    let duplicateFace = false;
    for (let fIdx = 0; fIdx < faces.length; fIdx++) {
      const existing = faces[fIdx];
      if (existing.vertices.length === uniquePts.length) {
        const dx = existing.centroid[0] - centroid[0];
        const dy = existing.centroid[1] - centroid[1];
        const dz = existing.centroid[2] - centroid[2];
        if (dx * dx + dy * dy + dz * dz < 1e-8) {
          duplicateFace = true;
          break;
        }
      }
    }
    if (duplicateFace) continue;

    // 5. Build right-handed tangent basis (basisU, basisV, normal) in polygon plane
    let refVec: Vec3 | null = null;
    for (let i = 0; i < uniquePts.length; i++) {
      const rx = uniquePts[i][0] - centroid[0];
      const ry = uniquePts[i][1] - centroid[1];
      const rz = uniquePts[i][2] - centroid[2];
      const rDotN = rx * normal[0] + ry * normal[1] + rz * normal[2];
      const px = rx - rDotN * normal[0];
      const py = ry - rDotN * normal[1];
      const pz = rz - rDotN * normal[2];
      const len = Math.hypot(px, py, pz);
      if (len > 1e-6) {
        refVec = [px / len, py / len, pz / len];
        break;
      }
    }
    if (!refVec) continue;

    const basisU = refVec;
    const basisV = cross3(normal, basisU);

    // 6. Cyclically sort vertices CCW around outward cell normal
    const withAngles = uniquePts.map((pt) => {
      const rel: Vec3 = [pt[0] - centroid[0], pt[1] - centroid[1], pt[2] - centroid[2]];
      const angle = Math.atan2(dot3(rel, basisV), dot3(rel, basisU));
      return { pt, angle };
    });
    withAngles.sort((a, b) => a.angle - b.angle);

    const sortedVerts = withAngles.map((item) => item.pt);

    // Ensure non-degenerate 2D polygon area (guards against collinear edge touch)
    let areaAcc = 0;
    for (let i = 1; i < sortedVerts.length - 1; i++) {
      const e1: Vec3 = [
        sortedVerts[i][0] - sortedVerts[0][0],
        sortedVerts[i][1] - sortedVerts[0][1],
        sortedVerts[i][2] - sortedVerts[0][2],
      ];
      const e2: Vec3 = [
        sortedVerts[i + 1][0] - sortedVerts[0][0],
        sortedVerts[i + 1][1] - sortedVerts[0][1],
        sortedVerts[i + 1][2] - sortedVerts[0][2],
      ];
      const cr = cross3(e1, e2);
      areaAcc += Math.hypot(cr[0], cr[1], cr[2]) * 0.5;
    }
    if (areaAcc < 1e-9) continue;

    const vertexIndices = sortedVerts.map((pt) => {
      const gIdx = getOrAddGlobalVertex(pt);
      globalVertexNormalAcc[gIdx][0] += normal[0];
      globalVertexNormalAcc[gIdx][1] += normal[1];
      globalVertexNormalAcc[gIdx][2] += normal[2];
      return gIdx;
    });

    faces.push({
      cellId: cell.id,
      vertices: sortedVerts,
      vertexIndices,
      centroid,
      normal,
    });
  }

  if (faces.length === 0) {
    return {
      w0,
      minW,
      maxW,
      vertices: [],
      vertexNormals: [],
      faces: [],
      edges: [],
      tipPoints,
      activePolytopeEdges,
      activePolytopeEdgeCount,
      shapeLabel: classifySliceTopology(0, 0, [], tipPoints.length),
    };
  }

  // Extract deduplicated outer intersection edges & their outward bisector normals
  const edgeMap = new Map<string, { indices: [number, number]; nx: number; ny: number; nz: number }>();
  for (let fIdx = 0; fIdx < faces.length; fIdx++) {
    const face = faces[fIdx];
    const m = face.vertexIndices.length;
    for (let i = 0; i < m; i++) {
      const ia = face.vertexIndices[i];
      const ib = face.vertexIndices[(i + 1) % m];
      if (ia === ib) continue;
      const lo = Math.min(ia, ib);
      const hi = Math.max(ia, ib);
      const key = `${lo}:${hi}`;
      const entry = edgeMap.get(key);
      if (entry) {
        entry.nx += face.normal[0];
        entry.ny += face.normal[1];
        entry.nz += face.normal[2];
      } else {
        edgeMap.set(key, {
          indices: [lo, hi],
          nx: face.normal[0],
          ny: face.normal[1],
          nz: face.normal[2],
        });
      }
    }
  }

  const edges: SlicedEdge[] = [];
  for (const entry of edgeMap.values()) {
    const va = globalVertices[entry.indices[0]];
    const vb = globalVertices[entry.indices[1]];
    edges.push({
      indices: entry.indices,
      a: [va[0], va[1], va[2]],
      b: [vb[0], vb[1], vb[2]],
      normal: normalize3(entry.nx, entry.ny, entry.nz),
    });
  }

  const vertexNormals: Vec3[] = globalVertexNormalAcc.map(([nx, ny, nz]) =>
    normalize3(nx, ny, nz)
  );

  const shapeLabel = classifySliceTopology(globalVertices.length, edges.length, faces, tipPoints.length);

  return {
    w0,
    minW,
    maxW,
    vertices: globalVertices,
    vertexNormals,
    faces,
    edges,
    tipPoints,
    activePolytopeEdges,
    activePolytopeEdgeCount,
    shapeLabel,
  };
}

/**
 * Projects a rotated 4D point (x, y, z, w) into 3D space using a gentle 4D perspective
 * centered on the active hyperplane w = w0 so that any point with w === w0 lands identically
 * on (x, y, z), while w != w0 separates cleanly into nested 4D wireframe ghost shells.
 */
export function project4DGhostPoint(v: Vec4, w0: number, cameraDist4D = 5.6): Vec3 {
  const dw = v[3] - w0;
  const denom = Math.max(0.8, cameraDist4D - dw);
  const scale = cameraDist4D / denom;
  return [v[0] * scale, v[1] * scale, v[2] * scale];
}
