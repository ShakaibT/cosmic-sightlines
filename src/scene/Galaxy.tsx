/**
 * The outer tiers: an illustrative Milky Way, the Sun's path round it, the Local Group, the 2MRS
 * galaxy map, the edge of the observable universe, and Roman's targets at their real distances.
 */
import { lens } from './lens';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { GPC_KM, KPC_KM, MPC_KM, OBSERVABLE_RADIUS_GPC, R0_PC } from '../core/constants';
import { raDecToVec } from '../core/frames';
import { GAL_TO_ICRS, GALACTIC_YEAR_MYR, sunGalactocentricPc, ttToMyr } from '../core/galactic';
import { DEG, type Vec3 } from '../core/vec';
import { engine, MAX_RENDER_DISTANCE, motionTime, relToCamera } from '../engine';
import { useImages, type SkyImage } from '../images/catalog';
import { localGalaxyPosKpc, useGalaxies } from '../sky/galaxies';
import { GALAXY_CARDS } from '../sky/structures';
import { useApp } from '../state/store';
import { Anchored, placement } from './Anchored';
import { bindTexture, loadTexture, setRotation, sharpen, textureUniform } from './geometry';

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Round, soft points with a size given in model units. A point that would be smaller than `minPx`
 * is drawn at `minPx`; with `dim` on it is also faded by the area ratio, so a distant cloud of
 * many points keeps its total brightness instead of saturating.
 */
const POINT_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 color;
attribute float size;
uniform float modelScale;
uniform float pxPerUnit;
uniform float minPx;
uniform float maxPx;
uniform float maxDistance;
uniform float opacity;
uniform float dim;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = max(length(mv.xyz), 1.0e-9);
  float ideal = size * modelScale * pxPerUnit / d;
  if (d > maxDistance) mv.xyz *= maxDistance / d;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
  float px = clamp(ideal, minPx, maxPx);
  gl_PointSize = px;
  float ratio = ideal / px;
  vAlpha = opacity * mix(1.0, min(1.0, ratio * ratio), dim);
  vColor = color;
}`;
const POINT_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
varying float vAlpha;
void main() {
  #include <logdepthbuf_fragment>
  float r = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, r);
  gl_FragColor = vec4(vColor * a * vAlpha, 1.0);
  #include <colorspace_fragment>
}`;
function pointMaterial(minPx: number, maxPx: number, dim: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: POINT_VERT, fragmentShader: POINT_FRAG,
    uniforms: { modelScale: { value: 1 }, pxPerUnit: { value: 1000 }, minPx: { value: minPx }, maxPx: { value: maxPx }, maxDistance: { value: MAX_RENDER_DISTANCE }, opacity: { value: 1 }, dim: { value: dim ? 1 : 0 } },
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
  });
}
function pointGeometry(pos: Float32Array, col: Float32Array, size: Float32Array): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  return g;
}
/** Place a group at the Galactic center with children authored in `unitKm`; returns the model scale. */
function useGalacticGroup(unitKm: number, visible: () => boolean, each?: (scale: number, g: THREE.Group) => number | void) {
  const ref = useRef<THREE.Group>(null);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    g.visible = visible();
    if (!g.visible) return;
    const p = placement('galcenter');
    let s = p.scale * unitKm;
    const k = each?.(s, g);
    if (typeof k === 'number') s *= k;
    g.position.set(p.x, p.y, p.z);
    g.scale.setScalar(s);
    const pxPerUnit = (size.height * dpr) / (2 * Math.tan(engine.view.fovRad / 2));
    g.traverse((o) => {
      const m = (o as THREE.Points).material as THREE.ShaderMaterial | undefined;
      if (m?.uniforms?.modelScale) { m.uniforms.modelScale.value = s; m.uniforms.pxPerUnit.value = pxPerUnit; }
    });
  });
  return ref;
}
const sunDistanceKm = () => Math.hypot(...relToCamera('ssb'));

// ---------- Milky Way ----------

/**
 * ILLUSTRATIVE particle model in galactic axes centerd on the Galactic center (kpc). An exponential
 * disk, a central bar tilted to the Sun-center line, and four logarithmic spiral arms. The shape
 * parameters are a sketch chosen to look like published face-on impressions; they are not a fit to
 * data and the arm positions should not be read as measurements.
 */
function buildMilkyWay(): THREE.BufferGeometry {
  let seed = 20261210;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const N_DISK = 52_000, N_BAR = 14_000, n = N_DISK + N_BAR;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
  const PITCH = 12.5 * DEG, ARMS = 4, R_ARM0 = 3.2, R_MAX = 17, SCALE_LENGTH = 3.0;
  let i = 0;
  for (; i < N_DISK; i++) {
    let r = 0;
    do r = -SCALE_LENGTH * Math.log(rnd() * rnd() + 1e-12); while (r > R_MAX || r < 0.3);
    const inArm = rnd() < 0.68 && r > R_ARM0;
    let th: number;
    if (inArm) {
      const arm = Math.floor(rnd() * ARMS);
      th = Math.log(r / R_ARM0) / Math.tan(PITCH) + (arm * 2 * Math.PI) / ARMS + gauss() * 0.16;
    } else th = rnd() * 2 * Math.PI;
    // Clockwise seen from the north galactic pole, like the rotation: arms trail.
    pos[i * 3] = r * Math.cos(-th); pos[i * 3 + 1] = r * Math.sin(-th); pos[i * 3 + 2] = gauss() * (inArm ? 0.12 : 0.3);
    const young = inArm && rnd() < 0.75, pink = inArm && rnd() < 0.05;
    const c = pink ? [1.0, 0.45, 0.6] : young ? [0.62, 0.75, 1.0] : [1.0, 0.86, 0.68];
    const b = 0.5 + rnd() * 0.5;
    col[i * 3] = c[0] * b; col[i * 3 + 1] = c[1] * b; col[i * 3 + 2] = c[2] * b;
    size[i] = inArm ? 0.22 + rnd() * 0.25 : 0.35 + rnd() * 0.4;
  }
  const BAR = 27 * DEG; // the near end of the bar lies at positive galactic longitude
  for (; i < n; i++) {
    const a = gauss() * 1.5, b = gauss() * 0.55, z = gauss() * 0.4;
    // Major axis along (-cos, +sin): from the center toward the Sun's side, rotated toward +y.
    pos[i * 3] = -a * Math.cos(BAR) - b * Math.sin(BAR); pos[i * 3 + 1] = a * Math.sin(BAR) - b * Math.cos(BAR); pos[i * 3 + 2] = z;
    const w = 0.22 + rnd() * 0.2;
    col[i * 3] = 1.0 * w; col[i * 3 + 1] = 0.82 * w; col[i * 3 + 2] = 0.58 * w;
    size[i] = 0.3 + rnd() * 0.3;
  }
  return pointGeometry(pos, col, size);
}

function ring(rKpc: number, color: string, opacity: number): THREE.LineLoop {
  const pts: number[] = [];
  for (let a = 0; a < 360; a += 2) pts.push(rKpc * Math.cos(a * DEG), rKpc * Math.sin(a * DEG), 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const l = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest: false }));
  l.frustumCulled = false;
  return l;
}

/**
 * A picture drawn additively (black is transparent), with an optional soft round edge and black
 * level so a photograph's sky background and corners fade out.
 */
const PICTURE_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
const PICTURE_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D map;
uniform float opacity;
uniform float blackLevel;
uniform float vignette;
varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  vec3 c = max(texture2D(map, vUv).rgb - blackLevel, 0.0) / (1.0 - blackLevel);
  float r = length((vUv - 0.5) * 2.0);
  float edge = mix(1.0, smoothstep(1.0, 0.45, r), vignette);
  gl_FragColor = vec4(c * edge * opacity, 1.0);
  #include <colorspace_fragment>
}`;
function pictureMaterial(file: string, blackLevel: number, vignette: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: PICTURE_VERT, fragmentShader: PICTURE_FRAG,
    uniforms: { map: textureUniform(file), opacity: { value: 1 }, blackLevel: { value: blackLevel }, vignette: { value: vignette } },
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  });
}

/**
 * Face-on artist's concept of the Milky Way (R. Hurt), laid in the galactic plane. In the picture
 * the Galactic center is at the middle and the Sun 1072 pixels below it (of 5600), with galactic
 * longitude 0 pointing up and 90 degrees to the left. It is scaled so the Sun sits at the measured
 * distance R0, which stretches the drawing (made for 26,000 light-years) by about 4 percent.
 */
const MILKY_WAY_PICTURE_KPC = (5600 * R0_PC) / 1072 / 1000;
function milkyWayPicture(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(MILKY_WAY_PICTURE_KPC, MILKY_WAY_PICTURE_KPC), pictureMaterial('milkyway_top.jpg', 0, 0));
  // Plane axes (right, up) -> galactic (-y, +x): the view from the north galactic pole.
  m.rotation.z = -Math.PI / 2;
  m.frustumCulled = false;
  return m;
}

const ORBIT_SEGMENTS = 360;
function MilkyWayModel() {
  const layers = useApp((s) => s.layers);
  const tier = useApp((s) => s.tier);
  const model = useMemo(() => {
    const frame = new THREE.Group();
    frame.matrixAutoUpdate = false;
    setRotation(frame, GAL_TO_ICRS);
    const stars = new THREE.Points(buildMilkyWay(), pointMaterial(1, 28, true));
    stars.frustumCulled = false;
    const rings = new THREE.Group();
    rings.add(ring(5, '#8f9bb3', 0.22), ring(10, '#8f9bb3', 0.22), ring(15, '#8f9bb3', 0.22));
    const og = new THREE.BufferGeometry();
    og.setAttribute('position', new THREE.BufferAttribute(new Float32Array((ORBIT_SEGMENTS + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const orbit = new THREE.Line(og, new THREE.LineBasicMaterial({ color: '#ffe9a8', transparent: true, opacity: 0.85, depthWrite: false, depthTest: false }));
    orbit.frustumCulled = false;
    const picture = milkyWayPicture();
    frame.add(picture, stars, rings, orbit);
    return { frame, stars, rings, orbit, picture };
  }, []);
  const ref = useGalacticGroup(KPC_KM, () => tier >= 4 && (layers.galaxyModel || layers.sunOrbit), () => {
    // From inside the disk near the Sun the real sky (panorama and catalog stars) is shown instead.
    // Close to a black hole the drawing of the Galaxy (a flat picture through its center) gives way to the close-up's sky.
    const fade = smooth(0.25 * KPC_KM, 2.5 * KPC_KM, sunDistanceKm()) * (1 - lens.near);
    // The particles only give the disk some thickness when it is seen edge-on. From far outside the whole
    // galaxy covers a few pixels, and drawing every particle onto those same pixels cost 14 ms a frame
    // (measured at the two farthest zoom levels), so they fade out and are skipped there.
    const near = 1 - smooth(0.6 * MPC_KM, 1.5 * MPC_KM, Math.hypot(...relToCamera('galcenter')));
    model.stars.visible = layers.galaxyModel && fade * near > 0.001;
    model.rings.visible = layers.galaxyModel && lens.near < 0.5;
    (model.stars.material as THREE.ShaderMaterial).uniforms.opacity.value = 0.018 * fade * near;
    model.picture.visible = layers.galaxyModel && fade > 0.001;
    (model.picture.material as THREE.ShaderMaterial).uniforms.opacity.value = 0.95 * fade;
    model.orbit.visible = layers.sunOrbit;
    if (layers.sunOrbit) {
      // One circuit centerd on the present: half a galactic year behind and ahead of the Sun.
      const t0 = ttToMyr(motionTime('galactic'));
      const attr = model.orbit.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i <= ORBIT_SEGMENTS; i++) {
        const p = sunGalactocentricPc(t0 + (i / ORBIT_SEGMENTS - 0.5) * GALACTIC_YEAR_MYR);
        attr.setXYZ(i, p[0] / 1000, p[1] / 1000, p[2] / 1000);
      }
      attr.needsUpdate = true;
    }
  });
  return <group ref={ref}><primitive object={model.frame} /></group>;
}

// ---------- Local Group ----------

function LocalGroup() {
  const local = useGalaxies((s) => s.local);
  const on = useApp((s) => s.layers.localGroup);
  const tier = useApp((s) => s.tier);
  const cards = useMemo(() => GALAXY_CARDS.flatMap((c) => {
    const g = local.find((x) => x.name === c.name);
    if (!g) return [];
    // A flat card square to the line of sight from the Sun, sized from the picture's stated field.
    const d = raDecToVec(c.ra * DEG, c.dec * DEG), ra = c.ra * DEG, dec = c.dec * DEG, pa = c.upPa * DEG;
    const east: Vec3 = [-Math.sin(ra), Math.cos(ra), 0], north: Vec3 = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)];
    const hw = g.distKpc * Math.tan((c.fieldArcmin[0] / 120) * DEG), hh = g.distKpc * Math.tan((c.fieldArcmin[1] / 120) * DEG);
    const up = north.map((n, i) => (n * Math.cos(pa) + east[i] * Math.sin(pa)) * hh), right = east.map((e, i) => (-e * Math.cos(pa) + north[i] * Math.sin(pa)) * hw);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute([-1, 1, 1, 1, 1, -1, -1, -1].flatMap((_, i, a) => i % 2 ? [] : [a[i] * right[0] + a[i + 1] * up[0], a[i] * right[1] + a[i + 1] * up[1], a[i] * right[2] + a[i + 1] * up[2]]), 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
    geom.setIndex([0, 3, 1, 1, 3, 2]);
    const mesh = new THREE.Mesh(geom, pictureMaterial(c.file, 0.07, 1));
    mesh.frustumCulled = false;
    void d;
    return [{ g, mesh }];
  }), [local]);
  const cardNames = useMemo(() => new Set(cards.map((c) => c.g.name)), [cards]);
  const points = useMemo(() => {
    if (!local.length) return null;
    const n = local.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
    local.forEach((g, i) => {
      pos.set(g.pos, i * 3);
      // Marker radius grows with luminosity; Andromeda has no catalog magnitude and gets a disk-sized marker.
      size[i] = cardNames.has(g.name) ? 0.01 : g.absMagV === null ? 25 : Math.max(0.3, 3 * Math.pow(10, -0.12 * (g.absMagV + 18)));
      const bright = g.absMagV === null || g.absMagV < -14;
      col.set(bright ? [0.85, 0.9, 1.0] : [0.75, 0.7, 0.6], i * 3);
    });
    const p = new THREE.Points(pointGeometry(pos, col, size), pointMaterial(3, 40, false));
    p.frustumCulled = false;
    return p;
  }, [local, cardNames]);
  const last = useRef(NaN);
  const ref = useGalacticGroup(KPC_KM, () => on && tier >= 5 && !!points, () => {
    const t = motionTime('expansion');
    for (const c of cards) { const p = localGalaxyPosKpc(c.g, t); c.mesh.position.set(p[0], p[1], p[2]); }
    if (!points || t === last.current) return;
    last.current = t;
    const attr = points.geometry.getAttribute('position') as THREE.BufferAttribute;
    local.forEach((g, i) => { if (g.withM31) { const p = localGalaxyPosKpc(g, t); attr.setXYZ(i, p[0], p[1], p[2]); } });
    attr.needsUpdate = true;
  });
  return <group ref={ref}>{points && <primitive object={points} />}{cards.map((c) => <primitive key={c.g.name} object={c.mesh} />)}</group>;
}

// ---------- large-scale structure ----------

function GalaxyMap() {
  const map = useGalaxies((s) => s.map);
  const layers = useApp((s) => s.layers);
  const tier = useApp((s) => s.tier);
  const points = useMemo(() => {
    if (!map) return null;
    const n = map.length / 4, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = map[i * 4]; pos[i * 3 + 1] = map[i * 4 + 1]; pos[i * 3 + 2] = map[i * 4 + 2];
      // Brighter in K (more stellar mass): a little larger and whiter.
      const b = Math.max(0, Math.min(1, (-22 - map[i * 4 + 3]) / 4));
      col[i * 3] = 0.55 + 0.45 * b; col[i * 3 + 1] = 0.62 + 0.3 * b; col[i * 3 + 2] = 0.85;
      size[i] = 0.25 + 0.5 * b;
    }
    const p = new THREE.Points(pointGeometry(pos, col, size), pointMaterial(1.6, 14, false));
    (p.material as THREE.ShaderMaterial).uniforms.opacity.value = 0.75;
    p.frustumCulled = false;
    return p;
  }, [map]);
  const shell = useMemo(() => {
    const geom = new THREE.WireframeGeometry(new THREE.IcosahedronGeometry((OBSERVABLE_RADIUS_GPC * GPC_KM) / MPC_KM, 3));
    const obj = new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ color: '#5b6b8c', transparent: true, opacity: 0.35, depthWrite: false }));
    obj.frustumCulled = false;
    return obj;
  }, []);
  // The microwave background, painted on the inside and outside of the horizon sphere. ESA's map is
  // equirectangular in galactic coordinates with the Galactic center in the middle and longitude
  // increasing to the left.
  const cmb = useMemo(() => {
    const map = loadTexture('cmb.jpg');
    map.minFilter = THREE.LinearFilter; map.generateMipmaps = false;
    const mat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`,
      fragmentShader: /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D map;
uniform mat3 toGalactic;
uniform float opacity;
varying vec3 vDir;
void main() {
  #include <logdepthbuf_fragment>
  vec3 g = toGalactic * normalize(vDir);
  float l = atan(g.y, g.x), b = asin(clamp(g.z, -1.0, 1.0));
  vec3 c = texture2D(map, vec2(0.5 - l / (2.0 * PI), 0.5 + b / PI)).rgb;
  gl_FragColor = vec4(c, opacity);
  #include <colorspace_fragment>
}`,
      uniforms: { map: bindTexture({ value: map }, 'cmb.jpg'), toGalactic: { value: new THREE.Matrix3().set(...(GAL_TO_ICRS as [number, number, number, number, number, number, number, number, number])).transpose() }, opacity: { value: 0.5 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    const obj = new THREE.Mesh(new THREE.SphereGeometry((OBSERVABLE_RADIUS_GPC * GPC_KM) / MPC_KM, 96, 48), mat);
    obj.frustumCulled = false;
    obj.renderOrder = -1;
    return obj;
  }, []);
  // Everything here is unbound to the Milky Way, so its distance scales with the expansion.
  const ref = useGalacticGroup(MPC_KM, () => tier >= 5 && (layers.galaxyMap || layers.horizon), () => {
    // The map starts about 7 Mpc out; inside the Milky Way tier it would only be a scatter of unrelated dots.
    if (points) points.visible = layers.galaxyMap && tier >= 6;
    shell.visible = layers.horizon && tier >= 6;
    // From far inside, the background would wash out the whole sky, so it fades in as the camera backs away.
    cmb.visible = shell.visible && engine.cam.dist > 150 * MPC_KM;
    (cmb.material as THREE.ShaderMaterial).uniforms.opacity.value = 0.55 * smooth(150 * MPC_KM, 1500 * MPC_KM, engine.cam.dist);
    return engine.system.expansion;
  });
  return <group ref={ref}><primitive object={cmb} />{points && <primitive object={points} />}<primitive object={shell} /></group>;
}

// ---------- Roman's targets in depth ----------

const textures = new THREE.TextureLoader();
/** The released picture as a flat card at the target's distance, sized and turned as Roman saw it. */
function TargetCard({ im }: { im: SkyImage }) {
  const on = useApp((s) => s.layers.targets3d);
  const tier = useApp((s) => s.tier);
  // The picture is only seen from far outside the solar system, so it is not fetched until the view gets there.
  const [wanted, setWanted] = useState(false);
  useEffect(() => { if (tier >= 4) setWanted(true); }, [tier]);
  const mesh = useMemo(() => {
    if (!wanted || !im.wcs || !im.distanceKm || !im.m.preview) return null;
    const [w, h] = im.m.wcs!.referenceDimension, d = im.distanceKm, c = im.dir;
    const corner = (x: number, y: number): Vec3 => {
      const v = im.wcs!.pixelToVec(x, y), k = v[0] * c[0] + v[1] * c[1] + v[2] * c[2];
      return [(v[0] / k - c[0]) * d, (v[1] / k - c[1]) * d, (v[2] / k - c[2]) * d];
    };
    const p = [corner(0, 0), corner(w, 0), corner(w, h), corner(0, h)];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p.flat(), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
    g.setIndex([0, 3, 1, 1, 3, 2]);
    const tex = textures.load(im.m.preview.file);
    tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }));
    m.frustumCulled = false;
    return m;
  }, [im, wanted]);
  useEffect(() => () => { mesh?.geometry.dispose(); (mesh?.material as THREE.MeshBasicMaterial | undefined)?.map?.dispose(); }, [mesh]);
  if (!mesh) return null;
  return <Anchored id={`target:${im.id}`} visible={on && tier >= 4}><primitive object={mesh} /></Anchored>;
}

export function Galaxy() {
  const images = useImages((s) => s.images);
  // Full-size pictures of the Galaxy, its neighbors and the microwave background wait until the view is far enough out to show them.
  const tier = useApp((s) => s.tier);
  // Asked for every frame they are wanted: a full-size picture nobody asks for is let go after a while (see sharpen).
  useFrame(() => {
    if (tier >= 4) { sharpen('milkyway_top.jpg'); for (const c of GALAXY_CARDS) sharpen(c.file); }
    if (tier >= 6) sharpen('cmb.jpg');
  });
  return (
    <>
      <MilkyWayModel />
      <LocalGroup />
      <GalaxyMap />
      {images.map((im) => <TargetCard key={im.id} im={im} />)}
    </>
  );
}
