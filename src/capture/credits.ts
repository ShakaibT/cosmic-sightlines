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

/** Export sizes on offer. 'window' is the view as it is on screen; the others are whole-frame sizes, credit strip included. */
export const EXPORT_SIZES = {
  window: { label: 'This window', w: 0, h: 0 },
  '1080': { label: '1080p (1920 × 1080)', w: 1920, h: 1080 },
  '1440': { label: '1440p (2560 × 1440)', w: 2560, h: 1440 },
  '2160': { label: '4K (3840 × 2160)', w: 3840, h: 2160 },
} as const;
export type ExportSize = keyof typeof EXPORT_SIZES;
export const VIDEO_LENGTHS = [5, 10, 15, 30, 60, 120, 300] as const;
export const VIDEO_RATES = [30, 60] as const;
/** How far the camera circles its subject over the whole clip, in turns. */
export const CAMERA_MOVES = { still: { label: 'Still (or as you move it)', turns: 0 }, quarter: { label: 'Quarter turn round the subject', turns: 0.25 }, half: { label: 'Half turn', turns: 0.5 }, full: { label: 'Full turn', turns: 1 } } as const;
export type CameraMove = keyof typeof CAMERA_MOVES;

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
