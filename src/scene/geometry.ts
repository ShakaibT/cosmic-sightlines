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

const loader = new THREE.TextureLoader();
const imageLoader = new THREE.ImageLoader();
const cache = new Map<string, THREE.Texture>();
/** Textures still showing their small copy, and those whose full picture has been asked for. */
const small = new Set<string>(), asked = new Set<string>();

/**
 * Load a self-hosted texture once. Colour textures are tagged sRGB so shaders sample linear values.
 * Large textures start as a 2048-pixel copy (a fraction of a megabyte) so the scene appears at once;
 * the full picture is fetched only when `sharpen` asks for it, or straight away with `full: true`.
 */
export function loadTexture(file: string, colour = true, full = false): THREE.Texture {
  let t = cache.get(file);
  if (!t) {
    const hasSmall = LOW_RES.has(file);
    // If the small copy is missing, fall back to the full picture.
    t = loader.load(hasSmall ? `/textures/lo/${file}` : `/textures/${file}`, undefined, undefined, () => { if (hasSmall) sharpen(file); });
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    t.wrapS = THREE.RepeatWrapping;
    cache.set(file, t);
    if (hasSmall) small.add(file);
  }
  if (full) sharpen(file);
  return t;
}

/** Swap a texture's small copy for the full picture. Does nothing if that is done, under way, or not needed. */
export function sharpen(file: string): void {
  if (!small.has(file) || asked.has(file)) return;
  asked.add(file);
  imageLoader.load(`/textures/${file}`, (img) => {
    const t = cache.get(file);
    if (!t) return;
    // The GPU texture was allocated at the small size, so it is released and rebuilt at the new one.
    t.dispose();
    t.image = img;
    t.needsUpdate = true;
    small.delete(file);
  }, undefined, () => asked.delete(file));
}

/** Copy a row-major body-to-ICRS 3x3 (columns = body axes) into an Object3D matrix. */
export function setRotation(obj: THREE.Object3D, m: number[]): void {
  obj.matrix.set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1);
}
