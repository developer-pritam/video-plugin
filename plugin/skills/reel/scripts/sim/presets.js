// Shot presets for sim.mjs: pure math, no THREE, so Node (telemetry sidecar) and the browser
// (render) compute the exact same state for any time t.
//
// World frame: x = east (m), y = up (m, relative to the site centre elevation), z = -north (m).
// A preset returns { duration, at(t) } where at(t) → state:
//   { camera: { pos, target, fov, roll }, objects: { name: { pos, yaw, pitch, roll, visible, scale, … } },
//     dust: [{ origin, strength, radius }], trail: { length } | null, telemetry: { … } }
// Rotations are radians; yaw 0 faces north (-z), positive yaw turns toward east.

export const G = { mars: 3.71, moon: 1.62, earth: 9.81 };

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => (t = clamp(t), t * t * (3 - 2 * t));
export const easeInOut = (t) => (t = clamp(t), t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// lon/lat → local metres around a site centre (same spherical approximation as terrain.py).
export function projector(center, radius) {
  const [lon0, lat0] = center;
  const k = (Math.PI / 180) * radius;
  const c = Math.cos((lat0 * Math.PI) / 180);
  return (lon, lat) => [(lon - lon0) * k * c, -(lat - lat0) * k];
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Catmull-Rom through keyframes [{ t, v:[x,y,z] }] (or numbers).
export function track(keys, t) {
  if (!keys.length) return null;
  if (t <= keys[0].t) return keys[0].v;
  const last = keys[keys.length - 1];
  if (t >= last.t) return last.v;
  let i = 0;
  while (keys[i + 1].t < t) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(keys.length - 1, i + 2)];
  const u = (t - k1.t) / (k2.t - k1.t);
  const e = keys[i].ease === 'linear' ? u : easeInOut(u);
  const cr = (p0, p1, p2, p3) =>
    0.5 * (2 * p1 + (-p0 + p2) * e + (2 * p0 - 5 * p1 + 4 * p2 - p3) * e * e + (-p0 + 3 * p1 - 3 * p2 + p3) * e * e * e);
  if (typeof k1.v === 'number') return cr(k0.v, k1.v, k2.v, k3.v);
  return k1.v.map((_, j) => cr(k0.v[j], k1.v[j], k2.v[j], k3.v[j]));
}

// Pitch/roll of a vehicle sitting on the ground at (x, z) facing yaw, from four contact points.
function ground_pose(ground, x, z, yaw, halfLen = 1.4, halfWid = 1.2) {
  const fx = Math.sin(yaw), fz = -Math.cos(yaw); // forward
  const rx = Math.cos(yaw), rz = Math.sin(yaw); // right
  const hF = ground(x + fx * halfLen, z + fz * halfLen), hB = ground(x - fx * halfLen, z - fz * halfLen);
  const hR = ground(x + rx * halfWid, z + rz * halfWid), hL = ground(x - rx * halfWid, z - rz * halfWid);
  return {
    y: (hF + hB + hR + hL) / 4,
    pitch: Math.atan2(hF - hB, 2 * halfLen),
    roll: Math.atan2(hL - hR, 2 * halfWid),
  };
}

// Camera that frames `target` from an offset, with optional keyframe overrides (shot.camera.keys).
function camera_from(shot, t, fallback) {
  const cam = shot.camera || {};
  const out = { fov: cam.fov ?? fallback.fov ?? 50, roll: 0, ...fallback };
  if (cam.keys?.length) {
    const pos = track(cam.keys.filter((k) => k.pos).map((k) => ({ t: k.t, v: k.pos, ease: k.ease })), t);
    const tgt = track(cam.keys.filter((k) => k.target).map((k) => ({ t: k.t, v: k.target, ease: k.ease })), t);
    const fov = track(cam.keys.filter((k) => k.fov != null).map((k) => ({ t: k.t, v: k.fov, ease: k.ease })), t);
    if (pos) out.pos = pos;
    if (tgt) out.target = tgt;
    if (fov != null) out.fov = fov;
  }
  return out;
}

// ───────────────────────── skycrane: last ~20 s of a Mars landing ─────────────────────────
// Real Mars 2020 numbers (landing press kit, MSL EDL paper): at 20 m the stage is sinking at
// 0.75 m/s and spools the rover down on 7.6 m nylon cords, keeps 0.75 m/s until it senses the
// rover's weight come off, then blades cut the cords (~0.5 s after touchdown in the EDL video) and
// the stage throttles up and flies off to crash a safe distance away. The cords stay on the stage.
//   options: speed (>1 compresses real time, <1 slow motion), from (real seconds to start at;
//   telemetry.clock = seconds since the sky crane started at 20 m), flyDir (deg), crash (bool)
function skycrane(shot, world) {
  const o = { startAlt: 45, approachV: 4, lowerAt: 20, bridle: 7.6, settleV: 0.75, hang: 2.2, flyDir: -40, speed: 1, from: 0, cutDelay: 0.5, crash: true, flyV: 40, ...shot.options };
  const site = world.landing; // [x, z]
  const g0 = world.ground(site[0], site[1]);
  const TA = (2 * (o.startAlt - o.lowerAt)) / (o.approachV + o.settleV);
  const TB = 6.0; // cord pay-out
  // rover alt = dsAlt - hang - L; touchdown when that hits 0
  const altAtB = o.lowerAt - o.settleV * TB;
  const tTouch = TA + TB + Math.max(0, altAtB - (o.hang + o.bridle)) / o.settleV;
  const tCut = tTouch + o.cutDelay;
  const yaw = ((o.roverYaw ?? 20) * Math.PI) / 180;
  const fly = ((o.flyDir ?? -40) * Math.PI) / 180;
  const pose = ground_pose(world.ground, site[0], site[1], yaw);
  const duration = shot.duration ?? (tCut + 8 - o.from) / o.speed;
  const atCut = o.lowerAt - o.settleV * (tCut - TA);

  // flyaway: throttle up and climb for 2 s, then pitch over and run out at flyV, engines off at
  // u = 9 s, then fall to the ground (crash) — pure kinematics, no claim beyond "a safe distance"
  const TE = 9;
  const v2 = 2.5 + 2.4 * 2;
  const alt2 = atCut + 2.5 * 2 + 1.2 * 4;
  const altE = alt2 + v2 * (TE - 2) - 0.5 * 1.0 * (TE - 2) ** 2;
  const vE = v2 - 1.0 * (TE - 2);
  const gM = G[world.body] ?? G.mars;
  const tFall = (vE + Math.sqrt(vE * vE + 2 * gM * altE)) / gM;
  const TI = TE + tFall; // impact, u
  function flight(u) {
    // [height above g0, horizontal distance]
    if (u <= 0) return [atCut, 0];
    const D = u < 2 ? 1.5 * u * u : 6 + 6 * (u - 2) + (o.flyV - 6) * smooth((u - 2) / 3) * (u - 2) * 0.5 + (u > 5 ? (o.flyV - 6) * 0.5 * (u - 5) : 0);
    let A;
    if (u < 2) A = atCut + 2.5 * u + 1.2 * u * u;
    else if (u < TE) A = alt2 + v2 * (u - 2) - 0.5 * 1.0 * (u - 2) ** 2;
    else A = Math.max(0, altE + vE * (u - TE) - 0.5 * gM * (u - TE) ** 2);
    return [A, D];
  }
  const [, DI] = flight(TI);
  const crashPt = [site[0] + Math.sin(fly) * DI, 0, site[1] - Math.cos(fly) * DI];
  crashPt[1] = world.ground(crashPt[0], crashPt[2]);

  function ds_alt(s) {
    if (s < TA) {
      const a = (o.settleV - o.approachV) / TA;
      return o.startAlt - (o.approachV * s + 0.5 * a * s * s);
    }
    if (s < tCut) return o.lowerAt - o.settleV * (s - TA);
    return flight(s - tCut)[0];
  }
  function ds_offset(s) {
    if (s < tCut) return [0, 0];
    const d = flight(s - tCut)[1];
    return [Math.sin(fly) * d, -Math.cos(fly) * d];
  }
  const dsPosAt = (s) => {
    const [ox, oz] = ds_offset(s);
    return [site[0] + ox, g0 + ds_alt(s), site[1] + oz];
  };

  return {
    duration,
    events: { touchdown: (tTouch - o.from) / o.speed, cut: (tCut - o.from) / o.speed, lowerStart: (TA - o.from) / o.speed, impact: o.crash ? (tCut + TI - o.from) / o.speed : null },
    clockAt: { touchdown: +(tTouch - TA).toFixed(2), cut: +(tCut - TA).toFixed(2) },
    at(t) {
      const s = o.from + t * o.speed;
      const u = s - tCut;
      const crashed = o.crash && u >= TI;
      const dAlt = ds_alt(s);
      const dsPos = dsPosAt(s);
      const L = s < TA ? 0 : s < TA + TB ? o.bridle * smooth((s - TA) / TB) : o.bridle;
      const roverAltRaw = dAlt - o.hang - L;
      const landed = s >= tTouch;
      const roverAlt = landed ? 0 : Math.max(0, roverAltRaw);
      const sway = landed ? 0 : 0.06 * Math.sin(s * 1.7) * smooth((s - TA) / 2);
      const roverPos = [site[0] + sway * L, (landed ? pose.y : g0) + roverAlt, site[1]];
      // flyaway attitude: nose over toward the flight direction
      const dsPitch = s >= tCut ? -0.55 * smooth(u / 1.5) + (u > TE ? -0.25 * smooth((u - TE) / 3) : 0) : 0.02 * Math.sin(s * 1.3);
      const throttle = s < tTouch ? 0.7 : s < tCut ? 0.45 : u < TE ? 1 : 0;
      const dustK = clamp((32 - Math.min(dAlt, 40)) / 24) * (s < tCut + 6 ? 1 : clamp(1 - (s - tCut - 6) / 4));
      const frameAlt = Math.max(10, Math.min(s < tCut ? dAlt : ds_alt(tCut), o.startAlt) + 3);
      const cam = camera_from(shot, t, skycrane_camera(shot, site, g0, dsPos, roverPos, t, frameAlt));
      const from = [dsPos[0], dsPos[1] - 0.3, dsPos[2]];
      // free cord ends after the cut: where the stage was ~0.35 s ago, one cord length below, trailing
      let ends = null;
      if (s >= tCut) {
        const lag = dsPosAt(Math.max(tCut, s - 0.35));
        ends = [0, 1, 2].map((i) => {
          const a = (i / 3) * Math.PI * 2;
          const e = [lag[0] + Math.cos(a) * 0.35, lag[1] - o.bridle * 0.92, lag[2] + Math.sin(a) * 0.35];
          const v = sub(e, from), l = len(v) || 1;
          return add(from, scale(v, o.bridle / l));
        });
      }
      const crashDust = o.crash && u >= TI ? [{ origin: crashPt, strength: clamp(1 - (u - TI) / 7) * 1.0, radius: 12 + 10 * clamp((u - TI) / 2.5), size: 8, alpha: 0.55, riseK: 0.55, spreadK: 0.7, seed: 11 }] : [];
      return {
        camera: cam,
        objects: {
          rover: { pos: roverPos, yaw, pitch: landed ? pose.pitch : 0, roll: landed ? pose.roll : 0, visible: true },
          descentStage: { pos: dsPos, yaw: yaw + (s >= tCut ? fly - yaw : 0) * smooth(u / 2), pitch: dsPitch, roll: 0, visible: !crashed, throttle },
          bridles: { visible: s >= TA - 0.01 && !crashed && (s < tCut || u < 12), from, to: [roverPos[0], roverPos[1] + 1.35, roverPos[2]], ends, cutAt: tCut },
        },
        dust: [...(dAlt < 40 && s < tCut + 10 ? [{ origin: [dsPos[0], g0, dsPos[2]], strength: dustK, radius: 3 + Math.min(dAlt, 25) * 0.22, seed: 7 }] : [{ origin: [site[0], g0, site[1]], strength: 0, radius: 1 }]), ...crashDust],
        anchors: {
          ds: [dsPos[0], dsPos[1] + 0.6, dsPos[2]],
          radar: toWorld({ pos: dsPos, yaw: yaw + (s >= tCut ? fly - yaw : 0) * smooth(u / 2), pitch: dsPitch }, [0, 0.33, 0.98]),
          pod: toWorld({ pos: dsPos, yaw: yaw + (s >= tCut ? fly - yaw : 0) * smooth(u / 2), pitch: dsPitch }, [1.415, 0.3, -0.632]),
          engines: [dsPos[0], dsPos[1] + 0.3, dsPos[2]],
          rover: [roverPos[0], roverPos[1] + 1.1, roverPos[2]],
          cords: mix3(from, [roverPos[0], roverPos[1] + 1.35, roverPos[2]], 0.5),
          wheel: [roverPos[0] + Math.cos(yaw) * 1.2, roverPos[1] + 0.3, roverPos[2] + Math.sin(yaw) * 1.2],
          ground: [site[0], g0, site[1]],
          crash: crashPt,
        },
        telemetry: {
          phase: s < TA ? 'powered approach' : s < tTouch ? 'sky crane' : s < tCut ? 'touchdown' : crashed ? 'impact' : 'flyaway',
          clock: +(s - TA).toFixed(3),
          rover_alt_m: +roverAlt.toFixed(2),
          descent_stage_alt_m: +dAlt.toFixed(1),
          speed_m_s: +(s < TA ? o.approachV + ((o.settleV - o.approachV) * s) / TA : landed ? 0 : o.settleV).toFixed(2),
        },
      };
    },
  };
}

function skycrane_camera(shot, site, g0, ds, rover, t, span) {
  // span = height that must stay in frame (stage altitude while it matters, then frozen at the cut)
  const mode = shot.camera?.mode || 'side';
  const mid = mix3(ds, rover, 0.5);
  // track: a fixed camera (camera.at, metres from the site) that keeps aiming between rover (aim 0) and stage (aim 1)
  if (mode === 'track') {
    const at = shot.camera.at || [-10, 2, 14];
    const aim = mix3(rover, ds, shot.camera.aim ?? 0.5);
    const off = shot.camera.aimOffset || [0, 0, 0];
    return { pos: [site[0] + at[0], g0 + at[1], site[1] + at[2]], target: [aim[0] + off[0], aim[1] + off[1], aim[2] + off[2]], fov: shot.camera.fov ?? 50 };
  }
  if (mode === 'below') return { pos: [site[0] + 9, g0 + 1.2, site[1] + 6], target: [mid[0], mid[1] + 2, mid[2]], fov: 62 };
  if (mode === 'orbit') {
    const r = shot.camera?.radius ?? span * 1.3;
    const a = ((shot.camera?.startAngle ?? 30) * Math.PI) / 180 + t * (shot.camera?.rate ?? 0.12);
    return { pos: [site[0] + Math.sin(a) * r, g0 + span * 0.3, site[1] - Math.cos(a) * r], target: [site[0], g0 + span * 0.42, site[1]], fov: 46 };
  }
  if (mode === 'hover') return { pos: [site[0] - span * 0.9, g0 + span * 1.1, site[1] + span * 0.7], target: [site[0], g0 + span * 0.25, site[1]], fov: 46 };
  // side: far enough that the stage and the ground both fit, low so the horizon shows; slow dolly
  // default: stand on the sun's side, 35° off, so the hardware is lit rather than silhouetted
  const a = ((shot.camera?.azimuth ?? (shot.sun?.azimuth ?? 250) - 35) * Math.PI) / 180 + t * 0.012;
  const d = span * 1.35;
  return { pos: [site[0] + Math.sin(a) * d, g0 + 1.6 + span * 0.18, site[1] - Math.cos(a) * d], target: [site[0], g0 + span * 0.46, site[1]], fov: 46 };
}

// ───────────────────────── chute: parachute descent + heat-shield drop ─────────────────────────
function chute(shot, world) {
  const o = { alt: 9000, vz: 95, vx: 28, heading: 60, heatshieldAt: 2.0, deployAt: null, inflate: 0.7, riser: 48, speed: 1, ...shot.options };
  const site = world.landing;
  const g0 = world.ground(site[0], site[1]);
  const hd = (o.heading * Math.PI) / 180;
  const dir = [Math.sin(hd), 0, -Math.cos(hd)];
  const duration = shot.duration ?? 10;
  const gAcc = G[world.body] ?? G.mars;

  return {
    duration,
    events: { heatshield: o.heatshieldAt / o.speed },
    at(t) {
      const s = t * o.speed;
      const alt = o.alt - o.vz * s;
      // capsule drifts along `heading` on a straight line that would reach the landing site at alt 0
      const drift = -(alt / o.vz) * o.vx;
      const cap = [site[0] + dir[0] * drift, g0 + alt, site[1] + dir[2] * drift];
      const swing = 0.07 * Math.sin(s * 0.9) + 0.03 * Math.sin(s * 2.3 + 1);
      const inflate = o.deployAt == null ? 1 : smooth((s - o.deployAt) / o.inflate);
      // canopy above the capsule, tilted back against the air-relative velocity
      const tilt = Math.atan2(o.vx, o.vz) + swing;
      const up = [-dir[0] * Math.sin(tilt), Math.cos(tilt), -dir[2] * Math.sin(tilt)];
      const canopy = add(cap, scale(up, o.riser * (0.35 + 0.65 * inflate)));
      const hsT = s - o.heatshieldAt;
      const hsDrop = hsT > 0 ? 0.5 * gAcc * 0.55 * hsT * hsT + 0.6 * hsT : 0;
      const lag = Math.max(0, hsT) * 0.6;
      const hs = [cap[0] - dir[0] * lag, cap[1] - 1.2 - hsDrop, cap[2] - dir[2] * lag];
      const camFallback = chute_camera(shot, cap, canopy, hs, dir, t);
      return {
        camera: camera_from(shot, t, camFallback),
        objects: {
          backshell: { pos: cap, yaw: hd, pitch: 0, roll: swing * 0.6, tiltDir: dir, tilt: tilt * 0.5, visible: true },
          heatshield: { pos: hs, yaw: hd + Math.max(0, hsT) * 0.3, pitch: hsT > 0 ? 0.22 * Math.sin(hsT * 1.5) : 0, roll: hsT > 0 ? 0.18 * Math.sin(hsT * 1.1 + 0.5) : swing * 0.6, visible: hs[1] > g0 + 2 },
          parachute: { pos: canopy, anchor: add(cap, [0, 1.6, 0]), up, inflate, visible: o.deployAt == null || s >= o.deployAt },
        },
        dust: [],
        telemetry: {
          phase: o.deployAt != null && s < o.deployAt ? 'supersonic' : hsT < 0 ? 'parachute' : 'heat shield away',
          altitude_m: Math.round(alt),
          speed_kmh: Math.round(Math.hypot(o.vz, o.vx) * 3.6),
        },
      };
    },
  };
}

function chute_camera(shot, cap, canopy, hs, dir, t) {
  const mode = shot.camera?.mode || 'side';
  const right = [-dir[2], 0, dir[0]];
  if (mode === 'downlook') return { pos: add(cap, [0, -1.6, 0]), target: add(cap, [dir[0] * 0.5, -100, dir[2] * 0.5]), fov: 64 };
  if (mode === 'up') return { pos: add(cap, add(scale(right, 6), [0, -14, 0])), target: mix3(cap, canopy, 0.6), fov: 60 };
  if (mode === 'wide') return { pos: add(cap, add(scale(right, 160), add(scale(dir, -60), [0, -40, 0]))), target: mix3(cap, canopy, 0.35), fov: 40 };
  // over: close and tilted down — the crater floor fills the frame, capsule at the top edge
  if (mode === 'over') return { pos: add(cap, add(scale(right, 75 - t * 1.5), add(scale(dir, -20), [0, 12, 0]))), target: add(cap, [0, -38, 0]), fov: 56 };
  // side: canopy, lines and capsule all in frame, the ground spread out below the horizon
  return { pos: add(cap, add(scale(right, 135 - t * 2), add(scale(dir, -30), [0, -6, 0]))), target: add(cap, [0, 12, 0]), fov: 52 };
}

// ───────────────────────── drive: rover along its real traverse ─────────────────────────
// world.path = [{ x, z, sol, d }] (d = odometry metres from the start of the mission).
function drive(shot, world) {
  const o = { camera: 'chase', ease: true, ...shot.options };
  const path = world.path;
  if (!path || path.length < 2) throw new Error('drive needs a traverse path (shot.options.sols)');
  const d0 = path[0].d, d1 = path[path.length - 1].d;
  const duration = shot.duration ?? 10;
  const lookAhead = o.lookAhead ?? Math.max(1.5, (d1 - d0) / 400);

  function at_d(d) {
    d = clamp(d, d0, d1);
    let lo = 0, hi = path.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (path[m].d <= d) lo = m;
      else hi = m;
    }
    const a = path[lo], b = path[hi];
    const u = b.d > a.d ? (d - a.d) / (b.d - a.d) : 0;
    return { x: lerp(a.x, b.x, u), z: lerp(a.z, b.z, u), sol: u < 0.5 ? a.sol : b.sol, i: lo + u };
  }
  function heading(d, w) {
    const a = at_d(d - w), b = at_d(d + w);
    return Math.atan2(b.x - a.x, -(b.z - a.z));
  }

  return {
    duration,
    at(t) {
      const u = o.ease ? easeInOut(t / duration) : clamp(t / duration);
      const d = lerp(d0, d1, u);
      const p = at_d(d);
      const yaw = heading(d, lookAhead);
      const pose = ground_pose(world.ground, p.x, p.z, yaw);
      const rover = [p.x, pose.y, p.z];
      const camFallback = drive_camera(shot, o, world, rover, yaw, d, t, duration, heading, d0, d1);
      const cam = camera_from(shot, t, camFallback);
      const camAlt = cam.pos[1] - pose.y;
      return {
        camera: cam,
        objects: {
          rover: { pos: rover, yaw, pitch: pose.pitch, roll: pose.roll, visible: true },
          marker: { pos: [rover[0], rover[1] + 2, rover[2]], visible: camAlt > (o.markerAbove ?? 220) },
        },
        trail: o.trail === false ? null : { d },
        dust: [],
        telemetry: { sol: p.sol, odometry_km: +(d / 1000).toFixed(3), shot_m: Math.round(d - d0) },
      };
    },
  };
}

function drive_camera(shot, o, world, rover, yaw, d, t, duration, heading, d0, d1) {
  const mode = shot.camera?.mode || o.camera || 'chase';
  const fwd = (y) => [Math.sin(y), 0, -Math.cos(y)];
  if (mode === 'chase') {
    const ys = heading(d, shot.camera?.smooth ?? 6); // smoothed heading so the camera doesn't jitter
    const f = fwd(ys);
    const dist = shot.camera?.distance ?? 8, h = shot.camera?.height ?? 3;
    const pos = [rover[0] - f[0] * dist + f[2] * 2, rover[1] + h, rover[2] - f[2] * dist - f[0] * 2];
    pos[1] = Math.max(pos[1], world.ground(pos[0], pos[2]) + 1.2);
    return { pos, target: [rover[0] + f[0] * 3, rover[1] + 1.0, rover[2] + f[2] * 3], fov: 48 };
  }
  if (mode === 'orbit') {
    const r = shot.camera?.radius ?? 9;
    const a = yaw + Math.PI * 0.75 + t * (shot.camera?.rate ?? 0.18);
    const pos = [rover[0] + Math.sin(a) * r, rover[1] + (shot.camera?.height ?? 2.6), rover[2] - Math.cos(a) * r];
    pos[1] = Math.max(pos[1], world.ground(pos[0], pos[2]) + 1.0);
    return { pos, target: [rover[0], rover[1] + 1.0, rover[2]], fov: 46 };
  }
  // top / pullback: high oblique that follows the rover; height ramps between [from, to]
  // frame the path's footprint (a rover can drive 9 km inside a 2 km box)
  const xs = world.path.map((p) => p.x), zs = world.path.map((p) => p.z);
  const span = Math.max(50, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
  const [hFrom, hTo] = shot.camera?.heights ?? (mode === 'pullback' ? [25, span * 1.1] : [span * 0.6, span * 0.6]);
  const h = Math.exp(lerp(Math.log(hFrom), Math.log(hTo), easeInOut(t / duration)));
  const tilt = ((shot.camera?.tilt ?? 35) * Math.PI) / 180; // 0 = straight down
  const az = ((shot.camera?.azimuth ?? 200) * Math.PI) / 180;
  const back = h * Math.tan(tilt);
  return { pos: [rover[0] + Math.sin(az) * back, rover[1] + h, rover[2] - Math.cos(az) * back], target: rover, fov: 45 };
}

// ───────────────────────── heli: a rotorcraft on a keyframed path ─────────────────────────
// options.path: [{ t, x, z, alt, yaw?, pitch?, roll? }] (metres from the shot origin, alt above ground, degrees)
// options.wobble: { from, to, amp, freq } (deg, Hz): the Flight 6 oscillation
// options.rotor: [{ t, k }] spin factor keys (0 = stopped, 1 = flying); default 1
// options.crash: { t, dir } blades snap at t: one blade flies off along dir (deg), rotors spin down
// options.broken: true → blades already broken (aftermath shots); options.rover: { x, z, yaw }
function heli(shot, world) {
  const o = { wobble: null, rotor: [{ t: 0, k: 1 }], crash: null, broken: false, ...shot.options };
  const path = o.path || [{ t: 0, x: 0, z: 0, alt: 0 }];
  const duration = shot.duration ?? path[path.length - 1].t;
  const deg = Math.PI / 180;
  const key = (name, t, d = 0) => {
    const ks = path.filter((k) => k[name] != null).map((k) => ({ t: k.t, v: k[name], ease: k.ease }));
    return ks.length ? track(ks, t) : d;
  };
  const rotorK = (t) => {
    let k = track(o.rotor.map((r) => ({ t: r.t, v: r.k, ease: 'linear' })), t);
    if (o.crash && t > o.crash.t) k *= Math.max(0, 1 - (t - o.crash.t) / 1.2);
    return k;
  };
  // rotor angle = integral of the spin rate (visual rate, not 2,400 rpm: that would strobe at 30 fps)
  const angleAt = (t) => {
    let a = 0;
    for (let u = 0; u < t; u += 1 / 120) a += rotorK(u) * (2 * Math.PI * 5.3) / 120;
    return a;
  };
  const gAcc = G[world.body] ?? G.mars;
  return {
    duration,
    events: o.crash ? { crash: o.crash.t } : {},
    at(t) {
      const x = key('x', t), z = key('z', t), alt = Math.max(0, key('alt', t));
      const gy = world.ground(x, z);
      let pitch = key('pitch', t) * deg, roll = key('roll', t) * deg;
      const yaw = key('yaw', t) * deg;
      if (o.wobble && t > o.wobble.from && t < o.wobble.to) {
        const env = smooth((t - o.wobble.from) / 1.0) * smooth((o.wobble.to - t) / 0.8);
        const w = 2 * Math.PI * o.wobble.freq * (t - o.wobble.from);
        pitch += o.wobble.amp * deg * env * Math.sin(w);
        roll += o.wobble.amp * 0.8 * deg * env * Math.sin(w * 1.27 + 1.1);
      }
      const pos = [x, gy + alt, z];
      const k = rotorK(t);
      const objects = {
        heli: { pos, yaw, pitch, roll, visible: true, rotor: angleAt(t), broken: o.broken || (o.crash && t >= o.crash.t) },
      };
      if (o.rover) {
        const rp = ground_pose(world.ground, o.rover.x, o.rover.z, (o.rover.yaw || 0) * deg);
        objects.rover = { pos: [o.rover.x, rp.y, o.rover.z], yaw: (o.rover.yaw || 0) * deg, pitch: rp.pitch, roll: rp.roll, visible: true };
      }
      if (o.crash) {
        const c = o.crash, dt = t - c.t;
        const cx = key('x', c.t), cz = key('z', c.t), cy = world.ground(cx, cz) + Math.max(0, key('alt', c.t)) + 0.4;
        const dir = ((c.dir ?? 60) * Math.PI) / 180;
        let p = [cx, cy, cz], spin = 0, vis = dt >= 0;
        if (dt > 0) {
          const vx = Math.sin(dir) * 5, vz = -Math.cos(dir) * 5, vy = 2.5;
          // fly until it hits the ground, then lie there
          let tt = dt, land = null;
          for (let u = 0; u <= dt; u += 1 / 60) {
            const yy = cy + vy * u - 0.5 * gAcc * u * u;
            if (yy <= world.ground(cx + vx * u, cz + vz * u) + 0.02 && u > 0.05) { land = u; break; }
          }
          if (land != null) tt = land;
          p = [cx + vx * tt, cy + vy * tt - 0.5 * gAcc * tt * tt, cz + vz * tt];
          if (land != null) p[1] = world.ground(p[0], p[2]) + 0.02;
          spin = tt * 14;
        }
        objects.debris = { pos: p, spin, visible: vis };
      }
      const dustK = clamp((3.5 - alt) / 3) * k * k;
      const cam = camera_from(shot, t, heli_camera(shot, world, pos, yaw, t, duration, key));
      const vx = key('x', t + 0.05) - key('x', t - 0.05), vz = key('z', t + 0.05) - key('z', t - 0.05);
      return {
        camera: cam,
        objects,
        dust: dustK > 0.02 ? [{ origin: [x, gy, z], strength: dustK * 0.55, radius: 1.3, size: 0.55 }] : [],
        telemetry: { altitude_m: +alt.toFixed(2), speed_m_s: +(Math.hypot(vx, vz) * 10).toFixed(2), rotor: +k.toFixed(2) },
      };
    },
  };
}

function heli_camera(shot, world, pos, yaw, t, duration, key) {
  const c = shot.camera || {};
  const mode = c.mode || 'orbit';
  const look = [pos[0], pos[1] + (c.lookUp ?? 0.25), pos[2]];
  if (mode === 'orbit') {
    const r = c.radius ?? 4, a = ((c.startAngle ?? 200) * Math.PI) / 180 + t * (c.rate ?? 0.15);
    const p = [pos[0] + Math.sin(a) * r, 0, pos[2] - Math.cos(a) * r];
    p[1] = Math.max(world.ground(p[0], p[2]) + 0.3, pos[1] + (c.height ?? 0.6));
    return { pos: p, target: look, fov: c.fov ?? 40 };
  }
  if (mode === 'chase') {
    // behind the direction of travel (smoothed over ±1.5 s), slightly to the side
    const dx = key('x', t + 1.5) - key('x', t - 1.5), dz = key('z', t + 1.5) - key('z', t - 1.5);
    const h = Math.hypot(dx, dz) > 0.3 ? Math.atan2(dx, -dz) : yaw;
    const d = c.distance ?? 7, side = c.side ?? 2.5;
    const p = [pos[0] - Math.sin(h) * d + Math.cos(h) * side, 0, pos[2] + Math.cos(h) * d + Math.sin(h) * side];
    p[1] = Math.max(world.ground(p[0], p[2]) + 0.4, pos[1] + (c.height ?? 1.5));
    return { pos: p, target: look, fov: c.fov ?? 45 };
  }
  // fixed: a tripod at c.at = [x, heightAboveGround, z] that pans to follow
  const at = c.at || [6, 1.2, 6];
  return { pos: [at[0], world.ground(at[0], at[2]) + at[1], at[2]], target: look, fov: c.fov ?? 40 };
}

// ───────────────────────── flyover: free camera keyframes ─────────────────────────
function flyover(shot) {
  if (!shot.camera?.keys?.length) throw new Error('flyover needs camera.keys [{ t, pos, target, fov }]');
  const duration = shot.duration ?? shot.camera.keys[shot.camera.keys.length - 1].t;
  return {
    duration,
    at(t) {
      return { camera: camera_from(shot, t, { pos: [0, 1000, 0], target: [0, 0, 0], fov: 50 }), objects: {}, dust: [], telemetry: {} };
    },
  };
}

// ───────────────────────── xray: blueprint stage with keyframed props ─────────────────────────
// No terrain: a dark studio floor with a grid (xray.js). Everything is keyframed in shot JSON:
//   props:  [{ id, kind: 'rover'|'viking'|'descentStage'|'polarLander'|'bucket'|'cutter'|'well'|'water'|'flash'|'ring'|'box',
//              style: 'solid'|'ghost', keys: [{ t, pos:[x,y,z], yaw, pitch, roll (deg), scale }],
//              throttle|hi|deploy|sensor|blade|opacity|size: [{ t, v, step? }], hiParts: [node names], hiBelow: y (m) }]
//   cords:  [{ from: [propId, [x,y,z]], to: [propId, [x,y,z]], n: 3, spread: 0.45, cut: t, sag: [{ t, v }] }]
//   anchors: { name: [propId, [x,y,z]] }  → telemetry.anchors (screen px) for overlay callouts
//   clock:  [{ t, v }] → telemetry.clock;  camera.keys as elsewhere
const deg = (d) => (d * Math.PI) / 180;
function curve(keys, t, dflt) {
  if (!keys?.length) return dflt;
  const ks = [...keys].sort((a, b) => a.t - b.t);
  if (t <= ks[0].t) return ks[0].v;
  for (let i = 0; i < ks.length - 1; i++) {
    const a = ks[i], b = ks[i + 1];
    if (t >= a.t && t < b.t) {
      if (b.step || a.hold) return a.v;
      const u = (t - a.t) / (b.t - a.t);
      const e = a.ease === 'linear' ? u : a.ease === 'in' ? u * u : a.ease === 'out' ? 1 - (1 - u) * (1 - u) : easeInOut(u);
      return Array.isArray(a.v) ? a.v.map((v, j) => lerp(v, b.v[j], e)) : lerp(a.v, b.v, e);
    }
  }
  return ks[ks.length - 1].v;
}
// world = pos + Ry(pi - yaw) Rx(-pitch) Rz(roll) (local * scale)   (matches place() in the renderers)
export function toWorld(o, local) {
  let [x, y, z] = local.map((v) => v * (o.scale ?? 1));
  const r = o.roll || 0, p = -(o.pitch || 0), w = Math.PI - (o.yaw || 0);
  [x, y] = [Math.cos(r) * x - Math.sin(r) * y, Math.sin(r) * x + Math.cos(r) * y];
  [y, z] = [Math.cos(p) * y - Math.sin(p) * z, Math.sin(p) * y + Math.cos(p) * z];
  [x, z] = [Math.cos(w) * x + Math.sin(w) * z, -Math.sin(w) * x + Math.cos(w) * z];
  return [o.pos[0] + x, o.pos[1] + y, o.pos[2] + z];
}
function xray(shot) {
  const duration = shot.duration ?? 5;
  const props = shot.props || [];
  const pick = (keys, f) => (keys || []).filter((k) => k[f] != null).map((k) => ({ t: k.t, v: k[f], ease: k.ease, step: k.step }));
  return {
    duration,
    at(t) {
      const objects = {};
      for (const p of props) {
        const o = {
          kind: p.kind,
          pos: curve(pick(p.keys, 'pos'), t, [0, 0, 0]),
          yaw: deg(curve(pick(p.keys, 'yaw'), t, 0)),
          pitch: deg(curve(pick(p.keys, 'pitch'), t, 0)),
          roll: deg(curve(pick(p.keys, 'roll'), t, 0)),
          scale: curve(pick(p.keys, 'scale'), t, 1),
          visible: curve(p.visible, t, 1) > 0.5,
        };
        for (const f of ['throttle', 'hi', 'deploy', 'sensor', 'blade', 'opacity', 'size']) if (p[f]) o[f] = curve(p[f], t, 0);
        objects[p.id] = o;
      }
      const at = ([id, local]) => (objects[id] ? toWorld(objects[id], local) : local);
      const cords = (shot.cords || []).map((c) => {
        const from = at(c.from), to = at(c.to);
        const cut = c.cut != null && t >= c.cut;
        const L = c.length ?? len(sub(to, from));
        return { from, to: cut ? [from[0], from[1] - L * 0.98, from[2]] : to, n: c.n ?? 3, spread: c.spread ?? 0.45, sag: curve(c.sag, t, 0), visible: curve(c.visible, t, 1) > 0.5, cut };
      });
      const anchors = Object.fromEntries(Object.entries(shot.anchors || {}).map(([k, v]) => [k, at(v)]));
      return {
        camera: camera_from(shot, t, { pos: [6, 3, 9], target: [0, 1.2, 0], fov: 38 }),
        objects,
        cords,
        anchors,
        dust: [],
        telemetry: { clock: shot.clock ? +curve(shot.clock, t, 0).toFixed(3) : null },
      };
    },
  };
}

export const PRESETS = { skycrane, chute, drive, flyover, heli, xray };

export function makeShot(shot, world) {
  const fn = PRESETS[shot.preset];
  if (!fn) throw new Error(`unknown preset "${shot.preset}" (have: ${Object.keys(PRESETS).join(', ')})`);
  return fn(shot, world);
}

// Bilinear ground height from terrain patches (finest patch that contains the point wins).
export function groundFrom(patches) {
  const sorted = [...patches].sort((a, b) => a.meta.sizeM[0] - b.meta.sizeM[0]);
  return (x, z) => {
    for (const p of sorted) {
      const [w, h] = p.meta.sizeM;
      const lx = x - p.offset[0], lz = z - p.offset[1];
      if (Math.abs(lx) > w / 2 || Math.abs(lz) > h / 2) continue;
      const [nx, ny] = p.meta.grid;
      const gx = ((lx + w / 2) / w) * (nx - 1), gy = ((lz + h / 2) / h) * (ny - 1);
      const x0 = Math.floor(gx), y0 = Math.floor(gy), x1 = Math.min(nx - 1, x0 + 1), y1 = Math.min(ny - 1, y0 + 1);
      const fx = gx - x0, fy = gy - y0, H = p.heights;
      const v = (i, j) => H[j * nx + i] + p.lift;
      return lerp(lerp(v(x0, y0), v(x1, y0), fx), lerp(v(x0, y1), v(x1, y1), fx), fy);
    }
    return 0;
  };
}

// Project world points to screen pixels for a camera state (for overlay pins in the reel).
export function projectToScreen(cam, pt, W, H) {
  const f = sub(cam.target, cam.pos);
  const fl = len(f);
  const fwd = scale(f, 1 / fl);
  let right = [-fwd[2], 0, fwd[0]]; // fwd × world-up
  const rl = Math.hypot(right[0], right[2]) || 1;
  right = [right[0] / rl, 0, right[2] / rl];
  const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
  const rel = sub(pt, cam.pos);
  const zc = rel[0] * fwd[0] + rel[1] * fwd[1] + rel[2] * fwd[2];
  if (zc <= 0.1) return null;
  const xc = rel[0] * right[0] + rel[1] * right[1] + rel[2] * right[2];
  const yc = rel[0] * up[0] + rel[1] * up[1] + rel[2] * up[2];
  const fy = 1 / Math.tan(((cam.fov * Math.PI) / 180) / 2);
  const ndcX = (xc * fy) / (W / H) / zc, ndcY = (yc * fy) / zc;
  return { x: Math.round(((ndcX + 1) / 2) * W), y: Math.round(((1 - ndcY) / 2) * H), depth: +zc.toFixed(1), onScreen: Math.abs(ndcX) <= 1 && Math.abs(ndcY) <= 1 };
}
