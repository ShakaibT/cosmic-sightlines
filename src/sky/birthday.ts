/**
 * Your birthday sky: the rules, with no browser and no drawing in them.
 *
 * A date gives what Hubble, Webb and Roman were looking at that day (from the observing log, built by
 * scripts/fetch-birthday.mjs) and a "birthday star": a star whose light left it about when the visitor
 * was born (from the list built by scripts/build-birthday-stars.mjs).
 */

export type Craft = 'hubble' | 'jwst' | 'roman';
export const CRAFTS: Craft[] = ['hubble', 'jwst', 'roman'];
export const CRAFT_NAMES: Record<Craft, string> = { hubble: 'Hubble', jwst: 'Webb', roman: 'Roman' };
/** The first year each telescope has a file for. */
export const FIRST_YEAR: Record<Craft, number> = { hubble: 1990, jwst: 2022, roman: 2026 };

/** One thing a telescope looked at on a day: [name as the observers typed it, RA deg, Dec deg, minute of the day it began (UTC), minutes on it, instrument]. */
export type Pick = [string, number, number, number, number, string];
/** The best pick of one year for a day of the year: [year, name, RA deg, Dec deg, minutes, instrument]. */
export type YearPick = [number, string, number, number, number, string];
/** A star that can be a birthday star: [name, RA deg, Dec deg, V magnitude, light-years, error in light-years, constellation]. */
export type StarRow = [string, number, number, number, number, number, string];

export interface BirthDate { y: number; m: number; d: number }

const leap = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n: number): string => String(n).padStart(2, '0');

/**
 * A date as a date box gives it ("1998-03-14"). Null for anything that is not a real day, a day after
 * `today`, or a year before 1900. The date is a calendar day as the visitor knows it; no time zone is applied.
 */
export function parseBirthDate(text: string, today: BirthDate): BirthDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > (mo === 2 && leap(y) ? 29 : DAYS[mo - 1])) return null;
  if (y > today.y || (y === today.y && (mo > today.m || (mo === today.m && d > today.d)))) return null;
  return { y, m: mo, d };
}

export const todayOf = (now: Date): BirthDate => ({ y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() });

/** "MM-DD", the key of a day in a year's file. */
export const dayKey = (b: { m: number; d: number }): string => `${pad(b.m)}-${pad(b.d)}`;

/** The day to look up in `year` for a birthday: 29 February falls on 28 February in a year that has none. */
export const dayKeyIn = (key: string, year: number): string => (key === '02-29' && !leap(year) ? '02-28' : key);

/** "14 March", or "14 March 1998" with the year. */
export const dayWords = (b: BirthDate, withYear: boolean): string => `${b.d} ${MONTHS[b.m - 1]}${withYear ? ` ${b.y}` : ''}`;

/** Age in years with its fraction, by the calendar: whole birthdays passed plus the share of the present year gone. */
export function ageYears(b: BirthDate, today: BirthDate): number {
  const had = today.m > b.m || (today.m === b.m && today.d >= b.d);
  const whole = today.y - b.y - (had ? 0 : 1);
  const lastYear = had ? today.y : today.y - 1;
  const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, Math.min(d, m === 2 && !leap(y) ? 28 : d));
  const last = day(lastYear, b.m, b.d), next = day(lastYear + 1, b.m, b.d);
  return whole + (Date.UTC(today.y, today.m - 1, today.d) - last) / (next - last);
}

/** Whether a telescope has a file for a year. */
export const flying = (craft: Craft, year: number, thisYear: number): boolean => year >= FIRST_YEAR[craft] && year <= thisYear;

export interface StarChoice {
  star: StarRow;
  /** The star's distance agrees with the age within the distance's own uncertainty. */
  within: boolean;
  /** Light-years the star is beyond the age (negative: nearer), for a star that does not agree. */
  off: number;
}

/**
 * The birthday star for an age in years: the brightest star whose distance in light-years equals the age
 * within the distance's own uncertainty. When no star does, the one whose distance is nearest the age, and
 * `within` is false. Null while the age is less than the distance of the nearest star: light that left on
 * the day of birth has not reached one yet.
 */
export function pickStar(stars: StarRow[], age: number): StarChoice | null {
  if (!stars.length || !(age >= 0)) return null;
  const nearest = stars.reduce((a, b) => (b[4] - b[5] < a[4] - a[5] ? b : a));
  if (age < nearest[4] - nearest[5]) return null;
  let best: StarRow | null = null;
  for (const s of stars) if (Math.abs(s[4] - age) <= s[5] && (!best || s[3] < best[3])) best = s;
  if (best) return { star: best, within: true, off: best[4] - age };
  let near = stars[0];
  for (const s of stars) if (Math.abs(s[4] - age) < Math.abs(near[4] - age)) near = s;
  return { star: near, within: false, off: near[4] - age };
}

/** How many of the stars (x, y, z in parsecs from the Sun, three numbers each) lie within `ly` light-years. */
export function countWithin(pos: Float32Array, n: number, ly: number): number {
  const pc = ly / 3.2615637769, r2 = pc * pc;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (x * x + y * y + z * z <= r2) count++;
  }
  return count;
}

/** The highest a star at declination `dec` climbs above the horizon at latitude `lat`, both in degrees. Zero or less: it never rises. */
export const highestAltitude = (lat: number, dec: number): number => 90 - Math.abs(lat - dec);

const CATALOGS = /^(NGC|IC|UGC|HD|HIP|HR|GJ|ARP|ABELL|MRK|PKS|ESO|IRAS|PSR|WR|3C|SN|WASP|HAT|TOI|KEPLER|TRAPPIST|LHS|GL)[-_ ]?(?=\d)/i;
const SMALL = new Set(['OF', 'THE', 'AND', 'IN', 'TO', 'A']);
/** A catalog's letters stay as they are, a plain word gets one capital, anything with a digit in it is left alone. */
const word = (w: string, first: boolean): string => {
  if (/\d/.test(w) || w.length < 4 && !SMALL.has(w) || w !== w.toUpperCase()) return w;
  if (!first && SMALL.has(w)) return w.toLowerCase();
  return w[0] + w.slice(1).toLowerCase();
};

/**
 * A target name as the observers typed it, made easier to read without changing what it says:
 * "NGC-1068" to "NGC 1068", "M-31-FIELD2" to "M31 Field2", "JUPITER" to "Jupiter". A sign between digits
 * (as in a position, "J1234+5678") is kept.
 */
export function tidyTarget(name: string): string {
  let s = name.trim().replace(/^NAME[-_ ]/i, '');
  s = s.replace(/^M(?:ESSIER)?[-_ ]?(\d{1,3})(?=$|[-_ ])/i, 'M$1');
  s = s.replace(CATALOGS, (_m, p: string) => `${p.toUpperCase()} `);
  s = s.replace(/_/g, ' ').replace(/(?<![\d ])-(?!\d)|(?<=[A-Za-z])-(?=\d)|(?<=\d)-(?=[A-Za-z])/g, ' ').replace(/(?<=[A-Za-z])\+(?=[A-Za-z])/g, ' ').replace(/\s+/g, ' ').trim();
  return s.split(' ').map((w, i) => word(w, i === 0)).join(' ');
}

/** A name that points at a catalogued or well-known thing, not a survey field or a run of coordinates. */
const KNOWN = /^(NGC|IC|M\d|ARP|ABELL|UGC|3C|HD|HR|HIP|GJ|SN|PSR|MRK|Jupiter|Saturn|Mars|Venus|Uranus|Neptune|Pluto|Moon|Io|Europa|Ganymede|Callisto|Titan|Comet|Ceres|Vesta|Eta|Alpha|Beta|Vega|Orion|Crab|Eagle|Carina|TRAPPIST|WASP|Proxima|Sgr|LMC|SMC|Omega|HUDF|UDF|HDF|GOODS|COSMOS)\b/i;
export const knownTarget = (name: string): boolean => KNOWN.test(tidyTarget(name));

const DEG = Math.PI / 180;
/** The angle between two sky positions, in degrees. */
export function separationDeg(ra1: number, dec1: number, ra2: number, dec2: number): number {
  const c = Math.sin(dec1 * DEG) * Math.sin(dec2 * DEG) + Math.cos(dec1 * DEG) * Math.cos(dec2 * DEG) * Math.cos((ra1 - ra2) * DEG);
  return Math.acos(Math.max(-1, Math.min(1, c))) / DEG;
}

export interface GalleryPlace { id: string; title: string; ra: number; dec: number }
/** The gallery picture, if any, whose center is within `withinDeg` of a position. */
export function galleryMatch(ra: number, dec: number, gallery: GalleryPlace[], withinDeg = 0.25): GalleryPlace | null {
  let best: GalleryPlace | null = null, bestSep = withinDeg;
  for (const g of gallery) { const sep = separationDeg(ra, dec, g.ra, g.dec); if (sep <= bestSep) { best = g; bestSep = sep; } }
  return best;
}

/** A day's picks in the order to show them: a place that is one of the gallery's pictures first, then known objects, then by time spent. The order within each group is kept. */
export function orderPicks(picks: Pick[], gallery: GalleryPlace[]): Pick[] {
  const rank = (p: Pick) => (galleryMatch(p[1], p[2], gallery) ? 0 : knownTarget(p[0]) ? 1 : 2);
  return picks.map((p, i) => ({ p, i, r: rank(p) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.p);
}

/** "2 h 15 min" or "40 min". */
export const minutesWords = (min: number): string => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`);

/** Light-years in words, to the precision the uncertainty allows. */
export const lyWords = (ly: number, err: number): string => `${ly.toFixed(err < 0.05 ? 2 : 1)} ± ${err < 0.05 ? err.toFixed(2) : err.toFixed(1)} light-years`;

/** What to say about how well the star fits the age. */
export function starFit(c: StarChoice): string {
  if (c.within) return 'The light you see from it tonight left it about when you were born.';
  const years = Math.abs(c.off);
  const span = years < 1 ? `${Math.max(1, Math.round(years * 12))} month${Math.round(years * 12) > 1 ? 's' : ''}` : `${years.toFixed(1)} years`;
  return c.off > 0 ? `No star fits your age exactly. This is the closest: its light left ${span} before you were born.` : `No star fits your age exactly. This is the closest: its light left ${span} after you were born.`;
}

export interface CardFacts {
  date: BirthDate;
  /** Whether the visitor ticked the box to show the year. */
  withYear: boolean;
  /** What a telescope was looking at, if anything was chosen: its name, the tidied target, and the year it was seen. */
  seen: { craft: Craft; target: string; year: number } | null;
  star: { name: string; ly: number; constellation: string } | null;
}

/**
 * The words on the share card. The year of birth is left out unless `withYear`, and then the year of the
 * observation is left out too when it is the year of birth and the box is not ticked.
 */
export function cardLines(f: CardFacts): { title: string; lines: string[] } {
  const lines: string[] = [];
  if (f.seen) {
    const sameYear = f.seen.year === f.date.y;
    const when = sameYear ? (f.withYear ? ' that day' : ' on this day') : ` on this day in ${f.seen.year}`;
    // An observation in the year of birth names that year only when the visitor chose to show it.
    lines.push(`${CRAFT_NAMES[f.seen.craft]} was looking at ${f.seen.target}${when}.`);
  }
  if (f.star) lines.push(`My birthday star is ${f.star.name}, ${Math.round(f.star.ly)} light-years away in ${f.star.constellation}.`);
  return { title: `My birthday sky · ${dayWords(f.date, f.withYear)}`, lines };
}

/** The sources named on every card. */
export const CARD_CREDITS = 'Observing log: MAST at STScI (NASA, ESA, CSA). Star distances: Hipparcos (ESA), HYG.';

/** The card's file name, which never holds the date. */
export const cardFileName = (shape: 'portrait' | 'wide'): string => `my-birthday-sky-${shape === 'portrait' ? '4x5' : 'wide'}.png`;
