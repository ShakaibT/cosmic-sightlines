import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { engine, setTime, stepEngine } from '../src/engine';
import type { SmallBodyFile } from '../src/ephem/kepler';
import { BODY_BY_ID } from '../src/ephem/system';
import { afterVisitor, dwellSeconds, kioskOptions, nextStop, type Stop } from '../src/kiosk';
import { busiestDay, daysToReach, MORE_TOURS } from '../src/moreTours';
import { SURVEYS } from '../src/sky/surveys';
import { CLEAR_VIEW_OFF, LAYERS, tourLayers, useApp } from '../src/state/store';
import { allTours, endTour, showTourStep, startTour, tourStep } from '../src/tours';
import { loadTrack } from './helpers';

const days = (y: number, m: number, d: number) => (Date.UTC(y, m - 1, d) - Date.UTC(2000, 0, 1, 12)) / 86400000;

describe('tours', () => {
  it('have unique ids, a blurb and at least three steps each', () => {
    const tours = allTours();
    expect(new Set(tours.map((t) => t.id)).size).toBe(tours.length);
    for (const id of ['powers', 'journey', 'why-l2', 'roman-day', 'scale', 'wavelengths', 'motions']) expect(tours.some((t) => t.id === id), id).toBe(true);
    for (const t of tours) { expect(t.blurb.length).toBeGreaterThan(20); expect(t.steps.length).toBeGreaterThanOrEqual(3); }
  });

  it('can run every step, with data loaded or not, and each step says something sensible', () => {
    const check = () => {
      for (const t of allTours())
        for (const [i, s] of t.steps.entries()) {
          showTourStep(t, i);
          stepEngine(0.05);
          engine.system.update(engine.tt);
          const text = s.text();
          expect(text.length, `${t.id}: ${s.title}`).toBeGreaterThan(60);
          expect(text, `${t.id}: ${s.title}`).not.toMatch(/undefined|NaN|null|Infinity|\[object/);
          // Every step leaves the camera on something that exists, and only known layers switched.
          expect(engine.system.graph.has(engine.cam.focus), `${t.id}: ${s.title}`).toBe(true);
          expect(Object.keys(useApp.getState().layers).sort()).toEqual(Object.keys(LAYERS).sort());
          expect(Number.isFinite(engine.cam.targetDist) && Number.isFinite(engine.cam.az) && Number.isFinite(engine.tt), `${t.id}: ${s.title}`).toBe(true);
          expect(useApp.getState().survey in SURVEYS).toBe(true);
        }
    };
    setTime(days(2026, 12, 11));
    engine.system.update(engine.tt);
    check();
    // Again with Roman's trajectory and the comet and probe data a visitor would have.
    engine.system.roman = loadTrack('roman');
    engine.system.tracks.voyager1 = loadTrack('voyager1');
    Object.assign(engine.system.orbits, (JSON.parse(readFileSync('public/data/ephem/smallbodies.json', 'utf8')) as SmallBodyFile).bodies);
    check();
    endTour();
  });

  it('picks the day on which most pointings began', () => {
    expect(busiestDay([61300.1, 61301.2, 61301.9, 61302.5, 61301.5])).toBe(61301);
    expect(busiestDay([])).toBeNull();
  });

  it('names only bodies that exist', () => {
    for (const id of ['hubble', 'roman', 'sel2', 'moon', 'sun', 'neptune', 'voyager1', 'earth']) expect(BODY_BY_ID.has(id), id).toBe(true);
    expect(MORE_TOURS.length).toBe(5);
  });

  it('times Roman’s trip out from its trajectory: the Moon’s distance in days, L2’s neighbourhood in weeks', () => {
    engine.system.roman = loadTrack('roman');
    const moon = daysToReach(384_400)!, far = daysToReach(1.2e6)!;
    expect(moon).toBeGreaterThan(1);
    expect(moon).toBeLessThan(5);
    expect(far).toBeGreaterThan(10);
    expect(far).toBeLessThan(40);
    expect(daysToReach(5e6)).toBeNull();
  });
});

describe('a tour’s clean scene', () => {
  it('shows only the guide lines a step asks for, and keeps body labels', () => {
    const all = Object.fromEntries(Object.keys(LAYERS).map((k) => [k, true])) as Record<keyof typeof LAYERS, boolean>;
    const out = tourLayers({ ...all, labels: false }, ['trails', 'haloFrame']);
    for (const k of CLEAR_VIEW_OFF) expect(out[k], k).toBe(k === 'trails' || k === 'haloFrame');
    expect(out.labels).toBe(true);
    expect(out.models).toBe(true);
    expect(out.targets3d).toBe(false);
    expect(tourLayers(all, ['targets3d']).targets3d).toBe(true);
  });
  it('asks only for layers that exist', () => {
    for (const t of allTours()) for (const s of t.steps) for (const k of s.show ?? []) expect(k in LAYERS, `${t.id}: ${k}`).toBe(true);
    for (const t of allTours()) for (const s of t.steps) for (const id of s.trails ?? []) { expect(BODY_BY_ID.has(id), `${t.id}: ${id}`).toBe(true); expect(s.show ?? []).toContain('trails'); }
  });
  it('gives each step its own lines, and puts the visitor’s layers, survey and clock setting back at the end', () => {
    const app = useApp.getState();
    app.set({ tour: null, tourSaved: null, layers: { ...app.layers, orbits: true, grid: true, forRoman: false }, survey: 'dss', autoRate: true });
    const before = { ...useApp.getState().layers };
    startTour('why-l2');
    expect(useApp.getState().layers.hubbleSky).toBe(true);
    expect(useApp.getState().trailOnly).toEqual(['hubble']);
    expect(useApp.getState().layers.grid).toBe(false);
    expect(useApp.getState().layers.orbits).toBe(false);
    tourStep(3);
    expect(useApp.getState().tour).toEqual({ id: 'why-l2', step: 3 });
    expect(useApp.getState().layers.forRoman).toBe(true);
    expect(useApp.getState().layers.hubbleSky).toBe(false);
    startTour('wavelengths');
    tourStep(3);
    expect(useApp.getState().survey).toBe('rass');
    endTour();
    expect(useApp.getState().tour).toBeNull();
    expect(useApp.getState().layers).toEqual(before);
    expect(useApp.getState().survey).toBe('dss');
    expect(useApp.getState().autoRate).toBe(true);
    expect(useApp.getState().trailOnly).toBeNull();
    expect(engine.tourTick).toBeNull();
    expect(engine.stopAt).toBeNull();
  });
  it('plays a set stretch of time and stops the clock at its end', () => {
    engine.system.roman = loadTrack('roman');
    const tour = allTours().find((t) => t.id === 'journey')!;
    showTourStep(tour, 0);
    const start = engine.system.roman.start;
    expect(engine.tt).toBeCloseTo(start + 0.02, 6);
    expect(useApp.getState().playing).toBe(true);
    for (let i = 0; i < 400 && useApp.getState().playing; i++) stepEngine(0.1);
    expect(useApp.getState().playing).toBe(false);
    expect(engine.tt).toBeCloseTo(start + 1, 6);
    // The camera has pulled back to keep Roman in view.
    expect(engine.cam.targetDist).toBeGreaterThan(engine.system.distance('roman', 'earth'));
    endTour();
  });
});

describe('kiosk mode', () => {
  it('is switched on by the address, with a bounded idle time', () => {
    expect(kioskOptions('').on).toBe(false);
    expect(kioskOptions('?kiosk=1')).toEqual({ on: true, idleSeconds: 60 });
    expect(kioskOptions('?kiosk=1&idle=120')).toEqual({ on: true, idleSeconds: 120 });
    expect(kioskOptions('?kiosk=1&idle=1').idleSeconds).toBe(60);
    expect(kioskOptions('?kiosk=1&idle=999999').idleSeconds).toBe(3600);
  });
  it('gives a step between 12 and 45 seconds, longer for more text', () => {
    expect(dwellSeconds('Short.')).toBe(12);
    expect(dwellSeconds('word '.repeat(50))).toBeCloseTo(26, 5);
    expect(dwellSeconds('word '.repeat(500))).toBe(45);
    // A step that plays a set stretch of time stays up until it has finished.
    expect(dwellSeconds('Short.', 24)).toBe(27);
  });
  it('visits every step of every tour in order, then starts again', () => {
    const tours = allTours(), total = tours.reduce((n, t) => n + t.steps.length, 0);
    const seen = new Set<string>();
    let at: Stop | null = null;
    for (let i = 0; i < total; i++) { at = nextStop(tours, at)!; seen.add(`${at.tour}:${at.step}`); }
    expect(seen.size).toBe(total);
    expect(nextStop(tours, at)).toEqual({ tour: 0, step: 0 });
    expect(nextStop([], null)).toBeNull();
    // A list that has shrunk since the last stop starts over instead of running off the end.
    expect(nextStop(tours.slice(0, 1), { tour: 5, step: 2 })).toEqual({ tour: 0, step: 0 });
  });
  it('picks up at the start of the next tour after a visitor has explored', () => {
    const tours = allTours();
    expect(afterVisitor(tours, { tour: 0, step: 3 })).toEqual({ tour: 1, step: 0 });
    expect(afterVisitor(tours, { tour: tours.length - 1, step: 0 })).toEqual({ tour: 0, step: 0 });
    expect(afterVisitor(tours, null)).toEqual({ tour: 0, step: 0 });
  });
});
