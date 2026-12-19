/**
 * Turning a year of merged pointings into what each day shows. No network and no files, so it can be tested.
 */
/** How many pointings a day keeps. */
export const KEEP = 5;
/** A pointing shorter than this is a glance, not an observation worth showing. */
export const MIN_MINUTES = 3;

/** Names the observers typed that say nothing to a visitor: internal lamps, darks, bias frames, the Earth used as a flat field, pointing tests. */
const DULL = /^(DARK|BIAS|FLAT|TUNGSTEN|DEUTERIUM|WAVE|INTFLAT|INTERNAL|EARTH[- ]?CALIB|EARTH|ANY|NONE|UNKNOWN|DARK-EARTH-CALIB|CCDFLAT|KSPOTS|LAMP|TEST|POINTING|PARALLEL[- ]?FIELD|PAR|UNIDENTIFIED)\b/i;
export const dull = (name) => !name.trim() || DULL.test(name.trim());

const MJD_1970 = 40587;
const pad = (n) => String(n).padStart(2, '0');

/**
 * `pointings`: { start, end, ra, dec, name } with times in MJD (UTC) and `name` as "target\u0001instrument".
 * Returns { "MM-DD": [[name, ra, dec, startMinuteOfDay, minutes, instrument], ...] } for days of `year`, longest first.
 * A pointing belongs to the day it starts on. The same target seen twice in a day is counted once, with its time added up.
 */
export function dayPicks(pointings, year) {
  const by = new Map();
  for (const p of pointings) {
    const [name, instrument = ''] = p.name.split('\u0001');
    if (dull(name)) continue;
    // To the whole second: a time kept as a fraction of a day is a hair off, which would put 23:50:00 at 23:49.
    const d = new Date(Math.round((p.start - MJD_1970) * 86_400) * 1000);
    if (d.getUTCFullYear() !== year) continue;
    const key = `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const minutes = (p.end - p.start) * 1440;
    let day = by.get(key);
    if (!day) by.set(key, (day = new Map()));
    const had = day.get(name);
    if (had) had[4] += minutes;
    else day.set(name, [name, Math.round(p.ra * 1000) / 1000, Math.round(p.dec * 1000) / 1000, d.getUTCHours() * 60 + d.getUTCMinutes(), minutes, instrument]);
  }
  const out = {};
  for (const key of [...by.keys()].sort()) {
    const picks = [...by.get(key).values()].filter((r) => r[4] >= MIN_MINUTES).sort((a, b) => b[4] - a[4]).slice(0, KEEP);
    for (const r of picks) r[4] = Math.round(r[4]);
    if (picks.length) out[key] = picks;
  }
  return out;
}

/** A name that points at a catalogued or well-known thing, as against a survey field or a string of coordinates. */
const KNOWN = /^(NGC|IC|M|MESSIER|ARP|ABELL|UGC|3C|HD|HR|HIP|GJ|SN|PSR|MRK|PKS|ESO|IRAS|WR|V\*?|NAME|JUPITER|SATURN|MARS|VENUS|URANUS|NEPTUNE|PLUTO|MOON|IO|EUROPA|GANYMEDE|CALLISTO|TITAN|COMET|CERES|VESTA|ETA|ALPHA|BETA|VEGA|ORION|CRAB|EAGLE|CARINA|TRAPPIST|WASP|HAT|KEPLER|TOI|PROXIMA|SGR|LMC|SMC|OMEGA|HUDF|UDF|HDF|GOODS|COSMOS)[-_ +]?[A-Z0-9]/i;
export const known = (name) => KNOWN.test(name.trim());
/** The pick that stands for a day: a known object if there is one, otherwise the longest. `picks` are longest first. */
export const bestOf = (picks) => picks.find((p) => known(p[0])) ?? picks[0];
