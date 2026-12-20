/**
 * Background music, made in the browser as it plays: slow chords of soft tones through a long echo, with
 * occasional bell notes. Nothing is downloaded and it never repeats exactly. Silent until the visitor
 * turns it on; the choice, the volume and the mood are remembered on this device.
 */
import { create } from 'zustand';
import { APP } from './appMode';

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
/** In the apps, too, music plays only once it has been switched on. An unattended kiosk screen has no controls to silence it, so there music plays only if it was switched on by hand earlier (or with `music=1`). */
const kioskQuiet = (): boolean => { const q = new URLSearchParams(window.location.search); return q.get('kiosk') === '1' && q.get('music') !== '1'; };
const initial = (): MusicSettings => {
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(KEY); } catch { /* private browsing */ }
  const m = readMusicSettings(raw);
  return (kioskQuiet() || APP) && !/"on":true/.test(raw ?? '') ? { ...m, on: false } : m;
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

function pad(freq: number, t: number, dur: number, level: number, wave: OscillatorType, c: BaseAudioContext | null = ctx, into: AudioNode = filter): void {
  if (!c) return;
  for (const [k, cents] of [-6, 5].entries()) {
    const o = c.createOscillator(), g = c.createGain(), pan = c.createStereoPanner(), sway = c.createOscillator(), depth = c.createGain();
    o.type = wave; o.frequency.value = freq; o.detune.value = cents;
    sway.frequency.value = 0.05 + Math.random() * 0.12; depth.gain.value = 4; sway.connect(depth); depth.connect(o.detune);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + dur * 0.4); g.gain.linearRampToValueAtTime(0, t + dur * 1.25);
    pan.pan.value = k ? 0.5 : -0.5;
    o.connect(g); g.connect(pan); pan.connect(into);
    o.start(t); sway.start(t); o.stop(t + dur * 1.3); sway.stop(t + dur * 1.3);
    if (c === ctx) track(o, sway);
  }
}
function bell(freq: number, t: number, c: BaseAudioContext | null = ctx, into: AudioNode = filter): void {
  if (!c) return;
  const o = c.createOscillator(), over = c.createOscillator(), g = c.createGain(), og = c.createGain();
  o.frequency.value = freq; over.frequency.value = freq * 2.01; og.gain.value = 0.25;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 5);
  o.connect(g); over.connect(og); og.connect(g); g.connect(into);
  o.start(t); over.start(t); o.stop(t + 5.2); over.stop(t + 5.2);
  if (c === ctx) track(o, over);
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

/**
 * When the chords and bells of a piece `seconds` long begin, for a mood: chords one after another from the
 * start, bells at the moments `chance` allows. `random` is the source of chance (0 to 1), so a test can fix it.
 */
export function musicPlan(seconds: number, mood: Mood, random: () => number = Math.random): { chords: { t: number; index: number }[]; bells: { t: number; chord: number; step: number; high: boolean }[] } {
  const chords: { t: number; index: number }[] = [], bells: { t: number; chord: number; step: number; high: boolean }[] = [];
  // Clips are short, so chords change faster than in the endless version: at least two in any clip.
  const hold = Math.max(3, Math.min(mood.hold, seconds / 2));
  for (let t = 0, i = 0; t < seconds; t += hold, i++) chords.push({ t, index: i % mood.chords.length });
  for (let t = 0.6 + random() * 1.5; t < seconds - 1; t += 1.2 + random() * 2.8)
    if (random() < mood.bells) bells.push({ t, chord: Math.min(chords.length - 1, Math.floor(t / hold)), step: Math.floor(random() * mood.scale.length), high: random() < 0.3 });
  return { chords, bells };
}

/** Sample rate of music made for a clip, Hz. */
export const CLIP_SAMPLE_RATE = 48_000;
/**
 * The music for a clip, made all at once instead of as it plays: `seconds` of the chosen mood in stereo,
 * fading in at the start and out at the end. Null where the browser cannot make sound off-line.
 */
export async function renderMusic(seconds: number, moodId: MoodId = useMusic.getState().mood, volume = 1): Promise<AudioBuffer | null> {
  const OC = typeof window === 'undefined' ? undefined : window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!OC) return null;
  try {
    const c = new OC(2, Math.ceil(seconds * CLIP_SAMPLE_RATE), CLIP_SAMPLE_RATE);
    const m: Mood = MOODS[moodId];
    const out = c.createGain(), low = c.createBiquadFilter(), echo = c.createConvolver(), wet = c.createGain(), dry = c.createGain();
    low.type = 'lowpass'; low.Q.value = 0.4; low.frequency.value = m.cutoff;
    wet.gain.value = 0.75; dry.gain.value = 0.5;
    const n = Math.floor(c.sampleRate * 4), buf = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2.6; }
    echo.buffer = buf;
    low.connect(dry); low.connect(echo); echo.connect(wet); dry.connect(out); wet.connect(out); out.connect(c.destination);
    const level = Math.max(0, Math.min(1, volume)) * LOUDEST, fade = Math.min(1.2, seconds / 4);
    out.gain.setValueAtTime(0, 0); out.gain.linearRampToValueAtTime(level, fade);
    out.gain.setValueAtTime(level, Math.max(fade, seconds - fade)); out.gain.linearRampToValueAtTime(0, seconds);
    const plan = musicPlan(seconds, m);
    const hold = plan.chords.length > 1 ? plan.chords[1].t : seconds;
    // The first chord is shorter, so it rises sooner and the clip does not open on silence.
    for (const ch of plan.chords) m.chords[ch.index].forEach((s, i) => pad(semitone(m.root, s), Math.max(0, ch.t - (ch.t === 0 ? 0 : 0.3)), ch.t === 0 ? hold * 0.6 : hold, i === 0 ? 0.11 : 0.06, i === 0 ? 'sine' : m.wave, c, low));
    for (const b of plan.bells) bell(semitone(m.root, m.chords[plan.chords[b.chord].index][0] + m.scale[b.step] + 24 + (b.high ? 12 : 0)), b.t, c, low);
    return await c.startRendering();
  } catch { return null; }
}

/** The music now playing, as a stream a recorder can take; null when no music is sounding. The caller ends it with `stop`. */
export function musicStream(): { stream: MediaStream; stop: () => void } | null {
  if (!ctx || !running || typeof ctx.createMediaStreamDestination !== 'function') return null;
  const tap = ctx.createMediaStreamDestination();
  master.connect(tap);
  return { stream: tap.stream, stop: () => { try { master.disconnect(tap); } catch { /* already gone */ } } };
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
