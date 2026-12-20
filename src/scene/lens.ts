/**
 * The bending of light round the black hole in focus, as the sky's shaders use it: one small table of
 * numbers (src/sky/lensing.ts) worked out for the camera's distance and handed to the graphics card as
 * two one-row textures. No extra frame buffers: the Milky Way's own shader looks the sky up in the bent
 * direction, and the stars' own shader moves each star to its main image.
 */
import * as THREE from 'three';
import { engine, relToCamera } from '../engine';
import { gravRadiusKm, holeById, horizonKm, type BlackHole } from '../sky/blackholes';
import { LENS_M, LENS_N, lensTable } from '../sky/lensing';

const row = (n: number): THREE.DataTexture => {
  const t = new THREE.DataTexture(new Float32Array(n), n, 1, THREE.RedFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
};

/** What the scene reads each frame. */
export const lens = {
  /** The hole whose bending is drawn (the one last in focus while the view fades away from it). */
  hole: null as BlackHole | null,
  /** How strongly the close-up is drawn, 0 to 1: 1 near the hole, fading out as the camera backs away or goes elsewhere. */
  near: 0,
  /** The camera's distance from the hole, km, and the angle from the hole's middle to the edge of its shadow, radians. */
  distanceKm: 0,
  shadow: 0,
};

/** Shared by every material that bends: the same objects, so one update serves all. */
export const lensUniforms = {
  lensOn: { value: 0 },
  /** Unit vector from the camera to the hole, render axes. */
  lensDir: { value: new THREE.Vector3(1, 0, 0) },
  /** Shadow angle, and the logarithms the table of bendings runs between. */
  lensShape: { value: new THREE.Vector3(1e-3, -13.8, 8) },
  lensBeta: { value: -16 },
  lensBends: { value: row(LENS_N) },
  lensImages: { value: row(LENS_M) },
};

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The close-up is drawn in full within a million horizon radii of the hole and is gone by a hundred million. */
const FULL = 1e6, GONE = 1e8;
/** The camera's distance as the table takes it, in GM/c²: never inside the radius the camera is held to. */
const MIN_R = 5.9;

let tableFor = 0, last = 0;
/** Bring the lens up to date with the camera. Cheap, and safe to call more than once a frame. */
export function syncLens(): void {
  const now = performance.now(), dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  if (now === last) return;
  last = now;
  const focused = holeById(engine.cam.focus);
  if (focused) lens.hole = focused;
  const h = lens.hole;
  if (!h) return;
  const p = relToCamera(h.id), d = Math.hypot(p[0], p[1], p[2]);
  const want = focused ? 1 - smooth(Math.log(FULL), Math.log(GONE), Math.log(Math.max(1, d / horizonKm(h)))) : 0;
  // Arriving, the close-up follows the distance; leaving for somewhere else, it fades over about a second.
  lens.near = focused ? want : Math.max(0, lens.near - dt * 1.2);
  lens.distanceKm = d;
  if (lens.near <= 0) { lensUniforms.lensOn.value = 0; if (!focused) lens.hole = null; return; }
  const r = Math.max(MIN_R, d / gravRadiusKm(h));
  if (Math.abs(r / tableFor - 1) > 1e-4) {
    tableFor = r;
    const t = lensTable(r);
    (lensUniforms.lensBends.value.image.data as Float32Array).set(t.bends);
    (lensUniforms.lensImages.value.image.data as Float32Array).set(t.images);
    lensUniforms.lensBends.value.needsUpdate = true;
    lensUniforms.lensImages.value.needsUpdate = true;
    lensUniforms.lensShape.value.set(t.shadow, t.logMin, t.logMax);
    lensUniforms.lensBeta.value = t.betaLog;
    lens.shadow = t.shadow;
  }
  lensUniforms.lensDir.value.set(p[0] / d, p[1] / d, p[2] / d);
  lensUniforms.lensOn.value = 1;
}

/** Declarations and the look-up, for a fragment shader: the direction the light seen along `d` left the sky from. */
export const LENS_FRAG_GLSL = /* glsl */ `
uniform float lensOn;
uniform vec3 lensDir;
uniform vec3 lensShape;
uniform sampler2D lensBends;
/** xyz: where on the sky the light seen along d came from. w: 0 inside the shadow, rising to 1 across its edge. */
vec4 lensBent(vec3 d) {
  float c = dot(d, lensDir);
  vec3 side = d - c * lensDir;
  float s = length(side);
  float psi = atan(s, c);
  float x = psi / lensShape.x - 1.0;
  if (x <= 0.0) return vec4(d, 0.0);
  if (s < 1.0e-9) return vec4(d, 1.0);
  float f = clamp((log(x) - lensShape.y) / (lensShape.z - lensShape.y), 0.0, 1.0) * ${(LENS_N - 1).toFixed(1)};
  float i = min(floor(f), ${(LENS_N - 2).toFixed(1)});
  float a = texelFetch(lensBends, ivec2(int(i), 0), 0).r;
  float b = texelFetch(lensBends, ivec2(int(i) + 1, 0), 0).r;
  float from = psi - mix(a, b, f - i);
  float edge = clamp(x * lensShape.x / max(fwidth(psi), 1.0e-7), 0.0, 1.0);
  return vec4(cos(from) * lensDir + sin(from) * (side / s), edge);
}
`;

/** For a vertex shader: where the main image of something truly in the direction `d` is seen. */
export const LENS_VERT_GLSL = /* glsl */ `
uniform float lensOn;
uniform vec3 lensDir;
uniform float lensBeta;
uniform sampler2D lensImages;
vec3 lensImage(vec3 d) {
  float c = dot(d, lensDir);
  vec3 side = d - c * lensDir;
  float s = length(side);
  if (s < 1.0e-9) return d;
  float beta = atan(s, c);
  float f = clamp(1.0 - log(max(beta, 1.0e-30) / PI) / lensBeta, 0.0, 1.0) * ${(LENS_M - 1).toFixed(1)};
  float j = min(floor(f), ${(LENS_M - 2).toFixed(1)});
  float a = texelFetch(lensImages, ivec2(int(j), 0), 0).r;
  float b = texelFetch(lensImages, ivec2(int(j) + 1, 0), 0).r;
  float psi = mix(a, b, f - j);
  return cos(psi) * lensDir + sin(psi) * (side / s);
}
`;
