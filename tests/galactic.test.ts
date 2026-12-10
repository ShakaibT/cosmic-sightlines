import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { JULIAN_YEAR_DAYS, KPC_KM, MPC_KM, PC_KM, R0_PC, V_CIRC_KM_S, Z_SUN_PC } from '../src/core/constants';
import { AGE_GYR, comovingDistanceMpc, expansionFactor, GALACTIC_YEAR_MYR, m31ApproachKpc, scaleFactor, SUN_W_KM_S, SUN_Z_AMPLITUDE_PC, sunFromGalacticCentreKm, sunGalactocentricPc } from '../src/core/galactic';
import { ICRS_TO_GALACTIC, raDecToVec } from '../src/core/frames';
import { NodeGraph } from '../src/core/nodes';
import { apply, DEG, length, sub } from '../src/core/vec';
import { SolarSystem, SUN_FROM_GALCENTER_KM, sunEarthFrame, type MotionKey } from '../src/ephem/system';
import { prettyName } from '../src/sky/galaxies';
import { loadTrack } from './helpers';

const MYR_DAYS = 1e6 * JULIAN_YEAR_DAYS;
const sky = join(__dirname, '..', 'public', 'data', 'sky');

describe("Sun's galactic orbit", () => {
  it('starts where the static value was and matches today’s height', () => {
    const p = sunFromGalacticCentreKm(0);
    expect(length(sub(p, SUN_FROM_GALCENTER_KM)) / PC_KM).toBeLessThan(1e-6);
    expect(sunGalactocentricPc(0)[2]).toBeCloseTo(Z_SUN_PC, 9);
  });
  it('moves toward galactic longitude 90° at the circular speed, and upward at the Sun’s W', () => {
    const dt = 0.001; // Myr
    const a = sunGalactocentricPc(-dt), b = sunGalactocentricPc(dt);
    const kmS = (i: number) => ((b[i] - a[i]) * PC_KM) / (2 * dt * 1e6 * JULIAN_YEAR_DAYS * 86400);
    expect(kmS(0)).toBeCloseTo(0, 3);
    expect(kmS(1)).toBeCloseTo(V_CIRC_KM_S, 3);
    expect(kmS(2)).toBeCloseTo(SUN_W_KM_S, 3);
  });
  it('closes after one galactic year of about 215 million years', () => {
    expect(GALACTIC_YEAR_MYR).toBeGreaterThan(210);
    expect(GALACTIC_YEAR_MYR).toBeLessThan(221);
    const p = sunGalactocentricPc(GALACTIC_YEAR_MYR);
    expect(Math.hypot(p[0] + R0_PC, p[1])).toBeLessThan(1e-6);
    expect(Math.hypot(...sunGalactocentricPc(57).slice(0, 2))).toBeCloseTo(R0_PC, 6);
  });
  it('bobs through the disc with an amplitude of order 100 pc', () => {
    expect(SUN_Z_AMPLITUDE_PC).toBeGreaterThan(60);
    expect(SUN_Z_AMPLITUDE_PC).toBeLessThan(160);
    let max = 0;
    for (let t = 0; t < 200; t += 0.5) max = Math.max(max, Math.abs(sunGalactocentricPc(t)[2]));
    expect(max).toBeCloseTo(SUN_Z_AMPLITUDE_PC, 0);
  });
  it('the Galactic centre is seen from the Sun at l = 0, b just below 0', () => {
    const toCentre = apply(ICRS_TO_GALACTIC, [-SUN_FROM_GALCENTER_KM[0], -SUN_FROM_GALCENTER_KM[1], -SUN_FROM_GALCENTER_KM[2]]);
    expect(Math.atan2(toCentre[1], toCentre[0]) / DEG).toBeCloseTo(0, 9);
    expect(Math.asin(toCentre[2] / length(toCentre)) / DEG).toBeCloseTo(-0.144, 2);
  });
});

describe('cosmic expansion', () => {
  it('the model universe has the Planck 2018 age (13.797 ± 0.023 Gyr) to within the neglected radiation', () => {
    expect(AGE_GYR).toBeGreaterThan(13.75);
    expect(AGE_GYR).toBeLessThan(13.85);
    expect(scaleFactor(AGE_GYR)).toBeCloseTo(1, 12);
    expect(expansionFactor(0)).toBeCloseTo(1, 12);
  });
  it('today’s expansion rate is the Hubble constant', () => {
    const dt = 1e-4;
    const hPerGyr = (scaleFactor(AGE_GYR + dt) - scaleFactor(AGE_GYR - dt)) / (2 * dt);
    const kmSMpc = (hPerGyr * MPC_KM) / (1e9 * JULIAN_YEAR_DAYS * 86400);
    expect(kmSMpc).toBeCloseTo(67.4, 2);
  });
  it('early on it grows as t^(2/3); it is monotonic and held before the earliest time', () => {
    expect(scaleFactor(0.2) / scaleFactor(0.1)).toBeCloseTo(2 ** (2 / 3), 2);
    expect(expansionFactor(-5e9 * JULIAN_YEAR_DAYS)).toBeLessThan(expansionFactor(-1e9 * JULIAN_YEAR_DAYS));
    expect(expansionFactor(5e9 * JULIAN_YEAR_DAYS)).toBeGreaterThan(1.3);
    expect(expansionFactor(-20e9 * JULIAN_YEAR_DAYS)).toBe(expansionFactor(-14e9 * JULIAN_YEAR_DAYS));
  });
  it('comoving distances: Abell 3128 and the edge of the observable universe', () => {
    // z = 0.060141: a little under the plain Hubble-law 267.5 Mpc.
    const d = comovingDistanceMpc(0.060141);
    expect(d).toBeGreaterThan(258);
    expect(d).toBeLessThan(267.5);
    // Toward infinite redshift the matter + dark-energy model gives about 14.2 Gpc (14.15 with radiation, the value drawn).
    const horizon = comovingDistanceMpc(1e5) / 1000;
    expect(horizon).toBeGreaterThan(13.9);
    expect(horizon).toBeLessThan(14.5);
  });
});

describe('Local Group and galaxy map data', () => {
  const lg = JSON.parse(readFileSync(join(sky, 'localgroup.json'), 'utf8')).galaxies as { name: string; ra: number; dec: number; distKpc: number; absMagV: number | null }[];
  const by = (n: string) => lg.find((g) => g.name === n)!;
  it('landmark galaxies are where they should be', () => {
    expect(by('LMC').distKpc).toBeGreaterThan(48);
    expect(by('LMC').distKpc).toBeLessThan(52);
    expect(by('Andromeda').distKpc).toBeCloseTo(783, -1);
    expect(by('Triangulum').distKpc).toBeGreaterThan(750);
    // Andromeda and Triangulum are neighbours: about 200 kpc apart.
    const p = (g: { ra: number; dec: number; distKpc: number }) => raDecToVec(g.ra * DEG, g.dec * DEG).map((x) => x * g.distKpc) as [number, number, number];
    const sep = length(sub(p(by('Andromeda')), p(by('Triangulum'))));
    expect(sep).toBeGreaterThan(150);
    expect(sep).toBeLessThan(260);
    // The LMC catalogue position lies inside Roman's LMC frame region (within 1 degree of the image centre).
    expect(Math.abs(by('LMC').dec + 69.5)).toBeLessThan(1);
  });
  it('names are made readable', () => {
    expect(prettyName('AndromedaXXI')).toBe('Andromeda XXI');
    expect(prettyName('NGC205')).toBe('NGC 205');
    expect(prettyName('SagittariusdSph')).toBe('Sagittarius dSph');
    expect(prettyName('LMC')).toBe('LMC');
    expect(prettyName('Bootes(1)')).toBe('Bootes 1');
  });
  it('Andromeda’s schematic approach is linear and stops before the galaxies overlap', () => {
    expect(m31ApproachKpc(0, 780)).toBe(0);
    // 109.3 km/s is about 112 kpc per billion years.
    expect(m31ApproachKpc(1000 * MYR_DAYS, 780)).toBeCloseTo(111.8, 0);
    expect(m31ApproachKpc(50_000 * MYR_DAYS, 780)).toBe(720);
  });
  it('the 2MRS map has the catalogue size and the Virgo cluster shows up where it should', () => {
    const buf = readFileSync(join(sky, 'galaxies.bin'));
    const map = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    expect(map.length / 4).toBeGreaterThan(43_000);
    // Virgo: around RA 187.7, Dec +12.4, roughly 15 to 25 Mpc by redshift. Count galaxies within 6 degrees and 8 to 35 Mpc,
    // and compare with the same cone mirrored to the opposite side of the sky.
    const count = (dir: number[]) => { let n = 0; for (let i = 0; i < map.length; i += 4) { const d = Math.hypot(map[i], map[i + 1], map[i + 2]); if (d > 8 && d < 35 && (map[i] * dir[0] + map[i + 1] * dir[1] + map[i + 2] * dir[2]) / d > Math.cos(6 * DEG)) n++; } return n; };
    const virgo = raDecToVec(187.7 * DEG, 12.4 * DEG);
    expect(count(virgo)).toBeGreaterThan(60);
    expect(count(virgo)).toBeGreaterThan(5 * count([-virgo[0], -virgo[1], -virgo[2]]));
  });
});

describe('scene graph and motion layers', () => {
  it('nodes can be added later and are positioned through their parent', () => {
    const g = new NodeGraph([{ id: 'a', parent: null }, { id: 'b', parent: 'a' }]);
    g.add({ id: 'c', parent: 'b' });
    g.set('b', [1, 0, 0]); g.set('c', [0, 2, 0]);
    expect(g.relative('c', 'a')).toEqual([1, 2, 0]);
    expect(() => g.add({ id: 'd', parent: 'nope' })).toThrow();
  });
  it('targets sit at their distance from the Sun today; distant ones follow the expansion, nearby ones do not', () => {
    const sys = new SolarSystem();
    const dir = raDecToVec(50.68 * DEG, -37.25 * DEG);
    sys.setTargets([{ id: 'far', label: 'Far', dir, distanceKm: 20.8 * MPC_KM, sizeKm: 1 }, { id: 'near', label: 'Near', dir, distanceKm: 2.35 * KPC_KM, sizeKm: 1 }]);
    sys.update(0);
    expect(sys.distance('target:far', 'ssb') / MPC_KM).toBeCloseTo(20.8, 6);
    expect(sys.distance('target:near', 'ssb') / KPC_KM).toBeCloseTo(2.35, 6);
    const t = -3000 * MYR_DAYS;
    sys.update(t);
    expect(sys.expansion).toBeLessThan(0.85);
    expect(sys.distance('target:far', 'galcenter') / MPC_KM).toBeCloseTo(20.8 * sys.expansion, 1);
    expect(sys.distance('target:near', 'galcenter')).toBe(length(sub(sys.graph.local('target:near'), [0, 0, 0])));
    expect(sys.labelOf('target:far')).toBe('Far');
  });
  it('freezing one layer of motion leaves the others running', () => {
    const sys = new SolarSystem();
    sys.tracks.roman = loadTrack('roman');
    const t0 = sys.tracks.roman.start + 60, t1 = t0 + 40;
    const snap = () => ({ earth: sys.graph.relative('earth', 'sun'), moon: sys.graph.relative('moon', 'earth'), roman: sys.graph.relative('roman', 'earth'), site: sys.graph.relative('rubin', 'earth'), sun: sys.graph.local('ssb') });
    sys.update(t0);
    const a = snap();
    const frozen: Partial<Record<MotionKey, number>> = { helio: t0, rotation: t0, precession: t0 };
    sys.update(t1, (k) => frozen[k] ?? t1);
    const b = snap();
    expect(length(sub(a.earth, b.earth))).toBe(0);
    expect(length(sub(a.site, b.site))).toBe(0);
    expect(length(sub(a.moon, b.moon))).toBeGreaterThan(1e5);
    expect(length(sub(a.roman, b.roman))).toBeGreaterThan(1e4);
    expect(length(sub(a.sun, b.sun))).toBeGreaterThan(0);
  });
  it('Roman takes roughly half a year to loop round L2 (measured from its trajectory)', () => {
    const roman = loadTrack('roman');
    // Sign changes of the out-of-ecliptic coordinate in the rotating frame, after the transfer.
    const start = roman.start + 120, crossings: number[] = [];
    let prev = 0;
    for (let t = start; t < roman.end; t += 0.5) {
      const p = roman.positionAt(t);
      if (!p) continue;
      const f = sunEarthFrame(t);
      const z = f[2] * p[0] + f[5] * p[1] + f[8] * p[2];
      if (prev < 0 && z >= 0) crossings.push(t);
      prev = z;
    }
    expect(crossings.length).toBeGreaterThanOrEqual(2);
    const period = (crossings[crossings.length - 1] - crossings[0]) / (crossings.length - 1);
    expect(period).toBeGreaterThan(150);
    expect(period).toBeLessThan(215);
  });
});
