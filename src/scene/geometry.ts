import { DETAIL } from '../detail';
import * as THREE from 'three';
import { LOW_RES, MID_RES, TILED } from './lowres.generated';
import type { Vec3 } from '../core/vec';
import { MEMORY } from '../memory';

/**
 * Unit sphere in a z-up frame with an equirectangular UV map.
 * Longitude 0 is +x. By default longitude increases with u (a map seen from outside: planets).
 * With `skyInside` the map is mirrored (u decreases with longitude), which is how an all-sky map
 * centerd on longitude 0 with longitude increasing to the left wraps when seen from inside.
 */
export function latLonSphere(segLon: number, segLat: number, skyInside = false): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= segLat; j++) {
    const lat = -Math.PI / 2 + (Math.PI * j) / segLat;
    for (let i = 0; i <= segLon; i++) {
      const lon = -Math.PI + (2 * Math.PI * i) / segLon;
      pos.push(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat));
      uv.push(skyInside ? 1 - i / segLon : i / segLon, j / segLat);
    }
  }
  const row = segLon + 1;
  for (let j = 0; j < segLat; j++)
    for (let i = 0; i < segLon; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function lineObject(points: Vec3[], color: string, opacity = 1, loop = false, depthTest = true): THREE.Line {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points.flat()), 3));
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest });
  const obj = loop ? new THREE.LineLoop(geom, mat) : new THREE.Line(geom, mat);
  obj.frustumCulled = false;
  return obj;
}

export function segmentsObject(points: Vec3[], color: string, opacity = 1): THREE.LineSegments {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points.flat()), 3));
  const obj = new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  obj.frustumCulled = false;
  return obj;
}

const imageLoader = new THREE.ImageLoader();
const cache = new Map<string, THREE.Texture>();
/** Textures still showing their small copy, and those whose full picture has been asked for. */
const small = new Set<string>(), asked = new Set<string>();
/** Resolves when a texture's first picture (small or full) is on it, or has failed. */
const firstPicture = new Map<string, Promise<void>>();

type Picture = ImageBitmap | HTMLImageElement;
const BITMAPS = typeof createImageBitmap === 'function' && typeof fetch === 'function';
/**
 * Fetch a picture for a texture. Where the browser can, it is decoded off the main thread (an ImageBitmap,
 * already flipped the way WebGL wants it), so handing even an 8192-pixel map to the graphics card does not
 * freeze the page while a JPEG is unpacked. Older browsers fall back to an ordinary image.
 */
export function loadPicture(url: string, crossOrigin = false, priority: 'high' | 'low' | 'auto' = 'auto'): Promise<Picture> {
  const plain = () => new Promise<Picture>((ok, fail) => { const l = crossOrigin ? new THREE.ImageLoader().setCrossOrigin('anonymous') : imageLoader; l.load(url, ok, undefined, () => fail(new Error(url))); });
  if (!BITMAPS) return plain();
  // The opening view's pictures are fetched at high priority and background ones at low, so a 12 MB map does not hold up what the first picture needs.
  return fetch(url, { ...(crossOrigin ? { mode: 'cors', credentials: 'omit' } : {}), ...(priority !== 'auto' ? { priority } : {}) } as RequestInit)
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`${r.status} ${url}`))))
    .then((b) => createImageBitmap(b, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
    .catch((e: Error) => (/^\d{3} /.test(e.message) ? Promise.reject(e) : plain()));
}
/** Put a fetched picture on a texture. A bitmap arrives already flipped, so the texture must not flip it again. */
export function setPicture(t: THREE.Texture, pic: Picture): void {
  const bitmap = typeof ImageBitmap !== 'undefined' && pic instanceof ImageBitmap;
  t.image = pic;
  t.flipY = !bitmap;
  // A decoded bitmap is four bytes a pixel in ordinary memory; once it is on the graphics card that copy is let go.
  t.onUpdate = bitmap ? () => { release(t, pic as ImageBitmap); } : null;
  t.needsUpdate = true;
}
function release(t: THREE.Texture, pic: ImageBitmap): void {
  t.onUpdate = null;
  if (t.image !== pic) return;
  (t.source as { data: unknown }).data = { width: pic.width, height: pic.height };
  pic.close();
}

/**
 * For a texture made from an ordinary image (a map or picture tile): once it is on the graphics card, let
 * go of the decoded image, which otherwise stays in memory for as long as the texture does.
 */
export function freeAfterUpload(t: THREE.Texture): void {
  t.onUpdate = () => {
    t.onUpdate = null;
    const im = t.image as { width: number; height: number } | null;
    if (!im) return;
    (t.source as { data: unknown }).data = { width: im.width, height: im.height };
    if (typeof HTMLImageElement !== 'undefined' && im instanceof HTMLImageElement) im.removeAttribute('src');
  };
}

/** The renderer, once there is one: needed to hand a large picture to the graphics card a strip at a time. */
let renderer: THREE.WebGLRenderer | null = null;
export function setTextureRenderer(r: THREE.WebGLRenderer | null): void { renderer = r; }
/** Uniforms showing each texture, so a sharper copy can take its place in all of them at once. */
const users = new Map<string, Set<{ value: THREE.Texture }>>();
/** A shader uniform holding a self-hosted texture. It is kept up to date when the texture is swapped for its full-size copy. */
export function textureUniform(file: string, color = true): { value: THREE.Texture } {
  return bindTexture({ value: loadTexture(file, color) }, file, color);
}
/** Point an existing uniform at a self-hosted texture, and keep it pointed at whichever copy is current. */
export function bindTexture<U extends { value: unknown }>(u: U, file: string, color = true): U & { value: THREE.Texture } {
  u.value = loadTexture(file, color);
  let set = users.get(file);
  if (!set) users.set(file, (set = new Set()));
  set.add(u as unknown as { value: THREE.Texture });
  return u as U & { value: THREE.Texture };
}

const STRIP_ROWS = 192;
/**
 * Replace a texture's small picture with a large one without freezing the page. Copying an 8192 x 4096
 * picture to the graphics card in one call takes about a fifth of a second, during which nothing moves;
 * here a second texture is filled a thin strip per frame and takes over only when it is complete.
 */
const swaps = new Map<string, Promise<void>>(), sizeShown = new Map<string, number>();
/** One swap at a time for each texture, and never to a smaller picture than the one already there or on its way. */
function swapIn(file: string, pic: Picture): Promise<void> {
  const size = pic.width * pic.height;
  if (size <= (sizeShown.get(file) ?? 0)) { if (typeof ImageBitmap !== 'undefined' && pic instanceof ImageBitmap) pic.close(); return swaps.get(file) ?? Promise.resolve(); }
  sizeShown.set(file, size);
  const run = (swaps.get(file) ?? Promise.resolve()).catch(() => undefined).then(() => swapNow(file, pic));
  swaps.set(file, run);
  return run;
}
async function swapNow(file: string, pic: Picture): Promise<void> {
  const old = cache.get(file);
  if (!old) return;
  const r = renderer, bitmap = typeof ImageBitmap !== 'undefined' && pic instanceof ImageBitmap;
  if (!r || !bitmap || pic.width * pic.height < 4_000_000) { old.dispose(); setPicture(old, pic); return; }
  const big = new THREE.Texture(pic);
  big.colorSpace = old.colorSpace; big.anisotropy = old.anisotropy; big.wrapS = old.wrapS; big.wrapT = old.wrapT;
  big.minFilter = old.minFilter; big.magFilter = old.magFilter; big.generateMipmaps = old.generateMipmaps; big.format = old.format;
  big.flipY = false;
  big.source.dataReady = false;      // allocate the full size on the card, but send no pixels yet
  big.mipmapsAutoUpdate = false;     // the smaller levels are made once, at the end
  big.needsUpdate = true;
  r.initTexture(big);
  const at = new THREE.Vector2();
  for (let y = 0; y < pic.height; y += STRIP_ROWS) {
    const rows = Math.min(STRIP_ROWS, pic.height - y);
    const part = await createImageBitmap(pic, 0, y, pic.width, rows, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    await new Promise((next) => requestAnimationFrame(next));
    if (renderer !== r) { part.close(); big.dispose(); pic.close(); throw new Error('renderer gone'); }
    const strip = new THREE.Texture(part);
    strip.flipY = false; strip.colorSpace = big.colorSpace; strip.generateMipmaps = false; strip.format = big.format;
    r.copyTextureToTexture(strip, big, null, at.set(0, y));
    strip.dispose(); part.close();
  }
  await new Promise((next) => requestAnimationFrame(next));
  const gl = r.getContext(), handle = (r.properties.get(big) as { __webglTexture?: WebGLTexture }).__webglTexture;
  if (handle && big.generateMipmaps) { r.state.bindTexture(gl.TEXTURE_2D, handle); gl.generateMipmap(gl.TEXTURE_2D); r.state.unbindTexture(); }
  (big.source as { data: unknown }).data = { width: pic.width, height: pic.height };
  pic.close();
  // Take over everywhere the old texture was shown.
  cache.set(file, big);
  for (const u of users.get(file) ?? []) u.value = big;
  old.dispose();
}


/** The visitor has asked their browser to save data: the opening view makes do with the smallest copies. */
const SAVE_DATA = !!DETAIL?.saver || (typeof navigator !== 'undefined' && !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData);
/** How long the 4096-pixel copy may take before the small one is fetched as well, so a slow connection still sees something soon. */
const MID_PATIENCE_MS = 1500;
/**
 * Whether this looks like a slow connection, judged from how fast the app's own script just arrived
 * (under about 10 megabits a second). Unknown, as on a reload from the browser's cache, counts as fast.
 */
function slowLink(): boolean {
  if (typeof performance === 'undefined' || !performance.getEntriesByType) return false;
  let best = 0;
  for (const e of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
    const ms = e.responseEnd - e.responseStart;
    if (e.initiatorType !== 'script' && e.initiatorType !== 'link') continue;
    if (e.transferSize > 150_000 && ms > 20) best = Math.max(best, (e.transferSize * 8) / (ms * 1000));
  }
  return best > 0 && best < 10;
}

/** The opening view's maps start as their 4096-pixel copy, except on a small device, whose screen cannot show the difference. */
const OPENING: ReadonlySet<string> = new Set(['earth_day.jpg', 'earth_night.jpg']);
const midFirst = (file: string): boolean => OPENING.has(file) && MID_RES.has(file) && !SAVE_DATA && !MEMORY.constrained;
/** Where a texture's standing copy is, the one it starts with and goes back to when its full picture is let go. */
const baseUrl = (file: string): string => (midFirst(file) ? `/textures/mid/${file}` : LOW_RES.has(file) ? `/textures/lo/${file}` : `/textures/${file}`);
/** Where its full picture is: the file itself, or its 4096-pixel copy on a device held to maps that size. */
const fullUrl = (file: string): string => (MEMORY.maxTexture < 8192 && MID_RES.has(file) ? `/textures/mid/${file}` : `/textures/${file}`);

/**
 * Load a self-hosted texture once. Color textures are tagged sRGB so shaders sample linear values.
 * Earth and the Milky Way, the two things in the opening view, start as a 4096-pixel copy, which is sharp
 * in that view; other large textures start as a 2048-pixel copy. The full picture is fetched only when
 * `sharpen` or `sharpenLater` asks for it.
 */
export function loadTexture(file: string, color = true): THREE.Texture {
  let t = cache.get(file);
  if (!t) {
    const hasSmall = LOW_RES.has(file), hasMid = midFirst(file);
    const tex = t = new THREE.Texture();
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    // A map read as one number a pixel (clouds, sea depth) is kept as one byte a pixel, not four.
    if (!color) t.format = THREE.RedFormat;
    t.anisotropy = 8;
    t.wrapS = THREE.RepeatWrapping;
    cache.set(file, t);
    if (hasSmall || hasMid) small.add(file);
    const first = (url: string) => loadPicture(url, false, 'high').then((pic) => { if (!tex.image && cache.get(file) === tex) setPicture(tex, pic); else if (typeof ImageBitmap !== 'undefined' && pic instanceof ImageBitmap) pic.close(); });
    // If the small copy is missing, fall back to the full picture.
    const viaSmall = () => first(hasSmall ? `/textures/lo/${file}` : `/textures/${file}`).catch(() => { if (hasSmall && !asked.has(file)) { asked.add(file); void fetchFull(file).catch(() => { asked.delete(file); }); } });
    if (!hasMid) firstPicture.set(file, viaSmall());
    else {
      // The 4096-pixel copy is the first picture if it comes promptly; on a slow connection the small copy
      // stands in, and the 4096-pixel one takes over when it arrives.
      let shown = false;
      // On a slow connection the small copy goes first (a few tenths of a megabyte), then the 4096-pixel one.
      const slow = slowLink();
      const lead = slow ? viaSmall().then(() => { shown = true; }) : Promise.resolve();
      const mid = lead.then(() => loadPicture(`/textures/mid/${file}`, false, slow ? 'auto' : 'high'));
      const direct = mid.then((pic) => {
        if (!shown && !tex.image && cache.get(file) === tex) { shown = true; setPicture(tex, pic); }
        else if (small.has(file) && !asked.has(file)) void swapIn(file, pic).catch(() => undefined);
        else if (typeof ImageBitmap !== 'undefined' && pic instanceof ImageBitmap) pic.close();
      });
      const standIn = slow ? lead : new Promise<void>((done) => {
        const timer = window.setTimeout(() => { if (!shown) void viaSmall().then(() => { shown = true; done(); }); }, MID_PATIENCE_MS);
        void direct.then(() => { window.clearTimeout(timer); done(); }, () => { window.clearTimeout(timer); void viaSmall().then(done); });
      });
      firstPicture.set(file, standIn);
    }
  }
  return t;
}

/** Where the camera is looking, for choosing which tiles of a sky panorama to fetch first. */
export interface SkyView { dir: Vec3; fovDeg: number; aspect: number }
/**
 * A uniform for a sky panorama that is too detailed for any small copy to stand in for it. The panorama
 * is cut into 512-pixel tiles (scripts/build-lowres.mjs). A full-size texture is made on the graphics
 * card, filled at once with the small copy stretched up, and then the tiles in view are fetched first and
 * dropped into place at full resolution; the first picture waits for those (briefly), so what the visitor
 * sees first is the real thing where they are looking. The rest of the sky follows, nearest the view first.
 */
export function tiledSkyUniform(file: string, view: () => SkyView): { value: THREE.Texture } {
  const u = textureUniform(file);
  const grid = TILED[file];
  if (grid && !SAVE_DATA && !tiling.has(file)) {
    tiling.add(file);
    small.delete(file); // never swapped for the single full-size file
    const base = firstPicture.get(file) ?? Promise.resolve();
    firstPicture.set(file, base.then(() => fillFromTiles(file, grid, view)).catch(() => undefined));
  }
  return u;
}
const tiling = new Set<string>();
/** How long the first picture waits for the tiles in view before showing what it has. */
const TILE_PATIENCE_MS = 1800;
const nextFrame = () => new Promise<void>((ok) => requestAnimationFrame(() => ok()));

async function fillFromTiles(file: string, grid: { cols: number; rows: number; width: number; height: number }, view: () => SkyView): Promise<void> {
  // The renderer arrives with the canvas, a frame or two after the textures are first asked for.
  for (let i = 0; i < 600 && !renderer; i++) await nextFrame();
  const r = renderer, old = cache.get(file);
  if (!r || !old || !old.image) return;
  // On a small device the panorama is kept at half its width (a quarter of the memory): each tile is drawn in at that scale.
  const k = Math.min(1, MEMORY.skyWidth / grid.width, r.capabilities.maxTextureSize / grid.width);
  const { cols, rows } = grid, W = Math.round(grid.width * k), H = Math.round(grid.height * k), tw = W / cols, th = H / rows, stem = file.replace(/\.\w+$/, '');
  const target = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: old.colorSpace as THREE.ColorSpace, wrapS: old.wrapS, anisotropy: old.anisotropy });
  const big = target.texture;
  // Fill it with the small copy, stretched: every part of the sky has something until its tile lands.
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { map: { value: old } }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main() { gl_FragColor = texture2D(map, vUv); }',
  }));
  const scene = new THREE.Scene().add(quad), flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), was = r.getRenderTarget();
  r.setRenderTarget(target); r.render(scene, flat); r.setRenderTarget(was);
  /** Draw one picture into a rectangle of the panorama, scaled to fit. */
  const drawInto = (tile: THREE.Texture, x: number, y: number, w: number, h: number) => {
    const m = quad.material as THREE.ShaderMaterial, before = r.getRenderTarget(), clear = r.autoClear;
    m.uniforms.map.value = tile;
    target.viewport.set(x, y, w, h); target.scissor.set(x, y, w, h); target.scissorTest = true;
    r.autoClear = false;
    r.setRenderTarget(target); r.render(scene, flat); r.setRenderTarget(before);
    r.autoClear = clear;
    target.viewport.set(0, 0, W, H); target.scissor.set(0, 0, W, H); target.scissorTest = false;
    m.uniforms.map.value = null;
  };
  big.mipmapsAutoUpdate = false; // the smaller levels are remade by hand, once per batch of tiles
  const gl = r.getContext();
  let dirty = false, lastMips = 0;
  const mips = (force = false) => {
    // Remaking the smaller levels of an 8192-pixel texture is quick on a graphics card but slow in a software renderer, so not often.
    if (!dirty || (!force && performance.now() - lastMips < 6000)) return;
    const handle = (r.properties.get(big) as { __webglTexture?: WebGLTexture }).__webglTexture;
    if (handle) { r.state.bindTexture(gl.TEXTURE_2D, handle); gl.generateMipmap(gl.TEXTURE_2D); r.state.unbindTexture(); }
    dirty = false; lastMips = performance.now();
  };
  // A tile's direction on the sky, from the same mapping as latLonSphere(…, true): u runs against longitude, v with latitude.
  const center = (i: number): Vec3 => {
    const u = ((i % cols) + 0.5) / cols, v = 1 - (Math.floor(i / cols) + 0.5) / rows;
    const lon = (1 - u) * 2 * Math.PI - Math.PI, lat = v * Math.PI - Math.PI / 2;
    return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  };
  const centers = Array.from({ length: cols * rows }, (_, i) => center(i));
  const angle = (i: number, d: Vec3) => Math.acos(Math.max(-1, Math.min(1, centers[i][0] * d[0] + centers[i][1] * d[1] + centers[i][2] * d[2])));
  const left = new Set(centers.map((_, i) => i));
  const at = new THREE.Vector2();
  const put = async (i: number, priority: 'high' | 'low'): Promise<void> => {
    left.delete(i);
    const c = i % cols, row = Math.floor(i / cols);
    const pic = await loadPicture(`/textures/tiles/${stem}/${row}_${c}.jpg`, false, priority);
    await nextFrame();
    if (renderer !== r) { if (typeof ImageBitmap !== 'undefined' && pic instanceof ImageBitmap) pic.close(); throw new Error('renderer gone'); }
    const tile = new THREE.Texture(pic);
    // A bitmap arrives flipped for WebGL, whose rows count from the bottom; an ordinary image is flipped as it is copied.
    const bitmap = typeof ImageBitmap !== 'undefined' && pic instanceof ImageBitmap;
    tile.flipY = false; tile.colorSpace = big.colorSpace; tile.generateMipmaps = false;
    if (k < 1) {
      tile.flipY = !bitmap; tile.minFilter = THREE.LinearFilter; tile.wrapS = tile.wrapT = THREE.ClampToEdgeWrapping; tile.needsUpdate = true;
      drawInto(tile, c * tw, H - (row + 1) * th, tw, th);
    } else {
      if (!bitmap) { big.flipY = true; }
      r.copyTextureToTexture(tile, big, null, at.set(c * tw, H - (row + 1) * th));
      big.flipY = false;
    }
    tile.dispose();
    if (bitmap) (pic as ImageBitmap).close();
    dirty = true;
  };
  // First, the tiles the opening view can see.
  const v0 = view(), halfDiagonal = Math.atan(Math.tan((v0.fovDeg * Math.PI) / 360) * Math.hypot(1, v0.aspect));
  const inView = [...left].filter((i) => angle(i, v0.dir) < halfDiagonal + (Math.PI / rows) * 0.75).sort((a, b) => angle(a, v0.dir) - angle(b, v0.dir));
  // Twelve at a time, nearest the center of the view first, so on a slow connection the middle of the picture sharpens first.
  const todo = [...inView];
  const first = Promise.all(Array.from({ length: 12 }, async () => { for (let i = todo.shift(); i !== undefined; i = todo.shift()) await put(i, 'high').catch(() => undefined); }));
  // On a slow connection the first picture does not wait: the small copy shows at once and sharpens in place.
  if (!slowLink()) await Promise.race([first, new Promise((ok) => window.setTimeout(ok, TILE_PATIENCE_MS))]);
  mips(true);
  // Take over from the small copy everywhere it was shown.
  cache.set(file, big);
  for (const u of users.get(file) ?? []) u.value = big;
  old.dispose();
  // Then the rest of the sky in the background, always the tile nearest to where the camera now looks.
  void (async () => {
    await first; mips(true);
    const worker = async () => {
      while (left.size && renderer === r) {
        const d = view().dir;
        let best = -1, bestAngle = Infinity;
        for (const i of left) { const a = angle(i, d); if (a < bestAngle) { bestAngle = a; best = i; } }
        await put(best, 'low').catch(() => undefined);
        mips();
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    mips(true);
  })();
}

/** Resolves once each of these textures has a picture (or has failed), for holding the first frame until it has something to show. */
export function texturesReady(files: string[]): Promise<void> {
  return Promise.all(files.map((f) => firstPicture.get(f) ?? Promise.resolve())).then(() => undefined);
}

/** Full pictures now on the graphics card (and their size in pixels), and when each was last asked for. */
const sharp = new Map<string, number>(), wantedAt = new Map<string, number>();
let tidying = false;
/** A full picture nobody has asked for in this long goes back to its small copy... */
const IDLE_MS = 45_000;
/** ...and sooner than that when the full pictures together pass the device's ceiling. */
const CROWDED_MS = 4_000;
const fetchFull = (file: string): Promise<void> =>
  loadPicture(fullUrl(file), false, 'low').then((pic) => { const px = pic.width * pic.height; return swapIn(file, pic).then(() => { small.delete(file); sharp.set(file, px); }); });

/**
 * Swap a texture's small copy for the full picture. Does nothing if that is done, under way, or not needed.
 * Call it every frame the full picture is wanted: one that has not been wanted for a while is let go again.
 */
export function sharpen(file: string): void {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  wantedAt.set(file, now);
  // Checked on a timer, not from here: once nothing is being looked at closely, nobody calls this any more.
  if (!tidying && typeof window !== 'undefined') { tidying = true; window.setInterval(() => tidy(performance.now()), 3000); }
  if (!small.has(file) || asked.has(file)) return;
  asked.add(file);
  // Wait for the first picture, so the full one never races it onto the texture.
  (firstPicture.get(file) ?? Promise.resolve()).then(() => fetchFull(file)).catch(() => { asked.delete(file); });
}

/** Let go of full pictures that are no longer looked at, oldest first, so their memory is not held for the whole visit. */
function tidy(now: number): void {
  let total = 0;
  for (const px of sharp.values()) total += px;
  const byAge = [...sharp.keys()].sort((a, b) => (wantedAt.get(a) ?? 0) - (wantedAt.get(b) ?? 0));
  for (const file of byAge) {
    const idle = now - (wantedAt.get(file) ?? 0);
    if (idle > IDLE_MS || (total > MEMORY.sharpPixels && idle > CROWDED_MS)) { total -= sharp.get(file) ?? 0; soften(file); }
  }
}

/** Put a texture's standing copy back in place of its full picture, and free the full one. */
function soften(file: string): void {
  if (!sharp.delete(file)) return;
  const run = (swaps.get(file) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const pic = await loadPicture(baseUrl(file), false, 'low');
    const old = cache.get(file);
    if (!old) { if (typeof ImageBitmap !== 'undefined' && pic instanceof ImageBitmap) pic.close(); return; }
    const t = new THREE.Texture();
    t.colorSpace = old.colorSpace; t.anisotropy = old.anisotropy; t.wrapS = old.wrapS; t.wrapT = old.wrapT;
    t.minFilter = old.minFilter; t.magFilter = old.magFilter; t.generateMipmaps = old.generateMipmaps; t.format = old.format;
    setPicture(t, pic);
    cache.set(file, t);
    for (const u of users.get(file) ?? []) u.value = t;
    old.dispose();
    sizeShown.set(file, pic.width * pic.height);
    small.add(file);
    asked.delete(file);
  });
  // If the small copy cannot be fetched (offline, say), the full picture simply stays.
  swaps.set(file, run.catch(() => { sharp.set(file, sizeShown.get(file) ?? 0); }));
}

/**
 * Sharpen textures in the background, one at a time, once the page has settled: each full picture is
 * fetched and decoded off the main thread and handed over in a quiet moment, so the opening view never
 * waits for tens of megabytes and the swap does not interrupt a drag.
 */
const queue: string[] = [];
let draining = false, settled = false;
const idle = (fn: () => void, wait: number): void => {
  const w = window as unknown as { requestIdleCallback?: (f: () => void, o: { timeout: number }) => number };
  window.setTimeout(() => (w.requestIdleCallback ? w.requestIdleCallback(fn, { timeout: 2000 }) : fn()), wait);
};
function drain(): void {
  if (draining || !settled) return;
  const file = queue.shift();
  if (!file) return;
  if (!small.has(file) || asked.has(file)) { drain(); return; }
  draining = true;
  asked.add(file);
  const next = () => { draining = false; idle(drain, 350); };
  fetchFull(file).then(next, () => { asked.delete(file); next(); });
}
export function sharpenLater(...files: string[]): void {
  for (const f of files) if (!queue.includes(f)) queue.push(f);
  drain();
}
/** Called once the first picture is on screen: background sharpening may begin. */
export function sceneSettled(): void {
  if (settled) return;
  idle(() => { settled = true; if (DETAIL?.ahead) for (const f of small.keys()) if (!queue.includes(f)) queue.push(f); drain(); }, 1200);
}

/** Copy a row-major body-to-ICRS 3x3 (columns = body axes) into an Object3D matrix. */
export function setRotation(obj: THREE.Object3D, m: number[]): void {
  obj.matrix.set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1);
}
