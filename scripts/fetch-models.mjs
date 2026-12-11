#!/usr/bin/env node
/**
 * Fetch the official spacecraft 3D models and write draco-free, meshopt-compressed GLBs to
 * public/models/<id>.glb (plus public/models/models.json with credits and measured bounds).
 *
 *   npm run fetch:models            # download (cached in .cache/models/) and build what is missing
 *   npm run fetch:models -- --force # rebuild every output from the cache
 *   npm run fetch:models -- jwst    # only the named ids
 *
 * Why every model is re-encoded: all of NASA's published GLBs *require* KHR_draco_mesh_compression,
 * and the app deliberately has no Draco decoder (it would need a CDN). So each model goes through
 * `npx @gltf-transform/cli optimize`, which decodes Draco and writes EXT_meshopt_compression (drei's
 * useGLTF enables the meshopt decoder by default), dropping duplicate PNG fallbacks and capping
 * textures at 2048 px (WebP). `--flatten/--join` are OFF on purpose: flattening measurably moved
 * parts of the JWST (A) model (its node matrices contain shear), so the scene graph is kept as is.
 *
 * Three kinds of source:
 *   glb  - a single .glb (NASA 3D Resources, science.nasa.gov/3d-resources)
 *   gltf - a .gltf plus its .bin and textures (NASA's Eyes static assets); packed to GLB here
 *   obj  - ESA Scifleet: Wavefront OBJ + base-colour PNGs from the "cosmographia" zip; converted here
 *
 * Downloaded files are treated as data only: nothing from them is executed, and URIs inside a
 * .gltf are restricted to plain sibling file names.
 *
 * No npm dependencies beyond the project's own (`sharp`, `three`); the gltf-transform CLI is run
 * through npx at a pinned version.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, readFileSync, statSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache', 'models');
const OUT = join(ROOT, 'public', 'models');
const UA = 'Mozilla/5.0 (compatible; model-fetch/1.0)';
const GLTF_TRANSFORM = '@gltf-transform/cli@4.5.1';
const MAX_BYTES = 25e6;

const NASA_3D = 'https://assets.science.nasa.gov/content/dam/science/cds/3d/resources/model';
const EYES = 'https://eyes.nasa.gov/assets/static/models';
const SCIFLEET = 'https://scifleet.esa.int/downloads';
const NASA_TERMS = 'NASA media usage guidelines (https://www.nasa.gov/nasa-brand-center/images-and-media/): generally not copyrighted; free for educational/informational use, credit NASA, no implied endorsement.';
const ESA_TERMS = 'ESA Scifleet: "free to download and use" under ESA terms and conditions (https://www.esa.int/Services/Terms_and_conditions): credit ESA; educational/informational, non-commercial use.';

/** Units differ per source: everything is in metres except Gaia (about 19.3 units per metre). */
const MODELS = [
  {
    id: 'roman',
    name: 'Nancy Grace Roman Space Telescope',
    kind: 'gltf',
    // The 3D Resources Roman (A)/(B) GLBs are the 2015 WFIRST-AFTA concept ("afta2015" in the file),
    // not the observatory as built; the Eyes model is the flight design.
    url: `${EYES}/sc_roman_space_telescope/roman.gltf`,
    page: 'https://eyes.nasa.gov/apps/solar-system/#/sc_roman_space_telescope',
    credit: "NASA/JPL-Caltech (NASA's Eyes on the Solar System)",
    terms: NASA_TERMS,
  },
  {
    id: 'jwst',
    name: 'James Webb Space Telescope',
    kind: 'glb',
    // (B) is one mesh / ~99k triangles; (A) is 1600 meshes / ~494k triangles and far heavier to draw.
    url: `${NASA_3D}/james-webb-space-telescope-(b)/James%20Webb%20Space%20Telescope%20(B).glb`,
    page: 'https://science.nasa.gov/3d-resources/james-webb-space-telescope-b/',
    credit: 'NASA/Christopher R. Meaney (NASA Goddard Space Flight Center)',
    terms: NASA_TERMS,
  },
  {
    id: 'hubble',
    name: 'Hubble Space Telescope',
    kind: 'gltf',
    // The 3D Resources Hubble (A) is 7.7k triangles in inches and (B) has no materials at all;
    // the Eyes model is the textured real-time one.
    url: `${EYES}/sc_hubble/Hubble.gltf`,
    page: 'https://eyes.nasa.gov/apps/solar-system/#/sc_hubble_space_telescope',
    credit: "NASA/JPL-Caltech (NASA's Eyes on the Solar System)",
    terms: NASA_TERMS,
  },
  {
    id: 'euclid',
    name: 'Euclid',
    kind: 'gltf',
    url: `${EYES}/sc_euclid/euclid.gltf`,
    page: 'https://eyes.nasa.gov/apps/solar-system/#/sc_euclid',
    credit: "NASA/JPL-Caltech (NASA's Eyes on the Solar System); Euclid is an ESA mission",
    terms: NASA_TERMS,
  },
  {
    id: 'tess',
    name: 'Transiting Exoplanet Survey Satellite (TESS)',
    kind: 'gltf',
    // Same mesh as 3D Resources TESS (B), but that GLB lost its albedo map (it renders purple).
    url: `${EYES}/sc_tess/TESS.gltf`,
    page: 'https://eyes.nasa.gov/apps/solar-system/#/sc_tess',
    credit: "NASA/JPL-Caltech (NASA's Eyes on the Solar System)",
    terms: NASA_TERMS,
  },
  {
    id: 'chandra',
    name: 'Chandra X-ray Observatory',
    kind: 'glb',
    url: `${NASA_3D}/chandra-x-ray-observatory/Chandra%20X-ray%20Observatory.glb`,
    page: 'https://science.nasa.gov/3d-resources/chandra-x-ray-observatory/',
    credit: 'NASA/Brian E. Kumanchik (NASA/JPL-Caltech)',
    terms: NASA_TERMS,
  },
  {
    id: 'gaia',
    name: 'Gaia',
    kind: 'obj',
    url: `${SCIFLEET}/gaia/gaia.obj`,
    textureZip: `${SCIFLEET}/gaia/gaia_cosmographia.zip`,
    // OBJ object name -> base-colour texture inside the zip, plus plain PBR factors (the full
    // metal/roughness/normal set only ships in a 43 MB 4K zip, which is not worth the download).
    materials: {
      SM_Gaia_low: { texture: 'gaia_cosmographia/gaia1_D.png', metallic: 0.35, roughness: 0.55 },
      SM_Gaia_BottomFace: { texture: 'gaia_cosmographia/gaia2_D.png', metallic: 0.35, roughness: 0.55 },
    },
    page: 'https://scifleet.esa.int/model-downloads (Gaia)',
    credit: 'ESA (ESA Science Satellite Fleet / Scifleet)',
    terms: ESA_TERMS,
  },
  {
    id: 'iss',
    name: 'International Space Station',
    kind: 'gltf',
    // The 3D Resources ISS (D) (IGOAL) is 65-96 MB and ~3 million triangles: the single-mesh copy
    // crashes the Draco decoder, and the GitHub copy only shrinks to ~39 MB / 2.3 M triangles.
    url: `${EYES}/sc_iss/ISS_stationary.gltf`,
    page: 'https://eyes.nasa.gov/apps/solar-system/#/sc_iss',
    credit: "NASA/JPL-Caltech (NASA's Eyes on the Solar System)",
    terms: NASA_TERMS,
  },
  // Deep-space probes. One model serves both Voyagers and one both Pioneers: each pair was built alike.
  {
    id: 'voyager',
    name: 'Voyager',
    kind: 'glb',
    url: `${NASA_3D}/voyager-probe-(b)/Voyager%20Probe%20(B).glb`,
    page: 'https://science.nasa.gov/3d-resources/voyager-probe-b/',
    credit: 'NASA/Michael D. Carbajal',
    terms: NASA_TERMS,
  },
  {
    id: 'pioneer',
    name: 'Pioneer 10 and 11',
    kind: 'gltf',
    url: `${EYES}/sc_pioneer/pioneer.gltf`,
    page: 'https://eyes.nasa.gov/apps/solar-system/#/sc_pioneer_10',
    credit: "NASA/JPL-Caltech (NASA's Eyes on the Solar System)",
    terms: NASA_TERMS,
  },
  {
    id: 'newhorizons',
    name: 'New Horizons',
    kind: 'gltf',
    url: `${EYES}/sc_new_horizons/new_horizons.gltf`,
    page: 'https://eyes.nasa.gov/apps/solar-system/#/sc_new_horizons',
    credit: "NASA/JPL-Caltech (NASA's Eyes on the Solar System)",
    terms: NASA_TERMS,
  },
];

// ---------------------------------------------------------------------------------------------
// download helpers

async function download(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 0) return false;
  await mkdir(dirname(dest), { recursive: true });
  const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
  const part = `${dest}.part`;
  await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
  await rename(part, dest);
  return true;
}

/** A URI inside a downloaded .gltf may only name a sibling file: no scheme, no directories. */
function safeSibling(uri) {
  const name = decodeURIComponent(uri);
  if (!/^[A-Za-z0-9 _.()-]+$/.test(name) || name.startsWith('.')) throw new Error(`refusing glTF uri "${uri}"`);
  return name;
}

const pad4 = (buf, fill = 0) => (buf.length % 4 ? Buffer.concat([buf, Buffer.alloc(4 - (buf.length % 4), fill)]) : buf);

function writeGlbBuffer(json, bin) {
  const j = pad4(Buffer.from(JSON.stringify(json), 'utf8'), 0x20);
  const b = pad4(bin);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + j.length + 8 + b.length, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(j.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(b.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, jh, j, bh, b]);
}

function readGlb(path) {
  const buf = readFileSync(path);
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB (bad magic)');
  if (buf.readUInt32LE(4) !== 2) throw new Error('not glTF 2.0');
  if (buf.readUInt32LE(8) !== buf.length) throw new Error('GLB length field does not match the file size');
  const jsonLen = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== 0x4e4f534a) throw new Error('first GLB chunk is not JSON');
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  let bin = null;
  const at = 20 + jsonLen;
  if (at + 8 <= buf.length) {
    if (buf.readUInt32LE(at + 4) !== 0x004e4942) throw new Error('second GLB chunk is not BIN');
    bin = buf.subarray(at + 8, at + 8 + buf.readUInt32LE(at));
  }
  return { json, bin, size: buf.length };
}

// ---------------------------------------------------------------------------------------------
// source kind: gltf (+ .bin + images) -> one GLB

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

async function gltfToGlb(model, dir, rawGlb) {
  const base = model.url.slice(0, model.url.lastIndexOf('/') + 1);
  const gltfPath = join(dir, 'src', model.url.slice(base.length));
  await download(model.url, gltfPath);
  const json = JSON.parse(await readFile(gltfPath, 'utf8'));
  const fetchSibling = async (uri) => {
    const name = safeSibling(uri);
    const dest = join(dir, 'src', name);
    await download(base + encodeURIComponent(name), dest);
    return readFile(dest);
  };
  const chunks = [];
  let length = 0;
  const push = (buf) => {
    const offset = length;
    const padded = pad4(buf);
    chunks.push(padded);
    length += padded.length;
    return offset;
  };
  const bufferOffsets = [];
  for (const b of json.buffers ?? []) bufferOffsets.push(push(await fetchSibling(b.uri)));
  for (const view of json.bufferViews ?? []) {
    view.byteOffset = (view.byteOffset ?? 0) + bufferOffsets[view.buffer];
    view.buffer = 0;
  }
  json.bufferViews ??= [];
  for (const image of json.images ?? []) {
    if (!image.uri) continue;
    const bytes = await fetchSibling(image.uri);
    const ext = image.uri.split('.').pop().toLowerCase();
    if (!MIME[ext]) throw new Error(`unsupported image type ${image.uri}`);
    image.name ??= image.uri.replace(/\.[^.]+$/, '');
    image.mimeType = MIME[ext];
    image.bufferView = json.bufferViews.push({ buffer: 0, byteOffset: push(bytes), byteLength: bytes.length }) - 1;
    delete image.uri;
  }
  json.buffers = [{ byteLength: length }];
  await writeFile(rawGlb, writeGlbBuffer(json, Buffer.concat(chunks)));
}

// ---------------------------------------------------------------------------------------------
// source kind: obj (+ textures in a zip) -> GLB

/** Minimal zip reader (stored / deflate entries), enough for ESA's small texture zips. */
function unzipEntries(zip, wanted) {
  let eocd = zip.length - 22;
  while (eocd >= 0 && zip.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('zip: no end-of-central-directory record');
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('zip: bad central directory');
    const method = zip.readUInt16LE(p + 10);
    const compSize = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    if (wanted.includes(name)) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + compSize);
      if (method === 0) out[name] = Buffer.from(data);
      else if (method === 8) out[name] = inflateRawSync(data);
      else throw new Error(`zip: unsupported compression method ${method} for ${name}`);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  for (const name of wanted) if (!out[name]) throw new Error(`zip: ${name} not found`);
  return out;
}

async function objToGlb(model, dir, rawGlb) {
  const objPath = join(dir, 'src', 'model.obj');
  const zipPath = join(dir, 'src', 'textures.zip');
  await download(model.url, objPath);
  await download(model.textureZip, zipPath);
  const { default: sharp } = await import('sharp');
  const textures = unzipEntries(await readFile(zipPath), Object.values(model.materials).map((m) => m.texture));

  const V = [];
  const VT = [];
  const VN = [];
  const objects = new Map();
  let current = null;
  const object = (name) => {
    if (!objects.has(name)) objects.set(name, { name, lookup: new Map(), pos: [], nrm: [], uv: [], idx: [] });
    return objects.get(name);
  };
  for (const line of (await readFile(objPath, 'utf8')).split('\n')) {
    const t = line.trim().split(/\s+/);
    if (t[0] === 'v') V.push(+t[1], +t[2], +t[3]);
    else if (t[0] === 'vt') VT.push(+t[1], +t[2]);
    else if (t[0] === 'vn') VN.push(+t[1], +t[2], +t[3]);
    else if (t[0] === 'o' || t[0] === 'g') current = object(t.slice(1).join(' ') || 'default');
    else if (t[0] === 'f') {
      current ??= object('default');
      const corner = t.slice(1).map((ref) => {
        let i = current.lookup.get(ref);
        if (i !== undefined) return i;
        const [a, b, c] = ref.split('/').map((s) => (s ? parseInt(s, 10) : 0));
        const vi = a > 0 ? a - 1 : V.length / 3 + a;
        const ti = b > 0 ? b - 1 : b < 0 ? VT.length / 2 + b : -1;
        const ni = c > 0 ? c - 1 : c < 0 ? VN.length / 3 + c : -1;
        i = current.pos.length / 3;
        current.pos.push(V[vi * 3], V[vi * 3 + 1], V[vi * 3 + 2]);
        current.uv.push(ti >= 0 ? VT[ti * 2] : 0, ti >= 0 ? 1 - VT[ti * 2 + 1] : 0);
        current.nrm.push(ni >= 0 ? VN[ni * 3] : 0, ni >= 0 ? VN[ni * 3 + 1] : 1, ni >= 0 ? VN[ni * 3 + 2] : 0);
        current.lookup.set(ref, i);
        return i;
      });
      for (let k = 1; k + 1 < corner.length; k++) current.idx.push(corner[0], corner[k], corner[k + 1]);
    }
  }

  const json = {
    asset: { version: '2.0', generator: 'roman-sky fetch-models (OBJ import)' },
    scene: 0,
    scenes: [{ name: model.name, nodes: [] }],
    nodes: [],
    meshes: [],
    materials: [],
    textures: [],
    images: [],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    accessors: [],
    bufferViews: [],
    buffers: [],
  };
  const chunks = [];
  let length = 0;
  const view = (buf, target) => {
    const padded = pad4(buf);
    json.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: buf.length, ...(target ? { target } : {}) });
    chunks.push(padded);
    length += padded.length;
    return json.bufferViews.length - 1;
  };
  const f32 = (arr) => Buffer.from(new Float32Array(arr).buffer);
  for (const o of objects.values()) {
    if (!o.idx.length) continue;
    const spec = model.materials[o.name];
    if (!spec) throw new Error(`OBJ object "${o.name}" has no material mapping`);
    const png = await sharp(textures[spec.texture]).resize(2048, 2048, { fit: 'inside' }).png().toBuffer();
    json.images.push({ name: spec.texture.split('/').pop(), mimeType: 'image/png', bufferView: view(png) });
    json.textures.push({ sampler: 0, source: json.images.length - 1 });
    json.materials.push({
      name: o.name,
      pbrMetallicRoughness: { baseColorTexture: { index: json.textures.length - 1 }, metallicFactor: spec.metallic, roughnessFactor: spec.roughness },
    });
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < o.pos.length; i++) {
      min[i % 3] = Math.min(min[i % 3], Math.fround(o.pos[i]));
      max[i % 3] = Math.max(max[i % 3], Math.fround(o.pos[i]));
    }
    const count = o.pos.length / 3;
    const a = json.accessors.length;
    json.accessors.push(
      { bufferView: view(f32(o.pos), 34962), componentType: 5126, count, type: 'VEC3', min, max },
      { bufferView: view(f32(o.nrm), 34962), componentType: 5126, count, type: 'VEC3' },
      { bufferView: view(f32(o.uv), 34962), componentType: 5126, count, type: 'VEC2' },
      { bufferView: view(Buffer.from(new Uint32Array(o.idx).buffer), 34963), componentType: 5125, count: o.idx.length, type: 'SCALAR' },
    );
    json.meshes.push({
      name: o.name,
      primitives: [{ attributes: { POSITION: a, NORMAL: a + 1, TEXCOORD_0: a + 2 }, indices: a + 3, material: json.materials.length - 1 }],
    });
    json.scenes[0].nodes.push(json.nodes.push({ name: o.name, mesh: json.meshes.length - 1 }) - 1);
  }
  json.buffers.push({ byteLength: length });
  await writeFile(rawGlb, writeGlbBuffer(json, Buffer.concat(chunks)));
}

// ---------------------------------------------------------------------------------------------
// measuring and verifying a GLB from its JSON chunk

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function multiply(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function localMatrix(n) {
  if (n.matrix) return n.matrix;
  const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale ?? [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
const NORMALIZED_DIVISOR = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

/**
 * World-space bounds from the POSITION accessor min/max of every mesh in the scene, carried
 * through the node transforms (the eight corners of each box, so slightly generous under rotation).
 */
function measure(json) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;
  const visit = (index, parent) => {
    const node = json.nodes[index];
    const m = multiply(parent, localMatrix(node));
    if (node.mesh !== undefined) {
      for (const prim of json.meshes[node.mesh].primitives) {
        const acc = json.accessors[prim.attributes.POSITION];
        if ((prim.mode ?? 4) === 4) triangles += (prim.indices !== undefined ? json.accessors[prim.indices].count : acc.count) / 3;
        const d = acc.normalized ? NORMALIZED_DIVISOR[acc.componentType] : 1;
        for (let c = 0; c < 8; c++) {
          const v = [0, 1, 2].map((k) => ((c >> k) & 1 ? acc.max[k] : acc.min[k]) / d);
          for (let k = 0; k < 3; k++) {
            const w = m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k];
            min[k] = Math.min(min[k], w);
            max[k] = Math.max(max[k], w);
          }
        }
      }
    }
    for (const child of node.children ?? []) visit(child, m);
  };
  for (const root of json.scenes[json.scene ?? 0].nodes) visit(root, IDENTITY);
  return { min, max, size: max.map((v, k) => v - min[k]), triangles: Math.round(triangles) };
}

/**
 * Check that an output GLB is something three's GLTFLoader can read without Draco: structure,
 * extensions, buffer ranges, every meshopt stream actually decodes, and the geometry still has the
 * triangle count and bounds of the source.
 */
async function verify(path, before) {
  const { json, bin, size } = readGlb(path);
  const required = json.extensionsRequired ?? [];
  const used = json.extensionsUsed ?? [];
  if (used.includes('KHR_draco_mesh_compression')) throw new Error('still uses Draco');
  const SUPPORTED = ['EXT_meshopt_compression', 'KHR_mesh_quantization', 'EXT_texture_webp', 'KHR_texture_transform'];
  for (const ext of required) if (!SUPPORTED.includes(ext)) throw new Error(`requires unsupported extension ${ext}`);
  if (!bin || (json.buffers?.[0]?.byteLength ?? 0) > bin.length) throw new Error('BIN chunk shorter than buffer 0');
  for (const view of json.bufferViews) {
    const meshopt = view.extensions?.EXT_meshopt_compression;
    const where = meshopt ?? view;
    if ((where.buffer ?? 0) === 0 && (where.byteOffset ?? 0) + where.byteLength > bin.length) throw new Error('bufferView out of range');
  }
  if (used.includes('EXT_meshopt_compression')) {
    const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
    await MeshoptDecoder.ready;
    for (const view of json.bufferViews) {
      const m = view.extensions?.EXT_meshopt_compression;
      if (!m) continue;
      const source = new Uint8Array(bin.buffer, bin.byteOffset + (m.byteOffset ?? 0), m.byteLength);
      MeshoptDecoder.decodeGltfBuffer(new Uint8Array(m.count * m.byteStride), m.count, m.byteStride, source, m.mode, m.filter);
    }
  }
  const after = measure(json);
  if (before) {
    if (after.triangles !== before.triangles) throw new Error(`triangle count changed ${before.triangles} -> ${after.triangles}`);
    const diagonal = Math.hypot(...before.size);
    for (let k = 0; k < 3; k++) {
      if (Math.abs(after.min[k] - before.min[k]) > 0.01 * diagonal || Math.abs(after.max[k] - before.max[k]) > 0.01 * diagonal) {
        throw new Error(`bounds moved on axis ${'xyz'[k]}: [${before.min[k]}, ${before.max[k]}] -> [${after.min[k]}, ${after.max[k]}]`);
      }
    }
  }
  return {
    bytes: size,
    ...after,
    meshes: json.meshes.length,
    nodes: json.nodes.length,
    materials: json.materials?.length ?? 0,
    textures: json.textures?.length ?? 0,
    animations: json.animations?.length ?? 0,
    extensionsRequired: required,
  };
}

// ---------------------------------------------------------------------------------------------
// re-encode through the gltf-transform CLI

function transcode(input, output, compress) {
  const args = [
    '--yes', GLTF_TRANSFORM, 'optimize', input, output,
    '--compress', compress,
    '--texture-size', '2048', '--texture-compress', 'webp',
    // keep geometry and the scene graph exactly as published
    '--simplify', 'false', '--flatten', 'false', '--join', 'false', '--instance', 'false', '--palette', 'false',
  ];
  const res = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', args, { cwd: CACHE, encoding: 'utf8', shell: process.platform === 'win32' });
  if (res.status !== 0) throw new Error(`gltf-transform failed: ${(res.stderr || res.stdout || res.error?.message || '').trim().split('\n').slice(-3).join(' | ')}`);
}

async function build(model, force) {
  // the cache folder is keyed on the source URL, so changing a source never reuses stale files
  const dir = join(CACHE, `${model.id}-${createHash('sha1').update(model.url).digest('hex').slice(0, 8)}`);
  const final = join(OUT, `${model.id}.glb`);
  if (!force && existsSync(final)) return { ...(await verify(final)), cached: true };
  await mkdir(dir, { recursive: true });

  // 1. one GLB exactly as published (or packed/converted from the published files)
  const raw = join(dir, 'raw.glb');
  if (model.kind === 'glb') await download(model.url, raw);
  else if (!existsSync(raw)) await (model.kind === 'gltf' ? gltfToGlb : objToGlb)(model, dir, raw);
  const before = measure(readGlb(raw).json);

  // 2. Draco out, meshopt in; fall back to no compression if the meshopt result does not verify
  let stats = null;
  let lastError = null;
  for (const compress of ['meshopt', 'false']) {
    const candidate = join(dir, `out-${compress}.glb`);
    try {
      await rm(candidate, { force: true });
      transcode(raw, candidate, compress);
      stats = await verify(candidate, before);
      await copyFile(candidate, final);
      stats.compression = compress === 'false' ? 'none' : compress;
      break;
    } catch (err) {
      lastError = err;
      console.warn(`  ${model.id}: --compress ${compress} rejected (${err.message})`);
    }
  }
  if (!stats) throw lastError;
  if (stats.bytes > MAX_BYTES) console.warn(`  ${model.id}: ${(stats.bytes / 1e6).toFixed(1)} MB is over the ${MAX_BYTES / 1e6} MB budget`);
  return stats;
}

// ---------------------------------------------------------------------------------------------

const argv = process.argv.slice(2);
const force = argv.includes('--force');
const only = argv.filter((a) => !a.startsWith('--'));
const unknown = only.filter((id) => !MODELS.some((m) => m.id === id));
if (unknown.length) throw new Error(`unknown model id(s): ${unknown.join(', ')}`);

await mkdir(OUT, { recursive: true });
await mkdir(CACHE, { recursive: true });
const manifestPath = join(OUT, 'models.json');
const manifest = existsSync(manifestPath) ? JSON.parse(await readFile(manifestPath, 'utf8')) : {};
const failed = [];
const round = (v) => v.map((x) => +x.toFixed(4));
for (const model of MODELS) {
  if (only.length && !only.includes(model.id)) continue;
  try {
    const s = await build(model, force);
    manifest[model.id] = {
      name: model.name,
      file: `models/${model.id}.glb`,
      credit: model.credit,
      sourcePage: model.page,
      sourceUrl: model.url,
      terms: model.terms,
      bytes: s.bytes,
      triangles: s.triangles,
      textures: s.textures,
      boundsMin: round(s.min),
      boundsMax: round(s.max),
    };
    console.log(
      `${model.id.padEnd(8)} ${(s.bytes / 1e6).toFixed(2).padStart(6)} MB  ${String(s.triangles).padStart(7)} tris  ${String(s.textures).padStart(2)} tex  ` +
        `size ${round(s.size).join(' x ')}${s.cached ? '  (already built)' : ''}`,
    );
  } catch (err) {
    failed.push(model.id);
    console.error(`${model.id}: FAILED - ${err.message}`);
  }
}
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
if (failed.length) {
  console.error(`\nNot built: ${failed.join(', ')}`);
  process.exitCode = 1;
}
