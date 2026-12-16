/**
 * What a saved picture or video must credit: the sources of whatever is on screen. Pure, so it can be
 * tested against a described scene without a browser.
 */
import { SURVEYS, type Survey, type SurveyId } from '../sky/surveys';
import type { LayerKey } from '../state/store';

export interface SceneImage { title: string; telescope: string; credit: string | null }

/** The parts of the scene that decide which sources are on screen. */
export interface SceneView {
  /** Scale tier, 1 (Earth) to 6 (universe), and zoom stop, 1 to 8. */
  tier: number;
  level: number;
  layers: Partial<Record<LayerKey, boolean>>;
  survey: SurveyId;
  /** Whether the survey sky is actually drawn (it only shows near the Sun, and visible light only when zoomed in). */
  surveyShown: boolean;
  /** Looking out at the sky from one spot (planets and spacecraft are then points at most), not circling a body. */
  look?: boolean;
  /** Credit for the close-up pictures of Earth on screen, if any. */
  earthCredit?: string | null;
  /** Telescope images inside the field of view, the selected one first. */
  images: SceneImage[];
}

/** Credit used when an image's release page gave no credit line of its own. */
const TELESCOPE_CREDIT: Record<string, string> = { Roman: 'NASA, STScI, Caltech/IPAC', JWST: 'NASA, ESA, CSA, STScI', Hubble: 'NASA, ESA' };
const TELESCOPE_NAME: Record<string, string> = { Roman: 'Roman', JWST: 'Webb', Hubble: 'Hubble', Chandra: 'Chandra', Spitzer: 'Spitzer', Euclid: 'Euclid', Rubin: 'Rubin' };

/** At most this many images are credited by name; the rest are counted. */
export const MAX_IMAGE_CREDITS = 3;

/** One credit per source on screen, most specific first. */
export function sceneCredits(v: SceneView): string[] {
  const on = (k: LayerKey) => v.layers[k] === true;
  const out: string[] = [];
  const nearSun = v.tier <= 3;

  if (nearSun && on('images')) {
    for (const im of v.images.slice(0, MAX_IMAGE_CREDITS))
      out.push(`${im.title} (${TELESCOPE_NAME[im.telescope] ?? im.telescope}): ${im.credit ?? TELESCOPE_CREDIT[im.telescope] ?? 'see the site'}`);
    const more = v.images.length - MAX_IMAGE_CREDITS;
    if (more > 0) out.push(`${more} more image${more === 1 ? '' : 's'}: credits on the site`);
  }
  const survey: Survey = SURVEYS[v.survey];
  const surveyOn = nearSun && on('survey') && v.surveyShown;
  if (surveyOn) out.push(`Sky in ${survey.band.toLowerCase()} light: ${survey.credit}`);
  // A whole-sky survey covers the panorama; visible light only fills it in, so both are on screen.
  if (v.tier <= 4 && on('milkyWay') && !(surveyOn && survey.wholeSky)) out.push('Milky Way panorama: NASA Scientific Visualization Studio, Deep Star Maps 2020');
  if (v.tier <= 4 && on('stars')) out.push('Stars: HYG v4.4, David Nash (CC BY-SA 4.0)');
  if (nearSun && on('constellations')) out.push('Constellation figures: d3-celestial, Olaf Frohn');
  if (nearSun && on('compare')) out.push('Camera outlines: STScI aperture files (pysiaf)');

  const bodies = !v.look;
  if (bodies && v.earthCredit) out.push(`Earth close-up: ${v.earthCredit}`);
  if (bodies && v.tier <= 2) out.push('Earth and Moon maps: NASA Blue Marble, Black Marble, SVS CGI Moon Kit');
  if (bodies && v.tier <= 3) out.push('Sun and planet maps: Solar System Scope (CC BY 4.0)');
  if (bodies && v.tier <= 2 && on('models')) out.push('Spacecraft models: NASA, ESA');
  if (bodies && v.tier <= 3) out.push('Positions: NASA/JPL Horizons, CelesTrak, astronomy-engine');

  if (v.tier === 5 && on('galaxyModel')) out.push('Milky Way from above: NASA/JPL-Caltech/ESO/R. Hurt (CC BY 4.0)');
  if (v.tier >= 5 && on('localGroup')) out.push('Local Group: McConnachie 2012; galaxy pictures ESA/Hubble, ESO, DSS2 (D. De Martin), ESO/VISTA VMC (CC BY 4.0)');
  if (v.tier === 6 && on('galaxyMap')) out.push('Galaxy map: 2MASS Redshift Survey, Huchra et al. 2012');
  if (v.level === 8 && on('horizon')) out.push('Microwave background: ESA and the Planck Collaboration (CC BY-SA 3.0 IGO)');
  return out;
}

/** The first line of the strip: the site, who made it, and where it lives. */
export const siteCredit = (name: string, author: string, host: string): string => [name, author, host].filter(Boolean).join(' · ');

/**
 * Break segments into lines no wider than `maxWidth`, keeping each segment whole where it fits and
 * breaking a segment at spaces where it does not. Segments on one line are joined by `gap`.
 */
export function wrapSegments(segments: string[], maxWidth: number, measure: (s: string) => number, gap = '   ·   '): string[] {
  const lines: string[] = [];
  let line = '';
  const push = () => { if (line) lines.push(line); line = ''; };
  for (const seg of segments) {
    const joined = line ? line + gap + seg : seg;
    if (measure(joined) <= maxWidth) { line = joined; continue; }
    push();
    if (measure(seg) <= maxWidth) { line = seg; continue; }
    for (const word of seg.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next) > maxWidth) { push(); line = word; } else line = next;
    }
  }
  push();
  return lines;
}

/** Keep the first `max` lines; when some are dropped, the last kept line says where the rest are. */
export function capLines(lines: string[], max: number, measure: (s: string) => number, maxWidth: number, tail = ' … full credits on the site'): string[] {
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  let last = kept[max - 1];
  while (last.length > 0 && measure(last + tail) > maxWidth) last = last.slice(0, last.lastIndexOf(' ') > 0 ? last.lastIndexOf(' ') : 0);
  kept[max - 1] = (last + tail).trim();
  return kept;
}

/** Recording formats in order of preference: MP4 plays almost everywhere, WebM is what the others can make. */
export const VIDEO_TYPES = ['video/mp4;codecs=avc1.64003E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'] as const;
/** The first format this browser says it can record, with its file extension; null when it can record none. */
export function pickVideoType(supported: (type: string) => boolean): { type: string; ext: 'mp4' | 'webm' } | null {
  const type = VIDEO_TYPES.find((t) => supported(t));
  return type ? { type, ext: type.startsWith('video/mp4') ? 'mp4' : 'webm' } : null;
}

/** A file name from the site, what is shown and the simulated date: lower case, no spaces. */
export function captureFileName(subject: string, isoDate: string | null, ext: string): string {
  const slug = (s: string) => s.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-');
  return ['cosmic-sightlines', slug(subject), isoDate?.slice(0, 10)].filter(Boolean).join('_') + '.' + ext;
}

/** The address of a view with the panels hidden, for use inside a frame on another page. */
export function embedUrl(viewUrl: string): string {
  const u = new URL(viewUrl);
  u.searchParams.set('embed', '1');
  return u.toString();
}
/** The same view on the full site (what the credit inside a frame links to). */
export function fullUrl(viewUrl: string): string {
  const u = new URL(viewUrl);
  u.searchParams.delete('embed');
  return u.toString();
}
/** Copy-paste HTML that shows a view on another page. */
export function embedSnippet(viewUrl: string, title: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<iframe src="${esc(embedUrl(viewUrl))}" title="${esc(title)}" width="800" height="500" style="border:0;max-width:100%" loading="lazy" allowfullscreen></iframe>`;
}

/**
 * The parts of a tall frame the video apps cover with their own captions and buttons, as shares of the
 * frame. Meta's ads guide for Instagram Reels (read 2026-12-15) says to leave "at least 14% of the top,
 * 35% of the bottom, and 6% on each side" free of text and anything important; it is the strictest rule
 * any of the three apps publishes as numbers, so one set serves Reels, Shorts and TikTok.
 */
export interface SafeArea { top: number; bottom: number; side: number }
export const TALL_SAFE: SafeArea = { top: 0.14, bottom: 0.35, side: 0.06 };
export interface ExportShape { label: string; w: number; h: number; safe?: SafeArea }
/**
 * Export sizes on offer. 'window' is the view as it is on screen; the others are whole-frame sizes,
 * credit strip included. A size with a `safe` area has no strip: the view fills the frame and the
 * credits are written over it, inside that area.
 */
export const EXPORT_SIZES = {
  window: { label: 'This window', w: 0, h: 0 },
  tall: { label: 'Tall 9:16 (1080 × 1920): Reels, Shorts, TikTok', w: 1080, h: 1920, safe: TALL_SAFE },
  portrait: { label: 'Portrait 4:5 (1080 × 1350)', w: 1080, h: 1350 },
  square: { label: 'Square (1080 × 1080)', w: 1080, h: 1080 },
  '1080': { label: '1080p (1920 × 1080)', w: 1920, h: 1080 },
  '1440': { label: '1440p (2560 × 1440)', w: 2560, h: 1440 },
  '2160': { label: '4K (3840 × 2160)', w: 3840, h: 2160 },
} as const satisfies Record<string, ExportShape>;
export type ExportSize = keyof typeof EXPORT_SIZES;
/**
 * The frame a chosen size gives, in pixels. `best` asks for the same shape at 4K scale: the tall, 4:5 and
 * square frames doubled (2160 wide), and every wide frame, the window included, at 3840 × 2160.
 */
export function exportDims(size: ExportSize, best = false): { w: number; h: number } {
  const { w, h } = EXPORT_SIZES[size];
  if (!best) return { w, h };
  return w && h >= w ? { w: w * 2, h: h * 2 } : { w: 3840, h: 2160 };
}
export const safeOf = (size: ExportSize): SafeArea | null => (EXPORT_SIZES[size] as ExportShape).safe ?? null;
/** The box inside a `w` by `h` frame that the apps leave clear, in pixels. */
export function safeBox(w: number, h: number, safe: SafeArea): { x: number; y: number; w: number; h: number } {
  const x = Math.round(w * safe.side), y = Math.round(h * safe.top);
  return { x, y, w: w - 2 * x, h: Math.round(h * (1 - safe.bottom)) - y };
}
/** How far below the middle of the frame the middle of the clear box sits, pixels (negative: above). The subject is drawn there. */
export const safeShift = (h: number, safe: SafeArea): number => ((safe.top - safe.bottom) / 2) * h;
export const VIDEO_LENGTHS = [5, 10, 15, 30, 60, 120, 300] as const;
export const VIDEO_RATES = [30, 60] as const;
/**
 * What the camera does over a clip. `turns`: how far it circles its subject. `zoom`: 'in' ends on the
 * view as it was framed, having started farther back; 'out' starts there and draws back.
 */
export const CAMERA_MOVES = {
  still: { label: 'Still (or as you move it)', turns: 0, zoom: null },
  push: { label: 'Push in: ends on this view', turns: 0, zoom: 'in' },
  pull: { label: 'Pull back: starts on this view', turns: 0, zoom: 'out' },
  quarter: { label: 'Quarter turn round the subject', turns: 0.25, zoom: null },
  half: { label: 'Half turn', turns: 0.5, zoom: null },
  full: { label: 'Full turn', turns: 1, zoom: null },
} as const satisfies Record<string, { label: string; turns: number; zoom: 'in' | 'out' | null }>;
export type CameraMove = keyof typeof CAMERA_MOVES;
/** How many times farther back (or wider) the far end of a push or pull is. */
export const ZOOM_SPAN = 5;
/** Slow at both ends, 0 to 1. */
export const ease = (u: number): number => { const t = Math.max(0, Math.min(1, u)); return t * t * (3 - 2 * t); };
export interface ShotStart { az: number; dist: number; fov: number; look: boolean }
/**
 * Where the camera is a share `u` (0 to 1) of the way through a clip, from where it stood when the clip
 * began. It depends on nothing else, so a clip drawn twice is the same clip. Looking out from one spot
 * the zoom changes the field of view (never wider than `maxFov`); circling a body it changes the distance
 * (never beyond `maxDist`), and only then can the camera turn round its subject.
 */
export function shotAt(move: CameraMove, u: number, start: ShotStart, maxFov = 100, maxDist = Infinity): { az: number; dist: number; fov: number } {
  const m = CAMERA_MOVES[move];
  const t = Math.max(0, Math.min(1, u));
  const out = m.zoom === 'in' ? 1 - ease(t) : m.zoom === 'out' ? ease(t) : 0;
  const far = start.look ? Math.min(ZOOM_SPAN, maxFov / start.fov) : Math.min(ZOOM_SPAN, maxDist / start.dist);
  const k = Math.max(1, far) ** out;
  return { az: start.look ? start.az : start.az + m.turns * 2 * Math.PI * t, dist: start.look ? start.dist : start.dist * k, fov: start.look ? start.fov * k : start.fov };
}

/** Stretches of simulated time a clip can run through, whatever its length. 'clock' leaves the clock as the visitor set it. */
export const TIME_LAPSES = {
  clock: { label: 'As the clock is set', seconds: 0 },
  orbit: { label: 'One and a half hours (a Hubble orbit)', seconds: 5400 },
  hours: { label: 'Four hours (an eclipse)', seconds: 4 * 3600 },
  day: { label: 'One day', seconds: 86_400 },
  month: { label: 'Thirty days', seconds: 30 * 86_400 },
  halfYear: { label: 'Half a year (Roman’s loop round L2)', seconds: 182.625 * 86_400 },
  year: { label: 'One year', seconds: 365.25 * 86_400 },
} as const satisfies Record<string, { label: string; seconds: number }>;
export type TimeLapse = keyof typeof TIME_LAPSES;
/** The clock's speed in words, for the clip: simulated seconds that pass in one second of video. Null at real time or stopped. */
export function speedLabel(simPerSecond: number): string | null {
  const s = Math.abs(simPerSecond);
  if (!Number.isFinite(s) || s < 1.5) return null;
  const units: [number, string][] = [[365.25 * 86_400, 'year'], [86_400, 'day'], [3600, 'hour'], [60, 'minute'], [1, 'second']];
  const [size, name] = units.find(([n]) => s >= n * 0.995) ?? units[4];
  const n = s / size, shown = n >= 100 ? Math.round(n).toLocaleString('en-US') : n >= 10 ? n.toFixed(0) : (Math.round(n * 10) / 10).toString();
  return `1 second = ${shown} ${name}${shown === '1' ? '' : 's'}`;
}

/** Seconds the title stays up at the start of a clip, and the end card at its end; each fades over `CARD_FADE`. */
export const TITLE_SECONDS = 1.5, END_SECONDS = 1.5, CARD_FADE = 0.5;
/** Clips shorter than this get no cards: there would be nothing left between them. */
export const MIN_CARD_CLIP = 6;
/** How strongly the title (0 to 1) is drawn `t` seconds into a clip. */
export const titleAlpha = (t: number): number => Math.max(0, Math.min(1, (TITLE_SECONDS + CARD_FADE - t) / CARD_FADE));
/** How strongly the end card is drawn `t` seconds into a clip `seconds` long. */
export const endAlpha = (t: number, seconds: number): number => Math.max(0, Math.min(1, (t - (seconds - END_SECONDS)) / CARD_FADE));
/** The visitor's own line for the title, tidied: one line, no more than `MAX_TITLE` characters. */
export const MAX_TITLE = 60;
export const tidyTitle = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);

/** Video bit rate for a frame size and rate, bits per second: generous, because star fields compress badly. */
export const videoBitrate = (w: number, h: number, fps: number): number => Math.round(Math.max(8e6, w * h * fps * 0.12));
/** A video is built in memory before it is saved, so its size is capped. */
export const MAX_VIDEO_BYTES = 1.5e9;
export const videoBytes = (w: number, h: number, fps: number, seconds: number): number => (videoBitrate(w, h, fps) / 8) * seconds;
/** Longest clip allowed at a size and rate, seconds (never more than five minutes). */
export const maxVideoSeconds = (w: number, h: number, fps: number): number => Math.min(300, Math.floor(MAX_VIDEO_BYTES / (videoBitrate(w, h, fps) / 8)));
export const lengthLabel = (s: number): string => (s < 60 ? `${s} seconds` : s === 60 ? '1 minute' : `${s / 60} minutes`);

/**
 * Where the 3D view sits on the page while it is drawn at an export size: a box of the export's shape
 * that fits the window, and the pixel density that makes its drawing buffer `w` by `viewH` pixels.
 */
export function stageBox(w: number, viewH: number, winW: number, winH: number): { cssW: number; cssH: number; dpr: number } {
  const dpr = Math.max(w / winW, viewH / winH);
  return { cssW: w / dpr, cssH: viewH / dpr, dpr };
}
