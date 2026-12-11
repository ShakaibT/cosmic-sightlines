import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { PC_KM } from '../core/constants';
import { engine, relToCamera } from '../engine';
import { useHosts } from '../sky/hosts';
import { useApp } from '../state/store';

const VERT = /* glsl */ `
attribute float planets;
uniform float pixelRatio;
varying float vPlanets;
void main() {
  vPlanets = planets;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // A star with more known planets gets a slightly larger ring.
  gl_PointSize = (9.0 + min(planets, 8.0)) * pixelRatio;
}`;
const FRAG = /* glsl */ `
uniform float fade;
varying float vPlanets;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float ring = smoothstep(0.62, 0.74, r) * (1.0 - smoothstep(0.88, 1.0, r));
  if (ring < 0.02) discard;
  gl_FragColor = vec4(0.42, 1.0, 0.68, ring * fade * 0.85);
}`;

/**
 * A ring on every star known to have planets, at the star's own place in space. It marks the star only:
 * the planets themselves are far too close to their stars to show at this scale and are not drawn.
 */
export function PlanetHosts() {
  const on = useApp((s) => s.layers.planetHosts);
  const tier = useApp((s) => s.tier);
  const hosts = useHosts((s) => s.hosts);
  const dpr = useThree((s) => s.viewport.dpr);
  const ref = useRef<THREE.Points>(null);
  const geom = useMemo(() => {
    if (!hosts.length) return null;
    const pos = new Float32Array(hosts.length * 3), n = new Float32Array(hosts.length);
    hosts.forEach((h, i) => { pos[i * 3] = h[1]; pos[i * 3 + 1] = h[2]; pos[i * 3 + 2] = h[3]; n[i] = h[4]; });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('planets', new THREE.BufferAttribute(n, 1));
    return g;
  }, [hosts]);
  const mat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { pixelRatio: { value: 1 }, fade: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false }), []);
  useFrame(() => {
    const p = ref.current;
    if (!p) return;
    p.visible = on && tier === 4;
    if (!p.visible) return;
    const c = relToCamera('ssb'), s = engine.s;
    p.position.set(c[0] * s, c[1] * s, c[2] * s);
    p.scale.setScalar(s * PC_KM);
    mat.uniforms.pixelRatio.value = dpr;
  });
  if (!geom) return null;
  return <points ref={ref} geometry={geom} material={mat} frustumCulled={false} renderOrder={5} />;
}
