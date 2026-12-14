import { AstroTime, NextGlobalSolarEclipse, NextLunarEclipse, SearchGlobalSolarEclipse, SearchLunarEclipse } from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { R_EARTH_EQ_KM, R_MOON_KM, R_SUN_KM, AU_KM } from '../src/core/constants';
import { icrsToEarthFixed, ICRS_TO_ECLIPTIC } from '../src/core/frames';
import { ttToUt } from '../src/core/time';
import { apply, DEG, transpose, type Vec3 } from '../src/core/vec';
import { sunMoonAt } from '../src/ephem/bodies';
import { discOverlap, EARTH_SHADOW_RADIUS_KM, findEclipse, litShare, lunarEclipseAt, moonPhase, shadowClearance, shadowPlace, solarEclipseAt, sunlightWords, sunShowing, sunShowingPast, type Ball } from '../src/sky/eclipses';

/** A calendar instant in Terrestrial Time, as eclipse tables print it, in TT days from J2000. */
const td = (y: number, mo: number, d: number, h: number, mi: number, s: number): number => (Date.UTC(y, mo - 1, d, h, mi, s) - Date.UTC(2000, 0, 1, 12)) / 86_400_000;
const SECOND = 1 / 86_400;
const POLE: Vec3 = apply(transpose(ICRS_TO_ECLIPTIC), [0, 0, 1]);
const SUN: Ball = { pos: [AU_KM, 0, 0], radiusKm: R_SUN_KM };

describe('two discs', () => {
  it('share nothing apart, the smaller one when nested, and half of each lens in between', () => {
    expect(discOverlap(1, 1, 2)).toBe(0);
    expect(discOverlap(2, 1, 0.5)).toBeCloseTo(Math.PI, 12);
    expect(discOverlap(1, 2, 0)).toBeCloseTo(Math.PI, 12);
    // Two unit discs one radius apart: 2pi/3 - sqrt(3)/2.
    expect(discOverlap(1, 1, 1)).toBeCloseTo((2 * Math.PI) / 3 - Math.sqrt(3) / 2, 12);
    // Grows steadily as the discs close.
    let last = 0;
    for (let d = 3; d >= 0; d -= 0.05) { const a = discOverlap(1.3, 1, d); expect(a).toBeGreaterThanOrEqual(last - 1e-9); last = a; }
  });
});

describe('sunlight at a point', () => {
  const earth: Ball = { pos: [0, 0, 0], radiusKm: R_EARTH_EQ_KM };
  it('is whole in front of Earth and beside it, and gone straight behind it at Hubble’s height', () => {
    const r = R_EARTH_EQ_KM + 540;
    expect(sunShowing([r, 0, 0], SUN, earth)).toBe(1);
    expect(sunShowing([0, r, 0], SUN, earth)).toBe(1);
    expect(sunShowing([-r, 0, 0], SUN, earth)).toBe(0);
    expect(sunlightWords(1)).toBe('In full sunlight');
    expect(sunlightWords(0)).toMatch(/Sun is hidden/);
  });
  it('fades across a penumbra a few kilometres wide at that height', () => {
    // Behind Earth the shadow's edge is where the height above the axis equals Earth's radius, give or take the Sun's width.
    const x = -Math.sqrt((R_EARTH_EQ_KM + 540) ** 2 - R_EARTH_EQ_KM ** 2);
    const at = (dy: number) => sunShowing([x, R_EARTH_EQ_KM + dy, 0], SUN, earth);
    expect(at(-40)).toBe(0);
    expect(at(40)).toBe(1);
    expect(at(0)).toBeGreaterThan(0.2);
    expect(at(0)).toBeLessThan(0.8);
  });
  it('at Sun-Earth L2 distance Earth cannot hide the whole Sun', () => {
    // Earth is 0.0042 rad across its radius from 1.5 million km, the Sun 0.0046.
    const showing = sunShowing([-1.5e6, 0, 0], SUN, earth);
    expect(showing).toBeGreaterThan(0.1);
    expect(showing).toBeLessThan(0.25);
  });
  it('takes the deepest of several shadows, and knows when a shadow is nowhere near', () => {
    const moon: Ball = { pos: [384_400, 0, 0], radiusKm: R_MOON_KM };
    expect(sunShowingPast([-7000, 0, 0], SUN, [moon, earth])).toBe(0);
    expect(shadowClearance(earth, SUN, moon)).toBeLessThan(0);
    expect(shadowClearance(earth, SUN, { pos: [384_400, 30_000, 0], radiusKm: R_MOON_KM })).toBeGreaterThan(0);
    expect(shadowClearance(earth, SUN, { pos: [-384_400, 0, 0], radiusKm: R_MOON_KM })).toBe(Infinity);
  });
});

describe('published solar eclipses (NASA eclipse pages, Espenak; rows read 2026-12-13)', () => {
  // Terrestrial Time of greatest eclipse, kind, gamma (unsigned), latitude and longitude of greatest eclipse in whole degrees.
  const rows: [string, number, 'total' | 'annular', number, number, number][] = [
    ['2023 Oct 14', td(2023, 10, 14, 18, 0, 41), 'annular', 0.3753, 11, -83],
    ['2024 Apr 08', td(2024, 4, 8, 18, 18, 29), 'total', 0.3431, 25, -104],
    ['2026 Aug 12', td(2026, 8, 12, 17, 47, 6), 'total', 0.8977, 65, -25],
    ['2027 Aug 02', td(2027, 8, 2, 10, 7, 50), 'total', 0.1421, 26, 33],
  ];
  for (const [name, tt, kind, gamma, lat, lon] of rows) {
    it(`${name}: found within a minute and a half, of the right kind, over the right place`, () => {
      const found = findEclipse(sunMoonAt, tt - 20, 'solar')!;
      expect(Math.abs(found.tt - tt)).toBeLessThan(90 * SECOND);
      expect(found.solar!.kind).toBe(kind);
      // NASA's gamma is in equatorial radii, with a slightly different Moon centre: a few thousandths apart.
      expect(found.solar!.gamma).toBeCloseTo(gamma, 2);
      const { sun, moon } = sunMoonAt(tt);
      const place = shadowPlace(sun, moon, icrsToEarthFixed(tt, ttToUt(tt)).matrix)!;
      // The table rounds to a whole degree; the far-north 2026 shadow moves fast in longitude.
      expect(Math.abs(place.lat / DEG - lat)).toBeLessThan(1);
      expect(Math.abs(place.lon / DEG - lon)).toBeLessThan(1.5);
    });
  }
  it('the two partial eclipses of 2025 are partial, and the shadow’s centre line misses the ground', () => {
    for (const tt of [td(2025, 3, 29, 10, 48, 36), td(2025, 9, 21, 19, 43, 4)]) {
      const found = findEclipse(sunMoonAt, tt - 10, 'solar')!;
      expect(Math.abs(found.tt - tt)).toBeLessThan(90 * SECOND);
      expect(found.solar!.kind).toBe('partial');
      expect(found.solar!.axisPoint).toBeNull();
      const { sun, moon } = sunMoonAt(tt);
      expect(shadowPlace(sun, moon, icrsToEarthFixed(tt, ttToUt(tt)).matrix)).toBeNull();
    }
  });
  it('searching backward finds the same eclipse', () => {
    const tt = td(2024, 4, 8, 18, 18, 29);
    expect(Math.abs(findEclipse(sunMoonAt, tt + 20, 'solar', -1)!.tt - tt)).toBeLessThan(90 * SECOND);
    // From the instant of greatest eclipse, "next" moves on to the following one (2024 Oct 02).
    const here = findEclipse(sunMoonAt, tt - 1, 'solar')!.tt;
    expect(Math.abs(findEclipse(sunMoonAt, here, 'solar')!.tt - td(2024, 10, 2, 18, 46, 13))).toBeLessThan(90 * SECOND);
  });
});

describe('published lunar eclipses (NASA eclipse pages; rows read 2026-12-13)', () => {
  const rows: [string, number, 'total' | 'partial', number, number][] = [
    ['2025 Mar 14', td(2025, 3, 14, 6, 59, 56), 'total', 1.1784, 2.2595],
    ['2025 Sep 07', td(2025, 9, 7, 18, 12, 58), 'total', 1.3619, 2.344],
    ['2026 Mar 03', td(2026, 3, 3, 11, 34, 52), 'total', 1.1507, 2.1838],
    ['2026 Aug 28', td(2026, 8, 28, 4, 14, 4), 'partial', 0.93, NaN],
    ['2024 Sep 18', td(2024, 9, 18, 2, 45, 25), 'partial', 0.085, NaN],
  ];
  for (const [name, tt, kind, umbral, penumbral] of rows) {
    it(`${name}: found within a minute and a half, ${kind}, with the published depth`, () => {
      const found = findEclipse(sunMoonAt, tt - 20, 'lunar')!;
      expect(Math.abs(found.tt - tt)).toBeLessThan(90 * SECOND);
      expect(found.lunar!.kind).toBe(kind);
      expect(Math.abs(found.lunar!.umbral - umbral)).toBeLessThan(0.01);
      if (!Number.isNaN(penumbral)) expect(Math.abs(found.lunar!.penumbral - penumbral)).toBeLessThan(0.01);
    });
  }
  it('a penumbral eclipse is found only when asked for', () => {
    const tt = td(2024, 3, 25, 7, 13, 59);
    const found = findEclipse(sunMoonAt, tt - 5, 'lunar', 1, true)!;
    expect(Math.abs(found.tt - tt)).toBeLessThan(120 * SECOND);
    expect(found.lunar!.kind).toBe('penumbral');
    expect(findEclipse(sunMoonAt, tt - 5, 'lunar')!.tt).toBeGreaterThan(tt + 100);
  });
  it('Earth’s shadow is drawn one per cent larger than the globe, by Danjon’s rule', () => {
    expect(EARTH_SHADOW_RADIUS_KM / R_EARTH_EQ_KM).toBeCloseTo(1.01, 12);
  });
});

describe('thirty years of eclipses against the astronomy library’s own search', () => {
  it('every solar eclipse from 2000 to 2030 is found, at the same time and of the same kind', () => {
    let lib = SearchGlobalSolarEclipse(AstroTime.FromTerrestrialTime(0)), tt = 0, n = 0;
    while (lib.peak.tt < 30 * 365.25) {
      const mine = findEclipse(sunMoonAt, tt, 'solar')!;
      expect(Math.abs(mine.tt - lib.peak.tt)).toBeLessThan(120 * SECOND);
      // A total eclipse at the middle of its track can be annular at the ends ("hybrid"); the library names the middle, as here.
      expect(mine.solar!.kind).toBe(lib.kind);
      tt = mine.tt; n++;
      lib = NextGlobalSolarEclipse(lib.peak);
    }
    expect(n).toBeGreaterThan(60);
  });
  it('every lunar eclipse from 2000 to 2030 likewise', () => {
    let lib = SearchLunarEclipse(AstroTime.FromTerrestrialTime(0)), tt = 0, n = 0, edgeCases = 0;
    while (lib.peak.tt < 30 * 365.25) {
      const mine = findEclipse(sunMoonAt, tt, 'lunar', 1, true)!;
      expect(Math.abs(mine.tt - lib.peak.tt)).toBeLessThan(180 * SECOND);
      // The library sizes Earth's shadow a little differently, so an eclipse that only just is or is not total (or partial) may be named either way.
      const edge = Math.min(Math.abs(mine.lunar!.umbral - 1), Math.abs(mine.lunar!.umbral), Math.abs(mine.lunar!.penumbral));
      if (edge > 0.03) expect(mine.lunar!.kind).toBe(lib.kind);
      else edgeCases++;
      tt = mine.tt; n++;
      lib = NextLunarEclipse(lib.peak);
    }
    expect(n).toBeGreaterThan(60);
    expect(edgeCases).toBeLessThan(10);
  });
});

describe('phases', () => {
  it('a body is fully lit seen from the Sun’s side, half lit from the side, dark from behind', () => {
    expect(litShare([1, 0, 0], [0, 0, 0], [0.5, 0, 0])).toBeCloseTo(1, 12);
    expect(litShare([1, 0, 0], [0, 0, 0], [1, 5, 0])).toBeCloseTo(0.5, 12);
    expect(litShare([1, 0, 0], [0, 0, 0], [3, 0, 0])).toBeCloseTo(0, 12);
  });
  it('names the Moon’s phase on known dates', () => {
    const at = (tt: number) => { const { sun, moon } = sunMoonAt(tt); return moonPhase(sun, moon, POLE); };
    // Lunar eclipse of 2025 Mar 14: full. Solar eclipse of 2024 Apr 08: new.
    expect(at(td(2025, 3, 14, 7, 0, 0)).name).toBe('full Moon');
    expect(at(td(2024, 4, 8, 18, 18, 0)).name).toBe('new Moon');
    // A week after that new Moon: first quarter (2024 Apr 15, 19:13 UT), and three days on a waxing gibbous.
    const quarter = at(td(2024, 4, 15, 19, 14, 0));
    expect(quarter.name).toBe('first quarter');
    expect(quarter.lit).toBeCloseTo(0.5, 2);
    expect(at(td(2024, 4, 19, 0, 0, 0)).name).toBe('waxing gibbous');
    expect(at(td(2024, 4, 28, 0, 0, 0)).name).toBe('waning gibbous');
    expect(at(td(2024, 5, 4, 0, 0, 0)).name).toBe('waning crescent');
  });
});

describe('what an instant is', () => {
  it('an ordinary day is no eclipse of either kind', () => {
    const { sun, moon } = sunMoonAt(td(2024, 4, 19, 0, 0, 0));
    expect(solarEclipseAt(sun, moon).kind).toBe('none');
    expect(lunarEclipseAt(sun, moon).kind).toBe('none');
  });
});
