import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { afterTour, ideaById, ideas, suggest } from '../src/discover';
import { engine, stepEngine } from '../src/engine';
import { toSkyImage, useImages, type ManifestImage } from '../src/images/catalog';
import { allTours, endTour, frameWidth, isPictureTour, loopTours, releaseLightYears, showTourStep } from '../src/tours';
import { buildIndex, findHits } from '../src/ui/find';
import { WORLD_TOURS } from '../src/worldTours';

const manifest = JSON.parse(readFileSync('public/data/images/images.json', 'utf8')) as { images: ManifestImage[] };
const images = manifest.images.map(toSkyImage);
const DEG = Math.PI / 180;

// Choosing a picture asks for its list of exposures, which no server is here to give.
beforeAll(() => { vi.stubGlobal('fetch', async () => new Response('', { status: 404 })); useImages.setState({ images }); });

describe('a tour for every picture', () => {
  it('every picture with a place on the sky and tiles has one', () => {
    const tours = allTours().filter(isPictureTour);
    const mapped = images.filter((i) => i.wcs && i.m.tiles);
    expect(mapped.length).toBeGreaterThan(100);
    for (const im of mapped) expect(tours.some((t) => t.id === `image:${im.id}`), im.id).toBe(true);
  });

  it('each one runs from end to end and says something sensible at every stop', () => {
    for (const t of allTours().filter(isPictureTour)) {
      expect(t.steps.length, t.id).toBeGreaterThanOrEqual(3);
      expect(t.blurb.length, t.id).toBeGreaterThan(20);
      for (const [i, s] of t.steps.entries()) {
        showTourStep(t, i);
        stepEngine(0.05);
        const text = s.text();
        expect(text.length, `${t.id}: ${s.title}`).toBeGreaterThan(60);
        expect(text, `${t.id}: ${s.title}`).not.toMatch(/undefined|NaN|null|Infinity|\[object/);
        expect(Number.isFinite(engine.cam.targetFov) && Number.isFinite(engine.cam.az), `${t.id}: ${s.title}`).toBe(true);
      }
    }
    endTour();
  });

  it('the loop for a wall screen keeps to the main tours and Roman’s pictures', () => {
    const loop = loopTours();
    expect(loop.length).toBeLessThan(allTours().length);
    for (const t of loop.filter(isPictureTour)) expect(images.find((i) => `image:${i.id}` === t.id)?.telescope).toBe('Roman');
  });
});

describe('the themed tours', () => {
  it('each names what to try next, and every such idea exists', () => {
    expect(WORLD_TOURS.length).toBe(9);
    for (const t of WORLD_TOURS) {
      expect(t.next?.length, t.id).toBeGreaterThan(0);
      for (const id of t.next!) expect(ideaById(id), `${t.id} → ${id}`).not.toBeNull();
      expect(afterTour(t.id).length).toBeLessThanOrEqual(2);
    }
  });
  it('the pictures they show are in the catalog', () => {
    const source = readFileSync('src/worldTours.ts', 'utf8');
    const named = [...source.matchAll(/'((?:jwst|hubble|chandra|spitzer|euclid)-[a-z0-9-]+)'/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(10);
    // A stop lists a few pictures and shows the first it finds, so only the first of each list must exist; here, most of all named.
    const missing = named.filter((id) => !images.some((i) => i.id === id));
    expect(missing.length, missing.join(', ')).toBeLessThan(named.length / 4);
  });
  it('every tour has a cover picture on disk', () => {
    for (const t of WORLD_TOURS) expect(() => readFileSync(`public${t.thumb}`), t.id).not.toThrow();
  });
});

describe('suggestions', () => {
  const home = { level: 1, focus: 'earth', picture: null };
  it('have unique ids and words to show', () => {
    const all = ideas();
    expect(new Set(all.map((i) => i.id)).size).toBe(all.length);
    for (const i of all) { expect(i.title.length, i.id).toBeGreaterThan(3); expect(i.note.length, i.id).toBeGreaterThan(15); expect(i.icon.length, i.id).toBeGreaterThan(0); }
    // Picture tours are offered from their pictures, not in the general list.
    expect(all.some((i) => i.id.startsWith('tour:image:'))).toBe(false);
  });
  it('offer everything once, whatever the turn', () => {
    for (const turn of [0, 1, 7, 20_000, -3]) {
      const got = suggest(home, turn);
      expect(got.length).toBe(ideas().length);
      expect(new Set(got.map((i) => i.id)).size).toBe(got.length);
    }
  });
  it('change with the turn, and put what suits the distance first', () => {
    expect(suggest(home, 0)[0].id).not.toBe(suggest(home, 1)[0].id);
    const first = suggest(home, 0)[0];
    expect(first.at).toContain(1);
  });
  it('lead with a picture’s own tour when one is chosen, and with the line-up beside a planet', () => {
    const im = images.find((i) => i.wcs && i.m.tiles)!;
    expect(suggest({ ...home, picture: im.id }, 3)[0].id).toBe(`tour:image:${im.id}`);
    expect(suggest({ level: 3, focus: 'jupiter', picture: null }, 5).slice(0, 3).map((i) => i.id)).toContain('lineup');
  });
});

describe('words about a picture', () => {
  it('gives a frame’s width against the full Moon', () => {
    expect(frameWidth(1 * DEG)).toMatch(/^1\.9 full Moons wide$/);
    expect(frameWidth((2.2 / 60) * DEG)).toMatch(/^2\.2 arcminutes wide: the full Moon is 14 times wider$/);
  });
  it('reads a distance from a release page', () => {
    expect(releaseLightYears('6,500 light-years (2,000 parsecs)')).toBe(6500);
    expect(releaseLightYears('About 13 million light years')).toBe(13e6);
    expect(releaseLightYears('2.5 billion light-years')).toBe(2.5e9);
    expect(releaseLightYears('z = 0.3')).toBeNull();
    expect(releaseLightYears(null)).toBeNull();
  });
});

describe('search finds things to do', () => {
  const index = buildIndex(images, [], [], [], []);
  it('by a word about them, not only by name', () => {
    expect(findHits('exoplanet', index, 30).some((h) => h.idea === 'tour:other-suns')).toBe(true);
    expect(findHits('game', index, 30).some((h) => h.idea === 'game')).toBe(true);
    expect(findHits('black hole', index, 30).some((h) => h.idea === 'tour:black-holes' || h.idea === 'sgra')).toBe(true);
  });
  it('and still puts a thing with that name first', () => {
    expect(findHits('saturn', index, 30)[0].label).toBe('Saturn');
  });
});
