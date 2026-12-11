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
import { allTours, showTourStep } from '../tours';
import { APP_NAME, AUTHOR } from '../ui/credits';
import { CAMERA_MOVES, capLines, captureFileName, EXPORT_SIZES, lengthLabel, maxVideoSeconds, pickVideoType, sceneCredits, siteCredit, stageBox, videoBitrate, wrapSegments, type CameraMove, type ExportSize, type SceneView } from './credits';

/** Longest recording, seconds. */
export const MAX_SECONDS = 300;
/** Widest video frame, pixels: wider canvases are scaled down. */
const MAX_VIDEO_WIDTH = 3840;
/** Lines of source credits a video keeps room for (its strip cannot change height part-way). */
const VIDEO_CREDIT_LINES = 2;

export interface CaptureOptions { size: ExportSize; seconds: number; fps: 30 | 60; move: CameraMove }
interface CaptureState {
  /** A recording in progress: when it began (ms), how long it will run (s); `frames` while it is drawn frame by frame. */
  recording: { started: number; seconds: number; frames?: { done: number; total: number } } | null;
  /** Last result or problem, shown briefly. */
  note: string | null;
  /** What the next picture or video will be. */
  options: CaptureOptions;
  /** While an export is drawn at its own size: the box the 3D view takes on the page and its pixel density. */
  stage: { cssW: number; cssH: number; dpr: number } | null;
  /** A picture is being prepared. */
  busy: boolean;
}
export const useCapture = create<CaptureState>(() => ({ recording: null, note: null, options: { size: 'window', seconds: 10, fps: 30, move: 'still' }, stage: null, busy: false }));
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
interface Strip { height: number; lines: number; draw: (ctx: CanvasRenderingContext2D, y: number) => void }
/** Lay out the credit strip for a picture `width` pixels wide. `maxCredits` caps the source lines (videos). */
function layoutStrip(measureCtx: CanvasRenderingContext2D, width: number, maxCredits: number | null): Strip {
  const big = Math.round(Math.max(12, Math.min(36, width / 68))), small = Math.round(big * 0.8);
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
    height, lines,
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

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
/** The canvas after the next frame is drawn. */
const nextFrame = (): Promise<HTMLCanvasElement> => new Promise((resolve) => { afterFrame.push(resolve); });

interface Frame { w: number; viewH: number; stripH: number; lines: number; staged: boolean }
/**
 * Get the 3D view ready to be drawn at an export size. For a fixed size the whole frame, credit strip
 * included, is exactly that size, so the view is re-drawn at the frame's width and the height left
 * above the strip, whatever the window's shape. `maxCredits` caps the credit lines (videos).
 */
async function prepare(size: ExportSize, maxCredits: number | null): Promise<Frame> {
  if (!glCanvas) throw new Error('The 3D view is not ready yet.');
  const probe = document.createElement('canvas');
  if (size === 'window') {
    const scale = Math.min(1, MAX_VIDEO_WIDTH / glCanvas.width);
    const w = even(glCanvas.width * scale), viewH = even(glCanvas.height * scale);
    probe.width = w; probe.height = viewH;
    const strip = layoutStrip(probe.getContext('2d')!, w, maxCredits);
    return { w, viewH, stripH: even(strip.height), lines: strip.lines, staged: false };
  }
  const { w, h } = EXPORT_SIZES[size];
  probe.width = w; probe.height = h;
  const strip = layoutStrip(probe.getContext('2d')!, w, maxCredits);
  const stripH = even(strip.height), viewH = h - stripH;
  useCapture.setState({ stage: stageBox(w, viewH, window.innerWidth, window.innerHeight) });
  // The view takes a few frames to take its new size; then two more so labels and glow settle.
  for (let i = 0; i < 90; i++) {
    const c = await nextFrame();
    if (Math.abs(c.width - w) <= 2 && Math.abs(c.height - viewH) <= 2) break;
  }
  await nextFrame(); await nextFrame();
  return { w, viewH, stripH, lines: strip.lines, staged: true };
}
const unstage = (): void => useCapture.setState({ stage: null });

/** Draw one frame of the view, its labels and (when `withStrip`) its credit strip onto an export canvas. */
function compose(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, f: Frame, withStrip: boolean): void {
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
  if (withStrip) {
    const strip = layoutStrip(ctx, f.w, f.lines);
    ctx.fillStyle = '#06080d';
    ctx.fillRect(0, f.viewH, f.w, f.stripH);
    strip.draw(ctx, f.viewH);
  }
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
    download(blob, captureFileName(s.name, s.iso, 'png'));
    say(`Picture saved (${canvas.width} × ${canvas.height}), credits included.`);
  } catch (e) {
    say(`Could not save the picture: ${(e as Error).message}`);
  } finally { useCapture.setState({ busy: false }); }
}

/** The format this browser would record in, or null when it cannot record the canvas. */
export function videoFormat(): { type: string; ext: 'mp4' | 'webm' } | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype)) return null;
  return pickVideoType((t) => MediaRecorder.isTypeSupported(t));
}

interface Video { frame: (src: HTMLCanvasElement) => void; stop: () => void }
let video: Video | null = null;

/** Turn the camera round its subject: `turns` over `seconds`, advanced by `dt` seconds. Only while circling a body. */
function moveCamera(turns: number, seconds: number, dt: number): void {
  if (!turns || engine.cam.mode !== 'orbit') return;
  engine.cam.lookTarget = null;
  engine.cam.az += (turns * 2 * Math.PI * dt) / seconds;
}

/**
 * Record the view in real time for `seconds`, then save it: what the screen shows, as fast as this
 * computer draws it. Used for tour steps and where the browser cannot encode frame by frame.
 */
export function startRecording(seconds: number, fps: 30 | 60 = 30, move: CameraMove = 'still'): void {
  if (video || offline) return;
  const format = videoFormat();
  if (!glCanvas || !format) { say('This browser cannot record video of the view. Save a picture instead.'); return; }
  const src = glCanvas;
  const scale = Math.min(1, MAX_VIDEO_WIDTH / src.width);
  const w = even(src.width * scale), viewH = even(src.height * scale);
  const out = document.createElement('canvas');
  out.width = w; out.height = viewH;
  const ctx = out.getContext('2d', { alpha: false })!;
  const first = layoutStrip(ctx, w, VIDEO_CREDIT_LINES);
  const f: Frame = { w, viewH, stripH: even(first.height), lines: VIDEO_CREDIT_LINES, staged: false };
  out.height = viewH + f.stripH;
  let frames = 0;
  // Credits follow the scene (a tour may fly from one source's picture to another's).
  const frame = (c: HTMLCanvasElement) => compose(ctx, c, f, frames++ % 20 === 0);
  let recorder: MediaRecorder;
  const stream = out.captureStream(fps);
  try { recorder = new MediaRecorder(stream, { mimeType: format.type, videoBitsPerSecond: videoBitrate(w, out.height, fps) }); }
  catch (e) { say(`Recording could not start: ${(e as Error).message}`); return; }
  const chunks: Blob[] = [];
  const s0 = subject();
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.onerror = () => { say('Recording failed part-way.'); finish(); };
  recorder.onstop = () => {
    const blob = new Blob(chunks, { type: format.type.split(';')[0] });
    if (blob.size) { download(blob, captureFileName(s0.name, s0.iso, format.ext)); say(`Video saved (${format.ext.toUpperCase()}, ${w} × ${out.height}, recorded in real time, ${(blob.size / 1e6).toFixed(1)} MB), credits included.`); }
    else say('Recording produced no video.');
  };
  const length = Math.max(1, Math.min(MAX_SECONDS, seconds));
  const timer = window.setTimeout(() => video?.stop(), length * 1000);
  const finish = () => { window.clearTimeout(timer); video = null; realtimeMove = null; stream.getTracks().forEach((t) => t.stop()); useCapture.setState({ recording: null }); };
  video = { frame, stop: () => { if (recorder.state !== 'inactive') recorder.stop(); finish(); } };
  realtimeMove = { turns: CAMERA_MOVES[move].turns, seconds: length };
  frame(src);
  recorder.start(1000);
  useCapture.setState({ recording: { started: performance.now(), seconds: length }, note: null });
}
let realtimeMove: { turns: number; seconds: number } | null = null;

/** A video being drawn one frame at a time and encoded as it goes. */
interface Offline {
  fps: number; total: number; done: number; seconds: number; turns: number;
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
    offline.pending = offline.ready();
    if (!offline.pending) return 0;
    moveCamera(offline.turns, offline.seconds, 1 / offline.fps);
    return 1 / offline.fps;
  }
  if (video && realtimeMove) moveCamera(realtimeMove.turns, realtimeMove.seconds, Math.min(dt, 0.1));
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

/**
 * Make a video with the settings chosen in the capture menu. Where the browser can encode frames
 * itself, the clip is drawn one frame at a time at the chosen size and rate (an MP4); otherwise the
 * window is recorded in real time.
 */
export async function recordVideo(): Promise<void> {
  if (video || offline || useCapture.getState().busy) return;
  const o = useCapture.getState().options;
  if (!glCanvas) { say('The 3D view is not ready yet.'); return; }
  const fixed = EXPORT_SIZES[o.size];
  const wGuess = o.size === 'window' ? even(Math.min(glCanvas.width, MAX_VIDEO_WIDTH)) : fixed.w;
  const hGuess = o.size === 'window' ? even(glCanvas.height) : fixed.h;
  const seconds = Math.max(1, Math.min(o.seconds, maxVideoSeconds(wGuess, hGuess, o.fps)));
  if (!(await h264Config(wGuess, hGuess, o.fps))) {
    startRecording(seconds, o.fps, o.move);
    if (video && o.size !== 'window') say('This browser cannot draw a video frame by frame, so it is recording this window in real time instead of the chosen size.');
    return;
  }
  useCapture.setState({ busy: true });
  let f: Frame;
  try {
    f = await prepare(o.size, VIDEO_CREDIT_LINES);
    const w = f.w, h = f.viewH + f.stripH;
    const config = await h264Config(w, h, o.fps);
    if (!config) throw new Error('this size is not supported by the video encoder here');
    const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({ target, video: { codec: 'avc', width: w, height: h, frameRate: o.fps }, fastStart: 'in-memory' });
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    const ctx = out.getContext('2d', { alpha: false })!;
    const s0 = subject();
    let failed: string | null = null, closing = false;
    const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failed = e.message; void end(); } });
    encoder.configure(config);
    const total = Math.round(seconds * o.fps);
    const end = async (): Promise<void> => {
      if (closing) return;
      closing = true;
      const made = offline?.done ?? 0;
      offline = null;
      unstage();
      try {
        if (failed) throw new Error(failed);
        await encoder.flush();
        muxer.finalize();
        const blob = new Blob([target.buffer], { type: 'video/mp4' });
        if (!made || !blob.size) say('Recording produced no video.');
        else { download(blob, captureFileName(s0.name, s0.iso, 'mp4')); say(`Video saved (MP4, ${w} × ${h}, ${o.fps} frames a second, ${(made / o.fps).toFixed(0)} s, ${(blob.size / 1e6).toFixed(1)} MB), credits included.`); }
      } catch (e) { say(`The video could not be made: ${(e as Error).message}`); }
      finally { if (encoder.state !== 'closed') encoder.close(); useCapture.setState({ recording: null }); }
    };
    offline = {
      fps: o.fps, total, done: 0, seconds, turns: CAMERA_MOVES[o.move].turns, pending: false,
      ready: () => !closing && encoder.encodeQueueSize <= 2,
      drawn: (src) => {
        const me = offline;
        if (!me || !me.pending || closing) return;
        me.pending = false;
        compose(ctx, src, f, me.done % 20 === 0);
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
