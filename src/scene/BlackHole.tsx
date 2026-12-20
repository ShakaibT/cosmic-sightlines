/**
 * A black hole close up. The bending of the sky is done in the sky's own shaders (lens.ts); this file
 * draws what stands at the hole: a black disk the size of its shadow (so nothing behind shows through),
 * the stars that circle Sagittarius A* and their orbits, our planets' orbits at the same scale, and the
 * Event Horizon Telescope's picture at its true size with the measured ring.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AU_KM } from '../core/constants';
import { engine, motionTime, relToCamera } from '../engine';
import { HOLES, SGRA, skyAxes, starFromHoleKm, starOrbitAu, STARS, starsReachAu, uasToKm, type BlackHole } from '../sky/blackholes';
import { useHole } from '../sky/holeVisit';
import { SOLAR_PLANETS } from '../sky/systems';
import { useApp } from '../state/store';
import { lens, syncLens } from './lens';

const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float size;
attribute vec3 color;
uniform float pixelRatio;
varying vec3 vColor;
void main() {
  vColor = color;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
  gl_PointSize = size * pixelRatio;
}`;
const FRAG = /* glsl */ `
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
void main() {
  #include <logdepthbuf_fragment>
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  gl_FragColor = vec4(vColor, 1.0 - smoothstep(0.55, 1.0, r));
}`;

/** The picture, added to what is behind it (its black is clear), fading out toward its square edge so no frame shows. */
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
varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  vec3 c = max(texture2D(map, vUv).rgb - 0.06, 0.0) / 0.94;
  float r = length((vUv - 0.5) * 2.0);
  gl_FragColor = vec4(c * 0.9 * smoothstep(1.0, 0.72, r), 1.0);
  #include <colorspace_fragment>
}`;

/** Hot young stars are blue-white, the cool giants orange; a star not yet classed is drawn pale. */
export const STAR_COLOR = { e: '#b9d2ff', l: '#ffc591', '': '#e6e6e6' } as const;

const loop = (pts: number[], color: string, opacity: number): THREE.LineLoop => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
  const l = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  l.frustumCulled = false;
  return l;
};
const dispose = (o: THREE.Object3D) => {
  const m = o as THREE.Mesh;
  m.geometry?.dispose();
  const mat = m.material as THREE.Material & { map?: THREE.Texture | null; uniforms?: Record<string, { value: unknown }> };
  mat?.map?.dispose();
  (mat?.uniforms?.map?.value as THREE.Texture | undefined)?.dispose();
  mat?.dispose();
};

/** A circle of radius `au` in the plane of our sky at the hole (group units are au, ICRS axes). */
function skyCircle(h: BlackHole, au: number, color: string, opacity: number): THREE.LineLoop {
  const { east, north } = skyAxes(h), pts: number[] = [];
  for (let k = 0; k < 256; k++) {
    const a = (k / 256) * 2 * Math.PI, c = Math.cos(a) * au, s = Math.sin(a) * au;
    pts.push(east[0] * c + north[0] * s, east[1] * c + north[1] * s, east[2] * c + north[2] * s);
  }
  return loop(pts, color, opacity);
}

/** The stars of Sagittarius A*: dots moved along their published orbits on the stars' clock, and the orbits as lines. */
function SStars() {
  const dpr = useThree((s) => s.viewport.dpr);
  const showOrbits = useHole((s) => s.orbits);
  const group = useRef<THREE.Group>(null);
  const built = useMemo(() => {
    const n = STARS.length, g = new THREE.BufferGeometry(), size = new Float32Array(n), col = new Float32Array(n * 3);
    const lines = STARS.map((s, i) => {
      const c = new THREE.Color(STAR_COLOR[s[8]]);
      col.set([c.r, c.g, c.b], i * 3);
      // Brighter stars (smaller K magnitude) get bigger dots: 4 to 11 pixels.
      size[i] = Math.max(4, Math.min(11, 4 + (17.5 - s[9]) * 1.6));
      return loop(starOrbitAu(s, 360).flat(), STAR_COLOR[s[8]], s[0] === 'S2' ? 0.85 : 0.28);
    });
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('size', new THREE.BufferAttribute(size, 1));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { pixelRatio: { value: 1 } }, transparent: true, depthWrite: false });
    const dots = new THREE.Points(g, mat);
    dots.frustumCulled = false;
    return { dots, mat, lines, reachKm: starsReachAu() * AU_KM };
  }, []);
  useEffect(() => () => { dispose(built.dots); built.lines.forEach(dispose); }, [built]);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    syncLens();
    // From far off the whole cluster is one point; it is not drawn there.
    g.visible = lens.hole === SGRA && lens.near > 0 && lens.distanceKm < 400 * built.reachKm;
    if (!g.visible) return;
    const c = relToCamera(SGRA.id), s = engine.s;
    g.position.set(c[0] * s, c[1] * s, c[2] * s);
    g.scale.setScalar(s * AU_KM);
    built.mat.uniforms.pixelRatio.value = dpr;
    const pos = built.dots.geometry.getAttribute('position') as THREE.BufferAttribute, t = motionTime('stars');
    STARS.forEach((star, i) => { const p = starFromHoleKm(star, t); pos.setXYZ(i, p[0] / AU_KM, p[1] / AU_KM, p[2] / AU_KM); });
    pos.needsUpdate = true;
  });
  return (
    <group ref={group} visible={false}>
      {showOrbits && built.lines.map((l, i) => <primitive key={i} object={l} />)}
      <primitive object={built.dots} />
    </group>
  );
}

/** What is drawn at each hole: the shadow's disk, our planets' orbits for scale, the picture and the measured ring. */
function HoleMarks({ hole }: { hole: BlackHole }) {
  const compare = useHole((s) => s.compare);
  const picture = useHole((s) => s.picture);
  const group = useRef<THREE.Group>(null);
  const disk = useMemo(() => new THREE.Mesh(new THREE.CircleGeometry(1, 128), new THREE.MeshBasicMaterial({ color: '#000000' })), []);
  const rings = useMemo(() => SOLAR_PLANETS.map(([, au]) => skyCircle(hole, au, '#9aa3b5', 0.55)), [hole]);
  const measured = useMemo(() => {
    const au = (uas: number) => uasToKm(hole, uas) / AU_KM / 2;
    return [skyCircle(hole, au(hole.ringUas), '#ffd166', 0.95), skyCircle(hole, au(hole.ringUas - hole.ringErrUas), '#ffd166', 0.35), skyCircle(hole, au(hole.ringUas + hole.ringErrUas), '#ffd166', 0.35)];
  }, [hole]);
  // The picture is fetched only when it is first asked for.
  const card = useMemo(() => {
    if (!picture) return null;
    const map = new THREE.TextureLoader().load(`/textures/${hole.picture.file}`);
    map.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      vertexShader: PICTURE_VERT, fragmentShader: PICTURE_FRAG, uniforms: { map: { value: map } },
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    }));
    // As Earth sees it: north up and east to the left, so the picture's right-hand side points west.
    const { east, north, away } = skyAxes(hole);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-east[0], -east[1], -east[2]), new THREE.Vector3(...north), new THREE.Vector3(-away[0], -away[1], -away[2])));
    m.scale.setScalar(uasToKm(hole, hole.picture.ringWidths * hole.ringUas) / AU_KM);
    m.frustumCulled = false;
    m.renderOrder = 5;
    return m;
  }, [picture, hole]);
  useEffect(() => () => { if (card) dispose(card); }, [card]);
  useEffect(() => () => { dispose(disk); rings.forEach(dispose); measured.forEach(dispose); }, [disk, rings, measured]);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    syncLens();
    g.visible = lens.hole === hole && lens.near > 0;
    if (!g.visible) return;
    const c = relToCamera(hole.id), s = engine.s;
    g.position.set(c[0] * s, c[1] * s, c[2] * s);
    g.scale.setScalar(s * AU_KM);
    // The disk stands at the hole, faces the camera, and is as wide as the shadow looks from here.
    disk.scale.setScalar((lens.distanceKm * Math.tan(Math.min(lens.shadow, 1.5))) / AU_KM);
    disk.lookAt(0, 0, 0);
  });
  return (
    <group ref={group} visible={false}>
      <primitive object={disk} />
      {compare && rings.map((r, i) => <primitive key={i} object={r} />)}
      {picture && measured.map((r, i) => <primitive key={`m${i}`} object={r} />)}
      {card && <primitive object={card} />}
    </group>
  );
}

export function BlackHoles() {
  // Nothing is built until a hole is first in focus.
  const focus = useApp((s) => s.focus);
  const seen = useRef(false);
  if (HOLES.some((h) => h.id === focus)) seen.current = true;
  if (!seen.current) return null;
  return (
    <>
      {HOLES.map((h) => <HoleMarks key={h.id} hole={h} />)}
      <SStars />
    </>
  );
}
