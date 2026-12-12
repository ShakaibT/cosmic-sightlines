/**
 * Background music, made in the browser as it plays: slow chords of soft tones through a long echo, with
 * occasional bell notes. Nothing is downloaded and it never repeats exactly. Silent until the visitor
 * turns it on; the choice, the volume and the mood are remembered on this device.
 */
import { create } from 'zustand';

export interface Mood {
  label: string;
  note: string;
  /** Lowest note, Hz. */
  root: number;
  /** Chords as semitones above the root, played in turn. */
  chords: number[][];
  /** Seconds each chord is held. */
  hold: number;
  /** How bright the sound is: the filter's cutoff, Hz. */
  cutoff: number;
  /** Chance that a bell sounds at each opportunity, 0 to 1. */
  bells: number;
  /** Semitones above the chord's lowest note that a bell may play. */
  scale: number[];
  wave: OscillatorType;
}
export const MOODS = {
  wonder: { label: 'Wonder', note: 'Brighter, with more melody', root: 73.42, chords: [[0, 7, 11, 16], [5, 12, 16, 21], [2, 9, 14, 18], [-3, 4, 9, 14]], hold: 10, cutoff: 1600, bells: 0.75, scale: [0, 2, 4, 6, 7, 9, 11, 12], wave: 'triangle' },
  orbit: { label: 'In orbit', note: 'Warmer, with soft bells', root: 65.41, chords: [[0, 7, 12, 16], [5, 12, 17, 21], [-3, 4, 9, 16], [2, 9, 14, 17]], hold: 12, cutoff: 1100, bells: 0.4, scale: [0, 2, 4, 7, 9, 12], wave: 'triangle' },
  deep: { label: 'Deep space', note: 'Low, slow drones', root: 55, chords: [[0, 7, 12, 19], [-4, 3, 8, 15], [-2, 5, 10, 17], [0, 7, 14, 19]], hold: 16, cutoff: 700, bells: 0.12, scale: [0, 2, 7, 9, 14], wave: 'sine' },
} as const satisfies Record<string, Mood>;
export type MoodId = keyof typeof MOODS;
export const DEFAULT_MOOD: MoodId = 'wonder';

export interface MusicSettings { on: boolean; volume: number; mood: MoodId }
/** On unless the visitor turns it off. A browser only lets sound start after a click or key press, so it begins with the first one. */
export const DEFAULT_MUSIC: MusicSettings = { on: true, volume: 0.5, mood: DEFAULT_MOOD };
/** Settings as read back from storage: anything missing or out of range falls back to the default. */
export function readMusicSettings(raw: string | null): MusicSettings {
  let v: Partial<MusicSettings> = {};
  try { v = raw ? (JSON.parse(raw) as Partial<MusicSettings>) ?? {} : {}; } catch { /* unreadable: defaults */ }
  if (typeof v !== 'object') v = {};
  const volume = typeof v.volume === 'number' && Number.isFinite(v.volume) ? Math.max(0, Math.min(1, v.volume)) : DEFAULT_MUSIC.volume;
  return { on: typeof v.on === 'boolean' ? v.on : DEFAULT_MUSIC.on, volume, mood: typeof v.mood === 'string' && v.mood in MOODS ? v.mood : DEFAULT_MOOD };
}
/** Frequency a number of semitones above a root. */
export const semitone = (rootHz: number, semis: number): number => rootHz * 2 ** (semis / 12);

const KEY = 'cosmic-sightlines:music';
/** An unattended kiosk screen has no controls to silence it, so there music plays only if it was switched on by hand earlier (or with `music=1`). */
const kioskQuiet = (): boolean => { const q = new URLSearchParams(window.location.search); return q.get('kiosk') === '1' && q.get('music') !== '1'; };
const initial = (): MusicSettings => {
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(KEY); } catch { /* private browsing */ }
  const m = readMusicSettings(raw);
  return kioskQuiet() && !/"on":true/.test(raw ?? '') ? { ...m, on: false } : m;
};
/** `on` is the visitor's wish; `sounding` is whether sound is being made (a browser may hold it back until the first click). */
export const useMusic = create<MusicSettings & { sounding: boolean }>(() => ({ ...(typeof window === 'undefined' ? DEFAULT_MUSIC : initial()), sounding: false }));
const save = (): void => { const { on, volume, mood } = useMusic.getState(); try { window.localStorage.setItem(KEY, JSON.stringify({ on, volume, mood })); } catch { /* private browsing */ } };

let ctx: AudioContext | null = null, master: GainNode, filter: BiquadFilterNode;
let live: OscillatorNode[] = [], timers: number[] = [], chord = 0, running = false;
const LOUDEST = 0.8;

function build(): boolean {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0;
  filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.4;
  const echo = ctx.createConvolver(), wet = ctx.createGain(), dry = ctx.createGain();
  wet.gain.value = 0.75; dry.gain.value = 0.5;
  filter.connect(dry); filter.connect(echo); echo.connect(wet);
  dry.connect(master); wet.connect(master); master.connect(ctx.destination);
  // The echo of a very large room: six seconds of fading noise. Half a million random samples, made a
  // slice at a time so the page never stalls; the echo joins in when it is ready (a second or so).
  const c = ctx, n = Math.floor(c.sampleRate * 6), buf = c.createBuffer(2, n, c.sampleRate);
  const left = buf.getChannelData(0), right = buf.getChannelData(1);
  let i = 0;
  const slice = () => {
    const until = performance.now() + 3;
    while (i < n && performance.now() < until) {
      for (const end = Math.min(n, i + 4096); i < end; i++) { const fade = (1 - i / n) ** 2.6; left[i] = (Math.random() * 2 - 1) * fade; right[i] = (Math.random() * 2 - 1) * fade; }
    }
    if (i < n) window.setTimeout(slice, 0);
    else if (c.state !== 'closed') echo.buffer = buf;
  };
  window.setTimeout(slice, 0);
  return true;
}
const track = (...o: OscillatorNode[]): void => { for (const x of o) { live.push(x); x.onended = () => { live = live.filter((y) => y !== x); }; } };

function pad(freq: number, t: number, dur: number, level: number, wave: OscillatorType): void {
  if (!ctx) return;
  for (const [k, cents] of [-6, 5].entries()) {
    const o = ctx.createOscillator(), g = ctx.createGain(), pan = ctx.createStereoPanner(), sway = ctx.createOscillator(), depth = ctx.createGain();
    o.type = wave; o.frequency.value = freq; o.detune.value = cents;
    sway.frequency.value = 0.05 + Math.random() * 0.12; depth.gain.value = 4; sway.connect(depth); depth.connect(o.detune);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + dur * 0.4); g.gain.linearRampToValueAtTime(0, t + dur * 1.25);
    pan.pan.value = k ? 0.5 : -0.5;
    o.connect(g); g.connect(pan); pan.connect(filter);
    o.start(t); sway.start(t); o.stop(t + dur * 1.3); sway.stop(t + dur * 1.3);
    track(o, sway);
  }
}
function bell(freq: number, t: number): void {
  if (!ctx) return;
  const o = ctx.createOscillator(), over = ctx.createOscillator(), g = ctx.createGain(), og = ctx.createGain();
  o.frequency.value = freq; over.frequency.value = freq * 2.01; og.gain.value = 0.25;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 5);
  o.connect(g); over.connect(og); og.connect(g); g.connect(filter);
  o.start(t); over.start(t); o.stop(t + 5.2); over.stop(t + 5.2);
  track(o, over);
}
function nextChord(): void {
  if (!running || !ctx) return;
  const m: Mood = MOODS[useMusic.getState().mood], notes = m.chords[chord % m.chords.length], t = ctx.currentTime + 0.1;
  filter.frequency.setTargetAtTime(m.cutoff * (0.8 + Math.random() * 0.5), t, 4);
  notes.forEach((s, i) => pad(semitone(m.root, s), t, m.hold, i === 0 ? 0.11 : 0.06, i === 0 ? 'sine' : m.wave));
  chord++;
  timers.push(window.setTimeout(nextChord, m.hold * 1000));
}
function nextBell(): void {
  if (!running || !ctx) return;
  const m: Mood = MOODS[useMusic.getState().mood];
  if (Math.random() < m.bells) {
    const notes = m.chords[(chord + m.chords.length - 1) % m.chords.length];
    bell(semitone(m.root, notes[0] + m.scale[Math.floor(Math.random() * m.scale.length)] + 24 + (Math.random() < 0.3 ? 12 : 0)), ctx.currentTime + 0.05);
  }
  timers.push(window.setTimeout(nextBell, 1500 + Math.random() * 3500));
}

function halt(): void {
  running = false;
  for (const t of timers) window.clearTimeout(t);
  timers = [];
  if (ctx) {
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
    const old = live; live = [];
    window.setTimeout(() => { for (const o of old) { try { o.stop(); } catch { /* already ended */ } } }, 2000);
  }
  useMusic.setState({ sounding: false });
}
function begin(): void {
  if (running || typeof window === 'undefined' || document.hidden) return;
  if (!ctx && !build()) return;
  const c = ctx!;
  void c.resume().then(() => {
    // A browser that has not yet seen a click keeps the sound suspended; the first click tries again.
    if (c.state !== 'running' || running || !useMusic.getState().on || document.hidden) return;
    running = true; chord = 0;
    master.gain.cancelScheduledValues(c.currentTime);
    master.gain.setTargetAtTime(useMusic.getState().volume * LOUDEST, c.currentTime, 1.5);
    useMusic.setState({ sounding: true });
    nextChord(); nextBell();
  }).catch(() => { /* not allowed yet */ });
}

export function setMusicOn(on: boolean): void { useMusic.setState({ on }); save(); if (on) begin(); else halt(); }
export function setMusicVolume(volume: number): void {
  useMusic.setState({ volume: Math.max(0, Math.min(1, volume)) }); save();
  if (ctx && running) master.gain.setTargetAtTime(useMusic.getState().volume * LOUDEST, ctx.currentTime, 0.1);
}
export function setMusicMood(mood: MoodId): void {
  if (mood === useMusic.getState().mood) return;
  useMusic.setState({ mood }); save();
  if (running) { halt(); window.setTimeout(() => { if (useMusic.getState().on) begin(); }, 600); }
}

/** Wire the music to the page: start it on the first click if it was left on, and rest while the tab is hidden. */
export function initMusic(): () => void {
  const wake = () => { if (useMusic.getState().on && !running) begin(); };
  const hidden = () => { if (document.hidden) halt(); else wake(); };
  window.addEventListener('pointerdown', wake);
  window.addEventListener('keydown', wake);
  document.addEventListener('visibilitychange', hidden);
  // Not during start-up: a browser that already allows this site sound starts it a moment after the view is up.
  const first = window.setTimeout(() => { const w = window as unknown as { requestIdleCallback?: (f: () => void, o: { timeout: number }) => number }; if (w.requestIdleCallback) w.requestIdleCallback(wake, { timeout: 3000 }); else wake(); }, 2500);
  return () => { window.clearTimeout(first); window.removeEventListener('pointerdown', wake); window.removeEventListener('keydown', wake); document.removeEventListener('visibilitychange', hidden); halt(); };
}
