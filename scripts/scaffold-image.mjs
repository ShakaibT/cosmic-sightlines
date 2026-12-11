#!/usr/bin/env node
/**
 * Add or refresh one image in public/data/images/images.json from its STScI image page.
 *
 *   npm run scaffold:image -- https://www.stsci.edu/contents/media/images/<ID> [more urls...]
 *
 * What it does, per page:
 *   1. reads the title, "Fast Facts", credits, download list and Deep Zoom manifest link;
 *   2. downloads the smallest UNCROPPED JPG (cropped renditions carry broken astrometry) to
 *      public/images/<id>.jpg, which doubles as the preview;
 *   3. reads the astrometry (AVM tags in the JPG's XMP block): reference pixel, reference RA/Dec,
 *      pixel scale, rotation, reference dimensions, projection;
 *   4. reads the Deep Zoom manifest (full size, tile size, overlap, tile format);
 *   5. writes the entry. Anything under "curated" in an existing entry is kept untouched: that is
 *      where hand-checked values go (own-words summary, literature distance). "observation" is
 *      also kept; fill it with `npm run fetch:exposures`.
 *
 * Nothing is guessed: a field that cannot be read is written as null and reported.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = join(ROOT, 'public', 'data', 'images', 'images.json');
const PREVIEWS = join(ROOT, 'public', 'images');
const UA = { 'user-agent': 'roman-sky-scaffold/1.0' };

const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&minus;/g, '-').replace(/&ndash;/g, '–').replace(/&nbsp;/g, ' ').replace(/&#39;|&rsquo;|&#x27;/g, '’').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const between = (t, a, b) => { const i = t.indexOf(a); if (i < 0) return null; const j = b ? t.indexOf(b, i + a.length) : -1; return t.slice(i + a.length, j < 0 ? undefined : j).trim() || null; };

function sexagesimal(s, hours) {
  if (!s) return null;
  const clean = s.replace(/[\u2212\u2013\u2014\u2010]/g, '-').trim();
  const m = clean.split(':').map(Number);
  if (m.some(Number.isNaN)) return null;
  const sign = clean.startsWith('-') ? -1 : 1;
  const v = Math.abs(m[0]) + (m[1] ?? 0) / 60 + (m[2] ?? 0) / 3600;
  return sign * v * (hours ? 15 : 1);
}

/** AVM values from the XMP packet embedded in a JPG. */
function readAvm(buf) {
  const s = buf.toString('latin1');
  const a = s.indexOf('<x:xmpmeta'), b = s.indexOf('</x:xmpmeta>');
  if (a < 0 || b < 0) return null;
  const xmp = s.slice(a, b);
  const seq = (tag) => { const m = new RegExp(`<avm:${tag}>([\\s\\S]*?)</avm:${tag}>`).exec(xmp); return m ? [...m[1].matchAll(/<rdf:li[^>]*>([^<]*)<\/rdf:li>/g)].map((x) => x[1].trim()) : null; };
  const one = (tag) => { const m = new RegExp(`<avm:${tag}>([^<]*)</avm:${tag}>`).exec(xmp) ?? new RegExp(`avm:${tag}="([^"]*)"`).exec(xmp); return m ? m[1].trim() : null; };
  const nums = (tag) => seq(tag)?.map(Number) ?? null;
  const num = (tag) => { const v = one(tag); return v === null ? null : Number(v); };
  return {
    coordinateFrame: one('Spatial.CoordinateFrame'), equinox: one('Spatial.Equinox'), projection: one('Spatial.CoordsystemProjection'),
    quality: one('Spatial.Quality'), referenceValue: nums('Spatial.ReferenceValue'), referenceDimension: nums('Spatial.ReferenceDimension'),
    referencePixel: nums('Spatial.ReferencePixel'), scale: nums('Spatial.Scale'), rotation: num('Spatial.Rotation'),
  };
}

async function scaffold(url, manifest) {
  const html = await (await fetch(url, { headers: UA })).text();
  const pageId = url.replace(/\/$/, '').split('/').pop();
  const title = text(/<title>([^<|]*)/.exec(html)?.[1] ?? '');
  const id = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const body = text(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ''));

  const downloads = [...html.matchAll(/<a[^>]*href="(\/\/stsci-opo\.org\/STScI-[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => {
    const label = text(m[2]);
    const d = /(\d+)\s*[xX]\s*(\d+)/.exec(label);
    return { url: `https:${m[1]}`, label, width: d ? +d[1] : 0, height: d ? +d[2] : 0, cropped: /cropped/i.test(label), jpg: /\.jpg$/i.test(m[1]) };
  });
  const dzi = /https:\/\/stsci-opo\.org\/(STScI-[A-Z0-9]+)\/manifest\.dzi/.exec(html);
  const facts = between(body, 'Fast Facts About The Object', 'Fast Facts Help') ?? '';
  const fact = (a, b) => between(facts, a, b);

  // Candidates: uncropped JPGs, smallest first. The first one whose astrometry reads cleanly wins.
  const candidates = downloads.filter((d) => d.jpg && !d.cropped && d.width).sort((a, b) => a.width - b.width);
  let avm = null, preview = null, bytes = null;
  for (const c of candidates.slice(0, 3)) {
    const buf = Buffer.from(await (await fetch(c.url, { headers: UA })).arrayBuffer());
    const a = readAvm(buf);
    if (a?.referenceValue?.length === 2 && a.referencePixel?.length === 2 && a.scale?.length === 2 && a.referenceDimension?.length === 2 && a.rotation !== null) { avm = a; preview = c; bytes = buf; break; }
    console.warn(`  ${id}: no complete astrometry in "${c.label}", trying the next rendition`);
  }
  if (!avm) throw new Error(`${id}: no uncropped JPG with complete AVM astrometry`);
  await mkdir(PREVIEWS, { recursive: true });
  // STScI's file is near-lossless and several megabytes; the preview only needs to look right as a card in the scene.
  await sharp(bytes).jpeg({ quality: 88, mozjpeg: true }).toFile(join(PREVIEWS, `${id}.jpg`));
  await sharp(bytes).resize(192, 192, { fit: 'cover' }).jpeg({ quality: 80 }).toFile(join(PREVIEWS, `${id}_thumb.jpg`));

  let tiles = null;
  if (dzi) {
    const xml = await (await fetch(dzi[0], { headers: UA })).text();
    const g = (re) => re.exec(xml)?.[1];
    tiles = { stsciId: dzi[1], format: g(/Format="([^"]+)"/), tileSize: +g(/TileSize="(\d+)"/), overlap: +g(/Overlap="(\d+)"/), width: +g(/Width="(\d+)"/), height: +g(/Height="(\d+)"/), mirroredMaxLevel: null };
  }

  const prev = manifest.images.find((i) => i.id === id);
  if (prev?.tiles && tiles) tiles.mirroredMaxLevel = prev.tiles.mirroredMaxLevel ?? null;
  const entry = {
    id, title, kind: 'image', telescope: 'Roman', pageUrl: url, pageId,
    releaseDate: between(body, 'Release Date', 'Permissions'),
    preview: { file: `/images/${id}.jpg`, thumb: `/images/${id}_thumb.jpg`, width: preview.width, height: preview.height, sourceUrl: preview.url },
    /** Astrometry as published in the image's AVM tags. Pixel values refer to referenceDimension. */
    wcs: {
      frame: avm.coordinateFrame, projection: avm.projection, quality: avm.quality,
      referenceDimension: avm.referenceDimension, referencePixel: avm.referencePixel,
      referenceValue: avm.referenceValue, scale: avm.scale, rotation: avm.rotation,
    },
    tiles,
    release: {
      objectName: fact('Object Name', 'Object Description'), objectDescription: fact('Object Description', 'R.A. Position'),
      ra: sexagesimal(fact('R.A. Position', 'Dec. Position'), true), dec: sexagesimal(fact('Dec. Position', 'Constellation'), false),
      constellation: fact('Constellation', 'Distance'), distance: fact('Distance', 'Dimensions'), dimensions: fact('Dimensions', 'About The Data'),
      exposureDates: fact('Exposure Dates', 'Filters'), filters: fact('Filters', 'About The Image')?.split(/,\s*/) ?? null,
      colours: between(facts, 'the assigned colors are:', null),
      credit: between(body, 'Credits Image', 'Image Processing'), imageProcessing: between(body, 'Image Processing', 'Writer'),
    },
    program: /proposal:\s*(\d+)/.exec(facts)?.[1] ?? null,
    instrument: fact('Instrument', 'Exposure Dates'),
    observation: prev?.observation ?? null,
    curated: prev?.curated ?? {},
  };
  const missing = Object.entries({ ...entry.release, program: entry.program, tiles: entry.tiles }).filter(([, v]) => v === null).map(([k]) => k);
  console.log(`${id}: ${preview.width}x${preview.height} preview, reference grid ${avm.referenceDimension.join('x')}, rotation ${avm.rotation}, tiles ${tiles ? `${tiles.width}x${tiles.height} ${tiles.format}` : 'none'}${missing.length ? `; MISSING: ${missing.join(', ')}` : ''}`);
  const i = manifest.images.findIndex((x) => x.id === id);
  if (i >= 0) manifest.images[i] = entry; else manifest.images.push(entry);
}

const urls = process.argv.slice(2);
if (!urls.length) { console.error('usage: npm run scaffold:image -- <STScI image page url> [...]'); process.exit(1); }
let manifest;
try { manifest = JSON.parse(await readFile(MANIFEST, 'utf8')); } catch { manifest = { note: 'Generated by scripts/scaffold-image.mjs; edit only the "curated" blocks by hand.', images: [] }; }
for (const u of urls) await scaffold(u, manifest);
await mkdir(dirname(MANIFEST), { recursive: true });
await writeFile(MANIFEST, JSON.stringify(manifest, null, 2));
