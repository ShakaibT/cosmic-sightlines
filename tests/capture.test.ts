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
