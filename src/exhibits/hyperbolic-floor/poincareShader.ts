import { MAX_QUOTIENT_DARTS } from './hyperbolicMath';

export const POINCARE_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform vec2 uDiskCenter;
uniform float uDiskRadius;

uniform vec2 uMobiusA;
uniform float uMobiusTheta;
uniform int uCameraDart;

uniform int uP;
uniform int uQ;
uniform float uXc;
uniform float uR;
uniform float uNeighborB;
uniform float uInradius;

uniform int uSigma[${MAX_QUOTIENT_DARTS}];
uniform int uDartColor[${MAX_QUOTIENT_DARTS}];
uniform float uTime;

const float PI = 3.14159265358979323846;
const float TAU = 6.28318530717958647692;

vec2 cMul(vec2 a, vec2 b) {
  return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}

vec2 cDiv(vec2 a, vec2 b) {
  float d = max(dot(b, b), 1e-12);
  return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / d;
}

vec2 cRot(vec2 z, float ang) {
  float c = cos(ang);
  float s = sin(ang);
  return vec2(z.x * c - z.y * s, z.x * s + z.y * c);
}

vec3 stainedGlassBase(int colorIdx) {
  // Cathedral Stained Glass palette: Sapphire, Amber, Ruby, Emerald, Warm Ivory
  if (colorIdx == 0) return vec3(0.095, 0.305, 0.685); // Chartres Sapphire
  if (colorIdx == 1) return vec3(0.790, 0.505, 0.125); // Burnished Amber
  if (colorIdx == 2) return vec3(0.635, 0.135, 0.235); // Venetian Ruby
  if (colorIdx == 3) return vec3(0.090, 0.455, 0.345); // Cloister Emerald
  return vec3(0.760, 0.695, 0.560);                    // Warm Alabaster Ivory
}

vec3 stainedGlassCore(int colorIdx) {
  if (colorIdx == 0) return vec3(0.275, 0.575, 0.955);
  if (colorIdx == 1) return vec3(0.985, 0.780, 0.340);
  if (colorIdx == 2) return vec3(0.925, 0.325, 0.415);
  if (colorIdx == 3) return vec3(0.245, 0.745, 0.565);
  return vec3(0.965, 0.925, 0.820);
}

int rhoStep(int dart, int p, int step) {
  int tileBase = (dart / p) * p;
  int rem = dart - tileBase;
  int nextEdge = (rem + step) % p;
  if (nextEdge < 0) nextEdge += p;
  return tileBase + nextEdge;
}

void main() {
  vec2 fragPx = vUv * uResolution;
  vec2 w = (fragPx - uDiskCenter) / uDiskRadius;
  float rScreen = length(w);
  float pxAA = 1.25 / max(uDiskRadius, 1.0);

  // Architectural obsidian gallery floor outside the circular brass oculus
  vec2 normScreen = (fragPx - 0.5 * uResolution) / max(uResolution.y, 1.0);
  float bgVignette = smoothstep(1.15, 0.15, length(normScreen));
  vec3 obsidianBg = mix(vec3(0.020, 0.023, 0.031), vec3(0.043, 0.048, 0.064), bgVignette);

  // Soft warm ambient halo outside the brass ring
  float outerHalo = exp(-max(rScreen - 1.046, 0.0) * 14.0) * 0.085;
  obsidianBg += vec3(0.88, 0.73, 0.44) * outerHalo;

  // Machined antique-brass & obsidian bezel ring (1.000 <= rScreen <= 1.052)
  float bezelOuter = 1.052;
  if (rScreen >= 1.0 - pxAA * 1.5 && rScreen <= bezelOuter + pxAA * 2.0) {
    // Directional overhead museum spotlight reflection on brushed brass
    vec2 dir = rScreen > 1e-5 ? w / rScreen : vec2(0.0, 1.0);
    float lightAngle = dot(dir, normalize(vec2(-0.48, 0.88)));
    float counterLight = dot(dir, normalize(vec2(0.62, -0.78)));
    float ringT = clamp((rScreen - 1.0) / (bezelOuter - 1.0), 0.0, 1.0);

    // Profile: inner gold lip -> recessed dark obsidian groove -> crowned brushed brass outer rim
    float innerLip = exp(-pow((ringT - 0.09) / 0.075, 2.0));
    float darkGroove = exp(-pow((ringT - 0.36) / 0.14, 2.0));
    float outerCrown = exp(-pow((ringT - 0.73) / 0.19, 2.0));

    vec3 brassDark = vec3(0.11, 0.095, 0.072);
    vec3 brassMid = vec3(0.56, 0.44, 0.24);
    vec3 brassBright = vec3(0.93, 0.80, 0.51);

    float spec = pow(max(lightAngle, 0.0), 5.0) * 0.65 + pow(max(counterLight, 0.0), 7.0) * 0.22;
    vec3 bezelCol = brassDark;
    bezelCol = mix(bezelCol, brassMid, clamp(innerLip * 0.92 + outerCrown * 0.85, 0.0, 1.0));
    bezelCol += brassBright * spec * (innerLip * 0.75 + outerCrown * 0.95);
    bezelCol = mix(bezelCol, vec3(0.045, 0.048, 0.062), darkGroove * 0.82);

    if (rScreen >= 1.0 + pxAA * 1.5) {
      float outerMask = 1.0 - smoothstep(bezelOuter - pxAA, bezelOuter + pxAA, rScreen);
      fragColor = vec4(mix(obsidianBg, bezelCol, outerMask), 1.0);
      return;
    }
  }

  if (rScreen > bezelOuter + pxAA * 2.0) {
    fragColor = vec4(obsidianBg, 1.0);
    return;
  }

  // Clamp disk sample strictly inside |w| < 1 for hyperbolic evaluation
  vec2 wDisk = rScreen > 0.9994 ? w * (0.9994 / rScreen) : w;

  // Apply cumulative Mobius camera isometry:
  //   z = exp(i * theta) * (wDisk - a) / (1 - conj(a) * wDisk)
  vec2 conjA = vec2(uMobiusA.x, -uMobiusA.y);
  vec2 num = wDisk - uMobiusA;
  vec2 den = vec2(1.0, 0.0) - cMul(conjA, wDisk);
  vec2 z = cRot(cDiv(num, den), uMobiusTheta);

  float pFloat = float(uP);
  float twoPiOverP = TAU / pFloat;
  float rSq = uR * uR;

  int dart = uCameraDart;
  int hops = 0;
  vec2 zSector = z;

  // Analytic fundamental-domain folding across the hyperbolic tessellation {p, q}
  for (int iter = 0; iter < 44; iter++) {
    float ang = atan(z.y, z.x);
    float kf = floor(ang / twoPiOverP + 0.5);
    int k = int(kf) % uP;
    if (k < 0) k += uP;

    vec2 zr = cRot(z, -float(k) * twoPiOverP);
    vec2 diff = vec2(zr.x - uXc, zr.y);
    float distSq = dot(diff, diff);

    if (distSq >= rSq) {
      zSector = zr;
      break;
    }

    // Orientation-preserving half-turn H_0(zr) = (b - zr) / (1 - b * zr) across geodesic mirror
    vec2 hNum = vec2(uNeighborB - zr.x, -zr.y);
    vec2 hDen = vec2(1.0 - uNeighborB * zr.x, -uNeighborB * zr.y);
    z = cDiv(hNum, hDen);
    dart = uSigma[rhoStep(dart, uP, -k)];
    zSector = z;
    hops = iter + 1;
  }

  // Fold into fundamental right triangle (pi/2, pi/p, pi/q) via mirror y = 0
  vec2 zFund = vec2(zSector.x, abs(zSector.y));

  // True hyperbolic distance to the geodesic tile edge mirror (xc, R):
  //   sinh(d_edge) = (|zFund - (xc, 0)|^2 - R^2) / (R * (1 - |zFund|^2))
  vec2 diffMirror = vec2(zFund.x - uXc, zFund.y);
  float sinhEdge = max(0.0, (dot(diffMirror, diffMirror) - rSq) / (uR * max(1e-6, 1.0 - dot(zFund, zFund))));
  float dEdge = asinh(sinhEdge);

  // True hyperbolic distance from the tile's center
  float tileRad = clamp(length(zFund), 0.0, 0.9995);
  float dCenter = log((1.0 + tileRad) / (1.0 - tileRad));
  float inradiusHyp = log((1.0 + uInradius) / max(1e-5, 1.0 - uInradius));
  float radialNorm = clamp(dCenter / max(inradiusHyp, 1e-4), 0.0, 1.35);

  // Subtle internal cathedral leading ribs along fundamental triangle symmetry lines
  // Hyperbolic distance to ray y = 0 and ray angle = pi/p:
  float sinRay1 = abs(zSector.y) / max(tileRad, 1e-5);
  float angSector = abs(atan(zSector.y, zSector.x));
  float sinRay2 = sin(max(0.0, PI / pFloat - angSector));
  float sinhSpoke = (2.0 * tileRad / max(1e-5, 1.0 - tileRad * tileRad)) * min(sinRay1, sinRay2);
  float dSpoke = asinh(max(0.0, sinhSpoke));

  int colorIdx = uDartColor[clamp(dart, 0, ${MAX_QUOTIENT_DARTS - 1})];
  vec3 baseCol = stainedGlassBase(colorIdx);
  vec3 coreCol = stainedGlassCore(colorIdx);

  // Hand-blown cathedral stained glass variation & warm backlit core luminescence
  float swirl = sin(zSector.x * 15.0 + float(colorIdx) * 1.9) * cos(zSector.y * 15.0 - float(dart % 7) * 1.1);
  float glassTex = 0.5 + 0.5 * swirl;

  float coreGlow = smoothstep(1.08, 0.06, radialNorm);
  vec3 glassCol = mix(baseCol * 0.84, coreCol, coreGlow * 0.78 + glassTex * 0.14);

  // Subtle translucent inner rose tracery (delicate filigreed silver-stain ribs inside each p-gon)
  float spokeAA = max(fwidth(dSpoke), 0.004);
  float traceryLine = 1.0 - smoothstep(0.007, 0.007 + spokeAA * 1.2, dSpoke);
  float HorizonFade = 1.0 - smoothstep(0.84, 0.985, rScreen);
  glassCol = mix(glassCol, glassCol * 0.70 + vec3(0.05, 0.045, 0.035), traceryLine * 0.34 * HorizonFade);

  // Warm backlit cathedral window illumination across the oculus
  float oculusBacklight = 1.08 - 0.24 * rScreen * rScreen;
  float subtlePulse = 1.0 + 0.025 * sin(uTime * 0.75 - rScreen * 2.4);
  glassCol *= oculusBacklight * subtlePulse;

  // Crisp fwidth-antialiased dark lead came borders + warm solder bevel highlight
  // Estimate local pixel footprint in hyperbolic units so sub-pixel horizon tiles blend gracefully into warm patina
  float conformalScale = 2.0 / max(1e-4, 1.0 - rScreen * rScreen);
  float approxEdgeAA = max(fwidth(dEdge), pxAA * conformalScale * 0.85);
  float leadHalfWidth = 0.046;

  // Attenuate lead density cleanly at the very outer 1.5% rim where tiles shrink below 1 pixel
  float rimDetailKeep = 1.0 - smoothstep(0.935, 0.996, rScreen);
  float leadMask = (1.0 - smoothstep(leadHalfWidth - approxEdgeAA * 0.55, leadHalfWidth + approxEdgeAA * 0.65, dEdge)) * rimDetailKeep;

  // Metallic bevel highlight right beside the lead came
  float bevelBand = exp(-pow((dEdge - (leadHalfWidth + 0.032)) / 0.030, 2.0)) * rimDetailKeep;
  glassCol += (coreCol * 0.22 + vec3(0.16, 0.14, 0.10)) * bevelBand * 0.65;

  vec3 leadCol = vec3(0.038, 0.040, 0.048) + vec3(0.08, 0.07, 0.05) * (1.0 - smoothstep(0.0, leadHalfWidth, dEdge)) * 0.35;
  vec3 mosaicCol = mix(glassCol, leadCol, clamp(leadMask, 0.0, 1.0));

  // At extreme horizon (0.96 -> 1.0), blend smoothly into rich iridescent stained-glass horizon glow & bezel shadow
  float horizonMist = smoothstep(0.945, 0.999, rScreen);
  vec3 horizonGlow = mix(baseCol, vec3(0.24, 0.20, 0.15), 0.45);
  mosaicCol = mix(mosaicCol, horizonGlow, horizonMist * 0.55);

  // Inner bezel shadow falling onto the glass rim
  float innerRimShadow = smoothstep(0.955, 1.0, rScreen);
  mosaicCol *= 1.0 - 0.44 * innerRimShadow;

  // Sub-pixel blend between stained glass disk and inner brass lip at rScreen == 1.0
  if (rScreen >= 1.0 - pxAA * 1.5) {
    vec2 dir = w / max(rScreen, 1e-5);
    float lightAngle = dot(dir, normalize(vec2(-0.48, 0.88)));
    vec3 innerBrass = mix(vec3(0.46, 0.36, 0.19), vec3(0.92, 0.79, 0.50), pow(max(lightAngle, 0.0), 4.0));
    float rimEdge = smoothstep(1.0 - pxAA, 1.0 + pxAA, rScreen);
    mosaicCol = mix(mosaicCol, innerBrass, rimEdge);
  }

  // Filmic contrast & gamma polish
  mosaicCol = mosaicCol / (1.0 + mosaicCol * 0.14);
  mosaicCol = pow(max(mosaicCol, vec3(0.0)), vec3(0.95));

  fragColor = vec4(mosaicCol, 1.0);
}
`;
