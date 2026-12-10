import { describe, expect, it } from 'vitest';
import { dateToTt, deltaTSeconds, formatInstant, ttToDate, ttToJd, ttToUt } from '../src/core/time';

describe('time scales', () => {
  it('uses TT - UTC = 69.184 s in 2026 (IERS Bulletin C 72)', () => {
    const tt = dateToTt(new Date('2026-12-07T20:30:00Z'));
    expect((tt - ttToUt(tt)) * 86400).toBeCloseTo(69.184, 6);
    expect(deltaTSeconds(9800).source).toBe('leap-table');
  });

  it('uses TT - UTC = 64.184 s at J2000 (32 leap seconds)', () => {
    const tt = dateToTt(new Date('2000-01-01T12:00:00Z'));
    expect(tt * 86400).toBeCloseTo(64.184, 6);
  });

  it('round-trips UTC -> TT -> UTC to the millisecond', () => {
    for (const iso of ['2026-10-23T05:14:14.800Z', '1990-04-24T12:33:51.000Z', '1850-06-01T00:00:00.000Z', '2300-01-01T00:00:00.000Z']) {
      expect(ttToDate(dateToTt(new Date(iso)))!.toISOString()).toBe(iso);
    }
  });

  it('gives the Julian date of a known instant', () => {
    // 2026-10-23 00:00:00 TDB is JD 2461336.5 (Horizons output used in the ephemeris tests).
    const tt = dateToTt(new Date('2026-10-22T23:58:50.816Z'));
    expect(ttToJd(tt)).toBeCloseTo(2461336.5, 8);
  });

  it('falls back to a relative format outside the civil range', () => {
    expect(ttToDate(1e9)).toBeNull();
    expect(formatInstant(365.25e6 * 2.5)).toBe('J2000 + 2.500 Myr');
    expect(formatInstant(dateToTt(new Date('2026-12-07T20:30:00Z')))).toBe('2026-12-07 20:30:00 UTC');
  });
});
