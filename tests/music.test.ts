import { describe, expect, it } from 'vitest';
import { DEFAULT_MOOD, DEFAULT_MUSIC, MOODS, readMusicSettings, semitone, useMusic } from '../src/music';

describe('music', () => {
  it('offers three moods with Wonder as the default, and is on unless switched off', () => {
    expect(Object.keys(MOODS).sort()).toEqual(['deep', 'orbit', 'wonder']);
    expect(DEFAULT_MOOD).toBe('wonder');
    expect(DEFAULT_MUSIC.on).toBe(true);
    expect(useMusic.getState()).toMatchObject({ on: true, mood: 'wonder', sounding: false });
  });
  it('keeps every mood inside what speakers and ears handle', () => {
    for (const [id, m] of Object.entries(MOODS)) {
      expect(m.chords.length, id).toBeGreaterThanOrEqual(3);
      expect(m.hold, id).toBeGreaterThanOrEqual(8);
      expect(m.bells, id).toBeGreaterThanOrEqual(0);
      expect(m.bells, id).toBeLessThanOrEqual(1);
      for (const c of m.chords) {
        for (const s of c) { const f = semitone(m.root, s); expect(f, id).toBeGreaterThan(40); expect(f, id).toBeLessThan(400); }
        // The highest bell: chord root, top of the scale, two octaves up and the occasional third.
        expect(semitone(m.root, c[0] + Math.max(...m.scale) + 36), id).toBeLessThan(2500);
      }
    }
  });
  it('works out pitches by semitones', () => {
    expect(semitone(110, 12)).toBeCloseTo(220, 9);
    expect(semitone(440, -12)).toBeCloseTo(220, 9);
    expect(semitone(220, 7)).toBeCloseTo(329.63, 1);
  });
  it('reads stored settings and falls back on anything unreadable', () => {
    expect(readMusicSettings(null)).toEqual(DEFAULT_MUSIC);
    expect(readMusicSettings('not json')).toEqual(DEFAULT_MUSIC);
    expect(readMusicSettings('null')).toEqual(DEFAULT_MUSIC);
    expect(readMusicSettings('{"on":true,"volume":0.3,"mood":"deep"}')).toEqual({ on: true, volume: 0.3, mood: 'deep' });
    expect(readMusicSettings('{"on":"yes","volume":7,"mood":"polka"}')).toEqual({ on: true, volume: 1, mood: 'wonder' });
    // A visitor who switched it off stays switched off.
    expect(readMusicSettings('{"on":false,"volume":0.5,"mood":"wonder"}').on).toBe(false);
    expect(readMusicSettings('{"volume":-2}').volume).toBe(0);
  });
});

import { musicPlan } from '../src/music';
describe('music for a clip', () => {
  const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  it('a twelve-second clip gets at least two chords from its first instant, and bells inside it', () => {
    for (const m of Object.values(MOODS)) {
      const plan = musicPlan(12, m, dice(7));
      expect(plan.chords[0]).toEqual({ t: 0, index: 0 });
      expect(plan.chords.length).toBeGreaterThanOrEqual(2);
      for (const c of plan.chords) { expect(c.t).toBeLessThan(12); expect(c.index).toBeLessThan(m.chords.length); }
      for (const b of plan.bells) { expect(b.t).toBeGreaterThan(0); expect(b.t).toBeLessThan(11); expect(b.step).toBeLessThan(m.scale.length); expect(plan.chords[b.chord]).toBeDefined(); }
    }
    expect(musicPlan(12, MOODS.wonder, dice(7)).bells.length).toBeGreaterThan(0);
  });
  it('the same chances give the same piece', () => {
    expect(musicPlan(30, MOODS.orbit, dice(3))).toEqual(musicPlan(30, MOODS.orbit, dice(3)));
  });
});
