/**
 * Saving the view: a picture (PNG) or a short video, each with a credit strip under it naming the site,
 * its author and the sources of what is on screen.
 *
 * The 3D canvas does not keep its picture between frames, so it is copied in the same tick it was drawn
 * (an after-render hook), onto an ordinary 2D canvas that also carries the labels and the strip.
 */
import { APP, fileToApp, siteAddress } from '../appMode';
import { addAfterEffect } from '@react-three/fiber';
import { create } from 'zustand';
import { ZOOM_LEVELS } from '../core/scale';
import { SECONDS_PER_DAY } from '../core/constants';
import { MAX_CAMERA_DISTANCE_KM } from '../core/scale';
import { RATES, ttToDate } from '../core/time';
import { angleBetween, DEG, type Vec3 } from '../core/vec';
import { engine, MAX_FOV, setTime } from '../engine';
import { imageById, shown, useImages, type SkyImage } from '../images/catalog';
import { SURVEYS, type Survey } from '../sky/surveys';
import { musicStream, renderMusic, useMusic } from '../music';
import { isPhone } from '../quality';
import { useApp } from '../state/store';
import { allTours, showTourStep } from '../tours';
import { APP_NAME, AUTHOR } from '../ui/credits';
import { CAMERA_MOVES, capLines, captureFileName, endAlpha, exportDims, lengthLabel, maxVideoSeconds, MIN_CARD_CLIP, pickVideoType, safeBox, safeOf, safeShift, sceneCredits, shotAt, siteCredit, speedLabel, stageBox, tidyTitle, TIME_LAPSES, titleAlpha, videoBitrate, wrapSegments, type CameraMove, type ExportSize, type SceneView, type ShotStart, type TimeLapse } from './credits';

/** Longest recording, seconds. */
export const MAX_SECONDS = 300;
/** Widest video frame, pixels: wider canvases are scaled down. */
const MAX_VIDEO_WIDTH = 3840;
/** Lines of source credits a video keeps room for (its strip cannot change height part-way). */
const VIDEO_CREDIT_LINES = 2;

/** A scripted recording as the recorder sees it: something to call each frame, with words to put on the picture. */
export interface ReelRun {
  title: string;
  /** Put the scene where it belongs `t` seconds into the clip. */
  tick: (t: number) => void;
  /** True while a scene that has just begun is still fetching what it shows; frame-by-frame recording waits. */
  holding: () => boolean;
  caption: (t: number) => { text: string; alpha: number } | null;
  inset: (t: number) => { image: CanvasImageSource; aspect: number; alpha: number } | null;
  end: () => void;
}
export interface CaptureOptions {
  size: ExportSize; seconds: number; fps: 30 | 60; move: CameraMove;
  /** Simulated time the clip runs through, or the clock as it is set. */
  lapse: TimeLapse;
  /** A title at the start and the site's address at the end. */
  cards: boolean;
  /** The visitor's own line under the title. */
  title: string;
  /** The site's music in the clip. Null: as the music switch is set. */
  sound: boolean | null;
  /** A scripted recording (a reel) that sets the scenes itself. Passed for one recording; never kept. */
  reel?: ReelRun | null;
  /** Draw at 4K scale in the chosen shape (see `exportDims`). Passed for one recording; never kept. */
  best?: boolean;
}
interface CaptureState {
  /** A recording in progress: when it began (ms), how long it will run (s); `frames` while it is drawn frame by frame. */
  recording: { started: number; seconds: number; frames?: { done: number; total: number } } | null;
  /** Last result or problem, shown briefly. */
  note: string | null;
  /** What the next picture or video will be. */
  options: CaptureOptions;
  /**
   * While an export is drawn at its own size: the box the 3D view takes on the page and its pixel density.
   * `shift` moves the middle of the picture down by that share of its height (negative: up), so the subject
   * sits in the part of a tall frame the video apps leave clear.
   */
  stage: { cssW: number; cssH: number; dpr: number; shift: number } | null;
  /** A finished file waiting for the visitor to share or save it (phones). */
  ready: { file: File; summary: string } | null;
  /** A picture is being prepared. */
  busy: boolean;
}
export const useCapture = create<CaptureState>(() => ({ recording: null, note: null, options: { size: 'window', seconds: 10, fps: 30, move: 'still', lapse: 'clock', cards: false, title: '', sound: null }, stage: null, ready: null, busy: false }));
export const setCaptureOptions = (patch: Partial<CaptureOptions>): void => useCapture.setState((s) => ({ options: { ...s.options, ...patch } }));
let noteTimer = 0;
function say(note: string): void {
  useCapture.setState({ note });
  window.clearTimeout(noteTimer);
  noteTimer = window.setTimeout(() => useCapture.setState({ note: null }), 6000);
}

let glCanvas: HTMLCanvasElement | null = null;
let hooked = false;
/** Work to do right after the next frame is drawn. */
const afterFrame: ((c: HTMLCanvasElement) => void)[] = [];
/** Called from inside the 3D canvas with its element. */
export function attachCanvas(c: HTMLCanvasElement | null): void {
  glCanvas = c;
  if (hooked) return;
  hooked = true;
  addAfterEffect(() => {
    if (!glCanvas) return;
    if (afterFrame.length) for (const job of afterFrame.splice(0)) job(glCanvas);
    if (offline) offline.drawn(glCanvas);
    else video?.frame(glCanvas);
  });
}

/** Images inside the field of view right now, the selected one (or the compared pair) first. */
function imagesInView(aspect: number): SkyImage[] {
  const app = useApp.getState(), st = useImages.getState();
  if (!app.layers.images || app.tier > 3) return [];
  const d = engine.camDir, look: Vec3 = [-d[0], -d[1], -d[2]];
  const half = (engine.cam.fov * DEG) / 2;
  // Half the diagonal of the view, generously: an image partly inside still counts.
  const reach = Math.min(Math.PI / 2, Math.atan(Math.tan(half) * Math.hypot(1, aspect)));
  const pair = st.compare ? [st.compare.a, st.compare.b] : null;
  const first = pair ?? (st.selected ? [st.selected] : []);
  return st.images
    .filter((im) => im.wcs && (pair ? pair.includes(im.id) : shown(im, st.only)))
    .map((im) => ({ im, off: angleBetween(look, im.dir) }))
    .filter(({ im, off }) => off < reach + im.sizeRad / 2)
    .sort((a, b) => (first.includes(b.im.id) ? 1 : 0) - (first.includes(a.im.id) ? 1 : 0) || a.off - b.off)
    .map(({ im }) => im);
}

/** The scene as the credit rules see it. */
export function currentScene(aspect = 16 / 9): SceneView {
  const app = useApp.getState();
  return {
    tier: app.tier, level: app.level, layers: app.layers, survey: app.survey,
    surveyShown: engine.view.surveyShown === true, look: app.viewMode === 'look', earthCredit: engine.earthView?.credit ?? null,
    images: imagesInView(aspect).map((im) => ({ title: im.title, telescope: im.telescope, credit: im.m.release.credit ?? null })),
  };
}

/** What the picture shows, in a few words, and the simulated date. */
function subject(): { name: string; caption: string; iso: string | null } {
  const app = useApp.getState();
  const sel = imageById(useImages.getState().selected);
  const level = ZOOM_LEVELS[app.level - 1]?.name ?? '';
  const name = sel && app.tier <= 3 ? sel.title : app.focus === 'eye' ? level : engine.system.labelOf(app.focus);
  const date = ttToDate(engine.tt);
  const iso = date ? date.toISOString() : null;
  const parts = [name];
  if (app.viewMode === 'look') parts.push(`field of view ${engine.cam.fov < 1 ? engine.cam.fov.toFixed(2) : engine.cam.fov.toFixed(1)}°`);
  else if (level && level !== name) parts.push(level);
  const sky: Survey = SURVEYS[app.survey];
  if (app.tier <= 3 && app.layers.survey && sky.wholeSky) parts.push(`sky in ${sky.band.toLowerCase()} light`);
  if (iso) parts.push(`${iso.slice(0, 16).replace('T', ' ')} UTC`);
  return { name, caption: parts.join(' · '), iso };
}

const FONT = '-apple-system, "Segoe UI", Helvetica, Arial, sans-serif';
interface Strip { height: number; lines: number; draw: (ctx: CanvasRenderingContext2D, x: number, y: number, over?: boolean) => void }
/**
 * Lay out the credits for a picture: the site, what is shown, and the sources on screen, `width` pixels
 * wide. `maxCredits` caps the source lines (videos). `scale` enlarges the text (tall frames are watched
 * on phones). Drawn as a strip with its own background, or `over` the picture with none.
 */
function layoutStrip(measureCtx: CanvasRenderingContext2D, width: number, maxCredits: number | null, scale = 1): Strip {
  const big = Math.round(Math.max(12, Math.min(36, width / 68)) * scale), small = Math.round(big * 0.8);
  const pad = scale > 1 ? 0 : Math.round(big * 0.9), gap = Math.round(small * 0.5);
  const s = subject();
  const host = siteAddress().host;
  const head = siteCredit(APP_NAME, AUTHOR, host);
  measureCtx.font = `${small}px ${FONT}`;
  const measure = (t: string) => measureCtx.measureText(t).width;
  let credits = wrapSegments(sceneCredits(currentScene(measureCtx.canvas.width / Math.max(1, measureCtx.canvas.height))), width - 2 * pad, measure);
  if (maxCredits !== null) credits = capLines(credits, maxCredits, measure, width - 2 * pad);
  const lines = maxCredits ?? credits.length;
  const height = pad + big + gap + small + gap + lines * (small + gap) - gap + pad;
  return {
    height, lines,
    draw: (ctx, x, y, over = false) => {
      if (!over) {
        ctx.fillStyle = '#06080d';
        ctx.fillRect(x, y, width, height);
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(x, y, width, 1);
      } else { ctx.shadowColor = 'rgba(0,0,0,0.95)'; ctx.shadowBlur = big * 0.35; }
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      let ty = y + pad;
      ctx.font = `600 ${big}px ${FONT}`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(head, x + pad, ty, width - 2 * pad);
      ty += big + gap;
      ctx.font = `${small}px ${FONT}`;
      ctx.fillStyle = over ? '#e3e9f5' : '#c9d3e6';
      ctx.fillText(s.caption, x + pad, ty, width - 2 * pad);
      ty += small + gap;
      ctx.fillStyle = over ? '#c3ccdd' : '#8d99b0';
      for (const line of credits) { ctx.fillText(line, x + pad, ty, width - 2 * pad); ty += small + gap; }
      ctx.shadowBlur = 0;
    },
  };
}
/** How much larger the credits are written on a tall frame, and how many lines of sources it keeps room for. */
const TALL_TEXT = 1.75, TALL_CREDIT_LINES = 3;

/** Draw the on-screen name labels (they are page text over the canvas, not part of it) at their places. */
function drawLabels(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, w: number, h: number): void {
  const box = source.getBoundingClientRect();
  if (!box.width) return;
  const k = w / box.width;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 3 * k;
  for (const el of document.querySelectorAll<HTMLElement>('.label')) {
    if (el.style.display === 'none') continue;
    const span = el.firstElementChild as HTMLElement | null;
    const r = span?.getBoundingClientRect();
    if (!span || !r || !r.width || r.right < box.left || r.left > box.right || r.bottom < box.top || r.top > box.bottom) continue;
    const cs = getComputedStyle(span);
    if (cs.visibility === 'hidden' || Number(getComputedStyle(el).opacity) === 0) continue;
    ctx.font = `${cs.fontWeight} ${parseFloat(cs.fontSize) * k}px ${FONT}`;
    ctx.fillStyle = cs.color;
    const text = cs.textTransform === 'uppercase' ? (span.textContent ?? '').toUpperCase() : span.textContent ?? '';
    ctx.fillText(text, (r.left - box.left + parseFloat(cs.paddingLeft)) * k, (r.top - box.top + r.height / 2) * k);
  }
  ctx.shadowBlur = 0;
  void h;
}

function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
/**
 * Hand a finished file to the visitor. On a phone that can pass files to other apps it waits for them to
 * choose Share or Save (a share sheet may only open from a tap); everywhere else it is saved at once.
 */
export function deliver(blob: Blob, name: string, summary: string): void {
  if (APP) {
    fileToApp(blob, name).then(() => say(summary.replace(' saved ', ' ready ')), (e: Error) => say(`Could not hand over the file: ${e.message}`));
    return;
  }
  const file = typeof File === 'undefined' ? null : new File([blob], name, { type: blob.type });
  let can = false;
  try { can = !!file && isPhone() && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] }); } catch { /* cannot share */ }
  if (file && can) { window.clearTimeout(noteTimer); useCapture.setState({ ready: { file, summary }, note: null }); return; }
  download(blob, name);
  say(summary);
}
/** Open the phone's share sheet with the finished file. */
export async function shareReady(): Promise<void> {
  const r = useCapture.getState().ready;
  if (!r) return;
  try { await navigator.share({ files: [r.file] }); useCapture.setState({ ready: null }); }
  catch (e) { if ((e as Error).name !== 'AbortError') { download(r.file, r.file.name); useCapture.setState({ ready: null }); say('Sharing did not work here, so the file was saved instead.'); } }
}
/** Save the finished file to the device instead of sharing it. */
export function saveReady(): void {
  const r = useCapture.getState().ready;
  if (!r) return;
  download(r.file, r.file.name);
  useCapture.setState({ ready: null });
  say(r.summary);
}
export const dismissReady = (): void => useCapture.setState({ ready: null });

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
/** The canvas after the next frame is drawn. */
const nextFrame = (): Promise<HTMLCanvasElement> => new Promise((resolve) => { afterFrame.push(resolve); });
/** Wait until the camera has finished flying to where it was sent (or about three seconds have gone). */
export async function settled(): Promise<void> {
  const c = engine.cam;
  for (let i = 0; i < 200; i++) {
    await nextFrame();
    if (!c.lookTarget && Math.abs(Math.log(c.fov / c.targetFov)) < 0.004 && Math.abs(Math.log(c.dist / c.targetDist)) < 0.004) return;
  }
}

interface Frame {
  w: number; viewH: number; stripH: number; lines: number; staged: boolean;
  /** A tall frame: the box the video apps leave clear. Credits are written over the view at its foot, and there is no strip. */
  safe: { x: number; y: number; w: number; h: number } | null;
}
/**
 * Get the 3D view ready to be drawn at an export size. For a fixed size the whole frame, credit strip
 * included, is exactly that size, so the view is re-drawn at the frame's width and the height left
 * above the strip, whatever the window's shape. `maxCredits` caps the credit lines (videos).
 */
async function prepare(size: ExportSize, maxCredits: number | null, best = false): Promise<Frame> {
  if (!glCanvas) throw new Error('The 3D view is not ready yet.');
  // In the apps the subject stands clear of their panels; it goes back to the middle of the frame for the picture.
  if (APP) { await nextFrame(); await nextFrame(); await nextFrame(); }
  const probe = document.createElement('canvas');
  if (size === 'window' && !best) {
    const scale = Math.min(1, MAX_VIDEO_WIDTH / glCanvas.width);
    const w = even(glCanvas.width * scale), viewH = even(glCanvas.height * scale);
    probe.width = w; probe.height = viewH;
    const strip = layoutStrip(probe.getContext('2d')!, w, maxCredits);
    return { w, viewH, stripH: even(strip.height), lines: strip.lines, staged: false, safe: null };
  }
  const { w, h } = exportDims(size, best);
  const safe = safeOf(size);
  probe.width = w; probe.height = h;
  const box = safe ? safeBox(w, h, safe) : null;
  const strip = box ? layoutStrip(probe.getContext('2d')!, box.w, TALL_CREDIT_LINES, TALL_TEXT) : layoutStrip(probe.getContext('2d')!, w, maxCredits);
  const stripH = box ? 0 : even(strip.height), viewH = h - stripH;
  useCapture.setState({ stage: { ...stageBox(w, viewH, window.innerWidth, window.innerHeight), shift: safe ? safeShift(h, safe) / h : 0 } });
  // The view takes a few frames to take its new size; then two more so labels and glow settle.
  for (let i = 0; i < 90; i++) {
    const c = await nextFrame();
    if (Math.abs(c.width - w) <= 2 && Math.abs(c.height - viewH) <= 2) break;
  }
  await nextFrame(); await nextFrame();
  return { w, viewH, stripH, lines: strip.lines, staged: true, safe: box };
}
const unstage = (): void => useCapture.setState({ stage: null });

/** What a video frame carries besides the view: where it is in the clip, the title and end card, the clock's speed. */
interface Dressing { t: number; seconds: number; cards: boolean; name: string; line: string; speed: string | null; reel?: ReelRun | null }

function wrapLine(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  return wrapSegments([text], width, (t) => ctx.measureText(t).width);
}
/** The title at the start of a clip, the site's name and address at its end, and the clock's speed between them. */
function drawDressing(ctx: CanvasRenderingContext2D, f: Frame, d: Dressing): void {
  const box = f.safe ?? { x: Math.round(f.w * 0.06), y: Math.round(f.viewH * 0.08), w: Math.round(f.w * 0.88), h: Math.round(f.viewH * 0.84) };
  const unit = Math.min(f.w, f.viewH * 1.2) / 1080;
  const cx = box.x + box.w / 2;
  const a = d.cards ? titleAlpha(d.t) : 0, z = d.cards ? endAlpha(d.t, d.seconds) : 0;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  if (d.speed && a < 1 && z < 1) {
    const size = Math.round(30 * unit);
    ctx.globalAlpha = (1 - a) * (1 - z);
    ctx.font = `600 ${size}px ${FONT}`;
    const tw = ctx.measureText(d.speed).width, padX = size * 0.7, padY = size * 0.4;
    ctx.fillStyle = 'rgba(6,8,13,0.62)';
    ctx.beginPath();
    ctx.roundRect(cx - tw / 2 - padX, box.y, tw + 2 * padX, size + 2 * padY, size);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(d.speed, cx, box.y + padY);
  }
  const card = (alpha: number, big: string, small: string, bigPx: number) => {
    if (alpha <= 0) return;
    ctx.globalAlpha = alpha * 0.5;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, f.w, f.viewH);
    ctx.globalAlpha = alpha;
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = bigPx * 0.3;
    ctx.font = `700 ${bigPx}px ${FONT}`;
    const top = wrapLine(ctx, big, box.w).slice(0, 3);
    const smallPx = Math.round(bigPx * 0.46);
    ctx.font = `${smallPx}px ${FONT}`;
    const under = small ? wrapLine(ctx, small, box.w).slice(0, 3) : [];
    const height = top.length * bigPx * 1.15 + (under.length ? bigPx * 0.35 + under.length * smallPx * 1.3 : 0);
    let y = box.y + (box.h - height) / 2;
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${bigPx}px ${FONT}`;
    for (const line of top) { ctx.fillText(line, cx, y, box.w); y += bigPx * 1.15; }
    y += bigPx * 0.35;
    ctx.font = `${smallPx}px ${FONT}`;
    ctx.fillStyle = '#dfe6f3';
    for (const line of under) { ctx.fillText(line, cx, y, box.w); y += smallPx * 1.3; }
    ctx.shadowBlur = 0;
  };
  // A reel's own words: a small picture at the top of the clear area, a caption at its foot.
  const quiet = (1 - a) * (1 - z);
  const inset = quiet > 0 ? d.reel?.inset(d.t) : null;
  if (inset && inset.alpha > 0) {
    const iw = Math.round(box.w * 0.36), ih = Math.round(iw / inset.aspect), ix = box.x, iy = box.y;
    ctx.globalAlpha = inset.alpha * quiet;
    ctx.fillStyle = '#000';
    ctx.fillRect(ix - 3, iy - 3, iw + 6, ih + 6);
    ctx.drawImage(inset.image, ix, iy, iw, ih);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(2, 3 * unit);
    ctx.strokeRect(ix - 1.5, iy - 1.5, iw + 3, ih + 3);
  }
  const cap = quiet > 0 ? d.reel?.caption(d.t) : null;
  if (cap && cap.alpha > 0) {
    const size = Math.round(40 * unit), pad = size * 0.55;
    ctx.font = `600 ${size}px ${FONT}`;
    const lines = wrapLine(ctx, cap.text, box.w - 2 * pad).slice(0, 4);
    const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const hgt = lines.length * size * 1.25 + 2 * pad - size * 0.25;
    // On the tall frame the credits stand at the foot of the clear area, so the caption sits above them.
    const y0 = box.y + box.h * (f.safe ? 0.66 : 0.86) - hgt;
    ctx.globalAlpha = cap.alpha * quiet * 0.68;
    ctx.fillStyle = '#06080d';
    ctx.beginPath();
    ctx.roundRect(cx - tw / 2 - pad, y0, tw + 2 * pad, hgt, size * 0.4);
    ctx.fill();
    ctx.globalAlpha = cap.alpha * quiet;
    ctx.fillStyle = '#ffffff';
    lines.forEach((l, k) => ctx.fillText(l, cx, y0 + pad + k * size * 1.25));
  }
  card(a, d.name, d.line, Math.round(84 * unit));
  card(z, APP_NAME, siteAddress().host, Math.round(76 * unit));
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
}

/** Draw one frame of the view, its labels and (when `withStrip`) its credit strip onto an export canvas. */
function compose(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, f: Frame, withStrip: boolean, dressing: Dressing | null = null): void {
  // The window may change shape during a real-time recording: the view is fitted inside the frame it started with.
  const k = f.staged ? f.w / src.width : Math.min(f.w / src.width, f.viewH / src.height);
  const dw = f.staged ? f.w : src.width * k, dh = f.staged ? f.viewH : src.height * k;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, f.w, f.viewH);
  ctx.save();
  ctx.translate((f.w - dw) / 2, (f.viewH - dh) / 2);
  ctx.drawImage(src, 0, 0, dw, dh);
  drawLabels(ctx, src, dw, dh);
  ctx.restore();
  if (f.safe) {
    // Credits over the view, ending where the apps' own captions begin, on a band of shade so they read on any picture.
    const strip = layoutStrip(ctx, f.safe.w, TALL_CREDIT_LINES, TALL_TEXT);
    const foot = f.safe.y + f.safe.h, top = foot - strip.height, lead = strip.height * 0.6;
    const shade = ctx.createLinearGradient(0, top - lead, 0, foot + lead);
    shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(lead / (strip.height + 2 * lead), 'rgba(0,0,0,0.55)');
    shade.addColorStop(1 - lead / (strip.height + 2 * lead), 'rgba(0,0,0,0.55)'); shade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, top - lead, f.w, strip.height + 2 * lead);
    strip.draw(ctx, f.safe.x, top, true);
  } else if (withStrip) {
    const strip = layoutStrip(ctx, f.w, f.lines);
    ctx.fillStyle = '#06080d';
    ctx.fillRect(0, f.viewH, f.w, f.stripH);
    strip.draw(ctx, 0, f.viewH);
  }
  if (dressing) drawDressing(ctx, f, dressing);
}

/** The current view with labels and the credit strip, as a canvas of the chosen size. */
export async function composePicture(size: ExportSize = 'window'): Promise<HTMLCanvasElement> {
  try {
    const f = await prepare(size, null);
    const src = await nextFrame();
    const out = document.createElement('canvas');
    out.width = f.w; out.height = f.viewH + f.stripH;
    compose(out.getContext('2d')!, src, f, true);
    return out;
  } finally { unstage(); }
}

/** Save the current view as a PNG with its credits, at the size chosen in the capture menu. */
export async function savePicture(): Promise<void> {
  if (useCapture.getState().busy || video || offline) return;
  useCapture.setState({ busy: true });
  try {
    const canvas = await composePicture(useCapture.getState().options.size);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error('The browser could not make the picture.');
    const s = subject();
    deliver(blob, captureFileName(s.name, s.iso, 'png'), `Picture saved (${canvas.width} × ${canvas.height}), credits included.`);
  } catch (e) {
    say(`Could not save the picture: ${(e as Error).message}`);
  } finally { useCapture.setState({ busy: false }); }
}

/** The format this browser would record in, or null when it cannot record the canvas. With sound, formats are asked for without naming a picture codec, so the browser may add the sound's. */
export function videoFormat(withSound = false): { type: string; ext: 'mp4' | 'webm' } | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype)) return null;
  return pickVideoType((t) => (!withSound || !t.includes('codecs')) && MediaRecorder.isTypeSupported(t));
}

interface Video { frame: (src: HTMLCanvasElement) => void; stop: () => void }
let video: Video | null = null;

/** What the camera and the clock do over a clip, from where they stood when it began. */
interface Shot { move: CameraMove; start: ShotStart; el: number; seconds: number; lapse: { t0: number; days: number } | null; wasPlaying: boolean }
function beginShot(o: CaptureOptions, seconds: number): Shot {
  const c = engine.cam, app = useApp.getState();
  const span = TIME_LAPSES[o.lapse].seconds;
  if (span) app.set({ playing: false });
  return { move: o.move, start: { az: c.az, dist: c.targetDist, fov: c.targetFov, look: c.mode === 'look' }, el: c.el, seconds, lapse: span ? { t0: engine.tt, days: span / SECONDS_PER_DAY } : null, wasPlaying: app.playing };
}
/** Put the camera and the clock where they belong a share `u` of the way through the clip. */
function applyShot(shot: Shot, u: number): void {
  const c = engine.cam, m = CAMERA_MOVES[shot.move];
  if (shot.lapse) setTime(shot.lapse.t0 + shot.lapse.days * Math.max(0, Math.min(1, u)));
  if (!m.turns && !m.zoom) return;
  // The visitor may have left the mode the clip began in (a tour, a click): then the camera is theirs again.
  if ((c.mode === 'look') !== shot.start.look) return;
  const at = shotAt(shot.move, u, shot.start, MAX_FOV, MAX_CAMERA_DISTANCE_KM);
  c.lookTarget = null;
  if (m.turns) c.az = at.az;
  if (m.zoom) { c.dist = c.targetDist = at.dist; c.fov = c.targetFov = at.fov; }
}
function endShot(shot: Shot): void {
  const c = engine.cam;
  if (CAMERA_MOVES[shot.move].zoom && (c.mode === 'look') === shot.start.look) { c.targetDist = shot.start.dist; c.targetFov = shot.start.fov; }
  if (shot.lapse && shot.wasPlaying) useApp.getState().set({ playing: true });
}
/** The clock's speed during a clip, in words, or null when time stands still or runs as on a watch. */
function clipSpeed(shot: Shot): string | null {
  const app = useApp.getState();
  if (shot.lapse) return speedLabel((shot.lapse.days * SECONDS_PER_DAY) / shot.seconds);
  return app.playing ? speedLabel(RATES[app.rateIndex].rate) : null;
}
const wantsSound = (o: CaptureOptions): boolean => o.sound ?? useMusic.getState().on;
const wantsCards = (o: CaptureOptions, seconds: number): boolean => o.cards && seconds >= MIN_CARD_CLIP;

/**
 * Record the view in real time for `seconds`, then save it: what the screen shows, as fast as this
 * computer draws it. Used for tour steps and where the browser cannot encode frame by frame.
 */
export function startRecording(seconds: number, fps: 30 | 60 = 30, move: CameraMove = 'still', more: Partial<CaptureOptions> = {}): void {
  if (video || offline) return;
  const o: CaptureOptions = { ...useCapture.getState().options, lapse: 'clock', cards: false, ...more, seconds, fps, move };
  const sound = wantsSound(o) ? musicStream() : null;
  const format = videoFormat(!!sound);
  if (!glCanvas || !format) { sound?.stop(); say('This browser cannot record video of the view. Save a picture instead.'); return; }
  const src = glCanvas;
  const scale = Math.min(1, MAX_VIDEO_WIDTH / src.width);
  const w = even(src.width * scale), viewH = even(src.height * scale);
  const out = document.createElement('canvas');
  out.width = w; out.height = viewH;
  const ctx = out.getContext('2d', { alpha: false })!;
  const first = layoutStrip(ctx, w, VIDEO_CREDIT_LINES);
  const f: Frame = { w, viewH, stripH: even(first.height), lines: VIDEO_CREDIT_LINES, staged: false, safe: null };
  out.height = viewH + f.stripH;
  const length = Math.max(1, Math.min(MAX_SECONDS, seconds));
  const reel = o.reel ?? null;
  const shot = beginShot(o, length), s0 = reel ? { ...subject(), name: reel.title } : subject(), began = performance.now();
  const cards = wantsCards(o, length), line = tidyTitle(o.title);
  let frames = 0;
  // Credits follow the scene (a tour may fly from one source's picture to another's).
  const frame = (c: HTMLCanvasElement) => compose(ctx, c, f, frames++ % 20 === 0, { t: (performance.now() - began) / 1000, seconds: length, cards, name: s0.name, line, speed: reel ? null : clipSpeed(shot), reel });
  let recorder: MediaRecorder;
  const picture = out.captureStream(fps);
  const stream = sound ? new MediaStream([...picture.getVideoTracks(), ...sound.stream.getAudioTracks()]) : picture;
  try { recorder = new MediaRecorder(stream, { mimeType: format.type, videoBitsPerSecond: videoBitrate(w, out.height, fps) }); }
  catch (e) { sound?.stop(); say(`Recording could not start: ${(e as Error).message}`); return; }
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.onerror = () => { say('Recording failed part-way.'); finish(); };
  recorder.onstop = () => {
    const blob = new Blob(chunks, { type: format.type.split(';')[0] });
    if (blob.size) deliver(blob, captureFileName(s0.name, s0.iso, format.ext), `Video saved (${format.ext.toUpperCase()}, ${w} × ${out.height}, recorded in real time, ${(blob.size / 1e6).toFixed(1)} MB${sound ? ', with music' : ''}), credits included.`);
    else say('Recording produced no video.');
  };
  const timer = window.setTimeout(() => video?.stop(), length * 1000);
  const finish = () => { window.clearTimeout(timer); video = null; realtime = null; endShot(shot); reel?.end(); sound?.stop(); picture.getTracks().forEach((t) => t.stop()); useCapture.setState({ recording: null }); };
  video = { frame, stop: () => { if (recorder.state !== 'inactive') recorder.stop(); finish(); } };
  realtime = { shot, began, reel };
  frame(src);
  recorder.start(1000);
  useCapture.setState({ recording: { started: performance.now(), seconds: length }, note: null, ready: null });
}
let realtime: { shot: Shot; began: number; reel: ReelRun | null } | null = null;

/** A video being drawn one frame at a time and encoded as it goes. */
interface Offline {
  fps: number; total: number; done: number; seconds: number; shot: Shot; reel: ReelRun | null;
  /** The frame now being drawn is the next one of the video (false while the encoder catches up). */
  pending: boolean;
  ready: () => boolean;
  drawn: (src: HTMLCanvasElement) => void;
  stop: () => void;
}
let offline: Offline | null = null;

/**
 * Called once per drawn frame, before the simulation advances, with the real time since the last
 * frame. Returns the time the simulation should advance by. While a video is drawn frame by frame
 * that is exactly one video frame (or nothing, while the encoder catches up), so the result plays
 * at full speed however slowly this computer drew it.
 */
export function captureStep(dt: number): number {
  if (offline) {
    offline.pending = offline.ready() && !offline.reel?.holding();
    if (!offline.pending) return 0;
    offline.reel?.tick(offline.done / offline.fps);
    applyShot(offline.shot, offline.total > 1 ? offline.done / (offline.total - 1) : 1);
    return 1 / offline.fps;
  }
  if (video && realtime) realtime.reel?.tick((performance.now() - realtime.began) / 1000);
  if (video && realtime) applyShot(realtime.shot, (performance.now() - realtime.began) / 1000 / realtime.shot.seconds);
  return dt;
}

/** H.264 at a level that covers 4K at 60 frames a second, high profile first. */
const H264 = ['avc1.640034', 'avc1.4d0034', 'avc1.420034'];
async function h264Config(width: number, height: number, fps: number): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  for (const codec of H264) {
    const config: VideoEncoderConfig = { codec, width, height, framerate: fps, bitrate: videoBitrate(width, height, fps), avc: { format: 'avc' } };
    try { if ((await VideoEncoder.isConfigSupported(config)).supported) return config; } catch { /* try the next */ }
  }
  return null;
}
/** AAC sound, the kind every video app takes inside an MP4. */
const AAC: AudioEncoderConfig = { codec: 'mp4a.40.2', sampleRate: 48_000, numberOfChannels: 2, bitrate: 128_000 };
/** Whether this browser can put sound into a clip it draws frame by frame. */
export async function canEncodeSound(): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return false;
  try { return (await AudioEncoder.isConfigSupported(AAC)).supported === true; } catch { return false; }
}
/** Encode a whole piece of music and hand its packets to `add`. */
async function encodeSound(buffer: AudioBuffer, add: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void): Promise<void> {
  let failed: Error | null = null;
  const enc = new AudioEncoder({ output: add, error: (e) => { failed = e; } });
  enc.configure(AAC);
  const left = buffer.getChannelData(0), right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const step = buffer.sampleRate;
  for (let at = 0; at < buffer.length; at += step) {
    const n = Math.min(step, buffer.length - at), data = new Float32Array(n * 2);
    data.set(left.subarray(at, at + n), 0); data.set(right.subarray(at, at + n), n);
    const piece = new AudioData({ format: 'f32-planar', sampleRate: buffer.sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((at * 1e6) / buffer.sampleRate), data });
    enc.encode(piece);
    piece.close();
  }
  await enc.flush();
  enc.close();
  if (failed) throw failed as Error;
}

/**
 * Make a video with the settings chosen in the capture menu, or with `over` in their place (the
 * one-click clips). Where the browser can encode frames itself, the clip is drawn one frame at a time at
 * the chosen size and rate (an MP4); otherwise the window is recorded in real time.
 */
export async function recordVideo(over: Partial<CaptureOptions> = {}): Promise<void> {
  if (video || offline || useCapture.getState().busy) return;
  const o: CaptureOptions = { ...useCapture.getState().options, ...over };
  if (!glCanvas) { say('The 3D view is not ready yet.'); return; }
  const fixed = exportDims(o.size, !!o.best), asWindow = o.size === 'window' && !o.best;
  const wGuess = asWindow ? even(Math.min(glCanvas.width, MAX_VIDEO_WIDTH)) : fixed.w;
  const hGuess = asWindow ? even(glCanvas.height) : fixed.h;
  const seconds = Math.max(1, Math.min(o.seconds, maxVideoSeconds(wGuess, hGuess, o.fps)));
  if (!(await h264Config(wGuess, hGuess, o.fps))) {
    startRecording(seconds, o.fps, o.move, o);
    if (video && !asWindow) say('This browser cannot draw a video frame by frame, so it is recording this window in real time instead of the chosen size.');
    return;
  }
  useCapture.setState({ busy: true, ready: null });
  let f: Frame;
  try {
    f = await prepare(o.size, VIDEO_CREDIT_LINES, !!o.best);
    const w = f.w, h = f.viewH + f.stripH;
    const config = await h264Config(w, h, o.fps);
    if (!config) throw new Error('this size is not supported by the video encoder here');
    const music = wantsSound(o) && (await canEncodeSound()) ? await renderMusic(seconds) : null;
    const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({ target, video: { codec: 'avc', width: w, height: h, frameRate: o.fps }, ...(music ? { audio: { codec: 'aac' as const, numberOfChannels: 2, sampleRate: music.sampleRate } } : {}), fastStart: 'in-memory' });
    let sound = false;
    if (music) { try { await encodeSound(music, (chunk, meta) => muxer.addAudioChunk(chunk, meta)); sound = true; } catch { /* a silent clip is still a clip */ } }
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    const ctx = out.getContext('2d', { alpha: false })!;
    const reel = o.reel ?? null;
    const s0 = reel ? { ...subject(), name: reel.title } : subject();
    const cards = wantsCards(o, seconds), line = tidyTitle(o.title);
    let failed: string | null = null, closing = false;
    // Some encoders (Safari's) hold several frames back before they give out the first: a queue that has
    // stopped moving is allowed one frame more, so the two never wait for each other.
    let limit = 2, queued = 0, moved = performance.now(), given = 0;
    const encoder = new VideoEncoder({ output: (chunk, meta) => { given++; muxer.addVideoChunk(chunk, meta); }, error: (e) => { failed = e.message; void end(); } });
    encoder.configure(config);
    const total = Math.round(seconds * o.fps);
    const shot = beginShot(o, seconds);
    const end = async (): Promise<void> => {
      if (closing) return;
      closing = true;
      const made = offline?.done ?? 0;
      offline = null;
      endShot(shot);
      reel?.end();
      unstage();
      try {
        if (failed) throw new Error(failed);
        await Promise.race([encoder.flush(), new Promise((_, no) => window.setTimeout(() => no(new Error('the video encoder here does not answer')), 20_000))]);
        muxer.finalize();
        const blob = new Blob([target.buffer], { type: 'video/mp4' });
        if (!made || !blob.size) say('Recording produced no video.');
        else deliver(blob, captureFileName(s0.name, s0.iso, 'mp4'), `Video saved (MP4, ${w} × ${h}, ${o.fps} frames a second, ${(made / o.fps).toFixed(0)} s, ${(blob.size / 1e6).toFixed(1)} MB${sound ? ', with music' : ''}), credits included.`);
      } catch (e) { say(`The video could not be made: ${(e as Error).message}`); }
      finally { if (encoder.state !== 'closed') encoder.close(); useCapture.setState({ recording: null }); }
    };
    /** The encoder took two dozen frames and gave nothing back, so it never will: record the window as it plays instead. */
    const giveUp = (): void => {
      offline = null;
      endShot(shot);
      unstage();
      if (encoder.state !== 'closed') encoder.close();
      useCapture.setState({ recording: null });
      if (reel) { reel.end(); say('The video could not be made: the video encoder here does not answer.'); return; }
      // Once the view has its own shape back.
      window.setTimeout(() => startRecording(seconds, o.fps, o.move, o), 400);
    };
    offline = {
      fps: o.fps, total, done: 0, seconds, shot, reel, pending: false,
      ready: () => {
        const n = encoder.encodeQueueSize, now = performance.now();
        if (n !== queued) { queued = n; moved = now; }
        else if (n > limit && limit < 24 && now - moved > 200) { limit = n; moved = now; }
        if (!closing && !given && limit >= 24 && now - moved > 3000) { closing = true; window.setTimeout(giveUp, 0); }
        return !closing && n <= limit;
      },
      drawn: (src) => {
        const me = offline;
        if (!me || !me.pending || closing) return;
        me.pending = false;
        compose(ctx, src, f, me.done % 20 === 0, { t: me.done / me.fps, seconds, cards, name: s0.name, line, speed: reel ? null : clipSpeed(shot), reel });
        const vf = new VideoFrame(out, { timestamp: Math.round((me.done * 1e6) / me.fps), duration: Math.round(1e6 / me.fps) });
        encoder.encode(vf, { keyFrame: me.done % (me.fps * 2) === 0 });
        vf.close();
        me.done++;
        if (me.done % 5 === 0 || me.done === me.total) useCapture.setState((s) => (s.recording ? { recording: { ...s.recording, frames: { done: me.done, total: me.total } } } : s));
        if (me.done >= me.total) void end();
      },
      stop: () => void end(),
    };
    useCapture.setState({ recording: { started: performance.now(), seconds, frames: { done: 0, total } }, note: null });
  } catch (e) {
    offline = null;
    o.reel?.end();
    unstage();
    say(`The video could not be made: ${(e as Error).message}`);
  } finally { useCapture.setState({ busy: false }); }
}
export const stopRecording = (): void => { if (offline) offline.stop(); else video?.stop(); };
/** What the chosen video will be, for the menu: its length after the size cap, in words. */
export const cappedLength = (w: number, h: number, fps: number, seconds: number): string => lengthLabel(Math.min(seconds, maxVideoSeconds(w, h, fps)));

/** Seconds given to one tour step: long enough for its flight to settle. */
export const TOUR_STEP_SECONDS = 15;
/** Play the current tour step again from its start and record it. */
export function recordTourStep(): void {
  const st = useApp.getState().tour;
  const tour = st && allTours().find((t) => t.id === st.id);
  if (!st || !tour?.steps[st.step]) return;
  startRecording(Math.max(TOUR_STEP_SECONDS, tour.steps[st.step].seconds ?? 0));
  if (video) showTourStep(tour, st.step);
}
