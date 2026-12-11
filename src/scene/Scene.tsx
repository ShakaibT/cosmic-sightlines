import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { attachCanvas, useCapture } from '../capture/capture';
import { SurveySky } from './SurveySky';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { engine, FAR, NEAR, relToCamera } from '../engine';
import { useApp } from '../state/store';
import { afterSlowSeconds, QUALITY, SLOW_FPS } from '../quality';
import { Bodies } from './Bodies';
import { EngineDriver } from './Controls';
import { Galaxy } from './Galaxy';
import { ImageSky } from './ImageSky';
import { LabelProjector } from './labels';
import { PlanetHosts } from './PlanetHosts';
import { Orbits } from './Orbits';
import { MilkyWay, SkyLines, Stars } from './Sky';
import { Telescopes } from './Telescopes';
import { NightGround } from './NightGround';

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
  useEffect(() => { attachCanvas(gl.domElement); return () => attachCanvas(null); }, [gl]);
  return null;
}

export function Scene() {
  const q = QUALITY[useApp((s) => s.quality)];
  // While an export is drawn at its own size the view takes a box of that shape and pixel density.
  const stage = useCapture((s) => s.stage);
  return (
    <div className="stage" style={stage ? { width: stage.cssW, height: stage.cssH, right: 'auto', bottom: 'auto' } : undefined}>
    <Canvas
      flat
      gl={{ logarithmicDepthBuffer: true, antialias: false, powerPreference: 'high-performance' }}
      camera={{ fov: 45, near: NEAR, far: FAR, position: [0, 0, 0] }}
      dpr={stage ? stage.dpr : [1, q.dpr]}
    >
      <color attach="background" args={['#000000']} />
      <EngineDriver />
      <MilkyWay />
      <SurveySky />
      <Stars />
      <PlanetHosts />
      <SkyLines />
      <ImageSky />
      <Bodies />
      <Orbits />
      <Telescopes />
      <Galaxy />
      <NightGround />
      <LabelProjector />
      <Invariants />
      <FrameRate />
      <CaptureHook />
      {q.bloom && (
        <EffectComposer key={q.samples} multisampling={q.samples}>
          <Bloom mipmapBlur luminanceThreshold={1} luminanceSmoothing={0.2} intensity={0.9} radius={0.75} />
        </EffectComposer>
      )}
    </Canvas>
    </div>
  );
}
