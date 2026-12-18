/**
 * The close view of Earth: map tiles laid over the globe, sharper as the camera comes closer. Drawn in
 * Earth's own turning frame, straight after the globe and before anything else, so spacecraft in front
 * of Earth still cover it.
 *
 * Nothing switches abruptly:
 *  - the whole layer fades in while Earth is still a small disk, long before its surface can be made out;
 *  - a coarse copy of the day's view of the whole globe is always underneath, so there is never a gap;
 *  - tiles fade in when they arrive, and the ones they replace stay until every replacement is on screen,
 *    then fade out;
 *  - tiles one level coarser, and those for the height the zoom is heading to, are fetched ahead of need.
 */
import { parallelOr } from '../detail';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { R_EARTH_EQ_KM, WGS84_F } from '../core/constants';
import { geodeticToEarthFixed } from '../core/frames';
import { RATES } from '../core/time';
import { apply, length } from '../core/vec';
import { DAILY, inUnitedStates, NIGHT, opacityForSize, planImagery, S2_CLOUDLESS, USGS, utcDay, type TileSource } from '../earth/sources';
import { decodeTerrarium, TERRAIN_CREDIT, mercatorXY, RELIEF_MIN_Z, RELIEF_SEG, reliefSource, sampleHeight, TERRAIN_MAX_Z, terrainUrl } from '../earth/terrain';
import { levelExact, parentTile, TILE_PX, tileKey, tileLat, tileLon, visibleTiles, type Tile } from '../earth/tiles';
import { engine, relToCamera } from '../engine';
import { useApp } from '../state/store';
import { BODY_VERT, SHADOW_GLSL } from './shaders';
import { freeAfterUpload } from './geometry';
import { MEMORY } from '../memory';

const TILE_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec2 vUv;
varying vec3 vN;
uniform vec3 sunDir;
uniform sampler2D map;
uniform float fade;
uniform float opacity;
uniform float nightSide;
uniform float nightGround;
uniform float gain;
uniform float lift;
` + SHADOW_GLSL + /* glsl */ `
void main() {
  #include <logdepthbuf_fragment>
  #if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
  // Raised ground is tested for what hides what. It is drawn a touch nearer than it is, finer tiles nearest, so it wins over the smooth globe and its own coarser copies.
  gl_FragDepth -= lift * logDepthBufFC * 0.5;
  #endif
  vec3 c = texture2D(map, vUv).rgb;
  float ndl = dot(normalize(vN), sunDir);
  // The pictures were taken in daylight, so they are shown on the day side and fade out across the terminator, where the night lights take over.
  float day = smoothstep(-0.08, 0.16, ndl);
  vec3 sunset = mix(vec3(1.0, 0.6, 0.38), vec3(1.0), smoothstep(0.0, 0.25, ndl));
  if (nightSide > 0.5) {
    // City lights, in the same warm tone as the built-in globe's, on the side turned away from the Sun.
    float a = (1.0 - day) * fade * opacity;
    // Never above full white: brighter than that would set off the glow kept for the Sun.
    gl_FragColor = vec4(min(c * vec3(1.0, 0.9, 0.7) * gain, vec3(1.0)) * a, a);
  } else {
  // Black means the satellite did not photograph that spot that day.
  float data = smoothstep(0.012, 0.045, max(c.r, max(c.g, c.b)));
  // They are already lit by the Sun that took them, so only a gentle shading toward the terminator is added.
  float a = day * data * fade * opacity;
  // On the night side the ground itself is added very faintly over the city lights, so close in there is still land to see.
  float dark = (1.0 - day) * data * fade * opacity * nightGround;
  // The Moon's shadow in a solar eclipse darkens the picture; it stays opaque so the globe underneath does not show through.
  float show = sunShowing(normalize(vN) * 6378.1);
  gl_FragColor = vec4(c * min(1.0, 0.35 + 0.75 * smoothstep(-0.05, 0.6, ndl)) * sunset * a * show + c * vec3(0.06, 0.07, 0.1) * dark, a);
  }
  if (gl_FragColor.a + gl_FragColor.r + gl_FragColor.g + gl_FragColor.b < 0.002) discard;
  #include <colorspace_fragment>
}`;

const SEG = 12, MAX_LOADING = parallelOr(10), KEEP = MEMORY.earthTiles, RETRY_MS = 60_000, FADE_PER_SEC = 2.5, PER_VIEW = 40;
/** How long the tiles are kept after Earth's close view is left, in case the camera comes straight back. */
const OFF_KEEP_MS = 30_000;
/** The whole globe at this level of the day's view is kept underneath everything else. */
const UNDERLAY_Z = 2;

/**
 * A tile's patch of the globe. Given heights, the patch is raised to the terrain (true scale) and gets a
 * skirt hanging from its edges, which hides the hairline gaps between neighbors of different detail.
 */
function tileGeometry(t: Tile, heightKm?: (u: number, v: number) => number): THREE.BufferGeometry {
  const seg = heightKm ? RELIEF_SEG : SEG, grid = (seg + 1) ** 2, count = grid + (heightKm ? 4 * (seg + 1) : 0);
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  const west = tileLon(t.x, t.z), east = tileLon(t.x + 1, t.z);
  const put = (n: number, i: number, j: number, drop: number) => {
    const lat = tileLat(t.y + j / seg, t.z), lon = west + ((east - west) * i) / seg;
    pos.set(geodeticToEarthFixed(lat, lon, heightKm ? heightKm(i / seg, j / seg) - drop : 0), n * 3);
    nor.set([Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)], n * 3);
    uv.set([i / seg, 1 - j / seg], n * 2);
  };
  let n = 0;
  for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) put(n++, i, j, 0);
  const idx: number[] = [];
  for (let j = 0; j < seg; j++)
    for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  if (heightKm) {
    // The skirt: each edge again, lowered by a fraction of the tile's width.
    const drop = Math.max(0.02, Math.min(0.25, 0.015 * (east - west) * R_EARTH_EQ_KM * Math.cos(tileLat(t.y + 0.5, t.z))));
    const edges: [(k: number) => [number, number]][] = [[(k) => [k, 0]], [(k) => [k, seg]], [(k) => [0, k]], [(k) => [seg, k]]];
    for (const [at] of edges) {
      const start = n;
      for (let k = 0; k <= seg; k++) { const [i, j] = at(k); put(n++, i, j, drop); }
      for (let k = 0; k < seg; k++) {
        const [i, j] = at(k), [i2, j2] = at(k + 1), a = j * (seg + 1) + i, b = j2 * (seg + 1) + i2;
        idx.push(a, b, start + k, b, start + k + 1, start + k);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

interface Entry { tile: Tile; mesh: THREE.Mesh | null; state: 'loading' | 'ready' | 'failed'; used: number; failedAt: number; fade: { value: number }; target: 0 | 1; /** Raised to the terrain. */ raised?: boolean }
/** One height tile: meters for each pixel once it has arrived. */
interface Heights { state: 'loading' | 'ready' | 'failed'; meters: Float32Array | null; used: number }
/** One kind of picture (the day's view, or the ground map) and the tiles of it now on screen. */
interface Stack { source: TileSource; order: number; opacity: { value: number }; gain: { value: number }; /** How strongly ground pictures show on the night side. */ dark: { value: number }; shown: Set<Entry>; night?: boolean; /** Ground pictures, shown faintly at night too. */ land?: boolean }

export function EarthTiles({ sunDir, shade }: { sunDir: THREE.Vector3; shade: { sunAt: THREE.IUniform; caster: THREE.IUniform } }) {
  const group = useRef<THREE.Group>(null);
  const size = useThree((s) => s.size);
  const cache = useMemo(() => new Map<string, Entry>(), []);
  const st = useRef({ loading: 0, frame: 0, heightsLoading: 0, offSince: 0 });
  const stacks = useMemo(() => ({
    daily: { source: DAILY, order: -0.5, opacity: { value: 0 }, gain: { value: 1 }, dark: { value: 0 }, shown: new Set<Entry>() } as Stack,
    ground: { source: S2_CLOUDLESS, order: -0.3, opacity: { value: 0 }, gain: { value: 1 }, dark: { value: 1 }, shown: new Set<Entry>(), land: true } as Stack,
    aerial: { source: USGS, order: -0.2, opacity: { value: 0 }, gain: { value: 1 }, dark: { value: 1 }, shown: new Set<Entry>(), land: true } as Stack,
    night: { source: NIGHT, order: -0.4, opacity: { value: 0 }, gain: { value: 1.5 }, dark: { value: 0 }, shown: new Set<Entry>(), night: true } as Stack,
  }), []);
  const loader = useMemo(() => { const l = new THREE.TextureLoader(); l.setCrossOrigin('anonymous'); return l; }, []);

  const drop = (key: string, e: Entry) => {
    if (e.mesh) {
      group.current?.remove(e.mesh);
      e.mesh.geometry.dispose();
      const m = e.mesh.material as THREE.ShaderMaterial;
      (m.uniforms.map.value as THREE.Texture).dispose();
      m.dispose();
    }
    cache.delete(key);
  };
  useEffect(() => () => { for (const [k, e] of [...cache]) drop(k, e); engine.earthView = null; },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);

  /** The tile if it is here; otherwise start fetching it (when a download slot is free) and return what there is. */
  const request = (stack: Stack, day: string, tile: Tile, now: number): Entry | null => {
    const key = `${stack.source.id}:${day}:${tileKey(tile)}`;
    const had = cache.get(key);
    if (had) {
      had.used = now;
      if (had.state !== 'failed' || now - had.failedAt < RETRY_MS) return had;
      cache.delete(key);
    }
    if (st.current.loading >= MAX_LOADING) return null;
    const e: Entry = { tile, mesh: null, state: 'loading', used: now, failedAt: 0, fade: { value: 0 }, target: 0 };
    cache.set(key, e);
    st.current.loading++;
    loader.load(stack.source.url(tile, day), (tex) => {
      st.current.loading--;
      if (cache.get(key) !== e) { tex.dispose(); return; }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      freeAfterUpload(tex);
      const mat = new THREE.ShaderMaterial({
        vertexShader: BODY_VERT, fragmentShader: TILE_FRAG,
        uniforms: { sunDir: { value: sunDir }, sunAt: shade.sunAt, caster: shade.caster, map: { value: tex }, fade: e.fade, opacity: stack.opacity, nightSide: { value: stack.night ? 1 : 0 }, nightGround: stack.dark, gain: stack.gain, lift: { value: 0 } },
        depthTest: false, depthWrite: false,
        // Colors arrive already multiplied by their strength, so one tile can both cover (by day) and add light (by night).
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      });
      e.mesh = new THREE.Mesh(tileGeometry(tile), mat);
      e.mesh.renderOrder = stack.order + tile.z * 0.01;
      e.mesh.frustumCulled = false;
      e.mesh.visible = false;
      group.current?.add(e.mesh);
      e.state = 'ready';
    }, undefined, () => { st.current.loading--; e.state = 'failed'; e.failedAt = performance.now(); });
    return e;
  };

  // Terrain heights, fetched for the ground pictures once the camera is close enough for relief to show.
  const heights = useMemo(() => new Map<string, Heights>(), []);
  const pixels = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = TILE_PX;
    return c.getContext('2d', { willReadFrequently: true });
  }, []);
  const heightsFor = (t: Tile, now: number): Heights | null => {
    const key = tileKey(t), had = heights.get(key);
    if (had) { had.used = now; return had; }
    if (!pixels || st.current.heightsLoading >= 4) return null;
    const h: Heights = { state: 'loading', meters: null, used: now };
    heights.set(key, h);
    st.current.heightsLoading++;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      st.current.heightsLoading--;
      try {
        pixels.clearRect(0, 0, TILE_PX, TILE_PX);
        pixels.drawImage(img, 0, 0, TILE_PX, TILE_PX);
        h.meters = decodeTerrarium(pixels.getImageData(0, 0, TILE_PX, TILE_PX).data);
        h.state = 'ready';
      } catch { h.state = 'failed'; }
    };
    img.onerror = () => { st.current.heightsLoading--; h.state = 'failed'; };
    img.src = terrainUrl(t);
    return h;
  };
  /** Raise a ground tile to the terrain once its heights are here. Until then it lies flat on the globe. */
  const raise = (stack: Stack, e: Entry, now: number) => {
    if (e.raised || !e.mesh) return;
    const src = reliefSource(e.tile);
    if (!src) return;
    const h = heightsFor(src.tile, now);
    if (h?.state !== 'ready' || !h.meters) return;
    const meters = h.meters;
    e.mesh.geometry.dispose();
    e.mesh.geometry = tileGeometry(e.tile, (u, v) => sampleHeight(meters, src.u0 + u * src.span, src.v0 + v * src.span) / 1000);
    const m = e.mesh.material as THREE.ShaderMaterial;
    m.depthTest = true;
    m.depthWrite = true;
    m.side = THREE.DoubleSide;
    m.uniforms.lift.value = 0.004 + (e.tile.z - RELIEF_MIN_Z) * 0.0005 + (stack === stacks.aerial ? 0.006 : 0);
    m.needsUpdate = true;
    e.raised = true;
  };
  /** Terrain height in km at a place, from the finest height tile already here (0 when none is). */
  const heightAt = (lon: number, lat: number): number => {
    for (let z = TERRAIN_MAX_Z; z >= RELIEF_MIN_Z - 2; z--) {
      const { x, y } = mercatorXY(lon, lat, z), h = heights.get(tileKey({ z, x: Math.floor(x), y: Math.floor(y) }));
      if (h?.meters) return sampleHeight(h.meters, x - Math.floor(x), y - Math.floor(y)) / 1000;
    }
    return 0;
  };

  /**
   * Bring a stack's tiles on screen: every wanted tile that is here, a coarser stand-in for each that is
   * not, and the tiles shown before for as long as anything wanted is still on its way.
   */
  const arrange = (stack: Stack, day: string, wanted: Tile[], under: Tile[], now: number): boolean => {
    const next = new Set<Entry>();
    let waiting = false;
    for (const t of under) { const e = request(stack, day, t, now); if (e?.state === 'ready') next.add(e); }
    for (const t of wanted) {
      const e = request(stack, day, t, now);
      if (e?.state === 'ready') { next.add(e); if (e.fade.value < 1) waiting = true; continue; }
      if (!e || e.state === 'loading') waiting = true;
      for (let up = parentTile(t); up; up = parentTile(up)) {
        const a = cache.get(`${stack.source.id}:${day}:${tileKey(up)}`);
        if (a?.state === 'ready') { next.add(a); break; }
      }
    }
    for (const e of next) { e.target = 1; e.mesh!.visible = true; e.used = now; stack.shown.add(e); if (stack.land) raise(stack, e, now); }
    // What was on screen stays until its replacements have fully arrived, then fades away.
    if (!waiting) for (const e of stack.shown) if (!next.has(e)) e.target = 0;
    return !waiting && next.size > 0;
  };
  const clear = (stack: Stack) => { for (const e of stack.shown) e.target = 0; };

  useFrame((_, dt) => {
    const s = st.current, app = useApp.getState(), now = performance.now();
    for (const stack of Object.values(stacks))
      for (const e of stack.shown) {
        const step = Math.min(dt, 0.1) * FADE_PER_SEC;
        e.fade.value = e.target ? Math.min(1, e.fade.value + step) : Math.max(0, e.fade.value - step);
        if (!e.target && e.fade.value === 0) { e.mesh!.visible = false; stack.shown.delete(e); }
      }
    if (s.frame++ % 4) return;
    const off = () => {
      clear(stacks.daily); clear(stacks.ground); clear(stacks.aerial); clear(stacks.night); engine.earthView = null; engine.earthTileOpacity = 0; engine.groundHeightKm = 0; engine.earthRelief = false;
      // Away from Earth for a while: the tiles and terrain heights are given back.
      if (!s.offSince) s.offSince = now;
      else if (now - s.offSince > OFF_KEEP_MS && (cache.size || heights.size)) {
        for (const stack of Object.values(stacks)) stack.shown.clear();
        for (const [k, e] of [...cache]) if (e.state !== 'loading') drop(k, e);
        heights.clear();
      }
    };

    // Where the camera is over the turning Earth, and how big Earth is on screen.
    const c = relToCamera('earth');
    const p = apply(engine.earthFixed, [-c[0], -c[1], -c[2]]), r = length(p);
    const radiusPx = (R_EARTH_EQ_KM / Math.max(r, 1)) * (engine.view.heightPx / (2 * Math.tan(engine.view.fovRad / 2)));
    const whole = opacityForSize(radiusPx);
    if (!app.layers.earthDetail || engine.cam.mode !== 'orbit' || radiusPx < 3 || r < 1) { off(); return; }
    const onEarth = engine.cam.focus === 'earth';
    // The tiles are chosen round the spot the camera is looking at: straight below it, or ahead of it when it leans.
    const leaning = onEarth && engine.tiltNow > 0.02;
    const ce = Math.cos(engine.cam.el);
    const q = leaning ? apply(engine.earthFixed, [ce * Math.cos(engine.cam.az), ce * Math.sin(engine.cam.az), Math.sin(engine.cam.el)]) : [p[0] / r, p[1] / r, p[2] / r];
    const lon = Math.atan2(q[1], q[0]);
    const lat = Math.atan(Math.tan(Math.asin(Math.max(-1, Math.min(1, q[2])))) / (1 - WGS84_F) ** 2);
    // Heights are measured from the ground at the spot looked at, which the camera rides up and down with.
    const ground = length(geodeticToEarthFixed(lat, lon)), alt = Math.max(0.05, (leaning ? engine.cam.dist : r - engine.groundLiftKm) - ground);
    engine.groundHeightKm = onEarth ? heightAt(lon, lat) : 0;
    // Looking straight down at Earth the view is a patch under the camera; aimed elsewhere it can take in everything out to the horizon.
    const fov = onEarth ? engine.view.fovRad : Math.PI * 0.9, aspect = size.width / Math.max(1, size.height);
    const level = levelExact(alt, lat, engine.view.fovRad, engine.view.heightPx);
    // Where the zoom is heading: its tiles are fetched while the camera is still on its way.
    const aimAlt = onEarth ? Math.max(0.05, engine.cam.targetDist - ground) : alt;
    const aimLevel = levelExact(aimAlt, lat, engine.view.fovRad, engine.view.heightPx);
    const steady = !app.playing || RATES[app.rateIndex].rate <= 3600;
    const clockDay = utcDay(engine.tt), today = new Date().toISOString().slice(0, 10);
    const us = inUnitedStates(lat, lon);
    const plan = clockDay ? planImagery(level, clockDay, today, app.layers.clouds, steady, us) : null;
    if (!plan) { off(); return; }
    s.offSince = 0;
    const aim = Math.abs(aimLevel - level) > 0.5 && clockDay ? planImagery(aimLevel, clockDay, today, app.layers.clouds, steady, us) : null;
    // Leaning, the view runs on toward the horizon: a wider ring of coarser tiles covers the distance.
    const view = (z: number, minZ: number): Tile[] => {
      const near = visibleTiles(lon, lat, alt, leaning ? fov * 1.6 : fov, aspect, z, PER_VIEW);
      if (!leaning) return near;
      // Two rings, each coarser and wider, reach to the horizon, so raised ground does not end in a cliff.
      const far = Math.max(minZ, z - 6), mid = Math.max(minZ, z - 3);
      return [...(far < mid ? visibleTiles(lon, lat, alt * 80, fov * 1.6, aspect, far, 20) : []), ...(mid < z ? visibleTiles(lon, lat, alt * 10, fov * 1.6, aspect, mid, 24) : []), ...near];
    };
    const ahead = (stack: Stack, day: string, z: number, aimZ: number | undefined) => {
      // One level coarser round the view (ready for zooming out and as a stand-in), then the level being zoomed toward.
      if (z > stack.source.minZ) for (const t of visibleTiles(lon, lat, alt * 2, fov, aspect, z - 1, PER_VIEW)) request(stack, day, t, now);
      if (aimZ !== undefined && aimZ !== z) for (const t of visibleTiles(lon, lat, aimAlt, fov, aspect, aimZ, PER_VIEW)) request(stack, day, t, now);
    };

    // Close in, only one side of the terminator is in view: daylight pictures are not fetched over the night side, nor night lights over the day side.
    const sunUp = (-c[0] * sunDir.x - c[1] * sunDir.y - c[2] * sunDir.z) / r;
    const small = onEarth && level > 6, dayHere = !(small && sunUp < -0.3), nightHere = !(small && sunUp > 0.35);
    if (plan.night && nightHere) {
      stacks.night.opacity.value = whole * plan.night.opacity;
      // The lights are far coarser than the ground close in: turned down there, they glow over the land instead of whiting it out.
      stacks.night.gain.value = 1.5 * 0.5 ** (0.9 * Math.max(0, Math.min(6, level - 8.5)));
      // ...and the land itself is shown a little more, so streets and fields can be made out in the glow.
      stacks.ground.dark.value = stacks.aerial.dark.value = 1 + 1.4 * Math.max(0, Math.min(1, (level - 11) / 3));
      arrange(stacks.night, '', view(plan.night.z, NIGHT.minZ), [], now);
      ahead(stacks.night, '', plan.night.z, aim?.night?.z);
    } else clear(stacks.night);
    if (plan.daily && dayHere) {
      const under = plan.daily.z > UNDERLAY_Z ? visibleTiles(lon, lat, 1e6, Math.PI * 0.9, aspect, UNDERLAY_Z, 16) : [];
      stacks.daily.opacity.value = whole;
      arrange(stacks.daily, plan.daily.day, view(plan.daily.z, DAILY.minZ), under, now);
      ahead(stacks.daily, plan.daily.day, plan.daily.z, aim?.daily?.z);
    } else clear(stacks.daily);
    let covered = false;
    if (plan.aerial) {
      stacks.aerial.opacity.value = whole * plan.aerial.opacity;
      // Once the aerial pictures cover the view completely, the map beneath them is not drawn.
      covered = arrange(stacks.aerial, '', view(plan.aerial.z, USGS.minZ), [], now) && plan.aerial.opacity === 1;
      ahead(stacks.aerial, '', plan.aerial.z, aim?.aerial?.z);
    } else clear(stacks.aerial);
    if (plan.ground && covered) clear(stacks.ground);
    else if (plan.ground) {
      stacks.ground.opacity.value = whole * plan.ground.opacity;
      arrange(stacks.ground, '', view(plan.ground.z, S2_CLOUDLESS.minZ), [], now);
      ahead(stacks.ground, '', plan.ground.z, aim?.ground?.z);
    } else {
      clear(stacks.ground);
      // Heading for the ground from far up: start on its tiles before the camera gets there.
      if (aim?.ground) for (const t of visibleTiles(lon, lat, aimAlt, fov, aspect, aim.ground.z, PER_VIEW)) request(stacks.ground, '', t, now);
    }
    let raised = false;
    for (const e of stacks.ground.shown) if (e.raised) { raised = true; break; }
    for (const e of stacks.aerial.shown) if (e.raised) { raised = true; break; }
    engine.earthRelief = raised;
    if (heights.size > 90) {
      const old = [...heights].filter(([, h]) => h.state !== 'loading').sort((a, b) => a[1].used - b[1].used);
      for (const [k] of old.slice(0, heights.size - 90)) heights.delete(k);
    }
    engine.earthTileOpacity = stacks.daily.shown.size || stacks.ground.shown.size ? whole : 0;
    const nightDrawn = stacks.night.shown.size > 0 && (plan.night?.opacity ?? 0) > 0;
    const drawn = whole > 0.02 && plan.note && (nightDrawn || stacks.daily.shown.size > 0 || (stacks.ground.shown.size > 0 && (plan.ground?.opacity ?? 0) > 0));
    // Over the night side, close in, the night lights are the only pictures on screen.
    const groundDrawn = stacks.ground.shown.size > 0 && (plan.ground?.opacity ?? 0) > 0;
    const relief = raised ? `. ${TERRAIN_CREDIT}` : '';
    engine.earthView = !drawn ? null : !dayHere && nightDrawn
      ? { note: groundDrawn ? 'night lights composited from 2016, over daytime ground shown very faintly (not a night photograph)' : 'night lights composited from 2016', credit: (groundDrawn ? plan.credit : NIGHT.credit) + relief, source: NIGHT.label }
      : { note: raised ? `${plan.note}; terrain at true height` : plan.note, credit: plan.credit + relief, source: plan.source };

    if (cache.size > KEEP) {
      const onScreen = new Set<Entry>([...stacks.daily.shown, ...stacks.ground.shown, ...stacks.aerial.shown, ...stacks.night.shown]);
      const old = [...cache].filter(([, e]) => e.state !== 'loading' && !onScreen.has(e)).sort((a, b) => a[1].used - b[1].used);
      for (const [k, e] of old.slice(0, cache.size - KEEP)) drop(k, e);
    }
  });
  return <group ref={group} />;
}
