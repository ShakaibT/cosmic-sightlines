import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AU_KM } from '../src/core/constants';
import { length, sub, type Vec3 } from '../src/core/vec';
import { bodyPosition, jupiterMoons } from '../src/ephem/bodies';
import { HorizonsTrack, type HorizonsMeta } from '../src/ephem/horizons';
import { ceresToIcrs, lockedFrame } from '../src/ephem/orientation';
import { BODIES, BODY_BY_ID, SolarSystem, TABLED_KEYS } from '../src/ephem/system';

const DIR = join(__dirname, '..', 'public', 'data', 'ephem');
function load(key: string): HorizonsTrack {
  const meta = JSON.parse(readFileSync(join(DIR, `${key}.json`), 'utf8')) as HorizonsMeta;
  const b = readFileSync(join(DIR, `${key}.bin`));
  return new HorizonsTrack(meta, new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
}
const JD_J2000 = 2451545;

/**
 * Reference positions (km, ICRF) asked of JPL Horizons one at a time on 2026-12-10, at instants that
 * fall between the stored rows, so they test the interpolation and not just the download.
 * JD 2461407.137 TDB is 2027-01-01 15:17 TDB.
 */
const JD = 2461407.137;
const REF: Record<string, Vec3> = {
  titan: [820439.9710857017, -865760.3054343557, -14636.39957203603],
  iapetus: [2970826.95385556, -1589368.212478621, -885712.9430973135],
  triton: [38651.45985873952, 168108.5712438061, 309950.3493691255],
  charon: [-9885.354522951251, -11128.60437585473, -12749.38210103856],
  ceres: [-103103980.9658481, 331841156.5079607, 177512358.7448344],
  eris: [12721431766.15448, 6480252748.003698, 12112828.98274273],
  voyager1: [-4828082920.761828, -24801761805.88839, 5474321138.325446],
  voyager2: [6001143403.200099, -9169956916.696415, -18700742813.89693],
  newhorizons: [3161163797.186588, -8777116551.933254, -3427584306.554653],
  pioneer10: [3610801589.157962, 18815763109.52958, 9368245592.230223],
  pioneer11: [4383668837.725771, -16965042402.29693, -2731191200.831097],
};
const PLUTO_FROM_SUN: Vec3 = [3023665065.27104, -3856062539.989179, -2114279167.442003];
const MOONS: Record<string, Vec3> = {
  io: [-351073.4590842109, -209246.3982667123, -105474.1430302004],
  europa: [-58824.72676813242, -608215.0403290932, -286832.8396039191],
  ganymede: [1008022.023248856, 312630.149303148, 166354.6857248875],
  callisto: [1029582.709669823, 1409832.622219465, 679719.3530479511],
};

describe('moons, dwarf planets and probes from Horizons tables', () => {
  it.each(Object.keys(REF))('%s is where Horizons says, between stored rows', (key) => {
    const got = load(key).positionAt(JD - JD_J2000)!;
    const err = length(sub(got, REF[key])), r = length(REF[key]);
    // Moons within 12 km; bodies and probes billions of km away within a millionth of their distance.
    expect(err).toBeLessThan(Math.max(12, r * 1e-6));
  });

  it('each probe passes the planet drawn here as it passed the real one (JPL planet-centred vectors at closest approach)', () => {
    // [probe, planet, JD (TDB), JPL Horizons position relative to the planet's centre, km]
    const cases: [string, 'jupiter' | 'saturn' | 'neptune', number, Vec3][] = [
      ['voyager1', 'jupiter', 2443938.0035, [184103.9209336495, 279199.3517452176, 97779.66723148963]],
      ['pioneer11', 'saturn', 2444118.188, [-42089.54772581354, 68220.95598524297, -10621.64291895635]],
      ['voyager2', 'neptune', 2447763.664, [15473.29197333272, -14355.73744425923, 20238.61571635914]],
      ['pioneer10', 'jupiter', 2442020.6, [-68000.98520322997, -169466.7592784224, -89032.69377568555]],
    ];
    for (const [probe, planet, jd, ref] of cases) {
      const t = jd - JD_J2000;
      const fromSun = sub(bodyPosition(planet, t).pos, bodyPosition('sun', t).pos);
      const d = length(sub(sub(load(probe).positionAt(t)!, fromSun), ref));
      expect(d, `${probe} at ${planet}`).toBeLessThan(5);
    }
    const n = load('newhorizons').positionAt(2457217.99 - JD_J2000)!; // 14 July 2015
    expect(length(sub(n, [1197216759.082418, -4443935324.105186, -1747672522.502629]))).toBeLessThan(500);
  });

  it('every tabled body has a table, centred on its parent in the scene', () => {
    for (const key of TABLED_KEYS) expect(load(key).meta.center).toBe(BODY_BY_ID.get(key)!.parent);
    expect(TABLED_KEYS).toHaveLength(15);
  });

  it('Voyager 1 is about 170 times as far as the Sun is from Earth, and farther than Voyager 2', () => {
    const t = JD - JD_J2000;
    const v1 = length(load('voyager1').positionAt(t)!) / AU_KM, v2 = length(load('voyager2').positionAt(t)!) / AU_KM;
    expect(v1).toBeGreaterThan(165);
    expect(v1).toBeLessThan(175);
    expect(v2).toBeLessThan(v1);
  });

  it('a body outside its table has no position', () => {
    expect(load('titan').positionAt(-8000)).toBeNull();
    expect(load('newhorizons').positionAt(0)).toBeNull(); // 2000, before launch
  });
});

describe('Jupiter’s large moons from the library', () => {
  it.each(Object.keys(MOONS))('%s is within 800 km of Horizons', (key) => {
    // The library's theory (L1.2) and JPL's own differ by a few hundred km: under a third of a moon's radius.
    // TT and TDB differ by under 2 ms, which moves Io by 35 m.
    const got = jupiterMoons(JD - JD_J2000)[key as 'io'];
    expect(length(sub(got, MOONS[key]))).toBeLessThan(800);
  });
});

describe('in the scene', () => {
  it('places Titan about 1.2 million km from Saturn and Charon about 19,600 km from Pluto once tables are in', () => {
    const sys = new SolarSystem();
    for (const key of TABLED_KEYS) sys.tracks[key] = load(key);
    sys.update(JD - JD_J2000);
    expect(sys.distance('titan', 'saturn')).toBeGreaterThan(1.18e6);
    expect(sys.distance('titan', 'saturn')).toBeLessThan(1.26e6);
    expect(sys.distance('charon', 'pluto')).toBeGreaterThan(19_400);
    expect(sys.distance('charon', 'pluto')).toBeLessThan(19_800);
    expect(sys.distance('io', 'jupiter')).toBeGreaterThan(4.1e5);
    expect(sys.distance('io', 'jupiter')).toBeLessThan(4.3e5);
    // Pluto rides on the centre of mass it shares with Charon; the sum must land where Horizons puts Pluto itself.
    expect(length(sub(sys.graph.relative('pluto', 'sun'), PLUTO_FROM_SUN))).toBeLessThan(length(PLUTO_FROM_SUN) * 1e-6);
    expect(sys.status.available.plutobary).toBe(false);
    expect(sys.status.available.voyager1).toBe(true);
    expect(sys.distance('voyager1', 'sun') / AU_KM).toBeGreaterThan(165);
  });
  it('marks tabled bodies unavailable until their tables load, and Charon with Pluto', () => {
    const sys = new SolarSystem();
    sys.update(JD - JD_J2000);
    for (const key of TABLED_KEYS) expect(sys.status.available[key]).toBe(false);
    sys.tracks.charon = load('charon');
    sys.update(JD - JD_J2000);
    expect(sys.status.available.charon).toBe(false);
  });
  it('keeps Pluto, at its centre of mass, in years its own wobble is not tabled for', () => {
    const sys = new SolarSystem();
    for (const key of TABLED_KEYS) sys.tracks[key] = load(key);
    sys.update(-3650); // 1990
    expect(sys.status.available.pluto).toBe(true);
    expect(sys.status.available.charon).toBe(false);
    expect(sys.distance('pluto', 'sun') / AU_KM).toBeGreaterThan(29);
    expect(sys.distance('pluto', 'sun') / AU_KM).toBeLessThan(30.5);
  });
  it('gives every new body a parent that exists', () => {
    for (const b of BODIES) if (b.parent) expect(BODY_BY_ID.has(b.parent)).toBe(true);
  });
});

describe('which way the mapped moons and dwarf planets face', () => {
  const T = 9800, RAD = Math.PI / 180;
  const frame = (id: string) => {
    if (id in jupiterMoons(T)) { const k = id as 'io'; return lockedFrame(jupiterMoons(T)[k], jupiterMoons(T + 0.02)[k], false); }
    const tr = load(id);
    return lockedFrame(tr.positionAt(T)!, tr.positionAt(T + 0.02)!, id === 'pluto' || id === 'charon');
  };
  const apart = (m: number[], raDeg: number, decDeg: number) => {
    const p = [Math.cos(decDeg * RAD) * Math.cos(raDeg * RAD), Math.cos(decDeg * RAD) * Math.sin(raDeg * RAD), Math.sin(decDeg * RAD)];
    return Math.acos(Math.min(1, m[2] * p[0] + m[5] * p[1] + m[8] * p[2])) / RAD;
  };
  // North poles from the IAU working group's 2015 report (right ascension, declination, degrees).
  it.each([['io', 268.05, 64.5], ['europa', 268.08, 64.51], ['ganymede', 268.2, 64.57], ['callisto', 268.72, 64.83], ['titan', 39.4827, 83.4279], ['iapetus', 317.1, 74.72], ['pluto', 132.993, -6.163], ['charon', 132.993, -6.163]] as const)(
    'the pole worked out from the orbit of %s is within 1 degree of the published pole', (id, ra, dec) => {
      expect(apart(frame(id), ra, dec)).toBeLessThan(1);
    });
  it('longitude 0 of a locked moon points at its planet', () => {
    const r = load('titan').positionAt(T)!, m = frame('titan'), d = length(r);
    expect(-(m[0] * r[0] + m[3] * r[1] + m[6] * r[2]) / d).toBeGreaterThan(0.9999);
  });
  it('Triton keeps north on the north side of the solar system although it orbits backwards', () => {
    const tr = load('triton'), m = frame('triton');
    const a = tr.positionAt(T)!, b = tr.positionAt(T + 0.02)!;
    const h = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    expect(m[2] * h[0] + m[5] * h[1] + m[8] * h[2]).toBeLessThan(0);
    expect(-Math.sin(23.44 * RAD) * m[5] + Math.cos(23.44 * RAD) * m[8]).toBeGreaterThan(0);
  });
  // JPL Horizons, asked 2026-12-11: from Earth's centre at JD 2461400.5 TT the middle of Ceres's disc is longitude 283.22 E, latitude -6.33.
  it('Ceres turns the face to Earth that JPL Horizons reports, within 1.5 degrees', () => {
    const r: Vec3 = [-8.309515287606931e7, 2.009967747340178e8, 1.188698771238722e8];
    const d = length(r), m = ceresToIcrs(2461400.5 - JD_J2000 - d / 299792.458 / 86400);
    const e = [-r[0] / d, -r[1] / d, -r[2] / d];
    const x = m[0] * e[0] + m[3] * e[1] + m[6] * e[2], y = m[1] * e[0] + m[4] * e[1] + m[7] * e[2], z = m[2] * e[0] + m[5] * e[1] + m[8] * e[2];
    expect(Math.abs(((Math.atan2(y, x) / RAD + 360) % 360) - 283.22)).toBeLessThan(1.5);
    expect(Math.abs(Math.asin(z) / RAD + 6.33)).toBeLessThan(1.5);
  });
});
