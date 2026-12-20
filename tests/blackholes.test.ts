import { describe, expect, it } from 'vitest';
import { AU_KM, C_KM_S } from '../src/core/constants';
import { angleBetween } from '../src/core/vec';
import { atClosest, closestApproaches, gravRadiusKm, holeById, HOLES, horizonKm, isAway, isHole, SGRA, shadowUas, skyAxes, starAt, starFromHoleKm, starOnSky, starOrbitAu, starRecession, STARS, starsReachAu, ttToYear, yearToTt } from '../src/sky/blackholes';
import { S_STARS } from '../src/sky/sstars.generated';

const M87 = holeById('m87star')!;
const S2 = STARS.find((s) => s[0] === 'S2')!;

describe('the two black holes', () => {
  it('have the sizes their masses give', () => {
    // GM/c² for the Sun is 1.4766 km.
    expect(gravRadiusKm(SGRA) / SGRA.massSuns).toBeCloseTo(1.4766, 3);
    expect(horizonKm(SGRA) / AU_KM).toBeCloseTo(0.0848, 3);
    expect(horizonKm(M87) / AU_KM).toBeCloseTo(128.3, 0);
  });
  it('cast shadows the size of the rings the Event Horizon Telescope measured', () => {
    // From mass and distance alone; the measured ring is a little wider than the shadow's edge for M87* and about equal for Sagittarius A*.
    for (const h of HOLES) expect(Math.abs(shadowUas(h) - h.ringUas), h.label).toBeLessThan(1.2 * h.ringErrUas);
    expect(shadowUas(SGRA)).toBeCloseTo(53.3, 0);
    expect(shadowUas(M87)).toBeCloseTo(39.7, 0);
    // The Event Horizon Telescope's own figure for GM/Dc² from the stars' orbits: 5.125 microarcseconds.
    expect(shadowUas(SGRA) / (2 * Math.sqrt(27))).toBeCloseTo(5.125, 2);
    // And for M87*: 3.8 ± 0.4.
    expect(shadowUas(M87) / (2 * Math.sqrt(27))).toBeCloseTo(3.8, 1);
  });
  it('are where the sky says: in Sagittarius and in Virgo', () => {
    expect(SGRA.ra / (Math.PI / 180)).toBeCloseTo(266.4168, 3);
    expect(SGRA.dec / (Math.PI / 180)).toBeCloseTo(-29.0078, 3);
    expect(M87.ra / (Math.PI / 180)).toBeCloseTo(187.7059, 3);
    expect(M87.dec / (Math.PI / 180)).toBeCloseTo(12.3911, 3);
    const { away, north, east } = skyAxes(SGRA);
    expect(angleBetween(away, north)).toBeCloseTo(Math.PI / 2, 10);
    expect(angleBetween(north, east)).toBeCloseTo(Math.PI / 2, 10);
    expect(north[2]).toBeGreaterThan(0);
  });
  it('are told apart from everything else', () => {
    expect(isHole('sgra') && isHole('m87star') && !isHole('earth')).toBe(true);
    expect(isAway('exo') && isAway('lineup') && isAway('sgra') && !isAway('sun')).toBe(true);
  });
});

describe('the stars round Sagittarius A*', () => {
  it('are the 39 closed orbits of the 2017 table, with S2 on GRAVITY’s orbit', () => {
    expect(S_STARS.length).toBe(39);
    expect(STARS.length).toBe(39);
    expect(new Set(STARS.map((s) => s[0])).size).toBe(39);
    for (const s of STARS) { expect(s[2], s[0]).toBeLessThan(1); expect(s[7], s[0]).toBeGreaterThan(10); }
    expect(S2[6]).toBe(2018.3789);
    expect(starsReachAu()).toBeGreaterThan(10_000);
  });
  it('put S2 where it was measured (Gillessen and others 2017, table 5)', () => {
    // [year, east, north] in thousandths of an arcsecond from Sagittarius A*.
    const seen = [[2002.335, 4.0, -9.7], [2003.676, 38.3, 89.7], [2007.687, 0.4, 173.9], [2010.444, -31.8, 176.1], [2016.525, -64.4, 62.7]];
    // The 2017 row for S2 is fitted to these very points, so it is held closer than GRAVITY's later orbit.
    const row2017 = S_STARS.find((s) => s[0] === 'S2')!;
    for (const [year, east, north] of seen) {
      const old = starOnSky(row2017, yearToTt(year)), now = starOnSky(S2, yearToTt(year));
      expect(Math.hypot(old.eastMas - east, old.northMas - north), `2017 orbit at ${year}`).toBeLessThan(4.5);
      expect(Math.hypot(now.eastMas - east, now.northMas - north), `GRAVITY orbit at ${year}`).toBeLessThan(6);
    }
    // 1992, the first measurement of all (errors of 3.8).
    const first = starOnSky(S2, yearToTt(1992.224));
    expect(Math.hypot(first.eastMas + 9.9, first.northMas - 170.2)).toBeLessThan(12);
  });
  it('give S2 the speed along the line of sight that was measured', () => {
    // 2003.271: −1571 ± 59 km/s; 2010.354: −134 ± 27; 2016.519: +1198 ± 34 (the same table).
    expect(starRecession(S2, yearToTt(2003.271))).toBeCloseTo(-1571, -2.5);
    expect(Math.abs(starRecession(S2, yearToTt(2010.354)) + 134)).toBeLessThan(80);
    expect(Math.abs(starRecession(S2, yearToTt(2016.519)) - 1198)).toBeLessThan(80);
  });
  it('bring S2 closest on 19 May 2018, at about 120 au and 7,700 km/s', () => {
    const { last, next } = closestApproaches(S2, yearToTt(2020));
    expect(ttToYear(last)).toBeCloseTo(2018.3789, 6);
    // 19 May 2018 is day 138.5 of 365 at midday: 2018.378 to 2018.381.
    expect(new Date(Date.UTC(2000, 0, 1, 12) + last * 86_400_000).toISOString().slice(0, 10)).toBe('2018-05-19');
    expect(ttToYear(next)).toBeCloseTo(2034.4244, 3);
    expect(ttToYear(closestApproaches(S2, yearToTt(2010)).last)).toBeCloseTo(2002.333, 2);
    const c = atClosest(S2);
    // GRAVITY Collaboration 2018 (A&A 615, L15): 120 au, about 1,400 times the horizon's radius, 7,650 km/s; 2020: 7,700 km/s.
    expect(c.distanceKm / AU_KM).toBeCloseTo(120, -1);
    expect(c.distanceKm / horizonKm(SGRA)).toBeGreaterThan(1300);
    expect(c.distanceKm / horizonKm(SGRA)).toBeLessThan(1500);
    expect(c.speedKmS).toBeGreaterThan(7500);
    expect(c.speedKmS).toBeLessThan(7800);
    expect(c.speedKmS / C_KM_S).toBeCloseTo(0.0255, 3);
    // It is the nearest and fastest point of the orbit.
    for (const dt of [-200, -20, 20, 200]) {
      const at = starAt(S2, last + dt);
      expect(at.distanceKm).toBeGreaterThan(c.distanceKm);
      expect(at.speedKmS).toBeLessThan(c.speedKmS);
    }
  });
  it('return every star to the same place after one period, on the line drawn for it', () => {
    for (const s of STARS) {
      const t = yearToTt(2026.5), a = starFromHoleKm(s, t), b = starFromHoleKm(s, t + s[7] * 365.25);
      const size = Math.hypot(...a);
      expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / size, s[0]).toBeLessThan(1e-6);
      // The nearest point of the drawn orbit is within the spacing of its points.
      const line = starOrbitAu(s, 720);
      const near = Math.min(...line.map((p) => Math.hypot(p[0] - a[0] / AU_KM, p[1] - a[1] / AU_KM, p[2] - a[2] / AU_KM)));
      expect(near / (size / AU_KM), s[0]).toBeLessThan(0.02);
    }
  });
});
