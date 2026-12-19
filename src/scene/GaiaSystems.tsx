import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { KPC_KM, PC_KM } from '../core/constants';
import { engine, motionTime, relToCamera } from '../engine';
import { everySystem, loadSystems, systemAt, systemLabels, useWobble } from '../gaia/systems';
import { starYears } from '../sky/starMotion';
import { useApp } from '../state/store';

const VERT = /* glsl */ `
uniform float pixelRatio;
uniform float maxDistance;
attribute vec3 tint;
varying vec3 vTint;
void main() {
  vTint = tint;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = length(mv.xyz);
  if (d > maxDistance) mv.xyz *= maxDistance / d;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = 26.0 * pixelRatio;
}`;
const FRAG = /* glsl */ `
varying vec3 vTint;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float ring = smoothstep(0.7, 0.78, r) * (1.0 - smoothstep(0.9, 1.0, r));
  float dot = 1.0 - smoothstep(0.1, 0.2, r);
  float a = max(ring, dot);
  if (a < 0.02) discard;
  gl_FragColor = vec4(vTint, a);
}`;

/**
 * Markers for the stars with a fitted orbit about an unseen companion: the known systems in pink
 * and any candidates from the optional file in yellow. The known ones lie several times farther
 * than the 100 parsec sample, so all are drawn on their own: a ring in the scene and a named label
 * on the page that opens the wobble view. A candidate with no usable distance has no place in
 * space and gets no marker; it still shows on the all-sky map.
 */
export function GaiaSystems() {
  const on = useApp((s) => s.layers.gaiaStars);
  const file = useWobble((s) => s.file);
  const candidates = useWobble((s) => s.candidates);
  const all = useMemo(() => everySystem({ file, candidates }).filter((s) => s.position), [file, candidates]);
  const dpr = useThree((s) => s.viewport.dpr);
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const group = useRef<THREE.Group>(null);
  useEffect(() => { if (on) void loadSystems(); }, [on]);

  const points = useMemo(() => {
    const n = all.length;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(Math.max(n, 1) * 3), 3));
    const tint = new Float32Array(Math.max(n, 1) * 3);
    all.forEach((s, i) => tint.set(s.kind === 'candidate' ? [1.0, 0.82, 0.4] : [1.0, 0.56, 0.85], i * 3));
    g.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
    g.setDrawRange(0, n);
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { pixelRatio: { value: 1 }, maxDistance: { value: 4.05e8 } }, transparent: true, depthTest: false, depthWrite: false });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false; p.renderOrder = 6;
    return p;
  }, [all]);
  const v = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const p = relToCamera('ssb'), fromSunKm = Math.hypot(p[0], p[1], p[2]);
    const far = fromSunKm > 10 * KPC_KM;
    g.visible = on && !!file && !far && engine.view.surveyFade < 0.5;
    if (!g.visible || !file) {
      for (const el of systemLabels.values()) el.style.display = 'none';
      return;
    }
    const s = engine.s, years = starYears(motionTime('stars'));
    g.position.set(p[0] * s, p[1] * s, p[2] * s);
    g.scale.setScalar(s * PC_KM);
    g.updateMatrixWorld();
    (points.material as THREE.ShaderMaterial).uniforms.pixelRatio.value = dpr;
    const attr = points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const rect = gl.domElement.getBoundingClientRect();
    all.forEach((sys, i) => {
      const q = systemAt(sys, years)!;
      attr.setXYZ(i, q[0], q[1], q[2]);
      const el = systemLabels.get(sys.id);
      if (!el) return;
      // Only the direction matters for where the label goes, so the far-plane clamp in the shader needs no twin here.
      v.set(q[0], q[1], q[2]).applyMatrix4(g.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      if (v.z >= 0) { el.style.display = 'none'; return; }
      v.normalize().applyMatrix4(camera.projectionMatrix);
      if (Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { el.style.display = 'none'; return; }
      el.style.display = '';
      el.style.transform = `translate(${(rect.left + ((v.x + 1) / 2) * rect.width + 16).toFixed(1)}px, ${(rect.top + ((1 - v.y) / 2) * rect.height - 9).toFixed(1)}px)`;
    });
    attr.needsUpdate = true;
  });

  return <group ref={group} visible={false}><primitive object={points} /></group>;
}
