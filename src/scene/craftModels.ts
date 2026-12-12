/**
 * Real spacecraft models (glTF) from NASA and ESA, turned into the app's model axes:
 * +z is the boresight, +x faces the Sun, lengths in kilometres. Sources and credits are in
 * public/models/models.json (written by scripts/fetch-models.mjs).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

type Axis = [number, number, number];
/** Which model axis is the boresight and which faces the Sun (read from renders of each file), and metres per model unit. */
const ORIENT: Record<string, { bore: Axis; sun: Axis; metres: number }> = {
  roman: { bore: [1, 0, 0], sun: [0, 1, 0], metres: 1 },
  jwst: { bore: [0, 0, 1], sun: [0, -1, 0], metres: 1 },
  hubble: { bore: [0, 1, 0], sun: [0, 0, 1], metres: 1 },
  euclid: { bore: [0, 1, 0], sun: [1, 0, 0], metres: 1 },
  // The file's solar arrays span 7.39 units; the real span is 3.9 m.
  tess: { bore: [0, 1, 0], sun: [0, 0, 1], metres: 3.9 / 7.39 },
  chandra: { bore: [-1, 0, 0], sun: [0, 1, 0], metres: 1 },
  // ESA's file is in arbitrary units; its sunshield is 10.2 m across.
  gaia: { bore: [1, 0, 0], sun: [0, -1, 0], metres: 10.2 / 197.45 },
  iss: { bore: [0, 0, 1], sun: [0, 1, 0], metres: 1 },
  // Deep-space probes: "bore" is the way the big dish faces (it is kept on Earth), "sun" any axis square to it.
  // Dish axes read from the meshes and checked on screen: Voyager's and New Horizons' dishes open toward file +y, Pioneer's toward file -z.
  voyager: { bore: [0, 1, 0], sun: [1, 0, 0], metres: 1 },
  pioneer: { bore: [0, 0, -1], sun: [1, 0, 0], metres: 1 },
  newhorizons: { bore: [0, 1, 0], sun: [1, 0, 0], metres: 1 },
};
/** Bodies that share a model file: the two Voyagers were built alike, and so were the two Pioneers. */
const MODEL_OF: Record<string, string> = { voyager1: 'voyager', voyager2: 'voyager', pioneer10: 'pioneer', pioneer11: 'pioneer' };
const modelOf = (id: string): string => MODEL_OF[id] ?? id;
export const hasCraftModel = (id: string): boolean => modelOf(id) in ORIENT;

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<THREE.Group>>();
let env: THREE.Texture | null = null;

/** Soft studio reflections so metal surfaces are not black; built once from a procedural room. */
export function prepareEnvironment(gl: THREE.WebGLRenderer): void {
  if (env) return;
  const pmrem = new THREE.PMREMGenerator(gl);
  env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
}

export function loadCraftModel(body: string): Promise<THREE.Group> {
  const id = modelOf(body);
  // Kept per spacecraft, not per file: one loaded object cannot stand in two places at once.
  let p = cache.get(body);
  if (!p) {
    p = loader.loadAsync(`/models/${id}.glb`).then((gltf) => {
      const o = ORIENT[id], b = o.bore, s = o.sun;
      const y: Axis = [b[1] * s[2] - b[2] * s[1], b[2] * s[0] - b[0] * s[2], b[0] * s[1] - b[1] * s[0]];
      const k = o.metres * 0.001;
      const turned = new THREE.Group();
      turned.matrixAutoUpdate = false;
      turned.matrix.set(s[0] * k, s[1] * k, s[2] * k, 0, y[0] * k, y[1] * k, y[2] * k, 0, b[0] * k, b[1] * k, b[2] * k, 0, 0, 0, 0, 1);
      turned.add(gltf.scene);
      turned.updateMatrixWorld(true);
      // Centre the model on its own bounding box so it sits on the spacecraft's position.
      const c = new THREE.Box3().setFromObject(turned).getCenter(new THREE.Vector3());
      turned.matrix.setPosition(-c.x, -c.y, -c.z);
      gltf.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.frustumCulled = false;
        mesh.castShadow = mesh.receiveShadow = true;
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const std = m as THREE.MeshStandardMaterial;
          if (std.isMeshStandardMaterial) {
            // In space the only light is the Sun: the fill is kept faint so shaded sides read as shaded.
            // Bare metal has no diffuse colour of its own, so it gets more of the reflected fill.
            std.envMap = env;
            std.envMapIntensity = 0.2 + 0.45 * std.metalness;
            std.shadowSide = THREE.DoubleSide;
            std.needsUpdate = true;
          }
        }
      });
      const root = new THREE.Group();
      root.add(turned);
      return root;
    });
    cache.set(body, p);
  }
  return p;
}
