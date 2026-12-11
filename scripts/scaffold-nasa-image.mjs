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
/** 512-pixel tiles keep the file count of twenty full-size pictures inside the host's 20,000-file limit. */
const TILE = 512, OVERLAP = 1, TILE_QUALITY = 82;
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

/** Sky position (degrees) of the centre of an AVM grid: gnomonic projection, same arithmetic as src/images/wcs.ts. */
function avmCentre(a) {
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
  const colours = /assigned colors are:\s*(.*)$/.exec(text(/Color Info<\/span>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? ''))?.[1] ?? null;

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
    licence: /^ESA\/(Webb|Hubble)/.test(credit ?? '') ? 'Creative Commons Attribution 4.0 International License' : null,
    // The full-resolution file itself (lossless where NASA offers a TIFF or PNG), then NASA's image service as a fallback.
    pixels: [full.url, full.url.replace('/content/dam/science/', '/dynamicimage/assets/science/').split('/jcr:content')[0] + `?w=${side}&h=${side}&fit=clip&fm=jpg&q=95`, avmFrom.url],
    released: /"datePublished":"([^"]+)"/.exec(html)?.[1] ?? null,
    release: {
      objectName: facts['Object Name'] ?? null, objectDescription: facts['Object Description'] ?? null,
      ra: sexagesimal(facts['R.A. Position'], true), dec: sexagesimal(facts['Dec. Position'], false), constellation: facts['Constellation'] ?? null, distance: facts['Distance'] ?? null, dimensions: facts['Dimensions'] ?? null,
      exposureDates: facts['Exposure Dates'] ?? null, filters: facts['Filters']?.split(/,\s*|;\s*/) ?? null, colours, credit, imageProcessing,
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
    title: esaText(j.Title), avm, avmFrom: 'ESA archive record', full: { width: W, height: H, url: formats.large ?? formats.original }, licence: esaText(j.Rights),
    approximate: /simbad|expected|approx/i.test(notes ?? '') ? notes : null,
    // 'large' is the full picture as a JPG; 'publicationjpg' is a 4000-pixel copy that only exists for bigger originals.
    // 'large' is the full picture as a JPG.
    pixels: [formats.large].filter(Boolean),
    released: j.Date ?? null,
    release: {
      objectName: uniq(j['Subject.Name']).join(', ') || null, objectDescription: null, ra: null, dec: null, constellation: null,
      distance: j.Distance?.[0] ? `${Number(j.Distance[0]).toLocaleString('en-US')} light-years${esaText(j['Distance.Notes']) ? ` (${esaText(j['Distance.Notes'])})` : ''}` : null, dimensions: null,
      exposureDates: null, filters: uniq(j['Spectral.Bandpass']), colours: bands.join(', ') || null, credit: esaText(j.Credit), imageProcessing: null,
    },
    program: null, instrument: uniq(j.Instrument).join(', ') || null,
  };
}

async function scaffold(telescope, id, url, manifest, probe) {
  const src = /esa(hubble|webb)\.org/.test(url) ? await fromEsa(id, url) : await fromNasa(id, url);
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
  const { avm, full } = src;
  if (avm.projection !== 'TAN') { console.log(`SKIP ${id}: projection ${avm.projection}`); return false; }
  const centre = avmCentre(avm);
  const fieldDeg = Math.hypot(avm.referenceDimension[0], avm.referenceDimension[1]) * Math.abs(avm.scale[1]);
  const sep = src.release.ra !== null && src.release.dec !== null ? separationDeg(centre, src.release) : null;
  const dates = parseExposureDates(src.release.exposureDates);
  console.log(`${id}: "${src.title}" ${full.width}x${full.height}, field ${(fieldDeg * 60).toFixed(1)}′ diag, centre RA ${centre.ra.toFixed(4)} Dec ${centre.dec.toFixed(4)}, rot ${avm.rotation.toFixed(1)}, ${sep === null ? 'no separate position to check against' : `${(sep * 60).toFixed(2)}′ from the page's position`}, quality ${avm.quality}${src.approximate ? ' (APPROXIMATE)' : ''}, dates "${src.release.exposureDates ?? '—'}" -> ${dates ? `${dates.mjdStart}..${dates.mjdEnd}` : 'none'}, credit "${src.release.credit}"`);
  if (sep !== null && sep > Math.max(fieldDeg, 0.05)) { console.log(`SKIP ${id}: astrometry centre is ${sep.toFixed(3)}° from the page's stated position, more than the image is wide`); return false; }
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
    const im = sharp(file, { limitInputPixels: false }).flatten({ background: '#000' }).toColourspace('srgb');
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
  await open().jpeg({ quality: TILE_QUALITY, mozjpeg: true }).tile({ size: TILE, overlap: OVERLAP, layout: 'dz', depth: 'onepixel' }).toFile(join(tmp, 'p'));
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
    published: { referenceDimension: avm.referenceDimension, referencePixel: avm.referencePixel, scale: avm.scale, from: src.avmFrom },
    approximate: src.approximate,
    ...(src.fileRotation !== undefined ? { corrected: `The picture file gives its rotation as ${src.fileRotation.toFixed(2)}°, which lays it on the sky the wrong way round; ESA's archive record gives ${avm.rotation.toFixed(2)}°, which matches the sky survey.` } : {}),
  };
  const prev = manifest.images.find((i) => i.id === id);
  const entry = {
    id, title: src.title, kind: 'image', telescope, pageUrl: url, releaseDate: src.released, licence: src.licence,
    preview: { file: `/images/${id}.jpg`, thumb: `/images/${id}_thumb.jpg`, width: pv.width, height: pv.height, sourceUrl: full.url },
    wcs,
    tiles: { local: true, rev: new Date().toISOString().slice(0, 16).replace(/\D/g, ''), stsciId: '', format: 'jpeg', tileSize: TILE, overlap: OVERLAP, width: W, height: H, mirroredMaxLevel: Math.ceil(Math.log2(Math.max(W, H))) },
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
  if (!['JWST', 'Hubble'].includes(telescope) || !args.length || args.some((a) => !/^[a-z0-9-]+=https:\/\/(science\.nasa\.gov\/asset|esahubble\.org\/images|esawebb\.org\/images)\//.test(a))) { console.error('usage: npm run scaffold:nasa -- [--probe] <JWST|Hubble> <id>=<https://science.nasa.gov/asset/... | https://esahubble.org/images/<id>/> [...]'); process.exit(1); }
  const manifest = JSON.parse(await readFile(MANIFEST, 'utf8'));
  for (const a of args) {
    const [id, url] = [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)];
    try { if (await scaffold(telescope, id, url, manifest, probe) && !probe) await writeFile(MANIFEST, JSON.stringify(manifest, null, 2)); } catch (e) { console.log(`FAIL ${id}: ${e.message}`); }
  }
  if (!probe) await writeFile(MANIFEST, JSON.stringify(manifest, null, 2));
}
