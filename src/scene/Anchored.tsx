import { useFrame } from '@react-three/fiber';
import { useRef, type ReactNode } from 'react';
import type { Group } from 'three';
import { engine, MAX_RENDER_DISTANCE, relToCamera } from '../engine';

/**
 * Where a scene-graph node lands in render space this frame, and the km -> render-unit scale to
 * draw it with. Beyond MAX_RENDER_DISTANCE the object is pulled in along the line of sight and
 * shrunk by the same factor, which preserves its direction and angular size.
 */
export function placement(id: string): { x: number; y: number; z: number; scale: number; distance: number } {
  const p = relToCamera(id);
  let s = engine.s;
  let x = p[0] * s, y = p[1] * s, z = p[2] * s;
  let d = Math.hypot(x, y, z);
  if (d > MAX_RENDER_DISTANCE) {
    const f = MAX_RENDER_DISTANCE / d;
    x *= f; y *= f; z *= f; s *= f; d = MAX_RENDER_DISTANCE;
  }
  return { x, y, z, scale: s, distance: d };
}

/** Apparent radius in pixels of a sphere of `radiusKm` at node `id`. */
export function apparentRadiusPx(id: string, radiusKm: number): number {
  const p = relToCamera(id);
  const d = Math.hypot(p[0], p[1], p[2]);
  return d === 0 ? Infinity : (radiusKm / d) * (engine.view.heightPx / (2 * Math.tan(engine.view.fovRad / 2)));
}

/**
 * Places its children at a scene-graph node, camera-relative. Children are authored in km with ICRS
 * axes; this group converts to render units. The subtraction happens in float64 on the CPU and only
 * the small camera-relative result is handed to the GPU as float32.
 */
export function Anchored({ id, children, visible = true }: { id: string; children: ReactNode; visible?: boolean }) {
  const ref = useRef<Group>(null);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    g.visible = visible;
    if (!visible) return;
    const p = placement(id);
    g.position.set(p.x, p.y, p.z);
    g.scale.setScalar(p.scale);
  });
  return <group ref={ref}>{children}</group>;
}
