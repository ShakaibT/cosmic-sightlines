import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ICRS_TO_GALACTIC, raDecToVec, vecToRaDec } from '../src/core/frames';
import { GAL_TO_ICRS } from '../src/core/galactic';
import { angleBetween, apply, ARCSEC, DEG, type Vec3 } from '../src/core/vec';
import { hipsTileUrl, tileCap, tilePoint, tilesInCone } from '../src/sky/healpix';
import { DEFAULT_SURVEY, nextSurvey, SURVEY_ORDER, SURVEYS, type Survey } from '../src/sky/surveys';
import { decodeView, encodeView } from '../src/state/permalink';
import { useApp } from '../src/state/store';

interface Props { url: string; hips_frame: string; hips_order: string; hips_tile_width: string; hips_tile_format: string; hips_order_min?: string; hips_license: string; em_min: string; em_max: string; moc_sky_fraction?: string }
const read = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'hips-properties.json'), 'utf8')) as { surveys: Record<string, Props> };
const all = SURVEY_ORDER.map((k) => [k, SURVEYS[k] as Survey] as const);
const gal = (l: number, b: number): Vec3 => [Math.cos(b * DEG) * Math.cos(l * DEG), Math.cos(b * DEG) * Math.sin(l * DEG), Math.sin(b * DEG)];

describe('sky surveys', () => {
  it("every survey matches what its own properties file says: address, frame, deepest level, tile size, format", () => {
    expect(Object.keys(read.surveys).sort()).toEqual([...SURVEY_ORDER].sort());
    for (const [k, s] of all) {
      const p = read.surveys[k];
      expect(s.url, k).toBe(p.url);
      expect(s.frame, k).toBe(p.hips_frame);
      expect(s.maxOrder, k).toBe(Number(p.hips_order));
      expect(s.tileWidth, k).toBe(Number(p.hips_tile_width));
      expect(p.hips_tile_format.split(' '), k).toContain(s.ext === 'jpg' ? 'jpeg' : 'png');
      // The coarsest levels are fetched for the wide view, so they must exist.
      expect(Number(p.hips_order_min ?? 3), k).toBe(0);
      expect(p.hips_license, k).toBe('ODbL-1.0');
    }
  });

  it('runs from the longest wavelength to the shortest', () => {
    // Hydrogen-alpha is one red line inside visible light, listed just after it; the rest must step down in wavelength.
    const mids = all.filter(([k]) => k !== 'halpha').map(([k]) => Math.sqrt(Number(read.surveys[k].em_min) * Number(read.surveys[k].em_max)));
    for (let i = 1; i < mids.length; i++) expect(mids[i], SURVEY_ORDER[i]).toBeLessThan(mids[i - 1]);
    expect(SURVEY_ORDER[0]).toBe('haslam');
    expect(SURVEY_ORDER[SURVEY_ORDER.length - 1]).toBe('fermi');
    const ha = Number(read.surveys.halpha.em_min), hb = Number(read.surveys.halpha.em_max);
    expect(ha).toBeLessThan(656.3e-9);
    expect(hb).toBeGreaterThan(656.3e-9);
  });

  it('each has a caption, a credit and where its terms are; only visible light leaves the wide view to the panorama', () => {
    for (const [k, s] of all) {
      expect(s.caption.length, k).toBeGreaterThan(60);
      expect(s.credit, k).toMatch(/CDS/);
      expect(s.terms, k).toMatch(/^https?:\/\//);
      expect(s.wholeSky, k).toBe(k !== 'dss');
    }
    // The one survey that does not cover the whole sky says so.
    expect(Number(read.surveys.galex.moc_sky_fraction)).toBeLessThan(0.8);
    expect((SURVEYS.galex as Survey).caveat).toMatch(/79%/);
  });

  it('the key steps through every survey once and wraps round, both ways', () => {
    let id = DEFAULT_SURVEY;
    const seen = new Set<string>();
    for (let i = 0; i < SURVEY_ORDER.length; i++) { seen.add(id); id = nextSurvey(id); }
    expect(seen.size).toBe(SURVEY_ORDER.length);
    expect(id).toBe(DEFAULT_SURVEY);
    expect(nextSurvey(nextSurvey('haslam', -1), 1)).toBe('haslam');
    expect(nextSurvey('haslam', -1)).toBe('fermi');
  });

  it('choosing a survey switches the survey layer on, and a link carries the choice', () => {
    const app = useApp.getState();
    if (app.layers.survey) app.toggleLayer('survey');
    useApp.getState().setSurvey('rass');
    expect(useApp.getState().survey).toBe('rass');
    expect(useApp.getState().layers.survey).toBe(true);
    for (const k of SURVEY_ORDER) expect(decodeView(encodeView({ survey: k }))!.survey).toBe(k);
    useApp.getState().setSurvey(DEFAULT_SURVEY);
  });
});

describe('galactic-frame surveys', () => {
  // Sagittarius A*, the centre of the Galaxy: RA 17h45m40.04s, Dec -29°00'28.1" (Reid & Brunthaler 2004).
  const sgrA = raDecToVec((17 + 45 / 60 + 40.04 / 3600) * 15 * DEG, -(29 + 0 / 60 + 28.1 / 3600) * DEG);

  it('the turn applied to galactic tiles puts longitude 0, latitude 0 at the catalogue position of the galactic centre', () => {
    const c = vecToRaDec(apply(GAL_TO_ICRS, gal(0, 0)));
    // The frame's origin as defined (Hipparcos, ESA 1997): RA 266.40499, Dec -28.93617.
    expect(c.ra / DEG).toBeCloseTo(266.40499, 4);
    expect(c.dec / DEG).toBeCloseTo(-28.93617, 4);
    // Sgr A* itself sits about 4 arcminutes from that origin.
    expect(angleBetween(apply(GAL_TO_ICRS, gal(0, 0)), sgrA) / ARCSEC).toBeLessThan(5 * 60);
    expect(angleBetween(apply(GAL_TO_ICRS, gal(0, 0)), sgrA) / ARCSEC).toBeGreaterThan(3 * 60);
  });

  it('the north galactic pole and the anticentre land where the catalogues put them', () => {
    const pole = vecToRaDec(apply(GAL_TO_ICRS, gal(0, 90)));
    expect(pole.ra / DEG).toBeCloseTo(192.85948, 4);
    expect(pole.dec / DEG).toBeCloseTo(27.12825, 4);
    // The Crab Nebula (M1) is at galactic longitude 184.56, latitude -5.78.
    const crab = raDecToVec(83.6331 * DEG, 22.0145 * DEG);
    expect(angleBetween(apply(GAL_TO_ICRS, gal(184.5575, -5.7843)), crab) / ARCSEC).toBeLessThan(10);
  });

  it('turning to galactic axes and back is the identity', () => {
    for (const v of [sgrA, raDecToVec(1, 0.5), raDecToVec(4, -1.2)]) expect(angleBetween(apply(GAL_TO_ICRS, apply(ICRS_TO_GALACTIC, v)), v)).toBeLessThan(1e-12);
  });

  it('the tile chosen for the galactic centre in a galactic survey is the one that contains longitude 0, latitude 0', () => {
    const look = apply(ICRS_TO_GALACTIC, sgrA);
    for (const order of [0, 1, 2, 3]) {
      const tiles = tilesInCone(order, look, 0.2 * DEG);
      // The origin is a corner shared by several tiles; each picked tile's cap must reach it, and once turned
      // into place one of them must cover Sgr A*.
      expect(tiles.length).toBeGreaterThan(0);
      const covers = tiles.some((n) => {
        const cap = tileCap(order, n);
        return angleBetween(apply(GAL_TO_ICRS, cap.centre), sgrA) < cap.radius;
      });
      expect(covers, `order ${order}`).toBe(true);
    }
    // In an equatorial survey the same patch of sky is a different tile, far from the galactic one.
    const eq = tilesInCone(3, sgrA, 0.2 * DEG), ga = tilesInCone(3, look, 0.2 * DEG);
    expect(angleBetween(tilePoint(3, eq[0], 0.5, 0.5), tilePoint(3, ga[0], 0.5, 0.5))).toBeGreaterThan(20 * DEG);
  });

  it('tile addresses follow the HiPS layout', () => {
    expect(hipsTileUrl(SURVEYS.planck.url, 3, 767, 'jpg')).toBe('https://alasky.cds.unistra.fr/PLANCK/R2/LFI_Color_30_44_70/Norder3/Dir0/Npix767.jpg');
    expect(hipsTileUrl(SURVEYS.galex.url, 6, 12345, 'png')).toBe('https://alasky.cds.unistra.fr/GALEX/GALEXGR6_7_color/Norder6/Dir10000/Npix12345.png');
  });
});
