import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { raDecToVec } from '../src/core/frames';
import { ARCSEC, DEG, type Vec3 } from '../src/core/vec';
import { toSkyImage, type Exposure, type ManifestImage } from '../src/images/catalog';
import { clipFor, overlapping, overlaps, type Comparison } from '../src/images/compare';
import { footprintArea, footprintOnSky, footprintRadius, INSTRUMENT_BY_KEY, INSTRUMENTS, MOON_DIAMETER_ARCSEC, polygonArea, rolled } from '../src/telescopes/footprints';

const dir = join(__dirname, '..', 'public', 'data', 'images');
const images = (JSON.parse(readFileSync(join(dir, 'images.json'), 'utf8')) as { images: ManifestImage[] }).images.map(toSkyImage);
const byId = (id: string) => images.find((i) => i.id === id)!;

describe('instrument footprints', () => {
  it("each footprint's area matches the published field of view within its stated tolerance", () => {
    for (const i of INSTRUMENTS) {
      const rel = Math.abs(footprintArea(i) / i.published.areaArcsec2 - 1);
      expect(rel, `${i.key}: ${footprintArea(i).toFixed(0)} vs ${i.published.areaArcsec2.toFixed(0)} sq arcsec`).toBeLessThan(i.tolerance.fraction);
    }
  });

  it('detector counts are the published ones', () => {
    const n = (k: string) => INSTRUMENT_BY_KEY.get(k)!.polygons.length;
    expect([n('wfi'), n('acs'), n('uvis'), n('ir'), n('nircam'), n('miri')]).toEqual([18, 2, 2, 1, 8, 1]);
  });

  it("Roman's field dwarfs the others: about 100 times Hubble's ACS and 200 times one infrared WFC3 frame", () => {
    const a = (k: string) => footprintArea(INSTRUMENT_BY_KEY.get(k)!);
    expect(a('wfi') / a('acs')).toBeGreaterThan(80);
    expect(a('wfi') / a('acs')).toBeLessThan(100);
    expect(a('wfi') / a('ir')).toBeGreaterThan(190);
    // And it is wider than the full Moon, which every other camera here fits well inside.
    expect(footprintRadius(INSTRUMENT_BY_KEY.get('wfi')!) * 2).toBeGreaterThan(MOON_DIAMETER_ARCSEC);
    for (const k of ['acs', 'uvis', 'ir', 'nircam', 'miri']) expect(footprintRadius(INSTRUMENT_BY_KEY.get(k)!) * 2).toBeLessThan(MOON_DIAMETER_ARCSEC / 4);
  });

  it('detectors of one camera do not overlap', () => {
    const inside = (p: [number, number], poly: [number, number][]) => {
      let odd = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
        if ((poly[i][1] > p[1]) !== (poly[j][1] > p[1]) && p[0] < ((poly[j][0] - poly[i][0]) * (p[1] - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) odd = !odd;
      return odd;
    };
    for (const i of INSTRUMENTS)
      i.polygons.forEach((p, a) => {
        const c: [number, number] = [p.reduce((t, v) => t + v[0], 0) / p.length, p.reduce((t, v) => t + v[1], 0) / p.length];
        i.polygons.forEach((q, b) => { if (a !== b) expect(inside(c, q), `${i.key} ${a} in ${b}`).toBe(false); });
      });
  });

  it('a roll turns the layout without changing its area, north toward east', () => {
    const p = INSTRUMENT_BY_KEY.get('acs')!.polygons[0];
    expect(polygonArea(rolled(p, 37))).toBeCloseTo(polygonArea(p), 6);
    const [e, n] = rolled([[0, 1]], 90)[0];
    expect(e).toBeCloseTo(1, 12);
    expect(n).toBeCloseTo(0, 12);
  });

  it('on the sky, the footprint has the same angular size as in the layout', () => {
    const c = raDecToVec(83.8 * DEG, -5.4 * DEG);
    const wfi = INSTRUMENT_BY_KEY.get('wfi')!;
    const sky = footprintOnSky(wfi, c);
    const far = Math.max(...sky.flat().map((v) => Math.acos(v[0] * c[0] + v[1] * c[1] + v[2] * c[2])));
    expect(far / ARCSEC / footprintRadius(wfi)).toBeCloseTo(1, 3);
  });

  /**
   * Independent check of the whole chain (aperture file, frame conversion, handedness, scale): the
   * archive publishes where each of Roman's detectors fell on the sky for every exposure. A turn and a
   * shift (no stretch, no mirror) must lay this layout onto those outlines.
   */
  it("Roman's layout fits the detector outlines the archive gives for a real exposure", () => {
    const ex = (JSON.parse(readFileSync(join(dir, 'exposures', 'orion-nebula.json'), 'utf8')) as { exposures: Exposure[] }).exposures
      .find((e) => Object.keys(e.detectors).length === 18)!;
    const wfi = INSTRUMENT_BY_KEY.get('wfi')!;
    const center = (p: [number, number][]): [number, number] => [p.reduce((t, v) => t + v[0], 0) / p.length, p.reduce((t, v) => t + v[1], 0) / p.length];
    // Archive detector centers as tangent-plane offsets (arcsec) about their common middle.
    const vecs: Vec3[] = [];
    for (let d = 1; d <= 18; d++) {
      const poly = ex.detectors[String(d).padStart(2, '0')];
      const vs: Vec3[] = [];
      for (let i = 0; i + 1 < poly.length; i += 2) vs.push(raDecToVec(poly[i] * DEG, poly[i + 1] * DEG));
      const m: Vec3 = [0, 1, 2].map((k) => vs.reduce((t, v) => t + v[k], 0)) as Vec3;
      const l = Math.hypot(...m);
      vecs.push([m[0] / l, m[1] / l, m[2] / l]);
    }
    const mid = [0, 1, 2].map((k) => vecs.reduce((t, v) => t + v[k], 0)) as Vec3;
    const ml = Math.hypot(...mid);
    const r: Vec3 = [mid[0] / ml, mid[1] / ml, mid[2] / ml];
    const ra = Math.atan2(r[1], r[0]), dec = Math.asin(r[2]);
    const east: Vec3 = [-Math.sin(ra), Math.cos(ra), 0], north: Vec3 = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)];
    const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const sky = vecs.map((v): [number, number] => [dot(v, east) / dot(v, r) / ARCSEC, dot(v, north) / dot(v, r) / ARCSEC]);

    const fit = (mirror: boolean) => {
      const lay = wfi.polygons.map(center).map(([e, n]): [number, number] => [mirror ? -e : e, n]);
      const mean = (p: [number, number][]) => center(p);
      const [ls, ss] = [mean(lay), mean(sky)];
      let sxx = 0, sxy = 0;
      lay.forEach((p, i) => {
        const a = [p[0] - ls[0], p[1] - ls[1]], b = [sky[i][0] - ss[0], sky[i][1] - ss[1]];
        sxx += a[0] * b[0] + a[1] * b[1]; sxy += a[0] * b[1] - a[1] * b[0];
      });
      const th = Math.atan2(sxy, sxx), c = Math.cos(th), s = Math.sin(th);
      let sum = 0;
      lay.forEach((p, i) => {
        const a = [p[0] - ls[0], p[1] - ls[1]];
        sum += (a[0] * c - a[1] * s - (sky[i][0] - ss[0])) ** 2 + (a[0] * s + a[1] * c - (sky[i][1] - ss[1])) ** 2;
      });
      return Math.sqrt(sum / lay.length);
    };
    const asIs = fit(false), mirrored = fit(true);
    expect(asIs, `rms ${asIs.toFixed(2)} arcsec (mirrored ${mirrored.toFixed(1)})`).toBeLessThan(5);
    expect(mirrored).toBeGreaterThan(asIs * 10);
  });
});

describe('comparing two images', () => {
  it('finds the pairs that share sky, both ways round', () => {
    const pairs: [string, string][] = [['orion-nebula', 'hubble-orion'], ['hubble-pillars', 'jwst-pillars'], ['hubble-crab', 'jwst-crab'], ['hubble-tarantula', 'jwst-tarantula'], ['galactic-center', 'jwst-sagittarius-c'], ['carina-nebula-complex', 'jwst-cosmic-cliffs']];
    for (const [a, b] of pairs) {
      expect(overlaps(byId(a), byId(b)), `${a} / ${b}`).toBe(true);
      expect(overlaps(byId(b), byId(a)), `${b} / ${a}`).toBe(true);
    }
  });

  it('does not pair images of different places, an image with itself, or the unmapped marker', () => {
    expect(overlaps(byId('orion-nebula'), byId('orion-nebula'))).toBe(false);
    expect(overlaps(byId('orion-nebula'), byId('hubble-horsehead'))).toBe(false);
    expect(overlaps(byId('hubble-udf'), byId('fornax-a'))).toBe(false);
    expect(overlapping(byId('hubble-udf'), images)).toEqual([]);
    expect(overlapping(byId('beta-carinae'), images)).toEqual([]);
  });

  it('lists what an image can be compared with', () => {
    expect(overlapping(byId('jwst-tarantula'), images).map((i) => i.id).sort()).toEqual(['chandra-tarantula', 'hubble-tarantula']);
    // The same object in X-ray, visible and infrared light.
    expect(overlapping(byId('chandra-crab'), images).map((i) => i.id).sort()).toEqual(['hubble-crab', 'jwst-crab', 'spitzer-crab']);
    // Pairs that came with the December 2026 catalog growth: the same object from two or three telescopes.
    expect(overlapping(byId('chandra-centaurus-a'), images).map((i) => i.id).sort()).toEqual(['hubble-centaurus-a', 'jwst-centaurus-a']);
    expect(overlapping(byId('jwst-ngc-602'), images).map((i) => i.id).sort()).toEqual(['hubble-ngc-602']);
    expect(overlapping(byId('jwst-red-spider'), images).map((i) => i.id).sort()).toEqual(['hubble-red-spider']);
    expect(overlapping(byId('jwst-pillars-miri'), images).map((i) => i.id).sort()).toEqual(['hubble-pillars', 'jwst-pillars', 'spitzer-eagle']);
    expect(overlapping(byId('spitzer-helix'), images).map((i) => i.id).sort()).toEqual(['hubble-helix', 'jwst-helix']);
    expect(overlapping(byId('euclid-horsehead'), images).map((i) => i.id).sort()).toEqual(['hubble-horsehead', 'jwst-horsehead']);
    // Roman's Large Magellanic Cloud frame stops short of the Tarantula Nebula.
    expect(overlaps(byId('large-magellanic-cloud'), byId('jwst-tarantula'))).toBe(false);
  });

  it('puts one picture on each side of the divider and hides every other image', () => {
    const c: Comparison = { a: 'hubble-pillars', b: 'jwst-pillars', split: 0.25, show: 'split', blink: false };
    expect(clipFor('hubble-pillars', c, 2000)).toEqual({ visible: true, edgePx: 500, side: 1 });
    expect(clipFor('jwst-pillars', c, 2000)).toEqual({ visible: true, edgePx: 500, side: -1 });
    expect(clipFor('orion-nebula', c, 2000).visible).toBe(false);
    expect(clipFor('orion-nebula', null, 2000)).toEqual({ visible: true, edgePx: 0, side: 0 });
  });

  it('shows one picture whole when asked for it alone', () => {
    const c: Comparison = { a: 'hubble-pillars', b: 'jwst-pillars', split: 0.5, show: 'b', blink: true };
    expect(clipFor('hubble-pillars', c, 2000)).toEqual({ visible: false, edgePx: 0, side: 0 });
    expect(clipFor('jwst-pillars', c, 2000)).toEqual({ visible: true, edgePx: 0, side: 0 });
  });
});
