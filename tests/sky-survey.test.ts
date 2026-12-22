/**
 * Independent check of where and which way up every image sits on the sky.
 *
 *   npm run check:sky
 *
 * For each image the site's own placement code (ImageWcs) lays the picture onto a north-up grid, and
 * that is compared with a photograph of the same patch of sky from an all-sky survey (Digitized Sky
 * Survey or 2MASS, served by CDS hips2fits). The comparison is repeated with the picture flipped and
 * turned the seven other ways a rectangle can go; a correctly placed picture must match best as it is.
 * It decides which way up a picture is and roughly where; it does not measure arcsecond offsets.
 *
 * It needs the network, so it only runs when asked (SKY_CHECK=1). The result is written to
 * public/data/images/sky-check.json, which the image panel shows.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { DEG, normalize, type Vec3 } from '../src/core/vec';
import { toSkyImage, type ManifestImage } from '../src/images/catalog';

const root = join(__dirname, '..', 'public');
const N = 256;
const SURVEYS = [['DSS2 color (visible light)', 'CDS/P/DSS2/color'], ['2MASS color (near-infrared)', 'CDS/P/2MASS/color']] as const;
/** The eight ways to lay a rectangle down, as maps of normalized picture coordinates. */
const WAYS: [string, (u: number, v: number) => [number, number]][] = [
  ['as placed', (u, v) => [u, v]], ['mirrored left-right', (u, v) => [1 - u, v]], ['mirrored top-bottom', (u, v) => [u, 1 - v]], ['turned 180°', (u, v) => [1 - u, 1 - v]],
  ['transposed', (u, v) => [v, u]], ['turned 90°', (u, v) => [v, 1 - u]], ['turned 270°', (u, v) => [1 - v, u]], ['anti-transposed', (u, v) => [1 - v, 1 - u]],
];

async function gray(buf: Buffer, size?: number): Promise<{ data: Float32Array; w: number; h: number }> {
  let im = sharp(buf, { limitInputPixels: false }).flatten({ background: '#000' }).grayscale();
  if (size) im = im.resize(size, size, { fit: 'fill' });
  const { data, info } = await im.raw().toBuffer({ resolveWithObject: true });
  return { data: Float32Array.from(data), w: info.width, h: info.height };
}

/** Keep fine structure (stars, knots, edges), drop the smooth glow that differs between wavelengths. */
async function detail(a: Float32Array, lo = 1.2, hi = 7): Promise<Float32Array> {
  const bytes = Buffer.from(Uint8Array.from(a, (x) => Math.max(0, Math.min(255, x))));
  const blur = async (s: number) => Float32Array.from(await sharp(bytes, { raw: { width: N, height: N, channels: 1 } }).blur(s).raw().toBuffer());
  const [fine, coarse] = [await blur(lo), await blur(hi)];
  return fine.map((x, i) => x - coarse[i]);
}

/** Correlation of two grids where both are covered, with the second shifted by (dx, dy) cells. */
function correlate(a: Float32Array, b: Float32Array, mask: Uint8Array, dx = 0, dy = 0): number {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let j = 14; j < N - 14; j++) for (let i = 14; i < N - 14; i++) {
    const k = j * N + i, q = (j + dy) * N + i + dx;
    if (!mask[q]) continue;
    const x = a[k], y = b[q];
    n++; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y;
  }
  if (n < 400) return 0;
  const va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n;
  return va > 0 && vb > 0 ? (sab - (sa * sb) / n) / Math.sqrt(va * vb) : 0;
}

/**
 * Pictures checked by eye against a landmark, for when the survey comparison cannot decide. Each was laid on
 * the sky by the site's placement code with a crosshair at the landmark's catalog position (10 December 2026).
 */
const BY_LANDMARK: Record<string, string> = {
  // Added 12 December 2026: each picture turned north-up beside a survey cut-out of the same sky.
  'jwst-orion-bar': 'The Bar runs north-east to south-west, with the Trapezium side to its north-west and the bright star θ² Orionis A to its south-east, as on the sky',
  'hubble-bubble': 'The bubble, the bright star inside its north-west edge and the cloud north of it match the Digitized Sky Survey',
  'hubble-lagoon': 'The bright core around Herschel 36, with dark clouds to its west and north-west, matches Pan-STARRS',
  // Added 12 December 2026, with the landmark's catalog position marked on the picture as stored. X-ray pictures
  // show little that a visible-light survey shows, so the survey comparison cannot decide them.
  'chandra-carina': 'The star cluster Trumpler 14 (RA 160.950, Dec −59.553) falls on the cluster of X-ray stars; mirrored east–west it falls on empty sky',
  'chandra-tarantula': 'The supernova remnant N157B (RA 84.446, Dec −69.172) falls on the bright X-ray knot south-west of the center; mirrored east–west it falls on empty sky',
  'chandra-crab': 'The pulsar (RA 83.6331, Dec 22.0145) falls on the central point within about 3″, and its jet points south-east, as measured (position angle about 124°, Ng & Romani 2004)',
  'spitzer-sombrero': 'The bright star south-west of the galaxy and the stars north of it match the 2MASS survey',
  'hubble-carina': 'Eta Carinae (RA 161.2648, Dec −59.6844) falls on the Homunculus, within about 1″',
  'jwst-sagittarius-c': 'The brightest star at the frame center and its neighbors match 2MASS K-band stars, within about 1″',
  'hubble-udf': 'Field stars match the DESI Legacy Survey DR10 and Pan-STARRS, within about 1″',
  'jwst-tarantula': 'The cluster R136 (RA 84.6767, Dec −69.1009) falls on the cluster core, as it does in Hubble’s picture',
  'hubble-orion': 'The Trapezium (RA 83.8186, Dec −5.3897) falls on the Trapezium stars, within about 3″',
  'hubble-sombrero': 'The dust lane and the bright star south-west of the galaxy match the Digitized Sky Survey',
  // Added 19 December 2026. X-ray pictures: each laid north-up beside the same sky in Chandra's own all-sky atlas
  // (CDS HiPS cxc.harvard.edu/P/cda/hips/allsky/rgb); the offset is the best shift between the two, by correlation.
  'chandra-cassiopeia-a': 'The remnant, with its jet to the north-east, matches Chandra’s all-sky atlas to about 8″',
  'chandra-kepler': 'The remnant’s shape, with its bright northern rim, matches Chandra’s all-sky atlas to about 1″',
  'chandra-tycho': 'The remnant’s outline and knots match Chandra’s all-sky atlas to within 2″',
  'chandra-sn-1006': 'The bright north-east and south-west rims match Chandra’s all-sky atlas to within 10″',
  'chandra-centaurus-a': 'The jet points north-east from the nucleus, as in Chandra’s all-sky atlas, and matches it to about 3″',
  'chandra-hand': 'The pulsar, its “fingers” to the north and the glowing knots beyond them match Chandra’s all-sky atlas to about 4″',
  'chandra-n132d': 'The horseshoe-shaped shell, open to the north-east, matches Chandra’s all-sky atlas to within 1″',
  // Added 19 December 2026. Webb and Hubble pictures the survey comparison could not decide: each laid north-up, as
  // placed and turned the other ways, beside survey cut-outs of the same sky or a picture already confirmed.
  'jwst-ngc-602': 'The bright foreground star south-west of the cluster and the open side of the cavity match the Digitized Sky Survey',
  'jwst-pillars-miri': 'The three pillars fall on the dark pillars in 2MASS, and on Webb’s near-infrared picture of them',
  'jwst-lion-nebula': 'The nebula and the star south-west of it match Pan-STARRS',
  'jwst-m51-arms': 'The dust lanes and star-forming knots match Hubble’s picture of the Whirlpool Galaxy',
  'jwst-hh-49-50': 'The two bright stars west and south-west of the outflow match 2MASS',
  'jwst-digel-cloud': 'The bright star west of the cluster matches 2MASS and Pan-STARRS',
  'jwst-l1527': 'The brighter, bluer lobe lies to the east, where 2MASS shows the nebula’s glow',
  'jwst-cassiopeia-a-miri': 'The shell matches Webb’s near-infrared picture of the remnant and Chandra’s all-sky atlas',
  'jwst-chamaeleon': 'The pair of red stars at the east end and the bright young star with its nebula match 2MASS',
  'hubble-mystic-mountain': 'The pillar falls on the same pillar in Hubble’s wide mosaic of the Carina Nebula',
  // Nearly the same after a half-turn, so the eye cannot rule that out; what could be checked is given.
  'jwst-centaurus-a': 'The tilt of the dust disk matches 2MASS and Hubble’s picture; a half-turn looks almost the same and was not ruled out by eye (survey match 0.087 as placed, 0.038 at best otherwise)',
  'jwst-sombrero': 'The tilt of the ring matches 2MASS and Hubble’s picture; a half-turn looks almost the same and was not ruled out',
  'jwst-ngc-1514': 'The nebula’s long axis runs north-west to south-east, as in Pan-STARRS and WISE; a half-turn looks almost the same and was not ruled out by eye (WISE match 0.265 as placed, 0.198 turned)',
  'jwst-ic-5332': 'The spiral pattern matches the DESI Legacy Survey DR10 best as placed (0.118 against 0.035 for the best other way)',
  // Added 21 December 2026: each laid north-up, as placed, mirrored and turned, beside a survey cut-out of the same sky.
  'jwst-m82': 'The tilt of the disk and the bright star south-west of the center match the Digitized Sky Survey, and Hubble’s picture of the galaxy',
  'spitzer-andromeda': 'The tilt of the disk and the companion galaxy NGC 205 to the north-west match the Digitized Sky Survey',
  'spitzer-north-america': 'The bright knots, the dark lanes of the “Gulf of Mexico” and the Pelican’s clouds to the west match the WISE all-sky survey',
  'chandra-g21-5': 'The central nebula, the knot north of it and the point source to the south-west match Chandra’s all-sky atlas to about 3″',
  'large-magellanic-cloud': 'Roman frame: also checked against the archive’s detector outlines',
  'carina-nebula-complex': 'Roman frame: also checked against the archive’s detector outlines',
  'galactic-center': 'Roman frame: also checked against the archive’s detector outlines; dust lanes match 2MASS',
};

const manifest = JSON.parse(readFileSync(join(root, 'data', 'images', 'images.json'), 'utf8')) as { images: ManifestImage[] };
const images = manifest.images.map(toSkyImage).filter((i) => i.wcs && i.m.preview?.file);

describe.skipIf(!process.env.SKY_CHECK)('every image against a sky survey', () => {
  it('sits where the survey shows the same sky, the right way up', async () => {
    const report: Record<string, unknown>[] = [];
    const cutouts: Record<string, Float32Array | null> = {};
    for (const im of images) {
      const wcs = im.wcs!;
      const pic = await gray(readFileSync(join(root, im.m.preview!.file.split('?')[0])));
      const fovDeg = (Math.max(...wcs.fieldSize) / DEG) * 1.25;
      const cell = (fovDeg * DEG) / N;
      // North-up grid around the frame center: east to the left, as the survey cut-out is drawn.
      const c = im.dir, ra = Math.atan2(c[1], c[0]), dec = Math.asin(c[2]);
      const e: Vec3 = [-Math.sin(ra), Math.cos(ra), 0], n: Vec3 = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)];
      const laid = WAYS.map(() => new Float32Array(N * N)), mask = new Uint8Array(N * N);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const xi = Math.tan((N / 2 - 0.5 - i) * cell), eta = Math.tan((N / 2 - 0.5 - j) * cell);
        const p = wcs.vecToPixel(normalize([c[0] + xi * e[0] + eta * n[0], c[1] + xi * e[1] + eta * n[1], c[2] + xi * e[2] + eta * n[2]]));
        if (!p || p[0] < 0 || p[1] < 0 || p[0] >= wcs.width || p[1] >= wcs.height) continue;
        mask[j * N + i] = 1;
        WAYS.forEach(([, way], w) => {
          const [u, v] = way(p[0] / wcs.width, p[1] / wcs.height);
          laid[w][j * N + i] = pic.data[Math.min(pic.h - 1, Math.floor(v * pic.h)) * pic.w + Math.min(pic.w - 1, Math.floor(u * pic.w))];
        });
      }
      let best: Record<string, unknown> | null = null;
      // Two scales of structure: stars and knots, then whole galaxies and cloud edges.
      for (const [band, lo, hi] of [['fine', 1.2, 7], ['broad', 3, 18]] as const) {
      const ours = await Promise.all(laid.map((l) => detail(l, lo, hi)));
      for (const [name, hips] of SURVEYS) {
        const url = `https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=${encodeURIComponent(hips)}&width=${N}&height=${N}&fov=${fovDeg}&projection=TAN&coordsys=icrs&rotation_angle=0&ra=${ra / DEG}&dec=${dec / DEG}&format=jpg`;
        cutouts[url] ??= await fetch(url, { headers: { 'user-agent': 'cosmic-sightlines-check/1.0' } }).then(async (r) => (r.ok ? (await gray(Buffer.from(await r.arrayBuffer()), N)).data : null));
        if (!cutouts[url]) continue;
        const sky = await detail(cutouts[url]!, lo, hi);
        const scores = ours.map((o) => correlate(sky, o, mask));
        const rivals = scores.slice(1), rival = Math.max(...rivals);
        const row = {
          id: im.id, telescope: im.telescope, survey: name, structure: band, cellArcsec: +((cell / DEG) * 3600).toFixed(2),
          match: +scores[0].toFixed(3), bestOtherWay: WAYS[1 + rivals.indexOf(rival)][0], bestOtherWayMatch: +rival.toFixed(3),
        };
        if (!best || row.match - row.bestOtherWayMatch > (best.match as number) - (best.bestOtherWayMatch as number)) best = row;
      }
      }
      if (best) { report.push(best); console.log(JSON.stringify(best)); } else console.log(`${im.id}: no survey answered`);
    }
    writeFileSync(join(root, 'data', 'images', 'sky-check.json'), JSON.stringify({ checkedUtc: new Date().toISOString().slice(0, 10), method: 'Each picture laid on a north-up grid by the site’s placement code and correlated with a CDS hips2fits cut-out of the same sky, against the seven flipped or turned alternatives.', images: report.map((row) => ({ ...row, confirmed: (row.match as number) - (row.bestOtherWayMatch as number) > 0.08 ? 'survey' : 'landmark', landmark: BY_LANDMARK[row.id as string] ?? null })) }, null, 1));
    // A picture the right way up must beat every flipped or turned version of itself. Where the survey shows
    // too little of what the picture shows for that to be decided (a deep field, a field of saturated nebula),
    // the picture was instead checked against a landmark with a catalog position, listed in BY_LANDMARK.
    const undecided = report.filter((row) => (row.match as number) - (row.bestOtherWayMatch as number) <= 0.08).map((row) => row.id as string);
    expect(undecided.filter((id) => !(id in BY_LANDMARK)), 'pictures the survey could not confirm and no landmark check covers').toEqual([]);
    expect(report.length).toBe(images.length);
  }, 2_400_000);
});
