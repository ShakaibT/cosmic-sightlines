/**
 * Stars that move: reading the packed star files and working out where each star is at another date.
 * Each star goes in a straight line at the speed measured today (see scripts/lib/stars.mjs for the file).
 */
import { JULIAN_YEAR_DAYS } from '../core/constants';
import type { Vec3 } from '../core/vec';

export const STAR_RECORD = 32;
/** Straight lines stop being a fair picture long before this; beyond it the stars are held still. */
export const MAX_STAR_YEARS = 1_000_000;

/** Years from J2000 for the stars' clock, held at the limit either way. */
export const starYears = (ttDays: number): number => Math.max(-MAX_STAR_YEARS, Math.min(MAX_STAR_YEARS, ttDays / JULIAN_YEAR_DAYS));

export interface StarTable {
  n: number;
  /** Parsecs from the Sun at J2000, ICRS: x, y, z for each star, brightest first. */
  pos: Float32Array;
  /** Parsecs per year. */
  vel: Float32Array;
  mag: Float32Array;
  abs: Float32Array;
  /** sRGB bytes. */
  rgb: Uint8Array;
  /** Bit 0 distance known, bit 1 radial velocity measured, bit 2 proper motion measured. */
  flags: Uint8Array;
}

export function readStars(...buffers: ArrayBuffer[]): StarTable {
  const n = buffers.reduce((s, b) => s + Math.floor(b.byteLength / STAR_RECORD), 0);
  const t: StarTable = { n, pos: new Float32Array(n * 3), vel: new Float32Array(n * 3), mag: new Float32Array(n), abs: new Float32Array(n), rgb: new Uint8Array(n * 3), flags: new Uint8Array(n) };
  let i = 0;
  for (const b of buffers) {
    const view = new DataView(b);
    for (let k = 0; k < Math.floor(b.byteLength / STAR_RECORD); k++, i++) {
      const o = k * STAR_RECORD;
      for (let c = 0; c < 3; c++) {
        t.pos[i * 3 + c] = view.getFloat32(o + 4 * c, true);
        t.vel[i * 3 + c] = view.getFloat32(o + 12 + 4 * c, true);
        t.rgb[i * 3 + c] = view.getUint8(o + 28 + c);
      }
      t.mag[i] = view.getInt16(o + 24, true) / 1000;
      t.abs[i] = view.getInt16(o + 26, true) / 1000;
      t.flags[i] = view.getUint8(o + 31);
    }
  }
  return t;
}

/** Where star `i` is, in parsecs from the Sun, some years from J2000. */
export function starAt(t: StarTable, i: number, years: number): Vec3 {
  return [t.pos[i * 3] + t.vel[i * 3] * years, t.pos[i * 3 + 1] + t.vel[i * 3 + 1] * years, t.pos[i * 3 + 2] + t.vel[i * 3 + 2] * years];
}

/** The direction of star `i` from the Sun, some years from J2000. */
export function starDirAt(t: StarTable, i: number, years: number): Vec3 {
  const p = starAt(t, i, years), r = Math.hypot(p[0], p[1], p[2]) || 1;
  return [p[0] / r, p[1] / r, p[2] / r];
}

/**
 * For each direction, the star it most likely is: the nearest of the `among` brightest stars, if
 * one lies within `maxRad`. -1 where none does. Used to tie constellation lines and star names,
 * which come as fixed sky positions, to the stars that carry them.
 */
export function matchStars(t: StarTable, dirs: Vec3[], maxRad: number, among: number): Int32Array {
  const m = Math.min(among, t.n), unit = new Float32Array(m * 3), out = new Int32Array(dirs.length).fill(-1), least = Math.cos(maxRad);
  for (let i = 0; i < m; i++) {
    const r = Math.hypot(t.pos[i * 3], t.pos[i * 3 + 1], t.pos[i * 3 + 2]) || 1;
    unit[i * 3] = t.pos[i * 3] / r; unit[i * 3 + 1] = t.pos[i * 3 + 1] / r; unit[i * 3 + 2] = t.pos[i * 3 + 2] / r;
  }
  dirs.forEach((d, k) => {
    let best = least;
    for (let i = 0; i < m; i++) {
      const c = d[0] * unit[i * 3] + d[1] * unit[i * 3 + 1] + d[2] * unit[i * 3 + 2];
      if (c > best) { best = c; out[k] = i; }
    }
  });
  return out;
}
