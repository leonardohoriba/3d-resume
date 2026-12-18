/**
 * The curtain's material: a sheer fabric that sways in a light draft, shaded flat like the rest
 * of the low-poly room.
 *
 * Motion. The vertex shader pushes each vertex along the curtain's normal by a sum of a few slow
 * sine waves over the cloth's UVs (u across, v down), plus a little drift along the width. The
 * push is scaled by `v^anchor`, so the top edge (v = 0), pinned to the rod, never moves and the
 * hem moves most. The CPU side shapes the overall strength: a ramp from rest when motion starts,
 * and a slow gust envelope. `clothOffset` mirrors the shader in TypeScript for the tests.
 *
 * Light. The fragment shader takes the facet normal from screen-space derivatives (flat
 * shading, which also follows the moving surface), and lights it like the room's Lambert
 * materials: ambient, the sky/ground hemisphere and the sun. Sheer fabric also lets light through,
 * so facets turned away from the sun glow softly with it ("translucency"). Color is the vertex
 * color times the material color, alpha the material opacity.
 *
 * Cheap on purpose: no textures, no extra render targets, a handful of sines per vertex.
 */

import {
  type Color,
  DoubleSide,
  ShaderMaterial,
  type Texture,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from 'three';

export interface ClothWave {
  /** Share of the full reach. The amplitudes add up to 1, so the sum stays within ±1. */
  amplitude: number;
  /** Radians per unit of u (across) and of v (down): the wave's shape on the cloth. */
  u: number;
  v: number;
  /** Radians per second. */
  speed: number;
  phase: number;
}

export const CLOTH = {
  /** Largest push of the hem along the normal, in meters, at full gust. */
  reach: 0.055,
  /** Largest drift of the hem along the width, in meters. */
  drift: 0.02,
  /** The push grows as `v^anchor` from the pinned top (v = 0) to the hem (v = 1). */
  anchor: 1.6,
  /** Seconds for the sway to grow from rest once motion starts. */
  rampUp: 3,
  /** The gust envelope: `base + swing · sin(speed · t)`, between 0.6 and 1. */
  gust: { base: 0.8, swing: 0.2, speed: 0.23 },
  /** The waves along the normal. Slow: the fastest takes about 4.5 s per cycle. */
  waves: [
    { amplitude: 0.55, u: 2.4, v: 1.1, speed: 0.85, phase: 0 },
    { amplitude: 0.3, u: -4.6, v: 2.2, speed: 1.4, phase: 1.7 },
    { amplitude: 0.15, u: 0.8, v: 0.5, speed: 0.41, phase: 4.1 },
  ] satisfies ClothWave[],
  /** The drift along the width: one wave. */
  driftWave: { amplitude: 1, u: 1.9, v: 0, speed: 0.63, phase: 0.4 } satisfies ClothWave,
  /** How much sun shines through the fabric onto the side facing away from it. */
  translucency: 0.22,
} as const;

/** `smoothstep(0, 1, x)`. */
function smooth01(x: number): number {
  const t = Math.min(Math.max(x, 0), 1);
  return t * t * (3 - 2 * t);
}

/** The sway's overall strength at `time` seconds on the ambient clock: 0 at rest (time 0). */
export function clothStrength(time: number): { reach: number; drift: number } {
  const ramp = smooth01(time / CLOTH.rampUp);
  const { base, swing, speed } = CLOTH.gust;
  const gust = base + swing * Math.sin(speed * time);
  return { reach: CLOTH.reach * ramp * gust, drift: CLOTH.drift * ramp };
}

function wave(w: ClothWave, u: number, v: number, time: number): number {
  return w.amplitude * Math.sin(w.u * u + w.v * v + w.speed * time + w.phase);
}

/**
 * The offset of the cloth point at (u, v) at `time`, in meters: `along` the curtain's normal and
 * `across` its width. Mirrors the vertex shader.
 */
export function clothOffset(u: number, v: number, time: number): { along: number; across: number } {
  const { reach, drift } = clothStrength(time);
  const weight = Math.max(v, 0) ** CLOTH.anchor;
  let sum = 0;
  for (const w of CLOTH.waves) sum += wave(w, u, v, time);
  return {
    along: reach * weight * sum,
    across: drift * weight * wave(CLOTH.driftWave, u, v, time),
  };
}

/** A GLSL float literal. */
const f = (value: number): string => (Number.isInteger(value) ? `${value}.0` : `${value}`);

const glslWave = (w: ClothWave): string =>
  `${f(w.amplitude)} * sin(${f(w.u)} * uv.x + ${f(w.v)} * uv.y + ${f(w.speed)} * uTime + ${f(w.phase)})`;

export const CLOTH_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uReach;
uniform float uDrift;
uniform vec3 uNormal;
uniform vec3 uAcross;

varying vec3 vViewPosition;
varying vec3 vColor;
#ifdef USE_CLOTH_MAP
varying vec2 vUv;
#endif

void main() {
  // Pinned at the top (v = 0), freest at the hem (v = 1).
  float weight = pow(clamp(uv.y, 0.0, 1.0), ${f(CLOTH.anchor)});
  float sway = ${CLOTH.waves.map(glslWave).join('\n    + ')};
  float drift = ${glslWave(CLOTH.driftWave)};

  vec4 world = modelMatrix * vec4(position, 1.0);
  world.xyz += weight * (uNormal * (uReach * sway) + uAcross * (uDrift * drift));
  vec4 view = viewMatrix * world;
  vViewPosition = -view.xyz;
  gl_Position = projectionMatrix * view;

#if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
  vColor = color.rgb;
#else
  vColor = vec3(1.0);
#endif
#ifdef USE_CLOTH_MAP
  vUv = uv;
#endif
}
`;

export const CLOTH_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTranslucency;
#ifdef USE_CLOTH_MAP
uniform sampler2D uMap;
varying vec2 vUv;
#endif

varying vec3 vViewPosition;
varying vec3 vColor;

#ifndef CLOTH_UNLIT
uniform vec3 ambientLightColor;
#if NUM_DIR_LIGHTS > 0
struct ClothSun { vec3 direction; vec3 color; };
uniform ClothSun directionalLights[NUM_DIR_LIGHTS];
#endif
#if NUM_HEMI_LIGHTS > 0
struct ClothSky { vec3 direction; vec3 skyColor; vec3 groundColor; };
uniform ClothSky hemisphereLights[NUM_HEMI_LIGHTS];
#endif
#endif

void main() {
  vec3 albedo = uColor * vColor;
#ifdef USE_CLOTH_MAP
  albedo *= texture2D(uMap, vUv).rgb;
#endif

#ifdef CLOTH_UNLIT
  vec3 radiance = albedo;
#else
  // The facet's normal, facing the camera: flat shading that follows the moving cloth.
  vec3 n = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
  vec3 light = ambientLightColor;
#if NUM_HEMI_LIGHTS > 0
  for (int i = 0; i < NUM_HEMI_LIGHTS; i++) {
    float up = 0.5 * dot(n, hemisphereLights[i].direction) + 0.5;
    light += mix(hemisphereLights[i].groundColor, hemisphereLights[i].skyColor, up);
  }
#endif
#if NUM_DIR_LIGHTS > 0
  for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
    float facing = dot(n, directionalLights[i].direction);
    // Lit from the front, or glowing through the weave when the sun is behind the facet.
    light += directionalLights[i].color * max(facing, uTranslucency * max(-facing, 0.0));
  }
#endif
  // Lambert: diffuse albedo over pi, as the room's other lit materials.
  vec3 radiance = albedo * light * 0.3183098861837907;
#endif

  gl_FragColor = vec4(radiance, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface ClothMaterialOptions {
  /** Base color and opacity: the GLB's `Sheer` (white, 0.72). */
  color: Color;
  opacity: number;
  /** Lit by the scene's lights (realtime), or unlit (a baked room has no lights). */
  lit: boolean;
  vertexColors: boolean;
  /** A baked room's fabric texture, if any. */
  map?: Texture | null;
  /** World-space unit vectors: the curtain's normal (into the room) and its width. */
  normal: Vector3;
  across: Vector3;
}

export interface ClothUniforms {
  uTime: { value: number };
  uReach: { value: number };
  uDrift: { value: number };
  uNormal: { value: Vector3 };
  uAcross: { value: Vector3 };
  uColor: { value: Color };
  uOpacity: { value: number };
  uTranslucency: { value: number };
  uMap: { value: Texture | null };
}

export type ClothMaterial = ShaderMaterial & { uniforms: ClothUniforms };

export function createClothMaterial(options: ClothMaterialOptions): ClothMaterial {
  const own = {
    uTime: { value: 0 },
    uReach: { value: 0 },
    uDrift: { value: 0 },
    uNormal: { value: options.normal.clone().normalize() },
    uAcross: { value: options.across.clone().normalize() },
    uColor: { value: options.color.clone() },
    uOpacity: { value: options.opacity },
    uTranslucency: { value: CLOTH.translucency },
    uMap: { value: options.map ?? null },
  };
  const defines: Record<string, string> = {};
  if (!options.lit) defines.CLOTH_UNLIT = '';
  if (options.map) defines.USE_CLOTH_MAP = '';
  const material = new ShaderMaterial({
    name: 'Cloth',
    // Light uniforms are only needed (and only filled in) when lit.
    uniforms: options.lit ? { ...UniformsUtils.merge([UniformsLib.lights]), ...own } : own,
    defines,
    vertexShader: CLOTH_VERTEX_SHADER,
    fragmentShader: CLOTH_FRAGMENT_SHADER,
    lights: options.lit,
    vertexColors: options.vertexColors,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  return material as ClothMaterial;
}

/** Moves the material to its pose at `time` seconds on the ambient clock (0 is the rest pose). */
export function setClothTime(material: ClothMaterial, time: number): void {
  const { reach, drift } = clothStrength(time);
  material.uniforms.uTime.value = time;
  material.uniforms.uReach.value = reach;
  material.uniforms.uDrift.value = drift;
}

/** World-space axes of a node: its local +X (the cloth's width) and +Z (its normal). */
export function clothAxes(matrixWorld: { elements: ArrayLike<number> }): {
  across: Vector3;
  normal: Vector3;
} {
  const e = matrixWorld.elements;
  const across = new Vector3(e[0] ?? 1, e[1] ?? 0, e[2] ?? 0).normalize();
  const normal = new Vector3(e[8] ?? 0, e[9] ?? 0, e[10] ?? 1).normalize();
  return { across, normal };
}
