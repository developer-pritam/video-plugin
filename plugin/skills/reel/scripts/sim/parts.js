// Spacecraft parts shared by engine.js (terrain shots) and xray.js (blueprint stage).
// Simplified shapes at real sizes; every builder returns a THREE.Group whose origin is the
// part's attachment point, y up, facing -z (north) at yaw 0.
import * as THREE from 'three';

export const metal = (color, rough = 0.45, metalness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness });

// Vertical alpha ramp (bright at the nozzle, gone at the tip) for exhaust plumes.
let _grad = null;
function gradientTexture() {
  if (_grad) return _grad;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#000');
  g.addColorStop(0.75, '#555');
  g.addColorStop(1, '#fff');
  x.fillStyle = g;
  x.fillRect(0, 0, 4, 256);
  _grad = new THREE.CanvasTexture(c);
  return _grad;
}

export function plumeMaterial(color = 0xffd2a8) {
  return new THREE.MeshBasicMaterial({ color, alphaMap: gradientTexture(), transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
}

function enginePair(mats, plumes, plumeLen) {
  const pod = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.5), mats.gold);
  box.position.y = 0.08;
  pod.add(box);
  for (const dz of [-0.13, 0.13]) {
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.12, 0.34, 16, 1, true), mats.dark);
    bell.position.set(0, -0.17, dz);
    pod.add(bell);
    const throat = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 10), mats.steel);
    throat.position.set(0, 0.02, dz);
    pod.add(throat);
    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.16, plumeLen, 16, 1, true), plumeMaterial());
    plume.position.set(0, -0.34 - plumeLen / 2, dz);
    plume.rotation.x = Math.PI;
    pod.add(plume);
    plumes.push(plume);
  }
  return pod;
}

// Mars 2020 / MSL descent stage ("a jetpack with eight engines"): an X-shaped frame, three big
// propellant spheres + two pressurant spheres, four engine pods (two Mars landing engines each,
// canted outward), the bridle device underneath and the six-beam landing radar on one side.
// Origin = the bridle device (where the cords leave), ~0.3 m below the frame.
export function makeDescentStage() {
  const g = new THREE.Group();
  const mats = {
    gold: metal(0xc39a45, 0.32, 0.85),
    dark: metal(0x26272b, 0.55, 0.5),
    steel: metal(0x9ea3a8, 0.3, 0.9),
    white: metal(0xe9e6df, 0.35, 0.15),
    foil: metal(0xd8c58a, 0.25, 0.95),
  };
  const frameY = 0.45;
  // X frame
  for (const a of [0.42, -0.42]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.16, 0.2), mats.dark);
    beam.position.y = frameY;
    beam.rotation.y = a;
    g.add(beam);
  }
  // deck plate (gold blanket) and rim tubes
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.06, 6), mats.foil);
  deck.position.y = frameY + 0.12;
  deck.rotation.y = Math.PI / 6;
  g.add(deck);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.035, 8, 6), mats.steel);
  ring.rotation.x = Math.PI / 2;
  ring.rotation.z = Math.PI / 6;
  ring.position.y = frameY;
  g.add(ring);
  // propellant + pressurant spheres
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
    const tank = new THREE.Mesh(new THREE.SphereGeometry(0.4, 28, 18), mats.white);
    tank.position.set(Math.cos(a) * 0.62, frameY + 0.5, Math.sin(a) * 0.62);
    g.add(tank);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.025, 6, 28), mats.dark);
    band.position.copy(tank.position);
    band.rotation.x = Math.PI / 2;
    g.add(band);
  }
  for (const [x, z] of [[0.95, -0.55], [-0.95, -0.55]]) {
    const he = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 14), mats.steel);
    he.position.set(x, frameY + 0.3, z);
    g.add(he);
  }
  // engine pods at the ends of the X, canted outward
  g.userData.plumes = [];
  const R = 1.55;
  for (const a of [0.42, Math.PI - 0.42, Math.PI + 0.42, -0.42]) {
    const pod = enginePair(mats, g.userData.plumes, 2.4);
    pod.position.set(Math.cos(a) * R, frameY - 0.05, -Math.sin(a) * R);
    pod.rotation.y = a;
    // Flight value: the eight MLEs are canted ~25 deg off vertical specifically so the plumes
    // miss the rover (Sengupta et al., IEEE Aerospace 2009). Sign matters: the outward
    // component of the thrust direction is sin(theta), so a negative angle fires INTO the rover.
    pod.rotateZ(0.436); // 25 deg, canted away from the rover
    g.add(pod);
  }
  // bridle device (BUD) under the centre
  const bud = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.32, 20), mats.gold);
  bud.position.y = 0.16;
  g.add(bud);
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.44, 16), mats.steel);
  drum.rotation.z = Math.PI / 2;
  drum.position.y = 0.26;
  g.add(drum);
  // landing radar: a tilted plate with six small dishes
  const radar = new THREE.Group();
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 0.42), mats.dark);
  radar.add(plate);
  for (let i = 0; i < 6; i++) {
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.05, 0.06, 14), mats.white);
    d.position.set(-0.2 + (i % 3) * 0.2, -0.05, -0.1 + Math.floor(i / 3) * 0.2);
    radar.add(d);
  }
  radar.position.set(0, frameY - 0.12, 0.98);
  radar.rotation.x = 0.35;
  g.add(radar);
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  return g;
}

export function setPlumes(group, k, t, flicker = 0.06) {
  (group.userData.plumes || []).forEach((p, i) => {
    p.visible = k > 0.01;
    p.material.opacity = k * (0.3 + flicker * Math.sin(t * 37 + i * 1.7));
    p.scale.set(1, 0.55 + 0.45 * Math.min(1, k * 1.4), 1);
  });
}

export function rope(color = 0xcfc8bb, r = 0.03) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 6), new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
  m.castShadow = true;
  return m;
}

export function setRope(m, a, b) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const mid = va.clone().add(vb).multiplyScalar(0.5);
  const dir = vb.clone().sub(va);
  m.position.copy(mid);
  m.scale.set(1, Math.max(1e-3, dir.length()), 1);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
}

// Mars Polar Lander (1999): a ~1 m hexagonal deck on three legs with footpads, two solar wings,
// a dish, and clusters of descent thrusters underneath. userData.legs (pivot groups) swing from
// stowed (deploy 0) to landed (deploy 1); userData.sensors are the footpad touchdown sensors.
export function makePolarLander() {
  const g = new THREE.Group();
  const white = metal(0xe6e2da, 0.45, 0.2), gold = metal(0xc39a45, 0.32, 0.85), dark = metal(0x2a2b2f, 0.5, 0.5), blue = metal(0x1f3d7a, 0.3, 0.6);
  const deckY = 1.05;
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.28, 6), gold);
  deck.position.y = deckY;
  g.add(deck);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.58, 0.18, 6), white);
  top.position.y = deckY + 0.23;
  g.add(top);
  for (const s of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.03, 0.62), blue);
    wing.position.set(s * 1.1, deckY + 0.12, 0);
    g.add(wing);
  }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 8), dark);
  mast.position.set(0.2, deckY + 0.6, -0.2);
  g.add(mast);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 10, 0, Math.PI * 2, 0, 1.0), white);
  dish.position.set(0.2, deckY + 0.95, -0.2);
  dish.rotation.x = Math.PI;
  g.add(dish);
  g.userData.legs = [];
  g.userData.sensors = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const pivot = new THREE.Group();
    pivot.position.set(Math.cos(a) * 0.5, deckY - 0.1, -Math.sin(a) * 0.5);
    pivot.rotation.y = a;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.2, 10), white);
    leg.position.set(0.3, -0.55, 0);
    leg.rotation.z = 0.5;
    pivot.add(leg);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.06, 18), white);
    pad.position.set(0.58, -1.08, 0);
    pivot.add(pad);
    const sensor = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xff2a2a, emissiveIntensity: 0, roughness: 0.4 }));
    sensor.position.set(0.5, -0.92, 0);
    pivot.add(sensor);
    g.add(pivot);
    g.userData.legs.push(pivot);
    g.userData.sensors.push(sensor);
  }
  g.userData.plumes = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.07, 0.16, 12, 1, true), dark);
    bell.position.set(Math.cos(a) * 0.32, deckY - 0.22, -Math.sin(a) * 0.32);
    g.add(bell);
    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.6, 14, 1, true), plumeMaterial());
    plume.position.set(bell.position.x, deckY - 0.3 - 0.8, bell.position.z);
    plume.rotation.x = Math.PI;
    g.add(plume);
    g.userData.plumes.push(plume);
  }
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  return g;
}

// deploy 0 = legs folded up against the body, 1 = open
export function setLegs(group, deploy) {
  for (const p of group.userData.legs || []) p.rotation.z = 1.25 * (1 - deploy);
}

export function makeBucket() {
  const g = new THREE.Group();
  const wood = metal(0x8a6a44, 0.85, 0.05), band = metal(0x55585c, 0.5, 0.7);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.42, 24, 1, true), wood);
  body.material.side = THREE.DoubleSide;
  body.position.y = 0.21;
  g.add(body);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(0.22, 24), wood);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.01;
  g.add(floor);
  for (const y of [0.08, 0.36]) {
    const b = new THREE.Mesh(new THREE.TorusGeometry(0.27 - (0.36 - y) * 0.12, 0.012, 6, 32), band);
    b.rotation.x = Math.PI / 2;
    b.position.y = y;
    g.add(b);
  }
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.01, 6, 32, Math.PI), band);
  handle.position.y = 0.42;
  g.add(handle);
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  return g;
}

// Pyrotechnic cord cutter, cut in half to show the blade: a housing the cord runs through and a
// wedge blade that a charge drives across it. userData.blade slides along x from -0.06 to +0.06.
export function makeCutter() {
  const g = new THREE.Group();
  const steel = metal(0xa8adb3, 0.3, 0.9), dark = metal(0x2a2b2f, 0.5, 0.5), gold = metal(0xc39a45, 0.32, 0.85);
  // housing drawn see-through so the blade shows (it is a cutaway)
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.16), new THREE.MeshStandardMaterial({ color: 0xc39a45, roughness: 0.35, metalness: 0.7, transparent: true, opacity: 0.35, depthWrite: false }));
  g.add(housing);
  const charge = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 14), dark);
  charge.rotation.z = Math.PI / 2;
  charge.position.set(-0.16, 0, 0);
  g.add(charge);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.1, 0.12), new THREE.MeshStandardMaterial({ color: 0xe8eef5, emissive: 0x5a6a80, roughness: 0.2, metalness: 0.9 }));
  blade.position.x = -0.06;
  g.add(blade);
  g.userData.blade = blade;
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  return g;
}
