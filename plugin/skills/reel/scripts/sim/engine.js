// Browser side of sim.mjs: builds the Three.js scene from window.SIM and renders the exact frame
// HyperFrames asks for (hf-seek). All motion comes from presets.js, so it is seek-safe.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { groundFrom, makeShot, mulberry32 } from './presets.js';
import { makeDescentStage, metal, rope, setPlumes, setRope } from './parts.js';

const SIM = window.SIM;
const W = SIM.width, H = SIM.height;
const BODY = SIM.body || 'mars';

const canvas = document.getElementById('sim');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false);
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = SIM.exposure ?? 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 600000);
camera.rotation.order = 'YXZ';

// ───────────── look: sky, haze, light ─────────────
const LOOKS = {
  mars: { zenith: 0x5a3d2b, horizon: 0xcf9e76, sunGlow: 0xc8d8f0, fog: 0xcf9e76, fogDensity: 4.2e-5, sun: 0xfff0dc, sunI: 3.0, sky: 0xe0b08a, ground: 0x4a2c1c, hemiI: 0.9 },
  moon: { zenith: 0x000000, horizon: 0x000000, sunGlow: 0x000000, fog: 0x000000, fogDensity: 0, sun: 0xffffff, sunI: 3.6, sky: 0x222222, ground: 0x111111, hemiI: 0.15 },
};
const look = { ...LOOKS[BODY], ...(SIM.look || {}) };
const sunAz = THREE.MathUtils.degToRad(SIM.sun?.azimuth ?? 250);
const sunEl = THREE.MathUtils.degToRad(SIM.sun?.elevation ?? 32);
const sunDir = new THREE.Vector3(Math.sin(sunAz) * Math.cos(sunEl), Math.sin(sunEl), -Math.cos(sunAz) * Math.cos(sunEl));

const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: {
    zenith: { value: new THREE.Color(look.zenith) },
    horizon: { value: new THREE.Color(look.horizon) },
    glow: { value: new THREE.Color(look.sunGlow) },
    sunDir: { value: sunDir },
    altitude: { value: 0 },
  },
  vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w * 0.99999; }`,
  fragmentShader: `uniform vec3 zenith, horizon, glow, sunDir; uniform float altitude; varying vec3 vDir;
    void main(){
      float e = clamp(vDir.y, -0.2, 1.0);
      vec3 c = mix(horizon, zenith, pow(clamp(e, 0.0, 1.0), 0.45));
      float s = max(dot(normalize(vDir), sunDir), 0.0);
      c += glow * (pow(s, 64.0) * 0.6 + pow(s, 8.0) * 0.12);
      c = mix(c, vec3(0.0), clamp((altitude - 20000.0) / 60000.0, 0.0, 0.9));
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(500000, 48, 24), skyMat);
sky.renderOrder = -1;
scene.add(sky);
if (look.fogDensity) scene.fog = new THREE.FogExp2(look.fog, look.fogDensity);

const sun = new THREE.DirectionalLight(look.sun, look.sunI);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(look.sky, look.ground, look.hemiI));

// ───────────── terrain ─────────────
// Tileable value-noise texture for close-up detail (deterministic, built once).
function detailTexture(size = 512, seed = 11) {
  const rnd = mulberry32(seed);
  const data = new Uint8Array(size * size * 4);
  const octaves = [[8, 0.5], [32, 0.3], [128, 0.2]];
  const grids = octaves.map(([n]) => Array.from({ length: n * n }, rnd));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let v = 0;
      octaves.forEach(([n, w], k) => {
        const gx = (x / size) * n, gy = (y / size) * n;
        const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
        const g = grids[k], at = (i, j) => g[((j % n) * n) + (i % n)];
        const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
        v += w * ((at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy);
      });
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.round(v * 255);
      data[i + 3] = 255;
    }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
const detail = detailTexture();

function terrainMaterial(map, holes) {
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.97, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDetail = { value: detail };
    sh.uniforms.uHoles = { value: holes.concat(Array(8 - holes.length).fill(new THREE.Vector4(1e9, 1e9, -1e9, -1e9))).slice(0, 8) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldP;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldP; uniform sampler2D uDetail; uniform vec4 uHoles[8];')
      .replace(
        '#include <map_fragment>',
        `for (int i = 0; i < 8; i++) { vec4 h = uHoles[i]; if (vWorldP.x > h.x && vWorldP.z > h.y && vWorldP.x < h.z && vWorldP.z < h.w) discard; }
        #include <map_fragment>
        float camD = length(cameraPosition - vWorldP);
        float near = 1.0 - smoothstep(60.0, 1800.0, camD);
        float d1 = texture2D(uDetail, vWorldP.xz / 3.0).r, d2 = texture2D(uDetail, vWorldP.xz / 17.0).r, d3 = texture2D(uDetail, vWorldP.xz / 0.7).r;
        float dv = mix(1.0, 0.72 + 0.28 * d1 + 0.2 * d2 + 0.12 * (d3 - 0.5), near);
        diffuseColor.rgb *= dv;`,
      );
  };
  return mat;
}

const loadingManager = THREE.DefaultLoadingManager;
const texLoader = new THREE.TextureLoader(loadingManager);
const fileLoader = new THREE.FileLoader(loadingManager);
fileLoader.setResponseType('arraybuffer');
const loadBin = (url) => new Promise((res, rej) => fileLoader.load(url, (b) => res(new Float32Array(b)), undefined, rej));
const loadTex = (url) => new Promise((res, rej) => texLoader.load(url, res, undefined, rej));

async function buildTerrain() {
  const patches = await Promise.all(
    SIM.patches.map(async (p) => ({ ...p, heights: await loadBin(p.height), map: await loadTex(p.texture) })),
  );
  // each patch hides the area covered by every finer patch inside it
  for (const p of patches) {
    const holes = patches
      .filter((q) => q !== p && q.meta.sizeM[0] < p.meta.sizeM[0])
      .map((q) => {
        const [w, h] = q.meta.sizeM, cw = w / (q.meta.grid[0] - 1), ch = h / (q.meta.grid[1] - 1);
        return new THREE.Vector4(q.offset[0] - w / 2 + 2 * cw, q.offset[1] - h / 2 + 2 * ch, q.offset[0] + w / 2 - 2 * cw, q.offset[1] + h / 2 - 2 * ch);
      });
    const [w, h] = p.meta.sizeM, [nx, ny] = p.meta.grid;
    const geo = new THREE.PlaneGeometry(w, h, nx - 1, ny - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, p.heights[i] + p.lift);
    geo.computeVertexNormals();
    p.map.colorSpace = THREE.SRGBColorSpace;
    p.map.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const mesh = new THREE.Mesh(geo, terrainMaterial(p.map, holes));
    mesh.position.set(p.offset[0], 0, p.offset[1]);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  // endless ground beyond the biggest patch
  const big = patches.reduce((a, b) => (a.meta.sizeM[0] > b.meta.sizeM[0] ? a : b));
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(1200000, 1200000).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: BODY === 'moon' ? 0x5a5856 : 0x8a5a3c, roughness: 1 }),
  );
  plane.position.y = (big.meta.hMin ?? 0) + big.lift - 30;
  scene.add(plane);
  return patches;
}

// ───────────── rocks around the focus point ─────────────
function scatterRocks(ground, centers, radius, count, seed = 3) {
  if (!count) return;
  const rnd = mulberry32(seed);
  // lumpy rocks: subdivided icosahedra pushed around by a few random lobes (smooth-shaded)
  const variants = [0, 1, 2].map((k) => {
    const g = new THREE.IcosahedronGeometry(1, 3);
    const r = mulberry32(100 + k);
    const lobes = Array.from({ length: 5 }, () => [new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), 0.15 + r() * 0.3]);
    const p = g.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const n = v.clone().normalize();
      let s = 0.85;
      for (const [dir, amp] of lobes) s += amp * Math.max(0, n.dot(dir)) ** 3;
      s += 0.04 * Math.sin(n.x * 9 + k) * Math.sin(n.z * 7);
      v.copy(n).multiplyScalar(s);
      v.y *= 0.5 + k * 0.12;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  });
  const mat = new THREE.MeshStandardMaterial({ color: BODY === 'moon' ? 0x6e6c69 : 0x7a5038, roughness: 0.9 });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), t = new THREE.Vector3();
  variants.forEach((g, k) => {
    const n = Math.floor(count / 3);
    const inst = new THREE.InstancedMesh(g, mat, n);
    inst.castShadow = inst.receiveShadow = true;
    for (let i = 0; i < n; i++) {
      const c = centers[Math.floor(rnd() * centers.length)];
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * radius;
      const x = c[0] + Math.cos(a) * r, z = c[1] + Math.sin(a) * r;
      const size = 0.04 + 0.5 * Math.pow(rnd(), 6); // mostly pebbles, a few boulders
      t.set(x, ground(x, z) - size * 0.25, z);
      e.set(rnd() * 0.6, rnd() * 6.28, rnd() * 0.6);
      q.setFromEuler(e);
      s.set(size * (0.8 + rnd() * 0.5), size, size * (0.8 + rnd() * 0.5));
      inst.setMatrixAt(i, m4.compose(t, q, s));
    }
    scene.add(inst);
  });
}

// ───────────── spacecraft parts (descent stage, ropes: parts.js) ─────────────
function lathe(points, segs, mat) {
  return new THREE.Mesh(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segs), mat);
}

function makeBackshell() {
  const g = new THREE.Group();
  const shell = lathe([[0.01, 3.0], [0.75, 3.0], [0.95, 2.6], [2.25, 0.25], [2.25, 0.0]], 48, metal(0xe8e4dc, 0.6, 0.1));
  shell.material.side = THREE.DoubleSide;
  g.add(shell);
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  return g;
}

function makeHeatshield() {
  const g = new THREE.Group();
  const shield = lathe([[0.0, -0.75], [0.55, -0.6], [2.2, 0.0], [2.25, 0.05]], 48, metal(0x6a4630, 0.85, 0.1));
  // the inside face (what the rover's down-look camera saw falling away): light, foil-like
  const inner = lathe([[2.25, 0.05], [2.0, 0.06], [0.6, 0.12], [0.0, 0.14]], 48, metal(0xc9c2b4, 0.5, 0.4));
  g.add(inner);
  g.add(shield);
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  return g;
}

// Disk-gap-band canopy with the orange/white gore pattern of the Mars 2020 chute
// (inner rings spell "DARE MIGHTY THINGS" in binary, one 7-bit letter per group of gores).
function chuteTexture() {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 512;
  const x = c.getContext('2d');
  const gores = 80;
  const ring = (y0, y1, bits) => {
    for (let i = 0; i < gores; i++) {
      x.fillStyle = bits[i % bits.length] ? '#e8641b' : '#f4efe6';
      x.fillRect((i / gores) * c.width, y0 * c.height, c.width / gores + 1, (y1 - y0) * c.height);
    }
  };
  const word = (w) => [...w].flatMap((ch) => (ch.charCodeAt(0) - 64).toString(2).padStart(7, '0').split('').map(Number).concat([0, 0, 0]));
  ring(0, 0.22, word('DARE'));
  ring(0.22, 0.44, word('MIGHTY'));
  ring(0.44, 0.66, word('THINGS'));
  ring(0.7, 1.0, Array.from({ length: gores }, (_, i) => (i % 4 === 0 ? 1 : 0)));
  x.strokeStyle = 'rgba(80,60,40,0.35)';
  for (let i = 0; i <= gores; i++) {
    x.beginPath();
    x.moveTo((i / gores) * c.width, 0);
    x.lineTo((i / gores) * c.width, c.height);
    x.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeParachute(radius = 10.75) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ map: chuteTexture(), side: THREE.DoubleSide, roughness: 0.9 });
  // profile from apex (top) down to the band skirt; v runs apex → skirt
  const prof = [];
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * (Math.PI / 2) * 0.8;
    prof.push([Math.max(0.01, Math.sin(a) * radius * 0.92), Math.cos(a) * radius * 0.42]);
  }
  prof.push([radius * 0.98, -radius * 0.05], [radius, -radius * 0.35]);
  const canopy = lathe(prof.reverse(), 80, mat);
  canopy.geometry.attributes.uv.array.forEach((_, i, arr) => i % 2 === 1 && (arr[i] = 1 - arr[i]));
  g.add(canopy);
  // suspension lines: rim → confluence point below
  const linePts = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    linePts.push(Math.cos(a) * radius, -radius * 0.35, Math.sin(a) * radius, 0, -radius * 1.7, 0);
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
  g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xd8d0c4, transparent: true, opacity: 0.7 })));
  g.userData.confluenceY = -radius * 1.7;
  canopy.castShadow = true;
  return g;
}

// ───────────── dust (deterministic particles) ─────────────
function softDot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function makeDust(n = 2200, seed = 7) {
  const rnd = mulberry32(seed);
  const p = Array.from({ length: n }, () => ({ a: rnd() * Math.PI * 2, v: 0.4 + rnd() * 1.0, rise: 0.15 + rnd() * 0.6, phase: rnd() }));
  const base = new THREE.Color(BODY === 'moon' ? 0x8a8884 : 0xb8835c);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 4), 4));
  const mat = new THREE.PointsMaterial({ size: 1.6, map: softDot(), vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  return {
    update(t, e, ground, camPos) {
      const pos = geo.attributes.position, col = geo.attributes.color;
      const L = 2.6;
      p.forEach((q, i) => {
        if (!e || e.strength <= 0) return col.setXYZW(i, 0, 0, 0, 0);
        const age = ((t / L + q.phase) % 1) * L;
        const r = e.radius * 0.25 + q.v * e.radius * (age / L) * (e.spreadK ?? 1.6);
        const x = e.origin[0] + Math.cos(q.a) * r, z = e.origin[2] + Math.sin(q.a) * r;
        const y = ground(x, z) + 0.2 + q.rise * age * e.radius * (e.riseK ?? 0.18);
        pos.setXYZ(i, x, y, z);
        const near = Math.min(1, Math.max(0, (Math.hypot(x - camPos.x, y - camPos.y, z - camPos.z) - 2) / 4));
        col.setXYZW(i, base.r, base.g, base.b, e.strength * (e.alpha ?? 0.18) * Math.sin((age / L) * Math.PI) * near);
      });
      mat.size = e?.size ?? 1.6;
      pos.needsUpdate = col.needsUpdate = true;
    },
  };
}

// ───────────── traverse trail ─────────────
// Ribbons whose width is set per frame (uniform), so the path reads the same at 5 m or 5 km.
// style "line": glowing path (+ optional faint future path); style "tracks": two wheel ruts.
function ribbon(path, ground, offset, color, opacity, blending = THREE.NormalBlending) {
  const n = path.length;
  const pos = new Float32Array(n * 2 * 3), side = new Float32Array(n * 2 * 2), k = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)];
    let dx = b.x - a.x, dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l, nz = dx / l;
    const cx = path[i].x + nx * offset, cz = path[i].z + nz * offset;
    const y = ground(cx, cz);
    pos.set([cx, y, cz, cx, y, cz], i * 6);
    side.set([nx, nz, nx, nz], i * 4);
    k.set([0.5, -0.5], i * 2);
  }
  const idx = [];
  for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSide', new THREE.BufferAttribute(side, 2));
  geo.setAttribute('aK', new THREE.BufferAttribute(k, 1));
  geo.setIndex(idx);
  const uniforms = { uWidth: { value: 1 }, uLift: { value: 0.1 } };
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aSide; attribute float aK; uniform float uWidth; uniform float uLift;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.xz += aSide * aK * uWidth; transformed.y += uLift;');
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return { mesh, uniforms };
}

function makeTrail(path, ground, opts) {
  const n = path.length;
  const style = opts.style;
  const parts =
    style === 'tracks'
      ? [ribbon(path, ground, 1.12, 0x3a2216, 0.45), ribbon(path, ground, -1.12, 0x3a2216, 0.45)]
      : [ribbon(path, ground, 0, opts.color || '#ffb020', 0.95)];
  const ghost = style !== 'tracks' && opts.future ? ribbon(path, ground, 0, '#ffffff', 0.28) : null;
  return {
    update(d, camDist) {
      let i = 0;
      while (i < n - 1 && path[i + 1].d <= d) i++;
      const w = style === 'tracks' ? 0.42 : opts.width ?? Math.max(0.25, camDist * 0.011);
      const lift = style === 'tracks' ? 0.03 : 0.15 + w * 0.4;
      for (const p of parts) {
        p.mesh.geometry.setDrawRange(0, i * 6);
        p.uniforms.uWidth.value = w;
        p.uniforms.uLift.value = lift;
      }
      if (ghost) {
        ghost.uniforms.uWidth.value = w * 0.7;
        ghost.uniforms.uLift.value = lift * 0.9;
      }
    },
  };
}

function makeMarker() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,190,60,1)');
  g.addColorStop(1, 'rgba(255,150,30,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), sizeAttenuation: false, depthTest: false, toneMapped: false }));
  s.scale.set(0.05, 0.05, 1);
  s.renderOrder = 10;
  scene.add(s);
  return s;
}

// ───────────── assemble ─────────────
function place(obj, st) {
  if (!obj || !st) return;
  obj.visible = st.visible !== false;
  if (!obj.visible) return;
  obj.position.set(...st.pos);
  obj.rotation.set(-(st.pitch || 0), Math.PI - (st.yaw || 0), st.roll || 0, 'YXZ');
}

async function build() {
  const patches = await buildTerrain();
  const ground = groundFrom(patches);
  const site = SIM.landing;
  const world = { ground, landing: site, path: SIM.path, body: BODY };
  const shot = makeShot(SIM.shot, world);

  const objs = {};
  const need = SIM.shot.preset;
  const gltfLoader = new GLTFLoader(loadingManager);
  const draco = new DRACOLoader();
  draco.setDecoderPath(SIM.dracoPath); // NASA-3D-Resources models are Draco-compressed
  gltfLoader.setDRACOLoader(draco);
  const loadModel = async (url) => {
    const gltf = await gltfLoader.loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    const box = new THREE.Box3();
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      // NASA models carry a few stray cards/planes (e.g. a 2.5 x 4.6 m panel beside Perseverance) that
      // render as floating squares: hide low-poly meshes that are big for their vertex count.
      const size = box.setFromObject(o).getSize(new THREE.Vector3());
      if (o.geometry.attributes.position.count <= 24 && Math.max(size.x, size.y, size.z) > 0.8) o.visible = false;
    });
    // stand the model on its lowest point (NASA models don't all put the origin at the feet)
    // feet = the legs' lowest point when the model names its legs, else the lowest visible mesh
    const feet = new THREE.Box3();
    let legs = false;
    gltf.scene.traverse((o) => o.isMesh && o.visible && /leg/i.test(o.parent?.name + o.name) && (feet.expandByObject(o), (legs = true)));
    if (!legs) gltf.scene.traverse((o) => o.isMesh && o.visible && feet.expandByObject(o));
    gltf.scene.position.y = -feet.min.y;
    const g = new THREE.Group();
    g.add(gltf.scene);
    scene.add(g);
    return g;
  };
  if (SIM.models?.rover && (need !== 'heli' || SIM.shot.options?.rover)) objs.rover = await loadModel(SIM.models.rover);
  if (SIM.models?.heli && need === 'heli') {
    objs.heli = await loadModel(SIM.models.heli);
    objs.rotors = [];
    objs.heli.traverse((o) => {
      if (!/^rotors_0[12]$/.test(o.name)) return;
      // broken blades: discard the outer third of every blade, and all of one blade on the top rotor
      const top = o.name === 'rotors_01';
      const broken = { value: 0 };
      o.traverse((m) => {
        if (!m.isMesh) return;
        m.material = m.material.clone();
        m.material.onBeforeCompile = (sh) => {
          sh.uniforms.uBroken = broken;
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocalP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocalP = position;');
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocalP; uniform float uBroken;').replace(
            'void main() {',
            `void main() {\n if (uBroken > 0.5 && (abs(vLocalP.z) > 0.40 ${top ? '|| vLocalP.z > 0.05' : ''})) discard;`,
          );
        };
      });
      objs.rotors.push({ node: o, base: o.quaternion.clone(), broken });
    });
    // the piece that flies off: a thin blade-shaped slab at true size (~0.2 m)
    objs.debris = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.012, 0.06), new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.5, metalness: 0.2 }));
    objs.debris.castShadow = true;
    objs.debris.visible = false;
    scene.add(objs.debris);
  }
  if (need === 'skycrane') {
    objs.descentStage = makeDescentStage();
    scene.add(objs.descentStage);
    objs.ropes = [rope(), rope(), rope(), rope(0x222222, 0.02)];
    objs.ropes.forEach((r) => scene.add(r));
  }
  if (need === 'chute') {
    objs.backshell = makeBackshell();
    objs.heatshield = makeHeatshield();
    objs.parachute = makeParachute();
    objs.riser = rope(0xd8d0c4, 0.05);
    scene.add(objs.backshell, objs.heatshield, objs.parachute, objs.riser);
  }
  if (need === 'drive' && SIM.path && SIM.shot.options?.trail !== false) {
    const close = ['chase', 'orbit'].includes(SIM.shot.camera?.mode || SIM.shot.options?.camera || 'chase');
    objs.trail = makeTrail(SIM.path, ground, { style: SIM.trail?.style || (close ? 'tracks' : 'line'), ...SIM.trail });
    objs.marker = makeMarker();
  }
  const dust = makeDust();
  const dust2 = makeDust(1600, 13); // a second emitter: crash plumes, far-off impacts
  const rockCenters = need === 'drive' ? SIM.path.filter((_, i) => i % Math.max(1, Math.floor(SIM.path.length / 200)) === 0).map((p) => [p.x, p.z]) : need === 'heli' ? (SIM.shot.options?.path || [{ x: 0, z: 0 }]).map((k) => [k.x ?? 0, k.z ?? 0]) : [site];
  const span = need === 'drive' ? SIM.path[SIM.path.length - 1].d - SIM.path[0].d : 0;
  if (need !== 'chute' && span < 3000) scatterRocks(ground, rockCenters, need === 'drive' ? 40 : need === 'heli' ? 60 : 120, SIM.rocks ?? 9000);

  const v = new THREE.Vector3();
  function renderAt(t) {
    const st = shot.at(Math.min(t, shot.duration - 1e-4));
    const o = st.objects;
    const c0 = st.camera;
    place(objs.rover, o.rover);
    if (objs.descentStage) {
      place(objs.descentStage, o.descentStage);
      setPlumes(objs.descentStage, o.descentStage.throttle ?? 0.7, t);
      const b = o.bridles;
      objs.ropes.forEach((r, i) => {
        r.visible = b.visible;
        if (!b.visible) return;
        const ang = (i / 3) * Math.PI * 2;
        const off = i < 3 ? [Math.cos(ang) * 0.5, 0, Math.sin(ang) * 0.5] : [0.2, 0, 0];
        // after the cut the cords hang from the stage and trail (b.ends: one free end per cord)
        const to = b.ends ? b.ends[i % b.ends.length] : [b.to[0] + off[0] * 0.6, b.to[1], b.to[2] + off[2] * 0.6];
        setRope(r, [b.from[0] + off[0], b.from[1], b.from[2] + off[2]], to);
      });
    }
    if (objs.backshell) {
      const bs = o.backshell;
      objs.backshell.position.set(...bs.pos);
      objs.backshell.rotation.set(0, 0, bs.roll || 0);
      place(objs.heatshield, o.heatshield);
      const pc = o.parachute;
      objs.parachute.visible = objs.riser.visible = pc.visible;
      if (pc.visible) {
        objs.parachute.position.set(...pc.pos);
        objs.parachute.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.set(...pc.up).normalize());
        const k = 0.15 + 0.85 * pc.inflate;
        objs.parachute.scale.set(k, 0.6 + 0.4 * pc.inflate, k);
        const conf = objs.parachute.localToWorld(new THREE.Vector3(0, objs.parachute.userData.confluenceY, 0));
        setRope(objs.riser, [bs.pos[0], bs.pos[1] + 3.0, bs.pos[2]], conf.toArray());
      }
    }
    if (objs.heli) {
      place(objs.heli, o.heli);
      const qx = new THREE.Quaternion();
      objs.rotors.forEach((r) => {
        r.node.quaternion.copy(r.base).multiply(qx.setFromAxisAngle(new THREE.Vector3(1, 0, 0), o.heli.rotor || 0));
        r.broken.value = o.heli.broken ? 1 : 0;
      });
      if (o.debris) {
        objs.debris.visible = o.debris.visible;
        objs.debris.position.set(...o.debris.pos);
        objs.debris.rotation.set(o.debris.spin * 0.7, o.debris.spin, o.debris.spin * 0.3);
      }
    }
    if (objs.trail && st.trail) objs.trail.update(st.trail.d, Math.hypot(c0.pos[0] - o.rover.pos[0], c0.pos[1] - o.rover.pos[1], c0.pos[2] - o.rover.pos[2]));
    if (objs.marker) {
      objs.marker.visible = !!o.marker?.visible;
      if (objs.marker.visible) objs.marker.position.set(...o.marker.pos);
    }

    const c = st.camera;
    camera.position.set(...c.pos);
    camera.fov = c.fov;
    camera.near = 0.05; // log depth buffer: a tiny near plane still resolves 500 km away
    camera.updateProjectionMatrix();
    camera.up.set(0, 1, 0);
    camera.lookAt(...c.target);
    if (c.roll) camera.rotateZ(c.roll);
    sky.position.copy(camera.position);
    skyMat.uniforms.altitude.value = c.pos[1];

    // shadows follow whatever the camera is looking at
    const focus = new THREE.Vector3(...c.target);
    const reach = THREE.MathUtils.clamp(new THREE.Vector3(...c.pos).distanceTo(focus) * 0.9, 12, 400);
    sun.position.copy(focus).addScaledVector(sunDir, 2000);
    sun.target.position.copy(focus);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -reach;
    sc.right = sc.top = reach;
    sc.near = 1000;
    sc.far = 3000;
    sc.updateProjectionMatrix();
    dust.update(t, st.dust[0], ground, camera.position);
    dust2.update(t, st.dust[1], ground, camera.position);
    renderer.render(scene, camera);
  }

  window.addEventListener('hf-seek', (e) => renderAt(e.detail.time));
  renderAt(window.__hfThreeTime || 0);
}

window.__hf = window.__hf || {};
window.__hf.buildReady = window.__hf.buildReady || {};
window.__hf.buildReady.sim = build();
