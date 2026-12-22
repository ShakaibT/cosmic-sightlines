#!/usr/bin/env node
/**
 * Add or refresh JWST and Hubble images in public/data/images/images.json from their NASA Science
 * asset pages (where webbtelescope.org and hubblesite.org image pages now redirect).
 *
 *   npm run scaffold:nasa -- [--probe] <JWST|Hubble> <id>=<https://science.nasa.gov/asset/...> [...]
 *
 * These pages differ from Roman's STScI pages in one way that matters: there is no Deep Zoom tile
 * set to borrow. So, per page, this script:
 *   1. reads the title, the "About the Object / About the Data" facts, the credit and the downloads;
 *   2. reads the astrometry (AVM tags in the XMP block) from the smallest uncropped rendition that
 *      carries it, and checks it against the page's own R.A./Dec.;
 *   3. fetches the picture at full resolution (NASA's largest download, or ESA's full-size JPG) and
 *      cuts it into this app's own tile pyramid under public/pyramids/<id>/ (same layout as STScI's);
 *   4. rescales the astrometry to that pyramid's pixel grid and writes the entry.
 *
 * Nothing is guessed: a page with no usable astrometry is reported and skipped. `--probe` stops after
 * step 2 and writes nothing. "curated" blocks in existing entries are kept.
 */
import { createWriteStream } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = join(ROOT, 'public', 'data', 'images', 'images.json');
const PREVIEWS = join(ROOT, 'public', 'images');
const PYRAMIDS = join(ROOT, 'public', 'pyramids');
const UA = { 'user-agent': 'cosmic-sightlines-scaffold/1.0' };
/**
 * Pictures are stored at full resolution: the deepest tile level is the published picture pixel for pixel.
 * MAX_SIDE (environment variable) caps the long side for a quick trial run.
 */
const MAX_SIDE = Number(process.env.MAX_SIDE) || Infinity;
/**
 * Tile size. The host takes 20,000 files a version, and tile count is what fills it. The first 43 pictures
 * were cut into 512-pixel tiles; from the December 2026 catalog growth on, a new picture is cut into
 * 1024-pixel tiles (a quarter of the files for the same pixels). A picture that is cut again keeps the
 * tile size it has, unless TILE in the environment says otherwise.
 */
const NEW_TILE = 1024, OVERLAP = 1, TILE_QUALITY = 82;
/**
 * Coarsest level kept. Deep Zoom writes every level down to a single pixel; nothing in the app asks for
 * one below level 7 (at most 128 pixels on the long side: the sky's "floor" tile and the viewer's first).
 */
const MIN_LEVEL = 7;
const SCRATCH = process.env.SCRATCH || tmpdir();

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&minus;|&#8722;/g, '-').replace(/&ndash;|&#8211;/g, '–').replace(/&nbsp;|&#160;/g, ' ').replace(/&#0?39;|&rsquo;|&lsquo;|&#x27;|&#8217;|&#8216;/g, '’').replace(/&#8220;|&#8221;|&quot;/g, '"').replace(/&#215;|&times;/g, '×');
const text = (s) => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function sexagesimal(s, hours) {
  if (!s) return null;
  const clean = s.replace(/[−–—‐]/g, '-').replace(/[hmd°′'](?=\s*\d)/g, ':').replace(/[s″"]/g, '').replace(/\s+/g, '').trim();
  const m = clean.split(':').map(Number);
  if (!m.length || m.some(Number.isNaN)) return null;
  const sign = clean.startsWith('-') ? -1 : 1;
  const v = Math.abs(m[0]) + (m[1] ?? 0) / 60 + (m[2] ?? 0) / 3600;
  return sign * v * (hours ? 15 : 1);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const month = (s) => MONTHS.indexOf(s.slice(0, 3).toLowerCase());
const mjd = (y, m, d) => Date.UTC(y, m, d) / 86400000 + 40587;
/**
 * First and last day named in a page's "Exposure Dates" text, as MJD (UTC) at the start of the first
 * day and the end of the last. Month-only dates count as the whole month. Null if nothing parses.
 */
export function parseExposureDates(s) {
  if (!s) return null;
  const t = s.replace(/[–—]/g, '-');
  const spans = [];
  const used = [];
  const take = (re, f) => { for (const m of t.matchAll(re)) { if (used.some(([a, b]) => m.index < b && m.index + m[0].length > a)) continue; const r = f(m); if (r) { spans.push(r); used.push([m.index, m.index + m[0].length]); } } };
  // "3 June 2022", "19-20 October 2026"
  take(/(\d{1,2})(?:\s*-\s*(\d{1,2}))?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})/g, (m) => month(m[3]) < 0 ? null : [mjd(+m[4], month(m[3]), +m[1]), mjd(+m[4], month(m[3]), +(m[2] ?? m[1])) + 1]);
  // "June 3, 2022", "April 1-2, 2015"
  take(/([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:\s*-\s*(\d{1,2}))?,\s*(\d{4})/g, (m) => month(m[1]) < 0 ? null : [mjd(+m[4], month(m[1]), +m[2]), mjd(+m[4], month(m[1]), +(m[3] ?? m[2])) + 1]);
  // "September 2014"
  take(/([A-Za-z]{3,9})\.?,?\s+(\d{4})/g, (m) => month(m[1]) < 0 ? null : [mjd(+m[2], month(m[1]), 1), mjd(+m[2], month(m[1]) + 1, 1)]);
  if (!spans.length) return null;
  return { mjdStart: Math.min(...spans.map((x) => x[0])), mjdEnd: Math.max(...spans.map((x) => x[1])) };
}

/** AVM values from an XMP packet embedded in a JPG, PNG or TIFF. */
function readAvm(buf) {
  const s = buf.toString('latin1');
  const a = s.indexOf('<x:xmpmeta'), b = s.indexOf('</x:xmpmeta>');
  if (a < 0 || b < 0) return null;
  const xmp = s.slice(a, b);
  const seq = (tag) => { const m = new RegExp(`<avm:${tag}>([\\s\\S]*?)</avm:${tag}>`).exec(xmp); return m ? [...m[1].matchAll(/<rdf:li[^>]*>([^<]*)<\/rdf:li>/g)].map((x) => x[1].trim()) : null; };
  const one = (tag) => { const m = new RegExp(`<avm:${tag}>([^<]*)</avm:${tag}>`).exec(xmp) ?? new RegExp(`avm:${tag}="([^"]*)"`).exec(xmp); return m ? m[1].trim() : null; };
  const nums = (tag) => seq(tag)?.map(Number) ?? null;
  const num = (tag) => { const v = one(tag); return v === null ? null : Number(v); };
  const avm = {
    coordinateFrame: one('Spatial.CoordinateFrame'), projection: one('Spatial.CoordsystemProjection'), quality: one('Spatial.Quality'),
    referenceValue: nums('Spatial.ReferenceValue'), referenceDimension: nums('Spatial.ReferenceDimension'),
    referencePixel: nums('Spatial.ReferencePixel'), scale: nums('Spatial.Scale'), rotation: num('Spatial.Rotation'),
    proposal: seq('ProposalID') ?? (one('ProposalID') ? [one('ProposalID')] : null),
  };
  const ok = avm.referenceValue?.length === 2 && avm.referencePixel?.length === 2 && avm.scale?.length === 2 && avm.referenceDimension?.length === 2 && avm.rotation !== null && ![...avm.referenceValue, ...avm.referencePixel, ...avm.scale, ...avm.referenceDimension, avm.rotation].some((v) => !Number.isFinite(v)) && avm.scale[1] !== 0;
  return ok ? avm : null;
}

/** Sky position (degrees) of the center of an AVM grid: gnomonic projection, same arithmetic as src/images/wcs.ts. */
function avmCenter(a) {
  const D = Math.PI / 180;
  const [W, H] = a.referenceDimension;
  const dx = W / 2 + 0.5 - a.referencePixel[0], dy = H - H / 2 + 0.5 - a.referencePixel[1];
  const c = Math.cos(a.rotation * D), s = Math.sin(a.rotation * D), s1 = a.scale[0] * D, s2 = a.scale[1] * D;
  const xi = s1 * c * dx - s2 * s * dy, eta = s1 * s * dx + s2 * c * dy;
  const ra = a.referenceValue[0] * D, dec = a.referenceValue[1] * D;
  const r0 = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)], e = [-Math.sin(ra), Math.cos(ra), 0], n = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)];
  const v = [0, 1, 2].map((i) => r0[i] + xi * e[i] + eta * n[i]);
  const l = Math.hypot(...v);
  return { ra: ((Math.atan2(v[1], v[0]) / D) + 360) % 360, dec: Math.asin(v[2] / l) / D };
}
const separationDeg = (a, b) => { const D = Math.PI / 180; return Math.acos(Math.min(1, Math.sin(a.dec * D) * Math.sin(b.dec * D) + Math.cos(a.dec * D) * Math.cos(b.dec * D) * Math.cos((a.ra - b.ra) * D))) / D; };

const get = async (url) => { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`); return Buffer.from(await r.arrayBuffer()); };

/** What a NASA Science asset page says about its image. Returns null (after reporting why) if it cannot be placed. */
async function fromNasa(id, url) {
  const html = (await get(url)).toString('utf8');
  const title = text(/<title>([^<]*)/.exec(html)?.[1] ?? '').replace(/\s*-\s*NASA Science$/, '');
  const facts = {};
  for (const m of html.matchAll(/stma-tooltip cursor-pointer">([^<]+)<div class="stma-tooltiptext">[\s\S]*?<\/div><\/div><\/div><div class="[^"]*color-spacesuit-white-important">([\s\S]*?)<\/div>/g)) facts[text(m[1])] ??= text(m[2]);
  const downloads = [...html.matchAll(/stma-download-name">([^<]*)<\/div>[\s\S]*?<a href="([^"]+)"/g)].map((m) => {
    const label = text(m[1]);
    const d = /(\d[\d,]*)\s*[×xX]\s*(\d[\d,]*)/.exec(label);
    return { label, url: decode(m[2]), width: d ? +d[1].replace(/,/g, '') : 0, height: d ? +d[2].replace(/,/g, '') : 0, ext: /\.([a-z]+)$/i.exec(decode(m[2]).split('?')[0])?.[1]?.toLowerCase() };
  }).filter((d) => d.width && /^(png|jpg|jpeg|tif|tiff)$/.test(d.ext ?? '') && !/compass|annotat|label|crop|thumb/i.test(d.label));
  if (!downloads.length) throw new Error('no image downloads listed on the page');
  const body = text(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ''));
  const creditAll = /Image Credit\s+(.*?)\s+Related Terms/.exec(body)?.[1] ?? /Credit\s+(?:Image:\s*)?(.*?)\s+Downloads/.exec(body)?.[1] ?? null;
  const [credit, imageProcessing = null] = creditAll ? creditAll.split(/;?\s*Image Processing(?: Credit)?:?\s*/) : [null];
  const colors = /assigned colors are:\s*(.*)$/.exec(text(/Color Info<\/span>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? ''))?.[1] ?? null;

  // Astrometry: smallest rendition first (a few megabytes); the huge originals are not downloaded for this.
  const full = [...downloads].sort((a, b) => b.width - a.width)[0];
  let avm = null, avmFrom = null;
  for (const d of [...downloads].sort((a, b) => a.width - b.width)) {
    if (d.width > 9000) break;
    const a = readAvm(await get(d.url));
    if (!a) continue;
    if (Math.abs((a.referenceDimension[0] / a.referenceDimension[1]) / (d.width / d.height) - 1) > 0.01) { console.warn(`  ${id}: "${d.label}" has astrometry for a different shape (cropped), skipped`); continue; }
    avm = a; avmFrom = d; break;
  }
  if (!avm) { console.log(`SKIP ${id}: no rendition with complete astrometry (${downloads.map((d) => d.label).join(' | ')})`); return null; }
  const side = Math.max(full.width, full.height);
  return {
    title, avm, avmFrom: avmFrom.label, full, approximate: null,
    // Pictures credited first to ESA/Webb or ESA/Hubble are ESA's, released under CC BY 4.0 (esawebb.org/copyright, esahubble.org/copyright).
    license: /^ESA\/(Webb|Hubble)/.test(credit ?? '') ? 'Creative Commons Attribution 4.0 International License' : null,
    // The full-resolution file itself (lossless where NASA offers a TIFF or PNG), then NASA's image service as a fallback.
    pixels: [full.url, full.url.replace('/content/dam/science/', '/dynamicimage/assets/science/').split('/jcr:content')[0] + `?w=${side}&h=${side}&fit=clip&fm=jpg&q=95`, avmFrom.url],
    released: /"datePublished":"([^"]+)"/.exec(html)?.[1] ?? null,
    release: {
      objectName: facts['Object Name'] ?? null, objectDescription: facts['Object Description'] ?? null,
      ra: sexagesimal(facts['R.A. Position'], true), dec: sexagesimal(facts['Dec. Position'], false), constellation: facts['Constellation'] ?? null, distance: facts['Distance'] ?? null, dimensions: facts['Dimensions'] ?? null,
      exposureDates: facts['Exposure Dates'] ?? null, filters: facts['Filters']?.split(/,\s*|;\s*/) ?? null, colors, credit, imageProcessing,
    },
    program: avm.proposal?.join(', ') || null, instrument: facts['Instrument'] ?? null,
  };
}

/** ESA's archive writes text fields as Python byte-string literals ("b'...'"); this recovers the text. */
function esaText(v) {
  if (typeof v !== 'string') return v ?? null;
  const m = /^b(['"])([\s\S]*)\1$/.exec(v);
  if (!m) return v;
  const bytes = [];
  const t = m[2];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\' && t[i + 1] === 'x') { bytes.push(parseInt(t.slice(i + 2, i + 4), 16)); i += 3; }
    else if (t[i] === '\\' && (t[i + 1] === "'" || t[i + 1] === '"' || t[i + 1] === '\\')) { bytes.push(t.charCodeAt(i + 1)); i += 1; }
    else if (t[i] === '\\' && t[i + 1] === 'n') { bytes.push(32); i += 1; }
    else bytes.push(...Buffer.from(t[i], 'utf8'));
  }
  return Buffer.from(bytes).toString('utf8').replace(/\s+/g, ' ').trim() || null;
}

/** What ESA/Hubble's (or ESA/Webb's) image archive says: `https://esahubble.org/images/<id>/api/json/`. */
async function fromEsa(id, url) {
  const j = JSON.parse((await get(url.replace(/\/?$/, '/') + 'api/json/')).toString('utf8'));
  const n = (k) => (Array.isArray(j[k]) ? j[k].map(Number) : null);
  const avm = {
    coordinateFrame: j['Spatial.CoordinateFrame'] ?? null, projection: j['Spatial.CoordsystemProjection'] ?? null, quality: j['Spatial.Quality'] ?? null,
    referenceValue: n('Spatial.ReferenceValue'), referenceDimension: n('Spatial.ReferenceDimension'), referencePixel: n('Spatial.ReferencePixel'), scale: n('Spatial.Scale'),
    rotation: j['Spatial.Rotation'] === undefined || j['Spatial.Rotation'] === null || j['Spatial.Rotation'] === '' ? null : Number(j['Spatial.Rotation']),
  };
  const ok = [avm.referenceValue, avm.referenceDimension, avm.referencePixel, avm.scale].every((a) => a?.length === 2 && a.every(Number.isFinite)) && Number.isFinite(avm.rotation) && avm.scale[1] !== 0;
  if (!ok) { console.log(`SKIP ${id}: ESA's record has no complete astrometry`); return null; }
  const formats = typeof j.formats_url === 'object' && j.formats_url ? j.formats_url : Object.fromEntries([...String(j.formats_url).matchAll(/'([a-z0-9_]+)': '([^']+)'/g)].map((m) => [m[1], m[2]]));
  const [W, H] = avm.referenceDimension;
  const notes = esaText(j['Spatial.Notes']);
  const uniq = (a) => [...new Set((a ?? []).filter(Boolean))];
  const bands = (j['Spectral.Bandpass'] ?? []).map((b, i) => b ? `${j['Spectral.ColorAssignment']?.[i] ?? '?'}: ${b}${j['Spectral.CentralWavelength']?.[i] ? ` (${j['Spectral.CentralWavelength'][i]} nm)` : ''}` : null).filter(Boolean);
  return {
    title: esaText(j.Title), avm, avmFrom: 'ESA archive record', full: { width: W, height: H, url: formats.large ?? formats.original }, license: esaText(j.Rights),
    approximate: /simbad|expected|approx/i.test(notes ?? '') ? notes : null,
    // 'large' is the full picture as a JPG; 'publicationjpg' is a 4000-pixel copy that only exists for bigger originals.
    // 'large' is the full picture as a JPG.
    pixels: [formats.large].filter(Boolean),
    released: j.Date ?? null,
    release: {
      objectName: uniq(j['Subject.Name']).join(', ') || null, objectDescription: null, ra: null, dec: null, constellation: null,
      distance: j.Distance?.[0] ? `${Number(j.Distance[0]).toLocaleString('en-US')} light-years${esaText(j['Distance.Notes']) && !/https?:/.test(esaText(j['Distance.Notes'])) ? ` (${esaText(j['Distance.Notes'])})` : ''}` : null, dimensions: null,
      exposureDates: null, filters: uniq(j['Spectral.Bandpass']), colors: bands.join(', ') || null, credit: esaText(j.Credit), imageProcessing: null,
    },
    program: null, instrument: uniq(j.Instrument).join(', ') || null,
  };
}

/**
 * What an AstroPix page says: `https://www.astropix.org/image/<provider>/<id>`. AstroPix (IPAC, with
 * Chandra, STScI, ESA and NOIRLab) republishes observatories' press pictures with their sky position,
 * color assignment, credit and use policy as labeled fields, the same for every observatory.
 */
export function parseAstropix(html) {
  const all = (prop) => [...html.matchAll(new RegExp(`<dd property='${prop.replace('.', '\\.')}'>([\\s\\S]*?)</dd>`, 'g'))].map((m) => text(m[1]));
  const one = (prop) => all(prop).find((v) => v) ?? null;
  const list = (prop) => (one(prop) ?? '').split(/,\s*/).filter(Boolean);
  const nums = (prop) => { const v = list(prop).map(Number); return v.length === 2 && v.every(Number.isFinite) ? v : null; };
  const rotation = one('avm:Spatial.Rotation');
  const avm = {
    coordinateFrame: one('avm:Spatial.CoordinateFrame'), projection: one('avm:Spatial.CoordsystemProjection'), quality: one('avm:Spatial.Quality'),
    referenceValue: nums('avm:Spatial.ReferenceValue'), referenceDimension: nums('avm:Spatial.ReferenceDimension'), referencePixel: nums('avm:Spatial.ReferencePixel'), scale: nums('avm:Spatial.Scale'),
    rotation: rotation === null || rotation === '' || !Number.isFinite(Number(rotation)) ? null : Number(rotation), proposal: null,
  };
  const original = /<li class='original'>[\s\S]*?\((\d+)\s*x\s*(\d+)\)[\s\S]*?<\/li>/.exec(html);
  const files = original ? [...original[0].matchAll(/<a href="([^"]+)"/g)].map((m) => decode(m[1])) : [];
  const policy = /Image Use Policy:\s*(?:<a href='([^']+)'[^>]*>)?\s*([^<]*)/.exec(html);
  const bands = list('avm:Spectral.Band'), colors = list('avm:Spectral.ColorAssignment'), facilities = list('avm:Facility'), instruments = list('avm:Instrument'), wavelengths = list('avm:Spectral.CentralWavelength');
  const uniq = (a) => [...new Set(a.filter(Boolean))];
  return {
    title: text(/<h1>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? '') || null,
    avm, complete: [avm.referenceValue, avm.referenceDimension, avm.referencePixel, avm.scale].every(Boolean) && avm.rotation !== null && avm.scale[1] !== 0,
    width: original ? +original[1] : 0, height: original ? +original[2] : 0, files,
    policy: policy ? (policy[1] ?? text(policy[2])) || null : null,
    credit: one('photoshop:Credit'), released: /<dt>Release Date<\/dt>\s*<dd>\s*([^<\s]+)/.exec(html)?.[1] ?? null,
    objectName: one('dc:subject'), lightYears: one('avm:Distance'), sourcePage: /<dd property='avm:ReferenceURL'>\s*<a href="([^"]+)"/.exec(html)?.[1] ?? null,
    facilities: uniq(facilities), instruments: uniq(instruments), bands: uniq(bands),
    // One entry per color layer: "Red: X-ray (0.74 nm)". The wavelength unit is AstroPix's (nanometres).
    layers: bands.map((b, i) => `${colors[i] ?? '?'}: ${facilities[i] && uniq(facilities).length > 1 ? `${facilities[i]} ` : ''}${b}${wavelengths[i] ? ` (${wavelengths[i]} nm)` : ''}`),
    startTime: one('avm:Temporal.StartTime'),
  };
}

/** License names for the use policies AstroPix pages point to; each was read on the date given in NOTICE.md. */
const POLICIES = [
  [/chandra\.harvard\.edu\/photo\/image_use/, 'No copyright claimed; used under NASA guidelines with credit (chandra.harvard.edu/photo/image_use.html)'],
  [/spitzer\.caltech\.edu|Public Domain/i, 'Any purpose without prior permission, with credit (spitzer.caltech.edu/page/image-use-policy)'],
  [/esa\.int/, 'CC BY-SA 3.0 IGO (esa.int/terms-and-conditions/terms-and-conditions-for-images-and-videos)'],
  [/Creative Commons Attribution 4\.0/i, 'Creative Commons Attribution 4.0 International License'],
];

/**
 * Image-processing credits that the picture's own release page gives and AstroPix's record leaves out.
 * euclid-horsehead: esa.int/ESA_Multimedia/Images/2023/11/Euclid_s_view_of_the_Horsehead_Nebula, read 2026-12-12.
 * euclid-ic-342, euclid-ngc-6822, euclid-ngc-6397, euclid-perseus: the same credit on each picture's page under
 * esa.int/ESA_Multimedia/Images/2023/11/ (Euclid_s_view_of_spiral_galaxy_IC_342, …_irregular_galaxy_NGC_6822,
 * …_globular_cluster_NGC_6397, …_the_Perseus_cluster_of_galaxies), read 2026-12-21.
 */
const EUCLID_ERO = 'J.-C. Cuillandre (CEA Paris-Saclay), G. Anselmi';
const PROCESSING = { 'euclid-horsehead': EUCLID_ERO, 'euclid-ic-342': EUCLID_ERO, 'euclid-ngc-6822': EUCLID_ERO, 'euclid-ngc-6397': EUCLID_ERO, 'euclid-perseus': EUCLID_ERO };
/**
 * Release dates where AstroPix's record is plainly a typing slip, from the publisher's own record.
 * rubin-seagull: AstroPix says 2126-10-21; noirlab.edu/public/images/noirlab2625a/api/json/ says 2026-10-22 (read 2026-12-12).
 */
const RELEASED = { 'rubin-seagull': '2026-10-22' };
/**
 * Records whose east-west pixel scale is written without its minus sign (east is to the left on a sky
 * picture, so the first scale value is negative). Taken as written, the picture lands mirrored. Each was
 * checked by marking a landmark's catalog position on the picture both ways (12 December 2026): only
 * with the sign restored does the landmark named here fall on it.
 */
const SIGN_RESTORED = {'chandra-carina': 'the star cluster Trumpler 14', 'chandra-tarantula': 'the supernova remnant N157B', 'chandra-whirlpool': 'the companion galaxy NGC 5195'};

async function fromAstropix(id, url) {
  const p = parseAstropix((await get(url)).toString('utf8'));
  if (!p.complete) { console.log(`SKIP ${id}: AstroPix has no complete sky position for this picture`); return null; }
  if (!p.files.length || !p.width) throw new Error('no full-size download listed on the page');
  const license = POLICIES.find(([re]) => re.test(p.policy ?? ''))?.[1] ?? null;
  if (!license) { console.log(`SKIP ${id}: use policy "${p.policy}" is not one that has been read and accepted`); return null; }
  if (!p.credit) { console.log(`SKIP ${id}: no credit line on the page`); return null; }
  const ly = p.lightYears && /^[\d,.]+$/.test(p.lightYears) ? `${p.lightYears} light-years` : null;
  return {
    title: p.title, avm: p.avm, avmFrom: `AstroPix record ${url}`, full: { width: p.width, height: p.height, url: p.files[0] }, license, approximate: null,
    // NOIRLab's originals are TIFFs of a gigabyte or more; its full-size JPG of the same picture is tried first.
    // ESA/Hubble's own full-size JPG ("large") likewise comes before AstroPix's copy of it.
    pixels: [...p.files.map((f) => /noirlab\.edu\/public\/resources\/image\/original\/([^/.]+)\.tif$/.exec(f)).filter(Boolean).map((m) => `https://noirlab.edu/public/media/archives/images/large/${m[1]}.jpg`), ...p.files.map((f) => /(?:spacetelescope|esahubble)\.org\/static\/archives\/images\/original\/([^/.]+)\.tif$/.exec(f)).filter(Boolean).map((m) => `https://cdn.esahubble.org/archives/images/large/${m[1]}.jpg`), ...p.files], released: RELEASED[id] ?? p.released,
    release: {
      objectName: p.objectName, objectDescription: null, ra: null, dec: null, constellation: null, distance: ly, dimensions: null,
      exposureDates: p.startTime || null, filters: p.bands, colors: p.layers.join(', ') || null, credit: p.credit, imageProcessing: PROCESSING[id] ?? null, sourcePage: p.sourcePage,
    },
    // The camera only; the telescope is named beside it. A facility is kept when it is not just the telescope's name (Rubin's Simonyi Survey Telescope).
    program: null, instrument: [p.facilities.filter((f) => !/^(Chandra|Spitzer|Euclid|Hubble)\b/.test(f)).join(', '), p.instruments.filter((i) => i !== 'None').join(', ')].filter(Boolean).join(' · ') || null,
  };
}

async function scaffold(telescope, id, url, manifest, probe) {
  const src = /astropix\.org/.test(url) ? await fromAstropix(id, url) : /esa(hubble|webb)\.org/.test(url) ? await fromEsa(id, url) : await fromNasa(id, url);
  if (!src) return false;
  // A hand-set second source for the astrometry (curated.astrometryFrom, an ESA archive page) replaces the
  // file's own where the file has been found wrong: Stephan's Quintet's NASA file is 180 degrees out.
  const second = manifest.images.find((i) => i.id === id)?.curated?.astrometryFrom;
  if (second) {
    const alt = await fromEsa(id, second);
    if (!alt || alt.avm.referenceDimension.join() !== src.avm.referenceDimension.join()) throw new Error(`second astrometry source ${second} does not describe the same ${src.avm.referenceDimension.join('x')} picture`);
    console.log(`  ${id}: astrometry from ${second} (rotation ${alt.avm.rotation}; the file says ${src.avm.rotation})`);
    src.fileRotation = src.avm.rotation; src.avm = { ...alt.avm, proposal: src.avm.proposal }; src.avmFrom = `ESA archive record ${second}`;
  }
  if (SIGN_RESTORED[id] && src.avm.scale[0] > 0) {
    src.avm = { ...src.avm, scale: [-src.avm.scale[0], src.avm.scale[1]] };
    src.corrected = `The source record gives the east–west pixel scale without its minus sign, which would lay the picture on the sky mirrored. With the sign restored, ${SIGN_RESTORED[id]} falls on its catalog position (checked by eye, 12 December 2026).`;
  }
  const { avm, full } = src;
  if (avm.projection !== 'TAN') { console.log(`SKIP ${id}: projection ${avm.projection}`); return false; }
  const center = avmCenter(avm);
  const fieldDeg = Math.hypot(avm.referenceDimension[0], avm.referenceDimension[1]) * Math.abs(avm.scale[1]);
  const sep = src.release.ra !== null && src.release.dec !== null ? separationDeg(center, src.release) : null;
  const dates = parseExposureDates(src.release.exposureDates);
  console.log(`${id}: "${src.title}" ${full.width}x${full.height}, field ${(fieldDeg * 60).toFixed(1)}′ diag, center RA ${center.ra.toFixed(4)} Dec ${center.dec.toFixed(4)}, rot ${avm.rotation.toFixed(1)}, ${sep === null ? 'no separate position to check against' : `${(sep * 60).toFixed(2)}′ from the page's position`}, quality ${avm.quality}${src.approximate ? ' (APPROXIMATE)' : ''}, dates "${src.release.exposureDates ?? '—'}" -> ${dates ? `${dates.mjdStart}..${dates.mjdEnd}` : 'none'}, credit "${src.release.credit}"`);
  if (sep !== null && sep > Math.max(fieldDeg, 0.05)) { console.log(`SKIP ${id}: astrometry center is ${sep.toFixed(3)}° from the page's stated position, more than the image is wide`); return false; }
  if (probe) return true;

  // The picture itself, at full size. It is streamed to disk: the largest are several hundred megabytes.
  await mkdir(SCRATCH, { recursive: true });
  const file = join(SCRATCH, `source-${id}`);
  let fetched = false;
  for (const u of src.pixels) {
    try {
      const r = await fetch(u, { headers: UA });
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${u}`);
      await pipeline(Readable.fromWeb(r.body), createWriteStream(file));
      const m = await sharp(file, { limitInputPixels: false }).metadata();
      if (Math.abs((m.width / m.height) / (full.width / full.height) - 1) > 0.01) throw new Error(`${u} is ${m.width}x${m.height}, not the shape of the ${full.width}x${full.height} original`);
      if (Math.max(m.width, m.height) < Math.min(MAX_SIDE, Math.max(full.width, full.height)) * 0.999) throw new Error(`${u} is only ${m.width}x${m.height}, smaller than the ${full.width}x${full.height} original`);
      fetched = true; break;
    } catch (e) { console.warn(`  ${id}: ${e.message}`); }
  }
  if (!fetched) throw new Error('no full-size picture could be fetched');
  const open = () => {
    const im = sharp(file, { limitInputPixels: false }).flatten({ background: '#000' }).toColorspace('srgb');
    return Number.isFinite(MAX_SIDE) ? im.resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true }) : im;
  };
  const sm = await sharp(file, { limitInputPixels: false }).metadata();
  const shrink = Math.min(1, MAX_SIDE / Math.max(sm.width, sm.height));
  const { width: W, height: H } = shrink < 1 ? (await open().jpeg({ quality: 50 }).toBuffer({ resolveWithObject: true })).info : sm;

  await mkdir(PREVIEWS, { recursive: true });
  await open().resize(2000, 2000, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 86, mozjpeg: true }).toFile(join(PREVIEWS, `${id}.jpg`));
  await sharp(join(PREVIEWS, `${id}.jpg`)).resize(192, 192, { fit: 'cover' }).jpeg({ quality: 80 }).toFile(join(PREVIEWS, `${id}_thumb.jpg`));
  const pv = await sharp(join(PREVIEWS, `${id}.jpg`)).metadata();

  const tmp = join(SCRATCH, `pyramid-${id}-${Date.now()}`);
  await mkdir(tmp, { recursive: true });
  const TILE = Number(process.env.TILE) || manifest.images.find((i) => i.id === id)?.tiles?.tileSize || NEW_TILE;
  await open().jpeg({ quality: TILE_QUALITY, mozjpeg: true }).tile({ size: TILE, overlap: OVERLAP, layout: 'dz', depth: 'onepixel' }).toFile(join(tmp, 'p'));
  for (let l = 0; l < MIN_LEVEL; l++) await rm(join(tmp, 'p_files', String(l)), { recursive: true, force: true });
  await rm(join(PYRAMIDS, id), { recursive: true, force: true });
  await mkdir(PYRAMIDS, { recursive: true });
  await cp(join(tmp, 'p_files'), join(PYRAMIDS, id), { recursive: true });
  await rm(tmp, { recursive: true, force: true });
  await rm(file, { force: true });

  await rm(join(PYRAMIDS, id, 'vips-properties.xml'), { force: true });

  // Astrometry on the stored grid: stored pixels per published reference pixel, along each axis
  // (they differ by a fraction of a pixel because the stored height is a whole number).
  const kx = W / avm.referenceDimension[0], ky = H / avm.referenceDimension[1];
  const wcs = {
    frame: avm.coordinateFrame, projection: avm.projection, quality: avm.quality,
    referenceDimension: [W, H], referencePixel: [(avm.referencePixel[0] - 0.5) * kx + 0.5, (avm.referencePixel[1] - 0.5) * ky + 0.5],
    referenceValue: avm.referenceValue, scale: [avm.scale[0] / kx, avm.scale[1] / ky], rotation: avm.rotation,
    published: { referenceDimension: avm.referenceDimension, referencePixel: avm.referencePixel, scale: src.corrected ? [-avm.scale[0], avm.scale[1]] : avm.scale, from: src.avmFrom },
    approximate: src.approximate,
    ...(src.corrected ? { corrected: src.corrected } : {}),
    ...(src.fileRotation !== undefined ? { corrected: `The picture file gives its rotation as ${src.fileRotation.toFixed(2)}°, which lays it on the sky the wrong way round; ESA's archive record gives ${avm.rotation.toFixed(2)}°, which matches the sky survey.` } : {}),
  };
  const prev = manifest.images.find((i) => i.id === id);
  const entry = {
    id, title: src.title, kind: 'image', telescope, pageUrl: url, releaseDate: src.released, license: src.license,
    preview: { file: `/images/${id}.jpg`, thumb: `/images/${id}_thumb.jpg`, width: pv.width, height: pv.height, sourceUrl: full.url },
    wcs,
    tiles: { local: true, rev: new Date().toISOString().slice(0, 16).replace(/\D/g, ''), stsciId: '', format: 'jpeg', tileSize: TILE, overlap: OVERLAP, width: W, height: H, minLevel: MIN_LEVEL, mirroredMaxLevel: Math.ceil(Math.log2(Math.max(W, H))) },
    original: { width: full.width, height: full.height },
    release: src.release, program: src.program, instrument: src.instrument,
    observation: null,
    dates: dates ? { ...dates, source: 'Exposure dates on the release page; whole days, not exact times' } : null,
    curated: prev?.curated ?? {},
  };
  const i = manifest.images.findIndex((x) => x.id === id);
  if (i >= 0) manifest.images[i] = entry; else manifest.images.push(entry);
  console.log(`  wrote ${W}x${H} pyramid, preview ${pv.width}x${pv.height}`);
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const probe = args[0] === '--probe' && !!args.shift();
  const telescope = args.shift();
  if (!['JWST', 'Hubble', 'Chandra', 'Spitzer', 'Euclid', 'Rubin'].includes(telescope) || !args.length || args.some((a) => !/^[a-z0-9-]+=https:\/\/(science\.nasa\.gov\/asset|esahubble\.org\/images|esawebb\.org\/images|www\.astropix\.org\/image)\//.test(a))) { console.error('usage: npm run scaffold:nasa -- [--probe] <JWST|Hubble|Chandra|Spitzer|Euclid|Rubin> <id>=<https://www.astropix.org/image/<provider>/<id> | https://science.nasa.gov/asset/... | https://esahubble.org/images/<id>/> [...]'); process.exit(1); }
  const manifest = JSON.parse(await readFile(MANIFEST, 'utf8'));
  for (const a of args) {
    const [id, url] = [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)];
    try { if (await scaffold(telescope, id, url, manifest, probe) && !probe) await writeFile(MANIFEST, JSON.stringify(manifest, null, 2)); } catch (e) { console.log(`FAIL ${id}: ${e.message}`); }
  }
  if (!probe) await writeFile(MANIFEST, JSON.stringify(manifest, null, 2));
}
