/**
 * GLSL for bodies and sky. All shaders work in render space, whose axes are ICRS and whose origin
 * is the camera, and all include Three's logarithmic-depth chunks.
 */
import { LENS_FRAG_GLSL, LENS_VERT_GLSL } from './lens';

const VERT_HEAD = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv;
varying vec3 vN;
varying vec3 vP;
`;
const VERT_BODY = /* glsl */ `
void main() {
  vUv = uv;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;
export const BODY_VERT = VERT_HEAD + VERT_BODY;

const FRAG_HEAD = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec2 vUv;
varying vec3 vN;
varying vec3 vP;
uniform vec3 sunDir;
`;

/**
 * Shadow of one round body on another, worked out per pixel from a few numbers (no shadow map): the share of the
 * Sun's disk still showing from a point, as two overlapping disks. Same maths as `sunShowing` in src/sky/eclipses.ts.
 * SIMPLIFIED: the Sun is a disk of even brightness and both bodies are spheres.
 */
export const SHADOW_GLSL = /* glsl */ `
uniform vec4 sunAt;   // the Sun from this body's center, km; w is its radius
uniform vec4 caster;  // the body whose shadow may fall here, from this body's center, km; w is its radius, 0 for none
float discOverlap(float a, float b, float d) {
  if (d >= a + b) return 0.0;
  float m = min(a, b);
  if (d <= abs(a - b)) return PI * m * m;
  float x = (d * d + a * a - b * b) / (2.0 * d);
  float y = d - x;
  return a * a * acos(clamp(x / a, -1.0, 1.0)) + b * b * acos(clamp(y / b, -1.0, 1.0))
    - 0.5 * sqrt(max(0.0, (-d + a + b) * (d + a - b) * (d - a + b) * (d + a + b)));
}
/** p: a point from this body's center, km. 1 in full sunlight, 0 in the umbra. */
float sunShowing(vec3 p) {
  if (caster.w <= 0.0) return 1.0;
  vec3 s = sunAt.xyz - p;
  vec3 o = caster.xyz - p;
  float ds = length(s);
  float dc = length(o);
  if (dc >= ds) return 1.0;
  float rs = asin(min(1.0, sunAt.w / ds));
  float rc = asin(min(1.0, caster.w / dc));
  vec3 sd = s / ds;
  float apart = atan(length(cross(sd, o)), dot(sd, o));
  if (apart >= rs + rc) return 1.0;
  return clamp(1.0 - discOverlap(rs, rc, apart) / (PI * rs * rs), 0.0, 1.0);
}
`;

/** Lambert-lit textured body (Moon, planets). */
export const BODY_FRAG = FRAG_HEAD + SHADOW_GLSL + /* glsl */ `
uniform sampler2D map;
uniform float bodyRadius; // km
uniform vec3 umbraGlow;   // light that still reaches the umbra (sunlight bent red through Earth's air on to the Moon); black for airless shadow-casters
void main() {
  #include <logdepthbuf_fragment>
  vec3 c = texture2D(map, vUv).rgb;
  vec3 n = normalize(vN);
  float ndl = max(dot(n, sunDir), 0.0);
  float show = sunShowing(n * bodyRadius);
  vec3 light = vec3(ndl * show) + umbraGlow * ndl * (1.0 - show) * (1.0 - show);
  gl_FragColor = vec4(c * (light + 0.004), 1.0);
  #include <colorspace_fragment>
}`;

/** A body with no surface map: one color, lit by the Sun. */
export const PLAIN_FRAG = FRAG_HEAD + SHADOW_GLSL + /* glsl */ `
uniform vec3 tint;
uniform float bodyRadius; // km
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vN);
  float ndl = max(dot(n, sunDir), 0.0) * sunShowing(n * bodyRadius);
  gl_FragColor = vec4(tint * (ndl + 0.004), 1.0);
  #include <colorspace_fragment>
}`;

/** Self-luminous Sun; values above 1 feed the bloom pass. */
export const SUN_FRAG = FRAG_HEAD + /* glsl */ `
uniform sampler2D map;
void main() {
  #include <logdepthbuf_fragment>
  vec3 c = texture2D(map, vUv).rgb;
  float limb = pow(max(dot(normalize(vN), normalize(-vP)), 0.0), 0.35);
  gl_FragColor = vec4((c * 2.2 + vec3(1.6, 1.3, 0.9)) * (0.55 + 0.45 * limb) * 2.4, 1.0);
  #include <colorspace_fragment>
}`;

/** Earth surface: day and night maps, clouds, ocean glint. */
export const EARTH_FRAG = FRAG_HEAD + SHADOW_GLSL + /* glsl */ `
uniform sampler2D dayMap;
uniform sampler2D nightMap;
uniform sampler2D cloudMap;
uniform sampler2D bathyMap;
uniform float cloudAmount;
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN);
  vec3 V = normalize(-vP);
  float ndl = dot(N, sunDir);
  float day = smoothstep(-0.12, 0.18, ndl);
  // The Moon's shadow in a solar eclipse: it only ever takes light away, so nothing here can pass full white because of it.
  float show = sunShowing(N * 6378.1);
  float lit = max(ndl, 0.0) * show;

  vec3 dayCol = texture2D(dayMap, vUv).rgb;
  vec3 nightCol = texture2D(nightMap, vUv).rgb;
  float cloud = texture2D(cloudMap, vUv).r * cloudAmount;
  // GEBCO bathymetry map: land is white, water darker.
  float ocean = 1.0 - smoothstep(0.86, 0.98, texture2D(bathyMap, vUv).r);

  vec3 H = normalize(sunDir + V);
  float spec = pow(max(dot(N, H), 0.0), 90.0) * ocean * (1.0 - cloud) * 0.9;

  vec3 surface = dayCol * lit + vec3(1.0, 0.95, 0.85) * spec * step(0.0, ndl) * show;
  // Warm the light near the terminator, where it has crossed the most air.
  vec3 sunset = mix(vec3(1.0, 0.55, 0.3), vec3(1.0), smoothstep(0.0, 0.25, ndl));
  surface *= sunset;
  surface = mix(surface, vec3(1.0) * lit * sunset, cloud * 0.92);
  vec3 lights = nightCol * vec3(1.0, 0.85, 0.6) * 1.6 * (1.0 - day) * (1.0 - cloud * 0.75);
  // Earth reflects sunlight; it never shines. Sun glint over bright cloud, or city lights at their strongest, would
  // otherwise pass full white, clip, and set off the glow kept for the Sun (and on a high-dynamic-range screen, glare).
  vec3 total = surface + lights;
  float peak = max(total.r, max(total.g, total.b));
  // A soft shoulder from 0.8 up to 1.0, keeping the hue.
  if (peak > 0.8) total *= (0.8 + 0.2 * (1.0 - exp(-(peak - 0.8) / 0.2))) / peak;
  gl_FragColor = vec4(total, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * Atmosphere shell: single-scattering ray march (Rayleigh + Mie) through an exponential atmosphere.
 * Working unit is the planet radius. SIMPLIFIED: single scattering only, no ozone, no refraction, haze over
 * satellite pictures of the ground turned down by a fixed factor,
 * 12 view samples by 6 light samples.
 */
export const ATMOSPHERE_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vP;
uniform vec3 sunDir;
uniform vec3 camPos;
uniform float groundHaze;
` + SHADOW_GLSL + /* glsl */ `
const float RA = 1.0157;                                   // top of atmosphere: 100 km
const vec3 BR = vec3(5.8e-6, 13.5e-6, 33.1e-6) * 6.3781e6; // Rayleigh coefficients per planet radius
const float BM = 4.0e-6 * 6.3781e6;                        // Mie coefficient per planet radius
const float HR = 8.0 / 6378.1;                             // scale heights
const float HM = 1.2 / 6378.1;
vec2 raySphere(vec3 o, vec3 d, float r) {
  float b = dot(o, d);
  float c = dot(o, o) - r * r;
  float h = b * b - c;
  if (h < 0.0) return vec2(1.0e9, -1.0e9);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}
void main() {
  #include <logdepthbuf_fragment>
  vec3 d = normalize(vP);
  vec2 ta = raySphere(camPos, d, RA);
  if (ta.x > ta.y || ta.y < 0.0) discard;
  float t0 = max(ta.x, 0.0);
  float t1 = ta.y;
  vec2 tp = raySphere(camPos, d, 1.0);
  bool ground = tp.x < tp.y && tp.x > 0.0;
  if (ground) t1 = min(t1, tp.x);
  const int N = 12;
  const int NL = 6;
  float dt = (t1 - t0) / float(N);
  float odR = 0.0, odM = 0.0;
  vec3 sumR = vec3(0.0), sumM = vec3(0.0);
  for (int i = 0; i < N; i++) {
    vec3 p = camPos + d * (t0 + dt * (float(i) + 0.5));
    float h = max(length(p) - 1.0, 0.0);
    float dR = exp(-h / HR) * dt;
    float dM = exp(-h / HM) * dt;
    odR += dR;
    odM += dM;
    vec2 ts = raySphere(p, sunDir, 1.0);
    if (ts.x < ts.y && ts.x > 0.0) continue; // this sample is in the planet's shadow
    float dl = raySphere(p, sunDir, RA).y / float(NL);
    float lR = 0.0, lM = 0.0;
    for (int j = 0; j < NL; j++) {
      vec3 q = p + sunDir * dl * (float(j) + 0.5);
      float hq = max(length(q) - 1.0, 0.0);
      lR += exp(-hq / HR) * dl;
      lM += exp(-hq / HM) * dl;
    }
    // Air inside the Moon's shadow scatters only the sunlight that still reaches it.
    vec3 att = exp(-(BR * (odR + lR) + BM * 1.1 * (odM + lM))) * sunShowing(p * 6378.1);
    sumR += att * dR;
    sumM += att * dM;
  }
  float mu = dot(d, sunDir);
  float phaseR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
  const float g = 0.76;
  float phaseM = 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  vec3 col = 22.0 * (sumR * BR * phaseR + sumM * BM * phaseM);
  col = 1.0 - exp(-col);
  // Satellite pictures of the ground already carry the air's haze, so less is added over them.
  if (ground) col *= groundHaze;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** Saturn's rings: radial strip texture, lit from either side, with the planet's shadow. */
export const RING_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vP;
varying float vR;
void main() {
  vR = length(position.xy);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;
export const RING_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vP;
varying float vR;
uniform sampler2D map;
uniform vec3 sunDir;
uniform vec3 planetPos;
uniform float planetRadius;
uniform vec3 ringNormal;
uniform float rInner;
uniform float rOuter;
void main() {
  #include <logdepthbuf_fragment>
  float u = (vR - rInner) / (rOuter - rInner);
  if (u < 0.0 || u > 1.0) discard;
  vec4 t = texture2D(map, vec2(u, 0.5));
  vec3 p = vP - planetPos;
  float along = dot(p, sunDir);
  float shadow = (along < 0.0 && length(p - sunDir * along) < planetRadius) ? 0.04 : 1.0;
  float lit = 0.35 + 0.65 * abs(dot(ringNormal, sunDir));
  gl_FragColor = vec4(t.rgb * lit * shadow, t.a);
  #include <colorspace_fragment>
}`;

/**
 * All-sky panorama on a sphere around the camera. Near a black hole each pixel looks the panorama up in
 * the direction its light really came from (see lens.ts): the shadow, the ring and the doubled sky follow.
 */
export const SKY_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv;
varying vec3 vDir;
void main() {
  vUv = uv;
  // The sphere is not turned, so a point of it is its own direction on the sky.
  vDir = position;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
export const SKY_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec2 vUv;
varying vec3 vDir;
uniform sampler2D map;
uniform float intensity;
` + LENS_FRAG_GLSL + /* glsl */ `
void main() {
  #include <logdepthbuf_fragment>
  vec3 c;
  if (lensOn > 0.5) {
    vec3 d = normalize(vDir);
    vec4 from = lensBent(d);
    // The same layout as the sphere's own coordinates: right ascension runs leftward, north is up.
    vec2 uv = vec2(0.5 - atan(from.y, from.x) / (2.0 * PI), asin(clamp(from.z, -1.0, 1.0)) / PI + 0.5);
    // Where the sky is squeezed (toward the ring) a coarser copy of the picture is read, so it does not sparkle.
    float squeeze = clamp(length(fwidth(from.xyz)) / max(length(fwidth(d)), 1.0e-9), 1.0, 64.0);
    c = textureGrad(map, uv, dFdx(vUv) * squeeze, dFdy(vUv) * squeeze).rgb * from.w;
  } else {
    c = texture2D(map, vUv).rgb;
  }
  // Lift the black point: the source map has a faint uniform floor from unresolved stars.
  c = max(c - 0.04, 0.0) * intensity;
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * Catalog stars at their true 3D positions (parsecs). Apparent magnitude is recomputed from the
 * absolute magnitude and the distance to the camera, so brightness changes correctly as the camera
 * leaves the Sun. Stars without a measured distance keep their catalog apparent magnitude.
 */
export const STAR_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 color;
attribute vec3 mags; // apparent mag from the Sun, absolute mag, distance-known flag
attribute vec3 velocity; // parsecs per year
uniform float years; // from J2000, on the stars' clock
uniform float boost; // magnitudes of extra reach when the view is zoomed in
uniform float pcPerUnit;
uniform float maxDistance;
uniform float pixelRatio;
uniform float fade;
varying vec3 vColor;
varying float vAlpha;
` + LENS_VERT_GLSL + /* glsl */ `
void main() {
  vec3 moved = position + velocity * years;
  vec4 mv = modelViewMatrix * vec4(moved, 1.0);
  float d = length(mv.xyz);
  // Near a black hole the star is drawn at its main bent image (the camera sits at the origin of render space).
  if (lensOn > 0.5) {
    vec3 w = (modelMatrix * vec4(moved, 1.0)).xyz;
    mv = viewMatrix * vec4(lensImage(normalize(w)) * length(w), 1.0);
  }
  float dPc = max(d * pcPerUnit, 1.0e-6);
  // A star with no measured distance keeps its catalog brightness; the others brighten and fade as they near and recede.
  float m = mags.z > 0.5 ? mags.y + 5.0 * log(dPc / 10.0) / log(10.0) : mags.x;
  if (d > maxDistance) mv.xyz *= maxDistance / d;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
  float b = 6.5 + boost - m;
  gl_PointSize = clamp(1.3 + (b - boost * 0.5) * 0.8, 1.0, 11.0) * pixelRatio;
  vAlpha = clamp(0.22 + b * 0.16, 0.0, 1.0) * fade;
  // A star too faint to show is not drawn at all (most of them, until the view is zoomed in).
  if (vAlpha <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vColor = color;
}`;
export const STAR_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
varying float vAlpha;
void main() {
  #include <logdepthbuf_fragment>
  float r = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.08, r);
  gl_FragColor = vec4(vColor * a * vAlpha, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * Sky zones: tints the celestial sphere by angular distance from an axis (the Sun, or the center
 * of the Earth), with crisp lines at the two limit angles. Drawn on a sphere around the camera.
 */
export const ZONE_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
export const ZONE_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vDir;
uniform vec3 axis;
uniform vec2 limits;   // radians: inner and outer angle from the axis
uniform vec4 colInner; // tint where angle < limits.x
uniform vec4 colBand;  // tint between
uniform vec4 colOuter; // tint where angle > limits.y
uniform vec3 colLine;
void main() {
  #include <logdepthbuf_fragment>
  float a = acos(clamp(dot(normalize(vDir), axis), -1.0, 1.0));
  float w = max(fwidth(a), 1.0e-5);
  vec4 c = a < limits.x ? colInner : (a > limits.y ? colOuter : colBand);
  // Diagonal hatching marks the keep-out regions so they read as "not allowed" rather than as a color.
  if (a < limits.x || a > limits.y) {
    float h = abs(fract((gl_FragCoord.x + gl_FragCoord.y) / 14.0) - 0.5);
    c.a *= 0.55 + 0.45 * step(0.25, h);
  }
  float line = max(1.0 - abs(a - limits.x) / (1.5 * w), 1.0 - abs(a - limits.y) / (1.5 * w));
  line = clamp(line, 0.0, 1.0) * step(0.001, limits.x + (3.14 - limits.y));
  vec3 rgb = mix(c.rgb * c.a, colLine, line * 0.9);
  gl_FragColor = vec4(rgb, 1.0);
  #include <colorspace_fragment>
}`;
