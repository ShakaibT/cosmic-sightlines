import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { capLines, captureFileName, embedSnippet, embedUrl, fullUrl, MAX_IMAGE_CREDITS, pickVideoType, sceneCredits, siteCredit, wrapSegments, type SceneView } from '../src/capture/credits';
import { isEmbedSearch } from '../src/embed';
import { SURVEYS } from '../src/sky/surveys';
import { useApp } from '../src/state/store';
import { APP_NAME, AUTHOR } from '../src/ui/credits';

const manifest = JSON.parse(readFileSync(join(__dirname, '..', 'public', 'data', 'images', 'images.json'), 'utf8')) as { images: { id: string; title: string; telescope?: string; curated: { title?: string }; release: { credit?: string | null } }[] };
const image = (id: string) => { const m = manifest.images.find((i) => i.id === id)!; return { title: m.curated.title ?? m.title, telescope: m.telescope ?? 'Roman', credit: m.release.credit ?? null }; };
const defaults = useApp.getState().layers;
const scene = (over: Partial<SceneView>): SceneView => ({ tier: 1, level: 1, layers: defaults, survey: 'dss', surveyShown: false, images: [], ...over });
const has = (lines: string[], re: RegExp) => lines.some((l) => re.test(l));

describe('credits for what is on screen', () => {
  it('the Carina zoom credits Roman’s image with its published credit line, first', () => {
    const lines = sceneCredits(scene({ images: [image('carina-nebula-complex')], surveyShown: true }));
    expect(lines[0]).toMatch(/Carina/);
    expect(lines[0]).toContain('(Roman)');
    expect(lines[0]).toContain('NASA, STScI, Caltech/IPAC');
    // Zoomed in on visible light, the survey tiles fill the background and are credited too.
    expect(has(lines, /Digitized Sky Survey|DSS/)).toBe(true);
    // Looking out at the sky, the planet maps and spacecraft models are not in the picture and are not credited.
    const looking = sceneCredits(scene({ images: [image('carina-nebula-complex')], look: true }));
    expect(has(looking, /Blue Marble|Solar System Scope|Spacecraft models|Horizons/)).toBe(false);
    expect(has(looking, /HYG/) && looking[0].includes('NASA, STScI, Caltech/IPAC')).toBe(true);
  });

  it('a Hubble or Webb image carries its own full credit line, not a shortened one', () => {
    for (const id of ['hubble-orion', 'jwst-crab']) {
      const im = image(id);
      expect(sceneCredits(scene({ images: [im] }))[0]).toContain(im.credit!);
    }
  });

  it('an image with no credit line on its release page falls back to its telescope’s credit', () => {
    expect(sceneCredits(scene({ images: [{ title: 'X', telescope: 'Roman', credit: null }] }))[0]).toBe('X (Roman): NASA, STScI, Caltech/IPAC');
  });

  it('names at most a few images and counts the rest; none when the image layer is off or far from the Sun', () => {
    const many = manifest.images.slice(0, 6).map((m) => image(m.id));
    const lines = sceneCredits(scene({ images: many }));
    expect(lines.filter((l) => /\((Roman|Webb|Hubble)\)/.test(l))).toHaveLength(MAX_IMAGE_CREDITS);
    expect(has(lines, /^3 more images/)).toBe(true);
    expect(has(sceneCredits(scene({ images: many, layers: { ...defaults, images: false } })), /\(Roman\)/)).toBe(false);
    expect(has(sceneCredits(scene({ images: many, tier: 5, level: 5 })), /\(Roman\)/)).toBe(false);
  });

  it('a whole-sky survey is credited in place of the Milky Way panorama; visible light keeps both', () => {
    const xray = sceneCredits(scene({ survey: 'rass', surveyShown: true, layers: { ...defaults, survey: true } }));
    expect(has(xray, /^Sky in x-ray light: /)).toBe(true);
    expect(xray.find((l) => l.startsWith('Sky in'))).toContain(SURVEYS.rass.credit);
    expect(has(xray, /Milky Way panorama/)).toBe(false);
    const wide = sceneCredits(scene({ survey: 'dss', surveyShown: false, layers: { ...defaults, survey: true } }));
    expect(has(wide, /Milky Way panorama: NASA/)).toBe(true);
    expect(has(wide, /^Sky in/)).toBe(false);
    const zoomed = sceneCredits(scene({ survey: 'dss', surveyShown: true, layers: { ...defaults, survey: true } }));
    expect(has(zoomed, /Milky Way panorama/) && has(zoomed, /^Sky in visible light/)).toBe(true);
    // The survey layer switched off credits nothing from it, whatever was last chosen.
    expect(has(sceneCredits(scene({ survey: 'rass', surveyShown: false, layers: { ...defaults, survey: false } })), /^Sky in/)).toBe(false);
  });

  it('follows the zoom level: Earth maps near Earth, the galaxy picture at the Milky Way, the galaxy map beyond', () => {
    const all = Object.fromEntries(Object.keys(defaults).map((k) => [k, true])) as typeof defaults;
    const earth = sceneCredits(scene({ tier: 1, level: 1, layers: all }));
    expect(has(earth, /Blue Marble/) && has(earth, /Horizons/) && has(earth, /Spacecraft models/) && has(earth, /HYG/)).toBe(true);
    expect(has(earth, /R\. Hurt|Redshift Survey|Planck Collaboration \(CC/)).toBe(false);
    const solar = sceneCredits(scene({ tier: 3, level: 3, layers: all }));
    expect(has(solar, /Solar System Scope \(CC BY 4\.0\)/)).toBe(true);
    expect(has(solar, /Blue Marble/)).toBe(false);
    const galaxy = sceneCredits(scene({ tier: 5, level: 5, layers: all }));
    expect(has(galaxy, /R\. Hurt \(CC BY 4\.0\)/)).toBe(true);
    expect(has(galaxy, /Blue Marble|HYG|Horizons|Milky Way panorama/)).toBe(false);
    const universe = sceneCredits(scene({ tier: 6, level: 8, layers: all }));
    expect(has(universe, /2MASS Redshift Survey/) && has(universe, /Planck Collaboration/) && has(universe, /McConnachie/)).toBe(true);
    expect(has(sceneCredits(scene({ tier: 6, level: 7, layers: all })), /Microwave background/)).toBe(false);
    // Licences that require naming the licence carry it.
    expect(has(earth, /HYG v4\.4, David Nash \(CC BY-SA 4\.0\)/)).toBe(true);
  });

  it('the first line names the site and its author', () => {
    expect(siteCredit(APP_NAME, AUTHOR, 'example.org')).toBe(`Cosmic Sightlines · ${AUTHOR} · example.org`);
    expect(AUTHOR.length).toBeGreaterThan(0);
    expect(siteCredit(APP_NAME, '', 'example.org')).toBe('Cosmic Sightlines · example.org');
  });
});

describe('credit strip layout', () => {
  const measure = (s: string) => s.length; // one unit per character
  it('keeps whole credits together where they fit and never exceeds the width', () => {
    const lines = wrapSegments(['aaaa bbbb', 'cccc', 'dddd eeee ffff gggg hhhh'], 14, measure, ' | ');
    expect(lines).toEqual(['aaaa bbbb', 'cccc', 'dddd eeee ffff', 'gggg hhhh']);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(14);
    expect(wrapSegments(['aa', 'bb', 'cc'], 14, measure, ' | ')).toEqual(['aa | bb | cc']);
    expect(wrapSegments([], 10, measure)).toEqual([]);
  });
  it('loses no words when wrapping the credits of a real scene', () => {
    const segs = sceneCredits(scene({ images: [image('hubble-tarantula'), image('jwst-tarantula')], surveyShown: true }));
    const lines = wrapSegments(segs, 90, measure, ' | ');
    expect(lines.join(' ').replace(/ \| /g, ' ').split(' ').sort()).toEqual(segs.join(' ').split(' ').sort());
  });
  it('a video’s fixed strip keeps the first lines and says where the rest are', () => {
    const capped = capLines(['one two three', 'four five six', 'seven'], 2, measure, 30, ' … more');
    expect(capped).toEqual(['one two three', 'four five six … more']);
    const tight = capLines(['one two three', 'four five six', 'seven'], 2, measure, 16, ' … more');
    expect(tight[1]).toBe('four five … more');
    expect(capLines(['one', 'four five six', 'seven'], 2, measure, 12, ' … more')[1]).toBe('four … more');
    expect(capLines(['a', 'b'], 2, measure, 10)).toEqual(['a', 'b']);
  });
});

describe('video format and file names', () => {
  it('prefers MP4, falls back to WebM, and says when nothing can be recorded', () => {
    expect(pickVideoType(() => true)).toEqual({ type: 'video/mp4;codecs=avc1.64003E', ext: 'mp4' });
    expect(pickVideoType((t) => t.startsWith('video/webm'))).toEqual({ type: 'video/webm;codecs=vp9', ext: 'webm' });
    expect(pickVideoType((t) => t === 'video/mp4')).toEqual({ type: 'video/mp4', ext: 'mp4' });
    expect(pickVideoType(() => false)).toBeNull();
  });
  it('file names say what and when, without spaces or odd characters', () => {
    expect(captureFileName('Carina Nebula', '2026-10-08T07:40:00.000Z', 'png')).toBe('cosmic-sightlines_carina-nebula_2026-10-08.png');
    expect(captureFileName('Stephan’s Quintet', null, 'mp4')).toBe('cosmic-sightlines_stephans-quintet.mp4');
  });
});

describe('embed mode', () => {
  const view = 'https://example.org/?x=1#v=1&img=carina-nebula-complex';
  it('is switched on by embed=1 only', () => {
    expect(isEmbedSearch('?embed=1')).toBe(true);
    expect(isEmbedSearch('?a=b&embed=1')).toBe(true);
    expect(isEmbedSearch('?embed=0')).toBe(false);
    expect(isEmbedSearch('')).toBe(false);
  });
  it('the embed address keeps the view, and the link back drops only the embed switch', () => {
    const e = embedUrl(view);
    expect(e).toBe('https://example.org/?x=1&embed=1#v=1&img=carina-nebula-complex');
    expect(isEmbedSearch(new URL(e).search)).toBe(true);
    expect(fullUrl(e)).toBe(view);
  });
  it('the snippet is one iframe with a title, and escapes what it is given', () => {
    const html = embedSnippet(view, 'Cosmic "Sightlines" <view>');
    expect(html).toMatch(/^<iframe src="https:\/\/example\.org\/\?x=1&amp;embed=1#v=1&amp;img=carina-nebula-complex" title="Cosmic &quot;Sightlines&quot; &lt;view>"/);
    expect(html).toMatch(/<\/iframe>$/);
    expect(html.match(/<iframe/g)).toHaveLength(1);
  });
  it('the example page and the README carry a snippet that switches embed mode on', () => {
    const page = readFileSync(join(__dirname, '..', 'public', 'embed-example.html'), 'utf8');
    expect(page).toMatch(/<iframe src="\/\?embed=1#v=1/);
    expect(readFileSync(join(__dirname, '..', 'README.md'), 'utf8')).toMatch(/<iframe src="https:\/\/cosmic-sightlines\.shakaibtariq\.workers\.dev\/\?embed=1/);
  });
  it('nothing forbids framing: no frame rule in the hosting headers file', () => {
    expect(readFileSync(join(__dirname, '..', 'public', '_headers'), 'utf8')).not.toMatch(/x-frame-options|frame-ancestors/i);
  });
});

import { EXPORT_SIZES, maxVideoSeconds, MAX_VIDEO_BYTES, stageBox, VIDEO_LENGTHS, videoBitrate, videoBytes } from '../src/capture/credits';

describe('export sizes, lengths and the box the view is drawn in', () => {
  it('offers sizes up to 4K and lengths up to five minutes', () => {
    expect(EXPORT_SIZES['2160']).toMatchObject({ w: 3840, h: 2160 });
    expect(Math.max(...VIDEO_LENGTHS)).toBe(300);
  });
  it('gives the drawing buffer exactly the export size, inside the window, whatever the window shape', () => {
    for (const [winW, winH] of [[1500, 900], [390, 800], [3840, 2160], [5120, 1440]]) {
      const b = stageBox(3840, 2040, winW, winH);
      expect(b.cssW * b.dpr).toBeCloseTo(3840, 6);
      expect(b.cssH * b.dpr).toBeCloseTo(2040, 6);
      expect(b.cssW).toBeLessThanOrEqual(winW + 1e-9);
      expect(b.cssH).toBeLessThanOrEqual(winH + 1e-9);
    }
  });
  it('keeps every allowed clip under the size cap, and allows two minutes of 4K at 60 frames a second', () => {
    for (const { w, h } of [EXPORT_SIZES['1080'], EXPORT_SIZES['1440'], EXPORT_SIZES['2160']])
      for (const fps of [30, 60]) expect(videoBytes(w, h, fps, maxVideoSeconds(w, h, fps))).toBeLessThanOrEqual(MAX_VIDEO_BYTES);
    expect(maxVideoSeconds(3840, 2160, 60)).toBeGreaterThanOrEqual(120);
    expect(maxVideoSeconds(1920, 1080, 60)).toBe(300);
    expect(videoBitrate(3840, 2160, 60)).toBeGreaterThan(videoBitrate(1920, 1080, 30));
  });
});

import { CAMERA_MOVES, CARD_FADE, ease, END_SECONDS, endAlpha, MAX_TITLE, safeBox, safeOf, safeShift, shotAt, speedLabel, TALL_SAFE, tidyTitle, TIME_LAPSES, TITLE_SECONDS, titleAlpha, ZOOM_SPAN, type CameraMove, type ExportSize, type ShotStart } from '../src/capture/credits';

describe('tall clips: shapes and the area the video apps leave clear', () => {
  it('offers 9:16, 4:5 and square, each 1080 wide with even sides', () => {
    expect(EXPORT_SIZES.tall).toMatchObject({ w: 1080, h: 1920 });
    expect(EXPORT_SIZES.portrait).toMatchObject({ w: 1080, h: 1350 });
    expect(EXPORT_SIZES.square).toMatchObject({ w: 1080, h: 1080 });
    for (const k of Object.keys(EXPORT_SIZES) as ExportSize[]) { expect(EXPORT_SIZES[k].w % 2).toBe(0); expect(EXPORT_SIZES[k].h % 2).toBe(0); }
    expect(EXPORT_SIZES.tall.w / EXPORT_SIZES.tall.h).toBeCloseTo(9 / 16, 12);
  });
  it('only the 9:16 frame has a clear area: 14% off the top, 35% off the bottom, 6% off each side', () => {
    expect((Object.keys(EXPORT_SIZES) as ExportSize[]).filter((k) => safeOf(k))).toEqual(['tall']);
    expect(TALL_SAFE).toEqual({ top: 0.14, bottom: 0.35, side: 0.06 });
    const b = safeBox(1080, 1920, TALL_SAFE);
    expect(b).toEqual({ x: 65, y: 269, w: 950, h: 979 });
    expect(b.y + b.h).toBe(1248);
  });
  it('the subject is drawn at the middle of the clear area, above the middle of the frame', () => {
    const b = safeBox(1080, 1920, TALL_SAFE), shift = safeShift(1920, TALL_SAFE);
    expect(shift).toBeLessThan(0);
    expect(960 + shift).toBeCloseTo(b.y + b.h / 2, 0);
    expect(safeShift(1000, { top: 0.1, bottom: 0.1, side: 0 })).toBe(0);
  });
  it('a tall clip of any allowed length stays under the size cap', () => {
    for (const fps of [30, 60]) { expect(maxVideoSeconds(1080, 1920, fps)).toBe(300); expect(videoBytes(1080, 1920, fps, 300)).toBeLessThanOrEqual(MAX_VIDEO_BYTES); }
  });
});

describe('camera shots depend only on how far through the clip it is', () => {
  const orbit: ShotStart = { az: 1, dist: 40_000, fov: 45, look: false };
  const look: ShotStart = { az: 1, dist: 0.001, fov: 2, look: true };
  it('the same moment gives the same camera, every time', () => {
    for (const move of Object.keys(CAMERA_MOVES) as CameraMove[]) for (const u of [0, 0.13, 0.5, 0.99, 1]) expect(shotAt(move, u, orbit)).toEqual(shotAt(move, u, orbit));
  });
  it('a push in ends exactly on the view it was framed on, having started five times farther back', () => {
    expect(shotAt('push', 1, orbit)).toEqual({ az: 1, dist: 40_000, fov: 45 });
    expect(shotAt('push', 0, orbit).dist).toBeCloseTo(40_000 * ZOOM_SPAN, 6);
    expect(shotAt('push', 1, look)).toEqual({ az: 1, dist: 0.001, fov: 2 });
    expect(shotAt('push', 0, look).fov).toBeCloseTo(2 * ZOOM_SPAN, 9);
    // Always moving inward.
    let last = Infinity;
    for (let u = 0; u <= 1.0001; u += 0.05) { const d = shotAt('push', u, orbit).dist; expect(d).toBeLessThanOrEqual(last); last = d; }
  });
  it('a pull back starts on the view and is the push in run backwards', () => {
    expect(shotAt('pull', 0, orbit)).toEqual({ az: 1, dist: 40_000, fov: 45 });
    for (const u of [0, 0.2, 0.5, 0.8, 1]) expect(shotAt('pull', u, look).fov).toBeCloseTo(shotAt('push', 1 - u, look).fov, 9);
  });
  it('never widens past the widest view or backs off past the farthest distance', () => {
    expect(shotAt('pull', 1, { ...look, fov: 60 }, 100).fov).toBeCloseTo(100, 9);
    expect(shotAt('pull', 1, { ...look, fov: 100 }, 100).fov).toBe(100);
    expect(shotAt('pull', 1, orbit, 100, 50_000).dist).toBeCloseTo(50_000, 6);
    expect(shotAt('push', 0, orbit, 100, 30_000).dist).toBe(40_000);
  });
  it('turns go round at a steady rate when circling a body and not at all when looking out', () => {
    expect(shotAt('full', 1, orbit).az).toBeCloseTo(1 + 2 * Math.PI, 12);
    expect(shotAt('half', 0.5, orbit).az).toBeCloseTo(1 + Math.PI / 2, 12);
    expect(shotAt('quarter', 1, orbit).dist).toBe(40_000);
    expect(shotAt('full', 0.7, look).az).toBe(1);
    expect(shotAt('still', 0.7, orbit)).toEqual({ az: 1, dist: 40_000, fov: 45 });
  });
  it('eases in and out', () => {
    expect([ease(-1), ease(0), ease(0.5), ease(1), ease(2)]).toEqual([0, 0, 0.5, 1, 1]);
    expect(ease(0.1)).toBeLessThan(0.1);
    expect(ease(0.9)).toBeGreaterThan(0.9);
  });
});

describe('time-lapses, titles and end cards', () => {
  it('says the clock’s speed in the largest unit that fits', () => {
    expect(speedLabel(0)).toBeNull();
    expect(speedLabel(1)).toBeNull();
    expect(speedLabel(60)).toBe('1 second = 1 minute');
    expect(speedLabel(TIME_LAPSES.hours.seconds / 12)).toBe('1 second = 20 minutes');
    expect(speedLabel(TIME_LAPSES.orbit.seconds / 12)).toBe('1 second = 7.5 minutes');
    expect(speedLabel(86_400)).toBe('1 second = 1 day');
    expect(speedLabel(TIME_LAPSES.month.seconds / 10)).toBe('1 second = 3 days');
    expect(speedLabel(TIME_LAPSES.year.seconds / 12)).toBe('1 second = 30 days');
    expect(speedLabel(1e4 * 365.25 * 86_400)).toBe('1 second = 10,000 years');
    expect(speedLabel(-3600)).toBe('1 second = 1 hour');
  });
  it('half a year is the length of Roman’s loop round L2 as the tours measured it', () => {
    const days = TIME_LAPSES.halfYear.seconds / 86_400;
    expect(days).toBeGreaterThanOrEqual(176);
    expect(days).toBeLessThanOrEqual(183);
  });
  it('the title is up for a second and a half and gone half a second later; the end card mirrors it', () => {
    expect(titleAlpha(0)).toBe(1);
    expect(titleAlpha(TITLE_SECONDS)).toBe(1);
    expect(titleAlpha(TITLE_SECONDS + CARD_FADE / 2)).toBeCloseTo(0.5, 9);
    expect(titleAlpha(TITLE_SECONDS + CARD_FADE)).toBe(0);
    expect(endAlpha(0, 12)).toBe(0);
    expect(endAlpha(12 - END_SECONDS, 12)).toBe(0);
    expect(endAlpha(12 - END_SECONDS + CARD_FADE, 12)).toBe(1);
    expect(endAlpha(12, 12)).toBe(1);
    // The two never overlap in a clip long enough to have cards.
    for (let t = 0; t <= 6; t += 0.05) expect(titleAlpha(t) * endAlpha(t, 6)).toBe(0);
  });
  it('the visitor’s line is one line of at most sixty characters', () => {
    expect(tidyTitle('  First   light\n tonight ')).toBe('First light tonight');
    expect(tidyTitle('x'.repeat(200))).toHaveLength(MAX_TITLE);
    expect(tidyTitle('')).toBe('');
  });
  it('tall credits wrap inside the clear area', () => {
    const box = safeBox(1080, 1920, TALL_SAFE), measure = (s: string) => s.length * 13;
    const lines = sceneCredits(scene({ images: [image('carina-nebula-complex')], surveyShown: true, look: true }));
    for (const l of capLines(wrapSegments(lines, box.w, measure), 3, measure, box.w)) expect(measure(l)).toBeLessThanOrEqual(box.w);
  });
});
