/**
 * Where a telescope was really pointed, read from the files written by scripts/fetch-pointing.mjs.
 * Parsing and look-up are pure and unit-tested; loading is at the bottom.
 *
 * A "pointing" is a run of archive exposures on one patch of sky. The archive records the direction
 * and the times; it does not record the roll about the line of sight, so none is shown as real.
 */
import { create } from 'zustand';
import { ttToUt } from '../core/time';
import { cross, DEG, dot, normalize, scale, sub, type Mat3, type Vec3 } from '../core/vec';

/** MJD of 1990-01-01 00:00 UTC, the zero of the stored times. */
export const POINTING_EPOCH_MJD = 47892;
export const RECORD_BYTES = 20;
const MJD_J2000 = 51544.5;
/** TT days since J2000 to MJD (UTC). */
export const ttToMjdUtc = (tt: number): number => ttToUt(tt) + MJD_J2000;

export interface PointingMeta { telescope: string; fetchedUtc: string; source: string; archiveRows: number; pointings: number; mergeDeg: number; firstMjd: number | null; lastMjd: number | null; names: string[] }
export interface PointingLog {
  n: number;
  /** Start and end of each pointing, seconds since POINTING_EPOCH_MJD (UTC), ascending and not overlapping. */
  start: Uint32Array; end: Uint32Array;
  /** ICRS right ascension and declination, degrees. */
  ra: Float32Array; dec: Float32Array;
  /** Index into `names` in the low 24 bits; bit 24 set for a calibration (not science) pointing. */
  tag: Uint32Array;
  meta: PointingMeta;
}
export interface Pointing { index: number; startMjd: number; endMjd: number; raDeg: number; decDeg: number; dir: Vec3; name: string; calibration: boolean }

export function parsePointing(buf: ArrayBuffer, meta: PointingMeta): PointingLog {
  if (buf.byteLength % RECORD_BYTES !== 0) throw new Error(`pointing file is ${buf.byteLength} bytes, not a whole number of ${RECORD_BYTES}-byte records`);
  const n = buf.byteLength / RECORD_BYTES, v = new DataView(buf);
  const log: PointingLog = { n, start: new Uint32Array(n), end: new Uint32Array(n), ra: new Float32Array(n), dec: new Float32Array(n), tag: new Uint32Array(n), meta };
  for (let i = 0, o = 0; i < n; i++, o += RECORD_BYTES) {
    log.start[i] = v.getUint32(o, true);
    log.end[i] = v.getUint32(o + 4, true);
    log.ra[i] = v.getFloat32(o + 8, true);
    log.dec[i] = v.getFloat32(o + 12, true);
    log.tag[i] = v.getUint32(o + 16, true);
  }
  return log;
}

const secondsOf = (mjd: number): number => (mjd - POINTING_EPOCH_MJD) * 86_400;
const mjdOf = (s: number): number => POINTING_EPOCH_MJD + s / 86_400;
export const raDecToDir = (raDeg: number, decDeg: number): Vec3 => [Math.cos(decDeg * DEG) * Math.cos(raDeg * DEG), Math.cos(decDeg * DEG) * Math.sin(raDeg * DEG), Math.sin(decDeg * DEG)];

/** Index of the last pointing that started at or before `mjdUtc`, or -1 if none had. */
export function lastStartedBefore(log: PointingLog, mjdUtc: number): number {
  const t = secondsOf(mjdUtc);
  let lo = 0, hi = log.n;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (log.start[mid] <= t) lo = mid + 1; else hi = mid; }
  return lo - 1;
}

export function pointingByIndex(log: PointingLog, i: number): Pointing {
  return {
    index: i, startMjd: mjdOf(log.start[i]), endMjd: mjdOf(log.end[i]), raDeg: log.ra[i], decDeg: log.dec[i],
    dir: raDecToDir(log.ra[i], log.dec[i]), name: log.meta.names[log.tag[i] & 0xffffff] ?? '', calibration: (log.tag[i] & (1 << 24)) !== 0,
  };
}

/** The pointing under way at `mjdUtc`, or null between exposures and outside the log. */
export function pointingAt(log: PointingLog, mjdUtc: number): Pointing | null {
  const i = lastStartedBefore(log, mjdUtc);
  return i >= 0 && secondsOf(mjdUtc) < log.end[i] ? pointingByIndex(log, i) : null;
}

/** How long the model keeps facing its last target after an exposure ends, days. */
export const HOLD_DAYS = 0.25;
/**
 * What the model should face at `mjdUtc`: the pointing under way, or the last one if it ended less
 * than HOLD_DAYS ago (`held`), or null.
 */
export function facingAt(log: PointingLog, mjdUtc: number): { pointing: Pointing; held: boolean } | null {
  const i = lastStartedBefore(log, mjdUtc);
  if (i < 0) return null;
  const p = pointingByIndex(log, i);
  if (mjdUtc < p.endMjd) return { pointing: p, held: false };
  return mjdUtc - p.endMjd <= HOLD_DAYS ? { pointing: p, held: true } : null;
}

/** Is `mjdUtc` inside the span the log covers at all? */
export const inLog = (log: PointingLog, mjdUtc: number): boolean => log.n > 0 && mjdUtc >= mjdOf(log.start[0]) && mjdUtc <= mjdOf(log.end[log.n - 1]);

/**
 * Rotation taking model axes to ICRS with +z (the boresight) on `dir` and +x as near the Sun as that
 * allows. The roll this picks is a convention, not a record.
 */
export function targetFrame(dir: Vec3, toSun: Vec3): Mat3 {
  const z = normalize(dir);
  let x = sub(toSun, scale(z, dot(toSun, z)));
  // Looking straight at or away from the Sun leaves the roll undefined; any perpendicular will do.
  if (Math.hypot(x[0], x[1], x[2]) < 1e-9 * Math.hypot(toSun[0], toSun[1], toSun[2])) x = Math.abs(z[2]) < 0.9 ? [z[1], -z[0], 0] : [0, z[2], -z[1]];
  x = normalize(x);
  const y = cross(z, x);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

/** Archive target names are upper case with dashes ("NGC-253"); programme titles are left as written. */
export function prettyTarget(name: string): string {
  if (!name) return 'an unnamed field';
  if (/[a-z]/.test(name)) return name;
  return name.replace(/^NAME-/, '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * For each sky cell (centre RA, Dec in degrees), the time (seconds since the epoch) of the first
 * pointing within `radiusDeg` of its centre, or 0 if none. Cells and pointings are matched through
 * half-degree declination bands, so the cost stays near the number of pointings.
 */
export function firstCovered(log: PointingLog, cells: [number, number][], radiusDeg: number): Uint32Array {
  const out = new Uint32Array(cells.length), band = 0.5, cosR = Math.cos(radiusDeg * DEG);
  const rows = new Map<number, number[]>();
  cells.forEach(([, dec], i) => { const k = Math.floor(dec / band); const r = rows.get(k); if (r) r.push(i); else rows.set(k, [i]); });
  const reach = Math.ceil(radiusDeg / band);
  const dirs = cells.map(([ra, dec]) => raDecToDir(ra, dec));
  for (let p = 0; p < log.n; p++) {
    const u = raDecToDir(log.ra[p], log.dec[p]), k0 = Math.floor(log.dec[p] / band);
    for (let k = k0 - reach; k <= k0 + reach; k++) {
      const r = rows.get(k);
      if (!r) continue;
      for (const i of r) if (out[i] === 0 && dot(u, dirs[i]) >= cosR) out[i] = Math.max(1, log.start[p]);
    }
  }
  return out;
}

// ---------- loading ----------

/** Telescopes with a pointing log. */
export const POINTING_CRAFT = ['roman', 'jwst', 'hubble'] as const;
export const hasPointingLog = (id: string): boolean => (POINTING_CRAFT as readonly string[]).includes(id);

export const usePointing = create<{ logs: Record<string, PointingLog | undefined>; failed: Record<string, boolean | undefined> }>(() => ({ logs: {}, failed: {} }));
const asked = new Set<string>();
/** Fetch a telescope's log once; it appears in `usePointing` when it has arrived. */
export function ensurePointing(id: string): void {
  if (!hasPointingLog(id) || asked.has(id)) return;
  asked.add(id);
  Promise.all([fetch(`/data/pointing/${id}.bin`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }), fetch(`/data/pointing/${id}.json`).then((r) => r.json() as Promise<PointingMeta>)])
    .then(([buf, meta]) => usePointing.setState((s) => ({ logs: { ...s.logs, [id]: parsePointing(buf, meta) } })))
    .catch(() => usePointing.setState((s) => ({ failed: { ...s.failed, [id]: true } })));
}
/** The log if it has loaded (not a hook: for use inside frame loops). */
export const pointingLog = (id: string): PointingLog | undefined => usePointing.getState().logs[id];
