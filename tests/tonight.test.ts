import { describe, expect, it } from 'vitest';
import { moonName, tonightAt } from '../src/sky/tonight';

const at = (iso: string) => Date.parse(iso);
const minutesApart = (a: number | null, iso: string) => Math.abs((a ?? 0) - at(iso)) / 60_000;

describe('tonight from a place', () => {
  const ny = tonightAt(40.75, -73.98, at('2026-12-21T02:30:00Z'));
  const body = (n: string) => ny.bodies.find((b) => b.name === n)!;
  it('finds the night already under way, from sunset to sunrise', () => {
    expect(ny.usual).toBe(true);
    expect(minutesApart(ny.start, '2026-12-20T21:31:00Z')).toBeLessThan(3);
    expect(minutesApart(ny.end, '2026-12-21T12:16:00Z')).toBeLessThan(3);
    expect(minutesApart(ny.dark, '2026-12-20T23:10:00Z')).toBeLessThan(3);
    expect(minutesApart(ny.dawn, '2026-12-21T10:37:00Z')).toBeLessThan(3);
  });
  it('gives the same night when asked in the afternoon before it', () => {
    const early = tonightAt(40.75, -73.98, at('2026-12-20T18:00:00Z'));
    expect(Math.abs(early.start - ny.start)).toBeLessThan(5000);
    expect(Math.abs(early.end - ny.end)).toBeLessThan(5000);
  });
  it('says when the Moon and planets are up', () => {
    expect(body('Moon').up[0].start).toBe(ny.start);
    expect(minutesApart(body('Moon').set, '2026-12-21T09:34:00Z')).toBeLessThan(3);
    expect(minutesApart(body('Jupiter').rise, '2026-12-21T02:04:00Z')).toBeLessThan(3);
    expect(body('Jupiter').up[0].end).toBe(ny.end);
    expect(minutesApart(body('Venus').rise, '2026-12-21T08:25:00Z')).toBeLessThan(3);
  });
  it('names the Moon’s phase and the next full Moon', () => {
    expect(ny.moon.name).toBe('Waxing gibbous');
    expect(ny.moon.lit).toBeCloseTo(0.87, 1);
    expect(minutesApart(ny.moon.full, '2026-12-24T01:28:00Z')).toBeLessThan(3);
    expect(moonName(90, 0.5)).toBe('First quarter');
    expect(moonName(300, 0.2)).toBe('Waning crescent');
  });
  it('lists coming eclipses and which can be seen from here', () => {
    expect(ny.eclipses[0]).toMatchObject({ type: 'solar', kind: 'annular', here: false });
    expect(new Date(ny.eclipses[0].peak).toISOString().slice(0, 10)).toBe('2027-02-06');
    expect(ny.eclipses.some((e) => e.type === 'solar' && e.here && new Date(e.peak).toISOString().startsWith('2028-01-26'))).toBe(true);
    expect(ny.eclipses.some((e) => e.type === 'lunar' && e.here)).toBe(true);
  });
  it('copes with the polar night and the midnight Sun', () => {
    for (const iso of ['2026-12-21T12:00:00Z', '2026-06-21T12:00:00Z']) {
      const t = tonightAt(78.2, 15.6, at(iso));
      expect(t.usual).toBe(false);
      expect(t.end - t.start).toBe(86_400_000);
    }
  });
  it('splits a body that sets and rises again in one long night', () => {
    const t = tonightAt(64.1, -21.9, at('2026-12-21T20:00:00Z'));
    for (const b of t.bodies) for (const u of b.up) { expect(u.end).toBeGreaterThan(u.start); expect(u.start).toBeGreaterThanOrEqual(t.start); expect(u.end).toBeLessThanOrEqual(t.end); }
  });
});
