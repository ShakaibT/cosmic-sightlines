import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { between, CAPTION_FADE, CAPTION_SECONDS, captionAlpha, comparisonSet, comparisonSets, logBetween, MIN_REEL_SECONDS, REELS, reelSeconds, runOf, sceneAt, stretched, type Scene } from '../src/capture/reels';
import { EXPORT_SIZES, exportDims, maxVideoSeconds, type ExportSize } from '../src/capture/credits';
import { toSkyImage, type ManifestImage } from '../src/images/catalog';
import { overlaps } from '../src/images/compare';

const manifest = JSON.parse(readFileSync(join(__dirname, '..', 'public', 'data', 'images', 'images.json'), 'utf8')) as { images: ManifestImage[] };
const images = manifest.images.map(toSkyImage).filter((im) => im.wcs && im.m.tiles && im.m.kind === 'image');

describe('a reel’s scenes over the length of the clip', () => {
  const scenes: Scene[] = [{ seconds: 4 }, { seconds: 2 }, { seconds: 6 }];
  it('adds up to the clip’s length', () => expect(reelSeconds(scenes)).toBe(12));
  it('finds the scene playing at a time, and how far through it is', () => {
    expect(sceneAt(scenes, 0)).toMatchObject({ index: 0, u: 0 });
    expect(sceneAt(scenes, 3)).toMatchObject({ index: 0, u: 0.75 });
    expect(sceneAt(scenes, 4)).toMatchObject({ index: 1, u: 0 });
    expect(sceneAt(scenes, 5)).toMatchObject({ index: 1, u: 0.5, into: 1 });
    expect(sceneAt(scenes, 9)).toMatchObject({ index: 2, u: 0.5 });
  });
  it('holds the last scene at its end if the clock runs over', () => {
    expect(sceneAt(scenes, 12)).toMatchObject({ index: 2, u: 1 });
    expect(sceneAt(scenes, 99)).toMatchObject({ index: 2, u: 1 });
  });
  it('fades a caption in at the start of its scene and out at the end', () => {
    expect(captionAlpha(0, 4)).toBe(0);
    expect(captionAlpha(CAPTION_FADE / 2, 4)).toBeCloseTo(0.5, 9);
    expect(captionAlpha(2, 4)).toBe(1);
    expect(captionAlpha(4 - CAPTION_FADE / 2, 4)).toBeCloseTo(0.5, 9);
    expect(captionAlpha(4, 4)).toBe(0);
  });
  it('a long scene’s caption leaves after a while, so the picture is seen alone', () => {
    expect(captionAlpha(CAPTION_SECONDS - 1, 30)).toBe(1);
    expect(captionAlpha(CAPTION_SECONDS, 30)).toBe(0);
    expect(captionAlpha(20, 30)).toBe(0);
  });
  it('is stretched in proportion to run over a minute, and never shortened', () => {
    const long = stretched(scenes);
    expect(reelSeconds(long)).toBeGreaterThanOrEqual(MIN_REEL_SECONDS - 0.05);
    expect(MIN_REEL_SECONDS).toBeGreaterThan(60);
    expect(long.map((s) => s.seconds / long[0].seconds).map((x) => +x.toFixed(2))).toEqual([1, 0.5, 1.5]);
    const already: Scene[] = [{ seconds: 50 }, { seconds: 40 }];
    expect(stretched(already)).toBe(already);
  });
  it('fits in memory at 4K and 60 frames a second, with room to spare', () => {
    const k = EXPORT_SIZES['2160'];
    expect([k.w, k.h]).toEqual([3840, 2160]);
    expect(maxVideoSeconds(k.w, k.h, 60)).toBeGreaterThanOrEqual(MIN_REEL_SECONDS * 2);
  });
  it('4K scale keeps the shape chosen: tall stays tall, square stays square, wide frames are 3840 by 2160', () => {
    expect(exportDims('tall', true)).toEqual({ w: 2160, h: 3840 });
    expect(exportDims('portrait', true)).toEqual({ w: 2160, h: 2700 });
    expect(exportDims('square', true)).toEqual({ w: 2160, h: 2160 });
    for (const k of ['window', '1080', '1440', '2160'] as ExportSize[]) expect(exportDims(k, true), k).toEqual({ w: 3840, h: 2160 });
    // Without it, a size is exactly what the menu says.
    for (const k of Object.keys(EXPORT_SIZES) as ExportSize[]) expect(exportDims(k), k).toEqual({ w: EXPORT_SIZES[k].w, h: EXPORT_SIZES[k].h });
    // Every one of them fits in memory for the length of a reel at 60 frames a second.
    for (const k of Object.keys(EXPORT_SIZES) as ExportSize[]) { const d = exportDims(k, true); expect(maxVideoSeconds(d.w, d.h, 60), k).toBeGreaterThanOrEqual(MIN_REEL_SECONDS); }
  });
  it('zooms evenly in ratio, not in kilometres', () => {
    expect(logBetween(10, 1000, 0)).toBeCloseTo(10, 9);
    expect(logBetween(10, 1000, 0.5)).toBeCloseTo(100, 9);
    expect(logBetween(10, 1000, 1)).toBeCloseTo(1000, 9);
  });
});

describe('running a reel', () => {
  const log: string[] = [];
  const scenes: Scene[] = [
    { seconds: 2, caption: 'one', enter: () => log.push('enter 0'), during: (u) => log.push(`0@${u.toFixed(2)}`), hold: 500 },
    { seconds: 1, enter: () => log.push('enter 1') },
    { seconds: 2, caption: 'three', enter: () => log.push('enter 2'), inset: 'x.jpg' },
  ];
  it('enters every scene once and in order, even when a frame steps over a short one', () => {
    let clock = 0;
    const run = runOf(REELS[0], scenes, null, () => clock);
    run.tick(0);
    run.tick(1);
    expect(log).toEqual(['enter 0', '0@0.00', '0@0.50']);
    // Straight from the first scene into the third.
    run.tick(3.5);
    run.tick(4);
    expect(log.filter((l) => l.startsWith('enter'))).toEqual(['enter 0', 'enter 1', 'enter 2']);
    clock = 10;
  });
  it('waits at the start of a scene that asks for time to load, and no longer', () => {
    let clock = 1000;
    const run = runOf(REELS[0], scenes, null, () => clock);
    run.tick(0);
    expect(run.holding()).toBe(true);
    clock = 1499;
    expect(run.holding()).toBe(true);
    clock = 1500;
    expect(run.holding()).toBe(false);
  });
  it('gives the caption and the corner picture of the scene that is playing', () => {
    const picture = { image: {} as CanvasImageSource, aspect: 1.5 };
    const run = runOf(REELS[0], scenes, new Map([['x.jpg', picture]]), () => 0);
    expect(run.caption(1)).toEqual({ text: 'one', alpha: 1 });
    expect(run.caption(2.5)).toBeNull();
    expect(run.caption(4)?.text).toBe('three');
    expect(run.inset(1)).toBeNull();
    expect(run.inset(4)).toMatchObject({ aspect: 1.5, alpha: 1 });
    expect(run.title).toBe(REELS[0].title);
  });
});

describe('the reels on offer', () => {
  it('each has its own id, a title and a line for the menu', () => {
    expect(new Set(REELS.map((r) => r.id)).size).toBe(REELS.length);
    expect(REELS.length).toBeGreaterThanOrEqual(6);
    for (const r of REELS) { expect(r.title.length, r.id).toBeGreaterThan(3); expect(r.blurb.length, r.id).toBeGreaterThan(10); }
    // The ones asked for by name: the telescopes compared, and the daily game.
    expect(REELS.map((r) => r.id)).toEqual(expect.arrayContaining(['compared', 'game']));
  });
  it('the comparison reel finds a picture that other telescopes have also taken', () => {
    const set = comparisonSet(images)!;
    expect(set).not.toBeNull();
    expect(set.others.length).toBeGreaterThanOrEqual(1);
    const scopes = [set.main.telescope, ...set.others.map((o) => o.telescope)];
    expect(new Set(scopes).size).toBe(scopes.length);
    for (const o of set.others) expect(overlaps(set.main, o), o.id).toBe(true);
  });
  it('offers a second comparison on a different patch of sky, so the reel can go somewhere new', () => {
    const sets = comparisonSets(images);
    expect(sets.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) expect(overlaps(sets[i].main, sets[j].main), `${sets[i].main.id} and ${sets[j].main.id}`).toBe(false);
    expect(sets[0].others.length).toBeGreaterThanOrEqual(sets[1].others.length);
  });
  it('pans the short way round the sky, and by way of a side direction when the target is dead behind', () => {
    const x: [number, number, number] = [1, 0, 0], y: [number, number, number] = [0, 1, 0];
    expect(between(x, y, 0)).toEqual(x);
    const mid = between(x, y, 0.5);
    expect(mid[0]).toBeCloseTo(Math.SQRT1_2, 9);
    expect(mid[1]).toBeCloseTo(Math.SQRT1_2, 9);
    expect(between(x, y, 1)[1]).toBeCloseTo(1, 9);
    const back = between(x, [-1, 0, 0], 0.5);
    expect(Math.hypot(...back)).toBeCloseTo(1, 9);
    expect(Math.abs(back[0])).toBeLessThan(1e-6);
    expect(between(x, [-1, 0, 0], 1)[0]).toBeCloseTo(-1, 6);
  });
  it('finds nothing to compare among pictures that share no sky', () => {
    expect(comparisonSet([])).toBeNull();
    expect(comparisonSet(images.slice(0, 1))).toBeNull();
  });
});
