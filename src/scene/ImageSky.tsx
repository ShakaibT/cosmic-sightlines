/**
 * Roman's released images on the celestial sphere.
 *
 * Each image is a set of Deep Zoom tiles. A tile becomes a small grid mesh whose vertices are placed
 * on the sky through the image's own astrometry (gnomonic projection), so the patch has its true
 * position, size, orientation and shape. Tiles are chosen by how many screen pixels the image covers
 * and only around the centre of the view, so zooming from the whole sky down to single pixels loads
 * a bounded number of tiles.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { PC_KM } from '../core/constants';
import { raDecToVec } from '../core/frames';
import { ARCSEC, DEG, type Vec3 } from '../core/vec';
import { engine, MAX_RENDER_DISTANCE, relToCamera } from '../engine';
import { shown, useImages, type SkyImage } from '../images/catalog';
import { dziLevelSize, dziMaxLevel, dziTileRect , tileUrl, TILE_PROXY } from '../images/wcs';
import { useApp } from '../state/store';
import { placement } from './Anchored';

/** Render-space radius of the image shell: in front of the Milky Way panorama and the sky overlays. */
const R = 4.0e8;
const BASE_LEVEL = 9; // at most 512 px on the long side: always loaded, a handful of tiles per image
const GRID = 8;
const MAX_TILES_IN_VIEW = 96;
const MAX_CACHED = 320;
const MAX_LOADING = 8;

interface Tile { mesh: THREE.Mesh; level: number; lastUsed: number; ready: boolean }
const loader = new THREE.TextureLoader();

class TileSet {
  readonly group = new THREE.Group();
  private readonly tiles = new Map<string, Tile>();
  private loading = 0;
  private readonly top: number;
  private readonly deepest: number;

  /** @param rank position among all images from largest to smallest on the sky: smaller frames draw over larger ones. */
  constructor(private readonly im: SkyImage, private readonly maxAnisotropy: number, private readonly rank = 0) {
    const t = im.m.tiles!;
    this.top = dziMaxLevel(t);
    // Levels beyond the local mirror exist only where the tile route does.
    this.deepest = t.local || TILE_PROXY ? this.top : Math.min(this.top, t.mirroredMaxLevel ?? 0);
    this.group.position.set(im.dir[0] * R, im.dir[1] * R, im.dir[2] * R);
  }

  private url(level: number, col: number, row: number): string {
    const t = this.im.m.tiles!;
    return tileUrl(this.im.id, t, level, col, row);
  }

  private create(level: number, col: number, row: number): Tile {
    const t = this.im.m.tiles!, wcs = this.im.wcs!, c = this.im.dir;
    const { scale } = dziLevelSize(t, level);
    const rect = dziTileRect(t, level, col, row);
    const pos = new Float32Array((GRID + 1) * (GRID + 1) * 3), uv = new Float32Array((GRID + 1) * (GRID + 1) * 2);
    const idx: number[] = [];
    for (let j = 0, k = 0; j <= GRID; j++)
      for (let i = 0; i <= GRID; i++, k++) {
        const x = Math.min(t.width, (rect.x0 + ((rect.x1 - rect.x0) * i) / GRID) * scale);
        const y = Math.min(t.height, (rect.y0 + ((rect.y1 - rect.y0) * j) / GRID) * scale);
        const v = wcs.pixelToVec(x, y);
        // Stored relative to the image centre so float32 keeps sub-pixel precision at full zoom.
        pos[k * 3] = (v[0] - c[0]) * R; pos[k * 3 + 1] = (v[1] - c[1]) * R; pos[k * 3 + 2] = (v[2] - c[2]) * R;
        uv[k * 2] = i / GRID; uv[k * 2 + 1] = 1 - j / GRID;
      }
    for (let j = 0; j < GRID; j++)
      for (let i = 0; i < GRID; i++) {
        const a = j * (GRID + 1) + i, b = a + 1, d = a + GRID + 1, e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: t.format === 'png', toneMapped: false });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = -4 + this.rank * 0.04 + level * 0.002;
    const tile: Tile = { mesh, level, lastUsed: 0, ready: false };
    this.loading++;
    loader.load(
      this.url(level, col, row),
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(4, this.maxAnisotropy);
        mat.map = tex;
        mat.needsUpdate = true;
        tile.ready = true;
        this.loading--;
      },
      undefined,
      () => { this.loading--; }, // a missing tile stays invisible; coarser levels show through
    );
    this.group.add(mesh);
    return tile;
  }

  /**
   * @param look unit vector at the centre of the screen
   * @param pxPerRad screen pixels per radian
   * @param viewRadius angular radius of the screen's corner from its centre, radians
   */
  update(look: Vec3, pxPerRad: number, viewRadius: number, frame: number): void {
    const t = this.im.m.tiles!, wcs = this.im.wcs!;
    const need = new Set<string>();
    const want = (level: number, x0: number, y0: number, x1: number, y1: number) => {
      const L = dziLevelSize(t, level);
      const c0 = Math.max(0, Math.floor(x0 / L.scale / t.tileSize)), c1 = Math.min(L.cols - 1, Math.floor(x1 / L.scale / t.tileSize));
      const r0 = Math.max(0, Math.floor(y0 / L.scale / t.tileSize)), r1 = Math.min(L.rows - 1, Math.floor(y1 / L.scale / t.tileSize));
      if ((c1 - c0 + 1) * (r1 - r0 + 1) > (useApp.getState().quality === 'low' ? MAX_TILES_IN_VIEW / 2 : MAX_TILES_IN_VIEW)) return false;
      for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) need.add(`${level}/${c}/${r}`);
      return true;
    };
    want(Math.min(BASE_LEVEL, this.deepest), 0, 0, t.width, t.height);

    // Finest useful level: one image pixel per screen pixel.
    let level = Math.min(this.deepest, Math.ceil(this.top - Math.log2(1 / (pxPerRad * wcs.pixelScale))));
    const centre = wcs.vecToPixel(look);
    const sep = Math.acos(Math.max(-1, Math.min(1, look[0] * this.im.dir[0] + look[1] * this.im.dir[1] + look[2] * this.im.dir[2])));
    if (centre && level > BASE_LEVEL && sep < viewRadius + this.im.sizeRad && viewRadius < 1.2) {
      const r = Math.tan(viewRadius) / wcs.pixelScale; // screen-corner distance in full-resolution pixels
      const x0 = Math.max(0, centre[0] - r), x1 = Math.min(t.width, centre[0] + r), y0 = Math.max(0, centre[1] - r), y1 = Math.min(t.height, centre[1] + r);
      if (x1 > x0 && y1 > y0) {
        while (level > BASE_LEVEL && !want(level, x0, y0, x1, y1)) level--;
        // The level two steps coarser fills in quickly while the fine tiles arrive.
        if (level - 2 > BASE_LEVEL) want(level - 2, x0, y0, x1, y1);
      }
    } else level = BASE_LEVEL;

    for (const key of need) {
      let tile = this.tiles.get(key);
      if (!tile && this.loading < MAX_LOADING) {
        const [l, c, r] = key.split('/').map(Number);
        this.tiles.set(key, (tile = this.create(l, c, r)));
      }
      if (tile) tile.lastUsed = frame;
    }
    for (const tile of this.tiles.values()) tile.mesh.visible = tile.ready && tile.level <= level;

    if (this.tiles.size > MAX_CACHED) {
      const old = [...this.tiles.entries()].filter(([k, v]) => !need.has(k) && v.level !== BASE_LEVEL).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
      for (const [key, tile] of old.slice(0, this.tiles.size - MAX_CACHED)) {
        this.group.remove(tile.mesh);
        tile.mesh.geometry.dispose();
        const m = tile.mesh.material as THREE.MeshBasicMaterial;
        m.map?.dispose();
        m.dispose();
        this.tiles.delete(key);
      }
    }
  }

  dispose(): void {
    for (const tile of this.tiles.values()) {
      tile.mesh.geometry.dispose();
      const m = tile.mesh.material as THREE.MeshBasicMaterial;
      m.map?.dispose();
      m.dispose();
    }
    this.tiles.clear();
  }
}

/** A closed or open line on the sky, stored relative to `centre` for precision. */
function skyLine(points: Vec3[], centre: Vec3, color: string, opacity: number, loop: boolean): THREE.Line {
  const pos = new Float32Array(points.length * 3);
  points.forEach((v, i) => { pos[i * 3] = (v[0] - centre[0]) * R; pos[i * 3 + 1] = (v[1] - centre[1]) * R; pos[i * 3 + 2] = (v[2] - centre[2]) * R; });
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });
  const line = loop ? new THREE.LineLoop(geom, mat) : new THREE.Line(geom, mat);
  line.frustumCulled = false;
  line.renderOrder = -2;
  return line;
}
const disposeTree = (o: THREE.Object3D) => o.traverse((c) => { const l = c as THREE.Line; l.geometry?.dispose(); (l.material as THREE.Material | undefined)?.dispose(); });

/** Unit vector offset from `c` by tangent-plane amounts east and north (radians). */
function offset(c: Vec3, east: number, north: number): Vec3 {
  const ra = Math.atan2(c[1], c[0]), dec = Math.asin(c[2]);
  const e: Vec3 = [-Math.sin(ra), Math.cos(ra), 0], n: Vec3 = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)];
  const v: Vec3 = [c[0] + east * e[0] + north * n[0], c[1] + east * e[1] + north * n[1], c[2] + east * e[2] + north * n[2]];
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
}
const square = (c: Vec3, cx: number, cy: number, w: number, h: number): Vec3[] =>
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => offset(c, (cx + (sx * w) / 2) * ARCSEC, (cy + (sy * h) / 2) * ARCSEC));

/**
 * Other instruments' fields of view, drawn north-up at the image centre for scale.
 * Sizes: Hubble WFC3/UVIS 162 x 162 arcsec, ACS/WFC 202 x 202 arcsec, JWST NIRCam two modules of
 * 2.2 x 2.2 arcmin, Moon 1896 arcsec across (sources in PLAN.md section 4.2).
 */
export const COMPARISONS = [
  { key: 'moon', label: 'Full Moon (1896″ across)', color: '#e8e8e8' },
  { key: 'acs', label: 'Hubble ACS/WFC (202″)', color: '#7df0d0' },
  { key: 'wfc3', label: 'Hubble WFC3/UVIS (162″)', color: '#4fc3a0' },
  { key: 'nircam', label: 'JWST NIRCam (2 × 2.2′)', color: '#ffb347' },
];
function comparisonLines(c: Vec3): THREE.Group {
  const g = new THREE.Group();
  const moon: Vec3[] = [];
  for (let a = 0; a < 360; a += 3) moon.push(offset(c, 948 * ARCSEC * Math.cos(a * DEG), 948 * ARCSEC * Math.sin(a * DEG)));
  g.add(skyLine(moon, c, '#e8e8e8', 0.8, true), skyLine(square(c, 0, 0, 202, 202), c, '#7df0d0', 0.9, true), skyLine(square(c, 0, 0, 162, 162), c, '#4fc3a0', 0.9, true));
  // The two NIRCam modules sit side by side; the gap between them is not drawn to a sourced value.
  g.add(skyLine(square(c, -66, 0, 132, 132), c, '#ffb347', 0.9, true), skyLine(square(c, 66, 0, 132, 132), c, '#ffb347', 0.9, true));
  return g;
}

function ImagePatch({ im, rank }: { im: SkyImage; rank: number }) {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const layers = useApp((s) => s.layers);
  const selected = useImages((s) => s.selected === im.id);
  const exposure = useImages((s) => (s.selected === im.id ? s.exposures[im.id]?.[s.exposureIndex] : undefined));
  const frame = useRef(0);

  const tiles = useMemo(() => (im.wcs && im.m.tiles ? new TileSet(im, gl.capabilities.getMaxAnisotropy(), rank) : null), [im, gl, rank]);
  useEffect(() => () => tiles?.dispose(), [tiles]);

  const group = useMemo(() => {
    const g = new THREE.Group();
    g.position.set(im.dir[0] * R, im.dir[1] * R, im.dir[2] * R);
    return g;
  }, [im]);
  const outline = useMemo(() => {
    if (im.wcs) return skyLine(im.wcs.outline(24), im.dir, im.color, 0.9, true);
    const ring: Vec3[] = [];
    for (let a = 0; a < 360; a += 6) ring.push(offset(im.dir, (im.sizeRad / 2) * Math.cos(a * DEG), (im.sizeRad / 2) * Math.sin(a * DEG)));
    return skyLine(ring, im.dir, im.color, 0.9, true);
  }, [im]);
  const compare = useMemo(() => comparisonLines(im.dir), [im]);
  const detectors = useMemo(() => {
    if (!exposure) return null;
    const g = new THREE.Group();
    for (const poly of Object.values(exposure.detectors)) {
      const pts: Vec3[] = [];
      for (let i = 0; i + 1 < poly.length; i += 2) pts.push(raDecToVec(poly[i] * DEG, poly[i + 1] * DEG));
      g.add(skyLine(pts, im.dir, '#ffffff', 0.85, true));
    }
    return g;
  }, [exposure, im]);
  useEffect(() => () => { if (detectors) disposeTree(detectors); }, [detectors]);

  useFrame(() => {
    if (!tiles) return;
    tiles.group.visible = layers.images;
    // Tile selection is cheap but not free; every fourth frame is plenty.
    if (!layers.images || frame.current++ % 4) return;
    const d = engine.camDir;
    const look: Vec3 = [-d[0], -d[1], -d[2]];
    const half = Math.tan(engine.view.fovRad / 2);
    const pxPerRad = (size.height * dpr) / (2 * half);
    const viewRadius = Math.atan(half * Math.hypot(1, size.width / size.height));
    tiles.update(look, pxPerRad, viewRadius, frame.current);
  });

  return (
    <>
      {tiles && <primitive object={tiles.group} />}
      <primitive object={group}>
        <primitive object={outline} visible={layers.footprints} />
        {selected && layers.compare && <primitive object={compare} />}
        {selected && layers.detectors && detectors && <primitive object={detectors} />}
      </primitive>
    </>
  );
}

/** Straight line from the telescope that took the selected image (Roman or Webb) to the target at its catalogued distance. */
function LineOfSight() {
  const im = useImages((s) => s.images.find((i) => i.id === s.selected));
  const on = useApp((s) => s.layers.lineOfSight);
  const craft = im?.telescope === 'JWST' ? 'jwst' : 'roman';
  const available = useApp((s) => s.available[craft]);
  const mode = useApp((s) => s.viewMode);
  const line = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3).setUsage(THREE.DynamicDrawUsage));
    const l = new THREE.Line(geom, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, depthWrite: false }));
    l.frustumCulled = false;
    return l;
  }, []);
  const visible = !!(im && im.telescope !== 'Hubble' && on && available && mode === 'orbit');
  useFrame(() => {
    line.visible = visible;
    if (!visible || !im) return;
    const a = placement(craft);
    // Far end: the target's 3D position if a distance is known, otherwise far along the direction.
    const sun = relToCamera('ssb');
    const dist = im.distanceKm ?? 1e6 * PC_KM;
    const node = `target:${im.id}`;
    // The target's own node once it exists: it stays put in the Galaxy while the Sun moves on.
    const t: Vec3 = engine.system.graph.has(node) ? relToCamera(node) : [sun[0] + im.dir[0] * dist, sun[1] + im.dir[1] * dist, sun[2] + im.dir[2] * dist];
    // Pulling the far end in along the line from the camera leaves its position on screen unchanged.
    const f = Math.min(engine.s, (MAX_RENDER_DISTANCE * 0.5) / Math.hypot(t[0], t[1], t[2]));
    const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.setXYZ(0, a.x, a.y, a.z);
    attr.setXYZ(1, t[0] * f, t[1] * f, t[2] * f);
    attr.needsUpdate = true;
  });
  return <primitive object={line} />;
}

export function ImageSky() {
  const images = useImages((s) => s.images);
  const only = useImages((s) => s.only);
  const tier = useApp((s) => s.tier);
  const rank = useMemo(() => new Map([...images].sort((a, b) => b.sizeRad - a.sizeRad).map((im, i) => [im.id, i])), [images]);
  // The patches show the sky as seen from the Sun's neighbourhood, so they are hidden from far outside it.
  return (
    <>
      <group visible={tier <= 3}>
        {images.map((im) => (
          <group key={im.id} visible={shown(im, only)}>
            <ImagePatch im={im} rank={rank.get(im.id) ?? 0} />
          </group>
        ))}
      </group>
      <LineOfSight />
    </>
  );
}
