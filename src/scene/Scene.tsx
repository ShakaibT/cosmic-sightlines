import { APP } from '../appMode';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import { attachCanvas, useCapture } from '../capture/capture';
import { SurveySky } from './SurveySky';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { engine, FAR, NEAR, relToCamera } from '../engine';
import { useApp } from '../state/store';
import { afterSlowSeconds, QUALITY, SLOW_FPS } from '../quality';
import { cappedDpr } from '../memory';
import { Bodies } from './Bodies';
import { EngineDriver } from './Controls';
import { Galaxy } from './Galaxy';
import { GaiaStars } from './GaiaStars';
import { GaiaSystems } from './GaiaSystems';
import { ImageSky } from './ImageSky';
import { ExoSystem } from './ExoSystem';
import { Lineup } from './Lineup';
import { BlackHoles } from './BlackHole';
import { MeasureMarks } from './MeasureMarks';
import { BirthdayMarks } from './BirthdayMarks';
import { LabelProjector } from './labels';
import { PlanetHosts } from './PlanetHosts';
import { Orbits } from './Orbits';
import { MilkyWay, SkyLines, Stars } from './Sky';
import { Telescopes } from './Telescopes';
import { NightGround } from './NightGround';
import { sceneSettled, setTextureRenderer, texturesReady } from './geometry';

/** Keeps an eye on float32 health in development: the focus must sit one render unit from the camera. */
function Invariants() {
  useFrame(() => {
    if (!import.meta.env.DEV) return;
    const p = relToCamera(engine.cam.focus);
    const d = Math.hypot(p[0], p[1], p[2]) * engine.s;
    if (!(d > 0.2 && d < 5) && Math.hypot(...engine.cam.blend) === 0) console.warn('focus not at unit render distance', d);
  });
  return null;
}

/** Counts rendered frames and publishes the rate about once a second. */
function FrameRate() {
  const acc = useMemo(() => ({ n: 0, t: 0, worst: 0, slow: 0, age: 0 }), []);
  useFrame((_, dt) => {
    acc.n++; acc.t += dt; acc.worst = Math.max(acc.worst, dt);
    if (acc.t < 1) return;
    engine.fps = acc.n / acc.t;
    engine.frameMs = { mean: (acc.t / acc.n) * 1000, worst: acc.worst * 1000 };
    acc.age += acc.t;
    // Slow drawing for several seconds in a row lowers the quality one step, unless the visitor chose it.
    // The first seconds are skipped (textures are still arriving), and so is a tab that is not on screen.
    const seen = document.visibilityState === 'visible' && acc.worst < 0.5 && !useCapture.getState().stage && !useCapture.getState().recording;
    acc.slow = seen && acc.age > 10 && engine.fps < SLOW_FPS ? acc.slow + 1 : 0;
    const app = useApp.getState();
    const next = afterSlowSeconds(app.quality, acc.slow, app.qualityChosen);
    if (next !== app.quality) { app.set({ quality: next }); acc.slow = 0; }
    acc.n = 0; acc.t = 0; acc.worst = 0;
  });
  return null;
}

/** Hands the canvas to the picture and video capture. */
function CaptureHook() {
  const gl = useThree((s) => s.gl);
  useEffect(() => { attachCanvas(gl.domElement); setTextureRenderer(gl); return () => { attachCanvas(null); setTextureRenderer(null); }; }, [gl]);
  return null;
}

/**
 * How much of the scene is mounted. Everything at once means every shader is compiled inside one frame,
 * which freezes the page for a second or more; instead the opening view (sky, stars, Earth) goes first and
 * the rest follows a few frames apart, in the same order as before so nothing changes in how it is drawn.
 */
const STAGES = 5;
function useStages(): number {
  const [stage, setStage] = useState(1);
  useFrame(() => { if (stage < STAGES) setStage(stage + 1); });
  return stage;
}
/** Marks the canvas as showing its first picture, so it can fade in instead of popping in piece by piece. */
function FirstPicture({ onReady }: { onReady: () => void }) {
  useEffect(() => {
    let frames = 0, raf = 0, done = false;
    const go = () => { if (!done) { done = true; onReady(); sceneSettled(); } };
    // Wait for the opening view's Earth and Milky Way maps, then two drawn frames; never longer than two and a half seconds.
    void texturesReady(['earth_day.jpg', 'earth_night.jpg', 'milkyway.jpg']).then(() => { const tick = () => { if (++frames >= 2) go(); else raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); });
    const cap = window.setTimeout(go, 2500);
    return () => { done = true; cancelAnimationFrame(raf); window.clearTimeout(cap); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
function Staged({ onReady }: { onReady: () => void }) {
  const q = QUALITY[useApp((s) => s.quality)];
  const stage = useStages();
  return (
    <>
      <EngineDriver />
      <MilkyWay />
      <SurveySky />
      <Stars />
      {stage >= 3 && <GaiaStars />}
      {stage >= 3 && <GaiaSystems />}
      {stage >= 3 && <PlanetHosts />}
      <SkyLines />
      {stage >= 2 && <ImageSky />}
      <MeasureMarks />
      <BirthdayMarks />
      <ExoSystem />
      <Lineup />
      <BlackHoles />
      <Bodies />
      {stage >= 2 && <Orbits />}
      {stage >= 3 && <Telescopes />}
      {stage >= 4 && <Galaxy />}
      {stage >= 4 && <NightGround />}
      <LabelProjector />
      <Invariants />
      <FrameRate />
      <CaptureHook />
      <FirstPicture onReady={onReady} />
      {q.bloom && stage >= STAGES && (
        <EffectComposer key={q.samples} multisampling={q.samples}>
          <Bloom mipmapBlur luminanceThreshold={1} luminanceSmoothing={0.2} intensity={0.9} radius={0.75} />
        </EffectComposer>
      )}
    </>
  );
}

export function Scene() {
  const q = QUALITY[useApp((s) => s.quality)];
  // While an export is drawn at its own size the view takes a box of that shape and pixel density.
  const stage = useCapture((s) => s.stage);
  const [lit, setLit] = useState(false);
  // A very large window is drawn a little less densely, so its frame buffers stay within the memory ceiling.
  const [win, setWin] = useState(() => [window.innerWidth, window.innerHeight]);
  useEffect(() => {
    const onResize = () => setWin([window.innerWidth, window.innerHeight]);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const lightUp = () => {
    setLit(true);
    // The loading note in index.html has done its job.
    const boot = document.getElementById('boot');
    if (boot) { boot.classList.add('done'); window.setTimeout(() => boot.remove(), 500); }
  };
  return (
    <div className={lit ? 'stage lit' : 'stage'} style={stage ? { width: stage.cssW, height: stage.cssH, right: 'auto', bottom: 'auto', ...(APP ? { left: (window.innerWidth - stage.cssW) / 2, top: (window.innerHeight - stage.cssH) / 2 } : {}) } : undefined}>
    <Canvas
      flat
      gl={{ logarithmicDepthBuffer: true, antialias: false, powerPreference: 'high-performance' }}
      camera={{ fov: 45, near: NEAR, far: FAR, position: [0, 0, 0] }}
      dpr={stage ? stage.dpr : [1, cappedDpr(q.dpr, win[0], win[1])]}
    >
      <color attach="background" args={['#000000']} />
      <Staged onReady={lightUp} />
    </Canvas>
    </div>
  );
}
