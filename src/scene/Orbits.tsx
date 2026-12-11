import { useFrame } from '@react-three/fiber';
import { PlanetOrbitalPeriod, Body } from 'astronomy-engine';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AU_KM } from '../core/constants';
import { ICRS_TO_ECLIPTIC } from '../core/frames';
import { apply, DEG, sub, transpose, type Vec3 } from '../core/vec';
import { engine } from '../engine';
import { bodyPosition, type BodyKey } from '../ephem/bodies';
import { nearestSet, orbitPath } from '../ephem/kepler';
import { BODIES, BODY_BY_ID, MOON_PERIOD_DAYS, SMALL_BODIES } from '../ephem/system';
import { useApp } from '../state/store';
import { Anchored } from './Anchored';
import { segmentsObject } from './geometry';

const SAMPLES = 360;
/** Sidereal month in days (NASA NSSDC Moon Fact Sheet, revolution period). */
const SIDEREAL_MONTH_DAYS = 27.3217;

const PLANETS: [BodyKey, Body][] = [
  ['mercury', Body.Mercury], ['venus', Body.Venus], ['earth', Body.Earth], ['mars', Body.Mars],
  ['jupiter', Body.Jupiter], ['saturn', Body.Saturn], ['uranus', Body.Uranus], ['neptune', Body.Neptune],
];

/**
 * One revolution of a body's real path, centred on the current date and re-sampled as time moves.
 * It is the osculating track from the ephemeris, not a fitted ellipse, so it shows the true orbital plane.
 */
function OrbitLine({ id, center, periodDays, visible }: { id: BodyKey; center: 'sun' | 'earth'; periodDays: number; visible: boolean }) {
  const last = useRef(Number.NaN);
  const obj = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SAMPLES + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const line = new THREE.Line(geom, new THREE.LineBasicMaterial({ color: BODY_BY_ID.get(id)!.color, transparent: true, opacity: 0.45, depthWrite: false }));
    line.frustumCulled = false;
    return line;
  }, [id]);
  useFrame(() => {
    if (!visible) return;
    const tt = engine.tt;
    if (Math.abs(tt - last.current) < periodDays / 720) return;
    last.current = tt;
    const attr = obj.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i <= SAMPLES; i++) {
      const t = tt + (i / SAMPLES - 0.5) * periodDays;
      const p: Vec3 = center === 'sun' ? sub(bodyPosition(id, t).pos, bodyPosition('sun', t).pos) : bodyPosition(id, t).pos;
      attr.setXYZ(i, p[0], p[1], p[2]);
    }
    attr.needsUpdate = true;
  });
  return (
    <Anchored id={center} visible={visible}>
      <primitive object={obj} />
    </Anchored>
  );
}

const MOON_SAMPLES = 240;
/**
 * One trip of a moon round its planet, centred on the current date, from the same table or theory that
 * places the moon. Drawn only while that planet or one of its moons is in focus, so the solar system
 * view is not covered in small loops.
 */
function MoonOrbit({ id, parent, visible }: { id: string; parent: string; visible: boolean }) {
  const last = useRef(Number.NaN);
  const period = MOON_PERIOD_DAYS[id];
  const obj = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array((MOON_SAMPLES + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const line = new THREE.Line(geom, new THREE.LineBasicMaterial({ color: BODY_BY_ID.get(id)!.color, transparent: true, opacity: 0.4, depthWrite: false }));
    line.frustumCulled = false;
    return line;
  }, [id]);
  useFrame(() => {
    obj.visible = visible;
    if (!visible) return;
    const tt = engine.tt;
    if (Math.abs(tt - last.current) < period / 480) return;
    const attr = obj.geometry.getAttribute('position') as THREE.BufferAttribute;
    let n = 0;
    for (let i = 0; i <= MOON_SAMPLES; i++) {
      const p = engine.system.moonPosition(id, tt + (i / MOON_SAMPLES - 0.5) * period);
      if (p) attr.setXYZ(n++, p[0], p[1], p[2]);
    }
    // Near the ends of a moon's table part of the loop has no data and is left undrawn.
    obj.geometry.setDrawRange(0, n);
    attr.needsUpdate = true;
    if (n) last.current = tt;
  });
  return (
    <Anchored id={parent} visible={visible}>
      <primitive object={obj} />
    </Anchored>
  );
}

const PATH_SAMPLES = 720;
/** How far from the Sun the open path of an interstellar visitor, or the long loop of a comet, is drawn. */
const PATH_LIMIT_KM = 120 * AU_KM;
/**
 * The orbit of the comet or asteroid in focus: the ellipse (or open curve) of the element set in use.
 * It is that one two-body orbit, not the real path over many trips, which the planets keep reshaping.
 */
function SmallBodyOrbit({ id, visible }: { id: string; visible: boolean }) {
  const epoch = useRef(Number.NaN);
  const obj = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array((PATH_SAMPLES + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const line = new THREE.Line(geom, new THREE.LineBasicMaterial({ color: BODY_BY_ID.get(id)!.color, transparent: true, opacity: 0.55, depthWrite: false }));
    line.frustumCulled = false;
    return line;
  }, [id]);
  useFrame(() => {
    const orbit = engine.system.orbits[id];
    obj.visible = visible && !!orbit;
    if (!obj.visible) return;
    const set = nearestSet(orbit.sets, engine.tt);
    if (set[0] === epoch.current) return;
    epoch.current = set[0];
    const attr = obj.geometry.getAttribute('position') as THREE.BufferAttribute;
    orbitPath(set, PATH_SAMPLES, PATH_LIMIT_KM).forEach((p, i) => attr.setXYZ(i, p[0], p[1], p[2]));
    attr.needsUpdate = true;
  });
  return (
    <Anchored id="sun" visible={visible}>
      <primitive object={obj} />
    </Anchored>
  );
}

const MOONS = BODIES.filter((b) => b.id in MOON_PERIOD_DAYS);

/** Rings at 1, 5, 10, 20, 30 AU and spokes every 30 degrees of ecliptic longitude, in the ecliptic of J2000. */
function EclipticPlaneGrid({ visible }: { visible: boolean }) {
  const obj = useMemo(() => {
    const toIcrs = transpose(ICRS_TO_ECLIPTIC);
    const pts: Vec3[] = [];
    const at = (rAu: number, lonDeg: number) => apply(toIcrs, [rAu * AU_KM * Math.cos(lonDeg * DEG), rAu * AU_KM * Math.sin(lonDeg * DEG), 0]);
    for (const r of [1, 5, 10, 20, 30]) for (let a = 0; a < 360; a += 2) pts.push(at(r, a), at(r, a + 2));
    for (let a = 0; a < 360; a += 30) pts.push(at(0.4, a), at(30, a));
    return segmentsObject(pts, '#ffd166', 0.16);
  }, []);
  return (
    <Anchored id="sun" visible={visible}>
      <primitive object={obj} />
    </Anchored>
  );
}

export function Orbits() {
  const tier = useApp((s) => s.tier);
  const layers = useApp((s) => s.layers);
  const focus = useApp((s) => s.focus);
  // The planet whose family is in focus: the focused body itself, or the body the focused moon circles.
  const centre = BODY_BY_ID.get(focus)?.kind === 'moon' ? BODY_BY_ID.get(focus)!.parent : focus;
  return (
    <>
      {PLANETS.map(([id, body]) => (
        <OrbitLine key={id} id={id} center="sun" periodDays={PlanetOrbitalPeriod(body)} visible={layers.orbits && tier >= 2 && tier <= 3} />
      ))}
      <OrbitLine id="moon" center="earth" periodDays={SIDEREAL_MONTH_DAYS} visible={layers.orbits && tier <= 2} />
      {MOONS.map((m) => (
        <MoonOrbit key={m.id} id={m.id} parent={m.parent!} visible={layers.orbits && tier <= 3 && m.parent === centre} />
      ))}
      {SMALL_BODIES.map((b) => (
        <SmallBodyOrbit key={b.id} id={b.id} visible={layers.orbits && tier <= 3 && focus === b.id} />
      ))}
      <EclipticPlaneGrid visible={layers.eclipticPlane && tier === 3} />
    </>
  );
}
