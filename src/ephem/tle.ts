/**
 * Low-Earth-orbit satellites from orbital element sets (CelesTrak GP data) propagated with SGP4
 * (satellite.js).
 *
 * SGP4 returns positions in the TEME frame (true equator, mean equinox of date). This project has
 * no nutation model, so TEME is treated as the mean equator and equinox of date and rotated to ICRS
 * with the precession matrix. SIMPLIFIED: the neglected nutation is at most 17 arcseconds, under
 * 1 km at these altitudes, which is below SGP4's own error.
 *
 * An element set describes the orbit near its epoch. Within NOMINAL_DAYS of the epoch the position
 * is used as is. Farther away (up to FROZEN_YEARS) the drag terms are zeroed so the orbit keeps its
 * size, tilt and precession instead of decaying, but where the satellite is along the orbit is no
 * longer meaningful. Beyond that the satellite is hidden.
 */
// Imported by file, not from the package root: the root also re-exports a WebAssembly build that
// the production bundler cannot package, and none of it is needed here.
import { json2satrec } from '../../node_modules/satellite.js/dist/io.js';
import { propagate } from '../../node_modules/satellite.js/dist/propagation.js';
import type { OMMJsonObject, SatRec } from 'satellite.js';
import { JULIAN_YEAR_DAYS } from '../core/constants';
import { precessionMatrix } from '../core/precession';
import { dateToTt, ttToDate, ttToJulianEpoch } from '../core/time';
import { apply, transpose, type Vec3 } from '../core/vec';

export const TLE_NOMINAL_DAYS = 14;
export const TLE_FROZEN_YEARS = 5;

export type TleQuality = 'nominal' | 'frozen';

export class TleTrack {
  readonly epochTt: number;
  /** Orbital period in days, from the mean motion. */
  readonly periodDays: number;
  private readonly rec: SatRec;
  private readonly frozen: SatRec;

  constructor(readonly omm: OMMJsonObject) {
    this.rec = json2satrec(omm);
    this.frozen = json2satrec({ ...omm, BSTAR: 0, MEAN_MOTION_DOT: 0, MEAN_MOTION_DDOT: 0 } as OMMJsonObject);
    this.epochTt = dateToTt(new Date(`${omm.EPOCH}Z`));
    this.periodDays = 1 / Number(omm.MEAN_MOTION);
  }

  quality(ttDays: number): TleQuality | null {
    const d = Math.abs(ttDays - this.epochTt);
    return d <= TLE_NOMINAL_DAYS ? 'nominal' : d <= TLE_FROZEN_YEARS * JULIAN_YEAR_DAYS ? 'frozen' : null;
  }

  /** Geocentric position in km, ICRS axes, or null when the element set cannot be used at this time. */
  positionAt(ttDays: number): Vec3 | null {
    const q = this.quality(ttDays);
    const date = ttToDate(ttDays);
    if (!q || !date) return null;
    const pv = propagate(q === 'nominal' ? this.rec : this.frozen, date);
    if (!pv || !pv.position) return null;
    const { x, y, z } = pv.position;
    if (!Number.isFinite(x + y + z)) return null;
    return apply(transpose(precessionMatrix(ttToJulianEpoch(ttDays))), [x, y, z]);
  }
}

export interface TleSnapshot { fetchedUtc: string; source: string; sets: Record<string, OMMJsonObject> }

const LIVE_CACHE_KEY = 'roman-sky:tle';
/** How long a live request may take before the bundled snapshot is used instead, ms. */
const LIVE_TIMEOUT_MS = 5000;
const CATNR: Record<string, number> = { hubble: 20580, iss: 25544 };

/**
 * Browser loader: bundled snapshot first; if it is over three days old, one live request per
 * satellite to CelesTrak, cached for six hours so repeated page loads do not hammer the service.
 */
export async function loadTles(): Promise<{ tracks: Record<string, TleTrack>; fetchedUtc: string; live: boolean }> {
  const snap = (await fetch('/data/tle/snapshot.json').then((r) => {
    if (!r.ok) throw new Error(`element sets: HTTP ${r.status} (run "npm run fetch:tles")`);
    return r.json();
  })) as TleSnapshot;
  let best = snap, live = false;
  const ageDays = (s: TleSnapshot) => (Date.now() - Date.parse(s.fetchedUtc)) / 86_400_000;
  if (ageDays(snap) > 3) {
    try {
      const cached = JSON.parse(localStorage.getItem(LIVE_CACHE_KEY) ?? 'null') as TleSnapshot | null;
      if (cached && ageDays(cached) < 0.25) { best = cached; live = true; }
      else {
        const sets: Record<string, OMMJsonObject> = {};
        for (const [key, n] of Object.entries(CATNR)) {
          // A service that neither answers nor refuses must not hold up the snapshot (and with it Hubble, the ISS and the opening of a shared link).
          const stop = new AbortController(), timer = setTimeout(() => stop.abort(), LIVE_TIMEOUT_MS);
          const r = await fetch(`https://celestrak.org/NORAD/elements/gp.php?CATNR=${n}&FORMAT=JSON`, { signal: stop.signal }).finally(() => clearTimeout(timer));
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          sets[key] = ((await r.json()) as OMMJsonObject[])[0];
        }
        best = { fetchedUtc: new Date().toISOString(), source: snap.source, sets };
        localStorage.setItem(LIVE_CACHE_KEY, JSON.stringify(best));
        live = true;
      }
    } catch {
      best = snap; // offline or refused: the snapshot still gives the right orbit, flagged by its age
    }
  }
  const tracks: Record<string, TleTrack> = {};
  for (const [key, omm] of Object.entries(best.sets)) tracks[key] = new TleTrack(omm);
  return { tracks, fetchedUtc: best.fetchedUtc, live };
}
