/**
 * Comparing two images of the same patch of sky: which images overlap, and which of the pair is drawn
 * where on the screen. Pure functions; the state lives in the image store and the drawing in ImageSky.
 */
import type { SkyImage } from './catalog';

/**
 * A comparison in progress. `a` is drawn left of the divider and `b` right of it; `show` can instead put
 * one of them over the whole screen, and `blink` alternates between the two.
 */
export interface Comparison { a: string; b: string; split: number; show: 'split' | 'a' | 'b'; blink: boolean }

/** Whether two mapped images share any sky: a corner, edge point or the centre of one lies inside the other. */
export function overlaps(a: SkyImage, b: SkyImage): boolean {
  if (a.id === b.id || !a.wcs || !b.wcs || !a.m.tiles || !b.m.tiles) return false;
  const inside = (x: SkyImage, y: SkyImage) => y.wcs!.contains(x.dir) || x.wcs!.outline(12).some((v) => y.wcs!.contains(v));
  return inside(a, b) || inside(b, a);
}

/** The images that can be compared with `im`, nearest in size first. */
export function overlapping(im: SkyImage, images: SkyImage[]): SkyImage[] {
  return images.filter((o) => overlaps(im, o)).sort((x, y) => Math.abs(Math.log(x.sizeRad / im.sizeRad)) - Math.abs(Math.log(y.sizeRad / im.sizeRad)));
}

/**
 * How one image is drawn while a comparison runs. `side` +1 keeps only what is left of `edgePx`, -1 only
 * what is right of it, 0 keeps everything. Images outside the pair are hidden, so each side of the divider
 * shows exactly one telescope's picture.
 * @param widthPx width of the drawing surface in its own pixels
 */
export function clipFor(id: string, c: Comparison | null, widthPx: number): { visible: boolean; edgePx: number; side: -1 | 0 | 1 } {
  if (!c) return { visible: true, edgePx: 0, side: 0 };
  if (id !== c.a && id !== c.b) return { visible: false, edgePx: 0, side: 0 };
  const mine = id === c.a ? 'a' : 'b';
  if (c.show !== 'split') return { visible: c.show === mine, edgePx: 0, side: 0 };
  return { visible: true, edgePx: Math.max(0, Math.min(1, c.split)) * widthPx, side: mine === 'a' ? 1 : -1 };
}
