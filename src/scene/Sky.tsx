import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { KPC_KM, PC_KM } from '../core/constants';
import { ICRS_TO_ECLIPTIC, ICRS_TO_GALACTIC, raDecToVec } from '../core/frames';
import { apply, DEG, transpose, type Mat3, type Vec3 } from '../core/vec';
import { engine, motionTime, relToCamera } from '../engine';
import { useSky } from '../sky/data';
import { matchStars, starDirAt, starYears } from '../sky/starMotion';
import { useApp } from '../state/store';
import { latLonSphere, lineObject, tiledSkyUniform, segmentsObject } from './geometry';
import { lens, lensUniforms, syncLens } from './lens';
import { SKY_FRAG, SKY_VERT, STAR_FRAG, STAR_VERT } from './shaders';

/** Render-space radius of everything drawn "at infinity" around the camera. */
const SKY_RADIUS = 4.5e8;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const distanceFromSunKm = () => {
  const p = relToCamera('ssb');
  return Math.hypot(p[0], p[1], p[2]);
};

/**
 * NASA SVS Deep Star Maps 2020 Milky Way background (catalog stars removed), ICRS plate carree.
 * It is the sky as seen from the Sun, so it fades out once the camera is far from the Sun.
 */
export function MilkyWay() {
  const on = useApp((s) => s.layers.milkyWay);
  const geom = useMemo(() => latLonSphere(96, 48, true), []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: { map: tiledSkyUniform('milkyway.jpg', () => ({ dir: [-engine.camDir[0], -engine.camDir[1], -engine.camDir[2]], fovDeg: engine.cam.fov, aspect: window.innerWidth / Math.max(1, window.innerHeight) })), intensity: { value: 1 }, ...lensUniforms },
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    [],
  );
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    // The panorama is about 0.04 degrees per pixel; through a narrow field it is only blur, so it fades out.
    syncLens();
    // Close to a black hole this panorama stands in for the sky there, which no one has mapped (see the badge in the panel).
    const fade = Math.max(lens.near, (1 - smooth(300 * PC_KM, 3 * KPC_KM, distanceFromSunKm())) * (engine.cam.mode === 'look' ? smooth(0.6, 6, engine.cam.fov) : 1));
    mat.uniforms.intensity.value = fade * 0.55;
    if (ref.current) ref.current.visible = on && fade > 0.001;
  });
  return <mesh ref={ref} geometry={geom} material={mat} scale={SKY_RADIUS} renderOrder={-10} frustumCulled={false} />;
}

/** Catalog stars (Gaia DR3 and HYG v4.4) at their 3D positions around the Sun, each moved along its own straight line to the date on the stars' clock. */
export function Stars() {
  const on = useApp((s) => s.layers.stars);
  const table = useSky((s) => s.stars);
  const dpr = useThree((s) => s.viewport.dpr);
  const group = useRef<THREE.Group>(null);
  const geom = useMemo(() => {
    if (!table) return null;
    const n = table.n, mags = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      mags[i * 3] = table.mag[i]; mags[i * 3 + 1] = table.abs[i]; mags[i * 3 + 2] = table.flags[i] & 1;
      // Stored as sRGB bytes; convert to linear for additive blending.
      for (let c = 0; c < 3; c++) col[i * 3 + c] = Math.pow(table.rgb[i * 3 + c] / 255, 2.2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(table.pos, 3));
    g.setAttribute('velocity', new THREE.BufferAttribute(table.vel, 3));
    g.setAttribute('mags', new THREE.BufferAttribute(mags, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }, [table]);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
        uniforms: { pcPerUnit: { value: 1 }, maxDistance: { value: SKY_RADIUS * 0.9 }, pixelRatio: { value: 1 }, fade: { value: 1 }, years: { value: 0 }, boost: { value: 0 }, ...lensUniforms },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [],
  );
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    // Catalog stars are drawn as fixed-size dots; when looking out through a narrow field they would sit as blobs on top of the images.
    syncLens();
    // Close to a black hole the stars are drawn as they stand in Earth's sky, round the camera: a stand-in for the unmapped sky there.
    const standIn = lens.near > 0;
    const fade = standIn ? lens.near : (1 - smooth(2 * KPC_KM, 10 * KPC_KM, distanceFromSunKm())) * (engine.cam.mode === 'look' ? smooth(0.3, 3, engine.cam.fov) : 1) * (1 - 0.85 * engine.view.surveyFade);
    g.visible = on && fade > 0.001;
    if (!g.visible) return;
    const p = standIn ? [0, 0, 0] : relToCamera('ssb');
    const s = engine.s;
    g.position.set(p[0] * s, p[1] * s, p[2] * s);
    g.scale.setScalar(s * PC_KM);
    mat.uniforms.pcPerUnit.value = 1 / (s * PC_KM);
    mat.uniforms.pixelRatio.value = dpr;
    mat.uniforms.fade.value = fade;
    mat.uniforms.years.value = starYears(motionTime('stars'));
    // Looking out through a narrower field is looking through a bigger telescope: fainter stars come into view, up to three magnitudes more.
    mat.uniforms.boost.value = engine.cam.mode === 'look' ? Math.max(0, Math.min(3, 2.5 * Math.log10(60 / engine.cam.fov))) : 0;
  });
  if (!geom) return null;
  return (
    <group ref={group}>
      <points geometry={geom} material={mat} frustumCulled={false} />
    </group>
  );
}

/** A line end is taken to be a star when one of the 9,000 brightest lies within a fifth of a degree of it. */
export const FIGURE_MATCH_RAD = 0.2 * DEG, FIGURE_STARS = 9000;

function greatCircle(toIcrs: Mat3 | null): Vec3[] {
  const pts: Vec3[] = [];
  for (let a = 0; a <= 360; a += 1) {
    const v: Vec3 = [Math.cos(a * DEG), Math.sin(a * DEG), 0];
    pts.push(toIcrs ? apply(toIcrs, v) : v);
  }
  return pts;
}

/** Celestial equator, ecliptic, galactic plane, RA/Dec grid and constellation figures, all at infinity. */
export function SkyLines() {
  const layers = useApp((s) => s.layers);
  const tier = useApp((s) => s.tier);
  const constellations = useSky((s) => s.constellations);
  const objs = useMemo(() => {
    const grid: Vec3[] = [];
    const seg = (a: Vec3, b: Vec3) => grid.push(a, b);
    for (let ra = 0; ra < 360; ra += 15)
      for (let dec = -88; dec < 88; dec += 2) seg(raDecToVec(ra * DEG, dec * DEG), raDecToVec(ra * DEG, (dec + 2) * DEG));
    for (let dec = -75; dec <= 75; dec += 15) {
      if (dec === 0) continue;
      for (let ra = 0; ra < 360; ra += 2) seg(raDecToVec(ra * DEG, dec * DEG), raDecToVec((ra + 2) * DEG, dec * DEG));
    }
    return {
      grid: segmentsObject(grid, '#5d7fb8', 0.22),
      equator: lineObject(greatCircle(null), '#58a6ff', 0.75),
      ecliptic: lineObject(greatCircle(transpose(ICRS_TO_ECLIPTIC)), '#ffd166', 0.75),
      galactic: lineObject(greatCircle(transpose(ICRS_TO_GALACTIC)), '#d58cff', 0.75),
    };
  }, []);
  const stars = useSky((s) => s.stars);
  const figures = useMemo(() => {
    const pts: Vec3[] = [];
    for (const c of constellations)
      for (const line of c.lines)
        for (let i = 0; i + 1 < line.length; i++)
          pts.push(raDecToVec(line[i][0] * DEG, line[i][1] * DEG), raDecToVec(line[i + 1][0] * DEG, line[i + 1][1] * DEG));
    if (!pts.length) return null;
    // Each end of a line is tied to the star it was drawn to, so the figure bends as its stars move.
    return { obj: segmentsObject(pts, '#8fb0d8', 0.45), base: pts, star: stars ? matchStars(stars, pts, FIGURE_MATCH_RAD, FIGURE_STARS) : null, years: 0 };
  }, [constellations, stars]);
  const root = useRef<THREE.Group>(null);
  useFrame(() => {
    // These lines are drawn straight; near a black hole, where the sky is bent, they would be wrong, so they are left out.
    if (root.current) root.current.visible = lens.near < 0.5;
    if (!figures || !figures.star || !stars || !figures.obj.visible) return;
    const years = starYears(motionTime('stars'));
    if (Math.abs(years - figures.years) < 0.5) return;
    figures.years = years;
    const attr = figures.obj.geometry.getAttribute('position') as THREE.BufferAttribute;
    figures.base.forEach((b, k) => {
      const d = figures.star![k] >= 0 ? starDirAt(stars, figures.star![k], years) : b;
      attr.setXYZ(k, d[0], d[1], d[2]);
    });
    attr.needsUpdate = true;
  });
  return (
    <group ref={root} scale={SKY_RADIUS * 0.95}>
      <primitive object={objs.grid} visible={layers.grid} />
      <primitive object={objs.equator} visible={layers.equator} />
      <primitive object={objs.ecliptic} visible={layers.ecliptic} />
      <primitive object={objs.galactic} visible={layers.galactic} />
      {/* Figures are drawn as directions from the Sun, so they are only shown near it. */}
      {figures && <primitive object={figures.obj} visible={layers.constellations && tier <= 3} />}
    </group>
  );
}
