/**
 * The detailed sky: an all-sky survey drawn from tiles that get finer as the field of view narrows,
 * so the background stays sharp when zooming in. Tiles are HiPS tiles served by CDS, Strasbourg.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { KPC_KM, PC_KM } from '../core/constants';
import type { Vec3 } from '../core/vec';
import { engine } from '../engine';
import { hipsTileUrl, orderForPixel, tilePoint, tilesInCone } from '../sky/healpix';
import { SURVEYS } from '../sky/surveys';
import { useApp } from '../state/store';

const R = 4.4e8;
const MAX_TILES = 260;
const MAX_LOADING = 10;
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

interface Tile { mesh: THREE.Mesh; lastUsed: number; state: 'new' | 'loading' | 'ready' | 'failed' }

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
  const state = useMemo(() => ({ frame: 0, loading: 0 }), []);

  // Changing survey throws the old tiles away.
  useEffect(() => () => {
    for (const t of tiles.values()) { (t.mesh.material as THREE.MeshBasicMaterial).map?.dispose(); t.mesh.geometry.dispose(); group.remove(t.mesh); }
    tiles.clear();
  }, [id, tiles, group]);

  useFrame(() => {
    const cam = engine.cam, survey = SURVEYS[id];
    const p = engine.system.graph.relative(cam.focus, 'sun');
    const fromSun = Math.hypot(p[0] + engine.camOffset[0], p[1] + engine.camOffset[1], p[2] + engine.camOffset[2]);
    // Only through a narrowed field of view, and only near the Sun, where this is the sky we see.
    const fade = smooth(32, 16, cam.fov) * (1 - smooth(300 * PC_KM, 3 * KPC_KM, fromSun));
    group.visible = on && fade > 0.002;
    engine.view.surveyFade = group.visible ? fade : 0;
    if (!group.visible) return;
    state.frame++;
    const d = engine.camDir, look: Vec3 = [-d[0], -d[1], -d[2]];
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
          depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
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
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
            const m = tile.mesh.material as THREE.MeshBasicMaterial;
            m.map = tex; m.needsUpdate = true;
            tile.state = 'ready';
            state.loading--;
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
