/**
 * Saving the view: a picture (PNG) or a short video, each with a credit strip under it naming the site,
 * its author and the sources of what is on screen.
 *
 * The 3D canvas does not keep its picture between frames, so it is copied in the same tick it was drawn
 * (an after-render hook), onto an ordinary 2D canvas that also carries the labels and the strip.
 */
import { addAfterEffect } from '@react-three/fiber';
import { create } from 'zustand';
import { ZOOM_LEVELS } from '../core/scale';
import { ttToDate } from '../core/time';
import { angleBetween, DEG, type Vec3 } from '../core/vec';
import { engine } from '../engine';
import { imageById, shown, useImages, type SkyImage } from '../images/catalog';
import { SURVEYS, type Survey } from '../sky/surveys';
import { useApp } from '../state/store';
import { allTours } from '../tours';
import { APP_NAME, AUTHOR } from '../ui/credits';
import { capLines, captureFileName, pickVideoType, sceneCredits, siteCredit, wrapSegments, type SceneView } from './credits';

/** Longest recording, seconds. */
export const MAX_SECONDS = 60;
/** Widest video frame, pixels: wider canvases are scaled down. */
const MAX_VIDEO_WIDTH = 1920;
/** Lines of source credits a video keeps room for (its strip cannot change height part-way). */
const VIDEO_CREDIT_LINES = 2;

interface CaptureState {
  /** A recording in progress: when it began (ms), how long it will run (s). */
  recording: { started: number; seconds: number } | null;
  /** Last result or problem, shown briefly. */
  note: string | null;
}
export const useCapture = create<CaptureState>(() => ({ recording: null, note: null }));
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
    video?.frame(glCanvas);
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
    surveyShown: engine.view.surveyShown === true, look: app.viewMode === 'look',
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
interface Strip { height: number; draw: (ctx: CanvasRenderingContext2D, y: number) => void }
/** Lay out the credit strip for a picture `width` pixels wide. `maxCredits` caps the source lines (videos). */
function layoutStrip(measureCtx: CanvasRenderingContext2D, width: number, maxCredits: number | null): Strip {
  const big = Math.round(Math.max(12, Math.min(30, width / 68))), small = Math.round(big * 0.8);
  const pad = Math.round(big * 0.9), gap = Math.round(small * 0.5);
  const s = subject();
  const host = window.location.host;
  const head = siteCredit(APP_NAME, AUTHOR, host);
  measureCtx.font = `${small}px ${FONT}`;
  const measure = (t: string) => measureCtx.measureText(t).width;
  let credits = wrapSegments(sceneCredits(currentScene(measureCtx.canvas.width / Math.max(1, measureCtx.canvas.height))), width - 2 * pad, measure);
  if (maxCredits !== null) credits = capLines(credits, maxCredits, measure, width - 2 * pad);
  const lines = maxCredits ?? credits.length;
  const height = pad + big + gap + small + gap + lines * (small + gap) - gap + pad;
  return {
    height,
    draw: (ctx, y) => {
      ctx.fillStyle = '#06080d';
      ctx.fillRect(0, y, width, height);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(0, y, width, 1);
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      let ty = y + pad;
      ctx.font = `600 ${big}px ${FONT}`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(head, pad, ty, width - 2 * pad);
      ty += big + gap;
      ctx.font = `${small}px ${FONT}`;
      ctx.fillStyle = '#c9d3e6';
      ctx.fillText(s.caption, pad, ty, width - 2 * pad);
      ty += small + gap;
      ctx.fillStyle = '#8d99b0';
      for (const line of credits) { ctx.fillText(line, pad, ty, width - 2 * pad); ty += small + gap; }
    },
  };
}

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

/** The current frame with labels and the credit strip, as a canvas. Resolves after the next frame is drawn. */
export function composePicture(): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    if (!glCanvas) { reject(new Error('The 3D view is not ready yet.')); return; }
    afterFrame.push((src) => {
      try {
        const out = document.createElement('canvas');
        out.width = src.width; out.height = src.height;
        const ctx = out.getContext('2d')!;
        const strip = layoutStrip(ctx, src.width, null);
        out.height = src.height + strip.height;
        ctx.drawImage(src, 0, 0);
        drawLabels(ctx, src, src.width, src.height);
        strip.draw(ctx, src.height);
        resolve(out);
      } catch (e) { reject(e as Error); }
    });
  });
}

/** Save the current view as a PNG with its credits. */
export async function savePicture(): Promise<void> {
  try {
    const canvas = await composePicture();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error('The browser could not make the picture.');
    const s = subject();
    download(blob, captureFileName(s.name, s.iso, 'png'));
    say(`Picture saved (${canvas.width} × ${canvas.height}), credits included.`);
  } catch (e) {
    say(`Could not save the picture: ${(e as Error).message}`);
  }
}

/** The format this browser would record in, or null when it cannot record the canvas. */
export function videoFormat(): { type: string; ext: 'mp4' | 'webm' } | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype)) return null;
  return pickVideoType((t) => MediaRecorder.isTypeSupported(t));
}

interface Video { frame: (src: HTMLCanvasElement) => void; stop: () => void }
let video: Video | null = null;

/** Record the view for `seconds` (at most a minute), then save it. The video carries the credit strip. */
export function startRecording(seconds: number): void {
  if (video) return;
  const format = videoFormat();
  if (!glCanvas || !format) { say('This browser cannot record video of the view. Save a picture instead.'); return; }
  const src = glCanvas;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const scale = Math.min(1, MAX_VIDEO_WIDTH / src.width);
  const w = even(src.width * scale), viewH = even(src.height * scale);
  const out = document.createElement('canvas');
  out.width = w; out.height = viewH;
  const ctx = out.getContext('2d', { alpha: false })!;
  let strip = layoutStrip(ctx, w, VIDEO_CREDIT_LINES);
  const stripH = even(strip.height);
  out.height = viewH + stripH;
  let frames = 0;
  const frame = (c: HTMLCanvasElement) => {
    // The window may change shape while recording: the view is fitted inside the frame it started with.
    const k = Math.min(w / c.width, viewH / c.height), dw = c.width * k, dh = c.height * k;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, viewH);
    ctx.save();
    ctx.translate((w - dw) / 2, (viewH - dh) / 2);
    ctx.drawImage(c, 0, 0, dw, dh);
    drawLabels(ctx, c, dw, dh);
    ctx.restore();
    // Credits follow the scene (a tour may fly from one source's picture to another's).
    if (frames++ % 20 === 0) { strip = layoutStrip(ctx, w, VIDEO_CREDIT_LINES); ctx.fillStyle = '#06080d'; ctx.fillRect(0, viewH, w, stripH); strip.draw(ctx, viewH); }
  };
  let recorder: MediaRecorder;
  const stream = out.captureStream(30);
  try { recorder = new MediaRecorder(stream, { mimeType: format.type, videoBitsPerSecond: 12_000_000 }); }
  catch (e) { say(`Recording could not start: ${(e as Error).message}`); return; }
  const chunks: Blob[] = [];
  const s0 = subject();
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.onerror = () => { say('Recording failed part-way.'); finish(); };
  recorder.onstop = () => {
    const blob = new Blob(chunks, { type: format.type.split(';')[0] });
    if (blob.size) { download(blob, captureFileName(s0.name, s0.iso, format.ext)); say(`Video saved (${format.ext.toUpperCase()}, ${w} × ${out.height}, ${(blob.size / 1e6).toFixed(1)} MB), credits included.`); }
    else say('Recording produced no video.');
  };
  const length = Math.max(1, Math.min(MAX_SECONDS, seconds));
  const timer = window.setTimeout(() => video?.stop(), length * 1000);
  const finish = () => { window.clearTimeout(timer); video = null; stream.getTracks().forEach((t) => t.stop()); useCapture.setState({ recording: null }); };
  video = { frame, stop: () => { if (recorder.state !== 'inactive') recorder.stop(); finish(); } };
  frame(src);
  recorder.start(1000);
  useCapture.setState({ recording: { started: performance.now(), seconds: length }, note: null });
}
export const stopRecording = (): void => video?.stop();

/** Seconds given to one tour step: long enough for its flight to settle. */
export const TOUR_STEP_SECONDS = 15;
/** Play the current tour step again from its start and record it. */
export function recordTourStep(): void {
  const st = useApp.getState().tour;
  const step = st && allTours().find((t) => t.id === st.id)?.steps[st.step];
  if (!step) return;
  startRecording(TOUR_STEP_SECONDS);
  if (video) step.run();
}
