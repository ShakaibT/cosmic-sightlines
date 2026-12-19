import { AstroTime, Body, GeoVector } from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { AU_KM, C_KM_S, JULIAN_YEAR_DAYS, LY_KM, MPC_KM, OBSERVABLE_RADIUS_GPC } from '../src/core/constants';
import { ageAtRedshiftGyr, COSMOLOGY_NAME, dependsOnCosmology, formatDuration, formatYears, lightSeconds, lightTravelYears, lookbackGyr, redshiftAtDistanceMpc, Z_CMB } from '../src/core/cosmology';
import { AGE_GYR, comovingDistanceMpc, HUBBLE_TIME_GYR, OMEGA_M } from '../src/core/galactic';
import { angleBetween, length, sub, type Vec3 } from '../src/core/vec';
import { barycentric, LIGHT_TIME_BODIES, retarded, seenFromEarth } from '../src/ephem/lighttime';
import { BODY_BY_ID } from '../src/ephem/system';
import { LAYERS, useApp } from '../src/state/store';

const tt = (iso: string) => AstroTime.FromTerrestrialTime((Date.parse(iso) - Date.parse('2000-01-01T12:00:00Z')) / 86_400_000).tt;

describe('light-time inside the solar system', () => {
  it('sunlight takes about 8.3 minutes, a little less in January than in July', () => {
    const jan = seenFromEarth('sun', tt('2027-01-03T00:00:00Z'))!, jul = seenFromEarth('sun', tt('2027-07-05T00:00:00Z'))!;
    expect(jan.seconds / 60).toBeGreaterThan(8.1);
    expect(jul.seconds / 60).toBeLessThan(8.5);
    expect(jan.seconds).toBeLessThan(jul.seconds);
    expect((jan.seconds + jul.seconds) / 2).toBeCloseTo(AU_KM / C_KM_S, 0); // 499 s for one astronomical unit
  });

  it('moonlight takes about 1.3 seconds; light from Jupiter and Neptune takes tens of minutes and hours', () => {
    const t = tt('2027-03-01T00:00:00Z');
    expect(seenFromEarth('moon', t)!.seconds).toBeGreaterThan(1.18);
    expect(seenFromEarth('moon', t)!.seconds).toBeLessThan(1.36);
    expect(seenFromEarth('jupiter', t)!.seconds / 60).toBeGreaterThan(32);
    expect(seenFromEarth('jupiter', t)!.seconds / 60).toBeLessThan(54);
    expect(seenFromEarth('neptune', t)!.seconds / 3600).toBeGreaterThan(3.9);
    expect(seenFromEarth('neptune', t)!.seconds / 3600).toBeLessThan(4.4);
    expect(seenFromEarth('earth', t)).toBeNull();
  });

  it('where Earth sees each planet matches the astronomy library’s own light-time-corrected position', () => {
    for (const iso of ['2026-12-10T00:00:00Z', '2027-06-21T12:00:00Z', '2028-02-29T06:00:00Z']) {
      const t = tt(iso), earth = barycentric('earth', t);
      const lib: [typeof LIGHT_TIME_BODIES[number], Body][] = [['mercury', Body.Mercury], ['venus', Body.Venus], ['mars', Body.Mars], ['jupiter', Body.Jupiter], ['saturn', Body.Saturn], ['uranus', Body.Uranus], ['neptune', Body.Neptune]];
      for (const [key, body] of lib) {
        const seen = seenFromEarth(key, t)!;
        const mine = sub([barycentric(key, t)[0] + seen.offset[0], barycentric(key, t)[1] + seen.offset[1], barycentric(key, t)[2] + seen.offset[2]], earth);
        const g = GeoVector(body, AstroTime.FromTerrestrialTime(t), false);
        const theirs: Vec3 = [g.x * AU_KM, g.y * AU_KM, g.z * AU_KM];
        // Direction to within an arcsecond, distance to within one part in 100,000.
        expect(angleBetween(mine, theirs) * 206_265, `${key} ${iso}`).toBeLessThan(1);
        expect(Math.abs(length(mine) / length(theirs) - 1), `${key} ${iso}`).toBeLessThan(1e-5);
        // And the gap is what the body covers in the travel time: it is not zero and not wild.
        expect(seen.movedKm).toBeGreaterThan(1000);
        expect(seen.movedKm).toBeLessThan(50 * seen.seconds); // nothing here moves faster than 50 km/s
      }
    }
  });

  it('the solver finds the moment the light left, for a body moving in a straight line', () => {
    // 3,000,000 km away along x (10 light-seconds at the start), receding at 30,000 km/s: light left when it was closer.
    const v = 30_000 * 86_400; // km per day
    const r = retarded([0, 0, 0], (t) => [3_000_000 + v * t, 0, 0], 0);
    // c·τ = 3,000,000 − 30,000·τ  →  τ = 3,000,000 / (c + 30,000)
    expect(r.seconds).toBeCloseTo(3_000_000 / (C_KM_S + 30_000), 3);
    expect(r.pos[0]).toBeCloseTo(C_KM_S * r.seconds, 0);
  });

  it('every body with light-time is a body the scene knows, with a radius to compare the gap with', () => {
    for (const k of LIGHT_TIME_BODIES) expect(BODY_BY_ID.get(k)?.radiusKm, k).toBeGreaterThan(1000);
  });
});

describe('lookback time', () => {
  // The model's exact formula against a plain numerical integral of dt = da / (a H).
  const numericAgeGyr = (z: number): number => {
    const a1 = 1 / (1 + z), n = 200_000;
    let sum = 0;
    for (let i = 0; i < n; i++) { const a = (a1 * (i + 0.5)) / n; sum += (a1 / n) / (a * Math.sqrt(OMEGA_M / a ** 3 + 1 - OMEGA_M)); }
    return sum * HUBBLE_TIME_GYR;
  };

  it('the age of the universe agrees with Planck 2018 (13.797 ± 0.023 billion years)', () => {
    expect(ageAtRedshiftGyr(0)).toBeCloseTo(AGE_GYR, 12);
    expect(Math.abs(AGE_GYR - 13.797)).toBeLessThan(2 * 0.023);
    expect(lookbackGyr(0)).toBe(0);
  });

  it('agrees with direct numerical integration at several redshifts', () => {
    for (const z of [0.1, 0.5, 1, 2, 3, 6, 10]) expect(ageAtRedshiftGyr(z), `z=${z}`).toBeCloseTo(numericAgeGyr(z), 3);
    // Looking back grows with redshift and never exceeds the age.
    let last = 0;
    for (const z of [0.01, 0.1, 1, 10, 100, Z_CMB]) { const t = lookbackGyr(z); expect(t).toBeGreaterThan(last); expect(t).toBeLessThan(AGE_GYR); last = t; }
    // Half the age is behind us by about redshift 0.8; redshift 1 is nearly 8 billion years back.
    expect(lookbackGyr(1)).toBeGreaterThan(7.7);
    expect(lookbackGyr(1)).toBeLessThan(8.1);
  });

  it('the microwave background reads about 13.8 billion years, and the cosmology is named', () => {
    const gyr = lookbackGyr(Z_CMB);
    expect(gyr).toBeGreaterThan(13.75);
    expect(gyr).toBeLessThan(AGE_GYR);
    expect(formatYears(gyr * 1e9)).toBe('13.8 billion years');
    // In this model the light set out a few hundred thousand years after the start.
    expect(ageAtRedshiftGyr(Z_CMB) * 1e9).toBeGreaterThan(2e5);
    expect(ageAtRedshiftGyr(Z_CMB) * 1e9).toBeLessThan(6e5);
    expect(COSMOLOGY_NAME).toMatch(/Planck 2018/);
    expect(COSMOLOGY_NAME).toContain('67.4');
    expect(COSMOLOGY_NAME).toContain('0.315');
    // The edge drawn in the scene is capped at the same time.
    expect(formatYears(lightTravelYears(OBSERVABLE_RADIUS_GPC * 1000 * MPC_KM))).toBe('13.8 billion years');
  });

  it('distance to redshift and back', () => {
    for (const z of [0.01, 0.06, 0.5, 2, 20]) expect(redshiftAtDistanceMpc(comovingDistanceMpc(z))).toBeCloseTo(z, 5);
    expect(redshiftAtDistanceMpc(0)).toBe(0);
  });

  it('nearby, light-travel time is distance over the speed of light; far away it is less than that', () => {
    expect(lightTravelYears(4.2465 * LY_KM)).toBeCloseTo(4.2465, 6); // Proxima Centauri
    expect(dependsOnCosmology(780_000 * 3.0857e13)).toBe(false); // Andromeda
    // No jump where the expansion starts to be counted.
    const edge = 1 * MPC_KM;
    expect(lightTravelYears(edge * 1.0001) / lightTravelYears(edge)).toBeCloseTo(1, 3);
    // Coma, about 100 Mpc: a little over 300 million years, slightly less than 100 Mpc of plain light-years.
    const coma = lightTravelYears(100 * MPC_KM);
    expect(coma).toBeLessThan((100 * MPC_KM) / LY_KM);
    expect(coma).toBeGreaterThan(0.97 * (100 * MPC_KM) / LY_KM);
    expect(dependsOnCosmology(100 * MPC_KM)).toBe(true);
  });
});

describe('durations in words', () => {
  it('picks everyday units', () => {
    expect(formatDuration(1.28)).toBe('1.28 seconds');
    expect(formatDuration(499)).toBe('8.32 minutes');
    expect(formatDuration(4.1 * 3600)).toBe('4.1 hours');
    expect(formatDuration(5.5 * 86_400)).toBe('5.5 days');
    expect(formatDuration(0.02)).toBe('20 thousandths of a second');
    expect(formatDuration(4.2465 * JULIAN_YEAR_DAYS * 86_400)).toBe('4.25 years');
    expect(formatYears(7_600)).toBe('7,600 years');
    expect(formatYears(2_540_000)).toBe('2.54 million years');
    expect(formatYears(13.787e9)).toBe('13.8 billion years');
    expect(formatYears(100)).toBe('100 years');
    expect(lightSeconds(C_KM_S)).toBe(1);
  });
});

describe('the light-travel layer', () => {
  it('keeps its place in the layer list, with later layers added after it, so older links keep their meaning, and is on by default', () => {
    const keys = Object.keys(LAYERS);
    expect(keys.slice(-5)).toEqual(['lightTime', 'smallBodies', 'planetHosts', 'earthDetail', 'gaiaStars']);
    expect(useApp.getState().layers.lightTime).toBe(true);
    expect(Object.keys(useApp.getState().layers).sort()).toEqual([...keys].sort());
  });
});
