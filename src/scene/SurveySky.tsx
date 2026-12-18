/**
 * The survey sky: an all-sky survey drawn from tiles that get finer as the field of view narrows,
 * so the background stays sharp when zooming in. Tiles are HiPS tiles served by CDS, Strasbourg.
 *
 * Visible light only fills in detail once the view is narrowed (the wide view is the Milky Way
 * panorama). Every other wavelength replaces the whole background at any field of view. Surveys laid
 * out in galactic coordinates are turned into place as a whole.
 */
import { parallelOr } from '../detail';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { MEMORY } from '../memory';
import { freeAfterUpload } from './geometry';
import { KPC_KM, PC_KM } from '../core/constants';
import { ICRS_TO_GALACTIC } from '../core/frames';
import { GAL_TO_ICRS } from '../core/galactic';
import { apply, type Vec3 } from '../core/vec';
import { engine } from '../engine';
import { hipsTileUrl, orderForPixel, tilePoint, tilesInCone } from '../sky/healpix';
import { SURVEYS, type Survey } from '../sky/surveys';
import { useApp } from '../state/store';

const R = 4.4e8;
const MAX_TILES = MEMORY.surveyTiles;
const MAX_LOADING = parallelOr(10);
/** Turns tile positions given in galactic axes into the scene's ICRS axes. */
const GALACTIC_TURN = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(
  GAL_TO_ICRS[0], GAL_TO_ICRS[1], GAL_TO_ICRS[2], 0,
  GAL_TO_ICRS[3], GAL_TO_ICRS[4], GAL_TO_ICRS[5], 0,
  GAL_TO_ICRS[6], GAL_TO_ICRS[7], GAL_TO_ICRS[8], 0,
  0, 0, 0, 1,
));
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

interface Tile { mesh: THREE.Mesh; lastUsed: number; state: 'new' | 'loading' | 'ready' | 'failed'; /** Thrown away (perhaps before its picture arrived). */ gone?: boolean }
/** How long a hidden survey's tiles are kept, in case it is switched straight back on. */
const HIDDEN_KEEP_MS = 20_000;

function tileGeometry(order: number, npix: number): THREE.BufferGeometry {
  const n = order <= 1 ? 16 : order <= 3 ? 8 : order <= 6 ? 4 : 2;
  const pos = new Float32Array((n + 1) * (n + 1) * 3), uv = new Float32Array((n + 1) * (n + 1) * 2);
  const idx: number[] = [];
  for (let j = 0, k = 0; j <= n; j++)
    for (let i = 0; i <= n; i++, k++) {
      const p = tilePoint(order, npix, i / n, j / n);
      pos[k * 3] = p[0] * R; pos[k * 3 + 1] = p[1] * R; pos[k * 3 + 2] = p[2] * R;
      // HiPS tile images run with HEALPix y across and x down.
      uv[k * 2] = j / n; uv[k * 2 + 1] = 1 - i / n;
    }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i, b = a + 1, d = a + n + 1, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function SurveySky() {
  const on = useApp((s) => s.layers.survey);
  const id = useApp((s) => s.survey);
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const group = useMemo(() => new THREE.Group(), []);
  const tiles = useMemo(() => new Map<string, Tile>(), []);
  const loader = useMemo(() => new THREE.TextureLoader().setCrossOrigin('anonymous'), []);
  const state = useMemo(() => ({ frame: 0, loading: 0, hiddenSince: 0 }), []);
  // Behind a whole-sky survey the sky is black: where a survey has no data (or a tile has yet to arrive),
  // the visible-light panorama must not show through and pass for part of it.
  const backdrop = useMemo(() => {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(R, 24, 12),
      new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor }),
    );
    m.frustumCulled = false;
    m.renderOrder = -9.5;
    return m;
  }, []);
  useEffect(() => { group.add(backdrop); return () => { group.remove(backdrop); backdrop.geometry.dispose(); (backdrop.material as THREE.Material).dispose(); }; }, [group, backdrop]);

  // Changing survey throws the old tiles away.
  useEffect(() => {
    if ((SURVEYS[id] as Survey).frame === 'galactic') group.quaternion.copy(GALACTIC_TURN);
    else group.quaternion.identity();
  }, [id, group]);
  const clear = useMemo(() => () => {
    for (const t of tiles.values()) { t.gone = true; (t.mesh.material as THREE.MeshBasicMaterial).map?.dispose(); (t.mesh.material as THREE.Material).dispose(); t.mesh.geometry.dispose(); group.remove(t.mesh); }
    tiles.clear();
  }, [tiles, group]);
  useEffect(() => clear, [id, clear]);

  useFrame(() => {
    const cam = engine.cam, survey: Survey = SURVEYS[id];
    const p = engine.system.graph.relative(cam.focus, 'sun');
    const fromSun = Math.hypot(p[0] + engine.camOffset[0], p[1] + engine.camOffset[1], p[2] + engine.camOffset[2]);
    // Only near the Sun, where this is the sky we see; visible light only through a narrowed field of view.
    const fade = (survey.wholeSky ? 1 : smooth(32, 16, cam.fov)) * (1 - smooth(300 * PC_KM, 3 * KPC_KM, fromSun));
    group.visible = on && fade > 0.002;
    // A survey that shows starlight carries its own stars; over the others the catalog's dots stay as landmarks.
    engine.view.surveyFade = group.visible && survey.stars ? fade : 0;
    engine.view.surveyShown = group.visible;
    // A survey that has been off screen for a while gives its tiles back.
    if (!group.visible) {
      const now = performance.now();
      if (!state.hiddenSince) state.hiddenSince = now;
      else if (tiles.size && now - state.hiddenSince > HIDDEN_KEEP_MS) clear();
      return;
    }
    state.hiddenSince = 0;
    backdrop.visible = survey.wholeSky;
    (backdrop.material as THREE.MeshBasicMaterial).opacity = fade;
    state.frame++;
    const d = engine.camDir, icrs: Vec3 = [-d[0], -d[1], -d[2]];
    // Tiles are picked in the survey's own frame.
    const look = survey.frame === 'galactic' ? apply(ICRS_TO_GALACTIC, icrs) : icrs;
    const radius = Math.atan(Math.tan(engine.view.fovRad / 2) * Math.hypot(1, size.width / size.height));
    const top = orderForPixel(engine.view.fovRad / (engine.view.heightPx * 1.25), survey.tileWidth, survey.maxOrder);
    const wanted: { key: string; order: number; npix: number; rank: number }[] = [];
    for (let order = Math.max(0, top - 4); order <= top; order++)
      for (const npix of tilesInCone(order, look, radius)) wanted.push({ key: `${order}/${npix}`, order, npix, rank: order });
    for (const t of tiles.values()) t.mesh.visible = false;
    for (const w of wanted) {
      let t = tiles.get(w.key);
      if (!t) {
        const mat = new THREE.MeshBasicMaterial({
          depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, transparent: false,
          // Blended, but kept in the opaque pass so it stays behind the Roman images and the planets.
          blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        });
        const mesh = new THREE.Mesh(tileGeometry(w.order, w.npix), mat);
        mesh.frustumCulled = false;
        mesh.visible = false;
        mesh.renderOrder = -9 + w.order * 0.01;
        group.add(mesh);
        t = { mesh, lastUsed: 0, state: 'new' };
        tiles.set(w.key, t);
      }
      t.lastUsed = state.frame;
      const tile = t;
      if (tile.state === 'new' && state.loading < MAX_LOADING) {
        tile.state = 'loading';
        state.loading++;
        loader.load(
          hipsTileUrl(survey.url, w.order, w.npix, survey.ext),
          (tex) => {
            state.loading--;
            if (tile.gone) { tex.dispose(); return; }
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
            freeAfterUpload(tex);
            const m = tile.mesh.material as THREE.MeshBasicMaterial;
            m.map = tex; m.needsUpdate = true;
            tile.state = 'ready';
          },
          undefined,
          () => { tile.state = 'failed'; state.loading--; },
        );
      }
      if (tile.state === 'ready') {
        tile.mesh.visible = true;
        const m = tile.mesh.material as THREE.MeshBasicMaterial;
        m.opacity = fade;
        m.color.setScalar(survey.gain);
      }
    }
    if (tiles.size > MAX_TILES) {
      const old = [...tiles.entries()].filter(([, t]) => t.lastUsed !== state.frame && t.state !== 'loading').sort((a, b) => a[1].lastUsed - b[1].lastUsed);
      for (const [key, t] of old.slice(0, tiles.size - MAX_TILES)) {
        t.gone = true;
        (t.mesh.material as THREE.MeshBasicMaterial).map?.dispose();
        t.mesh.geometry.dispose();
        (t.mesh.material as THREE.Material).dispose();
        group.remove(t.mesh);
        tiles.delete(key);
      }
    }
  }, -5);

  return <primitive object={group} />;
}
