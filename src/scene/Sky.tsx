import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { KPC_KM, PC_KM } from '../core/constants';
import { ICRS_TO_ECLIPTIC, ICRS_TO_GALACTIC, raDecToVec } from '../core/frames';
import { apply, DEG, transpose, type Mat3, type Vec3 } from '../core/vec';
import { engine, relToCamera } from '../engine';
import { useSky } from '../sky/data';
import { useApp } from '../state/store';
import { latLonSphere, lineObject, textureUniform, segmentsObject, sharpenLater } from './geometry';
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
 * NASA SVS Deep Star Maps 2020 Milky Way background (catalogue stars removed), ICRS plate carree.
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
        uniforms: { map: textureUniform('milkyway.jpg'), intensity: { value: 1 } },
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    [],
  );
  // The 12 MB panorama follows its small copy in the background once the page has settled, unless the visitor has asked their browser to save data.
  useEffect(() => { if (!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData) sharpenLater('milkyway.jpg'); }, []);
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    // The panorama is about 0.04 degrees per pixel; through a narrow field it is only blur, so it fades out.
    const fade = (1 - smooth(300 * PC_KM, 3 * KPC_KM, distanceFromSunKm())) * (engine.cam.mode === 'look' ? smooth(0.6, 6, engine.cam.fov) : 1);
    mat.uniforms.intensity.value = fade * 0.55;
    if (ref.current) ref.current.visible = on && fade > 0.001;
  });
  return <mesh ref={ref} geometry={geom} material={mat} scale={SKY_RADIUS} renderOrder={-10} frustumCulled={false} />;
}

/** HYG v4.4 stars at their catalogue 3D positions around the Sun. */
export function Stars() {
  const on = useApp((s) => s.layers.stars);
  const buffer = useSky((s) => s.starBuffer);
  const dpr = useThree((s) => s.viewport.dpr);
  const group = useRef<THREE.Group>(null);
  const geom = useMemo(() => {
    if (!buffer) return null;
    const n = buffer.byteLength / 24;
    const view = new DataView(buffer);
    const pos = new Float32Array(n * 3), mags = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const o = i * 24;
      pos[i * 3] = view.getFloat32(o, true); pos[i * 3 + 1] = view.getFloat32(o + 4, true); pos[i * 3 + 2] = view.getFloat32(o + 8, true);
      mags[i * 3] = view.getFloat32(o + 12, true); mags[i * 3 + 1] = view.getFloat32(o + 16, true); mags[i * 3 + 2] = view.getUint8(o + 23) & 1;
      // Stored as sRGB bytes; convert to linear for additive blending.
      for (let c = 0; c < 3; c++) col[i * 3 + c] = Math.pow(view.getUint8(o + 20 + c) / 255, 2.2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('mags', new THREE.BufferAttribute(mags, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }, [buffer]);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
        uniforms: { pcPerUnit: { value: 1 }, maxDistance: { value: SKY_RADIUS * 0.9 }, pixelRatio: { value: 1 }, fade: { value: 1 } },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [],
  );
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    // Catalogue stars are drawn as fixed-size dots; when looking out through a narrow field they would sit as blobs on top of the images.
    const fade = (1 - smooth(2 * KPC_KM, 10 * KPC_KM, distanceFromSunKm())) * (engine.cam.mode === 'look' ? smooth(0.3, 3, engine.cam.fov) : 1) * (1 - 0.85 * engine.view.surveyFade);
    g.visible = on && fade > 0.001;
    if (!g.visible) return;
    const p = relToCamera('ssb');
    const s = engine.s;
    g.position.set(p[0] * s, p[1] * s, p[2] * s);
    g.scale.setScalar(s * PC_KM);
    mat.uniforms.pcPerUnit.value = 1 / (s * PC_KM);
    mat.uniforms.pixelRatio.value = dpr;
    mat.uniforms.fade.value = fade;
  });
  if (!geom) return null;
  return (
    <group ref={group}>
      <points geometry={geom} material={mat} frustumCulled={false} />
    </group>
  );
}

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
  const figures = useMemo(() => {
    const pts: Vec3[] = [];
    for (const c of constellations)
      for (const line of c.lines)
        for (let i = 0; i + 1 < line.length; i++)
          pts.push(raDecToVec(line[i][0] * DEG, line[i][1] * DEG), raDecToVec(line[i + 1][0] * DEG, line[i + 1][1] * DEG));
    return pts.length ? segmentsObject(pts, '#8fb0d8', 0.45) : null;
  }, [constellations]);
  return (
    <group scale={SKY_RADIUS * 0.95}>
      <primitive object={objs.grid} visible={layers.grid} />
      <primitive object={objs.equator} visible={layers.equator} />
      <primitive object={objs.ecliptic} visible={layers.ecliptic} />
      <primitive object={objs.galactic} visible={layers.galactic} />
      {/* Figures are drawn as directions from the Sun, so they are only shown near it. */}
      {figures && <primitive object={figures} visible={layers.constellations && tier <= 3} />}
    </group>
  );
}
