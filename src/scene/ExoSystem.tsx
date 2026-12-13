/**
 * Another star's planetary system, close up: the star at its true size, each planet's orbit to scale,
 * the habitable zone, and (on request) our own planets' orbits at the same scale. The orbits are drawn
 * flat in one plane that contains the line to the Sun; see the notes in src/sky/systems.ts.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AU_KM, R_SUN_KM } from '../core/constants';
import { engine, relToCamera } from '../engine';
import { habitableZone, orbitAu, orbitPoint, planetAt, shapeOf, SOLAR_PLANETS, starColour, useSystems, zoneOf } from '../sky/systems';
import { EXO, openSystem } from '../sky/visit';
import { useHosts } from '../sky/hosts';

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
  gl_FragColor = vec4(vColor, 1.0 - smoothstep(0.7, 1.0, r));
}`;

const ZONE_COLOUR = { hot: '#ff9c7a', edge: '#d8e27a', inside: '#7dffa8', cold: '#8fc4ff' } as const;
/** The colour a planet and its orbit are drawn in: by where it sits against the habitable zone. */
export const planetColour = (zone: keyof typeof ZONE_COLOUR | null): string => (zone ? ZONE_COLOUR[zone] : '#c9d2e0');

const loop = (pts: number[], colour: string, opacity: number): THREE.LineLoop => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
  const l = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false }));
  l.frustumCulled = false;
  return l;
};

export function ExoSystem() {
  const name = useSystems((s) => s.open);
  const systems = useSystems((s) => s.systems);
  const compare = useSystems((s) => s.compare);
  const hosts = useHosts((s) => s.hosts);
  const dpr = useThree((s) => s.viewport.dpr);
  const group = useRef<THREE.Group>(null);

  const built = useMemo(() => {
    const o = openSystem();
    if (!o) return null;
    const [star, planets] = o.system, { side, toSun, up } = o.axes;
    // In the group's own frame x is `side`, y is `toSun` and z is `up`; the group is turned to match.
    const turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...side), new THREE.Vector3(...toSun), new THREE.Vector3(...up)));
    const hz = habitableZone(star), things: THREE.Object3D[] = [];
    if (hz) {
      const ring = (a: number, b: number, opacity: number) => {
        const m = new THREE.Mesh(new THREE.RingGeometry(a, b, 160), new THREE.MeshBasicMaterial({ color: '#39d98a', transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }));
        m.frustumCulled = false;
        return m;
      };
      things.push(ring(hz.innerWide, hz.outerWide, 0.07), ring(hz.inner, hz.outer, 0.13));
    }
    const colours: string[] = [];
    planets.forEach((p) => {
      const orbit = orbitAu(p, star);
      colours.push(planetColour(orbit ? zoneOf(orbit.au, hz) : null));
      if (!orbit) return;
      const { e, omega } = shapeOf(p), pts: number[] = [];
      for (let k = 0; k < 256; k++) { const [x, y] = orbitPoint(orbit.au, e, omega, (k / 256) * 2 * Math.PI); pts.push(x, y, 0); }
      things.push(loop(pts, colours[colours.length - 1], 0.75));
    });
    const ours = SOLAR_PLANETS.map(([, au]) => { const pts: number[] = []; for (let k = 0; k < 256; k++) pts.push(au * Math.cos((k / 256) * 2 * Math.PI), au * Math.sin((k / 256) * 2 * Math.PI), 0); return loop(pts, '#9aa3b5', 0.45); });
    // The planets are dots: at this scale their true discs are far smaller than a pixel.
    const n = planets.length, g = new THREE.BufferGeometry(), size = new Float32Array(n), col = new Float32Array(n * 3);
    planets.forEach((p, i) => {
      size[i] = 5 + 2.2 * Math.log2(1 + Math.min(p[6] ?? 1, 15));
      const c = new THREE.Color(colours[i]);
      col.set([c.r, c.g, c.b], i * 3);
    });
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('size', new THREE.BufferAttribute(size, 1));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { pixelRatio: { value: 1 } }, transparent: true, depthWrite: false });
    const dots = new THREE.Points(g, mat);
    dots.frustumCulled = false;
    // The star: its true size (the Sun's where the size is not listed), and a dot so it shows from far off.
    const colour = starColour(star[0]);
    const disc = new THREE.Mesh(new THREE.SphereGeometry(((star[1] ?? 1) * R_SUN_KM) / AU_KM, 48, 24), new THREE.MeshBasicMaterial({ color: colour }));
    const sg = new THREE.BufferGeometry(), sc = new THREE.Color(colour);
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    sg.setAttribute('size', new THREE.BufferAttribute(new Float32Array([14]), 1));
    sg.setAttribute('color', new THREE.BufferAttribute(new Float32Array([sc.r, sc.g, sc.b]), 3));
    const glow = new THREE.Points(sg, mat);
    glow.frustumCulled = false;
    return { o, turn, things, ours, dots, mat, disc, glow };
    // `hosts` and `systems` are what openSystem() reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, systems, hosts]);

  // Leaving a system, or opening another, gives its lines and dots back to the graphics card.
  useEffect(() => () => {
    if (!built) return;
    for (const o of [...built.things, ...built.ours, built.dots, built.disc, built.glow]) {
      const m = o as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }, [built]);

  useFrame(() => {
    const g = group.current;
    if (!g || !built) return;
    g.visible = engine.system.graph.has(EXO);
    if (!g.visible) return;
    const c = relToCamera(EXO), s = engine.s;
    g.position.set(c[0] * s, c[1] * s, c[2] * s);
    g.scale.setScalar(s * AU_KM);
    g.quaternion.copy(built.turn);
    built.mat.uniforms.pixelRatio.value = dpr;
    const pos = built.dots.geometry.getAttribute('position') as THREE.BufferAttribute;
    built.o.system[1].forEach((p, i) => {
      const at = planetAt(p, built.o.system[0], engine.tt);
      // A planet with no orbit size to draw is kept out of sight.
      pos.setXYZ(i, at ? at.xy[0] : 1e9, at ? at.xy[1] : 1e9, 0);
    });
    pos.needsUpdate = true;
  });

  if (!built) return null;
  return (
    <group ref={group}>
      {built.things.map((t, i) => <primitive key={i} object={t} />)}
      {compare && built.ours.map((t, i) => <primitive key={`ours${i}`} object={t} />)}
      <primitive object={built.disc} />
      <primitive object={built.glow} />
      <primitive object={built.dots} />
    </group>
  );
}
