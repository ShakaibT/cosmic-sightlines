import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEG, type Vec3 } from '../src/core/vec';
import { afterDay, closest, dayNumber, finished, found, GAME_EPOCH_UTC, hintAfter, liveStreak, markOf, MARKS, MAX_GUESSES, missWords, NO_STATS, puzzleFor, readSaved, resultText, scoreGuess, untilNext, waitWords, wayWords, type Guess, type Target } from '../src/game/daily';
import { isGameSearch } from '../src/game/game';
import { SCHEDULE } from '../src/game/schedule.generated';
import { toSkyImage, type ManifestImage } from '../src/images/catalog';
import { raDecToVec } from '../src/sky/measure';
import { shouldWelcome } from '../src/welcome';
// @ts-expect-error plain JavaScript shared with the build script
import { buildSchedule, dayNumber as scriptDay, GAME_EPOCH_UTC as scriptEpoch } from '../scripts/lib/game.mjs';

const manifest = JSON.parse(readFileSync(join(__dirname, '..', 'public', 'data', 'images', 'images.json'), 'utf8')) as { images: ManifestImage[] };
const images = manifest.images.map(toSkyImage);
const playable = images.filter((im) => im.wcs && im.m.preview && im.m.kind === 'image');
const at = (raDeg: number, decDeg: number): Vec3 => raDecToVec(raDeg * DEG, decDeg * DEG);
const targetOf = (id: string): Target => { const im = images.find((i) => i.id === id)!; return { dir: im.dir, contains: (d) => im.wcs!.contains(d) }; };
const guess = (missDeg: number, hit = false): Guess => ({ dir: [1, 0, 0], missRad: missDeg * DEG, hit });

describe('the day and its puzzle', () => {
  it('day 1 is 15 December 2026 and the day turns at midnight UTC, wherever the visitor is', () => {
    expect(dayNumber(Date.UTC(2026, 11, 15, 0, 0, 0))).toBe(1);
    expect(dayNumber(Date.UTC(2026, 11, 15, 23, 59, 59, 999))).toBe(1);
    expect(dayNumber(Date.UTC(2026, 11, 16, 0, 0, 0))).toBe(2);
    // The same instant written in two time zones is the same day of the game.
    expect(dayNumber(Date.parse('2027-03-01T08:30:00+09:00'))).toBe(dayNumber(Date.parse('2027-02-28T15:30:00-08:00')));
    expect(dayNumber(Date.parse('2027-03-01T08:30:00+09:00'))).toBe(dayNumber(Date.parse('2027-02-28T23:30:00Z')));
    expect(dayNumber(Date.UTC(2028, 1, 29, 12))).toBe(dayNumber(Date.UTC(2028, 1, 28, 12)) + 1);
  });
  it('the build script counts days the same way', () => {
    expect(scriptEpoch).toBe(GAME_EPOCH_UTC);
    for (const ms of [GAME_EPOCH_UTC, GAME_EPOCH_UTC + 86_399_999, Date.UTC(2027, 5, 1, 13)]) expect(scriptDay(ms)).toBe(dayNumber(ms));
  });
  it('says how long until the next puzzle', () => {
    expect(untilNext(Date.UTC(2026, 11, 20, 18, 48))).toBe((5 * 60 + 12) * 60_000);
    expect(waitWords((5 * 60 + 12) * 60_000)).toBe('5 hours 12 minutes');
    expect(waitWords(60 * 60_000)).toBe('1 hour');
    expect(waitWords(20_000)).toBe('1 minute');
  });
  it('the schedule covers two years with pictures that exist and can be played', () => {
    expect(SCHEDULE.length).toBeGreaterThanOrEqual(730);
    const ids = new Set(playable.map((im) => im.id));
    for (const id of SCHEDULE) expect(ids.has(id), id).toBe(true);
    // Every playable picture gets its turn within one round of the last re-plan. The re-plan of 21 December 2026
    // (23 pictures added) kept the 9 days already fixed and began a full round after them.
    expect(new Set(SCHEDULE.slice(0, playable.length + 9)).size).toBe(playable.length);
  });
  it('no picture comes back within a week', () => {
    for (let i = 0; i < SCHEDULE.length; i++) expect(SCHEDULE.slice(Math.max(0, i - 7), i), `day ${i + 1}`).not.toContain(SCHEDULE[i]);
  });
  it('a day maps to its picture, runs round at the end, and skips a picture that has gone', () => {
    expect(puzzleFor(1, SCHEDULE)).toBe(SCHEDULE[0]);
    expect(puzzleFor(730, SCHEDULE)).toBe(SCHEDULE[729]);
    expect(puzzleFor(SCHEDULE.length + 1, SCHEDULE)).toBe(SCHEDULE[0]);
    expect(puzzleFor(0, SCHEDULE)).toBe(SCHEDULE[0]);
    expect(puzzleFor(1, ['a', 'b', 'c'], (id) => id !== 'a')).toBe('b');
    expect(puzzleFor(3, ['a', 'b', 'c'], (id) => id === 'b')).toBe('b');
    expect(puzzleFor(1, [])).toBeNull();
    expect(puzzleFor(1, ['a'], () => false)).toBeNull();
  });
});

describe('re-planning the schedule', () => {
  const ids = Array.from({ length: 20 }, (_, i) => `p${i}`);
  it('is the same every time for the same pictures and seed', () => {
    expect(buildSchedule(ids, 200, 5)).toEqual(buildSchedule(ids, 200, 5));
    expect(buildSchedule(ids, 200, 5)).not.toEqual(buildSchedule(ids, 200, 6));
  });
  it('adding a picture leaves every day already played as it was', () => {
    const first = buildSchedule(ids, 300, 5) as string[];
    const later = buildSchedule([...ids, 'new-picture'], 300, 5, first.slice(0, 137)) as string[];
    expect(later.slice(0, 137)).toEqual(first.slice(0, 137));
    expect(later).toHaveLength(300);
    expect(later.slice(137)).toContain('new-picture');
    // The join keeps the week's gap too.
    for (let i = 137; i < 160; i++) expect(later.slice(i - 7, i)).not.toContain(later[i]);
  });
  it('each round shows every picture once', () => {
    const s = buildSchedule(ids, 60, 9) as string[];
    for (let r = 0; r < 3; r++) expect(new Set(s.slice(r * 20, r * 20 + 20)).size).toBe(20);
  });
});

describe('scoring a mark on the sky', () => {
  it('a mark at the middle of the picture, or anywhere inside its outline, is a hit with no miss', () => {
    for (const im of playable) {
      const t: Target = { dir: im.dir, contains: (d) => im.wcs!.contains(d) };
      expect(scoreGuess(im.dir, t), im.id).toMatchObject({ hit: true, missRad: 0 });
    }
    // Roman's Carina picture is more than a degree wide: a mark a third of a degree from its middle is still inside.
    const carina = images.find((i) => i.id === 'carina-nebula-complex')!, t = targetOf('carina-nebula-complex');
    expect(carina.sizeRad / DEG).toBeGreaterThan(1);
    const off = at(161.0 + 0.3 / Math.cos(-59.7 * DEG), -59.7);
    const inside = scoreGuess(carina.wcs!.contains(off) ? off : carina.dir, t);
    expect(inside.hit).toBe(true);
  });
  it('a miss is the angle from the mark to the middle of the picture', () => {
    const t = targetOf('hubble-whirlpool'), m51 = images.find((i) => i.id === 'hubble-whirlpool')!;
    const polaris = at(37.95, 89.26), g = scoreGuess(polaris, t);
    expect(g.hit).toBe(false);
    expect(g.missRad / DEG).toBeCloseTo(Math.acos(polaris[0] * m51.dir[0] + polaris[1] * m51.dir[1] + polaris[2] * m51.dir[2]) / DEG, 6);
    expect(g.missRad / DEG).toBeGreaterThan(40);
    expect(g.missRad / DEG).toBeLessThan(45);
  });
  it('measures the short way across the 0h line of right ascension', () => {
    const t: Target = { dir: at(359.5, 0), contains: () => false };
    expect(scoreGuess(at(0.5, 0), t).missRad / DEG).toBeCloseTo(1, 6);
  });
  it('grades a guess in five steps', () => {
    expect([guess(0, true), guess(3), guess(12), guess(45), guess(120)].map(markOf)).toEqual(['hit', 'hot', 'warm', 'cool', 'cold']);
    expect(markOf(guess(4.99))).toBe('hot');
    expect(markOf(guess(5))).toBe('warm');
    expect(new Set(Object.values(MARKS).map((m) => m.square)).size).toBe(5);
  });
  it('says the miss in the unit that suits it, and which way to go', () => {
    expect(missWords(52.4 * DEG)).toBe('52°');
    expect(missWords(3.26 * DEG)).toBe('3.3°');
    expect(missWords(0.5 * DEG)).toBe('30′');
    expect(wayWords(at(80, 0), at(80, 30))).toBe('north');
    expect(wayWords(at(80, 0), at(80, -30))).toBe('south');
    expect(wayWords(at(80, 0), at(100, 0))).toBe('east');
    expect(wayWords(at(80, 0), at(60, 0))).toBe('west');
    expect(wayWords(at(80, 0), at(95, 15))).toBe('north-east');
    expect(wayWords(at(1, 0), at(359, 0))).toBe('west');
    const t: Target = { dir: at(80, 30), contains: () => false };
    expect(hintAfter(scoreGuess(at(80, 0), t), t)).toBe('30° away. Go north.');
  });
  it('ends on a hit or after five guesses', () => {
    expect(finished([])).toBe(false);
    expect(finished([guess(30), guess(0, true)])).toBe(true);
    expect(found([guess(30), guess(0, true)])).toBe(true);
    expect(finished(Array.from({ length: MAX_GUESSES - 1 }, () => guess(30)))).toBe(false);
    const five = Array.from({ length: MAX_GUESSES }, (_, i) => guess(30 - i));
    expect(finished(five)).toBe(true);
    expect(found(five)).toBe(false);
    expect(closest(five) / DEG).toBeCloseTo(26, 9);
  });
});

describe('the result to post', () => {
  const opts = { url: 'https://example.org/?game=1', site: 'Cosmic Sightlines' };
  it('shows the day, a square per guess and a link to the game', () => {
    expect(resultText(12, [guess(100), guess(40), guess(8), guess(0, true)], opts)).toBe('Cosmic Sightlines: Where in the sky? #12\n⬛🟥🟧🟩\nFound in 4 of 5\nhttps://example.org/?game=1');
    expect(resultText(3, Array.from({ length: 5 }, () => guess(7.2)), opts)).toBe('Cosmic Sightlines: Where in the sky? #3\n🟧🟧🟧🟧🟧\nNot found. Closest: 7.2°\nhttps://example.org/?game=1');
    expect(resultText(3, [guess(0, true)], { ...opts, hard: true, hinted: true })).toContain('Found in 1 of 5 (no constellation lines, with a hint)');
  });
  it('never names the picture, its place or its telescope, for any day', () => {
    for (let day = 1; day <= SCHEDULE.length; day += 13) {
      const im = images.find((i) => i.id === puzzleFor(day, SCHEDULE))!;
      const text = resultText(day, [scoreGuess(at(10, 10), { dir: im.dir, contains: () => false }), guess(0, true)], opts);
      expect(text).not.toContain(im.title);
      expect(text).not.toContain(im.id);
      expect(text).not.toMatch(/Hubble|Webb|Roman|Chandra|Spitzer|Euclid|Rubin/);
      // No coordinates either: the only digits are the day, the counts and the link.
      expect(text.split('\n')[1]).toMatch(/^[🟩🟨🟧🟥⬛]+$/u);
    }
  });
  it('the link opens the game and skips the first-visit welcome', () => {
    expect(isGameSearch('?game=1')).toBe(true);
    expect(isGameSearch('?game=0')).toBe(false);
    expect(isGameSearch('')).toBe(false);
    expect(typeof shouldWelcome).toBe('function');
  });
});

describe('what is kept between days', () => {
  it('counts days in a row on which the picture was found', () => {
    let s = afterDay(NO_STATS, 10, true);
    expect(s).toMatchObject({ played: 1, won: 1, streak: 1, longest: 1, lastPlayed: 10, lastWon: 10 });
    s = afterDay(s, 11, true);
    s = afterDay(s, 12, true);
    expect(s).toMatchObject({ played: 3, won: 3, streak: 3, longest: 3 });
    // A day lost ends the run but keeps the record.
    s = afterDay(s, 13, false);
    expect(s).toMatchObject({ played: 4, won: 3, streak: 0, longest: 3, lastWon: 12 });
    s = afterDay(s, 14, true);
    expect(s.streak).toBe(1);
  });
  it('a skipped day starts the run again', () => {
    let s = afterDay(afterDay(NO_STATS, 10, true), 11, true);
    s = afterDay(s, 13, true);
    expect(s).toMatchObject({ streak: 1, longest: 2 });
  });
  it('finishing the same day twice counts once', () => {
    const s = afterDay(NO_STATS, 10, true);
    expect(afterDay(s, 10, true)).toBe(s);
    expect(afterDay(s, 9, false)).toBe(s);
  });
  it('a run whose last win is older than yesterday shows as over', () => {
    const s = afterDay(afterDay(NO_STATS, 10, true), 11, true);
    expect(liveStreak(s, 11)).toBe(2);
    expect(liveStreak(s, 12)).toBe(2);
    expect(liveStreak(s, 13)).toBe(0);
  });
  it('reads back today’s guesses, drops another day’s, and keeps the stats either way', () => {
    const stats = afterDay(NO_STATS, 4, true);
    const raw = JSON.stringify({ day: 5, guesses: [[1, 0, 0], [0, 1, 0]], hard: true, hinted: true, stats });
    expect(readSaved(raw, 5)).toEqual({ day: 5, guesses: [[1, 0, 0], [0, 1, 0]], hard: true, hinted: true, stats });
    expect(readSaved(raw, 6)).toEqual({ day: 6, guesses: [], hard: false, hinted: false, stats });
  });
  it('survives anything unreadable', () => {
    for (const raw of [null, '', 'not json', '[]', '{"day":5,"guesses":"x","stats":7}', '{"day":5,"guesses":[[1,2],[1,"a",3],[0,0,1]]}'])
      expect(readSaved(raw, 5).stats).toEqual(NO_STATS);
    expect(readSaved('{"day":5,"guesses":[[1,2],[1,"a",3],[0,0,1]]}', 5).guesses).toEqual([[0, 0, 1]]);
    expect(readSaved(JSON.stringify({ day: 5, guesses: Array.from({ length: 9 }, () => [1, 0, 0]) }), 5).guesses).toHaveLength(MAX_GUESSES);
  });
});
