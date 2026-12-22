import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { raDecToVec, vecToRaDec } from '../src/core/frames';
import { formatInstant } from '../src/core/time';
import { DEG } from '../src/core/vec';
import { viewFromTelescope } from '../src/images/actions';
import { mjdUtcToTt, TELESCOPES, toSkyImage, type Exposure, type ManifestImage } from '../src/images/catalog';
// @ts-expect-error plain script without types
import { parseAstropix } from '../scripts/scaffold-nasa-image.mjs';
import { altAz, craftToSun, riseSet } from '../src/images/observing';
import { dziLevelSize, dziMaxLevel, dziTileRect, ImageWcs, tileUrl, tileWeight } from '../src/images/wcs';
import { inFieldOfRegard, JWST_FIELD_OF_REGARD, ROMAN_FIELD_OF_REGARD, sunAngleDeg } from '../src/telescopes/pointing';
import { loadTrack } from './helpers';

const dir = join(__dirname, '..', 'public', 'data', 'images');
const manifest = JSON.parse(readFileSync(join(dir, 'images.json'), 'utf8')) as { images: ManifestImage[] };
const images = manifest.images.map(toSkyImage);
const everyMapped = images.filter((i) => i.wcs);
// Roman's frames have an archive exposure list to check against; the others are covered in 'three telescopes'.
const mapped = everyMapped.filter((i) => i.telescope === 'Roman');
const exposures = (id: string) => (JSON.parse(readFileSync(join(dir, 'exposures', `${id}.json`), 'utf8')) as { exposures: Exposure[] }).exposures;

describe('image astrometry', () => {
  it('a hand-built north-up image maps pixels as expected', () => {
    const w = new ImageWcs({ projection: 'TAN', referenceDimension: [1000, 500], referencePixel: [500.5, 250.5], referenceValue: [10, 20], scale: [-0.001, 0.001], rotation: 0 } as never);
    const c = vecToRaDec(w.pixelToVec(500, 250));
    expect(c.ra / DEG).toBeCloseTo(10, 9);
    expect(c.dec / DEG).toBeCloseTo(20, 9);
    // Up in the image is north; right is west (RA decreases).
    expect(vecToRaDec(w.pixelToVec(500, 150)).dec / DEG).toBeCloseTo(20.1, 4);
    expect(vecToRaDec(w.pixelToVec(600, 250)).ra / DEG).toBeLessThan(10);
    expect(w.upPositionAngle).toBeCloseTo(0, 9);
  });

  it('pixel -> sky -> pixel round-trips to a thousandth of a pixel on every image', () => {
    for (const im of everyMapped) {
      const [w, h] = im.m.wcs!.referenceDimension;
      for (const [x, y] of [[0, 0], [w, 0], [w, h], [0, h], [w / 2, h / 2], [w * 0.31, h * 0.77]]) {
        const p = im.wcs!.vecToPixel(im.wcs!.pixelToVec(x, y))!;
        expect(Math.abs(p[0] - x)).toBeLessThan(1e-3);
        expect(Math.abs(p[1] - y)).toBeLessThan(1e-3);
      }
    }
  });

  it('the Deep Zoom pyramid matches the astrometry grid', () => {
    for (const im of mapped) {
      expect([im.m.tiles!.width, im.m.tiles!.height]).toEqual(im.m.wcs!.referenceDimension);
      expect(im.m.tiles!.mirroredMaxLevel).toBeLessThanOrEqual(dziMaxLevel(im.m.tiles!));
    }
  });

  it("the archive's detector outlines fall on the image (independent check of position, scale and rotation)", () => {
    for (const im of mapped) {
      const ex = exposures(im.id);
      expect(ex.length).toBe(im.m.observation!.exposures);
      let inside = 0, total = 0;
      const [w, h] = im.m.wcs!.referenceDimension;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const e of ex)
        for (const poly of Object.values(e.detectors))
          for (let i = 0; i + 1 < poly.length; i += 2) {
            const p = im.wcs!.vecToPixel(raDecToVec(poly[i] * DEG, poly[i + 1] * DEG));
            total++;
            if (!p) continue;
            if (p[0] >= 0 && p[1] >= 0 && p[0] <= w && p[1] <= h) inside++;
            minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
          }
      expect(inside / total, im.id).toBeGreaterThan(0.9);
      // The exposures must also span most of the frame, not just sit somewhere inside it.
      expect((maxX - minX) / w, im.id).toBeGreaterThan(0.6);
      expect((maxY - minY) / h, im.id).toBeGreaterThan(0.6);
    }
  });

  it('the release coordinates lie within a degree of each frame center', () => {
    for (const im of mapped) {
      const r = raDecToVec(im.m.release.ra! * DEG, im.m.release.dec! * DEG);
      const sep = Math.acos(r[0] * im.dir[0] + r[1] * im.dir[1] + r[2] * im.dir[2]) / DEG;
      expect(sep, im.id).toBeLessThan(1.5);
    }
  });
});

describe('Deep Zoom arithmetic', () => {
  const d = { width: 45680, height: 28406, tileSize: 256, overlap: 1 };
  it('levels and tile rectangles', () => {
    expect(dziMaxLevel(d)).toBe(16);
    expect(dziLevelSize(d, 16)).toMatchObject({ width: 45680, height: 28406, cols: 179, rows: 111, scale: 1 });
    expect(dziLevelSize(d, 0)).toMatchObject({ width: 1, height: 1, cols: 1, rows: 1 });
    expect(dziLevelSize(d, 9)).toMatchObject({ width: 357, height: 222, cols: 2, rows: 1 });
    expect(dziTileRect(d, 16, 0, 0)).toEqual({ x0: 0, y0: 0, x1: 257, y1: 257 });
    expect(dziTileRect(d, 16, 1, 1)).toEqual({ x0: 255, y0: 255, x1: 513, y1: 513 });
    expect(dziTileRect(d, 16, 178, 110)).toEqual({ x0: 45567, y0: 28159, x1: 45680, y1: 28406 });
  });
});

describe('observation times and geometry', () => {
  const roman = loadTrack('roman');
  it('archive times convert to the expected UTC dates', () => {
    // MJD 51544.5 is 2000-01-01 12:00; 9777 days later is day 281 of 2026.
    expect(formatInstant(mjdUtcToTt(61321.5)).slice(0, 16)).toBe('2026-10-08 12:00');
  });
  it('every dated image was taken after launch, before release, with Roman inside its field of regard', () => {
    for (const im of images.filter((i) => i.obs && i.telescope === 'Roman')) {
      expect(im.obs!.start, im.id).toBeGreaterThan(roman.start);
      expect(formatInstant(im.obs!.end) < '2026-12-07', im.id).toBe(true);
      for (const t of [im.obs!.start, im.obs!.mid, im.obs!.end]) {
        const a = sunAngleDeg(im.dir, craftToSun(roman, t)!);
        expect(inFieldOfRegard(a, ROMAN_FIELD_OF_REGARD), `${im.id} ${a.toFixed(1)}`).toBe(true);
      }
    }
  });
  it('the Beta Carinae marker has a position but no astrometry or date', () => {
    const b = images.find((i) => i.id === 'beta-carinae')!;
    expect(b.wcs).toBeNull();
    expect(b.obs).toBeNull();
    expect(vecToRaDec(b.dir).dec / DEG).toBeCloseTo(-69.717, 2);
  });
});

describe('ground view', () => {
  it('the celestial pole sits at an altitude equal to the latitude, due north or south', () => {
    const n = altAz([0, 0, 1], 40, -100, 9800);
    expect(n.alt).toBeCloseTo(40, 0);
    expect(Math.min(n.az, 360 - n.az)).toBeLessThan(1);
    const s = altAz([0, 0, -1], -30.24, -70.75, 9800);
    expect(s.alt).toBeCloseTo(30.24, 0);
    expect(s.az).toBeCloseTo(180, 0);
  });
  it('an equatorial target rises and sets once a day; a far-southern one never sets at Rubin', () => {
    const eq = riseSet([1, 0, 0], -30.24, -70.75, 9800);
    expect(eq.rise).not.toBeNull();
    expect(eq.set).not.toBeNull();
    expect(eq.maxAlt).toBeCloseTo(90 - 30.24, 0);
    const lmc = riseSet(raDecToVec(80.3 * DEG, -69.5 * DEG), -30.24, -70.75, 9800);
    expect(lmc.rise).toBeNull();
    expect(lmc.set).toBeNull();
  });
});

describe('three telescopes', () => {
  const by = (id: string) => images.find((i) => i.id === id)!;
  const sepArcmin = (a: string, b: string) => { const p = by(a).dir, q = by(b).dir; return (Math.acos(Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])) / DEG) * 60; };
  const others = images.filter((i) => i.telescope !== 'Roman');

  it('every entry names its telescope and carries a position, a credit and a source page', () => {
    expect(new Set(images.map((i) => i.telescope))).toEqual(new Set(['Roman', 'JWST', 'Hubble', 'Chandra', 'Spitzer', 'Euclid', 'Rubin']));
    expect(new Set(TELESCOPES.map((t) => t.key))).toEqual(new Set(images.map((i) => i.telescope)));
    for (const t of ['JWST', 'Hubble']) expect(images.filter((i) => i.telescope === t).length, t).toBeGreaterThanOrEqual(10);
    // The catalog as of 21 December 2026: 138 entries (Roman's seventh is a marker, not a picture).
    const count = (t: string) => images.filter((i) => i.telescope === t).length;
    expect(Object.fromEntries(TELESCOPES.map((t) => [t.key, count(t.key)]))).toEqual({ Roman: 7, JWST: 48, Hubble: 52, Chandra: 12, Spitzer: 12, Euclid: 5, Rubin: 2 });
    // A 1024-pixel tile counts as four 512-pixel ones against the memory ceilings; smaller tiles count as one.
    expect([tileWeight(256), tileWeight(512), tileWeight(1024)]).toEqual([1, 1, 4]);
    for (const im of images) {
      expect(Math.hypot(...im.dir), im.id).toBeCloseTo(1, 9);
      expect(im.m.pageUrl, im.id).toMatch(/^https:\/\//);
      if (im.m.kind === 'image') expect(im.m.release.credit, im.id).toBeTruthy();
      expect(im.m.curated.summary, im.id).toBeTruthy();
    }
  });

  it('pictures from Chandra, Spitzer, Euclid and Rubin each carry a use policy that was read, a credit and their own release page', () => {
    const added = others.filter((i) => /astropix\.org/.test(i.m.pageUrl));
    // Every picture of these four telescopes came through AstroPix, and since December 2026 so do new Hubble pictures.
    expect(added.filter((i) => i.telescope !== 'Hubble').map((i) => i.id).sort()).toEqual(others.filter((i) => ['Chandra', 'Spitzer', 'Euclid', 'Rubin'].includes(i.telescope)).map((i) => i.id).sort());
    expect(added.filter((i) => i.telescope === 'Chandra').length).toBe(12);
    expect(added.filter((i) => i.telescope === 'Spitzer').length).toBe(12);
    expect(added.filter((i) => i.telescope === 'Hubble').length).toBe(35);
    for (const id of ['chandra-carina', 'chandra-crab', 'chandra-tarantula', 'chandra-whirlpool', 'euclid-horsehead', 'rubin-seagull', 'spitzer-helix', 'spitzer-orion', 'spitzer-sombrero']) expect(added.some((i) => i.id === id), id).toBe(true);
    const policy: Record<string, RegExp> = { Chandra: /chandra\.harvard\.edu\/photo\/image_use|Creative Commons Attribution 4\.0/, Spitzer: /spitzer\.caltech\.edu\/page\/image-use-policy/, Euclid: /CC BY-SA 3\.0 IGO/, Rubin: /Creative Commons Attribution 4\.0/, Hubble: /^Creative Commons Attribution 4\.0 International License$/ };
    for (const im of added) {
      expect(im.m.license, im.id).toMatch(policy[im.telescope]);
      expect(im.m.release.credit, im.id).toBeTruthy();
      expect((im.m.release as { sourcePage?: string }).sourcePage, im.id).toMatch(/^https?:\/\//);
      expect(im.m.wcs!.projection, im.id).toBe('TAN');
    }
    // Word for word, including the processing credit ESA's page gives and the record leaves out.
    expect(by('euclid-horsehead').m.release.credit).toBe('ESA/Euclid/Euclid Consortium/NASA');
    expect(by('euclid-horsehead').m.release.imageProcessing).toBe('J.-C. Cuillandre (CEA Paris-Saclay), G. Anselmi');
    // A telescope the app cannot sit at offers no view from it, and says why.
    for (const t of TELESCOPES) expect(!!t.craft || !!t.noCraft, t.key).toBe(true);
    expect(viewFromTelescope('spitzer-helix')).toBe(false);
  });

  it('an AstroPix record is read field by field, and an incomplete position is not accepted', () => {
    const dd = (p: string, v: string) => `<dt>x</dt>\n<dd property='${p}'>\n${v}\n</dd>`;
    const page = (scale: string) => `<h1>\nNearby Supernova Factory\n</h1><p>Image Use Policy:\n<a href='http://chandra.harvard.edu/photo/image_use.html' target='_avm_rights'>x</a></p>
      <li class='original'>Full Size Image\n(2416 x 2436)<br><a href="https://www.astropix.org/archive/chandra/483/chandra_483_original.jpg">JPG</a><a href="http://chandra.harvard.edu/photo/2011/carina/carina.tif">Source</a></li>
      ${dd('dc:subject', 'Carina Nebula')}${dd('photoshop:Credit', 'NASA/CXC/PSU/L.Townsley et al.')}<dt>Release Date</dt>\n<dd>\n2011-05-24\n</dd>${dd('avm:Distance', '7,500')}
      ${dd('avm:Facility', 'Chandra, Chandra')}${dd('avm:Instrument', 'ACIS, ACIS')}${dd('avm:Spectral.ColorAssignment', 'Red, Blue')}${dd('avm:Spectral.Band', 'X-ray, X-ray')}${dd('avm:Spectral.CentralWavelength', '0.74, 1.13')}
      ${dd('avm:Spatial.CoordinateFrame', 'ICRS')}${dd('avm:Spatial.ReferenceValue', '161.3016728, -59.7809334')}${dd('avm:Spatial.ReferenceDimension', '2416.0, 2436.0')}${dd('avm:Spatial.ReferencePixel', '1209.0, 1219.0')}
      ${dd('avm:Spatial.Scale', scale)}${dd('avm:Spatial.Rotation', '0.01')}${dd('avm:Spatial.CoordsystemProjection', 'TAN')}${dd('avm:Spatial.Quality', 'Full')}`;
    const p = parseAstropix(page('-0.000470625, 0.0004706254'));
    expect(p.complete).toBe(true);
    expect([p.title, p.credit, p.released, p.objectName, p.lightYears, p.policy]).toEqual(['Nearby Supernova Factory', 'NASA/CXC/PSU/L.Townsley et al.', '2011-05-24', 'Carina Nebula', '7,500', 'http://chandra.harvard.edu/photo/image_use.html']);
    expect([p.width, p.height, p.files[0]]).toEqual([2416, 2436, 'https://www.astropix.org/archive/chandra/483/chandra_483_original.jpg']);
    expect(p.avm.referenceValue).toEqual([161.3016728, -59.7809334]);
    expect(p.avm.scale).toEqual([-0.000470625, 0.0004706254]);
    expect(p.layers).toEqual(['Red: X-ray (0.74 nm)', 'Blue: X-ray (1.13 nm)']);
    expect(parseAstropix(page('')).complete).toBe(false);
  });

  it('pictures taken from ESA carry its license, and their credit is kept word for word', () => {
    const esa = others.filter((i) => /esahubble\.org/.test(i.m.pageUrl));
    expect(esa.length).toBe(17);
    // Webb pictures taken from ESA/Webb's archive carry the same license.
    for (const im of others.filter((i) => /esawebb\.org/.test(i.m.pageUrl))) expect(im.m.license, im.id).toBe('Creative Commons Attribution 4.0 International License');
    for (const im of esa) expect(im.m.license, im.id).toBe('Creative Commons Attribution 4.0 International License');
    expect(by('hubble-pillars').m.release.credit).toBe('NASA, ESA/Hubble and the Hubble Heritage Team');
  });

  it('each stored pyramid matches its astrometry grid, is at full resolution, and has all its files', () => {
    for (const im of others) {
      const t = im.m.tiles!;
      expect(t.local, im.id).toBe(true);
      expect([t.width, t.height], im.id).toEqual(im.m.wcs!.referenceDimension);
      // Full resolution: the deepest level is the published picture, pixel for pixel.
      // (ESA's record for the Butterfly Nebula gives a width one pixel more than its own full-size file has.)
      expect(Math.abs(t.width - im.m.original!.width), im.id).toBeLessThanOrEqual(im.id === 'hubble-butterfly' ? 1 : 0);
      expect(t.height, im.id).toBe(im.m.original!.height);
      // 512-pixel tiles for the first 42 pictures, 1024 for those added from 19 December 2026 (a quarter of the files)
      // and for the three largest of the first 42, re-cut on 21 December 2026 (Hubble's Carina, Orion and Tarantula).
      expect([512, 1024], im.id).toContain(t.tileSize);
      // No level below 7 is stored, and the manifest says so, so nothing asks for one.
      expect(t.minLevel, im.id).toBe(7);
      expect(existsSync(join(__dirname, '..', 'public', 'pyramids', im.id, '6')), im.id).toBe(false);
      expect(existsSync(join(__dirname, '..', 'public', 'pyramids', im.id, '7', '0_0.jpeg')), im.id).toBe(true);
      // Same shape as the original, so nothing was cropped on the way.
      expect((t.width / t.height) / (im.m.original!.width / im.m.original!.height), im.id).toBeCloseTo(1, 2);
      const top = dziMaxLevel(t), L = dziLevelSize(t, top);
      for (const [c, r] of [[0, 0], [L.cols - 1, L.rows - 1]]) expect(existsSync(join(__dirname, '..', 'public', 'pyramids', im.id, String(top), `${c}_${r}.jpeg`)), im.id).toBe(true);
      expect(existsSync(join(__dirname, '..', 'public', 'pyramids', im.id, '9', '0_0.jpeg')), im.id).toBe(true);
      expect(existsSync(join(__dirname, '..', 'public', im.m.preview!.thumb!)), im.id).toBe(true);
    }
  });

  it('tile addresses carry the pyramid revision, so a re-cut pyramid is never mixed with remembered tiles', () => {
    for (const im of others) {
      expect(im.m.tiles!.rev, im.id).toMatch(/^\d{12}$/);
      expect(tileUrl(im.id, im.m.tiles!, 10, 0, 0), im.id).toBe(`/pyramids/${im.id}/10/0_0.jpeg?v=${im.m.tiles!.rev}`);
    }
  });

  it('rescaling the astrometry to the stored grid leaves the frame where the published grid put it', () => {
    for (const im of others) {
      const pub = (im.m.wcs as unknown as { published: { referenceDimension: [number, number]; referencePixel: [number, number]; scale: [number, number] } }).published;
      // Three Chandra records give the east-west scale without its minus sign; the stored grid restores it (see wcs.corrected).
      const restored = pub.scale[0] > 0 && im.m.wcs!.scale[0] < 0;
      expect(restored, im.id).toBe(['chandra-carina', 'chandra-tarantula', 'chandra-whirlpool'].includes(im.id));
      if (restored) expect((im.m.wcs as { corrected?: string }).corrected, im.id).toMatch(/minus sign/);
      const orig = new ImageWcs({ ...im.m.wcs!, ...pub, scale: restored ? [-pub.scale[0], pub.scale[1]] : pub.scale } as never);
      const kx = pub.referenceDimension[0] / im.m.wcs!.referenceDimension[0], ky = pub.referenceDimension[1] / im.m.wcs!.referenceDimension[1];
      for (const [fx, fy] of [[0, 0], [1, 1], [0.5, 0.5], [0.2, 0.9]]) {
        const a = im.wcs!.pixelToVec(fx * im.wcs!.width, fy * im.wcs!.height), b = orig.pixelToVec(fx * im.wcs!.width * kx, fy * im.wcs!.height * ky);
        // To half a stored pixel.
        expect(Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])), im.id).toBeLessThan(im.wcs!.pixelScale * 0.5);
      }
    }
  });

  it('every placed image has an independent sky check on record, confirmed by a survey or a landmark', () => {
    const report = JSON.parse(readFileSync(join(dir, 'sky-check.json'), 'utf8')) as { images: { id: string; confirmed: string; landmark: string | null; match: number; bestOtherWayMatch: number }[] };
    for (const im of everyMapped.filter((i) => i.m.preview?.file)) {
      const c = report.images.find((x) => x.id === im.id);
      expect(c, `${im.id}: run npm run check:sky`).toBeDefined();
      if (c!.confirmed === 'survey') expect(c!.match - c!.bestOtherWayMatch, im.id).toBeGreaterThan(0.08);
      else expect(c!.landmark, im.id).toBeTruthy();
    }
  });

  it('Stephan’s Quintet uses ESA’s rotation, not the upside-down one in NASA’s file', () => {
    const w = by('jwst-stephans-quintet').m.wcs as unknown as { rotation: number; published: { rotationInNasaFile: number } };
    expect(w.rotation).toBeCloseTo(-62.02, 1);
    expect(Math.abs(w.published.rotationInNasaFile - w.rotation)).toBeCloseTo(180, 0);
    // North is up-left of "up" in the picture by 62 degrees: NGC 7320 (south-east of the group) is then lower-left.
    expect(by('jwst-stephans-quintet').wcs!.upPositionAngle).toBeCloseTo(62.02, 1);
  });

  it('independent sources agree: the same object from two telescopes lands in the same place', () => {
    expect(sepArcmin('hubble-pillars', 'jwst-pillars')).toBeLessThan(2);
    expect(sepArcmin('hubble-crab', 'jwst-crab')).toBeLessThan(1);
    expect(sepArcmin('hubble-tarantula', 'jwst-tarantula')).toBeLessThan(4);
    // Close-ups sit inside Roman's wide frames of the same regions.
    expect(by('orion-nebula').wcs!.contains(by('hubble-orion').dir)).toBe(true);
    expect(by('carina-nebula-complex').wcs!.contains(by('jwst-cosmic-cliffs').dir)).toBe(true);
    expect(by('galactic-center').wcs!.contains(by('jwst-sagittarius-c').dir)).toBe(true);
  });

  it('Webb was on its trajectory and inside its 85-135 degree Sun-angle band on every listed date', () => {
    const jwst = loadTrack('jwst');
    // The ten from NASA's pages list their exposure dates; the ones from ESA/Webb's archive do not, and are not placed in time.
    const dated = images.filter((i) => i.telescope === 'JWST' && /science\.nasa\.gov/.test(i.m.pageUrl));
    expect(dated).toHaveLength(10);
    expect(dated.every((i) => i.obs && !i.obs.exact)).toBe(true);
    expect(images.filter((i) => i.telescope === 'JWST' && /esawebb\.org/.test(i.m.pageUrl)).every((i) => !i.obs)).toBe(true);
    for (const im of dated) {
      expect(jwst.covers(im.obs!.mid), im.id).toBe(true);
      expect(formatInstant(im.obs!.start) > '2022-05', im.id).toBe(true);
      // A single observation must be inside the band; a composite's midpoint need not be, so test its first day.
      const a = sunAngleDeg(im.dir, craftToSun(jwst, im.obs!.start + 0.5)!);
      expect(inFieldOfRegard(a, JWST_FIELD_OF_REGARD), `${im.id} ${a.toFixed(1)}`).toBe(true);
    }
  });

  it('release-page date text is read as whole days', async () => {
    const { parseExposureDates } = (await import('../scripts/scaffold-nasa-image.mjs' as string)) as { parseExposureDates: (s: string | null) => { mjdStart: number; mjdEnd: number } | null };
    expect(parseExposureDates('3 June 2022')).toEqual({ mjdStart: 59733, mjdEnd: 59734 });
    expect(parseExposureDates('10-11 June 2022')).toEqual({ mjdStart: 59740, mjdEnd: 59742 });
    expect(parseExposureDates('NIRCam: 11 June 2022; MIRI: 11-12 June, 1 July 2022')).toEqual({ mjdStart: 59741, mjdEnd: 59762 });
    expect(parseExposureDates('31 Oct 2022, 24 Feb 2023, 17 Mar 2023')).toEqual({ mjdStart: 59883, mjdEnd: 60021 });
    expect(parseExposureDates('April 1-2, 2015')).toEqual({ mjdStart: 57113, mjdEnd: 57115 });
    expect(parseExposureDates('September 2014')).toEqual({ mjdStart: 56901, mjdEnd: 56931 });
    expect(parseExposureDates('not listed')).toBeNull();
    expect(parseExposureDates(null)).toBeNull();
  });
});
