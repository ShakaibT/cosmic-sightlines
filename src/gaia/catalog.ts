/**
 * The Gaia DR4 star file (public/data/gaia/dr4-100pc.bin, written by pipeline/): reading it, where a
 * star is at another date, what to say about it, and which star is under the pointer. No drawing here,
 * and no science beyond straight-line motion: the cuts and conversions are the pipeline's.
 * The file's layout is described in pipeline/README.md and pipeline/gaia_pipeline/pack.py.
 */
import { PC_KM, JULIAN_YEAR_DAYS, SECONDS_PER_DAY } from '../core/constants';
import type { Vec3 } from '../core/vec';

export const GAIA_RECORD = 40;
export const GAIA_FLAG = { radialVelocity: 1, color: 2, binary: 4, recovered: 8, bright: 16, noBias: 32, suspectSpeed: 64 } as const;
const NO_COLOR = -32768;
/** Kilometers per second for one parsec per Julian year. */
export const PC_YR_KMS = PC_KM / (JULIAN_YEAR_DAYS * SECONDS_PER_DAY);

export interface GaiaTable {
  n: number;
  /** Gaia DR4 source IDs. They need all 64 bits, so they are never turned into ordinary numbers. */
  ids: BigUint64Array;
  /** Parsecs from the Sun at J2000, ICRS: x, y, z for each star, brightest first. */
  pos: Float32Array;
  /** Parsecs per Julian year. */
  vel: Float32Array;
  /** Apparent G magnitude from the Sun, and absolute G magnitude. */
  g: Float32Array;
  absG: Float32Array;
  /** BP-RP color index; NaN where Gaia gives none. */
  bpRp: Float32Array;
  flags: Uint8Array;
  /** Parallax divided by its error, capped at 255. */
  parallaxSnr: Uint8Array;
}

export function readGaia(buffer: ArrayBuffer): GaiaTable {
  if (buffer.byteLength % GAIA_RECORD) throw new Error(`Gaia star file: ${buffer.byteLength} bytes is not a whole number of ${GAIA_RECORD}-byte records`);
  const n = buffer.byteLength / GAIA_RECORD, view = new DataView(buffer);
  const t: GaiaTable = { n, ids: new BigUint64Array(n), pos: new Float32Array(n * 3), vel: new Float32Array(n * 3), g: new Float32Array(n), absG: new Float32Array(n), bpRp: new Float32Array(n), flags: new Uint8Array(n), parallaxSnr: new Uint8Array(n) };
  for (let i = 0; i < n; i++) {
    const o = i * GAIA_RECORD;
    t.ids[i] = view.getBigUint64(o, true);
    for (let c = 0; c < 3; c++) {
      t.pos[i * 3 + c] = view.getFloat32(o + 8 + 4 * c, true);
      t.vel[i * 3 + c] = view.getFloat32(o + 20 + 4 * c, true);
    }
    t.g[i] = view.getInt16(o + 32, true) / 1000;
    t.absG[i] = view.getInt16(o + 34, true) / 1000;
    const color = view.getInt16(o + 36, true);
    t.bpRp[i] = color === NO_COLOR ? NaN : color / 1000;
    t.flags[i] = view.getUint8(o + 38);
    t.parallaxSnr[i] = view.getUint8(o + 39);
  }
  return t;
}

/** Where star `i` is, in parsecs from the Sun, some years from J2000. */
export function gaiaAt(t: GaiaTable, i: number, years: number): Vec3 {
  return [t.pos[i * 3] + t.vel[i * 3] * years, t.pos[i * 3 + 1] + t.vel[i * 3 + 1] * years, t.pos[i * 3 + 2] + t.vel[i * 3 + 2] * years];
}

/** Apparent magnitude of a star of absolute magnitude `abs` seen from `distPc` away. */
export const apparentMagnitude = (abs: number, distPc: number): number => abs + 5 * Math.log10(Math.max(distPc, 1e-6) / 10);

/**
 * Display color for a BP-RP color index, as sRGB in 0..1. This is a picture, not a measurement: a
 * ramp through the tints usually drawn for hot, Sun-like and cool stars, reddened past what the eye
 * would see so that the many red dwarfs can be told from Sun-like stars. BP-RP is about -0.3 for the
 * hottest stars here, 0.82 for the Sun and 2 to 5 for red dwarfs. A star with no color is drawn gray.
 */
const RAMP: [number, number, number, number][] = [
  [-0.5, 155, 176, 255], [0.0, 202, 215, 255], [0.4, 248, 247, 255], [0.82, 255, 244, 234],
  [1.3, 255, 214, 170], [2.0, 255, 184, 120], [3.0, 255, 150, 92], [4.5, 255, 118, 76],
];
export function gaiaColor(bpRp: number): [number, number, number] {
  if (!Number.isFinite(bpRp)) return [0.72, 0.72, 0.72];
  const x = Math.max(RAMP[0][0], Math.min(RAMP[RAMP.length - 1][0], bpRp));
  let k = 1;
  while (k < RAMP.length - 1 && x > RAMP[k][0]) k++;
  const a = RAMP[k - 1], b = RAMP[k], f = (x - a[0]) / (b[0] - a[0]);
  return [(a[1] + (b[1] - a[1]) * f) / 255, (a[2] + (b[2] - a[2]) * f) / 255, (a[3] + (b[3] - a[3]) * f) / 255];
}

export interface GaiaStarFacts {
  /** The source ID in full, as text. */
  sourceId: string;
  /** Distance from the Sun at the date asked about, parsecs. */
  distancePc: number;
  /** Apparent G magnitude as Gaia measured it, and as it would be from the Sun at the date asked about. */
  g: number;
  gThen: number;
  absG: number;
  bpRp: number | null;
  /** Speed relative to the Sun, km/s; without a radial velocity this is the speed across the sky only. */
  speedKmS: number;
  /** Speed away from the Sun (negative: toward), km/s, at J2000; null when no radial velocity was used. */
  radialKmS: number | null;
  parallaxSnr: number;
  binary: boolean;
  recovered: boolean;
  suspectSpeed: boolean;
}

export function gaiaFacts(t: GaiaTable, i: number, years: number): GaiaStarFacts {
  const p = gaiaAt(t, i, years), d = Math.hypot(p[0], p[1], p[2]);
  const v: Vec3 = [t.vel[i * 3], t.vel[i * 3 + 1], t.vel[i * 3 + 2]], f = t.flags[i];
  const p0: Vec3 = [t.pos[i * 3], t.pos[i * 3 + 1], t.pos[i * 3 + 2]], d0 = Math.hypot(p0[0], p0[1], p0[2]) || 1;
  const hasRv = (f & GAIA_FLAG.radialVelocity) !== 0;
  return {
    sourceId: t.ids[i].toString(), distancePc: d, g: t.g[i], gThen: apparentMagnitude(t.absG[i], d), absG: t.absG[i],
    bpRp: Number.isFinite(t.bpRp[i]) ? t.bpRp[i] : null,
    speedKmS: Math.hypot(v[0], v[1], v[2]) * PC_YR_KMS,
    radialKmS: hasRv ? ((v[0] * p0[0] + v[1] * p0[1] + v[2] * p0[2]) / d0) * PC_YR_KMS : null,
    parallaxSnr: t.parallaxSnr[i], binary: (f & GAIA_FLAG.binary) !== 0, recovered: (f & GAIA_FLAG.recovered) !== 0, suspectSpeed: (f & GAIA_FLAG.suspectSpeed) !== 0,
  };
}

/**
 * The star drawn nearest a point on the screen, or -1 when none is within `maxPx` of it.
 * `m` is the 4x4 matrix (column-major, as three.js stores it) taking a position in parsecs from the
 * Sun to clip space; the point is in normalized device coordinates (-1..1); `halfW` and `halfH` are
 * half the view's size in pixels. Stars with any of the `skipFlags` bits are passed over, as they are
 * when the layer does not draw them.
 */
export function pickGaia(t: GaiaTable, years: number, m: ArrayLike<number>, ndcX: number, ndcY: number, halfW: number, halfH: number, maxPx: number, skipFlags = 0): number {
  let best = -1, bestD2 = maxPx * maxPx;
  const { pos, vel, flags } = t;
  for (let i = 0, o = 0; i < t.n; i++, o += 3) {
    if (flags[i] & skipFlags) continue;
    const x = pos[o] + vel[o] * years, y = pos[o + 1] + vel[o + 1] * years, z = pos[o + 2] + vel[o + 2] * years;
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    // Behind the camera.
    if (w <= 0) continue;
    const dx = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w - ndcX) * halfW;
    if (dx > maxPx || dx < -maxPx) continue;
    const dy = ((m[1] * x + m[5] * y + m[9] * z + m[13]) / w - ndcY) * halfH;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  }
  return best;
}
