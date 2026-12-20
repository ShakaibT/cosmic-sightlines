#!/usr/bin/env node
/**
 * The Event Horizon Telescope's two pictures, cut square round the ring for the black hole close-up.
 *
 *   node scripts/build-eht.mjs
 *
 * Source: ESO's copies (eso1907a, M87*; eso2208-eht-mwa, Sagittarius A*), credit "EHT Collaboration",
 * Creative Commons Attribution 4.0. Changed here: cropped to a square centered on the ring, and resized.
 *
 * No scale is published for these press pictures, so the script measures the ring (the radius at which
 * the brightness, averaged round the center, peaks) and prints how many ring diameters wide the cut
 * square is. src/sky/blackholes.ts turns that into an angle with the published ring diameter.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PICTURES = [
  { id: 'sgra', url: 'https://cdn.eso.org/images/large/eso2208-eht-mwa.jpg' },
  { id: 'm87', url: 'https://cdn.eso.org/images/large/eso1907a.jpg' },
];
/** The cut square is this many ring diameters wide. */
const WIDTHS = 2.6, OUT = 1024;

await mkdir(join(ROOT, '.cache'), { recursive: true });
for (const p of PICTURES) {
  const cached = join(ROOT, '.cache', `eht_${p.id}.jpg`);
  let buf;
  try { buf = await readFile(cached); } catch {
    const res = await fetch(p.url);
    if (!res.ok) throw new Error(`${p.url}: HTTP ${res.status}`);
    buf = Buffer.from(await res.arrayBuffer());
    await writeFile(cached, buf);
  }
  const meta = await sharp(buf).metadata();
  // A small gray copy to measure on.
  const W = 800, k = W / meta.width, H = Math.round(meta.height * k);
  const g = await sharp(buf).resize(W, H).grayscale().raw().toBuffer();
  const at = (x, y) => g[y * W + x];
  // Center: the middle of everything at least a quarter as bright as the brightest point (the ring is lopsided, so not a plain brightness-weighted mean).
  let max = 0;
  for (const v of g) max = Math.max(max, v);
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (at(x, y) > max / 4) { sx += x; sy += y; n++; }
  let cx = sx / n, cy = sy / n, r = 0;
  // Refine: the center that makes the ring's peak radius the same in every direction.
  for (let pass = 0; pass < 6; pass++) {
    const peaks = [];
    for (let a = 0; a < 72; a++) {
      const ca = Math.cos((a * Math.PI) / 36), sa = Math.sin((a * Math.PI) / 36);
      let best = 0, bestR = 0;
      for (let rr = 2; rr < Math.min(W, H) / 2; rr += 0.5) {
        const x = Math.round(cx + ca * rr), y = Math.round(cy + sa * rr);
        if (x < 0 || y < 0 || x >= W || y >= H) break;
        if (at(x, y) > best) { best = at(x, y); bestR = rr; }
      }
      peaks.push([ca, sa, bestR]);
    }
    r = peaks.reduce((s, q) => s + q[2], 0) / peaks.length;
    cx += (2 * peaks.reduce((s, q) => s + q[0] * (q[2] - r), 0)) / peaks.length;
    cy += (2 * peaks.reduce((s, q) => s + q[1] * (q[2] - r), 0)) / peaks.length;
  }
  const side = Math.round((WIDTHS * 2 * r) / k), left = Math.round(cx / k - side / 2), top = Math.round(cy / k - side / 2);
  if (left < 0 || top < 0 || left + side > meta.width || top + side > meta.height) throw new Error(`${p.id}: the square does not fit the picture`);
  await sharp(buf).extract({ left, top, width: side, height: side }).resize(OUT, OUT).jpeg({ quality: 88 }).toFile(join(ROOT, 'public', 'textures', `eht_${p.id}.jpg`));
  console.log(`${p.id}: source ${meta.width} x ${meta.height}, ring center ${(cx / k).toFixed(0)}, ${(cy / k).toFixed(0)}, ring diameter ${((2 * r) / k).toFixed(0)} px (${((2 * r) / k / meta.width * 100).toFixed(1)}% of the width), square ${side} px = ${WIDTHS} ring diameters`);
}
