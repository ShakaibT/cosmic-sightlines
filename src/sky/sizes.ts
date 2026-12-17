/**
 * The size line-up: what can stand in it, how wide each thing is and who says so, where each stands in
 * the row, and the sentences that compare them. Nothing here draws anything, so it can be tested alone.
 *
 * Widths are true; the gaps between bodies are not (they stand side by side, not where they really are).
 */
import { R_SUN_KM } from '../core/constants';
import { BODIES, SATURN_RINGS } from '../ephem/system';
import { STARS, SMALL, type StarSize } from './sizes.data';

/** How a thing is drawn: a spacecraft model, a surface map, Earth's own maps, the Sun's picture, a plain ball, a star's disc. */
export type Draw = 'model' | 'map' | 'earth' | 'sun' | 'plain' | 'disc';
export type SizeGroup = 'craft' | 'small' | 'moon' | 'planet' | 'star';
export const GROUP_NAMES: Record<SizeGroup, string> = { craft: 'Spacecraft', small: 'Asteroids, comets and dwarf planets', moon: 'Moons', planet: 'Planets', star: 'Stars' };

export interface Sized {
  id: string;
  label: string;
  group: SizeGroup;
  /** Kilometres across: the diameter of a round body, the longest side of anything else. */
  widthKm: number;
  /** The room it takes in the row where that is more than its width: Saturn's rings, km. */
  roomKm?: number;
  /** For a star whose published sizes disagree: the smallest and largest published width, km. */
  rangeKm?: [number, number];
  draw: Draw;
  colour: string;
  /** Surface temperature, K, for a star's colour. */
  teffK?: number;
  texture?: string;
  /** Not round, but drawn as a ball because no model of its shape is in the site. */
  rough?: boolean;
  /** Where the width comes from, in a few words. */
  source: string;
}

const HORIZONS = 'JPL Horizons data sheet';
const SOURCE: Record<string, string> = { sun: 'IAU 2015 nominal solar radius', earth: 'IAU 2015 nominal equatorial radius', moon: 'JPL Horizons (IAU mean radius)' };

/** Everything built into the site that has a size: spacecraft with a model, and round bodies with a radius. */
const BUILT_IN: Sized[] = BODIES.flatMap((b): Sized[] => {
  if ((b.kind === 'spacecraft' || b.kind === 'probe') && b.sizeKm)
    return [{ id: b.id, label: b.label, group: 'craft', widthKm: b.sizeKm, draw: 'model', colour: b.color, source: 'longest side of the agency’s 3D model' }];
  if (!b.radiusKm) return [];
  const group: SizeGroup = b.kind === 'star' ? 'star' : b.kind === 'planet' ? 'planet' : b.kind === 'moon' ? 'moon' : 'small';
  const draw: Draw = b.id === 'sun' ? 'sun' : b.id === 'earth' ? 'earth' : b.texture ? 'map' : 'plain';
  return [{ id: b.id, label: b.label, group, widthKm: 2 * b.radiusKm, draw, colour: b.color, texture: b.texture, roomKm: b.id === 'saturn' ? 2 * SATURN_RINGS.aOuter : undefined, teffK: b.id === 'sun' ? 5772 : undefined, source: SOURCE[b.id] ?? (b.kind === 'planet' ? 'IAU equatorial radius' : HORIZONS) }];
});

const starSized = (s: StarSize): Sized => ({
  id: s.id, label: s.label, group: 'star', widthKm: 2 * s.radiusSuns * R_SUN_KM,
  rangeKm: s.rangeSuns ? [2 * s.rangeSuns[0] * R_SUN_KM, 2 * s.rangeSuns[1] * R_SUN_KM] : undefined,
  draw: 'disc', colour: '#ffffff', teffK: s.teffK, source: s.source,
});

export const CATALOGUE: Sized[] = [
  ...BUILT_IN,
  ...SMALL.map((s): Sized => ({ id: s.id, label: s.label, group: 'small', widthKm: s.widthKm, draw: 'plain', colour: s.colour, rough: s.rough, source: s.source })),
  ...STARS.map(starSized),
];
const BY_ID = new Map(CATALOGUE.map((s) => [s.id, s]));

/** The stars of other planetary systems are named "host:" and the star's name in the Exoplanet Archive. */
export const HOST = 'host:';
/** [temperature K, radius in Suns] of a planet-hosting star, or null if it is not known (yet). */
export type HostLookup = (name: string) => [number | null, number | null] | null;

/** One thing by its id; a planet-hosting star needs `hosts` to look its size up. Null if unknown or sizeless. */
export function sized(id: string, hosts?: HostLookup): Sized | null {
  if (!id.startsWith(HOST)) return BY_ID.get(id) ?? null;
  const name = id.slice(HOST.length), star = hosts?.(name);
  if (!star || star[1] === null) return null;
  return { id, label: name, group: 'star', widthKm: 2 * star[1] * R_SUN_KM, draw: 'disc', colour: '#ffffff', teffK: star[0] ?? undefined, source: 'NASA Exoplanet Archive' };
}

/** The most that can stand in one row. */
export const MAX_LINEUP = 18;
/** The ids that can be lined up, smallest first, each once, at most MAX_LINEUP. */
export function ordered(ids: readonly string[], hosts?: HostLookup): Sized[] {
  const seen = new Set<string>(), out: Sized[] = [];
  for (const id of ids) {
    const s = seen.has(id) ? null : sized(id, hosts);
    if (s) { seen.add(id); out.push(s); }
  }
  return out.sort((a, b) => a.widthKm - b.widthKm).slice(0, MAX_LINEUP);
}

/**
 * The ladder: one pull-back from a spacecraft to the largest star here whose width was measured directly.
 */
export const LADDER: string[] = ['hubble', 'iss', 'bennu', 'halley', 'ceres', 'moon', 'earth', 'jupiter', 'sun', 'pollux', 'arcturus', 'rigel', 'betelgeuse', 'vycma'];
export const PRESETS: { id: string; label: string; ids: string[] }[] = [
  { id: 'ladder', label: 'The ladder: a spacecraft to the largest stars', ids: LADDER },
  { id: 'earth-sun', label: 'Earth and the Sun', ids: ['earth', 'sun'] },
  { id: 'craft', label: 'Hubble, Webb and the space station', ids: ['hubble', 'jwst', 'iss'] },
  { id: 'planets', label: 'The eight planets', ids: ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'] },
  { id: 'moons', label: 'Moons and dwarf planets', ids: ['ceres', 'charon', 'pluto', 'europa', 'moon', 'io', 'callisto', 'titan', 'ganymede', 'mercury'] },
  { id: 'stars', label: 'The Sun and larger stars', ids: ['sun', 'sirius', 'pollux', 'arcturus', 'aldebaran', 'rigel', 'antares', 'betelgeuse', 'vycma'] },
];

/** What a body is compared with when "compare sizes" is pressed on its card. */
export function companionsOf(id: string): string[] {
  const s = BY_ID.get(id);
  if (id.startsWith(HOST)) return ['sun', id];
  if (!s) return [];
  if (s.group === 'craft') return id === 'iss' ? ['hubble', 'iss'] : id === 'hubble' ? ['hubble', 'jwst', 'iss'] : [id, 'hubble', 'iss'];
  if (s.group === 'star') return id === 'sun' ? ['earth', 'jupiter', 'sun'] : ['sun', id];
  if (id === 'earth') return ['moon', 'earth', 'sun'];
  return [id, 'earth'];
}

// --- Where each thing stands -------------------------------------------------------------------------

/** The gap between neighbours, as a share of the geometric mean of their widths: wide enough to tell them apart, narrow enough to keep both in view. */
export const GAP = 0.5;
/** The room a thing takes in the row: its width, or the largest published width for a star with a range. */
export const footprint = (s: Sized): number => s.roomKm ?? s.rangeKm?.[1] ?? s.widthKm;
/** How tall a thing stands: its width, or the largest published width for a star with a range. */
export const height = (s: Sized): number => s.rangeKm?.[1] ?? s.widthKm;

export interface Row { centre: number[]; left: number[]; right: number[] }
/** Places for a row of things, km along the row from the left edge of the first. `widths` are footprints, smallest first. */
export function rowOf(widths: readonly number[]): Row {
  const centre: number[] = [], left: number[] = [], right: number[] = [];
  let x = 0;
  widths.forEach((w, i) => {
    if (i > 0) x += GAP * Math.sqrt(w * widths[i - 1]);
    left.push(x); centre.push(x + w / 2); right.push(x + w);
    x += w;
  });
  return { centre, left, right };
}

/** A stretch of the row that the view is fitted to: left edge, right edge, and the tallest thing in it, km. */
export interface Span { left: number; right: number; tall: number }
/**
 * What the view shows at a step: null for the whole row; step 0 for the first thing alone; step k for
 * thing k with the one before it, so each new arrival is seen beside what was last the big one.
 */
export function spanOf(row: Row, widths: readonly number[], step: number | null): Span {
  const n = widths.length;
  if (n === 0) return { left: 0, right: 1, tall: 1 };
  if (step === null) return { left: row.left[0], right: row.right[n - 1], tall: widths[n - 1] };
  const k = Math.max(0, Math.min(n - 1, Math.round(step)));
  // Alone, a thing is given room on both sides.
  if (k === 0) return { left: row.left[0] - widths[0] * 0.3, right: row.right[0] + widths[0] * 0.3, tall: widths[0] };
  return { left: row.left[Math.max(0, k - 1)], right: row.right[k], tall: widths[k] };
}

/**
 * The view part-way from one span to another, `u` from 0 to 1. The width changes by equal ratios (so a
 * pull-back across a factor of a million moves at a steady pace) and the edges move in step with it, so
 * whatever is inside both spans stays in view all the way.
 */
export function between(a: Span, b: Span, u: number): Span {
  const t = Math.max(0, Math.min(1, u));
  const wa = a.right - a.left, wb = b.right - b.left;
  const g = Math.abs(Math.log(wb / wa)) < 1e-9 ? t : (wa * (wb / wa) ** t - wa) / (wb - wa);
  return { left: a.left + (b.left - a.left) * g, right: a.right + (b.right - a.right) * g, tall: a.tall + (b.tall - a.tall) * g };
}

/** The view at a point along the walk up the row: whole numbers are the steps, fractions are between them. */
export function spanAlong(row: Row, widths: readonly number[], p: number): Span {
  const n = widths.length, q = Math.max(0, Math.min(n - 1, p)), k = Math.floor(q), f = q - k;
  const ease = f * f * (3 - 2 * f);
  return f === 0 ? spanOf(row, widths, k) : between(spanOf(row, widths, k), spanOf(row, widths, k + 1), ease);
}

/** Room left round the fitted span, as a multiple. */
export const MARGIN = 1.14;
/**
 * How far back the camera stands to fit a span, km, for a view `aspect` wide by one high with vertical
 * field `fovRad`. `wide` and `high` are the shares of the view that are free of panels.
 */
export function fitDistance(span: Span, aspect: number, fovRad: number, wide = 1, high = 1): number {
  const t = Math.tan(fovRad / 2);
  return MARGIN * Math.max((span.right - span.left) / (2 * t * aspect * wide), span.tall / (2 * t * high));
}

// --- The comparison in words -------------------------------------------------------------------------

const NAMES: [number, string][] = [[1e18, 'quintillion'], [1e15, 'quadrillion'], [1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']];
const sig = (x: number, digits: number): number => Number(x.toPrecision(digits));
/** A count in words a reader can say: "3.7", "109", "1,300", "1.3 million". */
export function count(n: number): string {
  if (!(n > 0) || !Number.isFinite(n)) return '0';
  if (n >= 1e21) { const e = Math.floor(Math.log10(n)); return `${sig(n / 10 ** e, 2)} × 10^${e}`; }
  for (const [size, name] of NAMES) if (n >= size) return `${sig(n / size, n / size < 10 ? 2 : 3).toLocaleString('en-US')} ${name}`;
  if (n < 10) return String(sig(n, 2));
  return sig(n, 3).toLocaleString('en-US');
}

/** A width in the unit a reader would expect. */
export function widthWords(km: number): string {
  if (km < 1) return `${sig(km * 1000, 3).toLocaleString('en-US')} m`;
  if (km < 1e5) return `${(km < 100 ? sig(km, 3) : km < 1000 ? Math.round(km * 10) / 10 : Math.round(km)).toLocaleString('en-US')} km`;
  if (km < 1e6) return `${sig(km, 4).toLocaleString('en-US')} km`;
  if (km < 1e9) return `${sig(km / 1e6, 3).toLocaleString('en-US')} million km`;
  return `${sig(km / 1e9, 3).toLocaleString('en-US')} billion km`;
}

const round = (s: Sized): boolean => s.draw !== 'model' && !s.rough;
const the = (s: Sized): string => (s.id === 'sun' || s.id === 'moon' || s.id === 'iss' ? `the ${s.label}` : s.label);
const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * One sentence comparing a larger thing with a smaller one: how many times as wide, and (for two round
 * bodies) how many times the volume. A star with a range of published sizes gets "between … and …".
 */
export function compareWords(big: Sized, small: Sized): string {
  const r = big.widthKm / small.widthKm;
  if (r < 1) return compareWords(small, big);
  if (Math.abs(r - 1) < 0.005) return `${cap(the(big))} and ${the(small)} are the same width.`;
  const wide = big.rangeKm ? `between ${count(big.rangeKm[0] / small.widthKm)} and ${count(big.rangeKm[1] / small.widthKm)}` : count(r);
  const first = `${cap(the(big))} is ${wide} times as wide as ${the(small)}`;
  if (!round(big) || !round(small)) return `${first}.`;
  const volume = big.rangeKm ? `between ${count((big.rangeKm[0] / small.widthKm) ** 3)} and ${count((big.rangeKm[1] / small.widthKm) ** 3)}` : count(r ** 3);
  return `${first}, and ${volume} times its volume.`;
}

/** A thing's size in a line: its width, and the range where published sizes disagree. */
export function sizeLine(s: Sized): string {
  const suns = (km: number) => count(km / (2 * R_SUN_KM));
  if (s.group === 'star' && s.id !== 'sun') return s.rangeKm ? `${suns(s.rangeKm[0])} to ${suns(s.rangeKm[1])} × the Sun’s width` : `${suns(s.widthKm)} × the Sun’s width`;
  return `${widthWords(s.widthKm)} ${s.draw === 'model' ? 'long' : 'across'}${s.roomKm ? `, ${widthWords(s.roomKm)} with its rings` : ''}`;
}

// --- Links -------------------------------------------------------------------------------------------

const ITEM = /^[A-Za-z0-9 .+'()*:_-]{1,48}$/;
/** The line-up as it is written in a link: a preset's name, or the ids with commas between. */
export function encodeLineup(ids: readonly string[]): string {
  const preset = PRESETS.find((p) => p.ids.length === ids.length && [...p.ids].sort().join() === [...ids].sort().join());
  return preset ? preset.id : ids.join(',');
}
/** Read a line-up from a link; null if it names nothing usable. Whether each id is real is checked when it is opened. */
export function decodeLineup(text: string): string[] | null {
  const preset = PRESETS.find((p) => p.id === text);
  if (preset) return [...preset.ids];
  const ids = text.split(',').filter((t) => ITEM.test(t)).slice(0, MAX_LINEUP);
  return ids.length ? [...new Set(ids)] : null;
}
