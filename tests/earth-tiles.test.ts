import { describe, expect, it } from 'vitest';
import { R_EARTH_EQ_KM } from '../src/core/constants';
import { DAILY, dailyViewDay, DAILY_FIRST_DAY, GROUND_FADE_START, AERIAL_FADE_START, GROUND_LEAD, inUnitedStates, NIGHT, USGS, NIGHT_FADE_START, opacityForSize, planImagery, S2_CLOUDLESS, utcDay } from '../src/earth/sources';
import { footprintAngle, levelExact, levelFor, MERCATOR_MAX_LAT, parentTile, tileAt, tileKey, tileLat, tileLon, visibleTiles } from '../src/earth/tiles';
import { cameraAltitudeKm, dragRate, EARTH_MIN_ALTITUDE_KM, engine, minDistanceFor, setFocus, zoomBy } from '../src/engine';
import { sceneCredits } from '../src/capture/credits';

const DEG = Math.PI / 180;

describe('map tile addressing', () => {
  it('puts known places in the standard tiles', () => {
    // Greenwich at level 1 sits on the corner where the four tiles meet.
    expect(tileAt(0, 0, 1)).toEqual({ x: 1, y: 1 });
    // The Rubin Observatory site (30.24 S, 70.75 W) at level 10, by the standard formula.
    const t = tileAt(-70.75 * DEG, -30.24 * DEG, 10);
    expect(Math.floor(t.x)).toBe(310);
    expect(Math.floor(t.y)).toBe(602);
  });
  it('goes from tile to place and back', () => {
    for (const [z, x, y] of [[3, 5, 2], [9, 300, 180], [14, 9000, 6000]]) {
      const back = tileAt(tileLon(x + 0.5, z), tileLat(y + 0.5, z), z);
      expect(back.x).toBeCloseTo(x + 0.5, 6);
      expect(back.y).toBeCloseTo(y + 0.5, 6);
    }
    expect(tileLat(0, 0)).toBeCloseTo(MERCATOR_MAX_LAT, 12);
    expect(MERCATOR_MAX_LAT / DEG).toBeCloseTo(85.0511, 4);
    expect(parentTile({ z: 5, x: 11, y: 6 })).toEqual({ z: 4, x: 5, y: 3 });
    expect(parentTile({ z: 0, x: 0, y: 0 })).toBeNull();
  });
  it('asks for finer tiles as the camera comes down, within the limit', () => {
    const at = (alt: number) => levelFor(alt, 0, 45 * DEG, 900, 22);
    expect(at(40_000)).toBe(3);
    expect(at(800)).toBeGreaterThan(at(40_000));
    expect(at(30)).toBeGreaterThan(at(800));
    expect(levelFor(1, 0, 45 * DEG, 900, 14)).toBe(14);
    // Toward the poles the same tile covers less ground, so a coarser level does.
    expect(levelFor(800, 70 * DEG, 45 * DEG, 900, 22)).toBeLessThan(at(800));
  });
  it('sees to the horizon from far away and only a small patch from close in', () => {
    expect(footprintAngle(36_000, 45 * DEG, 16 / 9)).toBeCloseTo(Math.acos(R_EARTH_EQ_KM / (R_EARTH_EQ_KM + 36_000)), 9);
    expect(footprintAngle(10, 45 * DEG, 16 / 9) * R_EARTH_EQ_KM).toBeLessThan(12);
  });
  it('lists the tiles under the camera, nearest first, never more than the limit', () => {
    const tiles = visibleTiles(-70.75 * DEG, -30.24 * DEG, 30, 45 * DEG, 16 / 9, 13, 40);
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.length).toBeLessThanOrEqual(40);
    const c = tileAt(-70.75 * DEG, -30.24 * DEG, tiles[0].z);
    expect(tileKey(tiles[0])).toBe(`${tiles[0].z}/${Math.floor(c.x)}/${Math.floor(c.y)}`);
    expect(new Set(tiles.map(tileKey)).size).toBe(tiles.length);
    // From far out the level is lowered until the whole visible side fits.
    const far = visibleTiles(0, 0, 100_000, 45 * DEG, 16 / 9, 6, 40);
    expect(far.length).toBeLessThanOrEqual(40);
    expect(far[0].z).toBeLessThan(6);
    // Across the antimeridian and at the pole the columns wrap and stay in range.
    for (const t of [...visibleTiles(179.9 * DEG, 10 * DEG, 3000, 45 * DEG, 16 / 9, 6), ...visibleTiles(0, 89 * DEG, 3000, 45 * DEG, 16 / 9, 5)]) {
      expect(t.x).toBeGreaterThanOrEqual(0); expect(t.x).toBeLessThan(2 ** t.z);
      expect(t.y).toBeGreaterThanOrEqual(0); expect(t.y).toBeLessThan(2 ** t.z);
    }
  });
});

describe('which pictures of Earth to show', () => {
  const today = '2026-12-11';
  it('shows a past day as it was, yesterday for a day still in progress, and nothing for days that have not happened', () => {
    expect(dailyViewDay('2024-07-04', today)).toBe('2024-07-04');
    expect(dailyViewDay(today, today)).toBe('2026-12-10');
    expect(dailyViewDay('2027-01-01', today)).toBeNull();
    expect(dailyViewDay('2010-01-01', today)).toBeNull();
    expect(dailyViewDay(DAILY_FIRST_DAY, DAILY_FIRST_DAY)).toBeNull();
  });
  it('keeps the day’s view at every distance and lays the ground map over it gradually', () => {
    const plan = (level: number) => planImagery(level, '2024-07-04', today, true, true)!;
    // From far away: the day's view at its coarsest level, never nothing.
    expect(plan(-3)).toMatchObject({ daily: { day: '2024-07-04', z: 2 }, ground: null, night: null });
    expect(plan(4.2).daily).toEqual({ day: '2024-07-04', z: 5 });
    expect(plan(13).daily!.z).toBe(9);
    // The ground map starts loading before it shows, then fades in over one level; there is no jump.
    const start = GROUND_FADE_START.overDaily;
    expect(plan(start - GROUND_LEAD - 0.1).ground).toBeNull();
    expect(plan(start - 0.5).ground).toMatchObject({ opacity: 0 });
    expect(plan(start + 0.25).ground!.opacity).toBeCloseTo(0.25, 9);
    expect(plan(start + 1).ground!.opacity).toBe(1);
    expect(plan(30).ground).toEqual({ z: 14, opacity: 1 });
    let last = 0;
    for (let l = 0; l < 20; l += 0.05) { const o = plan(l).ground?.opacity ?? 0; expect(o - last).toBeLessThan(0.06); expect(o).toBeGreaterThanOrEqual(last); last = o; }
  });
  it('uses the ground map over the built-in globe when there is no day to show', () => {
    for (const [day, clouds, steady] of [['2027-06-01', true, true], ['2024-07-04', false, true], ['2024-07-04', true, false]] as const) {
      const p = planImagery(8, day, today, clouds, steady)!;
      expect(p.daily).toBeNull();
      expect(p.ground).toEqual({ z: 8, opacity: 1 });
      expect(planImagery(2, day, today, clouds, steady)).toBeNull();
      expect(planImagery(NIGHT_FADE_START + 0.5, day, today, clouds, steady)).toMatchObject({ night: { opacity: 0.5 }, source: NIGHT.label });
      expect(planImagery(GROUND_FADE_START.overGlobe + 0.5, day, today, clouds, steady)!.ground!.opacity).toBeCloseTo(0.5, 9);
    }
  });
  it('says what is shown, credits the ground map whenever any of it shows, and builds addresses the servers accept', () => {
    expect(planImagery(4, today, today, true, true)!.note).toContain('latest complete day');
    expect(planImagery(4, today, today, true, true)!.credit).toBe(DAILY.credit);
    const mixed = planImagery(GROUND_FADE_START.overDaily + 0.3, today, today, true, true)!;
    expect(mixed.credit).toContain('NASA');
    expect(mixed.credit).toContain('EOxCloudless');
    const close = planImagery(14, today, today, true, true)!;
    expect(close.note).toBe('cloud-free composite, not a single day');
    expect(close.credit).toContain(S2_CLOUDLESS.credit);
    expect(close.credit).toContain('Night lights: NASA');
    expect(DAILY.url({ z: 3, x: 4, y: 3 }, '2026-12-10')).toBe('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/2026-12-10/GoogleMapsCompatible_Level9/3/3/4.jpg');
    expect(S2_CLOUDLESS.url({ z: 10, x: 550, y: 400 }, '')).toBe('https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/10/400/550.jpg');
    expect(utcDay(0)).toBe('2000-01-01');
    expect(utcDay(1e12)).toBeNull();
  });
  it('sharpens the night lights as the camera comes down, to the limit of NASA’s map', () => {
    const night = (level: number) => planImagery(level, '2024-07-04', today, true, true)!.night;
    expect(night(NIGHT_FADE_START - GROUND_LEAD - 0.1)).toBeNull();
    expect(night(NIGHT_FADE_START)).toEqual({ z: 5, opacity: 0 });
    expect(night(NIGHT_FADE_START + 0.4)!.opacity).toBeCloseTo(0.4, 9);
    expect(night(7.2)).toEqual({ z: 8, opacity: 1 });
    expect(night(13)).toEqual({ z: 8, opacity: 1 });
    expect(NIGHT.url({ z: 8, x: 75, y: 97 }, '')).toBe('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/8/97/75.png');
  });
  it('fades the pictures in while Earth is still a small disc', () => {
    expect(opacityForSize(3)).toBe(0);
    expect(opacityForSize(5)).toBe(0);
    expect(opacityForSize(18)).toBe(1);
    expect(opacityForSize(400)).toBe(1);
    expect(opacityForSize(11.5)).toBeCloseTo(0.5, 9);
    // At 45 degrees and 900 pixels that is Earth between about 380,000 and 1.4 million km away: farther than the Moon.
    const px = (km: number) => (R_EARTH_EQ_KM / km) * (900 / (2 * Math.tan((45 * DEG) / 2)));
    expect(opacityForSize(px(300_000))).toBe(1);
    expect(opacityForSize(px(1_500_000))).toBe(0);
  });
  it('counts detail levels continuously: one more each time the height halves', () => {
    expect(levelExact(400, 0, 45 * DEG, 900) - levelExact(800, 0, 45 * DEG, 900)).toBeCloseTo(1, 9);
    expect(levelFor(800, 0, 45 * DEG, 900, 22)).toBe(Math.ceil(levelExact(800, 0, 45 * DEG, 900)));
  });
  it('credits the pictures on exports', () => {
    const base = { tier: 1, level: 1, layers: {}, survey: 'dss' as const, surveyShown: false, images: [] };
    expect(sceneCredits({ ...base, earthCredit: S2_CLOUDLESS.credit }).some((l) => l.includes('EOxCloudless') && l.includes('Copernicus Sentinel data 2016'))).toBe(true);
    expect(sceneCredits({ ...base, earthCredit: null }).some((l) => l.includes('close-up'))).toBe(false);
  });
});

describe('zooming down to the ground', () => {
  it('lets the camera come within a few km of Earth and slows the drag to match the ground', () => {
    setFocus('earth');
    engine.view.heightPx = 900; engine.view.fovRad = 45 * DEG;
    expect(minDistanceFor('earth')).toBe(R_EARTH_EQ_KM + EARTH_MIN_ALTITUDE_KM);
    engine.cam.dist = engine.cam.targetDist = R_EARTH_EQ_KM + 1000;
    zoomBy(0.5);
    expect(engine.cam.targetDist).toBeCloseTo(R_EARTH_EQ_KM + 500, 6);
    for (let i = 0; i < 40; i++) zoomBy(0.5);
    expect(engine.cam.targetDist).toBe(R_EARTH_EQ_KM + EARTH_MIN_ALTITUDE_KM);
    engine.cam.dist = R_EARTH_EQ_KM + 100;
    expect(cameraAltitudeKm()).toBeCloseTo(100, 6);
    // One pixel of drag moves the ground by about one pixel: 100 km up, a pixel is about 92 m.
    expect(dragRate() * R_EARTH_EQ_KM).toBeGreaterThan(0.08);
    expect(dragRate() * R_EARTH_EQ_KM).toBeLessThan(0.15);
    engine.cam.dist = 60_000;
    expect(dragRate()).toBe(0.005);
    engine.cam.dist = engine.cam.targetDist = 40_000;
  });

  it('adds aerial pictures over the ground map close in, inside the United States only', () => {
    const rad = Math.PI / 180;
    expect(inUnitedStates(31.96 * rad, -111.6 * rad)).toBe(true);   // Kitt Peak
    expect(inUnitedStates(19.82 * rad, -155.47 * rad)).toBe(true);  // Mauna Kea
    expect(inUnitedStates(-30.24 * rad, -70.75 * rad)).toBe(false); // Rubin, Chile
    expect(inUnitedStates(48.86 * rad, 2.35 * rad)).toBe(false);
    const at = (level: number, us: boolean) => planImagery(level, '2024-07-04', '2026-12-11', true, true, us)!;
    expect(at(15, false).aerial).toBeNull();
    expect(at(AERIAL_FADE_START - GROUND_LEAD - 0.1, true).aerial).toBeNull();
    expect(at(AERIAL_FADE_START + 0.25, true).aerial).toEqual({ z: 14, opacity: 0.25 });
    expect(at(18, true).aerial).toEqual({ z: USGS.maxZ, opacity: 1 });
    expect(at(18, true).credit).toContain('U.S. Geological Survey');
    expect(at(18, false).credit).not.toContain('U.S. Geological Survey');
    expect(USGS.url({ z: 15, x: 6226, y: 13233 }, '')).toBe('https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/15/13233/6226');
  });
});
