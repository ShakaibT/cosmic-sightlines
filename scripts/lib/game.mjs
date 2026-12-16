/**
 * The daily game's schedule: which picture is the puzzle on which day. Pure, so it can be tested.
 *
 * The schedule is a plain list, one picture id per day, kept in the repository. Days already played are
 * never changed: adding a picture only changes days that have not come yet.
 */

/** A small repeatable source of chance (mulberry32): the same seed gives the same numbers. */
export function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The ids in a repeatable shuffled order. */
export function shuffled(ids, random) {
  const out = [...ids];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * A schedule `days` long. It begins with `keep` (the days that must not change) and goes on in rounds:
 * each round is every picture once, in a shuffled order, so no picture comes back before all the others
 * have had a turn. A picture seen in the last few days before a round is moved back in that round, so
 * the join between rounds never brings one back within a week (or half a round, for a small set).
 */
export function buildSchedule(ids, days, seed = 1, keep = []) {
  const out = keep.slice(0, days);
  if (!ids.length) return out;
  const gap = Math.min(7, Math.floor(ids.length / 2));
  for (let round = 0; out.length < days; round++) {
    const next = shuffled(ids, dice(seed * 7919 + round * 104729 + out.length));
    const recent = new Set(out.slice(Math.max(0, out.length - gap)));
    const late = next.filter((id) => recent.has(id)), early = next.filter((id) => !recent.has(id));
    // Recently seen pictures go after at least `gap` others.
    const order = [...early.slice(0, gap), ...shuffled([...early.slice(gap), ...late], dice(seed + round + 17))];
    for (const id of order) { if (out.length < days) out.push(id); }
  }
  return out;
}

/** Milliseconds at the start of day 1 of the game, UTC. Day numbers count from here and never change. */
export const GAME_EPOCH_UTC = Date.UTC(2026, 11, 15);
/** The game's day number at an instant: day 1 is 15 December 2026, and the day turns over at midnight UTC everywhere. */
export const dayNumber = (ms) => Math.floor((ms - GAME_EPOCH_UTC) / 86_400_000) + 1;
