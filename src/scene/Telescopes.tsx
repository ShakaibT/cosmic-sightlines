/**
 * Spacecraft orbits, schematic models, and the sky overlays that show where a telescope may point.
 * Markers and labels come from the shared body list (Bodies.tsx, labels.tsx).
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { ICRS_TO_ECLIPTIC } from '../core/frames';
import { apply, cross, DEG, dot, normalize, scale, sub, transpose, type Mat3, type Vec3 } from '../core/vec';
import { engine, MAX_RENDER_DISTANCE } from '../engine';
import { BODY_BY_ID, sunEarthFrame, type BodyInfo } from '../ephem/system';
import { useApp } from '../state/store';
import { ensurePointing, facingAt, pointingAt, pointingLog, POINTING_CRAFT, targetFrame, ttToMjdUtc } from '../telescopes/history';
import { craftSunlight } from '../telescopes/sunlight';
import { earthBlockedRadiusDeg, JWST_FIELD_OF_REGARD, ROMAN_FIELD_OF_REGARD, type SunAngleLimits } from '../telescopes/pointing';
import { Anchored, apparentRadiusPx, placement } from './Anchored';
import { hasCraftModel, loadCraftModel, prepareEnvironment } from './craftModels';
import { lineObject, setRotation } from './geometry';
import { ZONE_FRAG, ZONE_VERT } from './shaders';

const ECLIPTIC_POLE: Vec3 = apply(transpose(ICRS_TO_ECLIPTIC), [0, 0, 1]);
const useShown = (id: string) => useApp((s) => !s.hidden[id]);

/**
 * Whole published trajectory of a craft near Sun-Earth L2, relative to Earth.
 * In the rotating frame (default) each point is expressed in axes that turn with the Sun-Earth
 * line, which is the frame in which a halo orbit closes on itself; the line then turns with the
 * frame. In the inertial frame the same path is a year-long spiral round Earth.
 */
function HaloTrail({ id, stepDays }: { id: string; stepDays: number }) {
  const version = useApp((s) => s.dataVersion);
  const tier = useApp((s) => s.tier);
  // At another star the Sun's sky, with its pictures, telescopes and pointing lines, is not the sky there.
  const away = useApp((s) => (s.focus === 'exo' || s.focus === 'lineup'));
  const layers = useApp((s) => s.layers);
  const only = useApp((s) => s.trailOnly);
  const shown = useShown(id) && (!only || only.includes(id));
  const rot = useRef<THREE.Group>(null);
  // Thousands of points, each needing the Sun-Earth frame at its own time: worked out a few milliseconds
  // at a time between frames, so the trail appears a moment after the scene and never holds up a frame.
  const [objs, setObjs] = useState<{ inertial: THREE.Line; rotating: THREE.Line } | null>(null);
  // `version` ticks whenever any data file arrives; the trail is rebuilt only when its own track does.
  const track = version >= 0 ? engine.system.tracks[id] : undefined;
  useEffect(() => {
    if (!track) { setObjs(null); return; }
    const color = BODY_BY_ID.get(id)!.color;
    const inertial: Vec3[] = [], rotating: Vec3[] = [];
    let t = track.start, timer = 0;
    const slice = () => {
      const until = performance.now() + 4;
      for (; t <= track.end && performance.now() < until; t += stepDays) {
        const p = track.positionAt(t)!;
        inertial.push(p);
        rotating.push(apply(transpose(sunEarthFrame(t)), p));
      }
      if (t <= track.end) timer = window.setTimeout(slice, 0);
      else setObjs({ inertial: lineObject(inertial, color, 0.4), rotating: lineObject(rotating, color, 0.55) });
    };
    timer = window.setTimeout(slice, 0);
    return () => window.clearTimeout(timer);
  }, [id, stepDays, track]);
  useFrame(() => {
    if (rot.current) setRotation(rot.current, sunEarthFrame(engine.tt));
  });
  if (!objs) return null;
  const visible = layers.trails && shown && tier <= 3 && !away;
  return (
    <Anchored id="earth" visible={visible}>
      <group ref={rot} matrixAutoUpdate={false} visible={layers.haloFrame}>
        <primitive object={objs.rotating} />
      </group>
      <primitive object={objs.inertial} visible={!layers.haloFrame} />
    </Anchored>
  );
}

const SAMPLES = 240;
/** One revolution of a closed orbit, centerd on the current time and re-sampled as time moves. */
function PeriodTrail({ id, periodDays, maxTier }: { id: string; periodDays: () => number | null; maxTier: number }) {
  const body = BODY_BY_ID.get(id)!;
  const tier = useApp((s) => s.tier);
  const on = useApp((s) => s.layers.trails);
  const available = useApp((s) => s.available[id]);
  const version = useApp((s) => s.dataVersion);
  const only = useApp((s) => s.trailOnly);
  const shown = useShown(id) && (!only || only.includes(id));
  const last = useRef(Number.NaN);
  const obj = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SAMPLES + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const line = new THREE.Line(geom, new THREE.LineBasicMaterial({ color: body.color, transparent: true, opacity: 0.55, depthWrite: false }));
    line.frustumCulled = false;
    return line;
  }, [body]);
  const visible = !!(on && shown && available && tier <= maxTier);
  useFrame(() => {
    const period = periodDays();
    if (!visible || !period) return;
    const tt = engine.tt;
    if (Math.abs(tt - last.current) < period / 720) return;
    last.current = tt;
    const attr = obj.geometry.getAttribute('position') as THREE.BufferAttribute;
    let n = 0;
    for (let i = 0; i <= SAMPLES; i++) {
      const p = engine.system.craftPosition(id, tt + (i / SAMPLES - 0.5) * period);
      if (p) attr.setXYZ(n++, p[0], p[1], p[2]);
    }
    obj.geometry.setDrawRange(0, n);
    attr.needsUpdate = true;
  });
  // `version` re-renders when data arrives so the first frame after loading draws the orbit.
  void version;
  return (
    <Anchored id={body.parent!} visible={visible}>
      <primitive object={obj} />
    </Anchored>
  );
}

// ---------- sketch models (shown until the real model has loaded) ----------

const M = 0.001; // meters to km
const std = (color: string, emissive = '#000000') => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.3, emissive, side: THREE.DoubleSide });
const GOLD = std('#c9a227'), SILVER = std('#c8ccd4'), DARK = std('#20242c'), PANEL = std('#16264f'), WHITE = std('#f2f2f2'), FOIL = std('#b9a0c8');
const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w * M, h * M, d * M), m);
  o.position.set(x * M, y * M, z * M);
  return o;
};
/** Cylinder along +z (the boresight). */
const tube = (r: number, len: number, m: THREE.Material, z = 0, open = false) => {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r * M, r * M, len * M, 32, 1, open), m);
  o.rotation.x = Math.PI / 2;
  o.position.z = z * M;
  return o;
};
const disk = (r: number, m: THREE.Material, sides = 48) => new THREE.Mesh(new THREE.CircleGeometry(r * M, sides), m);

/**
 * Model axes: +z is the boresight, +x faces the Sun. Dimensions in meters are the published overall
 * sizes; everything else about the shapes is a sketch.
 */
function buildModel(id: string): THREE.Group {
  const g = new THREE.Group();
  if (id === 'roman') {
    // 2.4 m telescope in a barrel with a Sun-side solar array and deployable aperture cover.
    g.add(tube(2.1, 7.5, SILVER, 1.5), tube(1.6, 0.2, DARK, 5.3), box(3.6, 4.2, 4.2, WHITE, 0, 0, -3.6));
    g.add(box(0.15, 7.2, 8.0, PANEL, 2.6, 0, 0.5), box(0.1, 4.6, 3.6, SILVER, 2.3, 0, 6.3));
  } else if (id === 'jwst') {
    // 6.5 m segmented mirror above a 21 m x 14 m kite-shaped sunshield whose normal faces the Sun.
    const shield = new THREE.Mesh(new THREE.CircleGeometry(1, 4), FOIL);
    shield.scale.set(10.6 * M, 7.1 * M, 1);
    shield.rotation.y = Math.PI / 2;
    const mirror = disk(3.25, GOLD, 6);
    mirror.position.set(-2.2 * M, 0, 1.5 * M);
    g.add(shield, mirror, box(1.2, 1.2, 1.2, SILVER, -6.5, 0, 1.5), box(0.2, 0.2, 7.5, DARK, -4.3, 0, 1.5), box(2, 2.5, 2.5, GOLD, 1.3, 0, 0));
    for (const o of [shield]) o.rotation.z = Math.PI / 2;
    g.rotation.z = 0;
  } else if (id === 'hubble' || id === 'chandra') {
    const len = id === 'hubble' ? 13.2 : 13.8, r = id === 'hubble' ? 2.1 : 1.1;
    g.add(tube(r, len, SILVER, 0), tube(r * 0.9, 0.2, DARK, len / 2));
    const span = id === 'hubble' ? 7.1 : 9.7, w = id === 'hubble' ? 2.6 : 2.4;
    g.add(box(0.08, span, w, PANEL, 0, r + span / 2 + 0.4, id === 'hubble' ? 0 : -4.5), box(0.08, span, w, PANEL, 0, -(r + span / 2 + 0.4), id === 'hubble' ? 0 : -4.5));
    if (id === 'chandra') g.add(box(2.6, 2.6, 2.8, GOLD, 0, 0, -4.5), box(1.6, 1.6, 1.8, WHITE, 0, 0, -6.2));
  } else if (id === 'gaia') {
    // 10 m circular sunshield with the payload cylinder on its shaded side.
    const s = disk(5.1, PANEL);
    s.rotation.y = Math.PI / 2;
    const body = tube(1.7, 3.0, GOLD, 0);
    body.rotation.set(0, 0, Math.PI / 2);
    body.position.set(-1.6 * M, 0, 0);
    g.add(s, body);
  } else if (id === 'iss') {
    g.add(box(109, 1.2, 1.2, SILVER, 0, 0, 0));
    for (const x of [-47, -33, 33, 47]) for (const y of [-19, 19]) g.add(box(11.5, 34, 0.1, PANEL, x, y, 0));
    g.add(box(4.2, 50, 4.2, WHITE, 0, -4, -3), box(4.2, 4.2, 20, WHITE, 0, 10, 2), box(4, 22, 0.1, WHITE, -14, -8, 1), box(4, 22, 0.1, WHITE, 14, -8, 1));
  } else if (id === 'euclid') {
    // 1.2 m telescope, 4.7 m tall, behind a combined sunshield and solar array.
    g.add(tube(1.5, 3.0, WHITE, 0.6), tube(1.6, 1.4, GOLD, -1.6), box(0.12, 3.7, 4.7, PANEL, 1.75, 0, 0));
  } else {
    // TESS: small bus, four wide-field cameras under a sunshade, two solar wings.
    g.add(box(1.2, 1.2, 1.5, GOLD, 0, 0, 0), tube(0.75, 0.6, DARK, 1.0), box(0.05, 1.4, 1.1, PANEL, 0, 1.35, -0.2), box(0.05, 1.4, 1.1, PANEL, 0, -1.35, -0.2));
  }
  return g;
}

/** Rotation taking model axes to ICRS: +x to the Sun, +z as near the north ecliptic pole as that allows. */
function sunPointingFrame(toSun: Vec3): Mat3 {
  const x = normalize(toSun);
  const z = normalize(sub(ECLIPTIC_POLE, scale(x, dot(ECLIPTIC_POLE, x))));
  const y = cross(z, x);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

/**
 * The craft whose model is drawn nearest the camera this frame, and how much of the Sun shows from it. There is
 * one sunlight for all the models, so it follows this craft (a model is only drawn from close by, so in practice
 * it is the one being looked at).
 */
const nearestModel = { id: '', distance: Infinity, sunlight: 1 };
/** Reflected fill on a model's materials, turned down with the sunlight so a craft in Earth's shadow goes dark. */
function setFill(model: THREE.Object3D, sunlight: number): void {
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const std = m as THREE.MeshStandardMaterial;
      if (!std.isMeshStandardMaterial || !std.envMap) continue;
      std.userData.fill ??= std.envMapIntensity;
      std.envMapIntensity = std.userData.fill * (0.12 + 0.88 * sunlight);
    }
  });
}

function CraftModel({ body }: { body: BodyInfo }) {
  const available = useApp((s) => s.available[body.id]);
  const on = useApp((s) => s.layers.models);
  const shown = useShown(body.id);
  const sketch = useMemo(() => buildModel(body.id), [body.id]);
  const gl = useThree((st) => st.gl);
  const [real, setReal] = useState<THREE.Group | null>(null);
  // Models are megabytes each, so one is fetched only when its spacecraft is first big enough on screen to be drawn.
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    if (!wanted || !hasCraftModel(body.id)) return;
    let live = true;
    prepareEnvironment(gl);
    // The sketch stays up until the real model has loaded, and for good if it cannot be loaded.
    loadCraftModel(body.id).then((g) => { if (live) setReal(g); }).catch(() => undefined);
    return () => { live = false; };
  }, [body.id, gl, wanted]);
  const model = real ?? sketch;
  const rot = useRef<THREE.Group>(null);
  const lit = useRef(1), litModel = useRef<THREE.Object3D | null>(null);
  useFrame(() => {
    const g = rot.current;
    if (!g) return;
    g.visible = apparentRadiusPx(body.id, body.sizeKm! / 2) > 3 && !(engine.cam.mode === 'look' && engine.cam.focus === body.id);
    if (g.visible && !wanted) setWanted(true);
    if (!g.visible) return;
    const sunlight = craftSunlight(body.id), p = placement(body.id);
    if (p.distance < nearestModel.distance) { nearestModel.id = body.id; nearestModel.distance = p.distance; nearestModel.sunlight = sunlight; }
    if (Math.abs(sunlight - lit.current) > 0.01 || litModel.current !== model) { lit.current = sunlight; litModel.current = model; setFill(model, sunlight); }
    const toSun = engine.system.graph.relative('sun', body.id);
    // Face the real target while the archive has an exposure (and for a while after); otherwise the plain Sun-facing pose.
    const log = pointingLog(body.id);
    const facing = log ? facingAt(log, ttToMjdUtc(engine.tt)) : null;
    // A deep-space probe keeps its dish on Earth.
    if (body.kind === 'probe') setRotation(g, targetFrame(engine.system.graph.relative('earth', body.id), toSun));
    else setRotation(g, facing ? targetFrame(facing.pointing.dir, toSun) : sunPointingFrame(toSun));
  });
  useEffect(() => { if (wanted) ensurePointing(body.id); }, [wanted, body.id]);
  return (
    <Anchored id={body.id} visible={!!(available && on && shown)}>
      <group ref={rot} matrixAutoUpdate={false}>
        <primitive object={model} />
      </group>
    </Anchored>
  );
}

const SUNLIGHT = 2.9;
/** Sunlight for the models: one parallel light along the Sun-to-focus direction, plus a little fill. */
function CraftLight() {
  const ref = useRef<THREE.DirectionalLight>(null);
  const gl = useThree((st) => st.gl);
  const target = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => {
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
  }, [gl]);
  useFrame(() => {
    const L = ref.current;
    if (!L) return;
    const focus = engine.cam.focus;
    const d = normalize(engine.system.graph.relative('sun', focus));
    const b = BODY_BY_ID.get(focus);
    // The spacecraft in focus casts shadows on itself (a sunshield really does shade its telescope).
    // The shadow map is fitted tightly round that one craft each frame.
    const fit = !!b?.sizeKm && hasCraftModel(focus) && engine.cam.mode === 'orbit' && apparentRadiusPx(focus, b.sizeKm / 2) > 20;
    if (fit) {
      const p = placement(focus);
      const r = b!.sizeKm! * 0.8 * p.scale;
      target.position.set(p.x, p.y, p.z);
      L.position.set(p.x + d[0] * r * 2, p.y + d[1] * r * 2, p.z + d[2] * r * 2);
      const c = L.shadow.camera;
      c.left = c.bottom = -r; c.right = c.top = r; c.near = r * 0.5; c.far = r * 3.5;
      c.updateProjectionMatrix();
      L.shadow.normalBias = r * 0.004;
    } else {
      target.position.set(0, 0, 0);
      L.position.set(d[0], d[1], d[2]);
    }
    if (L.castShadow !== fit) L.castShadow = fit;
    // In Earth's (or the Moon's) shadow the Sun's light goes; the faint fill that is left stands for earthshine.
    // This reads what the models reported last frame, then clears it for this one.
    L.intensity = SUNLIGHT * (nearestModel.id ? nearestModel.sunlight : 1);
    nearestModel.id = ''; nearestModel.distance = Infinity; nearestModel.sunlight = 1;
    target.updateMatrixWorld();
  });
  return (
    <>
      <primitive object={target} />
      <directionalLight ref={ref} intensity={SUNLIGHT} target={target} shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} />
      <ambientLight intensity={0.07} />
    </>
  );
}

/** Line from a telescope to the patch of sky it is exposing on at this moment, from the archive's log. */
function PointingLine({ id }: { id: string }) {
  const body = BODY_BY_ID.get(id)!;
  const on = useApp((st) => st.layers.lineOfSight);
  const available = useApp((st) => st.available[id]);
  const tier = useApp((st) => st.tier);
  const away = useApp((st) => (st.focus === 'exo' || st.focus === 'lineup'));
  const shown = useShown(id);
  const focused = useApp((st) => st.focus === id);
  useEffect(() => { if (focused || id === 'roman') ensurePointing(id); }, [focused, id]);
  const line = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3).setUsage(THREE.DynamicDrawUsage));
    const l = new THREE.Line(geom, new THREE.LineBasicMaterial({ color: body.color, transparent: true, opacity: 0.75, depthWrite: false }));
    l.frustumCulled = false;
    return l;
  }, [body]);
  const visible = !!(on && available && shown && tier <= 3 && !away);
  useFrame(() => {
    const log = visible && engine.cam.mode === 'orbit' ? pointingLog(id) : undefined;
    const p = log ? pointingAt(log, ttToMjdUtc(engine.tt)) : null;
    line.visible = !!p;
    if (!p) return;
    const a = placement(id), r = MAX_RENDER_DISTANCE * 0.5;
    const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.setXYZ(0, a.x, a.y, a.z);
    // The target is on the sky, so its far end sits in the same direction from the camera as from the telescope.
    attr.setXYZ(1, p.dir[0] * r, p.dir[1] * r, p.dir[2] * r);
    attr.needsUpdate = true;
  });
  return <primitive object={line} />;
}

// ---------- sky overlays ----------

const ZONE_RADIUS = 4.2e8;
const zoneGeometry = new THREE.IcosahedronGeometry(1, 24);
type Rgba = [number, number, number, number];

function SkyZone({ visible, axis, limits, inner, band, outer, line }: {
  visible: boolean; axis: () => Vec3 | null; limits: () => [number, number]; inner: Rgba; band: Rgba; outer: Rgba; line: string;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ZONE_VERT,
        fragmentShader: ZONE_FRAG,
        uniforms: {
          axis: { value: new THREE.Vector3(1, 0, 0) },
          limits: { value: new THREE.Vector2() },
          colInner: { value: new THREE.Vector4(...inner) },
          colBand: { value: new THREE.Vector4(...band) },
          colOuter: { value: new THREE.Vector4(...outer) },
          colLine: { value: new THREE.Color(line) },
        },
        side: THREE.BackSide,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useFrame(() => {
    const m = ref.current;
    if (!m) return;
    const a = visible ? axis() : null;
    m.visible = a !== null;
    if (!a) return;
    const n = normalize(a);
    (mat.uniforms.axis.value as THREE.Vector3).set(n[0], n[1], n[2]);
    const [lo, hi] = limits();
    (mat.uniforms.limits.value as THREE.Vector2).set(lo * DEG, hi * DEG);
  });
  return <mesh ref={ref} geometry={zoneGeometry} material={mat} scale={ZONE_RADIUS} renderOrder={-5} frustumCulled={false} />;
}

function FieldOfRegard({ id, limits, layer, tint }: { id: string; limits: SunAngleLimits; layer: 'forRoman' | 'forJwst'; tint: Rgba }) {
  const on = useApp((s) => s.layers[layer]);
  const available = useApp((s) => s.available[id]);
  const tier = useApp((s) => s.tier);
  // At another star the Sun's sky, with its pictures, telescopes and pointing lines, is not the sky there.
  const away = useApp((s) => (s.focus === 'exo' || s.focus === 'lineup'));
  return (
    <SkyZone
      visible={!!(on && available && tier <= 3 && !away)}
      axis={() => engine.system.graph.relative('sun', id)}
      limits={() => [limits.min, limits.max]}
      inner={[0.5, 0.06, 0.03, 0.5]}
      band={tint}
      outer={[0.5, 0.06, 0.03, 0.5]}
      line={layer === 'forRoman' ? '#ff5fa2' : '#ffb347'}
    />
  );
}

/** The two circles 36 degrees from the ecliptic poles inside which Roman can always point. */
function ContinuousViewingZones() {
  const on = useApp((s) => s.layers.forRoman);
  const tier = useApp((s) => s.tier);
  // At another star the Sun's sky, with its pictures, telescopes and pointing lines, is not the sky there.
  const away = useApp((s) => (s.focus === 'exo' || s.focus === 'lineup'));
  const obj = useMemo(() => {
    const g = new THREE.Group();
    const toIcrs = transpose(ICRS_TO_ECLIPTIC);
    const lat = (90 - (90 - ROMAN_FIELD_OF_REGARD.min)) * DEG; // ecliptic latitude 54 degrees
    for (const sign of [1, -1]) {
      const pts: Vec3[] = [];
      for (let a = 0; a <= 360; a += 2) pts.push(apply(toIcrs, [Math.cos(lat) * Math.cos(a * DEG), Math.cos(lat) * Math.sin(a * DEG), sign * Math.sin(lat)]));
      g.add(lineObject(pts, '#7dffb0', 0.8));
    }
    return g;
  }, []);
  return <primitive object={obj} visible={on && tier <= 3 && !away} scale={ZONE_RADIUS * 0.99} />;
}

/** The disk of sky hidden behind Earth as seen from Hubble right now. */
function HubbleBlockedSky() {
  const on = useApp((s) => s.layers.hubbleSky);
  const available = useApp((s) => s.available.hubble);
  const tier = useApp((s) => s.tier);
  return (
    <SkyZone
      visible={!!(on && available && tier <= 2)}
      axis={() => engine.system.graph.relative('earth', 'hubble')}
      limits={() => [earthBlockedRadiusDeg(engine.system.distance('hubble', 'earth')), 180]}
      inner={[0.1, 0.3, 0.55, 0.55]}
      band={[0, 0, 0, 0]}
      outer={[0, 0, 0, 0]}
      line="#7df0d0"
    />
  );
}

const CRAFT_BODIES = ['roman', 'jwst', 'euclid', 'tess', 'chandra', 'hubble', 'iss', 'gaia', 'voyager1', 'voyager2', 'pioneer10', 'pioneer11', 'newhorizons'].map((id) => BODY_BY_ID.get(id)!);

export function Telescopes() {
  const sys = engine.system;
  return (
    <>
      <CraftLight />
      <HaloTrail id="roman" stepDays={0.25} />
      <HaloTrail id="jwst" stepDays={1} />
      <HaloTrail id="euclid" stepDays={1} />
      {/* Length of orbit drawn: TESS 13.7 d (MIT) and Chandra 64.3 h (CXC), as cited on their cards. Gaia: about one of its years; APPROXIMATE, chosen so the loop nearly closes. */}
      <PeriodTrail id="tess" periodDays={() => 13.7} maxTier={2} />
      <PeriodTrail id="chandra" periodDays={() => 64.3 / 24} maxTier={2} />
      <PeriodTrail id="hubble" periodDays={() => sys.tles.hubble?.periodDays ?? null} maxTier={1} />
      <PeriodTrail id="iss" periodDays={() => sys.tles.iss?.periodDays ?? null} maxTier={1} />
      <PeriodTrail id="gaia" periodDays={() => 392.9} maxTier={3} />
      {CRAFT_BODIES.map((b) => (
        <CraftModel key={b.id} body={b} />
      ))}
      {POINTING_CRAFT.map((id) => (
        <PointingLine key={id} id={id} />
      ))}
      <FieldOfRegard id="roman" limits={ROMAN_FIELD_OF_REGARD} layer="forRoman" tint={[0.05, 0.4, 0.2, 0.22]} />
      <FieldOfRegard id="jwst" limits={JWST_FIELD_OF_REGARD} layer="forJwst" tint={[0.4, 0.28, 0.05, 0.22]} />
      <ContinuousViewingZones />
      <HubbleBlockedSky />
    </>
  );
}
