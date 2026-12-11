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
