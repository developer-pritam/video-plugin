// A B-DNA double helix coming apart at the measured rate.
//
// Geometry is real B-DNA, because the usual science-graphic error is a left-handed helix with
// two evenly spaced backbones:
//   - RIGHT-handed (angle advances with rise, right-hand rule)
//   - 10.5 base pairs per turn  -> 34.29 deg of twist per bp
//   - 0.34 nm rise per bp, ~2.0 nm diameter
//   - the two backbones sit ~144 deg apart, NOT 180 — that asymmetry is what produces the wide
//     major groove and the narrow minor groove. Evenly spaced strands have no grooves at all.
//
// Decay is the measured one, not a guess: Allentoft et al., Proc. R. Soc. B (2012) give a
// per-nucleotide fragmentation rate of 5.50e-6 /yr, i.e. a 521-year half-life for a 242 bp
// fragment. Each backbone bond is given a break time drawn from the exponential distribution by
// inverse-CDF of a hashed uniform, so the whole thing is deterministic and seek-safe: there is no
// RNG state, and frame N looks the same however the renderer reaches it.
import * as THREE from 'three';

const CFG = window.SCENE || {};
const W = CFG.width || 1080;
const H = CFG.height || 1920;
const DUR = CFG.duration || 8;

const BP = CFG.bp || 26;                  // base pairs shown
const RISE = 0.34;                        // nm per bp
const TWIST = (2 * Math.PI) / 10.5;       // rad per bp -> 10.5 bp/turn
const RADIUS = 1.0;                       // nm, backbone helix radius
const STRAND_OFFSET = (144 * Math.PI) / 180;  // major/minor groove asymmetry
const K_RATE = 5.5e-6;                    // per nucleotide per year (Allentoft 2012)
const YEARS = CFG.years || 4000;          // years elapsed across the clip

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.setClearColor(0x06080e, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, W / H, 0.1, 200);

// deterministic hash -> uniform in (0,1]
function hash1(n) {
  let x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  x = x - Math.floor(x);
  return Math.min(Math.max(x, 1e-6), 1);
}
// exponential break time for bond index n at rate k
function breakYear(n) {
  return -Math.log(hash1(n)) / K_RATE;
}

// Right-handed about +y. The z component is NEGATED on purpose: with +sin(a) the curve has
// negative torsion, i.e. a left-handed helix — the commonest error in DNA graphics. Verified by
// computing the torsion ((p' x p'') . p''') / |p' x p''|^2, which must be positive.
function backbonePoint(strand, i) {
  const a = i * TWIST + (strand === 1 ? STRAND_OFFSET : 0);
  return new THREE.Vector3(
    RADIUS * Math.cos(a),
    (i - (BP - 1) / 2) * RISE,
    -RADIUS * Math.sin(a),
  );
}

const root = new THREE.Group();
scene.add(root);

const BACKBONE_COLOR = [0x5bc8ff, 0xff8f5b];
const bonds = [];   // { mesh, year }
const rungs = [];   // { mesh, leftBond, rightBond }

// backbone segments
for (let s = 0; s < 2; s++) {
  for (let i = 0; i < BP - 1; i++) {
    const p0 = backbonePoint(s, i);
    const p1 = backbonePoint(s, i + 1);
    const mid = p0.clone().add(p1).multiplyScalar(0.5);
    const len = p0.distanceTo(p1);
    const geo = new THREE.CylinderGeometry(0.115, 0.115, len * 1.04, 12);
    const mat = new THREE.MeshStandardMaterial({
      color: BACKBONE_COLOR[s], roughness: 0.35, metalness: 0.15,
      emissive: BACKBONE_COLOR[s], emissiveIntensity: 0.12,
      transparent: true, opacity: 1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(mid);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
    root.add(mesh);
    const idx = s * (BP - 1) + i;
    bonds.push({ mesh, year: breakYear(idx + 1), strand: s, i });
  }
}

// base-pair rungs
for (let i = 0; i < BP; i++) {
  const p0 = backbonePoint(0, i);
  const p1 = backbonePoint(1, i);
  const mid = p0.clone().add(p1).multiplyScalar(0.5);
  const len = p0.distanceTo(p1);
  const geo = new THREE.CylinderGeometry(0.075, 0.075, len, 10);
  const pair = i % 2 === 0;
  const mat = new THREE.MeshStandardMaterial({
    color: pair ? 0xdfe6f2 : 0x9fb0c8, roughness: 0.5, metalness: 0.05,
    transparent: true, opacity: 1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(mid);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
  root.add(mesh);
  rungs.push({ mesh, i });
}

scene.add(new THREE.AmbientLight(0xffffff, 0.5));
const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.position.set(3, 4, 5);
scene.add(key);
const fill = new THREE.DirectionalLight(0x6fa8ff, 0.5);
fill.position.set(-4, -1, 2);
scene.add(fill);

// Is the bp at index i still attached to anything? Used to fade orphaned rungs.
function strandBroken(s, i, years) {
  const left = i > 0 ? bonds[s * (BP - 1) + (i - 1)] : null;
  const right = i < BP - 1 ? bonds[s * (BP - 1) + i] : null;
  const lOut = !left || left.year < years;
  const rOut = !right || right.year < years;
  return lOut && rOut;
}

// Screen time -> elapsed years. Fragmentation is exponential, so a linear year ramp dissolves
// almost everything in the first tenth of the clip and then shows a static skeleton. 'even' maps
// time so the *surviving fraction* falls linearly, which is what reads on screen. The year value
// returned is still the true elapsed year, so any counter the composition draws stays honest.
function yearsAt(k) {
  // stops short of total erasure: a few fragments survive at the end, which avoids a dead black
  // frame and is also the truer picture — fragments persist, readable sequence does not
  if (CFG.timeMap === 'even') return -Math.log(1 - (CFG.dissolve ?? 0.965) * k) / K_RATE;
  return k * YEARS;
}

function renderAt(t) {
  const k = Math.min(Math.max(t / DUR, 0), 1);
  const years = yearsAt(k);

  for (const b of bonds) {
    const broken = b.year < years;
    // fade out over the last stretch before the break so it does not pop
    const fade = broken ? 0 : Math.min(1, (b.year - years) / Math.max(years * 0.08, 400) + 0.25);
    b.mesh.material.opacity = Math.min(1, Math.max(0, fade));
    b.mesh.visible = b.mesh.material.opacity > 0.02;
  }
  for (const r of rungs) {
    const orphan = strandBroken(0, r.i, years) && strandBroken(1, r.i, years);
    const half = strandBroken(0, r.i, years) || strandBroken(1, r.i, years);
    r.mesh.material.opacity = orphan ? 0 : (half ? 0.3 : 1);
    r.mesh.visible = r.mesh.material.opacity > 0.02;
  }

  root.rotation.y = (CFG.spin ?? 0.42) * t;
  const dist = (CFG.camStart ?? 21.5) + ((CFG.camEnd ?? 18.5) - (CFG.camStart ?? 21.5)) * k;
  camera.position.set(0, 0, dist);
  camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);
}

window.SCENE_RESULT = {
  halfLife242bp: Math.log(2) / (242 * K_RATE),   // ~521 years, as a self-check
  perNucleotideRate: K_RATE,
  yearsAtEnd: yearsAt(1),
};

window.addEventListener('hf-seek', (e) => renderAt(e.detail.time));
renderAt(window.__hfThreeTime || 0);

window.__hf = window.__hf || {};
window.__hf.buildReady = window.__hf.buildReady || {};
window.__hf.buildReady.scene = Promise.resolve(true);
