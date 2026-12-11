/**
 * Night-sky mode: the ground. Everything below the observer's horizon is covered by a dark bowl with a
 * line along its rim, so the view reads as standing on Earth. The real Earth is not drawn in this mode.
 *
 * Simplified: the horizon is the flat one of a smooth Earth; hills, buildings and trees are not drawn.
 */
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { engine } from '../engine';

export function NightGround() {
  const group = useRef<THREE.Group>(null);
  const parts = useMemo(() => {
    const flat = { depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false };
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x05070a, side: THREE.BackSide, ...flat }));
    bowl.renderOrder = 900;
    const ring: number[] = [];
    for (let i = 0; i <= 360; i++) ring.push(Math.cos((i * Math.PI) / 180), 0, Math.sin((i * Math.PI) / 180));
    const rim = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(ring, 3)), new THREE.LineBasicMaterial({ color: 0x5b7a99, opacity: 0.8, ...flat }));
    rim.renderOrder = 901;
    // A tick at every ten degrees of bearing, longer at the eight compass points.
    const ticks: number[] = [];
    for (let d = 0; d < 360; d += 10) {
      const c = Math.sin((d * Math.PI) / 180), s = -Math.cos((d * Math.PI) / 180), h = d % 45 === 0 ? 0.035 : 0.012;
      ticks.push(c, 0, s, c, h, s);
    }
    const marks = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(ticks, 3)), new THREE.LineBasicMaterial({ color: 0x5b7a99, opacity: 0.8, ...flat }));
    marks.renderOrder = 901;
    for (const o of [bowl, rim, marks]) o.frustumCulled = false;
    return [bowl, rim, marks];
  }, []);
  const m = useMemo(() => new THREE.Matrix4(), []);
  useFrame(() => {
    const g = group.current, f = engine.night.frame;
    if (!g) return;
    g.visible = engine.night.on && !!f;
    if (!g.visible || !f) return;
    // The bowl's own axes: x east, y up, z south.
    m.set(f.east[0], f.up[0], -f.north[0], 0, f.east[1], f.up[1], -f.north[1], 0, f.east[2], f.up[2], -f.north[2], 0, 0, 0, 0, 1);
    g.matrix.copy(m);
    g.matrixWorldNeedsUpdate = true;
  });
  return <group ref={group} matrixAutoUpdate={false} visible={false}>{parts.map((o, i) => <primitive key={i} object={o} />)}</group>;
}
