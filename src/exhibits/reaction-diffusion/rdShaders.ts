export const GRAY_SCOTT_DU = 1.0;
export const GRAY_SCOTT_DV = 0.5;
export const GRAY_SCOTT_DT = 1.0;

export const LAP_CENTER = -1.0;
export const LAP_CARDINAL = 0.2;
export const LAP_DIAGONAL = 0.05;

export type RDPresetId = 'coral' | 'maze' | 'spots' | 'mitosis' | 'waves';

export interface RDPreset {
  id: RDPresetId;
  label: string;
  feed: number;
  kill: number;
}

export const RD_PRESETS: readonly RDPreset[] = [
  { id: 'coral', label: 'Coral', feed: 0.0545, kill: 0.062 },
  { id: 'maze', label: 'Maze', feed: 0.029, kill: 0.057 },
  { id: 'spots', label: 'Spots', feed: 0.035, kill: 0.065 },
  { id: 'mitosis', label: 'Mitosis', feed: 0.0367, kill: 0.0649 },
  { id: 'waves', label: 'Waves', feed: 0.014, kill: 0.045 },
] as const;

export type RDMaterialId = 'sumi-ink' | 'petri-dish' | 'indigo-dye';

export interface RDMaterial {
  id: RDMaterialId;
  label: string;
  shaderIndex: number;
}

export const RD_MATERIALS: readonly RDMaterial[] = [
  { id: 'sumi-ink', label: 'Sumi Ink', shaderIndex: 0 },
  { id: 'petri-dish', label: 'Petri Dish', shaderIndex: 1 },
  { id: 'indigo-dye', label: 'Indigo Dye', shaderIndex: 2 },
] as const;

export function getRDPreset(id: RDPresetId): RDPreset {
  return RD_PRESETS.find((p) => p.id === id) ?? RD_PRESETS[0];
}

const PACKING_GLSL = `
vec2 unpackState(vec4 raw, int pack16) {
  if (pack16 == 1) {
    return clamp(raw.rg + raw.ba / 255.0, 0.0, 1.0);
  }
  return clamp(raw.rg, 0.0, 1.0);
}

vec4 packState(float u, float v, int pack16) {
  float cu = clamp(u, 0.0, 1.0);
  float cv = clamp(v, 0.0, 1.0);
  if (pack16 == 1) {
    float su = cu * 255.0;
    float hiU = floor(su + 1e-5);
    float loU = clamp(su - hiU, 0.0, 1.0);

    float sv = cv * 255.0;
    float hiV = floor(sv + 1e-5);
    float loV = clamp(sv - hiV, 0.0, 1.0);

    return vec4(hiU / 255.0, hiV / 255.0, loU, loV);
  }
  return vec4(cu, cv, 0.0, 1.0);
}
`;

export const RD_SEED_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform int uPack16;
uniform float uSeedSalt;
uniform int uBlank;

${PACKING_GLSL}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  if (uBlank == 1) {
    fragColor = packState(1.0, 0.0, uPack16);
    return;
  }

  vec2 c = vUv - 0.5;
  float rot = uSeedSalt * 0.6180339;
  float cs = cos(rot);
  float sn = sin(rot);
  vec2 p = mat2(cs, -sn, sn, cs) * c;

  float n1 = valueNoise(vUv * 92.0 + uSeedSalt * 7.13);
  float n2 = valueNoise(vUv * 185.0 - uSeedSalt * 3.71);
  float jitter = (n1 * 0.65 + n2 * 0.35 - 0.5) * 0.0055;

  // Delicate asymmetric coral calligraphy cluster centered well inside all viewport aspects
  float d = 1e5;

  // Curved primary calligraphy frond
  vec2 arcP = p - vec2(-0.006, 0.002);
  float bend = 11.5 * arcP.x * arcP.x;
  float dArc1 = sdSegment(vec2(arcP.x, arcP.y - bend), vec2(-0.056, -0.012), vec2(0.048, 0.014)) - 0.0075;
  d = min(d, dArc1);

  // Secondary branching tendril
  vec2 bP = p - vec2(0.012, 0.016);
  float dArc2 = sdSegment(vec2(bP.x + 7.0 * bP.y * bP.y, bP.y), vec2(-0.008, -0.005), vec2(0.024, 0.052)) - 0.0068;
  d = min(d, dArc2);

  // Counter-branching lower shoot
  float dArc3 = sdSegment(p, vec2(-0.018, -0.012), vec2(-0.046, -0.054)) - 0.0065;
  d = min(d, dArc3);

  // Asymmetric satellite ink droplets at golden-angle offsets
  const vec3 drops[6] = vec3[6](
    vec3( 0.068, -0.022, 0.0105),
    vec3(-0.072,  0.031, 0.0095),
    vec3( 0.008, -0.068, 0.0090),
    vec3(-0.029,  0.066, 0.0085),
    vec3( 0.058,  0.049, 0.0080),
    vec3(-0.004,  0.004, 0.0115)
  );

  for (int i = 0; i < 6; i++) {
    float di = length(p - drops[i].xy) - drops[i].z;
    d = min(d, di);
  }

  float mask = 1.0 - smoothstep(-0.0025, 0.0035, d + jitter);

  float u = mix(1.0, 0.48 + (n1 - 0.5) * 0.06, mask);
  float v = mix(0.0, 0.28 + (n2 - 0.5) * 0.06, mask);

  fragColor = packState(u, v, uPack16);
}
`;

export const RD_SIM_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uState;
uniform float uFeed;
uniform float uKill;
uniform float uDt;
uniform int uPack16;

uniform int uBrushActive;
uniform vec2 uBrushA;
uniform vec2 uBrushB;
uniform float uBrushRadius;
uniform float uBrushNoiseSeed;

${PACKING_GLSL}

ivec2 wrapCoord(ivec2 c, ivec2 s) {
  return (c % s + s) % s;
}

vec2 readUV(ivec2 c, ivec2 s) {
  vec4 raw = texelFetch(uState, wrapCoord(c, s), 0);
  return unpackState(raw, uPack16);
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.56, 567.89));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  ivec2 simSize = textureSize(uState, 0);
  ivec2 coord = ivec2(gl_FragCoord.xy);

  vec2 c00 = readUV(coord, simSize);

  float nextU = c00.x;
  float nextV = c00.y;

  if (uDt > 0.0) {
    vec2 cN  = readUV(coord + ivec2( 0,  1), simSize);
    vec2 cS  = readUV(coord + ivec2( 0, -1), simSize);
    vec2 cE  = readUV(coord + ivec2( 1,  0), simSize);
    vec2 cW  = readUV(coord + ivec2(-1,  0), simSize);
    vec2 cNE = readUV(coord + ivec2( 1,  1), simSize);
    vec2 cNW = readUV(coord + ivec2(-1,  1), simSize);
    vec2 cSE = readUV(coord + ivec2( 1, -1), simSize);
    vec2 cSW = readUV(coord + ivec2(-1, -1), simSize);

    // 9-point isotropic Laplacian stencil (-1.0 center, 0.2 cardinal, 0.05 diagonal)
    vec2 lap = -1.0 * c00
             + 0.20 * (cN + cS + cE + cW)
             + 0.05 * (cNE + cNW + cSE + cSW);

    float u = c00.x;
    float v = c00.y;
    float uvv = u * v * v;

    float dU = 1.0 * lap.x - uvv + uFeed * (1.0 - u);
    float dV = 0.5 * lap.y + uvv - (uFeed + uKill) * v;

    nextU = clamp(u + dU * uDt, 0.0, 1.0);
    nextV = clamp(v + dV * uDt, 0.0, 1.0);
  }

  if (uBrushActive == 1) {
    vec2 simUv = (vec2(coord) + 0.5) / vec2(simSize);
    float dist = sdSegment(simUv, uBrushA, uBrushB);
    float brushMask = 1.0 - smoothstep(uBrushRadius * 0.52, uBrushRadius, dist);
    if (brushMask > 0.001) {
      float n = hash21(vec2(coord) * 0.37 + uBrushNoiseSeed) - 0.5;
      float targetV = clamp(0.32 + n * 0.06, 0.0, 1.0);
      float targetU = clamp(0.46 - n * 0.05, 0.0, 1.0);
      nextV = mix(nextV, max(nextV, targetV), brushMask);
      nextU = mix(nextU, min(nextU, targetU), brushMask);
    }
  }

  fragColor = packState(nextU, nextV, uPack16);
}
`;

export const RD_DISPLAY_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uState;
uniform vec2 uViewScale;
uniform int uMaterial;
uniform int uPack16;

${PACKING_GLSL}

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 41.23);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

vec2 sampleStateBilinear(vec2 uv, vec2 simSize) {
  if (uPack16 == 0) {
    return clamp(texture(uState, uv).rg, 0.0, 1.0);
  }
  vec2 st = uv * simSize - 0.5;
  ivec2 i0 = ivec2(floor(st));
  vec2 f = fract(st);
  ivec2 s = ivec2(simSize);

  ivec2 c00 = (i0 % s + s) % s;
  ivec2 c10 = ((i0 + ivec2(1, 0)) % s + s) % s;
  ivec2 c01 = ((i0 + ivec2(0, 1)) % s + s) % s;
  ivec2 c11 = ((i0 + ivec2(1, 1)) % s + s) % s;

  vec2 v00 = unpackState(texelFetch(uState, c00, 0), 1);
  vec2 v10 = unpackState(texelFetch(uState, c10, 0), 1);
  vec2 v01 = unpackState(texelFetch(uState, c01, 0), 1);
  vec2 v11 = unpackState(texelFetch(uState, c11, 0), 1);

  return mix(mix(v00, v10, f.x), mix(v01, v11, f.x), f.y);
}

void main() {
  vec2 simSize = vec2(textureSize(uState, 0));
  vec2 simUv = (vUv - 0.5) * uViewScale + 0.5;

  vec2 uvCenter = sampleStateBilinear(simUv, simSize);
  float U = uvCenter.x;
  float V = uvCenter.y;

  // Isotropic gradient grad(V) for tactile liquid meniscus surface normal
  vec2 texel = vec2(1.15) / simSize;
  float vE = sampleStateBilinear(simUv + vec2(texel.x, 0.0), simSize).y;
  float vW = sampleStateBilinear(simUv - vec2(texel.x, 0.0), simSize).y;
  float vN = sampleStateBilinear(simUv + vec2(0.0, texel.y), simSize).y;
  float vS = sampleStateBilinear(simUv - vec2(0.0, texel.y), simSize).y;

  vec2 gradV = vec2(vE - vW, vN - vS) * 0.5;
  float slopeMag = length(gradV);

  vec3 N = normalize(vec3(-gradV.x * 16.0, -gradV.y * 16.0, 1.0));
  vec3 Vdir = vec3(0.0, 0.0, 1.0);
  vec3 L1 = normalize(vec3(-0.42, 0.56, 0.71));
  vec3 L2 = normalize(vec3(0.55, -0.35, 0.75));
  vec3 H1 = normalize(L1 + Vdir);

  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0);
  float specWet = pow(max(dot(N, H1), 0.0), 42.0);

  // Multi-scale archival fiber / liquid micro-grain
  vec2 grainCoord = simUv * simSize;
  float gFine = valueNoise(grainCoord * 0.72);
  float gMed = valueNoise(grainCoord * 0.21 + vec2(17.3, 9.1));
  float gCoarse = valueNoise(grainCoord * 0.055 + vec2(3.7, 28.4));
  float paperFiber = (gFine * 0.48 + gMed * 0.34 + gCoarse * 0.18) - 0.5;

  // Museum tabletop vignette
  vec2 centered = (vUv - 0.5) * vec2(1.05, 1.05);
  float radialDist = length(centered);
  float vignette = smoothstep(0.92, 0.28, radialDist);

  vec3 col;

  if (uMaterial == 0) {
    // 1. Sumi Ink on Warm Cotton Rag Paper (#ebe4d6 paper, #16171a charcoal sumi ink)
    vec3 cottonBase = vec3(0.9216, 0.8941, 0.8392);
    vec3 cottonShadow = vec3(0.845, 0.812, 0.752);
    vec3 paper = mix(cottonShadow, cottonBase, 0.35 + 0.65 * vignette);
    paper += paperFiber * vec3(0.032, 0.029, 0.024);

    // Subtle paper relief embossing under studio raking light
    float paperShade = (diff1 - 0.71) * 0.08;
    paper += paperShade;

    // Capillary wash bleed into surrounding cotton fibers
    float fiberBleed = paperFiber * 0.022;
    float washHalo = smoothstep(0.028, 0.125, V + fiberBleed);
    float inkBody = smoothstep(0.095, 0.235, V + fiberBleed * 0.55);

    // Carbon pigment pools darkly along the advancing capillary meniscus rim
    float edgePool = smoothstep(0.08, 0.19, V) * smoothstep(0.34, 0.18, V);
    float rimPool = clamp(edgePool * 0.85 + slopeMag * 5.2, 0.0, 1.0);

    vec3 warmWash = vec3(0.42, 0.40, 0.38);
    vec3 sumiInterior = vec3(0.128, 0.132, 0.148);
    vec3 sumiRim = vec3(0.068, 0.071, 0.082); // Deep pooled sumi carbon (#16171a -> #111215)

    vec3 inkCol = mix(sumiInterior, sumiRim, rimPool);
    // Wet sumi meniscus sheen along curved ridges
    inkCol += vec3(0.15, 0.155, 0.17) * specWet * inkBody * (0.45 + 1.8 * slopeMag);

    col = mix(paper, warmWash, washHalo * 0.28 * (1.0 - inkBody));
    col = mix(col, inkCol, inkBody);
  } else if (uMaterial == 1) {
    // 2. Petri Dish: Amber/Teal Bioluminescence on Dark Laboratory Glass
    vec3 darkGlass = vec3(0.026, 0.038, 0.056);
    vec3 agarBed = vec3(0.038, 0.062, 0.086);
    vec3 bg = mix(darkGlass, agarBed, vignette);

    // Subtle circular condenser dark-field ring reflection
    float dishRing = exp(-pow((length((vUv - 0.5) * uViewScale) - 0.43) * 28.0, 2.0));
    bg += vec3(0.045, 0.075, 0.095) * dishRing;
    bg += paperFiber * 0.008;

    float reactionRate = clamp(U * V * V * 14.5, 0.0, 1.0);
    float colonyBody = smoothstep(0.04, 0.25, V);
    float coreGlow = smoothstep(0.18, 0.38, V);

    vec3 deepTeal = vec3(0.045, 0.29, 0.34);
    vec3 brightCyan = vec3(0.17, 0.78, 0.74);
    vec3 bioAmber = vec3(0.96, 0.71, 0.31);

    vec3 bioCol = mix(deepTeal, brightCyan, coreGlow);
    // Active catalytic wave tips glow warm amber-gold
    float tipFront = clamp(reactionRate * 1.15 + slopeMag * 3.2, 0.0, 1.0);
    bioCol = mix(bioCol, bioAmber, smoothstep(0.28, 0.88, tipFront) * 0.86);

    // Wet agar meniscus lighting & specular highlight
    bioCol *= 0.72 + 0.42 * diff1 + 0.18 * diff2;
    vec3 agarSpec = vec3(0.86, 0.96, 1.0) * specWet * (0.35 + 3.4 * slopeMag) * smoothstep(0.02, 0.16, V);

    col = mix(bg, bioCol, colonyBody) + agarSpec;
  } else {
    // 3. Indigo Dye: Cobalt & Ai-Zome Indigo Suspended in Pale Linen Water
    float warp = sin(grainCoord.x * 1.35) * 0.5 + 0.5;
    float weft = sin(grainCoord.y * 1.35) * 0.5 + 0.5;
    float linenWeave = ((warp * 0.5 + weft * 0.5) - 0.5) * 0.018 + paperFiber * 0.022;

    vec3 linenLight = vec3(0.878, 0.904, 0.936);
    vec3 linenEdge = vec3(0.795, 0.830, 0.876);
    vec3 waterGround = mix(linenEdge, linenLight, 0.32 + 0.68 * vignette) + linenWeave;
    waterGround += (diff1 - 0.71) * 0.07;

    float ceruleanDispersion = smoothstep(0.022, 0.135, V + paperFiber * 0.016);
    float dyeBody = smoothstep(0.088, 0.24, V + linenWeave * 0.45);
    float meniscusRim = clamp(
      smoothstep(0.08, 0.20, V) * smoothstep(0.35, 0.18, V) * 0.8 + slopeMag * 5.0,
      0.0,
      1.0
    );

    vec3 ceruleanWash = vec3(0.31, 0.49, 0.74);
    vec3 cobaltInterior = vec3(0.105, 0.235, 0.475);
    vec3 prussianPool = vec3(0.038, 0.088, 0.225);

    vec3 dyeCol = mix(cobaltInterior, prussianPool, meniscusRim);
    // Suspended liquid sheen & caustic glint
    dyeCol += vec3(0.36, 0.52, 0.78) * specWet * (0.42 + 2.2 * slopeMag) * dyeBody;

    col = mix(waterGround, ceruleanWash, ceruleanDispersion * 0.36 * (1.0 - dyeBody));
    col = mix(col, dyeCol, dyeBody);
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
