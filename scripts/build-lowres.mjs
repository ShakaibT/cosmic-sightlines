/**
 * Faster start-up: writes a small copy (2048 px wide, or 512 px for mid-sized pictures) of every heavy texture to public/textures/lo/,
 * a 4096 px copy of the opening view's textures to public/textures/mid/,
 * and the lists of them to src/scene/lowres.generated.ts. The app shows the small copy at once and
 * swaps in the full one only when it is needed (see loadTexture and sharpen in src/scene/geometry.ts).
 * Also re-encodes the Roman preview pictures in public/images/, which STScI publishes at near-lossless
 * quality, several megabytes each. Run after adding or changing a texture or an image:
 *   npm run build:lowres
 */
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const TEXTURES = 'public/textures', LO = join(TEXTURES, 'lo'), IMAGES = 'public/images';
const LO_WIDTH = 2048;
sharp.cache(false);

await mkdir(LO, { recursive: true });
const low = [];
for (const file of (await readdir(TEXTURES)).filter((f) => f.endsWith('.jpg')).sort()) {
  const src = join(TEXTURES, file);
  const { width } = await sharp(src, { limitInputPixels: false }).metadata();
  // Big pictures get a 2048 px copy. Smaller ones that are still heavy get a 512 px stand-in, so
  // pictures that only matter far from Earth (other galaxies) cost almost nothing at start-up.
  const loWidth = width > LO_WIDTH ? LO_WIDTH : (await stat(src)).size > 300_000 ? 512 : 0;
  if (!loWidth) continue;
  await sharp(src, { limitInputPixels: false }).resize({ width: loWidth }).jpeg({ quality: 80, mozjpeg: true }).toFile(join(LO, file));
  // A noisy picture can still be heavy at 2048 px; halve it again so no small copy is more than about 0.4 MB.
  if ((await stat(join(LO, file))).size > 400_000) await sharp(src, { limitInputPixels: false }).resize({ width: loWidth / 2 }).jpeg({ quality: 80, mozjpeg: true }).toFile(join(LO, file));
  low.push(file);
  console.log(`${file}: ${width} px, ${((await stat(src)).size / 1e6).toFixed(1)} MB -> ${((await stat(join(LO, file))).size / 1e6).toFixed(2)} MB`);
}
// Earth, in the middle of the opening view, also gets a 4096 px copy: sharp enough for that view even on a
// high-density screen, and a quarter of the full file, so the first picture is not a blurred one.
const MID = join(TEXTURES, 'mid'), MID_WIDTH = 4096, mid = [];
await mkdir(MID, { recursive: true });
// The other 8192 px maps get one too: phones and tablets are held to maps of this size (src/memory.ts).
for (const file of ['earth_day.jpg', 'earth_night.jpg', 'mars.jpg', 'mercury.jpg', 'moon.jpg']) {
  await sharp(join(TEXTURES, file), { limitInputPixels: false }).resize({ width: MID_WIDTH }).jpeg({ quality: 85, mozjpeg: true }).toFile(join(MID, file));
  mid.push(file);
  console.log(`${file}: 4096 px copy, ${((await stat(join(MID, file))).size / 1e6).toFixed(2)} MB`);
}
// The Milky Way fills the whole opening view at about one texel a screen pixel, so no smaller copy looks right.
// It is cut into 512 px tiles instead: the app loads the tiles in view first, at full resolution, and the rest after.
const TILE = 512, tiled = {};
for (const file of ['milkyway.jpg']) {
  const stem = file.replace('.jpg', ''), dir = join(TEXTURES, 'tiles', stem);
  await mkdir(dir, { recursive: true });
  const { width, height } = await sharp(join(TEXTURES, file), { limitInputPixels: false }).metadata();
  const cols = width / TILE, rows = height / TILE;
  if (!Number.isInteger(cols) || !Number.isInteger(rows)) throw new Error(`${file}: ${width} x ${height} is not a whole number of ${TILE} px tiles`);
  let bytes = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const out = join(dir, `${r}_${c}.jpg`);
    await sharp(join(TEXTURES, file), { limitInputPixels: false }).extract({ left: c * TILE, top: r * TILE, width: TILE, height: TILE }).jpeg({ quality: 90, mozjpeg: true }).toFile(out);
    bytes += (await stat(out)).size;
  }
  tiled[file] = { cols, rows, width, height };
  console.log(`${file}: ${cols} x ${rows} tiles of ${TILE} px, ${(bytes / 1e6).toFixed(1)} MB in all`);
}
await writeFile('src/scene/lowres.generated.ts',
  `// Written by scripts/build-lowres.mjs. Textures that have a small copy in public/textures/lo/, those with a 4096 px copy in public/textures/mid/, and those cut into tiles in public/textures/tiles/.\nexport const LOW_RES: ReadonlySet<string> = new Set(${JSON.stringify(low)});\nexport const MID_RES: ReadonlySet<string> = new Set(${JSON.stringify(mid)});\nexport const TILED: Readonly<Record<string, { cols: number; rows: number; width: number; height: number }>> = ${JSON.stringify(tiled)};\n`);

// Preview pictures: re-encode only when it saves at least a quarter, so running this twice changes nothing.
for (const file of (await readdir(IMAGES)).filter((f) => f.endsWith('.jpg') && !f.endsWith('_thumb.jpg')).sort()) {
  const src = join(IMAGES, file), before = (await stat(src)).size;
  const out = await sharp(await readFile(src)).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  if (out.length > before * 0.75) continue;
  await writeFile(src + '.tmp', out);
  await rename(src + '.tmp', src);
  console.log(`${file}: ${(before / 1e6).toFixed(1)} MB -> ${(out.length / 1e6).toFixed(2)} MB`);
}
