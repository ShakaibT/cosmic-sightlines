import { describe, expect, it } from 'vitest';
import { decodeTerrarium, mercatorXY, RELIEF_MIN_Z, reliefSource, sampleHeight, TERRAIN_MAX_Z, terrainUrl, terrariumMetres } from '../src/earth/terrain';
import { tileAt, tileLat, tileLon } from '../src/earth/tiles';
import { canTilt, engine, MAX_TILT_RAD, setTilt, tiltAllowed, EARTH_TILT_ALTITUDE_KM } from '../src/engine';

describe('terrain heights', () => {
  it('reads a height from a pixel the way the tile set defines it', () => {
    expect(terrariumMetres(128, 0, 0)).toBe(0);
    expect(terrariumMetres(138, 87, 128)).toBeCloseTo(2647.5, 9); // about Rubin's height
    expect(terrariumMetres(127, 255, 0)).toBe(-1);
  });
  it('draws the sea floor and land below sea level at sea level', () => {
    expect([...decodeTerrarium([128, 10, 0, 255, 126, 0, 0, 255, 162, 144, 0, 255])]).toEqual([10, 0, 8848]);
  });
  it('picks a height tile two levels coarser than the picture, never finer than the set goes', () => {
    expect(reliefSource({ z: RELIEF_MIN_Z - 1, x: 0, y: 0 })).toBeNull();
    expect(reliefSource({ z: 11, x: 1243, y: 1205 })).toEqual({ tile: { z: 9, x: 310, y: 301 }, u0: 0.75, v0: 0.25, span: 0.25 });
    const deep = reliefSource({ z: 16, x: 39790, y: 38570 })!;
    expect(deep.tile.z).toBe(TERRAIN_MAX_Z);
    expect(deep.span).toBe(1 / 16);
    expect(deep.tile).toEqual({ z: 12, x: 39790 >> 4, y: 38570 >> 4 });
    expect(terrainUrl(deep.tile)).toBe(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/${39790 >> 4}/${38570 >> 4}.png`);
  });
  it('smooths between pixels and holds the edge value beyond the last pixel centre', () => {
    const m = new Float32Array([0, 100, 200, 300]); // 2 x 2
    expect(sampleHeight(m, 0.25, 0.25, 2)).toBe(0);
    expect(sampleHeight(m, 0.5, 0.25, 2)).toBe(50);
    expect(sampleHeight(m, 0.5, 0.5, 2)).toBe(150);
    expect(sampleHeight(m, 0, 0, 2)).toBe(0);
    expect(sampleHeight(m, 1, 1, 2)).toBe(300);
  });
  it('places a longitude and latitude within the same tile the picture tiles use', () => {
    const lon = -70.7494 * Math.PI / 180, lat = -30.2446 * Math.PI / 180, { x, y } = mercatorXY(lon, lat, 12), t = tileAt(lon, lat, 12);
    expect(x).toBeCloseTo(t.x, 9);
    expect(y).toBeCloseTo(t.y, 9);
    expect(tileLon(x, 12)).toBeCloseTo(lon, 12);
    expect(tileLat(y, 12)).toBeCloseTo(lat, 12);
  });
});

describe('leaning the camera over Earth', () => {
  it('allows the full lean low down and none high up', () => {
    expect(tiltAllowed(100)).toBe(1);
    expect(tiltAllowed(EARTH_TILT_ALTITUDE_KM)).toBe(1);
    expect(tiltAllowed(EARTH_TILT_ALTITUDE_KM * 1.5)).toBeCloseTo(0.5, 9);
    expect(tiltAllowed(EARTH_TILT_ALTITUDE_KM * 2)).toBe(0);
    expect(tiltAllowed(1e6)).toBe(0);
  });
  it('keeps the lean between straight down and just short of the horizon', () => {
    const was = { ...engine.cam };
    setTilt(-1); expect(engine.cam.targetTilt).toBe(0);
    setTilt(4, 1.2); expect(engine.cam.targetTilt).toBe(MAX_TILT_RAD); expect(MAX_TILT_RAD).toBe(Math.PI); expect(engine.cam.heading).toBe(1.2);
    engine.cam.focus = 'earth'; engine.cam.mode = 'orbit'; engine.cam.dist = 6378.137 + 500; expect(canTilt()).toBe(true);
    engine.cam.dist = 6378.137 + 50_000; expect(canTilt()).toBe(false);
    engine.cam.focus = 'moon'; engine.cam.dist = 2000; expect(canTilt()).toBe(false);
    Object.assign(engine.cam, was);
  });
});
