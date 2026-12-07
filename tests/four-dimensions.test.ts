import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OBLIQUE_ROTATION,
  TESSERACT_DIAGONAL_ROTATION,
  create16Cell,
  create24Cell,
  createTesseract,
  getPolytope,
  project4DGhostPoint,
  rotatePolytope,
  rotateVec4,
  slicePolytope,
  type PolytopeId,
} from '../src/exhibits/four-dimensions/polytopeMath';

describe('4D Polytope Construction & Hyperplane Slicing', () => {
  it('constructs exact combinatorics for Tesseract, 16-cell, and 24-cell', () => {
    const tesseract = createTesseract();
    expect(tesseract.vertices).toHaveLength(16);
    expect(tesseract.edges).toHaveLength(32);
    expect(tesseract.cells).toHaveLength(8);
    for (const cell of tesseract.cells) {
      expect(cell.vertices).toHaveLength(8);
      expect(cell.edges).toHaveLength(12);
    }

    const orthoplex = create16Cell();
    expect(orthoplex.vertices).toHaveLength(8);
    expect(orthoplex.edges).toHaveLength(24);
    expect(orthoplex.cells).toHaveLength(16);
    for (const cell of orthoplex.cells) {
      expect(cell.vertices).toHaveLength(4);
      expect(cell.edges).toHaveLength(6);
    }

    const cell24 = create24Cell();
    expect(cell24.vertices).toHaveLength(24);
    expect(cell24.edges).toHaveLength(96);
    expect(cell24.cells).toHaveLength(24);
    for (const cell of cell24.cells) {
      expect(cell.vertices).toHaveLength(6);
      expect(cell.edges).toHaveLength(12);
    }
  });

  it('preserves 4D Euclidean lengths under Givens XW/YW/ZW rotations', () => {
    const tesseract = createTesseract();
    for (const v of tesseract.vertices) {
      const r = rotateVec4(v, DEFAULT_OBLIQUE_ROTATION);
      const normSqOrig = v[0] * v[0] + v[1] * v[1] + v[2] * v[2] + v[3] * v[3];
      const normSqRot = r[0] * r[0] + r[1] * r[1] + r[2] * r[2] + r[3] * r[3];
      expect(normSqRot).toBeCloseTo(normSqOrig, 10);
    }
  });

  it('produces an empty slice outside the rotated w-extent', () => {
    const tesseract = createTesseract();
    const partialDiag = rotatePolytope(tesseract, {
      xw: Math.atan(1),
      yw: Math.atan(1 / Math.SQRT2),
      zw: 0,
    });
    expect(slicePolytope(partialDiag, partialDiag.minW - 0.05).faces).toHaveLength(0);
    expect(slicePolytope(partialDiag, partialDiag.maxW + 0.05).vertices).toHaveLength(0);

    const fullDiag = rotatePolytope(tesseract, TESSERACT_DIAGONAL_ROTATION);
    expect(fullDiag.minW).toBeCloseTo(-2, 8);
    expect(fullDiag.maxW).toBeCloseTo(2, 8);

    const below = slicePolytope(fullDiag, fullDiag.minW - 0.02);
    const above = slicePolytope(fullDiag, fullDiag.maxW + 0.02);
    expect(below.faces).toHaveLength(0);
    expect(below.vertices).toHaveLength(0);
    expect(below.edges).toHaveLength(0);
    expect(above.faces).toHaveLength(0);
    expect(above.vertices).toHaveLength(0);
    expect(above.edges).toHaveLength(0);
  });

  it('yields a regular octahedron (6 vertices, 8 faces) at w = 0 under standard Tesseract diagonal slice, plus truncated tetrahedron and tetrahedron stages', () => {
    const tesseract = createTesseract();
    const rotated = rotatePolytope(tesseract, TESSERACT_DIAGONAL_ROTATION);

    // Central slice w = 0 -> Octahedron (6V, 12E, 8F)
    const centerSlice = slicePolytope(rotated, 0);
    expect(centerSlice.vertices).toHaveLength(6);
    expect(centerSlice.faces).toHaveLength(8);
    expect(centerSlice.edges).toHaveLength(12);
    expect(centerSlice.shapeLabel).toBe('Octahedron');
    for (const face of centerSlice.faces) {
      expect(face.vertices).toHaveLength(3);
      for (const v of face.vertices) {
        expect(Math.abs(v[3] - 0)).toBeLessThan(1e-5);
      }
    }

    // Intermediate slice w = 0.5 -> Truncated Tetrahedron (12V, 18E, 8F: 4 triangles + 4 hexagons)
    const midSlice = slicePolytope(rotated, 0.5);
    expect(midSlice.vertices).toHaveLength(12);
    expect(midSlice.edges).toHaveLength(18);
    expect(midSlice.faces).toHaveLength(8);
    expect(midSlice.shapeLabel).toBe('Truncated Tetrahedron');

    // Near-corner slice w = 1.5 -> Tetrahedron (4V, 6E, 4F)
    const cornerSlice = slicePolytope(rotated, 1.5);
    expect(cornerSlice.vertices).toHaveLength(4);
    expect(cornerSlice.edges).toHaveLength(6);
    expect(cornerSlice.faces).toHaveLength(4);
    expect(cornerSlice.shapeLabel).toBe('Tetrahedron');
  });

  it('satisfies |w - w0| < 1e-5, CCW outward face winding, and Euler V - E + F = 2 across all polytopes', () => {
    const ids: PolytopeId[] = ['tesseract', '16-cell', '24-cell'];
    const normalizedSamples = [-0.78, -0.41, -0.12, 0.0, 0.27, 0.63, 0.85];

    for (const id of ids) {
      const poly = getPolytope(id);
      const rotated = rotatePolytope(poly, DEFAULT_OBLIQUE_ROTATION);
      const mid = 0.5 * (rotated.minW + rotated.maxW);
      const halfSpan = 0.5 * (rotated.maxW - rotated.minW);

      for (const t of normalizedSamples) {
        const w0 = mid + t * halfSpan;
        const slice = slicePolytope(rotated, w0);

        expect(slice.faces.length).toBeGreaterThanOrEqual(4);
        // Closed convex 3D polyhedron Euler characteristic: V - E + F = 2
        expect(slice.vertices.length - slice.edges.length + slice.faces.length).toBe(2);

        for (const v of slice.vertices) {
          expect(Math.abs(v[3] - w0)).toBeLessThan(1e-5);
        }

        for (const face of slice.faces) {
          expect(face.vertices.length).toBeGreaterThanOrEqual(3);
          const [cx, cy, cz] = face.centroid;
          const [nx, ny, nz] = face.normal;

          for (let i = 0; i < face.vertices.length; i++) {
            const a = face.vertices[i];
            const b = face.vertices[(i + 1) % face.vertices.length];
            expect(Math.abs(a[3] - w0)).toBeLessThan(1e-5);

            // Verify consistent CCW cyclic ordering around outward normal
            const ax = a[0] - cx;
            const ay = a[1] - cy;
            const az = a[2] - cz;
            const bx = b[0] - cx;
            const by = b[1] - cy;
            const bz = b[2] - cz;

            const crossX = ay * bz - az * by;
            const crossY = az * bx - ax * bz;
            const crossZ = ax * by - ay * bx;
            const windingDot = crossX * nx + crossY * ny + crossZ * nz;
            expect(windingDot).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('deduplicates ridge-coincident faces cleanly and projects w = w0 ghost points without offset', () => {
    const tesseract = createTesseract();
    const ridgeRotated = rotatePolytope(tesseract, {
      xw: Math.PI / 4,
      yw: 0,
      zw: 0,
    });
    const ridgeSlice = slicePolytope(ridgeRotated, 0);
    expect(ridgeSlice.vertices).toHaveLength(8);
    expect(ridgeSlice.edges).toHaveLength(12);
    expect(ridgeSlice.faces).toHaveLength(6);

    for (const v of ridgeSlice.vertices) {
      const projected = project4DGhostPoint(v, 0);
      expect(projected[0]).toBeCloseTo(v[0], 6);
      expect(projected[1]).toBeCloseTo(v[1], 6);
      expect(projected[2]).toBeCloseTo(v[2], 6);
    }
  });
});
