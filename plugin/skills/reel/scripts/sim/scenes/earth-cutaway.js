// Earth cut open, with a tunnel through the centre and a body falling down it.
//
// The fall is NOT keyframed. PREM (Dziewonski & Anderson 1981) gives the density profile; that is
// integrated to enclosed mass, then to g(r), then the trajectory is integrated with RK4 at load.
// The 38 min 11 s comes out of that integration, and the uniform-density comparison gives 42 min
// 12 s from the same code — which is the whole point of the video, so it must not be faked.
// Cross-checks at build: total mass 5.9732e24 kg (accepted 5.9722e24), surface g 9.8219 m/s^2.
// Klotz, "The Gravity Tunnel in a Non-Uniform Earth", Am. J. Phys. 83, 231 (2015).
import * as THREE from 'three';

const CFG = window.SCENE || {};
const W = CFG.width || 1080;
const H = CFG.height || 1920;
const DUR = CFG.duration || 8;
const MODE = CFG.mode || 'prem';            // 'prem' | 'uniform' | 'both'

const R_EARTH = 6371;                        // km, the scene's unit of length is 1000 km
const G = 6.67430e-11;

// ---- PREM density (kg/m^3) at radius r (m) ----
function rho(r) {
  const x = r / (R_EARTH * 1000);
  const km = r / 1000;
  let d;
  if (km < 1221.5) d = 13.0885 - 8.8381 * x * x;
  else if (km < 3480) d = 12.5815 - 1.2638 * x - 3.6426 * x * x - 5.5281 * x ** 3;
  else if (km < 5701) d = 7.9565 - 6.4761 * x + 5.5283 * x * x - 3.0807 * x ** 3;
  else if (km < 5771) d = 5.3197 - 1.4836 * x;
  else if (km < 5971) d = 11.2494 - 8.0298 * x;
  else if (km < 6151) d = 7.1089 - 3.8045 * x;
  else if (km < 6346.6) d = 2.6910 + 0.6924 * x;
  else if (km < 6356) d = 2.9;
  else if (km < 6368) d = 2.6;
  else d = 1.020;
  return d * 1000;
}

// ---- enclosed mass -> g(r) ----
const NM = 20000;
const Rm = R_EARTH * 1000;
const drm = Rm / NM;
const Menc = new Float64Array(NM + 1);
{
  const f = (rr) => 4 * Math.PI * rr * rr * rho(rr);
  for (let i = 1; i <= NM; i++) {
    const a = (i - 1) * drm, b = i * drm, m = (a + b) / 2;
    Menc[i] = Menc[i - 1] + (drm / 6) * (f(a) + 4 * f(m) + f(b));
  }
}
const M_TOTAL = Menc[NM];
function gPrem(r) {
  if (r <= 0) return 0;
  const i = Math.min(NM, Math.max(1, Math.round(r / drm)));
  return (G * Menc[i]) / (r * r);
}
const gUniform = (r) => (G * M_TOTAL * r) / (Rm * Rm * Rm);

// ---- integrate the fall, surface -> centre -> far side ----
function trajectory(gfn) {
  const dt = 0.05;
  const rs = [];
  let r = Rm, v = 0, t = 0;
  rs.push({ t: 0, r: Rm });
  while (r > 0 && t < 4000) {
    const k1r = v, k1v = -gfn(r);
    const k2r = v + 0.5 * dt * k1v, k2v = -gfn(Math.max(r + 0.5 * dt * k1r, 1));
    const k3r = v + 0.5 * dt * k2v, k3v = -gfn(Math.max(r + 0.5 * dt * k2r, 1));
    const k4r = v + dt * k3v, k4v = -gfn(Math.max(r + dt * k3r, 1));
    const rn = r + (dt / 6) * (k1r + 2 * k2r + 2 * k3r + k4r);
    const vn = v + (dt / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);
    if (rn <= 0) { t += (dt * r) / (r - rn); break; }
    r = rn; v = vn; t += dt;
    rs.push({ t, r });
  }
  return { half: t, samples: rs, vmax: Math.abs(v) };
}
const TRAJ = { prem: trajectory(gPrem), uniform: trajectory(gUniform) };

// signed position along the tunnel (in Earth radii, +1 surface -> -1 far side) at physical time ts
function depthAt(which, ts) {
  const tr = TRAJ[which];
  const full = tr.half * 2;
  const t = Math.min(Math.max(ts, 0), full);
  const down = t <= tr.half;
  const tt = down ? t : full - t;
  const s = tr.samples;
  let lo = 0, hi = s.length - 1;
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (s[mid].t <= tt) lo = mid; else hi = mid; }
  const a = s[lo], b = s[hi];
  const f = b.t > a.t ? (tt - a.t) / (b.t - a.t) : 0;
  const r = (a.r + (b.r - a.r) * f) / Rm;
  return down ? r : -r;
}

// ──────────────────────────── scene ────────────────────────────
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.localClippingEnabled = true;
renderer.setClearColor(0x05070c, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, W / H, 0.1, 100);

// density -> colour, shared by the cut face and the legend
function densityColor(d) {          // d in g/cm^3
  // gamma-spread so the mantle (3.3-5.6) does not collapse into one flat tone
  let t = Math.min(Math.max((d - 2.6) / (13.1 - 2.6), 0), 1);
  t = Math.pow(t, 0.72);
  const stops = [
    [0.00, new THREE.Color(0x33405c)],   // crust
    [0.26, new THREE.Color(0x6b4a5a)],   // upper mantle
    [0.50, new THREE.Color(0xa85a34)],   // lower mantle
    [0.74, new THREE.Color(0xe08a30)],   // outer core
    [1.00, new THREE.Color(0xffe2a1)],   // inner core
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [p0, c0] = stops[i], [p1, c1] = stops[i + 1];
    if (t <= p1) return c0.clone().lerp(c1, (t - p0) / (p1 - p0));
  }
  return stops[stops.length - 1][1].clone();
}

// --- the cut face: a disc whose colour follows PREM density ---
const RINGS = 320;
const faceGeo = new THREE.CircleGeometry(1, 256, 0, Math.PI * 2);
{
  // per-vertex colour by radius
  const pos = faceGeo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const rr = Math.hypot(pos.getX(i), pos.getY(i));
    const c = densityColor(rho(rr * Rm) / 1000);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  faceGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}
// a circle geometry only has a rim ring + centre, so build concentric bands for a real gradient
const bands = new THREE.Group();
for (let i = 0; i < RINGS; i++) {
  const r0 = (i / RINGS), r1 = ((i + 1) / RINGS);
  const d = rho(((r0 + r1) / 2) * Rm) / 1000;
  const g = new THREE.RingGeometry(r0, r1 + 0.002, 128);
  const m = new THREE.MeshBasicMaterial({ color: densityColor(d), side: THREE.DoubleSide });
  bands.add(new THREE.Mesh(g, m));
}
bands.position.z = 0.001;
scene.add(bands);

// --- boundary rings: inner core, outer core, mantle, surface ---
const BOUNDARIES = [1221.5, 3480, 5701, 6371];
for (const km of BOUNDARIES) {
  const rr = km / R_EARTH;
  const g = new THREE.RingGeometry(rr - 0.0035, rr + 0.0035, 256);
  const m = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.z = 0.004;
  scene.add(mesh);
}

// --- the back half of the globe, so the cut reads as a solid body ---
{
  const g = new THREE.SphereGeometry(1, 96, 64);
  const m = new THREE.MeshStandardMaterial({
    color: 0x1b2433, roughness: 0.92, metalness: 0.0,
    clippingPlanes: [new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)],
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, m);
  scene.add(mesh);
}

// --- the tunnel: a slot through the centre, drawn on the cut face ---
const TUNNEL_W = 0.018;
{
  const g = new THREE.PlaneGeometry(TUNNEL_W, 2);
  const m = new THREE.MeshBasicMaterial({ color: 0x05070c });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.z = 0.006;
  scene.add(mesh);
  const eg = new THREE.EdgesGeometry(g);
  const el = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
  el.position.z = 0.0065;
  scene.add(el);
}

// --- the faller(s) ---
function marker(color) {
  const g = new THREE.Group();
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.026, 32), new THREE.MeshBasicMaterial({ color }));
  dot.position.z = 0.01;
  g.add(dot);
  const halo = new THREE.Mesh(new THREE.RingGeometry(0.030, 0.044, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45 }));
  halo.position.z = 0.009;
  g.add(halo);
  return g;
}
const mPrem = marker(0xffffff);
scene.add(mPrem);
const mUni = marker(0x6fa8ff);
mUni.visible = MODE === 'both';
if (MODE === 'both') scene.add(mUni);

scene.add(new THREE.AmbientLight(0xffffff, 0.75));
const key = new THREE.DirectionalLight(0xffffff, 1.1);
key.position.set(2, 3, 4);
scene.add(key);

// ──────────────────────────── render ────────────────────────────
// screen time -> physical time. The whole fall is compressed into the clip.
const SPAN = CFG.physicalSpan || TRAJ.prem.half * 2;   // seconds of real fall shown
const START_HOLD = CFG.startHold ?? 0.6;               // beat at the surface before letting go

function easeInOut(x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }

function renderAt(t) {
  const k = Math.min(Math.max(t / DUR, 0), 1);
  // Portrait frame: the limiting dimension is width, so the globe needs ~7 units of standoff
  // at 34 deg to sit inside the frame with margin for type above and below.
  const dist = (CFG.camStart ?? 7.7) + ((CFG.camEnd ?? 6.9) - (CFG.camStart ?? 7.7)) * easeInOut(k);
  camera.position.set(0, 0, dist);
  camera.lookAt(0, 0, 0);

  const tp = Math.max(0, (t - START_HOLD) / Math.max(DUR - START_HOLD, 0.001)) * SPAN;
  mPrem.position.y = depthAt('prem', tp);
  if (MODE === 'both') mUni.position.y = depthAt('uniform', tp);

  renderer.render(scene, camera);
}

// expose the integrated numbers so the composition can label them without re-deriving
window.SCENE_RESULT = {
  premFullSeconds: TRAJ.prem.half * 2,
  uniformFullSeconds: TRAJ.uniform.half * 2,
  premPeakKms: TRAJ.prem.vmax / 1000,
  totalMass: M_TOTAL,
  surfaceG: (G * M_TOTAL) / (Rm * Rm),
};

window.addEventListener('hf-seek', (e) => renderAt(e.detail.time));
renderAt(window.__hfThreeTime || 0);

window.__hf = window.__hf || {};
window.__hf.buildReady = window.__hf.buildReady || {};
window.__hf.buildReady.scene = Promise.resolve(true);
