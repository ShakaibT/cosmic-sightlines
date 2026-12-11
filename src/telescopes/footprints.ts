/**
 * How much sky each camera takes in at once: detector layouts as polygons on the sky.
 *
 * The shapes come from STScI's Science Instrument Aperture Files (scripts/build-footprints.mjs), so each
 * detector has its true size, skew and place relative to its neighbours. The published field of view
 * beside each one was read from the instrument's documentation on 2026-12-10 and is what the tests
 * compare the polygon areas with.
 *
 * Not real: the roll. A layout is drawn with its first detector's "up" toward north unless a roll is
 * given; the angle a telescope actually held for an observation is not known here.
 */
import { ARCSEC, DEG, type Vec3 } from '../core/vec';
import { LAYOUTS } from './footprints.generated';

export interface Instrument {
  key: string;
  telescope: 'Roman' | 'JWST' | 'Hubble';
  label: string;
  color: string;
  /** Detector polygons, [east, north] offsets from the layout centre in arcseconds. */
  polygons: [number, number][][];
  /** Field of view as the documentation states it, and the same as an area in square arcseconds. */
  published: { text: string; areaArcsec2: number; source: string };
  /** Largest accepted relative difference between the polygons' area and the published one, with the reason. */
  tolerance: { fraction: number; why: string };
}

const HST = 'https://hst-docs.stsci.edu';
const JWST = 'https://jwst-docs.stsci.edu';
const make = (key: string, layout: string, rest: Omit<Instrument, 'key' | 'polygons'>): Instrument => ({ key, polygons: LAYOUTS[layout].polygons, ...rest });

/** Largest first, so the list reads as the comparison it draws. */
export const INSTRUMENTS: Instrument[] = [
  make('wfi', 'wfi', {
    telescope: 'Roman', label: 'Roman Wide Field Instrument', color: '#ff5fa2',
    published: { text: '0.281 square degrees, 18 detectors', areaArcsec2: 0.281 * 3600 * 3600, source: 'https://roman-docs.stsci.edu/roman-instruments-home/wfi-imaging-mode-user-guide/introduction-to-the-wfi/wfi-quick-reference' },
    tolerance: { fraction: 0.06, why: 'the published figure uses the nominal 0.11″ pixel; the aperture file’s measured pixels are slightly smaller (about 0.109″ × 0.106″)' },
  }),
  make('acs', 'acs', {
    telescope: 'Hubble', label: 'Hubble ACS Wide Field Channel', color: '#7df0d0',
    published: { text: '202″ × 202″', areaArcsec2: 202 * 202, source: `${HST}/acsihb/chapter-3-acs-capabilities-design-and-operations/3-3-instrument-design` },
    tolerance: { fraction: 0.03, why: 'nominal size' },
  }),
  make('uvis', 'uvis', {
    telescope: 'Hubble', label: 'Hubble WFC3 visible channel', color: '#4fc3a0',
    published: { text: '162″ × 162″', areaArcsec2: 162 * 162, source: `${HST}/wfc3ihb/chapter-2-wfc3-instrument-description/2-1-optical-design-and-detectors` },
    tolerance: { fraction: 0.03, why: 'nominal size' },
  }),
  make('ir', 'ir', {
    telescope: 'Hubble', label: 'Hubble WFC3 infrared channel', color: '#3f9c86',
    published: { text: '136″ × 123″', areaArcsec2: 136 * 123, source: `${HST}/wfc3ihb/chapter-2-wfc3-instrument-description/2-1-optical-design-and-detectors` },
    tolerance: { fraction: 0.03, why: 'nominal size' },
  }),
  make('nircam', 'nircam', {
    telescope: 'JWST', label: 'Webb NIRCam (short-wavelength detectors)', color: '#ffb347',
    published: { text: '9.7 square arcminutes: two 2.2′ × 2.2′ modules', areaArcsec2: 9.7 * 3600, source: `${JWST}/jwst-near-infrared-camera/nircam-instrumentation/nircam-field-of-view` },
    tolerance: { fraction: 0.09, why: 'the published figure is two full 2.2′ squares; the eight short-wavelength detectors drawn here leave 4″–5″ gaps inside each' },
  }),
  make('miri', 'miri', {
    telescope: 'JWST', label: 'Webb MIRI imager', color: '#ff8a3d',
    published: { text: '74″ × 113″', areaArcsec2: 74 * 113, source: `${JWST}/jwst-mid-infrared-instrument/miri-observing-modes/miri-imaging` },
    tolerance: { fraction: 0.03, why: 'nominal size' },
  }),
];
export const INSTRUMENT_BY_KEY = new Map(INSTRUMENTS.map((i) => [i.key, i]));

/** Apparent diameter of the full Moon used for scale, arcseconds (NSSDC Moon fact sheet; see PLAN.md 4.2). */
export const MOON_DIAMETER_ARCSEC = 1896;
export const MOON_COLOR = '#e8e8e8';

/** Area of a polygon given as [east, north] offsets, in the square of their unit. */
export function polygonArea(p: [number, number][]): number {
  let sum = 0;
  for (let i = 0; i < p.length; i++) { const [x, y] = p[i], [u, v] = p[(i + 1) % p.length]; sum += x * v - u * y; }
  return Math.abs(sum) / 2;
}
/** Sky covered by an instrument's detectors, square arcseconds. */
export const footprintArea = (i: Instrument): number => i.polygons.reduce((t, p) => t + polygonArea(p), 0);
/** Largest distance of any detector corner from the layout centre, arcseconds. */
export const footprintRadius = (i: Instrument): number => Math.max(...i.polygons.flat().map(([e, n]) => Math.hypot(e, n)));

/** Turn offsets by a roll: positive carries north toward east, as a position angle does. */
export function rolled(p: [number, number][], rollDeg: number): [number, number][] {
  const c = Math.cos(rollDeg * DEG), s = Math.sin(rollDeg * DEG);
  return p.map(([e, n]) => [e * c + n * s, -e * s + n * c]);
}

/** Unit vector offset from `c` by tangent-plane amounts east and north (radians). */
export function offsetOnSky(c: Vec3, east: number, north: number): Vec3 {
  const ra = Math.atan2(c[1], c[0]), dec = Math.asin(Math.max(-1, Math.min(1, c[2])));
  const e: Vec3 = [-Math.sin(ra), Math.cos(ra), 0], n: Vec3 = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)];
  const v: Vec3 = [c[0] + east * e[0] + north * n[0], c[1] + east * e[1] + north * n[1], c[2] + east * e[2] + north * n[2]];
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** An instrument's detectors as unit vectors on the sky, centred on `centre`. */
export const footprintOnSky = (i: Instrument, centre: Vec3, rollDeg = 0): Vec3[][] =>
  i.polygons.map((p) => rolled(p, rollDeg).map(([e, n]) => offsetOnSky(centre, e * ARCSEC, n * ARCSEC)));
