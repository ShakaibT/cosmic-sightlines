import { describe, expect, it } from 'vitest';
import { engine, stepEngine } from '../src/engine';
import { LAYERS, useApp, type LayerKey } from '../src/state/store';
import { endWelcome, layersAt, revealedAt, startWelcome, UI_PARTS, WELCOME_STEPS, welcomeStep } from '../src/welcome';

const defaults = { ...useApp.getState().layers };
const last = WELCOME_STEPS.length - 1;

describe('first-visit welcome', () => {
  it('opens with no interface and ends with all of it', () => {
    expect([...revealedAt(0)]).toEqual([]);
    expect([...revealedAt(1)]).toEqual([]);
    expect(new Set(revealedAt(last))).toEqual(new Set(UI_PARTS));
  });

  it('only ever adds interface parts, each exactly once', () => {
    const seen: string[] = [];
    for (let i = 0; i <= last; i++) {
      for (const p of revealedAt(i - 1)) expect(revealedAt(i).has(p)).toBe(true);
      seen.push(...(WELCOME_STEPS[i].reveal ?? []));
    }
    expect(seen.sort()).toEqual([...UI_PARTS].sort());
  });

  it('starts with guide lines, names and image outlines off, and the sky itself on', () => {
    const l = layersAt(0, defaults);
    for (const k of ['orbits', 'trails', 'equator', 'ecliptic', 'galactic', 'labels', 'images', 'footprints', 'lineOfSight'] as LayerKey[]) expect(l[k]).toBe(false);
    for (const k of ['stars', 'milkyWay', 'atmosphere', 'clouds', 'models'] as LayerKey[]) expect(l[k]).toBe(true);
  });

  it('carries layer switches forward and restores the visitor’s own on the last step', () => {
    expect(layersAt(2, defaults).labels).toBe(true);
    expect(layersAt(3, defaults).labels).toBe(true);
    expect(layersAt(3, defaults).orbits).toBe(true);
    expect(layersAt(4, defaults).images).toBe(true);
    const mine = { ...defaults, grid: true, stars: false };
    expect(layersAt(last, mine)).toEqual(mine);
    for (const s of WELCOME_STEPS) for (const k of Object.keys(s.layers ?? {})) expect(k in LAYERS).toBe(true);
  });

  it('every step after the title has something to say', () => {
    for (const s of WELCOME_STEPS.slice(1)) { expect(s.title.length).toBeGreaterThan(5); expect(s.text.length).toBeGreaterThan(40); expect(s.text.length).toBeLessThan(260); }
  });

  it('walks forward and back, and finishing puts everything back', () => {
    useApp.getState().toggleLayer('grid');
    const mine = { ...useApp.getState().layers };
    startWelcome(true);
    expect(useApp.getState().welcome).toBe(0);
    expect(useApp.getState().layers.orbits).toBe(false);
    welcomeStep(-1);
    expect(useApp.getState().welcome).toBe(0);
    for (let i = 1; i <= last; i++) { welcomeStep(1); stepEngine(0.1); expect(useApp.getState().welcome).toBe(i); }
    welcomeStep(-1);
    expect(useApp.getState().welcome).toBe(last - 1);
    expect(useApp.getState().layers.grid).toBe(false);
    welcomeStep(1); welcomeStep(1);
    expect(useApp.getState().welcome).toBeNull();
    expect(useApp.getState().layers).toEqual(mine);
    expect(engine.cam.focus).toBe('earth');
    useApp.getState().toggleLayer('grid');
  });

  it('skipping from the title restores the layers too', () => {
    const mine = { ...useApp.getState().layers };
    startWelcome();
    endWelcome();
    expect(useApp.getState().welcome).toBeNull();
    expect(useApp.getState().layers).toEqual(mine);
  });
});
