import { afterEach, describe, expect, it } from 'vitest';
import { CLEAR_VIEW_CHOICES, clearViewLayers, useApp } from '../src/state/store';

describe('clear view keeps what the visitor chose', () => {
  afterEach(() => {
    const s = useApp.getState();
    s.setClearView(false);
    for (const k of ['orbits', 'timeline'] as const) s.setClearKeep(k, false);
    s.setClearKeep('labels', true);
  });

  it('switches off every choice that is not kept and leaves the rest alone', () => {
    const before = useApp.getState().layers;
    const out = clearViewLayers(before, { orbits: true });
    expect(out.orbits).toBe(before.orbits);
    expect(out.equator).toBe(false);
    expect(out.labels).toBe(false);
    expect(out.stars).toBe(before.stars);
    for (const k of CLEAR_VIEW_CHOICES) if (k !== 'orbits') expect(out[k]).toBe(false);
  });

  it('never switches on a layer that was off', () => {
    const layers = { ...useApp.getState().layers, grid: false };
    expect(clearViewLayers(layers, { grid: true }).grid).toBe(false);
  });

  it('keeps body labels by default, follows a change made while in clear view, and restores everything on exit', () => {
    const s = useApp.getState();
    const before = s.layers;
    s.setClearView(true);
    expect(useApp.getState().layers.labels).toBe(true);
    expect(useApp.getState().layers.orbits).toBe(false);
    useApp.getState().setClearKeep('orbits', true);
    expect(useApp.getState().layers.orbits).toBe(true);
    useApp.getState().setClearKeep('labels', false);
    expect(useApp.getState().layers.labels).toBe(false);
    useApp.getState().setClearView(false);
    expect(useApp.getState().layers).toEqual(before);
  });
});
