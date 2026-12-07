export const DOMAIN_COLORING_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform vec2 uCenter;
uniform float uScale;

uniform int uZeroCount;
uniform vec2 uZeros[8];

uniform int uPoleCount;
uniform vec2 uPoles[8];

uniform vec2 uFlashCenter;
uniform float uFlashAge;

const float PI = 3.141592653589793;
const float TAU = 6.283185307179586;
const float INV_LN2 = 1.4426950408889634;

/**
 * Perceptual iridescent fine-art interference hue wheel mapped smoothly from arg(f(z)).
 * Anchors: satin sapphire-teal -> mineral verdigris -> warm burnished amber ->
 * Venetian rose-crimson -> amethyst plum -> deep royal sapphire.
 * Avoids harsh oversaturated neon green/magenta while making +1 vs -1 winding unmistakable.
 */
vec3 iridescentWheel(float angle) {
  float u = fract(angle / TAU);
  float scaled = u * 6.0;
  int seg = int(floor(scaled));
  float t = smoothstep(0.0, 1.0, fract(scaled));

  const vec3 s0 = vec3(0.125, 0.285, 0.435); // 0 deg (+1 real): Satin Sapphire-Teal (calm resting tone)
  const vec3 s1 = vec3(0.145, 0.465, 0.445); // 60 deg: Mineral Verdigris Teal
  const vec3 s2 = vec3(0.775, 0.575, 0.245); // 120 deg: Burnished Antique Amber
  const vec3 s3 = vec3(0.695, 0.215, 0.325); // 180 deg (-1 real): Venetian Rose-Crimson
  const vec3 s4 = vec3(0.395, 0.185, 0.445); // 240 deg: Amethyst Silk
  const vec3 s5 = vec3(0.140, 0.205, 0.485); // 300 deg: Deep Royal Sapphire

  vec3 c0 = s0;
  vec3 c1 = s1;
  if (seg == 1) {
    c0 = s1; c1 = s2;
  } else if (seg == 2) {
    c0 = s2; c1 = s3;
  } else if (seg == 3) {
    c0 = s3; c1 = s4;
  } else if (seg == 4) {
    c0 = s4; c1 = s5;
  } else if (seg >= 5) {
    c0 = s5; c1 = s0;
  }
  vec3 base = mix(c0, c1, t);

  // Subtle pearlescent interference sheen harmonic so swirls shimmer like coated optical glass
  float sheen = 0.5 + 0.5 * cos(angle * 2.0 - 0.85);
  base += vec3(0.035, 0.032, 0.028) * sheen;

  return base;
}

void main() {
  float minDim = max(1.0, min(uResolution.x, uResolution.y));
  float pixelWorld = (2.0 * uScale) / minDim;
  vec2 centered = (vUv - 0.5) * uResolution / (0.5 * minDim);
  vec2 z = uCenter + centered * uScale;

  // Evaluate log|f(z)|, arg(f(z)), and logarithmic derivative W(z) = f'(z)/f(z)
  // in log-polar sum form so high-order poles/zeros never overflow or underflow float32.
  float sumLnMag = 0.0;
  float sumTheta = 0.0;
  vec2 logDeriv = vec2(0.0);

  for (int j = 0; j < 8; j++) {
    if (j >= uZeroCount) break;
    vec2 d = z - uZeros[j];
    float r2 = max(dot(d, d), 1e-20);
    sumLnMag += 0.5 * log(r2);
    sumTheta += atan(d.y, d.x);
    logDeriv += vec2(d.x, -d.y) / r2;
  }

  for (int k = 0; k < 8; k++) {
    if (k >= uPoleCount) break;
    vec2 d = z - uPoles[k];
    float r2 = max(dot(d, d), 1e-20);
    sumLnMag -= 0.5 * log(r2);
    sumTheta -= atan(d.y, d.x);
    logDeriv -= vec2(d.x, -d.y) / r2;
  }

  float log2Mag = sumLnMag * INV_LN2;

  // Unconditional fwidth evaluation at top level (no branch-cut discontinuity!)
  float fwMagHardware = fwidth(log2Mag);
  float spokeSignal = sin(6.0 * sumTheta);
  float fwSpokeHardware = fwidth(spokeSignal);

  // Analytic pixel-scale gradient magnitude |f'(z)/f(z)| * pixelWorld
  float gradRadPerPx = length(logDeriv) * pixelWorld;
  float gradLog2PerPx = gradRadPerPx * INV_LN2;
  float fwMag = max(fwMagHardware, gradLog2PerPx * 0.85);

  // Smooth activity gate: 1.0 when non-constant, 0.0 when all factors cancel to f(z) = 1
  float fieldActivity = smoothstep(0.0, 0.0008, gradLog2PerPx + fwMagHardware);

  vec3 col = iridescentWheel(sumTheta);

  // Antialiased logarithmic magnitude contour bands (log2|f(z)|)
  float bandFract = fract(log2Mag);
  float distToInt = min(bandFract, 1.0 - bandFract);
  float contourPx = distToInt / max(fwMag, 1e-5);

  // Fade high-frequency contour crowding very close to singularities to prevent moire
  float magBandVis = (1.0 - smoothstep(0.38, 0.95, fwMag)) * fieldActivity;

  // Soft antialiased sawtooth shading within each octave of |f(z)|
  float edgeBlend = smoothstep(0.0, max(1.3 * fwMag, 1e-4), distToInt);
  float cleanSaw = mix(0.5, bandFract, edgeBlend);
  float sawShade = mix(1.0, 0.84 + 0.28 * cleanSaw, magBandVis);
  col *= sawShade;

  // Crisp 1px dark-velvet + warm-pearl contour lines at integer powers of 2
  float contourStroke = (1.0 - smoothstep(0.45, 1.55, contourPx)) * magBandVis;
  col = mix(col, col * 0.56, contourStroke * 0.72);
  float contourRim = (1.0 - smoothstep(1.1, 2.4, abs(contourPx - 1.35))) * magBandVis;
  col += vec3(0.08, 0.075, 0.06) * contourRim * 0.45;

  // Subtle 12-spoke phase lines (every 30 deg) free of +-pi branch-cut seams
  float spokeRate = max(6.0 * gradRadPerPx, fwSpokeHardware * 0.5);
  float spokePx = abs(spokeSignal) / max(spokeRate, 1e-5);
  float spokeVis = (1.0 - smoothstep(0.50, 1.25, 6.0 * gradRadPerPx)) * fieldActivity;
  float spokeLine = (1.0 - smoothstep(0.35, 1.45, spokePx)) * spokeVis;
  col = mix(col, col * 0.78 + vec3(0.045, 0.042, 0.038), spokeLine * 0.42);

  // Zeros sink into deep velvet obsidian eyes; Poles bloom into luminous pearlescent cores
  float zeroWell = smoothstep(-3.2, -8.5, log2Mag) * fieldActivity;
  col = mix(col, vec3(0.025, 0.030, 0.045), zeroWell * 0.86);

  float poleBloom = smoothstep(3.2, 8.8, log2Mag) * fieldActivity;
  col = mix(col, vec3(0.975, 0.945, 0.870), poleBloom * 0.84);

  // Brief harmonic cancellation wave when a zero and pole annihilate via (z - a)/(z - a) = 1
  if (uFlashAge >= 0.0 && uFlashAge < 1.0) {
    float r = length(z - uFlashCenter);
    float ringRadius = uFlashAge * 1.55;
    float ringWidth = 0.045 + uFlashAge * 0.075;
    float ring = exp(-pow((r - ringRadius) / ringWidth, 2.0));
    float env = (1.0 - uFlashAge) * (1.0 - uFlashAge);
    col += vec3(0.96, 0.86, 0.64) * ring * env * 0.58;
  }

  // Subtle museum obsidian vignette
  vec2 vigUv = vUv - 0.5;
  float vig = 1.0 - dot(vigUv, vigUv) * 0.34;
  col *= clamp(vig, 0.74, 1.0);

  // Gentle filmic highlight roll-off
  col = col / (1.0 + col * 0.12);
  col = pow(max(col, vec3(0.0)), vec3(0.96));

  fragColor = vec4(col, 1.0);
}
`;
