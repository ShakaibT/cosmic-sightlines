/** What the interface can do with an image: select it, fly to it, change the viewpoint. */
import { UI2 } from '../ui2';
import { dateToTt } from '../core/time';
import { cross, DEG, normalize, type Vec3 } from '../core/vec';
import { BODY_BY_ID } from '../ephem/system';
import { engine, enterLook, exitLook, lookFromHere, lookToward, setFocus, setTime } from '../engine';
import { useApp } from '../state/store';
import { isPhone } from '../quality';
import { imageById, loadExposures, shown, telescopeInfo, useImages } from './catalog';
import { overlaps } from './compare';

/** Select an image and swing the view so it is centerd. Passing null clears the selection. */
export function selectImage(id: string | null): void {
  const im = imageById(id);
  // Selecting an image the filter hides (from search, a link or a tour) shows every telescope again.
  const cmp = useImages.getState().compare;
  // A comparison belongs to its pair: picking anything else (or nothing) ends it.
  useImages.setState({ selected: id, exposureIndex: 0, ...(cmp && id !== cmp.a && id !== cmp.b ? { compare: null } : {}), ...(im && !shown(im, useImages.getState().only) ? { only: null } : {}) });
  if (!im) return;
  // On a phone the details are a sheet that starts closed: picking an image is asking to see them.
  const app = useApp.getState();
  if (isPhone() && !app.tour && app.welcome === null) app.set({ rightOpen: true, leftOpen: false });
  else if (UI2 && !app.tour && app.welcome === null) app.set({ rightOpen: true });
  void loadExposures(im.id);
  lookToward(clearOfFocus(im.dir));
}

/**
 * In the outside view the camera looks at the focus body, so a target dead ahead would sit behind it.
 * Aim a little to one side instead, far enough for the target to clear the body's edge.
 */
export function clearOfFocus(dir: Vec3): Vec3 {
  const { cam } = engine;
  const r = BODY_BY_ID.get(cam.focus)?.radiusKm;
  if (cam.mode !== 'orbit' || !r) return dir;
  const dist = Math.max(cam.targetDist, r * 1.05);
  const half = Math.asin(Math.min(1, r / dist));
  if (half < 1 * DEG) return dir;
  const a = Math.min(half + 7 * DEG, 20 * DEG);
  const side = normalize(cross(dir, Math.abs(dir[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
  return normalize([dir[0] * Math.cos(a) + side[0] * Math.sin(a), dir[1] * Math.cos(a) + side[1] * Math.sin(a), dir[2] * Math.cos(a) + side[2] * Math.sin(a)]);
}

/** Field of view (degrees) that frames an image with some margin. */
const framingFov = (sizeRad: number): number => Math.max(0.02, Math.min(60, (sizeRad / DEG) * 1.5));

/** Jump to the moment the image was taken (if published) and stop the clock. */
export function goToObservation(id: string): void {
  const im = imageById(id);
  if (!im?.obs) return;
  setTime(im.obs.mid);
  useApp.getState().set({ playing: false });
}

/**
 * Sit at the telescope that took the image and look at the target. Roman and Webb are placed where
 * they were when it was taken; Hubble's place on its orbit at a past date is not known to this app,
 * so it is shown at the present (or at the shown time if that is close to the present). Returns false if the telescope's position is not available.
 */
export function viewFromTelescope(id: string): boolean {
  const im = imageById(id);
  if (!im) return false;
  const craft = telescopeInfo(im.telescope).craft;
  if (!craft) return false;
  if (im.telescope === 'Hubble') {
    // Hubble's orbit is only trustworthy near the date of its orbital elements; anywhere else, come back to the present.
    if (engine.system.tles.hubble?.quality(engine.tt) !== 'nominal') setTime(dateToTt(new Date()));
  } else if (im.obs) goToObservation(id);
  engine.system.update(engine.tt);
  if (!engine.system.status.available[craft]) return false;
  enterLook(craft, im.dir, framingFov(im.sizeRad));
  return true;
}
export const viewFromRoman = viewFromTelescope;

/**
 * Stay exactly where the camera is, turn to the image and zoom the view onto it, so it is seen in
 * place among its surroundings. Scrolling then zooms in and out; nothing else moves.
 */
export function zoomFromHere(id: string): void {
  const im = imageById(id);
  if (!im) return;
  if (useImages.getState().selected !== id) { useImages.setState({ selected: id, exposureIndex: 0, ...(shown(im, useImages.getState().only) ? {} : { only: null }) }); void loadExposures(id); }
  lookFromHere(im.dir, Math.min(40, framingFov(im.sizeRad) * 1.7));
}

/**
 * Compare two overlapping images: `a` left of a divider, `b` right of it, every other image hidden.
 * The view stays where it is and turns to the smaller of the two, framed with some surroundings.
 * Returns false if the two do not share any sky.
 */
export function startCompare(a: string, b: string): boolean {
  const A = imageById(a), B = imageById(b);
  if (!A || !B || !overlaps(A, B)) return false;
  useImages.setState({ selected: a, exposureIndex: 0, only: null, compare: { a, b, split: 0.5, show: 'split', blink: false } });
  void loadExposures(a);
  const small = A.sizeRad <= B.sizeRad ? A : B;
  lookFromHere(small.dir, Math.min(40, framingFov(small.sizeRad) * 1.7));
  return true;
}
export const endCompare = (): void => useImages.setState({ compare: null });

/** The image under a sky direction (the smallest, if frames overlap), or null. */
export function imageAt(dir: Vec3): string | null {
  let best: { id: string; size: number } | null = null;
  const { images, only, compare } = useImages.getState();
  for (const im of images) {
    if (compare ? im.id !== compare.a && im.id !== compare.b : !shown(im, only)) continue;
    const hit = im.wcs ? im.wcs.contains(dir) : dir[0] * im.dir[0] + dir[1] * im.dir[1] + dir[2] * im.dir[2] > Math.cos(0.4 * DEG);
    if (hit && (!best || im.sizeRad < best.size)) best = { id: im.id, size: im.sizeRad };
  }
  return best?.id ?? null;
}

/** Stand at a ground observatory now and look toward the target. */
export function viewFromSite(id: string, site: string): void {
  const im = imageById(id);
  if (im) enterLook(site, im.dir, 50);
}

/**
 * Step back until the Sun and the target are both in view, seen from the side, so the distance
 * between them reads as a length rather than a direction.
 */
export function showInDepth(id: string): void {
  const im = imageById(id);
  const node = `target:${id}`;
  if (!im?.distanceKm || !engine.system.graph.has(node)) return;
  exitLook();
  setFocus(node);
  engine.cam.targetDist = im.distanceKm * 3.2;
  // Camera direction: square to the line of sight, lifted a little toward the north.
  const side = normalize(cross(im.dir, Math.abs(im.dir[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
  const up = cross(side, im.dir);
  const camDir = normalize([side[0] + 0.35 * up[0] - 0.25 * im.dir[0], side[1] + 0.35 * up[1] - 0.25 * im.dir[1], side[2] + 0.35 * up[2] - 0.25 * im.dir[2]]);
  lookToward([-camDir[0], -camDir[1], -camDir[2]]);
  const app = useApp.getState();
  if (!app.layers.lineOfSight) app.toggleLayer('lineOfSight');
}

export function godView(): void {
  exitLook();
  const im = imageById(useImages.getState().selected);
  if (im) lookToward(clearOfFocus(im.dir));
}
