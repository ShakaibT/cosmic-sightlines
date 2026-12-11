import * as THREE from 'three';
import { LOW_RES } from './lowres.generated';
import type { Vec3 } from '../core/vec';

/**
 * Unit sphere in a z-up frame with an equirectangular UV map.
 * Longitude 0 is +x. By default longitude increases with u (a map seen from outside: planets).
 * With `skyInside` the map is mirrored (u decreases with longitude), which is how an all-sky map
 * centred on longitude 0 with longitude increasing to the left wraps when seen from inside.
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
export function loadPicture(url: string, crossOrigin = false): Promise<Picture> {
  const plain = () => new Promise<Picture>((ok, fail) => { const l = crossOrigin ? new THREE.ImageLoader().setCrossOrigin('anonymous') : imageLoader; l.load(url, ok, undefined, () => fail(new Error(url))); });
  if (!BITMAPS) return plain();
  return fetch(url, crossOrigin ? { mode: 'cors', credentials: 'omit' } : undefined)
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

/** The renderer, once there is one: needed to hand a large picture to the graphics card a strip at a time. */
let renderer: THREE.WebGLRenderer | null = null;
export function setTextureRenderer(r: THREE.WebGLRenderer | null): void { renderer = r; }
/** Uniforms showing each texture, so a sharper copy can take its place in all of them at once. */
const users = new Map<string, Set<{ value: THREE.Texture }>>();
/** A shader uniform holding a self-hosted texture. It is kept up to date when the texture is swapped for its full-size copy. */
export function textureUniform(file: string, colour = true): { value: THREE.Texture } {
  return bindTexture({ value: loadTexture(file, colour) }, file, colour);
}
/** Point an existing uniform at a self-hosted texture, and keep it pointed at whichever copy is current. */
export function bindTexture<U extends { value: unknown }>(u: U, file: string, colour = true): U & { value: THREE.Texture } {
  u.value = loadTexture(file, colour);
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
async function swapIn(file: string, pic: Picture): Promise<void> {
  const old = cache.get(file);
  if (!old) return;
  const r = renderer, bitmap = typeof ImageBitmap !== 'undefined' && pic instanceof ImageBitmap;
  if (!r || !bitmap || pic.width * pic.height < 4_000_000) { old.dispose(); setPicture(old, pic); return; }
  const big = new THREE.Texture(pic);
  big.colorSpace = old.colorSpace; big.anisotropy = old.anisotropy; big.wrapS = old.wrapS; big.wrapT = old.wrapT;
  big.minFilter = old.minFilter; big.magFilter = old.magFilter; big.generateMipmaps = old.generateMipmaps;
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
    strip.flipY = false; strip.colorSpace = big.colorSpace; strip.generateMipmaps = false;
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


/**
 * Load a self-hosted texture once. Colour textures are tagged sRGB so shaders sample linear values.
 * Large textures start as a 2048-pixel copy (a fraction of a megabyte) so the scene appears at once;
 * the full picture is fetched only when `sharpen` or `sharpenLater` asks for it.
 */
export function loadTexture(file: string, colour = true): THREE.Texture {
  let t = cache.get(file);
  if (!t) {
    const hasSmall = LOW_RES.has(file);
    const tex = t = new THREE.Texture();
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    t.wrapS = THREE.RepeatWrapping;
    cache.set(file, t);
    if (hasSmall) small.add(file);
    firstPicture.set(file, loadPicture(hasSmall ? `/textures/lo/${file}` : `/textures/${file}`)
      .then((pic) => { if (!tex.image) setPicture(tex, pic); })
      // If the small copy is missing, fall back to the full picture.
      .catch(() => { if (hasSmall) sharpen(file); }));
  }
  return t;
}

/** Resolves once each of these textures has a picture (or has failed), for holding the first frame until it has something to show. */
export function texturesReady(files: string[]): Promise<void> {
  return Promise.all(files.map((f) => firstPicture.get(f) ?? Promise.resolve())).then(() => undefined);
}

/** Swap a texture's small copy for the full picture. Does nothing if that is done, under way, or not needed. */
export function sharpen(file: string): void {
  if (!small.has(file) || asked.has(file)) return;
  asked.add(file);
  loadPicture(`/textures/${file}`).then((pic) => swapIn(file, pic)).then(() => { small.delete(file); }, () => { asked.delete(file); });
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
  loadPicture(`/textures/${file}`).then((pic) => swapIn(file, pic)).then(() => { small.delete(file); next(); }, () => { asked.delete(file); next(); });
}
export function sharpenLater(...files: string[]): void {
  for (const f of files) if (!queue.includes(f)) queue.push(f);
  drain();
}
/** Called once the first picture is on screen: background sharpening may begin. */
export function sceneSettled(): void {
  if (settled) return;
  idle(() => { settled = true; drain(); }, 1200);
}

/** Copy a row-major body-to-ICRS 3x3 (columns = body axes) into an Object3D matrix. */
export function setRotation(obj: THREE.Object3D, m: number[]): void {
  obj.matrix.set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1);
}
