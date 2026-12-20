/**
 * The size line-up, drawn: each body at its true size with its real map or model, standing in a row.
 * Where each stands and how the camera moves is in src/sky/lineup.ts; the sizes are in src/sky/sizes.ts.
 */
import { APP } from '../appMode';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { R_EARTH_EQ_KM, R_EARTH_POL_KM, R_SUN_KM } from '../core/constants';
import { engine } from '../engine';
import { SATURN_RING_TEXTURE_KM } from '../ephem/system';
import { useCapture } from '../capture/capture';
import { lined, LINEUP, refit, settle, SIDE, stage, thingKm, TO_SUN, UP, useLineup } from '../sky/lineup';
import { height, type Sized } from '../sky/sizes';
import { starColor, useSystems } from '../sky/systems';
import { loadCraftModel, prepareEnvironment } from './craftModels';
import { latLonSphere, sharpen, textureUniform } from './geometry';
import { BODY_FRAG, BODY_VERT, EARTH_FRAG, PLAIN_FRAG, RING_FRAG, RING_VERT } from './shaders';

const sphere = latLonSphere(128, 64);
const SUN = new THREE.Vector3(...TO_SUN);
const shade = () => ({ sunDir: { value: SUN.clone() }, sunAt: { value: new THREE.Vector4(SUN.x, SUN.y, SUN.z, R_SUN_KM) }, caster: { value: new THREE.Vector4(0, 0, 0, 0) } });

/** A star other than the Sun: a disk of one color, set by its temperature, darker toward the edge. No picture of its surface exists. */
const DISK_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec2 vUv;
varying vec3 vN;
varying vec3 vP;
uniform vec3 tint;
void main() {
  #include <logdepthbuf_fragment>
  float mu = max(dot(normalize(vN), normalize(-vP)), 0.0);
  gl_FragColor = vec4(tint * (0.42 + 0.58 * pow(mu, 0.6)) * 1.35, 1.0);
  #include <colorspace_fragment>
}`;

/** The Sun's own picture, kept below the brightness that the glow would wash out to white, so its surface can be compared with the disks beside it. */
const SUN_PICTURE_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec2 vUv;
varying vec3 vN;
varying vec3 vP;
uniform sampler2D map;
void main() {
  #include <logdepthbuf_fragment>
  vec3 c = texture2D(map, vUv).rgb;
  float mu = max(dot(normalize(vN), normalize(-vP)), 0.0);
  gl_FragColor = vec4((c * 1.25 + vec3(0.2, 0.14, 0.05)) * (0.5 + 0.5 * pow(mu, 0.5)), 1.0);
  #include <colorspace_fragment>
}`;

/** Saturn is tipped toward the camera by its real 26.7 degrees so the rings show; every other body stands upright. */
const SATURN_TILT = (26.73 * Math.PI) / 180;
/** Turn of each mapped body about its own axis, radians, so a familiar face looks at the camera. */
const FACE: Record<string, number> = { earth: 2.2, moon: 2.6, jupiter: 0.6, mars: 1.2 };

interface Part {
  thing: Sized;
  /** Placed each frame: position and scale carry kilometers into render units. */
  root: THREE.Group;
  dot: THREE.Points;
  ring?: THREE.ShaderMaterial;
  texture?: string;
  dispose: (() => void)[];
}

function circle(radius: number, opacity: number): THREE.LineLoop {
  const pts = new Float32Array(360 * 3);
  for (let k = 0; k < 360; k++) {
    const a = (k / 360) * 2 * Math.PI, c = Math.cos(a) * radius, s = Math.sin(a) * radius;
    pts.set([SIDE[0] * c + UP[0] * s, SIDE[1] * c + UP[1] * s, SIDE[2] * c + UP[2] * s], k * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  const l = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity, depthWrite: false }));
  l.frustumCulled = false;
  return l;
}

/** Turn a spacecraft model (z the boresight, x its sunward side) so its longest side lies along the row and its sunward side faces the light. */
function craftTurn(model: THREE.Object3D): THREE.Matrix4 {
  const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  const side = new THREE.Vector3(...SIDE), up = new THREE.Vector3(...UP);
  const lit = SUN.clone().addScaledVector(side, -SUN.dot(side)).normalize();
  const m = new THREE.Matrix4();
  if (size.x >= size.y && size.x >= size.z) return m.makeBasis(side, up.clone().cross(side), up);
  if (size.y >= size.z) return m.makeBasis(lit, side, lit.clone().cross(side));
  return m.makeBasis(lit, side.clone().cross(lit), side);
}

function build(thing: Sized): Part {
  const root = new THREE.Group(), dispose: (() => void)[] = [], r = thing.widthKm / 2;
  const ball = (mat: THREE.ShaderMaterial, scale: [number, number, number] = [r, r, r]): THREE.Group => {
    const turn = new THREE.Group(), mesh = new THREE.Mesh(sphere, mat);
    mesh.scale.set(...scale);
    mesh.frustumCulled = false;
    turn.rotation.z = FACE[thing.id] ?? 0;
    turn.add(mesh);
    root.add(turn);
    dispose.push(() => mat.dispose());
    return turn;
  };
  const part: Part = { thing, root, dot: new THREE.Points(), dispose };
  if (thing.draw === 'earth') {
    ball(new THREE.ShaderMaterial({ vertexShader: BODY_VERT, fragmentShader: EARTH_FRAG, uniforms: { ...shade(), dayMap: textureUniform('earth_day.jpg'), nightMap: textureUniform('earth_night.jpg'), cloudMap: textureUniform('earth_clouds.jpg', false), bathyMap: textureUniform('earth_bathymetry.jpg', false), cloudAmount: { value: 1 } } }), [R_EARTH_EQ_KM, R_EARTH_EQ_KM, R_EARTH_POL_KM]);
    part.texture = 'earth_day.jpg';
  } else if (thing.draw === 'sun') {
    ball(new THREE.ShaderMaterial({ vertexShader: BODY_VERT, fragmentShader: SUN_PICTURE_FRAG, uniforms: { sunDir: { value: SUN.clone() }, map: textureUniform(thing.texture!) } }));
    part.texture = thing.texture;
  } else if (thing.draw === 'map') {
    const turn = ball(new THREE.ShaderMaterial({ vertexShader: BODY_VERT, fragmentShader: BODY_FRAG, uniforms: { ...shade(), bodyRadius: { value: r }, umbraGlow: { value: new THREE.Vector3() }, map: textureUniform(thing.texture!) } }));
    part.texture = thing.texture;
    if (thing.id === 'saturn') {
      const { inner, outer } = SATURN_RING_TEXTURE_KM, geom = new THREE.RingGeometry(inner, outer, 256, 1);
      const mat = new THREE.ShaderMaterial({
        vertexShader: RING_VERT, fragmentShader: RING_FRAG, side: THREE.DoubleSide, transparent: true, depthWrite: false,
        uniforms: { map: textureUniform('saturn_ring.png'), sunDir: { value: SUN.clone() }, planetPos: { value: new THREE.Vector3() }, planetRadius: { value: 1 }, ringNormal: { value: new THREE.Vector3(0, 0, 1) }, rInner: { value: inner }, rOuter: { value: outer } },
      });
      const rings = new THREE.Mesh(geom, mat);
      rings.frustumCulled = false;
      turn.add(rings);
      // Tipped about the row's own direction, top toward the camera.
      turn.quaternion.setFromAxisAngle(new THREE.Vector3(...SIDE), -SATURN_TILT);
      mat.uniforms.ringNormal.value.set(0, 0, 1).applyQuaternion(turn.quaternion);
      part.ring = mat;
      dispose.push(() => { geom.dispose(); mat.dispose(); });
    }
  } else if (thing.draw === 'plain') {
    ball(new THREE.ShaderMaterial({ vertexShader: BODY_VERT, fragmentShader: PLAIN_FRAG, uniforms: { ...shade(), bodyRadius: { value: r }, tint: { value: new THREE.Color(thing.color) } } }));
  } else if (thing.draw === 'disk') {
    ball(new THREE.ShaderMaterial({ vertexShader: BODY_VERT, fragmentShader: DISK_FRAG, uniforms: { tint: { value: new THREE.Color(starColor(thing.teffK ?? null)) } } }));
    // A star whose published sizes disagree: faint circles at the smallest and largest.
    if (thing.rangeKm) for (const w of thing.rangeKm) { const c = circle(w / 2, 0.4); root.add(c); dispose.push(() => { c.geometry.dispose(); (c.material as THREE.Material).dispose(); }); }
  } else {
    const holder = new THREE.Group();
    holder.matrixAutoUpdate = false;
    root.add(holder);
    let live = true;
    dispose.push(() => { live = false; });
    // A copy, so the same spacecraft can also stand where it really is. The copy shares the model's shapes and materials.
    loadCraftModel(thing.id).then((g) => {
      if (!live) return;
      const copy = g.clone();
      holder.matrix.copy(craftTurn(copy));
      holder.add(copy);
    }).catch(() => undefined);
  }
  // A dot marks a thing too small to see at the scale in view.
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  const dotMat = new THREE.PointsMaterial({ color: thing.draw === 'disk' ? starColor(thing.teffK ?? null) : thing.draw === 'sun' ? '#ffe9a8' : thing.color, size: 3, sizeAttenuation: false, depthTest: false, toneMapped: false });
  part.dot = new THREE.Points(g, dotMat);
  part.dot.frustumCulled = false;
  root.add(part.dot);
  dispose.push(() => { g.dispose(); dotMat.dispose(); });
  return part;
}

/**
 * The shares of the view that panels cover at each edge, so the row is fitted to what is left: the top
 * bar, the clock, and the line-up's own panel wherever the layout has put it. A picture or video being
 * made has no panels, only its title and credits.
 */
function insets(width: number, height: number): typeof stage.inset {
  if (useCapture.getState().stage) return width < height ? { left: 0.06, right: 0.06, top: 0.16, bottom: 0.36 } : { left: 0.05, right: 0.05, top: 0.12, bottom: 0.2 };
  // Room is kept under the row for the names, and at the sides of a narrow screen so a name at the end of the row is not cut off.
  const narrow = width <= 760;
  const out = { left: narrow ? 0.15 : 0.04, right: narrow ? 0.15 : 0.04, top: 70 / height, bottom: (narrow ? 225 : 140) / height };
  const app = document.querySelector('.app');
  if (app && !app.classList.contains('no-left') && !app.classList.contains('clear') && width > 760) out.left = (parseFloat(getComputedStyle(app).getPropertyValue('--left')) || 0) / width + 0.02;
  // The iPhone and Mac apps have a side menu of their own over the view.
  if (APP) out.left = Math.max(out.left, (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-left')) || 0) / width + 0.02);
  const box = document.querySelector('.lineupbox')?.getBoundingClientRect();
  if (box && box.width > 0) {
    if (box.width < width * 0.6) { if (box.left > width / 2) out.right = (width - box.left) / width + 0.02; else out.left = Math.max(out.left, box.right / width + 0.02); }
    else if (box.top > height / 2) out.bottom = Math.max(out.bottom, (height - box.top) / height + 0.03);
    else out.top = Math.max(out.top, box.bottom / height + 0.02);
  }
  return out;
}

/** Names closer together than this on screen give way to the larger body's, pixels. */
const NAME_ROOM_X = 110, NAME_ROOM_Y = 34;

export function Lineup() {
  const open = useLineup((s) => s.open);
  const ids = useLineup((s) => s.ids);
  const systems = useSystems((s) => s.systems);
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const parts = useMemo(() => {
    if (!open) return [];
    prepareEnvironment(gl);
    return lined().things.map(build);
    // `systems` is what lined() reads for the stars of other planetary systems.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ids, systems, gl]);
  const frame = useRef(0);
  useEffect(() => () => { for (const p of parts) for (const d of p.dispose) d(); }, [parts]);

  useFrame(() => {
    if (!parts.length) return;
    const aspect = size.width / Math.max(1, size.height), reshaped = Math.abs(aspect / stage.aspect - 1) > 0.01;
    stage.aspect = aspect;
    if (reshaped) refit();
    if (frame.current++ % 10 === 0) {
      const next = insets(size.width, size.height), was = stage.inset;
      stage.inset = next;
      if (Math.abs(next.left - was.left) + Math.abs(next.right - was.right) + Math.abs(next.top - was.top) + Math.abs(next.bottom - was.bottom) > 0.01) refit();
    }
    settle();
    const here = engine.cam.focus === LINEUP, s = engine.s, pxPerRad = engine.view.heightPx / (2 * Math.tan(engine.view.fovRad / 2));
    const at: { x: number; y: number; r: number }[] = [];
    parts.forEach((p, i) => {
      p.root.visible = here;
      if (!here) return;
      const c = thingKm(i), d = Math.hypot(c[0], c[1], c[2]), r = p.thing.widthKm / 2;
      p.root.position.set(c[0] * s, c[1] * s, c[2] * s);
      p.root.scale.setScalar(s);
      const px = (r / d) * pxPerRad;
      p.dot.visible = px < 1.5;
      if (p.ring) { (p.ring.uniforms.planetPos.value as THREE.Vector3).copy(p.root.position); p.ring.uniforms.planetRadius.value = r * s; }
      // The full-size map is fetched once the body is large enough on screen to show the difference.
      if (p.texture && px > 90) sharpen(p.texture);
      // Where its name would sit, in pixels along and down the row as the view opens (near enough while the view is turned).
      const x = lined().row.center[i] - stage.centerKm;
      at.push({ x: (x / d) * pxPerRad, y: ((height(p.thing) * 0.56) / d) * pxPerRad, r: px });
    });
    // The largest on screen is named first; a name that would sit on one already placed is left out.
    const order = at.map((_, i) => i).sort((a, b) => at[b].r - at[a].r), kept: number[] = [];
    stage.named = at.map(() => false);
    for (const i of order) {
      if (kept.some((k) => Math.abs(at[k].x - at[i].x) < NAME_ROOM_X && Math.abs(at[k].y - at[i].y) < NAME_ROOM_Y)) continue;
      kept.push(i);
      stage.named[i] = true;
    }
  });

  return <>{parts.map((p) => <primitive key={p.thing.id} object={p.root} />)}</>;
}
