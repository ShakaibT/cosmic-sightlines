/**
 * The daily game, "Where in the sky?": the rules, with no browser in them so they can be tested.
 *
 * One telescope picture a day, the same for everyone, its name hidden. The visitor marks where on the sky
 * they think it sits; the miss is the angle from the mark to the middle of the picture, and a mark inside
 * the picture's own outline is a hit. Up to five guesses.
 */
import { angleBetween, DEG, type Vec3 } from '../core/vec';
import { positionAngle } from '../sky/measure';

/** Milliseconds at the start of day 1, UTC. The same value as in `scripts/lib/game.mjs`, which writes the schedule. */
export const GAME_EPOCH_UTC = Date.UTC(2026, 11, 15);
const DAY_MS = 86_400_000;
/** The game's day number at an instant. The day turns over at midnight UTC, so everyone has the same puzzle at the same moment. */
export const dayNumber = (ms: number): number => Math.floor((ms - GAME_EPOCH_UTC) / DAY_MS) + 1;
/** Milliseconds until the next puzzle. */
export const untilNext = (ms: number): number => GAME_EPOCH_UTC + dayNumber(ms) * DAY_MS - ms;
/** That wait in words: "5 hours 12 minutes". */
export function waitWords(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000)), h = Math.floor(min / 60), m = min % 60;
  const part = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return h && m ? `${part(h, 'hour')} ${part(m, 'minute')}` : h ? part(h, 'hour') : part(m, 'minute');
}

export const MAX_GUESSES = 5;

/**
 * The picture for a day. Days run along the schedule and start again at its end. A scheduled picture that
 * is no longer in the gallery gives way to the next one that is, so a day always has a puzzle.
 */
export function puzzleFor(day: number, schedule: readonly string[], has: (id: string) => boolean = () => true): string | null {
  const n = schedule.length;
  if (!n) return null;
  const at = (((Math.max(1, Math.floor(day)) - 1) % n) + n) % n;
  for (let i = 0; i < n; i++) { const id = schedule[(at + i) % n]; if (has(id)) return id; }
  return null;
}

/** What a guess is measured against: the middle of the picture, and whether a direction falls inside its outline. */
export interface Target { dir: Vec3; contains: (dir: Vec3) => boolean }
export interface Guess { dir: Vec3; missRad: number; hit: boolean }
/** Score a mark on the sky. Inside the outline is a hit and counts as no miss at all, however large the picture. */
export function scoreGuess(dir: Vec3, target: Target): Guess {
  const hit = target.contains(dir);
  return { dir, missRad: hit ? 0 : angleBetween(dir, target.dir), hit };
}

/** How close a guess was, in five steps. */
export type Mark = 'hit' | 'hot' | 'warm' | 'cool' | 'cold';
export const markOf = (g: Pick<Guess, 'missRad' | 'hit'>): Mark => (g.hit ? 'hit' : g.missRad < 5 * DEG ? 'hot' : g.missRad < 20 * DEG ? 'warm' : g.missRad < 60 * DEG ? 'cool' : 'cold');
export const MARKS: Record<Mark, { square: string; word: string }> = {
  hit: { square: '🟩', word: 'found it' },
  hot: { square: '🟨', word: 'within 5°' },
  warm: { square: '🟧', word: 'within 20°' },
  cool: { square: '🟥', word: 'within 60°' },
  cold: { square: '⬛', word: 'more than 60° away' },
};

/** A miss in words: whole degrees when far, a decimal when near. */
export function missWords(rad: number): string {
  const d = rad / DEG;
  return d >= 10 ? `${Math.round(d)}°` : d >= 0.95 ? `${d.toFixed(1)}°` : `${Math.max(1, Math.round(d * 60))}′`;
}
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
/**
 * Which way on the sky to go from a guess to reach the target, as a compass point. North is toward the
 * north celestial pole; east is the way right ascension grows, which is to the left with north up.
 */
export function wayWords(from: Vec3, to: Vec3): string {
  const turn = 2 * Math.PI, pa = ((positionAngle(from, to) % turn) + turn) % turn;
  return COMPASS[Math.round(pa / (Math.PI / 4)) % 8];
}
/** What the visitor is told after a guess that missed. */
export const hintAfter = (g: Guess, target: Target): string => `${missWords(g.missRad)} away. Go ${wayWords(g.dir, target.dir)}.`;

export const finished = (guesses: Guess[]): boolean => guesses.some((g) => g.hit) || guesses.length >= MAX_GUESSES;
export const found = (guesses: Guess[]): boolean => guesses.some((g) => g.hit);
export const closest = (guesses: Guess[]): number => Math.min(...guesses.map((g) => g.missRad));

/** The result to copy and post: the day, a square per guess, and a link to the game. It never names the picture or where it is. */
export function resultText(day: number, guesses: Pick<Guess, 'missRad' | 'hit'>[], opts: { hard?: boolean; hinted?: boolean; url: string; site: string }): string {
  const squares = guesses.map((g) => MARKS[markOf(g)].square).join('');
  const won = guesses.some((g) => g.hit);
  const how = won ? `Found in ${guesses.length} of ${MAX_GUESSES}` : `Not found. Closest: ${missWords(Math.min(...guesses.map((g) => g.missRad)))}`;
  const notes = [opts.hard ? 'no constellation lines' : '', opts.hinted ? 'with a hint' : ''].filter(Boolean).join(', ');
  return `${opts.site}: Where in the sky? #${day}\n${squares}\n${how}${notes ? ` (${notes})` : ''}\n${opts.url}`;
}

/** What is kept between days, on this device only. */
export interface Stats {
  /** Days finished, and days on which the picture was found. */
  played: number; won: number;
  /** Days in a row, up to and including `lastWon`, on which the picture was found; and the longest such run. */
  streak: number; longest: number;
  /** The last day finished, and the last day won (0: never). */
  lastPlayed: number; lastWon: number;
}
export const NO_STATS: Stats = { played: 0, won: 0, streak: 0, longest: 0, lastPlayed: 0, lastWon: 0 };
/** The stats after finishing a day. Finishing the same day twice counts once. A day missed or lost ends the run. */
export function afterDay(s: Stats, day: number, won: boolean): Stats {
  if (day <= s.lastPlayed) return s;
  const streak = won ? (s.lastWon === day - 1 ? s.streak + 1 : 1) : 0;
  return { played: s.played + 1, won: s.won + (won ? 1 : 0), streak, longest: Math.max(s.longest, streak), lastPlayed: day, lastWon: won ? day : s.lastWon };
}
/** The run as it stands on a given day: a run whose last win is older than yesterday is over. */
export const liveStreak = (s: Stats, day: number): number => (s.lastWon >= day - 1 ? s.streak : 0);

/** Today's game as it is saved: the marks made so far and the choices that go in the result. */
export interface Saved { day: number; guesses: Vec3[]; hard: boolean; hinted: boolean; stats: Stats }
const isVec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
/** Read back what was saved. Anything unreadable is dropped; guesses from another day are not carried over, the stats are. */
export function readSaved(raw: string | null, day: number): Saved {
  let v: Partial<Saved> = {};
  try { const p: unknown = raw ? JSON.parse(raw) : null; if (p && typeof p === 'object') v = p as Partial<Saved>; } catch { /* unreadable: start afresh */ }
  const st: Partial<Stats> = v.stats && typeof v.stats === 'object' ? v.stats : {};
  const stats: Stats = { played: count(st.played), won: count(st.won), streak: count(st.streak), longest: count(st.longest), lastPlayed: count(st.lastPlayed), lastWon: count(st.lastWon) };
  const same = v.day === day;
  return { day, guesses: same && Array.isArray(v.guesses) ? v.guesses.filter(isVec).slice(0, MAX_GUESSES) : [], hard: same && v.hard === true, hinted: same && v.hinted === true, stats };
}
