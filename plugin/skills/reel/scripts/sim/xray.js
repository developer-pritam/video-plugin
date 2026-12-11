// Browser side of the `xray` preset: a blueprint studio (dark floor with a glowing grid, ghosted
// models, solid highlighted parts) for "how it works" close-ups. Seek-safe: all state comes from
// presets.js for the time HyperFrames asks for.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { makeShot } from './presets.js';
import { makeBucket, makeCutter, makeDescentStage, makePolarLander, rope, setLegs, setPlumes, setRope } from './parts.js';

const SIM = window.SIM;
const W = SIM.width, H = SIM.height;
const LOOK = { bg: 0x0c1118, grid: 0x3aa6ff, ghost: 0x5bb8ff, hi: 0xffb21e, ...(SIM.look || {}) };

const canvas = document.getElementById('sim');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false);
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = SIM.exposure ?? 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(LOOK.bg);
scene.fog = new THREE.Fog(LOOK.bg, 18, 60);
const camera = new THREE.PerspectiveCamera(38, W / H, 0.05, 400);

scene.add(new THREE.HemisphereLight(0xa9c4e8, 0x0a0d12, 0.9));
const key = new THREE.DirectionalLight(0xfff2e2, 2.4);
key.position.set(-6, 10, 8);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 40 });
key.shadow.bias = -0.0005;
scene.add(key);
const rim = new THREE.DirectionalLight(0x6cc4ff, 1.6);
rim.position.set(5, 4, -9);
scene.add(rim);

// ───────────── floor: dark plane + grid lines (1 m minor, 5 m major), fading out ─────────────
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color(LOOK.grid) }, uBg: { value: new THREE.Color(LOOK.bg) } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uColor, uBg; varying vec3 vW;
      float line(float v, float w){ float d = abs(fract(v - 0.5) - 0.5) / fwidth(v); return 1.0 - min(d / w, 1.0); }
      void main(){
        float minor = max(line(vW.x, 1.0), line(vW.z, 1.0));
        float major = max(line(vW.x / 5.0, 1.4), line(vW.z / 5.0, 1.4));
        float fade = 1.0 - smoothstep(6.0, 34.0, length(vW.xz));
        float a = (minor * 0.22 + major * 0.55) * fade;
        gl_FragColor = vec4(mix(uBg * 1.35, uColor, a), 0.92 * fade + a * 0.08);
        #include <colorspace_fragment>
      }`,
  }),
);
floor.renderOrder = -1;
scene.add(floor);
const shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.45 }));
shadowCatcher.position.y = 0.002;
shadowCatcher.receiveShadow = true;
scene.add(shadowCatcher);

// ───────────── ghost material: fresnel rim, additive, optional highlight below a height ─────────────
function ghostMaterial(hiAll = false) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(LOOK.ghost) },
      uHiColor: { value: new THREE.Color(LOOK.hi) },
      uHi: { value: 0 },
      uHiY: { value: hiAll ? 1e9 : -1e9 },
      uRootY: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){ vec4 w = modelMatrix * vec4(position,1.0); vY = w.y; vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uColor, uHiColor; uniform float uHi, uHiY, uRootY, uOpacity; varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        float hiz = (vY - uRootY) < uHiY ? uHi : 0.0;
        vec3 c = mix(uColor, uHiColor, hiz);
        float a = (0.07 + 0.85 * f + 0.35 * hiz) * uOpacity;
        gl_FragColor = vec4(c * a, a);
      }`,
  });
}

function hiMaterial() {
  return new THREE.MeshStandardMaterial({ color: LOOK.hi, emissive: LOOK.hi, emissiveIntensity: 0.6, roughness: 0.4, metalness: 0.2, transparent: true, opacity: 0 });
}

// Turn a group into its ghost / highlight version. hiParts: node names whose meshes highlight.
function stylize(group, prop) {
  const mats = [];
  const hiNodes = new Set();
  if (prop.hiParts) group.traverse((o) => prop.hiParts.includes(o.name) && o.traverse((m) => m.isMesh && hiNodes.add(m)));
  group.traverse((m) => {
    if (!m.isMesh) return;
    const inHi = hiNodes.has(m);
    if (prop.style === 'ghost') {
      m.material = ghostMaterial(inHi);
      if (!inHi && prop.hiBelow != null) m.material.uniforms.uHiY.value = prop.hiBelow;
      m.castShadow = false;
      mats.push(m.material);
    } else if (inHi) {
      // solid: an emissive overlay on the highlighted parts, faded by `hi`
      const over = new THREE.Mesh(m.geometry, hiMaterial());
      over.renderOrder = 2;
      m.add(over);
      mats.push(over.material);
    }
  });
  group.userData.styleMats = mats;
}

function setStyle(group, o, rootY) {
  for (const m of group.userData.styleMats || []) {
    if (m.uniforms) {
      m.uniforms.uHi.value = o.hi ?? 0;
      m.uniforms.uRootY.value = rootY;
      m.uniforms.uOpacity.value = o.opacity ?? 1;
    } else m.opacity = (o.hi ?? 0) * 0.85;
  }
}

function glowSprite(color = 0xffe2a0) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.2, 'rgba(255,220,150,0.9)');
  g.addColorStop(1, 'rgba(255,140,40,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  return s;
}

function place(obj, st) {
  obj.visible = st.visible !== false;
  obj.position.set(...st.pos);
  obj.rotation.set(-(st.pitch || 0), Math.PI - (st.yaw || 0), st.roll || 0, 'YXZ');
  obj.scale.setScalar(st.scale ?? 1);
}

async function build() {
  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath(SIM.dracoPath);
  loader.setDRACOLoader(draco);
  const loadModel = async (url, fit) => {
    const gltf = await loader.loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    const box = new THREE.Box3();
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      const size = box.setFromObject(o).getSize(new THREE.Vector3());
      if (o.geometry.attributes.position.count <= 24 && Math.max(size.x, size.y, size.z) > 0.8) o.visible = false;
    });
    const feet = new THREE.Box3();
    gltf.scene.traverse((o) => o.isMesh && o.visible && feet.expandByObject(o));
    // fitHeight: models in odd units (cm, inches) are scaled to a real height in metres
    const k = fit ? fit / Math.max(1e-6, feet.max.y - feet.min.y) : 1;
    gltf.scene.scale.setScalar(k);
    gltf.scene.position.y = -feet.min.y * k;
    const g = new THREE.Group();
    g.add(gltf.scene);
    return g;
  };

  const shot = makeShot(SIM.shot, {});
  const objs = {};
  for (const p of SIM.shot.props || []) {
    let g;
    if (p.kind === 'rover' || p.kind === 'viking' || p.kind === 'model') g = await loadModel(SIM.models[p.model || p.kind], p.fitHeight);
    else if (p.kind === 'descentStage') g = makeDescentStage();
    else if (p.kind === 'polarLander') g = makePolarLander();
    else if (p.kind === 'bucket') g = makeBucket();
    else if (p.kind === 'cutter') g = makeCutter();
    else if (p.kind === 'well') {
      g = new THREE.Group();
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, p.depth ?? 4, 40, 1, true), new THREE.MeshStandardMaterial({ color: 0x777777 }));
      wall.position.y = -(p.depth ?? 4) / 2;
      g.add(wall);
    } else if (p.kind === 'water') {
      g = new THREE.Group();
      const w = new THREE.Mesh(new THREE.CircleGeometry(p.radius ?? 0.6, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a7fd4, emissive: 0x0e3a66, transparent: true, opacity: 0.75, roughness: 0.15, metalness: 0.1 }));
      g.add(w);
    } else if (p.kind === 'flash') {
      g = new THREE.Group();
      g.add(glowSprite(p.color ?? 0xffe2a0));
    } else if (p.kind === 'ring') {
      g = new THREE.Group();
      const r = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: p.color ?? LOOK.hi, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      r.position.y = 0.01;
      g.add(r);
    } else if (p.kind === 'box') {
      g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.BoxGeometry(...(p.size3 || [1, 1, 1])), new THREE.MeshStandardMaterial({ color: p.color ?? 0x888888 })));
    } else throw new Error('unknown xray prop kind ' + p.kind);
    if (p.style === 'ghost' || p.hiParts) stylize(g, p);
    scene.add(g);
    objs[p.id] = g;
  }
  const cordMeshes = (SIM.shot.cords || []).map((c) => {
    const n = c.n ?? 3;
    const segs = Array.from({ length: n * 2 }, () => rope(c.color ?? 0xe8e2d4, c.radius ?? 0.022));
    segs.forEach((r) => scene.add(r));
    return segs;
  });

  function renderAt(t) {
    const st = shot.at(Math.min(t, shot.duration - 1e-4));
    for (const p of SIM.shot.props || []) {
      const g = objs[p.id], o = st.objects[p.id];
      place(g, o);
      if (g.userData.plumes) setPlumes(g, o.throttle ?? 0, t);
      if (p.kind === 'polarLander') {
        setLegs(g, o.deploy ?? 1);
        g.userData.sensors.forEach((s) => (s.material.emissiveIntensity = 3 * (o.sensor ?? 0)));
      }
      if (p.kind === 'cutter') g.userData.blade.position.x = -0.06 + 0.12 * (o.blade ?? 0);
      if (p.kind === 'flash') {
        const k = o.size ?? 0;
        g.children[0].scale.setScalar(Math.max(1e-3, k));
        g.children[0].material.opacity = Math.min(1, k * 3);
      }
      if (p.kind === 'ring') {
        g.children[0].material.opacity = o.opacity ?? 0;
      }
      if (p.kind === 'water' || p.kind === 'well' || p.kind === 'box') g.traverse((m) => m.isMesh && m.material.transparent !== undefined && o.opacity != null && ((m.material.transparent = true), (m.material.opacity = o.opacity)));
      setStyle(g, o, o.pos[1]);
    }
    (st.cords || []).forEach((c, i) => {
      const segs = cordMeshes[i];
      const n = segs.length / 2;
      segs.forEach((r, j) => {
        r.visible = c.visible;
        if (!c.visible) return;
        const k = Math.floor(j / 2), half = j % 2;
        const a = (k / n) * Math.PI * 2;
        const off = [Math.cos(a) * c.spread, 0, Math.sin(a) * c.spread];
        const A = [c.from[0] + off[0] * 0.5, c.from[1], c.from[2] + off[2] * 0.5];
        const B = c.cut ? [c.to[0] + off[0] * 0.5, c.to[1], c.to[2] + off[2] * 0.5] : [c.to[0] + off[0], c.to[1], c.to[2] + off[2]];
        const M = [(A[0] + B[0]) / 2 + off[0] * c.sag, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2 + off[2] * c.sag];
        if (half === 0) setRope(r, A, M);
        else setRope(r, M, B);
      });
    });
    const c = st.camera;
    camera.position.set(...c.pos);
    camera.fov = c.fov;
    camera.updateProjectionMatrix();
    camera.up.set(0, 1, 0);
    camera.lookAt(...c.target);
    if (c.roll) camera.rotateZ(c.roll);
    renderer.render(scene, camera);
  }

  window.addEventListener('hf-seek', (e) => renderAt(e.detail.time));
  renderAt(window.__hfThreeTime || 0);
}

window.__hf = window.__hf || {};
window.__hf.buildReady = window.__hf.buildReady || {};
window.__hf.buildReady.sim = build();
