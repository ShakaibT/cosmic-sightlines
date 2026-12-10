import { beforeEach, describe, expect, it } from 'vitest';
import { engine, exitLook, focusOn, lookFromHere, resetView, setTime, stepEngine, zoomBy } from '../src/engine';
import { decodeView, encodeView } from '../src/state/permalink';
import { applyView, captureView } from '../src/state/share';
import { useApp } from '../src/state/store';
import { dateToTt } from '../src/core/time';

const settle = () => { for (let i = 0; i < 400; i++) stepEngine(0.1); };
/** Through the text form and back, as a real link would travel. */
const viaText = () => decodeView(encodeView(captureView()))!;

describe('sharing a view', () => {
  beforeEach(() => {
    useApp.getState().set({ playing: false });
    setTime(dateToTt(new Date(Date.UTC(2027, 5, 1, 0, 0, 0))));
    exitLook();
    resetView();
    settle();
  });

  it('restores an outside view of a planet: focus, distance, direction and time', () => {
    focusOn('saturn');
    settle();
    engine.cam.az = 1.234; engine.cam.el = -0.4;
    zoomBy(3);
    settle();
    const link = viaText();
    const before = { focus: engine.cam.focus, dist: engine.cam.dist, az: engine.cam.az, el: engine.cam.el, tt: engine.tt };

    resetView(); setTime(0); settle();
    expect(engine.cam.focus).toBe('earth');

    applyView(link);
    stepEngine(0);
    expect(engine.cam.focus).toBe(before.focus);
    expect(engine.cam.dist / before.dist).toBeCloseTo(1, 5);
    expect(engine.cam.az).toBeCloseTo(before.az, 6);
    expect(engine.cam.el).toBeCloseTo(before.el, 6);
    expect(Math.abs(engine.tt - before.tt) * 86400).toBeLessThan(1);
    expect(useApp.getState().playing).toBe(false);
    expect(captureView()).toEqual(link);
  });

  it('restores a zoom from a fixed spot: same place, same direction, same field of view', () => {
    engine.cam.az = 0.3; engine.cam.el = 0.2; settle();
    const spot = [...engine.camOffset];
    lookFromHere([0.1, -0.7, 0.7], 2.5);
    settle();
    const link = viaText();
    expect(link.eyeKm).toBeDefined();
    const dir = [...engine.camDir];

    resetView(); settle();
    applyView(link);
    stepEngine(0);
    expect(engine.cam.mode).toBe('look');
    expect(engine.cam.fov).toBeCloseTo(2.5, 4);
    const eye = engine.system.graph.relative('eye', 'earth');
    for (let i = 0; i < 3; i++) {
      expect(eye[i]).toBeCloseTo(spot[i], 2);
      expect(engine.camDir[i]).toBeCloseTo(dir[i], 6);
    }
    // Leaving the zoom goes back to circling Earth from the distance it was at.
    exitLook(); settle();
    expect(engine.cam.focus).toBe('earth');
    expect(engine.cam.dist / link.distKm!).toBeCloseTo(1, 4);
  });

  it('restores layer switches, survey and clear view, and resets them when a link leaves them out', () => {
    const app = useApp.getState();
    app.toggleLayer('grid'); app.toggleLayer('orbits'); app.set({ survey: 'twomass' });
    useApp.getState().setClearView(true);
    const link = viaText();
    expect(link.layersChanged).toHaveLength(2);

    useApp.getState().setClearView(false);
    applyView({});
    expect(useApp.getState().layers.grid).toBe(false);
    expect(useApp.getState().layers.orbits).toBe(true);
    expect(useApp.getState().survey).toBe('dss');

    applyView(link);
    const s = useApp.getState();
    expect(s.clearView).toBe(true);
    expect(s.survey).toBe('twomass');
    expect(s.savedLayers!.grid).toBe(true);
    expect(s.savedLayers!.orbits).toBe(false);
    expect(s.layers.orbits).toBe(false);
    s.setClearView(false);
    applyView({});
  });

  it('ignores a focus that does not exist and distances inside a body', () => {
    applyView({ focus: 'no-such-body', distKm: 1 });
    stepEngine(0);
    expect(engine.cam.focus).toBe('earth');
    expect(engine.cam.dist).toBeGreaterThan(6371);
  });
});
