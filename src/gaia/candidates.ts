/**
 * The candidates file: what it must hold, checked entry by entry, and where things sit on the
 * all-sky map. Arithmetic and checking only; nothing here draws. The written form of the schema is
 * public/data/gaia/candidates.schema.json, and a test keeps the two in step.
 *
 * An entry that fails a check is left out and the reason reported; nothing is guessed or filled in
 * beyond what follows from the entry's own numbers (the Thiele-Innes constants from the angles).
 */
import { ICRS_TO_ECLIPTIC, raDecToVec } from '../core/frames';
import { apply } from '../core/vec';
import { thieleInnes } from './orbit';
import type { CheckStatus, CrossCheck, FitQuality, Measured, Transits, WobbleSystem } from './systems';

export const CANDIDATE_SCHEMA = 1;
export const STATUSES: CheckStatus[] = ['unchecked', 'in_review', 'supported', 'refuted'];
export const STATUS_WORDS: Record<CheckStatus, string> = { unchecked: 'Not checked', in_review: 'Under review', supported: 'Supported by a cross-check', refuted: 'Ruled out' };
/** The orbit itself: every candidate must give these, each with its uncertainty. */
export const REQUIRED_PARAMETERS = ['period', 'eccentricity', 't_periastron', 'a0', 'inclination', 'node', 'arg_periastron'] as const;
export const REQUIRED_QUALITY = ['measurements', 'transits', 'degreesOfFreedom', 'chi2', 'rmsMas', 'orbitsCovered'] as const;
const TRANSIT_COLUMNS = ['tDays', 'scanAngleDeg', 'parallaxFactor', 'ccds', 'wobbleMas', 'errorMas', 'modelMas', 'residualMas', 'residualNoOrbitMas'] as const;

export interface ScanCoverage { what: string; source: string; cellDeg: number; min: number; max: number; sources: number; cells: (number | null)[][] }

const RAD = Math.PI / 180;
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const measured = (x: unknown): x is Measured => isObj(x) && isNum(x.value) && isNum(x.error) && x.error >= 0;
const triple = (x: unknown): x is [number, number, number] => Array.isArray(x) && x.length === 3 && x.every(isNum);

/** One entry, checked. Returns the candidate, or the reason it cannot be used. */
export function readCandidate(raw: unknown): WobbleSystem | string {
  if (!isObj(raw)) return 'not an object';
  const sid = raw.sourceId;
  // A string, because the IDs are too long for a JavaScript number to hold exactly.
  if (typeof sid !== 'string' || !/^\d{1,19}$/.test(sid)) return 'sourceId must be a string of digits (a Gaia DR4 source ID)';
  const who = `source ${sid}`;
  if (!isNum(raw.ra) || raw.ra < 0 || raw.ra >= 360 || !isNum(raw.dec) || Math.abs(raw.dec) > 90) return `${who}: ra and dec must be degrees on the sky`;
  if (typeof raw.notes !== 'string') return `${who}: notes must be text (it may be empty)`;
  const cc = raw.crossCheck;
  if (!isObj(cc) || !STATUSES.includes(cc.status as CheckStatus)) return `${who}: crossCheck.status must be one of ${STATUSES.join(', ')}`;
  const checks = cc.checks ?? [];
  if (!Array.isArray(checks) || !checks.every((c) => isObj(c) && typeof c.what === 'string' && ['pass', 'fail', 'inconclusive'].includes(c.result as string))) return `${who}: each cross-check needs "what" and a "result" of pass, fail or inconclusive`;
  const fit = raw.fit;
  if (!isObj(fit) || !isObj(fit.parameters) || !isObj(fit.quality)) return `${who}: fit.parameters and fit.quality are required`;
  const params = fit.parameters as Record<string, unknown>;
  for (const k of REQUIRED_PARAMETERS) if (!measured(params[k])) return `${who}: fit.parameters.${k} must be { value, error }`;
  for (const [k, v] of Object.entries(params)) if (!measured(v)) return `${who}: fit.parameters.${k} must be { value, error }`;
  const p = params as Record<string, Measured>;
  if (!(p.period.value > 0) || p.eccentricity.value < 0 || p.eccentricity.value >= 1 || !(p.a0.value > 0)) return `${who}: the orbit needs a positive period and size and an eccentricity from 0 up to 1`;
  const quality = fit.quality as Record<string, unknown>;
  for (const k of REQUIRED_QUALITY) if (!isNum(quality[k])) return `${who}: fit.quality.${k} must be a number`;
  let transits: Transits | null = null;
  if (raw.transits != null) {
    const t = raw.transits;
    if (!isObj(t)) return `${who}: transits must be an object of equal-length lists`;
    const n = Array.isArray(t.tDays) ? t.tDays.length : -1;
    for (const k of TRANSIT_COLUMNS) if (!Array.isArray(t[k]) || (t[k] as unknown[]).length !== n || !(t[k] as unknown[]).every(isNum)) return `${who}: transits.${k} must be a list of ${Math.max(n, 0)} numbers`;
    if (n > 0) transits = t as unknown as Transits;
  }
  if (raw.position != null && !triple(raw.position)) return `${who}: position must be three numbers (parsecs) or absent`;
  if (raw.velocity != null && !triple(raw.velocity)) return `${who}: velocity must be three numbers (parsecs per year) or absent`;
  const ti = fit.thieleInnes;
  const given = isObj(ti) && isNum(ti.A) && isNum(ti.B) && isNum(ti.F) && isNum(ti.G);
  const mass = raw.starMass;
  return {
    id: `candidate-${sid}`, name: typeof raw.name === 'string' && raw.name ? raw.name : `Candidate ${sid}`, what: typeof raw.what === 'string' ? raw.what : '', kind: 'candidate',
    sourceId: sid, ra: raw.ra, dec: raw.dec,
    distancePc: isNum(raw.distancePc) && raw.distancePc > 0 ? raw.distancePc : null, g: isNum(raw.g) ? raw.g : null, bpRp: isNum(raw.bpRp) ? raw.bpRp : null,
    position: (raw.position as [number, number, number] | undefined) ?? null, velocity: (raw.velocity as [number, number, number] | undefined) ?? null,
    starMass: isObj(mass) && isNum(mass.value) && isNum(mass.error) && typeof mass.source === 'string' ? { value: mass.value, error: mass.error, source: mass.source } : null,
    fit: {
      parameters: p,
      // The constants follow from the size and angles, so a hand-written entry need not repeat them.
      thieleInnes: given ? { A: ti.A as number, B: ti.B as number, F: ti.F as number, G: ti.G as number } : thieleInnes(p.a0.value, p.inclination.value * RAD, p.node.value * RAD, p.arg_periastron.value * RAD),
      parallaxBiasMas: isNum(fit.parallaxBiasMas) ? fit.parallaxBiasMas : 0,
      orbitAu: isNum(fit.orbitAu) && fit.orbitAu > 0 ? fit.orbitAu : null,
      quality: quality as unknown as FitQuality,
      caution: typeof fit.caution === 'string' ? fit.caution : null,
    },
    published: Array.isArray(raw.published) ? (raw.published as WobbleSystem['published']) : [],
    comparison: Array.isArray(raw.comparison) ? (raw.comparison as WobbleSystem['comparison']) : [],
    transits, notes: raw.notes,
    crossCheck: { status: cc.status as CheckStatus, checks: (checks as CrossCheck['checks']).map((c) => ({ what: c.what, result: c.result, note: typeof c.note === 'string' ? c.note : '' })) },
  };
}

/** The whole file. Entries that fail are left out and named in `problems`; a wrong schema number refuses the lot. */
export function readCandidates(json: unknown): { candidates: WobbleSystem[]; problems: string[] } {
  if (!isObj(json) || !Array.isArray(json.candidates)) return { candidates: [], problems: ['candidates.json must be an object with a "candidates" list'] };
  if (json.schema !== CANDIDATE_SCHEMA) return { candidates: [], problems: [`candidates.json has schema ${String(json.schema)}; this viewer reads schema ${CANDIDATE_SCHEMA}`] };
  const candidates: WobbleSystem[] = [], problems: string[] = [], seen = new Set<string>();
  json.candidates.forEach((raw, i) => {
    const got = readCandidate(raw);
    if (typeof got === 'string') problems.push(`Entry ${i + 1}: ${got}`);
    else if (seen.has(got.sourceId)) problems.push(`Entry ${i + 1}: source ${got.sourceId} is listed twice`);
    else { seen.add(got.sourceId); candidates.push(got); }
  });
  return { candidates, problems };
}

/** Ecliptic longitude (0 to 360) and latitude in degrees for a place given by right ascension and declination in degrees. */
export function eclipticOf(raDeg: number, decDeg: number): { lon: number; lat: number } {
  const v = apply(ICRS_TO_ECLIPTIC, raDecToVec(raDeg * RAD, decDeg * RAD));
  return { lon: ((Math.atan2(v[1], v[0]) / RAD) % 360 + 360) % 360, lat: Math.asin(Math.max(-1, Math.min(1, v[2]))) / RAD };
}

/** Mean number of Gaia crossings per source in the sky cell holding a place, or null if the map has none there. */
export function coverageAt(c: ScanCoverage, lonDeg: number, latDeg: number): number | null {
  const ny = c.cells.length, nx = c.cells[0]?.length ?? 0;
  if (!nx) return null;
  const i = Math.min(nx - 1, Math.max(0, Math.floor(lonDeg / c.cellDeg))), j = Math.min(ny - 1, Math.max(0, Math.floor((latDeg + 90) / c.cellDeg)));
  return c.cells[j][i];
}

/** Where a value falls among all the cells of the map, 0 (fewest crossings) to 1 (most). */
export function coverageRank(c: ScanCoverage, value: number): number {
  let below = 0, all = 0;
  for (const row of c.cells) for (const v of row) if (v !== null) { all++; if (v < value) below++; }
  return all ? below / all : 0;
}
