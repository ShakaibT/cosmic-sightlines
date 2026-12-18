import * as Astronomy from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { icrsToEarthFixed, raDecToVec } from '../src/core/frames';
import { dateToTt, ttToUt } from '../src/core/time';
import { DEG, type Vec3 } from '../src/core/vec';
import { SolarSystem } from '../src/ephem/system';
import { altAz, compassPoint, daylight, deviceLook, findCities, fromAltAz, horizonFrame, parseCoordinates, screenUp } from '../src/sky/horizon';

const frameAt = (iso: string, latDeg: number, lonDeg: number) => {
  const tt = dateToTt(new Date(iso));
  return { tt, frame: horizonFrame(latDeg * DEG, lonDeg * DEG, icrsToEarthFixed(tt, ttToUt(tt)).matrix) };
};
const apart = (a: { alt: number; az: number }, altDeg: number, azDeg: number): number => {
  const v = (alt: number, az: number): Vec3 => [Math.cos(alt) * Math.cos(az), Math.cos(alt) * Math.sin(az), Math.sin(alt)];
  const p = v(a.alt, a.az), q = v(altDeg * DEG, azDeg * DEG);
  return Math.acos(Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])) / DEG;
};

describe('the sky from a place on the ground', () => {
  // JPL Horizons observer tables (airless apparent azimuth and elevation, quantity 4), fetched 2026-12-11.
  const places = { rubin: [-30.244633, -70.749417, 2.647, '2026-12-12T03:00:00Z'], london: [51.5074, -0.1278, 0.011, '2027-03-01T21:00:00Z'] } as const;
  const horizons: [keyof typeof places, string, number, number][] = [
    ['rubin', 'moon', 234.327086, -11.395172], ['london', 'moon', 47.977973, -59.914268],
    ['rubin', 'sun', 206.288630, -31.872999], ['london', 'sun', 300.587229, -30.835379],
    ['rubin', 'jupiter', 80.593957, -10.432803], ['london', 'jupiter', 137.423954, 47.979013],
  ];
  it('puts the Moon, the Sun and Jupiter where JPL Horizons does, seen from the ground', () => {
    for (const [where, body, az, alt] of horizons) {
      const [lat, lon, h, iso] = places[where], { tt, frame } = frameAt(iso, lat, lon);
      const sys = new SolarSystem();
      sys.update(tt);
      // From the observer's own spot on the surface, not Earth's center: the Moon shifts by up to a degree.
      const up = frame.up;
      const earth = sys.graph.relative(body, 'earth');
      const r = 6378.137 + h; // near enough for a direction: the flattening moves the spot by under 22 km
      const seen: Vec3 = [earth[0] - up[0] * r, earth[1] - up[1] * r, earth[2] - up[2] * r];
      // The Moon is the hard case: 0.1 degree allows for the simplified surface point and Earth orientation.
      expect(apart(altAz(seen, frame), alt, az), `${body} from ${where}`).toBeLessThan(body === 'moon' ? 0.1 : 0.03);
    }
  });
  it('puts bright stars where the astronomy library does', () => {
    const stars: [string, number, number][] = [['Sirius', 6.752477, -16.716116], ['Vega', 18.615649, 38.783689], ['Canopus', 6.399197, -52.695661], ['Arcturus', 14.261020, 19.182409]];
    for (const [iso, lat, lon] of [['2026-12-12T03:00:00Z', -30.244633, -70.749417], ['2027-03-01T21:00:00Z', 51.5074, -0.1278], ['2030-07-15T10:30:00Z', 35.68, 139.69]] as const) {
      const { frame } = frameAt(iso, lat, lon), date = new Date(iso), observer = new Astronomy.Observer(lat, lon, 0);
      for (const [name, raHours, decDeg] of stars) {
        Astronomy.DefineStar(Astronomy.Body.Star1, raHours, decDeg, 1000);
        const eq = Astronomy.Equator(Astronomy.Body.Star1, date, observer, true, false);
        const hor = Astronomy.Horizon(date, observer, eq.ra, eq.dec);
        expect(apart(altAz(raDecToVec(raHours * 15 * DEG, decDeg * DEG), frame), hor.altitude, hor.azimuth), `${name} ${iso}`).toBeLessThan(0.02);
      }
    }
  });
  it('turns heights and bearings into directions and back, with a level horizon', () => {
    const { frame } = frameAt('2026-12-12T03:00:00Z', 48.86, 2.35);
    for (const [alt, az] of [[0, 0], [0.4, 1.3], [1.2, 4.9], [-0.3, 3.1]]) {
      const d = fromAltAz(alt, az, frame), back = altAz(d, frame), up = screenUp(alt, az, frame);
      expect(back.alt).toBeCloseTo(alt, 12);
      expect(Math.cos(back.az - az)).toBeCloseTo(1, 12);
      expect(d[0] * up[0] + d[1] * up[1] + d[2] * up[2]).toBeCloseTo(0, 12);
      // Level horizon: screen-up has no sideways part.
      const side: Vec3 = [frame.north[0] * -Math.sin(az) + frame.east[0] * Math.cos(az), frame.north[1] * -Math.sin(az) + frame.east[1] * Math.cos(az), frame.north[2] * -Math.sin(az) + frame.east[2] * Math.cos(az)];
      expect(up[0] * side[0] + up[1] * side[1] + up[2] * side[2]).toBeCloseTo(0, 12);
    }
    expect(altAz(frame.up, frame).alt).toBeCloseTo(Math.PI / 2, 9);
    expect(altAz(frame.east, frame).az).toBeCloseTo(Math.PI / 2, 12);
  });
  it('has the pole star at the height of the latitude, due north', () => {
    const { frame } = frameAt('2026-12-12T03:00:00Z', 51.5074, -0.1278);
    const polaris = altAz(raDecToVec(37.9546 * DEG, 89.2641 * DEG), frame);
    expect(Math.abs(polaris.alt / DEG - 51.5074)).toBeLessThan(0.8);
    expect(Math.min(polaris.az, 2 * Math.PI - polaris.az) / DEG).toBeLessThan(1.3);
  });
  it('names compass points and says what the Sun’s height means', () => {
    expect([0, 90, 180, 270, 359, 202.5].map((d) => compassPoint(d * DEG))).toEqual(['N', 'E', 'S', 'W', 'N', 'SSW']);
    expect(daylight(20)).toMatch(/Sun is up/);
    expect(daylight(-3)).toMatch(/Twilight/);
    expect(daylight(-12)).toMatch(/Dusk or dawn/);
    expect(daylight(-40)).toMatch(/Night/);
  });
});

describe('choosing a place', () => {
  it('reads coordinates typed in the usual ways', () => {
    expect(parseCoordinates('51.5, -0.13')).toEqual({ lat: 51.5, lon: -0.13 });
    expect(parseCoordinates('30.2446 S 70.7494 W')).toEqual({ lat: -30.2446, lon: -70.7494 });
    expect(parseCoordinates('70.7494W, 30.2446S')).toEqual({ lat: -30.2446, lon: -70.7494 });
    const dms = parseCoordinates('30°14\'40"S 70°44\'58"W')!;
    expect(dms.lat).toBeCloseTo(-30.24444, 4);
    expect(dms.lon).toBeCloseTo(-70.74944, 4);
  });
  it('refuses what is not a pair of coordinates in range', () => {
    for (const t of ['', 'Paris', '95, 10', '10, 190', '12', '1 2 3', '10 E 20 E', 'lat 5 lon 6']) expect(parseCoordinates(t), t).toBeNull();
  });
  it('finds cities by name from the list kept in the app, largest first, ignoring accents', () => {
    expect(findCities('toky')[0]).toMatchObject({ name: 'Tokyo', country: 'Japan' });
    expect(findCities('sao pau')[0].name).toBe('São Paulo');
    const london = findCities('London')[0];
    expect(london.country).toBe('United Kingdom');
    expect(london.lat).toBeCloseTo(51.5, 0);
    expect(findCities('x')).toEqual([]);
    expect(findCities('zzzzqq')).toEqual([]);
    expect(findCities('san', 4)).toHaveLength(4);
  });
});

describe('pointing a phone at the sky', () => {
  const deg = (v: { alt: number; az: number }) => [Math.round(v.alt / DEG) + 0, (Math.round(v.az / DEG) % 360) + 0];
  it('reads where the back of the phone points', () => {
    expect(deg(deviceLook(0, 0, 0))[0]).toBe(-90);          // flat on a table, screen up: its back faces the ground
    expect(deg(deviceLook(0, 90, 0))).toEqual([0, 0]);      // held upright, top to the sky, facing north
    expect(deg(deviceLook(90, 90, 0))).toEqual([0, 270]);   // turned a quarter turn counterclockwise: west
    expect(deg(deviceLook(270, 90, 0))).toEqual([0, 90]);   // east
    expect(deg(deviceLook(0, 135, 0))).toEqual([45, 0]);    // tipped back to look half way up, north
    expect(deg(deviceLook(0, 180, 0))[0]).toBe(90);         // screen down overhead: straight up
  });
});
