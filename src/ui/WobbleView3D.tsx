import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { starOffset } from '../gaia/orbit';
import { driftAuPerYear, orbitOf, type WobbleSystem } from '../gaia/systems';

export interface WobbleView { enlarge: number; follow: boolean; from: number; to: number }

/**
 * The picture's axes: x to the right is west (so east is to the left, as on the sky seen from
 * here), y up is north, z toward the viewer is toward the Sun. Lengths are astronomical units,
 * or milliarcseconds on the sky when the distance is not known. The companion is placed only when
 * both masses are known; the drift only when the fit gives a proper motion and a parallax.
 */
function paths(sys: WobbleSystem, view: WobbleView) {
  const orbit = orbitOf(sys), p = sys.fit.parameters;
  const auPerMas = sys.fit.orbitAu ? sys.fit.orbitAu / p.a0.value : 1;
  const drift = (view.follow ? null : driftAuPerYear(sys)) ?? [0, 0, 0];
  // The companion keeps to the far side of the center of mass, nearer to it by the ratio of the masses.
  const ratio = sys.starMass && p.companion_mass ? sys.starMass.value / p.companion_mass.value : null;
  const mid = (view.from + view.to) / 2;
  const at = (t: number) => {
    const o = starOffset(orbit, t), yr = (t - mid) / 365.25, k = view.enlarge * auPerMas;
    const c = new THREE.Vector3(-drift[0] * yr, drift[1] * yr, -drift[2] * yr);
    const w = new THREE.Vector3(-o.east * k, o.north * k, -o.away * k);
    return { center: c, star: c.clone().add(w), companion: ratio === null ? null : c.clone().addScaledVector(w, -ratio) };
  };
  return { at, hasCompanion: ratio !== null };
}

function line(points: THREE.Vector3[], color: string, opacity: number, dashed = false) {
  const g = new THREE.BufferGeometry().setFromPoints(points);
  const m = dashed ? new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: 0.03, gapSize: 0.03 }) : new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  const l = new THREE.Line(g, m);
  if (dashed) l.computeLineDistances();
  return l;
}

function Bodies({ sys, view, clock, seen }: { sys: WobbleSystem; view: WobbleView; clock: MutableRefObject<number>; seen: [number, number] }) {
  const star = useRef<THREE.Mesh>(null), hole = useRef<THREE.Group>(null), cross = useRef<THREE.Group>(null);
  const built = useMemo(() => {
    const { at, hasCompanion } = paths(sys, view), n = 900;
    const all = Array.from({ length: n + 1 }, (_, i) => at(view.from + ((view.to - view.from) * i) / n));
    // Everything is drawn in units of the picture's own size, so the camera never needs to know the scale.
    // Sized by what the opening view shows, across the sky; the drift along the line of sight shows on turning the view.
    const size = Math.max(...all.flatMap((q) => [Math.hypot(q.star.x, q.star.y), q.companion ? Math.hypot(q.companion.x, q.companion.y) : 0]), 1e-9);
    const scaled = (v: THREE.Vector3) => v.clone().divideScalar(size);
    const inSeen = (i: number) => { const t = view.from + ((view.to - view.from) * i) / n; return t >= seen[0] && t <= seen[1]; };
    const objects = [
      line(all.map((q) => scaled(q.star)), '#ffd9a0', 0.3),
      line(all.filter((_, i) => inSeen(i)).map((q) => scaled(q.star)), '#ffd9a0', 1),
    ];
    if (hasCompanion) objects.push(line(all.map((q) => scaled(q.companion!)), '#ff8fd8', 0.75));
    if (!view.follow) objects.push(line(all.map((q) => scaled(q.center)), '#8fa3c8', 0.7, true));
    return { at, size, objects, hasCompanion };
  }, [sys, view, seen]);

  useFrame(({ camera }) => {
    const q = built.at(clock.current);
    star.current?.position.copy(q.star).divideScalar(built.size);
    if (hole.current && q.companion) { hole.current.position.copy(q.companion).divideScalar(built.size); hole.current.quaternion.copy(camera.quaternion); }
    cross.current?.position.copy(q.center).divideScalar(built.size);
  });

  return (
    <>
      {built.objects.map((o, i) => <primitive key={i} object={o} />)}
      <mesh ref={star}><sphereGeometry args={[0.035, 24, 16]} /><meshBasicMaterial color="#ffe2b0" /></mesh>
      {/* The companion gives no light: a black disk with a thin ring so it can be seen at all. */}
      <group ref={hole} visible={built.hasCompanion}>
        <mesh><circleGeometry args={[0.03, 32]} /><meshBasicMaterial color="#000000" /></mesh>
        <mesh><ringGeometry args={[0.03, 0.036, 48]} /><meshBasicMaterial color="#ff8fd8" /></mesh>
      </group>
      <group ref={cross}>
        <mesh><sphereGeometry args={[0.008, 8, 6]} /><meshBasicMaterial color="#8fa3c8" /></mesh>
      </group>
    </>
  );
}

/** The star and its unseen companion circling their center of mass, in three dimensions; drag to turn. */
export function WobbleView3D({ sys, view, clock, seen }: { sys: WobbleSystem; view: WobbleView; clock: MutableRefObject<number>; seen: [number, number] }) {
  return (
    <Canvas className="wobble-canvas" camera={{ position: [0, 0, 3.4], fov: 38, near: 0.05, far: 400 }} dpr={[1, 2]} gl={{ antialias: true }}>
      <color attach="background" args={['#05070c']} />
      <Bodies sys={sys} view={view} clock={clock} seen={seen} />
      <OrbitControls enablePan={false} minDistance={0.4} maxDistance={40} />
    </Canvas>
  );
}
