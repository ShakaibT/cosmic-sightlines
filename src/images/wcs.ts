/**
 * Pixel <-> sky for a released image, from its published AVM astrometry (gnomonic "TAN" projection).
 *
 * Pixel convention used throughout the app: x to the right, y DOWN from the top-left corner of the
 * full-resolution image, in pixels of the reference grid, with (0, 0) at the outer corner of the
 * top-left pixel. AVM/FITS reference pixels count from 1 at the center of the bottom-left pixel, so
 * fitsX = x + 0.5 and fitsY = height - y + 0.5.
 *
 * AVM gives CDELT-style scales (degrees per pixel; the first is negative because RA increases to the
 * left) and a rotation, used here exactly as FITS CROTA2:
 *   xi  = s1 * dx * cos(rot) - s2 * dy * sin(rot)
 *   eta = s1 * dx * sin(rot) + s2 * dy * cos(rot)
 * with (xi, eta) the tangent-plane offsets toward east and north. The sign convention is checked in
 * tests against the archive's detector outlines for every image.
 */
import { DEG, type Vec3 } from '../core/vec';

export interface AvmWcs {
  frame: string; projection: string; quality?: string;
  referenceDimension: [number, number];
  referencePixel: [number, number];
  referenceValue: [number, number];
  scale: [number, number];
  rotation: number;
}

export class ImageWcs {
  readonly width: number;
  readonly height: number;
  /** Unit vectors at the reference point: toward it, east, north. */
  private readonly r0: Vec3; private readonly e: Vec3; private readonly n: Vec3;
  private readonly m: [number, number, number, number];
  private readonly inv: [number, number, number, number];

  constructor(readonly avm: AvmWcs) {
    if (avm.projection !== 'TAN') throw new Error(`unsupported projection ${avm.projection}`);
    [this.width, this.height] = avm.referenceDimension;
    const ra = avm.referenceValue[0] * DEG, dec = avm.referenceValue[1] * DEG;
    this.r0 = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
    this.e = [-Math.sin(ra), Math.cos(ra), 0];
    this.n = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)];
    const c = Math.cos(avm.rotation * DEG), s = Math.sin(avm.rotation * DEG);
    const [s1, s2] = [avm.scale[0] * DEG, avm.scale[1] * DEG];
    this.m = [s1 * c, -s2 * s, s1 * s, s2 * c];
    const det = this.m[0] * this.m[3] - this.m[1] * this.m[2];
    this.inv = [this.m[3] / det, -this.m[1] / det, -this.m[2] / det, this.m[0] / det];
  }

  /** Pixel scale in radians per full-resolution pixel. */
  get pixelScale(): number {
    return Math.abs(this.avm.scale[1]) * DEG;
  }

  /** Unit vector (ICRS) for an image position (x right, y down, full-resolution pixels). */
  pixelToVec(x: number, y: number): Vec3 {
    const dx = x + 0.5 - this.avm.referencePixel[0];
    const dy = this.height - y + 0.5 - this.avm.referencePixel[1];
    const xi = this.m[0] * dx + this.m[1] * dy, eta = this.m[2] * dx + this.m[3] * dy;
    const v: Vec3 = [
      this.r0[0] + xi * this.e[0] + eta * this.n[0],
      this.r0[1] + xi * this.e[1] + eta * this.n[1],
      this.r0[2] + xi * this.e[2] + eta * this.n[2],
    ];
    const l = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / l, v[1] / l, v[2] / l];
  }

  /** Image position of a sky direction, or null if it is more than 90 degrees from the reference point. */
  vecToPixel(v: Vec3): [number, number] | null {
    const d = v[0] * this.r0[0] + v[1] * this.r0[1] + v[2] * this.r0[2];
    if (d <= 1e-6) return null;
    const xi = (v[0] * this.e[0] + v[1] * this.e[1] + v[2] * this.e[2]) / d;
    const eta = (v[0] * this.n[0] + v[1] * this.n[1] + v[2] * this.n[2]) / d;
    const dx = this.inv[0] * xi + this.inv[1] * eta, dy = this.inv[2] * xi + this.inv[3] * eta;
    return [dx - 0.5 + this.avm.referencePixel[0], this.height + 0.5 - this.avm.referencePixel[1] - dy];
  }

  contains(v: Vec3, marginPx = 0): boolean {
    const p = this.vecToPixel(v);
    return !!p && p[0] >= -marginPx && p[1] >= -marginPx && p[0] <= this.width + marginPx && p[1] <= this.height + marginPx;
  }

  get center(): Vec3 {
    return this.pixelToVec(this.width / 2, this.height / 2);
  }

  /** Outline of the frame as unit vectors, `n` points per side, starting top-left and going clockwise on the image. */
  outline(n = 16): Vec3[] {
    const pts: Vec3[] = [];
    const w = this.width, h = this.height;
    for (let i = 0; i < n; i++) pts.push(this.pixelToVec((w * i) / n, 0));
    for (let i = 0; i < n; i++) pts.push(this.pixelToVec(w, (h * i) / n));
    for (let i = 0; i < n; i++) pts.push(this.pixelToVec(w - (w * i) / n, h));
    for (let i = 0; i < n; i++) pts.push(this.pixelToVec(0, h - (h * i) / n));
    return pts;
  }

  /** Position angle (degrees east of north) of the image's "up" direction at its center. */
  get upPositionAngle(): number {
    const c = this.vecToPixel(this.center)!;
    const a = this.center, b = this.pixelToVec(c[0], c[1] - this.height * 0.01);
    const ra = Math.atan2(a[1], a[0]), dec = Math.asin(a[2]);
    const east: Vec3 = [-Math.sin(ra), Math.cos(ra), 0];
    const north: Vec3 = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)];
    const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    return Math.atan2(d[0] * east[0] + d[1] * east[1] + d[2] * east[2], d[0] * north[0] + d[1] * north[1] + d[2] * north[2]) / DEG;
  }

  /** Width and height of the frame on the sky, radians (along the center lines). */
  get fieldSize(): [number, number] {
    const ang = (a: Vec3, b: Vec3) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
    return [ang(this.pixelToVec(0, this.height / 2), this.pixelToVec(this.width, this.height / 2)), ang(this.pixelToVec(this.width / 2, 0), this.pixelToVec(this.width / 2, this.height))];
  }
}

/** Deep Zoom pyramid arithmetic (Microsoft DZI layout, as served by STScI). */
export interface DziInfo { width: number; height: number; tileSize: number; overlap: number }
export const dziMaxLevel = (d: DziInfo): number => Math.ceil(Math.log2(Math.max(d.width, d.height)));
export function dziLevelSize(d: DziInfo, level: number): { width: number; height: number; cols: number; rows: number; scale: number } {
  const scale = 2 ** (dziMaxLevel(d) - level);
  const width = Math.max(1, Math.ceil(d.width / scale)), height = Math.max(1, Math.ceil(d.height / scale));
  return { width, height, cols: Math.ceil(width / d.tileSize), rows: Math.ceil(height / d.tileSize), scale };
}
/**
 * Address of one tile. Levels that were mirrored load from this app's own files; finer ones come from
 * STScI through the `/stsci-tiles` route (STScI sends no cross-origin headers): the dev and preview
 * servers' proxy, or the Cloudflare Pages Function in `functions/` on the public site.
 */
const env = (import.meta as unknown as { env?: Record<string, string | boolean | undefined> }).env ?? {};
/** Hosted build (`npm run build:hosted`): no local tile mirror is shipped; every tile comes through the tile route. */
export const HOSTED = env.VITE_HOSTED === '1';
/** Whether the `/stsci-tiles` route exists where this build runs. Set VITE_TILE_PROXY=off for a host without it. */
export const TILE_PROXY = env.VITE_TILE_PROXY !== 'off';

export function tileUrl(id: string, t: { stsciId: string; format: string; mirroredMaxLevel: number | null; local?: boolean; rev?: string }, level: number, col: number, row: number, hosted = HOSTED): string {
  // Pyramids this app cut itself (JWST and Hubble pictures) ship with every build. Browsers keep tiles for a
  // week, so the address carries the pyramid's revision: a re-cut pyramid (other tile size, other picture size)
  // must never be pieced together with tiles remembered from the one before it.
  if (t.local) return `/pyramids/${id}/${level}/${col}_${row}.${t.format}${t.rev ? `?v=${t.rev}` : ''}`;
  return !hosted && t.mirroredMaxLevel !== null && level <= t.mirroredMaxLevel
    ? `/tiles/${id}/${level}/${col}_${row}.${t.format}`
    : `/stsci-tiles/${t.stsciId}/manifest_files/${level}/${col}_${row}.${t.format}`;
}
/**
 * What one full tile costs in memory, in units of a 512-pixel tile: the ceilings in `src/memory.ts` are counted
 * in those. A 1024-pixel tile holds four times the pixels; tiles of 512 pixels or fewer count as one.
 */
export const tileWeight = (tileSize: number): number => Math.max(1, (tileSize / 512) ** 2);
/** Pixel rectangle of a tile within its level, including the overlap border. */
export function dziTileRect(d: DziInfo, level: number, col: number, row: number): { x0: number; y0: number; x1: number; y1: number } {
  const L = dziLevelSize(d, level);
  return {
    x0: Math.max(0, col * d.tileSize - d.overlap), y0: Math.max(0, row * d.tileSize - d.overlap),
    x1: Math.min(L.width, (col + 1) * d.tileSize + d.overlap), y1: Math.min(L.height, (row + 1) * d.tileSize + d.overlap),
  };
}
