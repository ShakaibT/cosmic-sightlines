/**
 * Faster start-up: writes a small copy (2048 px wide, or 512 px for mid-sized pictures) of every heavy texture to public/textures/lo/,
 * and the list of them to src/scene/lowres.generated.ts. The app shows the small copy at once and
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
await writeFile('src/scene/lowres.generated.ts',
  `// Written by scripts/build-lowres.mjs. Textures that have a small copy in public/textures/lo/.\nexport const LOW_RES: ReadonlySet<string> = new Set(${JSON.stringify(low)});\n`);

// Preview pictures: re-encode only when it saves at least a quarter, so running this twice changes nothing.
for (const file of (await readdir(IMAGES)).filter((f) => f.endsWith('.jpg') && !f.endsWith('_thumb.jpg')).sort()) {
  const src = join(IMAGES, file), before = (await stat(src)).size;
  const out = await sharp(await readFile(src)).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  if (out.length > before * 0.75) continue;
  await writeFile(src + '.tmp', out);
  await rename(src + '.tmp', src);
  console.log(`${file}: ${(before / 1e6).toFixed(1)} MB -> ${(out.length / 1e6).toFixed(2)} MB`);
}
