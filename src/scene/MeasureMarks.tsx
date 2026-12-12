/** The ruler's line on the sky: the shortest arc between its two ends. */
import { useMemo } from 'react';
import * as THREE from 'three';
import { useMeasure } from '../sky/identify';
import { arcPoints } from '../sky/measure';

const R = 4.0e8;

export function MeasureMarks() {
  const on = useMeasure((s) => s.on), a = useMeasure((s) => s.a), b = useMeasure((s) => s.b);
  const line = useMemo(() => {
    if (!on || !a || !b) return null;
    const pts = arcPoints(a, b, 96).flatMap((p) => [p[0] * R, p[1] * R, p[2] * R]);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
    const l = new THREE.Line(geom, new THREE.LineBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.95, depthTest: false, depthWrite: false }));
    l.frustumCulled = false;
    l.renderOrder = 50;
    return l;
  }, [on, a, b]);
  return line ? <primitive object={line} /> : null;
}
