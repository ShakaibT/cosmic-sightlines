import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { KPC_KM, PC_KM } from '../core/constants';
import { engine, motionTime, relToCamera } from '../engine';
import { GAIA_FLAG, gaiaAt, gaiaColor, pickGaia } from '../gaia/catalog';
import { loadGaia, useGaia } from '../gaia/data';
import { guessing } from '../game/game';
import { useMeasure } from '../sky/identify';
import { starYears } from '../sky/starMotion';
import { useApp } from '../state/store';

/** How near the pointer must be to a star to pick it, in pixels. */
const PICK_PX = 9;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Gaia DR4 stars at their 3D positions (parsecs). Brightness and size come from the absolute
 * magnitude and the distance to the camera, as for the base star catalog, but every star keeps a
 * faint floor so the whole sample can be seen at once: nearly all of it is red dwarfs far too dim
 * for the eye. Stars the base catalog already draws are left out while that layer is on.
 */
const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 color;
attribute vec3 velocity; // parsecs per year
attribute vec2 info; // absolute G magnitude, 1 when the base star catalog has the star too
uniform float years; // from J2000, on the stars' clock
uniform float pcPerUnit;
uniform float maxDistance;
uniform float pixelRatio;
uniform float fade;
uniform float floorAlpha;
uniform float hideBright;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec3 moved = position + velocity * years;
  vec4 mv = modelViewMatrix * vec4(moved, 1.0);
  float d = length(mv.xyz);
  float m = info.x + 5.0 * log(max(d * pcPerUnit, 1.0e-6) / 10.0) / log(10.0);
  if (d > maxDistance) mv.xyz *= maxDistance / d;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
  float b = 6.5 - m;
  gl_PointSize = clamp(1.3 + b * 0.8, 1.6, 11.0) * pixelRatio;
  vAlpha = max(floorAlpha, clamp(0.22 + b * 0.16, 0.0, 1.0)) * fade;
  if (info.y * hideBright > 0.5 || vAlpha <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vColor = color;
}`;
const FRAG = /* glsl */ `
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
const RING_VERT = /* glsl */ `
uniform float pixelRatio;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = 22.0 * pixelRatio;
}`;
const RING_FRAG = /* glsl */ `
uniform vec3 tint;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float ring = smoothstep(0.66, 0.76, r) * (1.0 - smoothstep(0.9, 1.0, r));
  if (ring < 0.02) discard;
  gl_FragColor = vec4(tint, ring * 0.95);
}`;

export function GaiaStars() {
  const on = useApp((s) => s.layers.gaiaStars);
  const table = useGaia((s) => s.table);
  const dpr = useThree((s) => s.viewport.dpr);
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const group = useRef<THREE.Group>(null);
  // The 12 MB file is fetched only once someone asks to see the layer.
  useEffect(() => { if (on) void loadGaia(); }, [on]);

  const geom = useMemo(() => {
    if (!table) return null;
    const n = table.n, col = new Float32Array(n * 3), info = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const c = gaiaColor(table.bpRp[i]);
      // sRGB to linear, for additive blending.
      for (let k = 0; k < 3; k++) col[i * 3 + k] = Math.pow(c[k], 2.2);
      info[i * 2] = table.absG[i];
      info[i * 2 + 1] = table.flags[i] & GAIA_FLAG.bright ? 1 : 0;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(table.pos, 3));
    g.setAttribute('velocity', new THREE.BufferAttribute(table.vel, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('info', new THREE.BufferAttribute(info, 2));
    return g;
  }, [table]);
  const mat = useMemo(
    () => new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { pcPerUnit: { value: 1 }, maxDistance: { value: 4.05e8 }, pixelRatio: { value: 1 }, fade: { value: 1 }, years: { value: 0 }, floorAlpha: { value: 0.2 }, hideBright: { value: 0 } },
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }),
    [],
  );
  // Rings on the star under the pointer and on the chosen star: two points, moved each frame.
  const rings = useMemo(() => {
    const make = (tint: string) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
      const m = new THREE.ShaderMaterial({ vertexShader: RING_VERT, fragmentShader: RING_FRAG, uniforms: { pixelRatio: { value: 1 }, tint: { value: new THREE.Color(tint) } }, transparent: true, depthTest: false, depthWrite: false });
      const p = new THREE.Points(g, m);
      p.frustumCulled = false; p.renderOrder = 6; p.visible = false;
      return p;
    };
    return { hover: make('#9fd0ff'), selected: make('#ffd166') };
  }, []);

  // The pointer: where it is, whether it has moved since the last look, and whether a press is still a click.
  const pointer = useRef({ x: 0, y: 0, inside: false, moved: false, years: NaN });
  useEffect(() => {
    const el = gl.domElement;
    let press = { x: 0, y: 0, t: 0, alone: false }, downCount = 0;
    const busy = () => useMeasure.getState().on || guessing();
    const move = (e: PointerEvent) => {
      // While a button is held the view is being dragged; the star under the pointer is not the point.
      pointer.current = { ...pointer.current, x: e.clientX, y: e.clientY, inside: e.pointerType === 'mouse' && e.buttons === 0, moved: true };
    };
    const leave = () => { pointer.current.inside = false; pointer.current.moved = true; };
    const down = (e: PointerEvent) => { press = { x: e.clientX, y: e.clientY, t: e.timeStamp, alone: downCount === 0 }; downCount++; };
    const up = (e: PointerEvent) => {
      downCount = Math.max(0, downCount - 1);
      const app = useApp.getState(), t = useGaia.getState().table;
      if (e.type !== 'pointerup' || !app.layers.gaiaStars || !t || busy() || !press.alone || !group.current?.visible) return;
      // A press that lifts where it landed is a click; anything else was a drag.
      if (e.timeStamp - press.t > 600 || Math.hypot(e.clientX - press.x, e.clientY - press.y) > (e.pointerType === 'mouse' ? 5 : 12)) return;
      const i = pickAt(e.clientX, e.clientY, e.pointerType === 'mouse' ? PICK_PX : PICK_PX * 2);
      useGaia.setState({ selected: i >= 0 ? i : null });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl]);

  const mvp = useMemo(() => new THREE.Matrix4(), []);
  /** The star drawn nearest a place on the page, or -1. Uses the matrices of the frame last drawn. */
  const pickAt = (clientX: number, clientY: number, maxPx: number): number => {
    const t = useGaia.getState().table, g = group.current;
    if (!t || !g) return -1;
    const r = gl.domElement.getBoundingClientRect();
    mvp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(g.matrixWorld);
    const skip = useApp.getState().layers.stars ? GAIA_FLAG.bright : 0;
    return pickGaia(t, mat.uniforms.years.value, mvp.elements, ((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1, r.width / 2, r.height / 2, maxPx, skip);
  };

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const p = relToCamera('ssb'), fromSunKm = Math.hypot(p[0], p[1], p[2]);
    // The sample is a ball 100 pc across the Sun; from across the Galaxy it is a dot, so it fades out like the base stars.
    const fade = (1 - smooth(2 * KPC_KM, 10 * KPC_KM, fromSunKm)) * (1 - 0.85 * engine.view.surveyFade);
    g.visible = on && !!table && fade > 0.001;
    const state = useGaia.getState();
    if (!g.visible || !table) {
      rings.hover.visible = rings.selected.visible = false;
      if (state.hover) useGaia.setState({ hover: null });
      return;
    }
    const s = engine.s, years = starYears(motionTime('stars'));
    g.position.set(p[0] * s, p[1] * s, p[2] * s);
    g.scale.setScalar(s * PC_KM);
    mat.uniforms.pcPerUnit.value = 1 / (s * PC_KM);
    mat.uniforms.pixelRatio.value = dpr;
    mat.uniforms.fade.value = fade;
    mat.uniforms.years.value = years;
    mat.uniforms.hideBright.value = useApp.getState().layers.stars ? 1 : 0;
    // Looking out from inside the sample every star is in view at once, so the faint floor is lower there.
    mat.uniforms.floorAlpha.value = engine.cam.mode === 'look' ? 0.1 : 0.2;

    // The star under the pointer, looked for only when the pointer or the stars have moved.
    const ptr = pointer.current;
    if (ptr.moved || (ptr.inside && ptr.years !== years)) {
      ptr.moved = false; ptr.years = years;
      g.updateMatrixWorld();
      const i = ptr.inside && !useMeasure.getState().on && !guessing() ? pickAt(ptr.x, ptr.y, PICK_PX) : -1;
      if (i < 0) { if (state.hover) useGaia.setState({ hover: null }); }
      else if (!state.hover || state.hover.index !== i || state.hover.x !== ptr.x || state.hover.y !== ptr.y) useGaia.setState({ hover: { index: i, x: ptr.x, y: ptr.y } });
    }
    const place = (ring: THREE.Points, index: number | null) => {
      ring.visible = index !== null && index < table.n;
      if (!ring.visible) return;
      const q = gaiaAt(table, index!, years);
      (ring.geometry.getAttribute('position') as THREE.BufferAttribute).setXYZ(0, q[0], q[1], q[2]).needsUpdate = true;
      (ring.material as THREE.ShaderMaterial).uniforms.pixelRatio.value = dpr;
    };
    const hovered = useGaia.getState().hover?.index ?? null;
    place(rings.hover, hovered === state.selected ? null : hovered);
    place(rings.selected, state.selected);
  });

  return (
    <group ref={group} visible={false}>
      {geom && <points geometry={geom} material={mat} frustumCulled={false} />}
      <primitive object={rings.hover} />
      <primitive object={rings.selected} />
    </group>
  );
}
