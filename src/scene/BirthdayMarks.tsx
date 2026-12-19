/** The light bubble of Your birthday sky: a sphere round the Sun as many light-years across as the visitor's age, twice. */
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LY_KM } from '../core/constants';
import { useBirthday } from '../sky/birthdaySky';
import { placement } from './Anchored';

export function BirthdayMarks() {
  const on = useBirthday((s) => s.open && s.bubble && s.age > 0);
  const ref = useRef<THREE.Group>(null);
  const shell = useMemo(() => {
    const obj = new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1, 3)), new THREE.LineBasicMaterial({ color: '#f1d9a7', transparent: true, opacity: 0.4, depthWrite: false }));
    obj.frustumCulled = false;
    return obj;
  }, []);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    g.visible = on;
    if (!on) return;
    const p = placement('sun');
    g.position.set(p.x, p.y, p.z);
    g.scale.setScalar(p.scale * useBirthday.getState().age * LY_KM);
  });
  return <group ref={ref} visible={false}><primitive object={shell} /></group>;
}
