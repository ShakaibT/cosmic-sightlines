/**
 * Roman's released images on the celestial sphere.
 *
 * Each image is a set of Deep Zoom tiles. A tile becomes a small grid mesh whose vertices are placed
 * on the sky through the image's own astrometry (gnomonic projection), so the patch has its true
 * position, size, orientation and shape. Tiles are chosen by how many screen pixels the image covers
 * and only around the center of the view, so zooming from the whole sky down to single pixels loads
 * a bounded number of tiles.
 */
import { isAway } from '../sky/blackholes';
import { parallelOr } from '../detail';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { PC_KM } from '../core/constants';
import { raDecToVec } from '../core/frames';
import { ARCSEC, DEG, type Vec3 } from '../core/vec';
import { engine, MAX_RENDER_DISTANCE, relToCamera } from '../engine';
import { shown, useImages, type SkyImage } from '../images/catalog';
import { dziLevelSize, dziMaxLevel, dziTileRect , tileUrl, tileWeight, TILE_PROXY } from '../images/wcs';
import { clipFor } from '../images/compare';
import { useApp } from '../state/store';
import { footprintOnSky, INSTRUMENTS, MOON_COLOR, MOON_DIAMETER_ARCSEC, offsetOnSky } from '../telescopes/footprints';
import { placement } from './Anchored';
import { freeAfterUpload } from './geometry';
import { MEMORY } from '../memory';

/** Render-space radius of the image shell: in front of the Milky Way panorama and the sky overlays. */
const R = 4.0e8;
const BASE_LEVEL = 9; // at most 512 px on the long side: loaded while the image is more than a speck in the view
const FLOOR_LEVEL = 7; // at most 128 px: always loaded, one small tile per image, so every image has something to show
/** An image smaller than this on screen (pixels) makes do with its floor tile. */
const BASE_FROM_PX = 96;
const GRID = 8;
const MAX_TILES_IN_VIEW = 96;
const MAX_LOADING = parallelOr(8);

interface Tile { mesh: THREE.Mesh; level: number; lastUsed: number; ready: boolean; /** What it counts for against the memory ceiling, in 512-pixel tiles. */ weight: number; /** Thrown away (perhaps before its picture arrived). */ gone?: boolean }
const loader = new THREE.TextureLoader();

/**
 * Lets a tile material be cut off at a vertical line on the screen, for the compare divider.
 * `clip.value` is (edge in drawing-surface pixels from the left, side): side +1 keeps what is left of the
 * edge, -1 what is right of it, 0 everything. All tiles of one image share one `clip`.
 */
function clipAtScreenEdge(mat: THREE.Material, clip: { value: THREE.Vector2 }): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uClip = clip;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec2 uClip;\nvoid main() {\n  if (uClip.y * (gl_FragCoord.x - uClip.x) > 0.0) discard;');
  };
  mat.customProgramCacheKey = () => 'image-tile-clip';
}

class TileSet {
  readonly group = new THREE.Group();
  private readonly tiles = new Map<string, Tile>();
  private loading = 0;
  private readonly top: number;
  private readonly deepest: number;
  private readonly floor: number;
  /** Every image's tiles count against one ceiling, so looking at many images in turn does not pile them all up. */
  private static readonly live = new Set<TileSet>();
  private static count = 0;
  /** Screen cut for the compare divider, shared by every tile of this image. */
  readonly clip = { value: new THREE.Vector2(0, 0) };

  /** @param rank position among all images from largest to smallest on the sky: smaller frames draw over larger ones. */
  constructor(private readonly im: SkyImage, private readonly maxAnisotropy: number, private readonly rank = 0) {
    const t = im.m.tiles!;
    this.top = dziMaxLevel(t);
    // Levels beyond the local mirror exist only where the tile route does.
    this.deepest = t.local || TILE_PROXY ? this.top : Math.min(this.top, t.mirroredMaxLevel ?? 0);
    this.floor = Math.min(FLOOR_LEVEL, this.deepest);
    this.group.position.set(im.dir[0] * R, im.dir[1] * R, im.dir[2] * R);
    TileSet.live.add(this);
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
        // Stored relative to the image center so float32 keeps sub-pixel precision at full zoom.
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
    clipAtScreenEdge(mat, this.clip);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = -4 + this.rank * 0.04 + level * 0.002;
    // Levels up to the 512-pixel copy are one small tile whatever the tile size; deeper tiles of a 1024-pixel pyramid hold four times the pixels.
    const tile: Tile = { mesh, level, lastUsed: 0, ready: false, weight: level > BASE_LEVEL ? tileWeight(t.tileSize) : 1 };
    this.loading++;
    TileSet.count += tile.weight;
    loader.load(
      this.url(level, col, row),
      (tex) => {
        this.loading--;
        if (tile.gone) { tex.dispose(); return; }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(4, this.maxAnisotropy);
        freeAfterUpload(tex);
        mat.map = tex;
        mat.needsUpdate = true;
        tile.ready = true;
      },
      undefined,
      () => { this.loading--; }, // a missing tile stays invisible; coarser levels show through
    );
    this.group.add(mesh);
    return tile;
  }

  /**
   * @param look unit vector at the center of the screen
   * @param pxPerRad screen pixels per radian
   * @param viewRadius angular radius of the screen's corner from its center, radians
   */
  update(look: Vec3, pxPerRad: number, viewRadius: number): void {
    const now = performance.now();
    const t = this.im.m.tiles!, wcs = this.im.wcs!;
    const need = new Set<string>();
    const want = (level: number, x0: number, y0: number, x1: number, y1: number) => {
      const L = dziLevelSize(t, level);
      const c0 = Math.max(0, Math.floor(x0 / L.scale / t.tileSize)), c1 = Math.min(L.cols - 1, Math.floor(x1 / L.scale / t.tileSize));
      const r0 = Math.max(0, Math.floor(y0 / L.scale / t.tileSize)), r1 = Math.min(L.rows - 1, Math.floor(y1 / L.scale / t.tileSize));
      // Larger tiles: fewer are allowed at once, with a quarter more than the plain ratio so a screen that 64 small tiles cover is still covered (5 by 5 large ones).
      const most = level > BASE_LEVEL ? Math.ceil((MAX_TILES_IN_VIEW / tileWeight(t.tileSize)) * (t.tileSize > 512 ? 1.25 : 1)) : MAX_TILES_IN_VIEW;
      if ((c1 - c0 + 1) * (r1 - r0 + 1) > (useApp.getState().quality === 'low' ? most / 2 : most)) return false;
      for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) need.add(`${level}/${c}/${r}`);
      return true;
    };
    want(this.floor, 0, 0, t.width, t.height);

    // Finest useful level: one image pixel per screen pixel.
    let level = Math.min(this.deepest, Math.ceil(this.top - Math.log2(1 / (pxPerRad * wcs.pixelScale))));
    const center = wcs.vecToPixel(look);
    const sep = Math.acos(Math.max(-1, Math.min(1, look[0] * this.im.dir[0] + look[1] * this.im.dir[1] + look[2] * this.im.dir[2])));
    // The 512-pixel copy, once the image is in or near the view and big enough on screen for it to matter.
    if (sep < viewRadius + this.im.sizeRad && this.im.sizeRad * pxPerRad > BASE_FROM_PX) want(Math.min(BASE_LEVEL, this.deepest), 0, 0, t.width, t.height);
    if (center && level > BASE_LEVEL && sep < viewRadius + this.im.sizeRad && viewRadius < 1.2) {
      const r = Math.tan(viewRadius) / wcs.pixelScale; // screen-corner distance in full-resolution pixels
      const x0 = Math.max(0, center[0] - r), x1 = Math.min(t.width, center[0] + r), y0 = Math.max(0, center[1] - r), y1 = Math.min(t.height, center[1] + r);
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
      if (tile) tile.lastUsed = now;
    }
    for (const tile of this.tiles.values()) tile.mesh.visible = tile.ready && tile.level <= level;

    if (TileSet.count > MEMORY.imageTiles) TileSet.trim(now);
  }

  private drop(key: string, tile: Tile): void {
    tile.gone = true;
    this.group.remove(tile.mesh);
    tile.mesh.geometry.dispose();
    const m = tile.mesh.material as THREE.MeshBasicMaterial;
    m.map?.dispose();
    m.dispose();
    this.tiles.delete(key);
    TileSet.count -= tile.weight;
  }

  /** Over the ceiling: throw away the tiles, of any image, that were needed longest ago. Each image's floor tile stays. */
  private static trim(now: number): void {
    const old: [TileSet, string, Tile][] = [];
    for (const set of TileSet.live)
      for (const [key, tile] of set.tiles) if (tile.level > set.floor && now - tile.lastUsed > 1500) old.push([set, key, tile]);
    old.sort((a, b) => a[2].lastUsed - b[2].lastUsed);
    const goal = MEMORY.imageTiles * 0.9;
    for (const [set, key, tile] of old) { if (TileSet.count <= goal) break; set.drop(key, tile); }
  }

  dispose(): void {
    for (const [key, tile] of [...this.tiles]) this.drop(key, tile);
    TileSet.live.delete(this);
  }
}

/** A closed or open line on the sky, stored relative to `center` for precision. */
function skyLine(points: Vec3[], center: Vec3, color: string, opacity: number, loop: boolean): THREE.Line {
  const pos = new Float32Array(points.length * 3);
  points.forEach((v, i) => { pos[i * 3] = (v[0] - center[0]) * R; pos[i * 3 + 1] = (v[1] - center[1]) * R; pos[i * 3 + 2] = (v[2] - center[2]) * R; });
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });
  const line = loop ? new THREE.LineLoop(geom, mat) : new THREE.Line(geom, mat);
  line.frustumCulled = false;
  line.renderOrder = -2;
  return line;
}
const disposeTree = (o: THREE.Object3D) => o.traverse((c) => { const l = c as THREE.Line; l.geometry?.dispose(); (l.material as THREE.Material | undefined)?.dispose(); });

/**
 * Camera fields of view and the full Moon's disk, for scale: every instrument's detector layout drawn
 * around one point. That point is the selected image's center, or the middle of the view when no image
 * is selected. Built once around a fixed direction and turned to wherever it is needed.
 */
const FOOTPRINT_HOME: Vec3 = [1, 0, 0];
function Footprints() {
  const on = useApp((s) => s.layers.compare);
  const tier = useApp((s) => s.tier);
  // At another star the Sun's sky, with its pictures, telescopes and pointing lines, is not the sky there.
  const away = useApp((s) => isAway(s.focus));
  const group = useMemo(() => {
    const g = new THREE.Group();
    const moon: Vec3[] = [];
    for (let a = 0; a < 360; a += 3) moon.push(offsetOnSky(FOOTPRINT_HOME, (MOON_DIAMETER_ARCSEC / 2) * ARCSEC * Math.cos(a * DEG), (MOON_DIAMETER_ARCSEC / 2) * ARCSEC * Math.sin(a * DEG)));
    g.add(skyLine(moon, FOOTPRINT_HOME, MOON_COLOR, 0.8, true));
    for (const inst of INSTRUMENTS)
      for (const poly of footprintOnSky(inst, FOOTPRINT_HOME)) g.add(skyLine(poly, FOOTPRINT_HOME, inst.color, 0.95, true));
    g.traverse((o) => { o.renderOrder = -1; });
    g.matrixAutoUpdate = false;
    return g;
  }, []);
  useEffect(() => () => disposeTree(group), [group]);
  useFrame(() => {
    group.visible = on && tier <= 3 && !away;
    if (!group.visible) return;
    const { selected, images } = useImages.getState();
    const im = selected ? images.find((i) => i.id === selected) : undefined;
    const d = engine.camDir;
    const c: Vec3 = im ? im.dir : [-d[0], -d[1], -d[2]];
    // Carry the home direction's (out, east, north) onto those of the wanted center.
    const ra = Math.atan2(c[1], c[0]), dec = Math.asin(Math.max(-1, Math.min(1, c[2])));
    group.matrix.set(
      c[0], -Math.sin(ra), -Math.sin(dec) * Math.cos(ra), c[0] * R,
      c[1], Math.cos(ra), -Math.sin(dec) * Math.sin(ra), c[1] * R,
      c[2], 0, Math.cos(dec), c[2] * R,
      0, 0, 0, 1,
    );
    group.matrixWorldNeedsUpdate = true;
  });
  return <primitive object={group} />;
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
    for (let a = 0; a < 360; a += 6) ring.push(offsetOnSky(im.dir, (im.sizeRad / 2) * Math.cos(a * DEG), (im.sizeRad / 2) * Math.sin(a * DEG)));
    return skyLine(ring, im.dir, im.color, 0.9, true);
  }, [im]);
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
    // While two images are compared, each is cut at the divider and the rest are hidden.
    const cut = clipFor(im.id, useImages.getState().compare, gl.domElement.width);
    tiles.clip.value.set(cut.edgePx, cut.side);
    tiles.group.visible = layers.images && cut.visible;
    // Tile selection is cheap but not free; every fourth frame is plenty.
    if (!layers.images || frame.current++ % 4) return;
    const d = engine.camDir;
    const look: Vec3 = [-d[0], -d[1], -d[2]];
    const half = Math.tan(engine.view.fovRad / 2);
    const pxPerRad = (size.height * dpr) / (2 * half);
    const viewRadius = Math.atan(half * Math.hypot(1, size.width / size.height));
    tiles.update(look, pxPerRad, viewRadius);
  });

  return (
    <>
      {tiles && <primitive object={tiles.group} />}
      <primitive object={group}>
        <primitive object={outline} visible={layers.footprints} />
        {selected && layers.detectors && detectors && <primitive object={detectors} />}
      </primitive>
    </>
  );
}

/** Straight line from the telescope that took the selected image (Roman or Webb) to the target at its catalogd distance. */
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
  const visible = !!(im && (im.telescope === 'Roman' || im.telescope === 'JWST') && on && available && mode === 'orbit');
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
  const pair = useImages((s) => (s.compare ? `${s.compare.a} ${s.compare.b}` : null));
  const tier = useApp((s) => s.tier);
  // At another star the Sun's sky, with its pictures, telescopes and pointing lines, is not the sky there.
  const away = useApp((s) => isAway(s.focus));
  const rank = useMemo(() => new Map([...images].sort((a, b) => b.sizeRad - a.sizeRad).map((im, i) => [im.id, i])), [images]);
  // The patches show the sky as seen from the Sun's neighborhood, so they are hidden from far outside it.
  return (
    <>
      <group visible={tier <= 3 && !away}>
        {images.map((im) => (
          <group key={im.id} visible={pair ? pair.split(' ').includes(im.id) : shown(im, only)}>
            <ImagePatch im={im} rank={rank.get(im.id) ?? 0} />
          </group>
        ))}
      </group>
      <Footprints />
      <LineOfSight />
    </>
  );
}
