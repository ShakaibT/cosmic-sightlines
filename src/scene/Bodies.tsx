import { EarthTiles } from './EarthTiles';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { R_EARTH_EQ_KM, R_EARTH_POL_KM, R_SUN_KM } from '../core/constants';
import { EARTH_SHADOW_RADIUS_KM, shadowClearance } from '../sky/eclipses';
import { geodeticToEarthFixed } from '../core/frames';
import { DEG, normalize, type Vec3 } from '../core/vec';
import { engine, relToCamera } from '../engine';
import { BODIES, BODY_BY_ID, SATURN_RING_TEXTURE_KM, type BodyInfo } from '../ephem/system';
import { useApp } from '../state/store';
import { Anchored, apparentRadiusPx, placement } from './Anchored';
import { latLonSphere, lineObject, bindTexture, textureUniform, sharpen, setRotation } from './geometry';
import { ATMOSPHERE_FRAG, BODY_FRAG, BODY_VERT, EARTH_FRAG, RING_FRAG, PLAIN_FRAG, RING_VERT, SUN_FRAG } from './shaders';
import { clearOfParent, siteFacesCamera, useVisibleBodies } from './labels';

const sphere = latLonSphere(128, 64);

function setSunDir(mat: THREE.ShaderMaterial, bodyId: string): Vec3 {
  const n = normalize(engine.system.graph.relative('sun', bodyId));
  (mat.uniforms.sunDir.value as THREE.Vector3).set(n[0], n[1], n[2]);
  return n;
}

/**
 * Which bodies can throw a shadow on which: a moon's planet on the moon, a planet's moons on the planet, and Pluto
 * and Charon on each other. One shadow is drawn on a body at a time, the nearest; with two moons' shadows on
 * Jupiter at once only one shows. Saturn's rings cast none on Saturn.
 */
const SHADOW_CASTERS: Record<string, string[]> = (() => {
  const round = (id: string | null): boolean => !!id && id !== 'sun' && !!BODY_BY_ID.get(id)?.radiusKm;
  const out: Record<string, string[]> = {};
  for (const b of BODIES) {
    if (!round(b.id)) continue;
    out[b.id] = [...(round(b.parent) ? [b.parent!] : []), ...BODIES.filter((c) => c.parent === b.id && round(c.id)).map((c) => c.id)];
  }
  return out;
})();
/** Sunlight bent through Earth's air into its shadow: the copper colour of a totally eclipsed Moon. SIMPLIFIED: fixed by hand, and far brighter beside the full Moon than the real thing (which is some ten thousand times dimmer and changes from one eclipse to the next). */
const EARTH_UMBRA_GLOW = new THREE.Vector3(0.085, 0.026, 0.012);
const shadeUniforms = () => ({ sunAt: { value: new THREE.Vector4(1, 0, 0, R_SUN_KM) }, caster: { value: new THREE.Vector4(0, 0, 0, 0) } });

/** Point a body's shader at the Sun and at whichever body's shadow is on it or about to be (none, most of the time). */
function setShadow(uniforms: Record<string, THREE.IUniform>, bodyId: string): void {
  const g = engine.system.graph, available = engine.system.status.available;
  const sun = g.relative('sun', bodyId);
  (uniforms.sunAt.value as THREE.Vector4).set(sun[0], sun[1], sun[2], R_SUN_KM);
  const me = { pos: [0, 0, 0] as Vec3, radiusKm: BODY_BY_ID.get(bodyId)!.radiusKm! }, star = { pos: sun, radiusKm: R_SUN_KM };
  let best: { pos: Vec3; radiusKm: number } | null = null, nearest = 0, from = '';
  for (const id of SHADOW_CASTERS[bodyId] ?? []) {
    if (available[id] === false) continue;
    // Earth's shadow on the Moon is a little larger than the solid globe's, because of the air.
    const c = { pos: g.relative(id, bodyId), radiusKm: id === 'earth' ? EARTH_SHADOW_RADIUS_KM : BODY_BY_ID.get(id)!.radiusKm! };
    const clear = shadowClearance(me, star, c);
    if (clear < nearest) { nearest = clear; best = c; from = id; }
  }
  const v = uniforms.caster.value as THREE.Vector4;
  if (best) v.set(best.pos[0], best.pos[1], best.pos[2], best.radiusKm);
  else v.set(0, 0, 0, 0);
  if (uniforms.umbraGlow) (uniforms.umbraGlow.value as THREE.Vector3).copy(from === 'earth' ? EARTH_UMBRA_GLOW : ZERO);
}
const ZERO = new THREE.Vector3();

/** Latitude/longitude lines in the Earth-fixed frame (prime meridian in amber). */
function graticule(): THREE.Group {
  const g = new THREE.Group();
  const r = 1.002;
  const pt = (lat: number, lon: number) => geodeticToEarthFixed(lat * DEG, lon * DEG).map((v) => v * r) as Vec3;
  for (let lon = 0; lon < 360; lon += 30) {
    const pts: Vec3[] = [];
    for (let lat = -90; lat <= 90; lat += 3) pts.push(pt(lat, lon));
    g.add(lineObject(pts, lon === 0 ? '#ffd166' : '#9fc3ff', lon === 0 ? 0.9 : 0.35));
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const pts: Vec3[] = [];
    for (let lon = 0; lon <= 360; lon += 3) pts.push(pt(lat, lon));
    g.add(lineObject(pts, '#9fc3ff', lat === 0 ? 0.7 : 0.35));
  }
  return g;
}

const EARTH_MAPS = ['earth_day.jpg', 'earth_night.jpg', 'earth_bathymetry.jpg', 'earth_clouds.jpg'];

function Earth() {
  const rot = useRef<THREE.Group>(null);
  const atmo = useRef<THREE.Mesh>(null);
  const layers = useApp((s) => s.layers);
  const grid = useMemo(graticule, []);
  // The Moon's shadow, shared by the globe, the satellite pictures laid over it, and the air.
  const shade = useMemo(shadeUniforms, []);
  const surface = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BODY_VERT,
        fragmentShader: EARTH_FRAG,
        uniforms: {
          sunDir: { value: new THREE.Vector3(1, 0, 0) },
          ...shade,
          dayMap: textureUniform('earth_day.jpg'),
          nightMap: textureUniform('earth_night.jpg'),
          cloudMap: textureUniform('earth_clouds.jpg', false),
          bathyMap: textureUniform('earth_bathymetry.jpg', false),
          cloudAmount: { value: 1 },
        },
      }),
    [shade],
  );
  const air = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BODY_VERT,
        fragmentShader: ATMOSPHERE_FRAG,
        uniforms: { sunDir: { value: new THREE.Vector3(1, 0, 0) }, ...shade, camPos: { value: new THREE.Vector3() }, groundHaze: { value: 1 } },
        side: THREE.BackSide,
        transparent: true,
        // The air's light is laid over the ground as on a screen (ground dimmed by as much as the air adds), not
        // simply added: bright cloud under bright haze then stays at white instead of going past it.
        blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
        depthWrite: false,
        depthTest: false,
      }),
    [shade],
  );
  useFrame(() => {
    // The full-size maps (8192 pixels, a third of a gigabyte on the graphics card) are fetched only while Earth is
    // large enough on screen to show the difference, and let go again some time after it no longer is.
    if (apparentRadiusPx('earth', R_EARTH_EQ_KM) > 320) for (const f of EARTH_MAPS) sharpen(f);
    if (rot.current) { setRotation(rot.current, engine.orient.earth); rot.current.visible = !engine.night.on; }
    setSunDir(surface, 'earth');
    setShadow(shade, 'earth');
    surface.uniforms.cloudAmount.value = layers.clouds ? 1 : 0;
    setSunDir(air, 'earth');
    air.uniforms.groundHaze.value = 1 - 0.6 * engine.earthTileOpacity;
    const c = relToCamera('earth');
    (air.uniforms.camPos.value as THREE.Vector3).set(-c[0] / R_EARTH_EQ_KM, -c[1] / R_EARTH_EQ_KM, -c[2] / R_EARTH_EQ_KM);
    // Beyond a few thousand radii the shell is sub-pixel and the ray maths loses float precision.
    if (atmo.current) atmo.current.visible = !engine.night.on && layers.atmosphere && Math.hypot(c[0], c[1], c[2]) < 3000 * R_EARTH_EQ_KM;
  });
  return (
    <Anchored id="earth">
      <group ref={rot} matrixAutoUpdate={false}>
        <mesh geometry={sphere} material={surface} scale={[R_EARTH_EQ_KM, R_EARTH_EQ_KM, R_EARTH_POL_KM]} renderOrder={-0.6} />
        <EarthTiles sunDir={surface.uniforms.sunDir.value as THREE.Vector3} shade={shade} />
        <primitive object={grid} visible={layers.earthGrid} />
      </group>
      <mesh ref={atmo} geometry={sphere} material={air} scale={R_EARTH_EQ_KM * 1.0157} renderOrder={5} />
    </Anchored>
  );
}

/** A one-pixel stand-in of a body's own colour, shown until its map is wanted. */
function swatch(color: string): THREE.Texture {
  const c = new THREE.Color(color);
  const t = new THREE.DataTexture(new Uint8Array([c.r * 255, c.g * 255, c.b * 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

function TexturedBody({ body }: { body: BodyInfo }) {
  const rot = useRef<THREE.Group>(null);
  const available = useApp((s) => s.available[body.id] !== false);
  // Every body but the Sun fetches its map only once it is more than a dot on screen; until then it is a dot of its own colour.
  const lazy = body.id !== 'sun';
  const loaded = useRef(!lazy);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BODY_VERT,
        fragmentShader: body.id === 'sun' ? SUN_FRAG : BODY_FRAG,
        uniforms: { sunDir: { value: new THREE.Vector3(1, 0, 0) }, ...shadeUniforms(), bodyRadius: { value: body.radiusKm }, umbraGlow: { value: new THREE.Vector3() }, map: lazy ? { value: swatch(body.color) } : textureUniform(body.texture!) },
      }),
    [body, lazy],
  );
  useFrame(() => {
    const m = engine.orient[body.id];
    if (rot.current && m) setRotation(rot.current, m);
    if (body.id !== 'sun') { setSunDir(mat, body.id); setShadow(mat.uniforms, body.id); }
    if (!loaded.current && available && apparentRadiusPx(body.id, body.radiusKm!) > 2) {
      loaded.current = true;
      bindTexture(mat.uniforms.map, body.texture!);
    }
    // The full-size map is fetched only once the body is big enough on screen to show the difference.
    if (apparentRadiusPx(body.id, body.radiusKm!) > 90) sharpen(body.texture!);
  });
  return (
    <Anchored id={body.id} visible={available}>
      <group ref={rot} matrixAutoUpdate={false}>
        <mesh geometry={sphere} material={mat} scale={body.radiusKm} />
        {body.id === 'saturn' && <SaturnRings />}
      </group>
    </Anchored>
  );
}

/** A moon or dwarf planet with no surface map: a sphere of its true size in one colour, lit by the Sun. */
function PlainBody({ body }: { body: BodyInfo }) {
  const available = useApp((s) => s.available[body.id] !== false);
  const mat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: BODY_VERT, fragmentShader: PLAIN_FRAG, uniforms: { sunDir: { value: new THREE.Vector3(1, 0, 0) }, ...shadeUniforms(), bodyRadius: { value: body.radiusKm }, tint: { value: new THREE.Color(body.color) } } }), [body]);
  useFrame(() => { setSunDir(mat, body.id); setShadow(mat.uniforms, body.id); });
  return (
    <Anchored id={body.id} visible={available}>
      <mesh geometry={sphere} material={mat} scale={body.radiusKm} />
    </Anchored>
  );
}

function SaturnRings() {
  const { inner, outer } = SATURN_RING_TEXTURE_KM;
  const geom = useMemo(() => new THREE.RingGeometry(inner, outer, 256, 1), [inner, outer]);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: RING_VERT,
        fragmentShader: RING_FRAG,
        uniforms: {
          map: textureUniform('saturn_ring.png'),
          sunDir: { value: new THREE.Vector3(1, 0, 0) },
          planetPos: { value: new THREE.Vector3() },
          planetRadius: { value: 1 },
          ringNormal: { value: new THREE.Vector3(0, 0, 1) },
          rInner: { value: inner },
          rOuter: { value: outer },
        },
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
      }),
    [inner, outer],
  );
  useFrame(() => {
    setSunDir(mat, 'saturn');
    const p = placement('saturn');
    (mat.uniforms.planetPos.value as THREE.Vector3).set(p.x, p.y, p.z);
    mat.uniforms.planetRadius.value = 60_268 * p.scale;
    const m = engine.orient.saturn;
    if (m) (mat.uniforms.ringNormal.value as THREE.Vector3).set(m[2], m[5], m[8]);
  });
  return <mesh geometry={geom} material={mat} />;
}

/** A fixed-size dot so a body can be found when it is too small to resolve. */
function Marker({ body }: { body: BodyInfo }) {
  const ref = useRef<THREE.Points>(null);
  const geom = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    return g;
  }, []);
  useFrame(() => {
    if (!ref.current) return;
    if (engine.cam.mode === 'look' && engine.cam.focus === body.id) ref.current.visible = false;
    else if (body.kind === 'site') ref.current.visible = siteFacesCamera(body.id);
    else if (body.sizeKm) ref.current.visible = apparentRadiusPx(body.id, body.sizeKm / 2) < 6;
    else ref.current.visible = (!body.radiusKm || apparentRadiusPx(body.id, body.radiusKm) < 2.5) && clearOfParent(body);
  });
  // The Sun's dot is drawn above 1.0 so it still blooms when the disc is sub-pixel.
  const color = useMemo(() => (body.id === 'sun' ? new THREE.Color(4, 3.4, 2.4) : new THREE.Color(body.color)), [body]);
  return (
    <Anchored id={body.id}>
      <points ref={ref} geometry={geom} frustumCulled={false}>
        <pointsMaterial color={color} size={body.id === 'roman' ? 8 : body.kind === 'spacecraft' ? 6 : body.id === 'sun' ? 6 : 4} sizeAttenuation={false} depthTest={false} toneMapped={false} />
      </points>
    </Anchored>
  );
}

export function Bodies() {
  const visible = useVisibleBodies();
  return (
    <>
      <Earth />
      {BODIES.filter((b) => b.texture).map((b) => (
        <TexturedBody key={b.id} body={b} />
      ))}
      {BODIES.filter((b) => !b.texture && b.radiusKm && (b.kind === 'moon' || b.kind === 'dwarf')).map((b) => (
        <PlainBody key={b.id} body={b} />
      ))}
      {visible.map((b) => (
        <Marker key={b.id} body={b} />
      ))}
    </>
  );
}
