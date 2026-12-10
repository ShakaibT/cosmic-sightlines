#!/usr/bin/env node
/**
 * Mirror the official Deep Zoom tiles of each image in images.json into public/tiles/<id>/.
 * STScI serves the tiles without CORS headers, so WebGL cannot use them directly.
 *
 *   npm run mirror:tiles                      # all images, levels up to ~8192 px on the long side
 *   npm run mirror:tiles -- --max-px 16384    # deeper
 *   npm run mirror:tiles -- orion-nebula      # one image
 *
 * Deeper levels than the mirrored ones are fetched on demand through the dev-server proxy
 * (/stsci-tiles, see vite.config.ts). Existing files are skipped, so the script can be re-run.
 * images.json records the deepest mirrored level per image (tiles.mirroredMaxLevel).
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = join(ROOT, 'public', 'data', 'images', 'images.json');
const args = process.argv.slice(2);
const maxPxAt = args.indexOf('--max-px');
const maxPx = maxPxAt >= 0 ? Number(args[maxPxAt + 1]) : 8192;
const only = args.filter((a, i) => !a.startsWith('--') && (maxPxAt < 0 || i !== maxPxAt + 1));
const CONCURRENCY = 8;

const manifest = JSON.parse(await readFile(MANIFEST, 'utf8'));
for (const im of manifest.images) {
  if (!im.tiles || (only.length && !only.includes(im.id))) continue;
  const t = im.tiles;
  const top = Math.ceil(Math.log2(Math.max(t.width, t.height)));
  const last = Math.min(top, top - Math.ceil(Math.log2(Math.max(t.width, t.height) / maxPx)));
  const jobs = [];
  for (let level = 0; level <= last; level++) {
    const s = 2 ** (top - level);
    const cols = Math.ceil(Math.ceil(t.width / s) / t.tileSize), rows = Math.ceil(Math.ceil(t.height / s) / t.tileSize);
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) jobs.push({ level, name: `${c}_${r}.${t.format}` });
  }
  let done = 0, fetched = 0, bytes = 0;
  const worker = async () => {
    for (let job; (job = jobs.pop()); ) {
      const file = join(ROOT, 'public', 'tiles', im.id, String(job.level), job.name);
      try { await stat(file); } catch {
        const url = `https://stsci-opo.org/${t.stsciId}/manifest_files/${job.level}/${job.name}`;
        let buf = null;
        for (let attempt = 1; attempt <= 4 && !buf; attempt++) {
          try { const res = await fetch(url); if (res.ok) buf = Buffer.from(await res.arrayBuffer()); else if (res.status === 404) break; } catch { /* retry */ }
          if (!buf) await new Promise((r) => setTimeout(r, 500 * attempt));
        }
        if (!buf) throw new Error(`failed: ${url}`);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, buf);
        fetched++; bytes += buf.length;
      }
      if (++done % 500 === 0) console.log(`  ${im.id}: ${done} tiles`);
    }
  };
  const total = jobs.length;
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  t.mirroredMaxLevel = Math.max(t.mirroredMaxLevel ?? 0, last);
  console.log(`${im.id}: levels 0-${last} of ${top} (${total} tiles, ${fetched} downloaded, ${(bytes / 1e6).toFixed(1)} MB)`);
  await writeFile(MANIFEST, JSON.stringify(manifest, null, 2));
}
