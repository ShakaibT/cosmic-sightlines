/**
 * Identify and measure: the arithmetic behind the tool, with no browser or scene in it.
 * Sky positions are ICRS; directions are unit vectors in the scene's equatorial frame.
 */
import { raDecToVec } from '../core/frames';
import { ARCSEC, DEG, TAU, type Vec3 } from '../core/vec';

export const LY_PER_PC = 3.2615637769;
const KM_PER_PC = 3.0856775814913673e13;
const AU_KM = 149_597_870.7;

/** A direction as right ascension (0 to 2π) and declination, in radians. */
export function vecToRaDec(v: Vec3): { ra: number; dec: number } {
  const r = Math.hypot(v[0], v[1], v[2]);
  return { ra: (Math.atan2(v[1], v[0]) + TAU) % TAU, dec: Math.asin(Math.max(-1, Math.min(1, v[2] / r))) };
}

/** Position angle of b as seen from a: radians from north through east, 0 to 2π. */
export function positionAngle(a: Vec3, b: Vec3): number {
  const p = vecToRaDec(a), q = vecToRaDec(b), dRa = q.ra - p.ra;
  return (Math.atan2(Math.sin(dRa) * Math.cos(q.dec), Math.cos(p.dec) * Math.sin(q.dec) - Math.sin(p.dec) * Math.cos(q.dec) * Math.cos(dRa)) + TAU) % TAU;
}

/** An angle in the unit that suits its size: degrees, arcminutes or arcseconds. */
export function formatAngle(rad: number): string {
  const deg = Math.abs(rad) / DEG;
  if (deg >= 1) return `${deg.toFixed(deg >= 10 ? 1 : 2)}°`;
  if (deg * 60 >= 1) return `${(deg * 60).toFixed(deg * 60 >= 10 ? 1 : 2)}′`;
  const s = deg * 3600;
  return `${s.toFixed(s >= 10 ? 1 : 2)}″`;
}

/**
 * Read a typed sky position. Accepted: hours and degrees in parts ("5h 34m 32s +22° 00′ 52″",
 * "05:34:32 +22:00:52", "05 34 32 +22 00 52", "5h 34.5m +22d 01m"), or two plain numbers taken as
 * degrees ("83.633 22.014", "83.633, -5.4"). Anything else, or a value out of range, gives null.
 */
export function parseSkyPosition(text: string): { ra: number; dec: number } | null {
  const t = text.trim().replace(/[−–]/g, '-').replace(/[’′]/g, "'").replace(/[”″]/g, '"').replace(/\s+/g, ' ');
  const ok = (raDeg: number, decDeg: number, parts: number[]) =>
    raDeg >= 0 && raDeg < 360 && Math.abs(decDeg) <= 90 && parts.every((p) => p < 60) ? { ra: raDeg * DEG, dec: decDeg * DEG } : null;
  let m = /^(\d{1,2})\s?[h: ]\s?(\d{1,2})\s?[m: ]\s?(\d{1,2}(?:\.\d+)?)\s?s?\s?,?\s?([+-]?)\s?(\d{1,2})\s?[d°: ]\s?(\d{1,2})\s?[m': ]\s?(\d{1,2}(?:\.\d+)?)\s?["s]?$/i.exec(t);
  if (m) {
    const h = +m[1] + +m[2] / 60 + +m[3] / 3600, d = +m[5] + +m[6] / 60 + +m[7] / 3600;
    return h < 24 ? ok(h * 15, m[4] === '-' ? -d : d, [+m[2], +m[3], +m[6], +m[7]]) : null;
  }
  m = /^(\d{1,2})\s?[h:]\s?(\d{1,2}(?:\.\d+)?)\s?m?\s?,?\s?([+-]?)\s?(\d{1,2})\s?[d°:]\s?(\d{1,2}(?:\.\d+)?)\s?[m']?$/i.exec(t);
  if (m) {
    const h = +m[1] + +m[2] / 60, d = +m[4] + +m[5] / 60;
    return h < 24 ? ok(h * 15, m[3] === '-' ? -d : d, [+m[2], +m[5]]) : null;
  }
  m = /^(\d{1,3}(?:\.\d+)?)\s?°?\s?[, ]\s?([+-]?\d{1,2}(?:\.\d+)?)\s?°?$/.exec(t);
  if (m) return ok(+m[1], +m[2], []);
  return null;
}

/** How far round a click to search, in degrees: about 14 screen pixels, between 2 arcseconds and a quarter of a degree. */
export function identifyRadiusDeg(fovRad: number, heightPx: number): number {
  const r = ((fovRad / Math.max(1, heightPx)) * 14) / DEG;
  return Math.max(2 / 3600, Math.min(0.25, r));
}

/** The question put to SIMBAD: the six most-cited objects inside a circle, with what they are and what fixes their distance. */
export function simbadQuery(raDeg: number, decDeg: number, radiusDeg: number): string {
  const p = `POINT('ICRS', ${raDeg.toFixed(6)}, ${decDeg.toFixed(6)})`;
  return `SELECT TOP 6 main_id, otypedef.description AS kind, ra, dec, plx_value, plx_err, rvz_redshift, nbref, DISTANCE(POINT('ICRS', ra, dec), ${p}) AS sep `
    + `FROM basic LEFT JOIN otypedef USING (otype) WHERE CONTAINS(POINT('ICRS', ra, dec), CIRCLE('ICRS', ${raDeg.toFixed(6)}, ${decDeg.toFixed(6)}, ${radiusDeg.toFixed(6)})) = 1 ORDER BY nbref DESC`;
}

export interface SkyObject {
  name: string;
  /** SIMBAD's description of the object type, e.g. "Pulsar". */
  kind: string | null;
  raDeg: number; decDeg: number;
  /** Angle from the click, radians. */
  sepRad: number;
  /** How many papers SIMBAD links to it: a rough measure of how well known it is. */
  refs: number;
  redshift: number | null;
  distancePc: number | null;
  /** What the distance rests on. A redshift distance is a rough one. */
  distanceFrom: 'parallax' | 'redshift' | null;
}

const H0 = 70, C_KMS = 299_792.458;

/**
 * A distance from what SIMBAD holds, or none. A parallax is used when it is at least five times its
 * error. A redshift between 0.003 and 0.1 gives a Hubble-law distance (70 km/s per megaparsec):
 * nearer than that a galaxy's own motion swamps the expansion, and farther the simple law no longer holds.
 */
export function distanceFrom(plx: number | null, plxErr: number | null, z: number | null): Pick<SkyObject, 'distancePc' | 'distanceFrom'> {
  if (plx != null && plx > 0 && plxErr != null && plxErr > 0 && plx / plxErr >= 5) return { distancePc: 1000 / plx, distanceFrom: 'parallax' };
  if (z != null && z >= 0.003 && z <= 0.1) return { distancePc: ((C_KMS * z) / H0) * 1e6, distanceFrom: 'redshift' };
  return { distancePc: null, distanceFrom: null };
}

/** SIMBAD pads its names and marks some with a prefix ("NAME Crab Nebula", "* alf Lyr"). */
export const tidyName = (id: string): string => id.replace(/\s+/g, ' ').trim().replace(/^(NAME|\*\*?|V\*|EM\*|Cl\*) /, '');

/** Turn SIMBAD's JSON answer into objects. Rows without a name or a position are dropped; an unexpected shape gives an empty list. */
export function parseSimbad(json: unknown): SkyObject[] {
  const j = json as { metadata?: { name: string }[]; data?: unknown[][] } | null;
  if (!j || !Array.isArray(j.metadata) || !Array.isArray(j.data)) return [];
  const col = (n: string) => j.metadata!.findIndex((c) => c.name === n);
  const [iName, iKind, iRa, iDec, iPlx, iErr, iZ, iRefs, iSep] = ['main_id', 'kind', 'ra', 'dec', 'plx_value', 'plx_err', 'rvz_redshift', 'nbref', 'sep'].map(col);
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const out: SkyObject[] = [];
  for (const row of j.data) {
    if (!Array.isArray(row)) continue;
    const name = typeof row[iName] === 'string' ? tidyName(row[iName] as string) : '', ra = num(row[iRa]), dec = num(row[iDec]);
    if (!name || ra == null || dec == null) continue;
    const z = num(row[iZ]);
    out.push({
      name, kind: typeof row[iKind] === 'string' ? (row[iKind] as string) : null, raDeg: ra, decDeg: dec,
      sepRad: (num(row[iSep]) ?? 0) * DEG, refs: num(row[iRefs]) ?? 0, redshift: z != null && z >= 0.003 ? z : null,
      ...distanceFrom(num(row[iPlx]), num(row[iErr]), z),
    });
  }
  return out;
}

/** Width across the line of sight that an angle spans at a distance, in parsecs. */
export const sizeAtPc = (distancePc: number, angleRad: number): number => 2 * distancePc * Math.tan(angleRad / 2);

/** A length in the unit that suits it: kilometers, astronomical units or light-years. */
export function formatLength(pc: number): string {
  const km = pc * KM_PER_PC, ly = pc * LY_PER_PC;
  // Three figures: more would claim a precision the distance does not have.
  const sig = (x: number) => (x >= 100 ? Number(x.toPrecision(3)).toLocaleString('en-US') : x.toPrecision(3).replace(/\.?0+$/, ''));
  if (km < 0.1 * AU_KM) return `${sig(km)} km`;
  if (ly < 0.1) return `${sig(km / AU_KM)} AU`;
  if (ly < 1e6) return `${sig(ly)} light-years`;
  if (ly < 1e9) return `${sig(ly / 1e6)} million light-years`;
  return `${sig(ly / 1e9)} billion light-years`;
}

/** Points along the shortest arc on the sky between two directions (both ends included). */
export function arcPoints(a: Vec3, b: Vec3, n: number): Vec3[] {
  const w = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))), s = Math.sin(w);
  const out: Vec3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, ka = s < 1e-9 ? 1 - t : Math.sin((1 - t) * w) / s, kb = s < 1e-9 ? t : Math.sin(t * w) / s;
    const v: Vec3 = [a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb], r = Math.hypot(v[0], v[1], v[2]) || 1;
    out.push([v[0] / r, v[1] / r, v[2] / r]);
  }
  return out;
}

export { ARCSEC, raDecToVec };
