import * as THREE from 'three';

export interface S2Point {
  id: string;
  theta: number; // polar angle in (0, PI)
  phi: number;   // azimuthal angle in [0, 2*PI)
  color: [number, number, number];
}

export interface S3Point {
  x1: number;
  x2: number;
  x3: number;
  x4: number;
}

export interface ProjectedCircle {
  center: THREE.Vector3;
  u: THREE.Vector3;
  v: THREE.Vector3;
  normal: THREE.Vector3;
  radius: number;
}

/**
 * Computes a point on the Hopf fiber in S^3 subset C^2 over base point (theta, phi) in S^2.
 * Hopf projection pi(z0, z1) = (2*Re(z0*conj(z1)), 2*Im(z0*conj(z1)), |z0|^2 - |z1|^2).
 */
export function hopfPointOnS3(theta: number, phi: number, t: number): S3Point {
  const halfTheta = theta * 0.5;
  const cosHalf = Math.cos(halfTheta);
  const sinHalf = Math.sin(halfTheta);
  const a0 = t + phi * 0.5;
  const a1 = t - phi * 0.5;

  return {
    x1: cosHalf * Math.cos(a0),
    x2: cosHalf * Math.sin(a0),
    x3: sinHalf * Math.cos(a1),
    x4: sinHalf * Math.sin(a1),
  };
}

/**
 * Stereographic projection from the pole (0, 0, 0, 1) in S^3 to R^3.
 */
export function stereographicProject(p: S3Point): THREE.Vector3 {
  const denom = Math.max(0.06, 1 - p.x4);
  return new THREE.Vector3(p.x1 / denom, p.x2 / denom, p.x3 / denom);
}

/**
 * Computes the exact Euclidean circle in R^3 (center, radius, orthonormal basis)
 * from three distinct points along the stereographically projected Hopf fiber.
 */
export function computeProjectedHopfCircle(theta: number, phi: number): ProjectedCircle {
  const safeTheta = Math.max(0.16, Math.min(Math.PI - 0.36, theta));
  const p0 = stereographicProject(hopfPointOnS3(safeTheta, phi, 0));
  const p1 = stereographicProject(hopfPointOnS3(safeTheta, phi, (2 * Math.PI) / 3));
  const p2 = stereographicProject(hopfPointOnS3(safeTheta, phi, (4 * Math.PI) / 3));

  const d1 = p1.clone().sub(p0);
  const d2 = p2.clone().sub(p0);
  const normal = d1.clone().cross(d2).normalize();

  // Circumcenter of triangle (p0, p1, p2) in 3D
  const d1Sq = d1.lengthSq();
  const d2Sq = d2.lengthSq();
  const cross = d1.clone().cross(d2);
  const denom = 2 * cross.lengthSq();

  let center: THREE.Vector3;
  if (denom < 1e-10) {
    center = p0.clone().add(p1).multiplyScalar(0.5);
  } else {
    const term1 = cross.clone().cross(d1).multiplyScalar(d2Sq);
    const term2 = d2.clone().cross(cross).multiplyScalar(d1Sq);
    center = p0.clone().add(term1.add(term2).divideScalar(denom));
  }

  const u = p0.clone().sub(center);
  const radius = u.length();
  if (radius > 1e-6) {
    u.divideScalar(radius);
  } else {
    u.set(1, 0, 0);
  }
  const v = normal.clone().cross(u).normalize();

  return { center, u, v, normal, radius };
}

/**
 * Builds a clean, closed, uniformly sampled circular tube BufferGeometry
 * with zero twist seam for a projected Hopf fiber.
 */
export function createHopfRingGeometry(
  theta: number,
  phi: number,
  tubularSegments = 96,
  radialSegments = 12,
  tubeRadius = 0.023
): THREE.BufferGeometry {
  const circle = computeProjectedHopfCircle(theta, phi);
  const scaleFactor = Math.min(1.4, Math.max(0.7, Math.sqrt(circle.radius) * 0.72));
  const rTube = tubeRadius * scaleFactor;

  const vertexCount = (tubularSegments + 1) * (radialSegments + 1);
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices: number[] = [];

  const centerPt = new THREE.Vector3();
  const radialDir = new THREE.Vector3();
  const norm = new THREE.Vector3();

  let ptr3 = 0;
  let ptr2 = 0;

  for (let i = 0; i <= tubularSegments; i++) {
    const t = (i / tubularSegments) * Math.PI * 2;
    const cosT = Math.cos(t);
    const sinT = Math.sin(t);

    radialDir
      .copy(circle.u)
      .multiplyScalar(cosT)
      .addScaledVector(circle.v, sinT);

    centerPt.copy(circle.center).addScaledVector(radialDir, circle.radius);

    for (let j = 0; j <= radialSegments; j++) {
      const s = (j / radialSegments) * Math.PI * 2;
      const cosS = Math.cos(s);
      const sinS = Math.sin(s);

      norm
        .copy(radialDir)
        .multiplyScalar(cosS)
        .addScaledVector(circle.normal, sinS)
        .normalize();

      positions[ptr3] = centerPt.x + norm.x * rTube;
      positions[ptr3 + 1] = centerPt.y + norm.y * rTube;
      positions[ptr3 + 2] = centerPt.z + norm.z * rTube;

      normals[ptr3] = norm.x;
      normals[ptr3 + 1] = norm.y;
      normals[ptr3 + 2] = norm.z;

      uvs[ptr2] = i / tubularSegments;
      uvs[ptr2 + 1] = j / radialSegments;

      ptr3 += 3;
      ptr2 += 2;
    }
  }

  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * (radialSegments + 1) + j;
      const b = (i + 1) * (radialSegments + 1) + j;
      const c = (i + 1) * (radialSegments + 1) + (j + 1);
      const d = i * (radialSegments + 1) + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Artisanal museum palette mapped smoothly from S^2 coordinates (theta, phi).
 * Blends spun gold, iridescent aquamarine, and twilight rose-violet.
 */
export function hopfColorFromS2(theta: number, phi: number): [number, number, number] {
  const normPhi = ((phi % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const w1 = 0.5 + 0.5 * Math.cos(normPhi);
  const w2 = 0.5 + 0.5 * Math.cos(normPhi - (2 * Math.PI) / 3);
  const w3 = 0.5 + 0.5 * Math.cos(normPhi - (4 * Math.PI) / 3);
  const sum = w1 + w2 + w3;

  // Gold, Aquamarine, Rose-Violet
  const gold: [number, number, number] = [0.95, 0.77, 0.42];
  const aqua: [number, number, number] = [0.36, 0.84, 0.90];
  const rose: [number, number, number] = [0.85, 0.49, 0.69];

  const latMix = Math.max(0, Math.min(1, theta / Math.PI));
  const r = (gold[0] * w1 + aqua[0] * w2 + rose[0] * w3) / sum;
  const g = (gold[1] * w1 + aqua[1] * w2 + rose[1] * w3) / sum;
  const b = (gold[2] * w1 + aqua[2] * w2 + rose[2] * w3) / sum;

  // Subtle warmth shift near poles, cool clarity near equator
  const boost = 0.88 + 0.22 * (1 - Math.abs(latMix - 0.5) * 2);
  return [
    Math.min(1, r * boost),
    Math.min(1, g * boost),
    Math.min(1, b * boost),
  ];
}

export function s2ToUnitVector(theta: number, phi: number): THREE.Vector3 {
  const sinT = Math.sin(theta);
  return new THREE.Vector3(
    sinT * Math.cos(phi),
    Math.cos(theta),
    sinT * Math.sin(phi)
  );
}

export type HopfPresetId = 'nested-tori' | 'meridian-ribbon' | 'golden-spiral' | 'linked-pair';

export function buildHopfPreset(preset: HopfPresetId): S2Point[] {
  const pts: S2Point[] = [];

  if (preset === 'nested-tori') {
    const shells: Array<{ theta: number; count: number; offset: number }> = [
      { theta: 0.46, count: 12, offset: 0 },
      { theta: 0.96, count: 16, offset: 0.16 },
      { theta: 1.50, count: 20, offset: 0.08 },
    ];
    shells.forEach((shell, sIdx) => {
      for (let i = 0; i < shell.count; i++) {
        const phi = (i / shell.count) * Math.PI * 2 + shell.offset;
        pts.push({
          id: `nested-${sIdx}-${i}`,
          theta: shell.theta,
          phi,
          color: hopfColorFromS2(shell.theta, phi),
        });
      }
    });
    return pts;
  }

  if (preset === 'meridian-ribbon') {
    const longitudes = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
    longitudes.forEach((basePhi, mIdx) => {
      const count = 18;
      for (let i = 0; i < count; i++) {
        const frac = i / (count - 1);
        const theta = 0.28 + frac * 1.95;
        const phi = basePhi + Math.sin(frac * Math.PI) * 0.22;
        pts.push({
          id: `meridian-${mIdx}-${i}`,
          theta,
          phi,
          color: hopfColorFromS2(theta, phi),
        });
      }
    });
    return pts;
  }

  if (preset === 'golden-spiral') {
    const n = 56;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const theta = 0.26 + t * 1.88;
      const phi = (i * goldenAngle) % (Math.PI * 2);
      pts.push({
        id: `spiral-${i}`,
        theta,
        phi,
        color: hopfColorFromS2(theta, phi),
      });
    }
    return pts;
  }

  // linked-pair
  pts.push({
    id: 'pair-0',
    theta: 0.85,
    phi: 0.4,
    color: [0.96, 0.78, 0.42],
  });
  pts.push({
    id: 'pair-1',
    theta: 1.48,
    phi: 2.85,
    color: [0.40, 0.86, 0.92],
  });
  return pts;
}
