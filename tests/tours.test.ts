import { describe, expect, it } from 'vitest';
import { LY_KM, PC_KM } from '../src/core/constants';
import { lightYears } from '../src/tours';
import { formatDec, formatRa, niceAngle } from '../src/images/format';
import { tileUrl } from '../src/images/wcs';
import { CAVEATS, CREDITS, SHORTCUTS } from '../src/ui/credits';

describe('tour and credit text', () => {
  it('rounds light-year distances the way a person would say them', () => {
    expect(lightYears(414 * PC_KM)).toBe('1,400 light-years');
    expect(lightYears(8275 * PC_KM)).toBe('27,000 light-years');
    expect(lightYears(20.9e6 * PC_KM)).toBe('68 million light-years');
    expect(lightYears(46e9 * LY_KM)).toBe('46 billion light-years');
  });
  it('gives every credit a source and a licence, and every caveat a note', () => {
    for (const c of CREDITS) { expect(c.source.length).toBeGreaterThan(5); expect(c.licence.length).toBeGreaterThan(2); }
    for (const c of CAVEATS) expect(c.note.length).toBeGreaterThan(20);
    expect(new Set(CREDITS.map((c) => c.what)).size).toBe(CREDITS.length);
    expect(new Set(SHORTCUTS.map((s) => s[0])).size).toBe(SHORTCUTS.length);
  });
  it('formats sky coordinates and picks round scale-bar angles', () => {
    const DEG = Math.PI / 180;
    expect(formatRa(83.8221 * DEG)).toBe('05h 35m 17.3s');
    expect(formatDec(-5.3911 * DEG)).toBe('−05° 23′ 27″');
    expect(niceAngle(75)).toEqual({ arcsec: 60, label: '1′' });
    expect(niceAngle(0.3)).toEqual({ arcsec: 0.2, label: '0.2″' });
  });
  it('sends coarse tile levels to the local mirror and fine ones to the proxy', () => {
    const t = { stsciId: 'STScI-X', format: 'jpg', mirroredMaxLevel: 13 };
    expect(tileUrl('orion', t, 13, 2, 3)).toBe('/tiles/orion/13/2_3.jpg');
    expect(tileUrl('orion', t, 14, 2, 3)).toBe('/stsci-tiles/STScI-X/manifest_files/14/2_3.jpg');
    expect(tileUrl('orion', { ...t, mirroredMaxLevel: null }, 0, 0, 0)).toContain('/stsci-tiles/');
  });
});

import { cacheKey, imageType, upstreamFor } from '../functions/stsci-tiles/[[path]]';
import { tileUrl as tileUrlFor } from '../src/images/wcs';

describe('public release', () => {
  const t = { stsciId: 'STScI-01M8PTVR3M16AVNEX6S6D1HV45', format: 'jpg', mirroredMaxLevel: 13 };
  it('sends every tile through the tile route in a hosted build', () => {
    expect(tileUrlFor('orion', t, 9, 1, 2, true)).toBe('/stsci-tiles/STScI-01M8PTVR3M16AVNEX6S6D1HV45/manifest_files/9/1_2.jpg');
    expect(tileUrlFor('orion', t, 9, 1, 2, false)).toBe('/tiles/orion/9/1_2.jpg');
  });
  it('forwards only STScI tile addresses', () => {
    expect(upstreamFor(['STScI-01M8PTVR3M16AVNEX6S6D1HV45', 'manifest_files', '14', '10_3.jpg'])).toBe('https://stsci-opo.org/STScI-01M8PTVR3M16AVNEX6S6D1HV45/manifest_files/14/10_3.jpg');
    for (const bad of [['..', 'etc', 'passwd'], ['STScI-01M8PTVR3M16AVNEX6S6D1HV45', 'manifest.dzi'], ['evil.example', 'manifest_files', '1', '0_0.jpg'], ['STScI-01M8PTVR3M16AVNEX6S6D1HV45', 'manifest_files', '1', '0_0.jpg?x=1'], undefined])
      expect(upstreamFor(bad as string[] | undefined)).toBeNull();
  });
  it('caches a tile under its bare address and passes on only pictures', () => {
    expect(cacheKey('https://site.example/stsci-tiles/STScI-X/manifest_files/9/1_2.jpg?bust=123#x')).toBe('https://site.example/stsci-tiles/STScI-X/manifest_files/9/1_2.jpg');
    expect(imageType('image/jpeg', 'a.jpg')).toBe('image/jpeg');
    expect(imageType('IMAGE/PNG; charset=binary', 'a.png')).toBe('image/png');
    expect(imageType(null, 'a.png')).toBe('image/png');
    expect(imageType('application/octet-stream', 'a.jpg')).toBe('image/jpeg');
    for (const bad of ['text/html', 'application/xml', 'image/svg+xml', 'application/javascript']) expect(imageType(bad, 'a.jpg')).toBeNull();
  });
});
