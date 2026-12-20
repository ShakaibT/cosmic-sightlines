// Makes every PNG icon from public/favicon.svg, the one master drawing. Run after changing it: node scripts/build-icons.mjs
import { existsSync, readFileSync } from 'node:fs';
import sharp from 'sharp';

const rounded = readFileSync('public/favicon.svg', 'utf8');
// iOS rounds the corners itself and wants a full square with no transparency.
const square = rounded.replace(' clip-path="url(#k)"', '');
if (square === rounded) throw new Error('favicon.svg no longer has the rounded clip this script removes');

const draw = (svg, size) => sharp(Buffer.from(svg)).resize(size, size);
const opaque = (size, file) => draw(square, size).flatten({ background: '#04060a' }).png().toFile(file);

await draw(rounded, 96).png().toFile('public/favicon-96.png');
await opaque(180, 'public/apple-touch-icon.png');

const app = 'apple/Sources/Assets.xcassets/AppIcon.appiconset';
if (existsSync(app)) {
  await opaque(1024, `${app}/icon.png`);
  // Mac icons carry their own rounded shape inside a clear margin: 824 of 1024.
  const mac = await draw(rounded, 824).extend({ top: 100, bottom: 100, left: 100, right: 100, background: '#0000' }).png().toBuffer();
  await sharp(mac).toFile(`${app}/mac1024.png`);
  await sharp(mac).resize(512, 512).png().toFile(`${app}/mac512.png`);
}
