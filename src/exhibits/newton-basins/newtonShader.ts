export const NEWTON_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform vec2 uCenter;
uniform float uScale;
uniform vec2 uRoots[3];
uniform float uTime;

vec2 cMul(vec2 a, vec2 b) {
  return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}

vec2 cDiv(vec2 a, vec2 b) {
  float denom = dot(b, b);
  return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / max(denom, 1e-20);
}

struct SampleResult {
  int basin;
  float smoothIter;
  float rootDist;
};

SampleResult evaluateNewton(vec2 z0) {
  vec2 z = z0;
  float eps = 1e-4;
  float eps2 = eps * eps;

  // Check if starting inside root convergence radius
  float initD0 = dot(z - uRoots[0], z - uRoots[0]);
  float initD1 = dot(z - uRoots[1], z - uRoots[1]);
  float initD2 = dot(z - uRoots[2], z - uRoots[2]);
  if (initD0 < eps2) return SampleResult(0, 0.0, sqrt(initD0));
  if (initD1 < eps2) return SampleResult(1, 0.0, sqrt(initD1));
  if (initD2 < eps2) return SampleResult(2, 0.0, sqrt(initD2));

  float prevDist0 = sqrt(initD0);
  float prevDist1 = sqrt(initD1);
  float prevDist2 = sqrt(initD2);

  int winBasin = -1;
  float smoothVal = 64.0;
  float finalDist = 1.0;

  for (int i = 1; i <= 64; i++) {
    vec2 d0 = z - uRoots[0];
    vec2 d1 = z - uRoots[1];
    vec2 d2 = z - uRoots[2];

    vec2 d12 = cMul(d1, d2);
    vec2 p = cMul(d0, d12);
    vec2 pPrime = d12 + cMul(d0, d1 + d2);

    float denom = dot(pPrime, pPrime);
    if (denom < 1e-16) {
      break;
    }

    z -= cDiv(p, pPrime);

    float dist0Sq = dot(z - uRoots[0], z - uRoots[0]);
    float dist1Sq = dot(z - uRoots[1], z - uRoots[1]);
    float dist2Sq = dot(z - uRoots[2], z - uRoots[2]);

    float dist0 = sqrt(dist0Sq);
    float dist1 = sqrt(dist1Sq);
    float dist2 = sqrt(dist2Sq);

    if (dist0Sq < eps2 || dist1Sq < eps2 || dist2Sq < eps2) {
      float currD = dist0;
      float prevD = prevDist0;
      winBasin = 0;

      if (dist1 < currD) {
        currD = dist1;
        prevD = prevDist1;
        winBasin = 1;
      }
      if (dist2 < currD) {
        currD = dist2;
        prevD = prevDist2;
        winBasin = 2;
      }

      // Continuous quadratic convergence fraction (C0 seamless across iteration contours)
      float logEps = log(eps);
      float logPrev = log(max(prevD, eps * 1.0001));
      float logCurr = log(max(currD, 1e-12));
      float frac = clamp((logEps - logPrev) / min(logCurr - logPrev, -1e-5), 0.0, 1.0);

      smoothVal = float(i - 1) + frac;
      if (winBasin == 0) {
        finalDist = sqrt(initD0);
      } else if (winBasin == 1) {
        finalDist = sqrt(initD1);
      } else {
        finalDist = sqrt(initD2);
      }
      break;
    }

    prevDist0 = dist0;
    prevDist1 = dist1;
    prevDist2 = dist2;
  }

  return SampleResult(winBasin, smoothVal, finalDist);
}

vec3 shadeEnamelSample(SampleResult s, float ridgeBoost) {
  // Vitreous Mineral Enamel palettes: deep shadow, rich jewel body, luminous sheen
  vec3 shadowCol;
  vec3 bodyCol;
  vec3 sheenCol;

  if (s.basin == 0) {
    // Deep Royal Cobalt
    shadowCol = vec3(0.036, 0.078, 0.195);
    bodyCol   = vec3(0.095, 0.255, 0.595);
    sheenCol  = vec3(0.245, 0.485, 0.885);
  } else if (s.basin == 1) {
    // Burnished Antique Gold
    shadowCol = vec3(0.165, 0.102, 0.028);
    bodyCol   = vec3(0.615, 0.415, 0.118);
    sheenCol  = vec3(0.885, 0.695, 0.325);
  } else if (s.basin == 2) {
    // Venetian Crimson
    shadowCol = vec3(0.160, 0.032, 0.062);
    bodyCol   = vec3(0.565, 0.115, 0.198);
    sheenCol  = vec3(0.835, 0.255, 0.345);
  } else {
    // Unconverged Julia spine core: pearlescent ivory-gold
    return vec3(0.95, 0.90, 0.80);
  }

  float t = s.smoothIter;

  // Smooth vitreous dome depth across iteration count
  float dome = exp(-0.115 * t);
  vec3 enamel = mix(shadowCol, bodyCol, smoothstep(0.06, 0.72, dome));
  enamel = mix(enamel, sheenCol, pow(dome, 2.2) * 0.52);

  // Subtle cloisonne contour wave inside enamel lobes (continuous, no harsh banding)
  float wave = 0.5 + 0.5 * cos(t * 2.05);
  float lobeGloss = pow(wave, 3.0) * (0.14 * exp(-0.045 * t) + 0.07);
  enamel += sheenCol * lobeGloss;

  // Gentle inlaid bezel dark-gold rim right around the root center
  float rootWell = 1.0 - exp(-12.0 * s.rootDist * s.rootDist);
  enamel *= mix(0.76, 1.0, rootWell);

  // Pearlescent mineral filament glow as iterations stack up near the Wada Julia boundary
  float filament = smoothstep(6.5, 25.0, t);
  float fineRidge = clamp(filament * 0.75 + ridgeBoost, 0.0, 1.0);

  vec3 pearlGold = vec3(0.955, 0.895, 0.780);
  vec3 hotPearl  = vec3(0.995, 0.975, 0.930);

  enamel = mix(enamel, pearlGold, pow(fineRidge, 1.35) * 0.82);
  enamel += hotPearl * pow(fineRidge, 3.2) * 0.38;

  return enamel;
}

void main() {
  float minDim = max(1.0, min(uResolution.x, uResolution.y));
  float pixelWorld = (2.0 * uScale) / minDim;
  vec2 baseCentered = (vUv - 0.5) * uResolution / (0.5 * minDim);
  vec2 zCenter = uCenter + baseCentered * uScale;

  // 4x Rotated-Grid Super-Sampling (RGSS) for razor-sharp, shimmer-free fractal filaments
  const vec2 offsets[4] = vec2[4](
    vec2(-0.125,  0.375),
    vec2( 0.375,  0.125),
    vec2( 0.125, -0.375),
    vec2(-0.375, -0.125)
  );

  SampleResult samples[4];
  float minIter = 100.0;
  float maxIter = 0.0;
  int firstBasin = -2;
  bool crossesBoundary = false;

  for (int k = 0; k < 4; k++) {
    vec2 zk = zCenter + offsets[k] * pixelWorld;
    samples[k] = evaluateNewton(zk);
    minIter = min(minIter, samples[k].smoothIter);
    maxIter = max(maxIter, samples[k].smoothIter);
    if (k == 0) {
      firstBasin = samples[k].basin;
    } else if (samples[k].basin != firstBasin) {
      crossesBoundary = true;
    }
  }

  // Sub-pixel iteration slope & true Wada basin-crossing detection for cloisonne ridge highlight
  float iterSpan = maxIter - minIter;
  float slopeBoost = smoothstep(0.65, 4.2, iterSpan) * 0.55;
  float boundaryHighlight = crossesBoundary ? 0.68 : 0.0;
  float ridgeBoost = max(slopeBoost, boundaryHighlight);

  vec3 accum = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    accum += shadeEnamelSample(samples[k], ridgeBoost);
  }
  vec3 col = accum * 0.25;

  // Subtle museum gallery vignette so obsidian frame cradles the enamel field
  vec2 vigUv = vUv - 0.5;
  float vig = 1.0 - dot(vigUv, vigUv) * 0.36;
  col *= clamp(vig, 0.72, 1.0);

  // Subtle filmic shoulder to keep pearlescent highlights silky
  col = col / (1.0 + col * 0.14);
  col = pow(max(col, vec3(0.0)), vec3(0.96));

  fragColor = vec4(col, 1.0);
}
`;
