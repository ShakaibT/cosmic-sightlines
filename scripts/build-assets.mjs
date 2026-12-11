#!/usr/bin/env node
/**
 * Download and convert every static asset the app self-hosts (most source hosts send no CORS headers).
 *
 *   npm run build:assets              # everything that is missing
 *   npm run build:assets -- --force   # rebuild everything
 *   npm run build:assets -- stars     # one group: textures | moons | sky | stars | constellations
 *
 * Originals are cached in .cache/ (git-ignored); outputs go to public/textures and public/data/sky.
 * Sources and licences are listed in PLAN.md section 4.4 and shown in the app's credits.
 */
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache');
const TEX = join(ROOT, 'public', 'textures');
const SKY = join(ROOT, 'public', 'data', 'sky');
const args = process.argv.slice(2);
const FORCE = args.includes('--force');
const only = args.filter((a) => !a.startsWith('--'));
const want = (group) => only.length === 0 || only.includes(group);

const EO = 'https://assets.science.nasa.gov/content/dam/science/esd/eo';
const SSS = 'https://www.solarsystemscope.com/textures/download';
const SVS = 'https://svs.gsfc.nasa.gov/vis/a000000';

async function download(url, name) {
  const path = join(CACHE, name);
  if (existsSync(path)) return path;
  process.stdout.write(`  fetching ${name} … `);
  const res = await fetch(url, { headers: { 'User-Agent': 'roman-sky-asset-builder' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(path));
  console.log('ok');
  return path;
}

async function texture(out, url, cacheName, { width, grey = false, quality = 88 } = {}) {
  const dest = join(TEX, out);
  if (existsSync(dest) && !FORCE) return;
  const src = await download(url, cacheName);
  let img = sharp(src, { limitInputPixels: false });
  if (width) img = img.resize({ width, height: width / 2, fit: 'fill' });
  if (grey) img = img.greyscale();
  await img.jpeg({ quality, mozjpeg: true }).toFile(dest);
  console.log(`  wrote textures/${out}`);
}

async function textures() {
  console.log('textures');
  // Earth: NASA Blue Marble Next Generation (December), Black Marble 2016, Blue Marble clouds, GEBCO bathymetry.
  await texture('earth_day.jpg', `${EO}/images/bmng/bmng-topography-bathymetry/december/world.topo.bathy.200412.3x21600x10800.jpg`, 'bmng_dec_21600.jpg', { width: 8192 });
  await texture('earth_night.jpg', `${EO}/images/imagerecords/144000/144898/BlackMarble_2016_3km.jpg`, 'blackmarble_2016_3km.jpg', { width: 8192 });
  await texture('earth_clouds.jpg', `${EO}/content-feature/bluemarble/images/cloud_combined_2048.jpg`, 'cloud_combined_2048.jpg', { grey: true });
  await texture('earth_bathymetry.jpg', `${EO}/images/bmng/bathymetry/gebco_08_rev_bath_5400x2700.jpg`, 'gebco_bath_5400.jpg', { width: 4096, grey: true });
  // Moon: NASA SVS CGI Moon Kit (LROC WAC colour), 8k.
  await texture('moon.jpg', `${SVS}/a004700/a004720/lroc_color_poles_8k.tif`, 'lroc_color_poles_8k.tif', { width: 8192 });
  // Sun and planets: Solar System Scope (CC BY 4.0), the largest file the site offers for each.
  // Its "8k" Sun, Jupiter and Saturn files are really 4096 wide; Uranus and Neptune exist only at 2k.
  for (const [out, file, width] of [
    ['sun.jpg', '8k_sun.jpg', 4096], ['mercury.jpg', '8k_mercury.jpg', 8192], ['venus.jpg', '4k_venus_atmosphere.jpg', 4096], ['mars.jpg', '8k_mars.jpg', 8192],
    ['jupiter.jpg', '8k_jupiter.jpg', 4096], ['saturn.jpg', '8k_saturn.jpg', 4096], ['uranus.jpg', '2k_uranus.jpg', 2048], ['neptune.jpg', '2k_neptune.jpg', 2048],
  ]) await texture(out, `${SSS}/${file}`, `sss_${file}`, { width, quality: 90 });
  const ring = join(TEX, 'saturn_ring.png');
  if (!existsSync(ring) || FORCE) {
    await sharp(await download(`${SSS}/8k_saturn_ring_alpha.png`, 'sss_8k_saturn_ring_alpha.png')).resize({ width: 4096, height: 64, fit: 'fill' }).png().toFile(ring);
    console.log('  wrote textures/saturn_ring.png');
  }
}


/**
 * Moons and dwarf planets a spacecraft has mapped: real mosaics from USGS Astrogeology and NASA's
 * Photojournal (all public domain). Each is written 4096 pixels wide with longitude 0 in the middle
 * and east to the right, the layout every body map here uses; `centre` is the longitude at the
 * middle of the source file (from its GeoTIFF header), so a 180 means the picture is rolled half way.
 * Unmapped ground is left black, as in the sources. Eris, Makemake and Haumea have never been
 * visited, so no map of them exists.
 */
const USGS = 'https://planetarymaps.usgs.gov/mosaic';
const PJ = 'https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia';
const MOON_MAPS = [
  ['io', `${USGS}/Io_GalileoSSI-Voyager_Global_Mosaic_ClrMerge_1km.tif`, 0],
  ['europa', `${USGS}/Europa_Voyager_GalileoSSI_global_mosaic_500m.tif`, 180],
  ['ganymede', `${USGS}/Ganymede_Voyager_GalileoSSI_Global_ClrMosaic_1435m.tif`, 180],
  ['callisto', `${USGS}/Callisto_Voyager_GalileoSSI_global_mosaic_1km.tif`, 180],
  ['titan', `${USGS}/Titan_ISS_P19658_Mosaic_Global_4km.tif`, 180],
  ['iapetus', `${USGS}/Iapetus_Cassini_Voyager_mosaic_global_783m.tif`, 0],
  ['triton', `${USGS}/Triton_Voyager2_ClrMosaic_GlobalFill_600m.tif`, 0],
  ['pluto', `${PJ}/pia11/pia11707/PIA11707.tif`, 180],
  ['charon', `${USGS}/Charon_NewHorizons_Global_Mosaic_300m_Jul2017_8bit.tif`, 0],
  ['ceres', `${USGS}/Ceres_Dawn_FC_DLR_global_20ppd_Oct2015.tif`, 180],
];

async function moons() {
  console.log('moons and dwarf planets');
  const W = 4096, H = 2048;
  for (const [id, url, centre] of MOON_MAPS) {
    const dest = join(TEX, `${id}.jpg`);
    if (existsSync(dest) && !FORCE) continue;
    const src = await download(url, `moonmap_${id}.tif`);
    const { data, info } = await sharp(src, { limitInputPixels: false }).resize({ width: W, height: H, fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const c = info.channels, out = Buffer.alloc(data.length);
    const shift = centre === 180 ? W / 2 : 0;
    for (let y = 0; y < H; y++) {
      const row = y * W * c;
      for (let x = 0; x < W; x++) data.copy(out, row + ((x + shift) % W) * c, row + x * c, row + x * c + c);
    }
    await sharp(out, { raw: { width: W, height: H, channels: c } }).jpeg({ quality: 86, mozjpeg: true }).toFile(dest);
    console.log(`  wrote textures/${id}.jpg`);
  }
}

/**
 * Pictures for the outer tiers.
 * - Face-on Milky Way: artist's concept by R. Hurt, 2013 version (NASA/JPL-Caltech/ESO/R. Hurt, CC BY 4.0).
 * - Andromeda, Triangulum (Digitized Sky Survey 2, via ESA/Hubble and ESO) and the Magellanic Clouds
 *   (ESO VISTA, near-infrared): CC BY 4.0.
 * - Cosmic microwave background: ESA and the Planck Collaboration, 2013 map, ESA's own equirectangular
 *   version in galactic coordinates. Its download link is tokenised, so the file has to be fetched by
 *   hand from https://sci.esa.int/web/planck/-/52886-cosmic-microwave-background-seen-by-planck-equirectangular-projection
 *   and saved as .cache/hires/planck_cmb_equirect_4k.tif.
 */
async function deep() {
  console.log('deep');
  const make = async (out, url, cacheName, fn) => {
    const dest = join(TEX, out);
    if (existsSync(dest) && !FORCE) return;
    const src = url ? await download(url, cacheName) : join(CACHE, cacheName);
    if (!existsSync(src)) throw new Error(`${cacheName} is not in the cache; see the note above deep() for where to get it`);
    await fn(sharp(src, { limitInputPixels: false })).jpeg({ quality: 90, mozjpeg: true }).toFile(dest);
    console.log(`  wrote textures/${out}`);
  };
  await make('milkyway_top.jpg', 'https://cdn.eso.org/images/original/eso1339g.tif', 'milkyway_hurt_eso1339g_unannotated.tif', (i) => i.resize(4096, 4096));
  await make('galaxy_m31.jpg', 'https://cdn.esahubble.org/archives/images/publicationjpg/heic1112f.jpg', 'm31_dss2_heic1112f_pub.jpg', (i) => i.resize({ width: 2048 }));
  await make('galaxy_m33.jpg', 'https://cdn.esahubble.org/archives/images/publicationjpg/heic1901f.jpg', 'm33_dss2_heic1901f_pub.jpg', (i) => i.resize({ width: 1536 }));
  await make('galaxy_lmc.jpg', 'https://cdn.eso.org/images/publicationjpg/eso1914a.jpg', 'lmc_vista_eso1914a_pub.jpg', (i) => i.resize({ width: 1536 }));
  await make('galaxy_smc.jpg', 'https://cdn.eso.org/images/publicationjpg/eso1714a.jpg', 'smc_vista_eso1714a_pub.jpg', (i) => i.resize({ width: 1536 }));
  // The ESA file has a 2-pixel white border on its left and top edges; cut it off and stretch back.
  await make('cmb.jpg', null, 'planck_cmb_equirect_4k.tif', (i) => i.extract({ left: 3, top: 3, width: 3997, height: 1997 }).resize(4096, 2048, { fit: 'fill' }));
}

async function sky() {
  console.log('sky');
  const dest = join(TEX, 'milkyway.jpg');
  if (existsSync(dest) && !FORCE) return;
  // NASA SVS Deep Star Maps 2020 (id 4851): Milky Way background with the bright catalogue stars removed,
  // so the app's own star points sit on top. Celestial (ICRS) plate carree, centred on RA 0h, RA increasing
  // to the left. The source is linear HDR OpenEXR; it is tone-mapped here to an 8-bit sRGB JPEG.
  const src = await download(`${SVS}/a004800/a004851/milkyway_2020_8k.exr`, 'milkyway_2020_8k.exr');
  const { EXRLoader } = await import('three/examples/jsm/loaders/EXRLoader.js');
  const { FloatType } = await import('three');
  const file = await readFile(src);
  const loader = new EXRLoader();
  loader.setDataType(FloatType);
  const exr = loader.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  const { width, height, data } = exr;
  const GAIN = 9; // linear exposure; the 99.9th percentile of the source is ~0.09
  const out = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * 4; // EXRLoader returns rows bottom-up
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        const v = Math.min(1, Math.max(0, data[srcRow + x * 4 + c] * GAIN));
        out[(y * width + x) * 3 + c] = Math.round(255 * Math.pow(v, 1 / 2.2));
      }
    }
  }
  await sharp(out, { raw: { width, height, channels: 3 } }).jpeg({ quality: 90, mozjpeg: true }).toFile(dest);
  console.log(`  wrote textures/milkyway.jpg (${width}x${height})`);
}

/** B-V colour index to linear-ish RGB via effective temperature (Ballesteros 2012) and a blackbody fit. */
function colourFromBV(bv) {
  const ci = Number.isFinite(bv) ? Math.max(-0.4, Math.min(2.0, bv)) : 0.6;
  const t = 4600 * (1 / (0.92 * ci + 1.7) + 1 / (0.92 * ci + 0.62));
  // Tanner Helland's blackbody approximation, valid 1000-40000 K.
  const k = t / 100;
  const r = k <= 66 ? 255 : 329.698727446 * (k - 60) ** -0.1332047592;
  const g = k <= 66 ? 99.4708025861 * Math.log(k) - 161.1195681661 : 288.1221695283 * (k - 60) ** -0.0755148492;
  const b = k >= 66 ? 255 : k <= 19 ? 0 : 138.5177312231 * Math.log(k - 10) - 305.0447927307;
  return [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))));
}

function parseCsvLine(line) {
  const out = [];
  let cur = '', q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === ',' && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

async function stars() {
  console.log('stars');
  const binPath = join(SKY, 'stars.bin');
  if (existsSync(binPath) && !FORCE) return;
  // HYG v4.4 (CC BY-SA 4.0). Use /media/, not /raw/ (which returns a Git LFS pointer).
  const gz = await download('https://codeberg.org/astronexus/hyg/media/branch/main/data/hyg/CURRENT/hyg_v44.csv.gz', 'hyg_v44.csv.gz');
  const lines = gunzipSync(await readFile(gz)).toString('utf8').split('\n');
  const head = parseCsvLine(lines[0]).map((h) => h.replace(/"/g, ''));
  const col = (n) => head.indexOf(n);
  const [iId, iProper, iRa, iDec, iDist, iMag, iAbs, iCi, iX, iY, iZ, iCon, iBf] =
    ['id', 'proper', 'ra', 'dec', 'dist', 'mag', 'absmag', 'ci', 'x', 'y', 'z', 'con', 'bf'].map(col);
  const MAG_LIMIT = 8.0;
  const rows = [];
  const named = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const c = parseCsvLine(lines[i]);
    if (c[iId] === '0') continue; // the Sun
    const mag = Number(c[iMag]);
    if (!(mag <= MAG_LIMIT)) continue;
    const dist = Number(c[iDist]);
    const ra = (Number(c[iRa]) * 15 * Math.PI) / 180, dec = (Number(c[iDec]) * Math.PI) / 180;
    // HYG marks a missing or unusable parallax with dist = 100000 pc.
    const known = dist > 0 && dist < 99999;
    const d = known ? dist : 100000;
    const pos = known ? [Number(c[iX]), Number(c[iY]), Number(c[iZ])] : [d * Math.cos(dec) * Math.cos(ra), d * Math.cos(dec) * Math.sin(ra), d * Math.sin(dec)];
    rows.push({ pos, mag, abs: Number(c[iAbs]), rgb: colourFromBV(c[iCi] === '' ? NaN : Number(c[iCi])), known });
    if (c[iProper] && mag <= 3.0) named.push({ name: c[iProper], ra: Number(c[iRa]) * 15, dec: Number(c[iDec]), mag, distPc: known ? dist : null, con: c[iCon], bf: c[iBf].trim() });
  }
  rows.sort((a, b) => a.mag - b.mag);
  // Record layout (little-endian, 24 bytes): x, y, z in parsecs (ICRS, float32); apparent mag, absolute mag (float32); r, g, b, flags (uint8).
  const buf = Buffer.alloc(rows.length * 24);
  rows.forEach((r, i) => {
    const o = i * 24;
    buf.writeFloatLE(r.pos[0], o); buf.writeFloatLE(r.pos[1], o + 4); buf.writeFloatLE(r.pos[2], o + 8);
    buf.writeFloatLE(r.mag, o + 12); buf.writeFloatLE(r.abs, o + 16);
    buf.writeUInt8(r.rgb[0], o + 20); buf.writeUInt8(r.rgb[1], o + 21); buf.writeUInt8(r.rgb[2], o + 22); buf.writeUInt8(r.known ? 1 : 0, o + 23);
  });
  await writeFile(binPath, buf);
  await writeFile(join(SKY, 'stars.json'), JSON.stringify({
    source: 'HYG Database v4.4, https://codeberg.org/astronexus/hyg (CC BY-SA 4.0)',
    magLimit: MAG_LIMIT, count: rows.length, withoutDistance: rows.filter((r) => !r.known).length,
    recordBytes: 24, layout: 'x,y,z pc float32; mag, absmag float32; r,g,b,flags uint8 (flags bit0 = distance known)',
    named: named.sort((a, b) => a.mag - b.mag),
  }));
  console.log(`  wrote data/sky/stars.bin (${rows.length} stars, ${rows.filter((r) => !r.known).length} without a distance)`);
}

async function constellations() {
  console.log('constellations');
  const out = join(SKY, 'constellations.json');
  if (existsSync(out) && !FORCE) return;
  // d3-celestial (BSD 3-Clause, (c) Olaf Frohn). J2000 degrees; RA is stored as longitude in -180..180.
  const base = 'https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data';
  const lines = JSON.parse(await readFile(await download(`${base}/constellations.lines.json`, 'd3_constellations.lines.json'), 'utf8'));
  const names = JSON.parse(await readFile(await download(`${base}/constellations.json`, 'd3_constellations.json'), 'utf8'));
  const ra = (lon) => (lon < 0 ? lon + 360 : lon);
  const round = (v) => Math.round(v * 1e4) / 1e4;
  const result = names.features.map((f) => {
    const l = lines.features.find((x) => x.id === f.id);
    return {
      id: f.id, name: f.properties.name, rank: Number(f.properties.rank),
      label: [round(ra(f.geometry.coordinates[0])), round(f.geometry.coordinates[1])],
      lines: l ? l.geometry.coordinates.map((seg) => seg.map(([lon, lat]) => [round(ra(lon)), round(lat)])) : [],
    };
  });
  await writeFile(out, JSON.stringify({ source: 'd3-celestial, https://github.com/ofrohn/d3-celestial (BSD 3-Clause)', constellations: result }));
  console.log(`  wrote data/sky/constellations.json (${result.length} constellations)`);
}

for (const d of [CACHE, TEX, SKY]) await mkdir(d, { recursive: true });
const groups = { textures, moons, deep, sky, stars, constellations };
for (const [name, fn] of Object.entries(groups)) {
  if (!want(name)) continue;
  try { await fn(); } catch (e) { console.error(`${name}: FAILED — ${e.message}`); process.exitCode = 1; }
}
