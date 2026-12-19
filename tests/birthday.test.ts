import { describe, expect, it } from 'vitest';
import { ageYears, cardFileName, cardLines, CARD_CREDITS, countWithin, dayKey, dayKeyIn, dayWords, flying, galleryMatch, highestAltitude, knownTarget, orderPicks, parseBirthDate, pickStar, starFit, tidyTarget, type Pick, type StarRow } from '../src/sky/birthday';
// @ts-expect-error a plain script with no types
import { bestOf, dayPicks, dull } from '../scripts/lib/birthday.mjs';

const TODAY = { y: 2026, m: 12, d: 17 };

describe('a date of birth', () => {
  it('is read from a date box and refused when it is not a real past day', () => {
    expect(parseBirthDate('1998-03-14', TODAY)).toEqual({ y: 1998, m: 3, d: 14 });
    expect(parseBirthDate('2000-02-29', TODAY)).toEqual({ y: 2000, m: 2, d: 29 });
    expect(parseBirthDate('1900-02-29', TODAY)).toBeNull();
    expect(parseBirthDate('2023-02-30', TODAY)).toBeNull();
    expect(parseBirthDate('2026-12-18', TODAY)).toBeNull();
    expect(parseBirthDate('2026-12-17', TODAY)).toEqual(TODAY);
    expect(parseBirthDate('1899-12-31', TODAY)).toBeNull();
    expect(parseBirthDate('14/03/1998', TODAY)).toBeNull();
  });
  it('gives the day of the year, with 29 February on the 28th in other years', () => {
    expect(dayKey({ m: 3, d: 4 })).toBe('03-04');
    expect(dayKeyIn('02-29', 2024)).toBe('02-29');
    expect(dayKeyIn('02-29', 2023)).toBe('02-28');
    expect(dayKeyIn('02-29', 2000)).toBe('02-29');
    expect(dayKeyIn('02-29', 2100)).toBe('02-28');
    expect(dayKeyIn('12-31', 2023)).toBe('12-31');
  });
  it('gives the age with its fraction', () => {
    expect(ageYears({ y: 2000, m: 12, d: 17 }, TODAY)).toBe(26);
    expect(ageYears({ y: 2000, m: 12, d: 18 }, TODAY)).toBeCloseTo(26 - 1 / 365, 3);
    expect(ageYears({ y: 2000, m: 6, d: 17 }, TODAY)).toBeCloseTo(26.5, 1);
    expect(ageYears(TODAY, TODAY)).toBe(0);
    expect(ageYears({ y: 2000, m: 2, d: 29 }, { y: 2026, m: 2, d: 28 })).toBe(26);
  });
  it('knows which telescopes had flown', () => {
    expect(flying('hubble', 1989, 2026)).toBe(false);
    expect(flying('hubble', 1990, 2026)).toBe(true);
    expect(flying('jwst', 2021, 2026)).toBe(false);
    expect(flying('roman', 2026, 2026)).toBe(true);
    expect(flying('roman', 2027, 2026)).toBe(false);
  });
});

describe('what a telescope looked at', () => {
  const mjd = (iso: string) => Date.parse(iso) / 86_400_000 + 40587;
  const p = (start: string, minutes: number, name: string) => ({ start: mjd(start), end: mjd(start) + minutes / 1440, ra: 10.12345, dec: -5.5, name: `${name}\u0001WFC3` });
  it('groups pointings by the UTC day they start on, longest first, without calibration names', () => {
    const days = dayPicks([
      p('1998-03-14T23:50:00Z', 30, 'NGC-1068'), p('1998-03-15T00:05:00Z', 20, 'M-31'), p('1998-03-15T03:00:00Z', 90, 'HDF-FIELD'),
      p('1998-03-15T06:00:00Z', 200, 'DARK'), p('1998-03-15T09:00:00Z', 1, 'VEGA'), p('1998-03-15T10:00:00Z', 25, 'M-31'), p('1999-01-01T00:00:00Z', 30, 'NGC-1'),
    ], 1998);
    expect(Object.keys(days)).toEqual(['03-14', '03-15']);
    expect(days['03-14']).toEqual([['NGC-1068', 10.123, -5.5, 23 * 60 + 50, 30, 'WFC3']]);
    // Two visits to M31 are one entry with their time added; the dark frame and the one-minute glance are gone.
    expect(days['03-15'].map((r: Pick) => [r[0], r[4]])).toEqual([['HDF-FIELD', 90], ['M-31', 45]]);
    expect(dull('DARK')).toBe(true); expect(dull('BIAS')).toBe(true); expect(dull('EARTH-CALIB')).toBe(true); expect(dull('NGC-1068')).toBe(false);
  });
  it('lets a known object stand for a day ahead of a longer survey field', () => {
    expect(bestOf([['PAR-FIELD-12', 0, 0, 0, 300, ''], ['NGC-4038', 0, 0, 0, 40, '']])[0]).toBe('NGC-4038');
    expect(bestOf([['J1234+5678', 0, 0, 0, 300, '']])[0]).toBe('J1234+5678');
  });
  it('tidies a name without changing what it says', () => {
    expect(tidyTarget('NGC-1068')).toBe('NGC 1068');
    expect(tidyTarget('NGC1068-NUCLEUS')).toBe('NGC 1068 Nucleus');
    expect(tidyTarget('M-31-FIELD2')).toBe('M31 FIELD2');
    expect(tidyTarget('MESSIER-082')).toBe('M082');
    expect(tidyTarget('JUPITER')).toBe('Jupiter');
    expect(tidyTarget('NAME-GALACTIC-CENTER-OFFSET')).toBe('Galactic Center Offset');
    expect(tidyTarget('HD-84406')).toBe('HD 84406');
    expect(tidyTarget('2MASS-J10372186-6939563')).toBe('2MASS J10372186-6939563');
    expect(tidyTarget('LMC+ASTROMETRIC+FIELD')).toBe('LMC Astrometric Field');
    expect(knownTarget('NGC-1068')).toBe(true);
    expect(knownTarget('JUPITER')).toBe(true);
    expect(knownTarget('PAR-FIELD-12')).toBe(false);
  });
  it('puts a gallery picture first, then known objects, then the longest', () => {
    const gallery = [{ id: 'orion', title: 'Orion Nebula', ra: 83.82, dec: -5.39 }];
    const picks: Pick[] = [['SURVEY-A', 1, 1, 0, 500, ''], ['NGC-1', 2, 2, 0, 20, ''], ['TRAPEZIUM', 83.8, -5.4, 0, 5, ''], ['SURVEY-B', 3, 3, 0, 400, '']];
    expect(orderPicks(picks, gallery).map((x) => x[0])).toEqual(['TRAPEZIUM', 'NGC-1', 'SURVEY-A', 'SURVEY-B']);
    expect(galleryMatch(83.8, -5.4, gallery)?.id).toBe('orion');
    expect(galleryMatch(84.5, -5.4, gallery)).toBeNull();
  });
});

describe('the birthday star', () => {
  const stars: StarRow[] = [
    ['Near', 0, 0, 0.0, 4.32, 0.02, 'Cen'], ['Bright', 0, 0, -1.4, 8.6, 0.04, 'CMa'],
    ['Dim 25', 0, 0, 5.5, 25.0, 0.3, 'Lyr'], ['Vega-like', 0, 0, 0.0, 25.1, 0.2, 'Lyr'], ['Loose', 0, 0, 3.0, 40.0, 2.0, 'UMa'],
  ];
  it('is the brightest star whose distance fits the age within its own uncertainty', () => {
    expect(pickStar(stars, 25.05)).toMatchObject({ star: stars[3], within: true });
    // Only the fainter star's uncertainty reaches 24.75.
    expect(pickStar(stars, 24.75)).toMatchObject({ star: stars[2], within: true });
    expect(pickStar(stars, 41.9)).toMatchObject({ star: stars[4], within: true });
  });
  it('falls back to the nearest in distance, and says so', () => {
    const c = pickStar(stars, 30)!;
    expect(c.within).toBe(false);
    expect(c.star).toBe(stars[3]);
    expect(c.off).toBeCloseTo(-4.9, 5);
    expect(starFit(c)).toContain('4.9 years after you were born');
    expect(starFit(pickStar(stars, 8.2)!)).toContain('5 months before you were born');
    expect(starFit(pickStar(stars, 25.05)!)).toContain('about when you were born');
  });
  it('has none before light could reach the nearest star', () => {
    expect(pickStar(stars, 2)).toBeNull();
    expect(pickStar(stars, 4.29)).toBeNull();
    expect(pickStar(stars, 4.31)?.star).toBe(stars[0]);
    expect(pickStar([], 30)).toBeNull();
  });
  it('counts the stars inside the light bubble and says how high a star climbs', () => {
    const pc = 1 / 3.2615637769;
    const pos = new Float32Array([pc * 3, 0, 0, 0, pc * 9.9, 0, 0, 0, pc * 10.1, pc * 50, 0, 0]);
    expect(countWithin(pos, 4, 10)).toBe(2);
    expect(countWithin(pos, 4, 0)).toBe(0);
    expect(highestAltitude(40, 38.8)).toBeCloseTo(88.8, 5);
    expect(highestAltitude(52, -60.8)).toBeLessThan(0);
  });
});

describe('the share card', () => {
  const date = { y: 1998, m: 3, d: 14 };
  const star = { name: 'Vega', ly: 25.04, constellation: 'Lyra' };
  it('leaves the year of birth out unless the visitor asks for it', () => {
    const shut = cardLines({ date, withYear: false, seen: { craft: 'hubble', target: 'NGC 1068', year: 1998 }, star });
    expect(shut.title).toBe('My birthday sky · 14 March');
    expect(JSON.stringify(shut)).not.toContain('1998');
    expect(shut.lines).toEqual(['Hubble was looking at NGC 1068 on this day.', 'My birthday star is Vega, 25 light-years away in Lyra.']);
    const open = cardLines({ date, withYear: true, seen: { craft: 'hubble', target: 'NGC 1068', year: 1998 }, star });
    expect(open.title).toBe('My birthday sky · 14 March 1998');
  });
  it('names another year when the observation was not in the year of birth', () => {
    const c = cardLines({ date, withYear: false, seen: { craft: 'jwst', target: 'Jupiter', year: 2023 }, star: null });
    expect(c.lines).toEqual(['Webb was looking at Jupiter on this day in 2023.']);
    expect(JSON.stringify(c)).not.toContain('1998');
  });
  it('carries the credits and a file name with no date in it', () => {
    expect(CARD_CREDITS).toMatch(/MAST/); expect(CARD_CREDITS).toMatch(/Hipparcos/);
    expect(cardFileName('portrait')).toBe('my-birthday-sky-4x5.png');
    expect(cardFileName('wide')).not.toMatch(/\d{4}/);
    expect(dayWords(date, false)).toBe('14 March');
  });
});
