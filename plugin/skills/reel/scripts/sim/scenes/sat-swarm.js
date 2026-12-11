// A satellite constellation around a real Earth: every dot is a real satellite at its real orbit.
//
// Positions are not animated by hand. Each satellite is [inc°, raan°, u°, n rev/day] at a common
// epoch (see the Starlink run's build/prep-orbits.py: CelesTrak GP elements, propagated to one
// epoch with mean motion + J2 nodal drift). Here every dot moves on its circular orbit at its own
// mean motion; the Earth turns at the sidereal rate from the real GMST, and the day side faces the
// real Sun. Dots in Earth's shadow are dimmed (cylindrical shadow). Time can be sped up
// (timeScale) — that is the only liberty, and it is the same for every object in the frame.
//
// One "focus" satellite can be picked (nearest to a lat/lon at t=0) and drawn larger in its own
// colour with a trail; optionally it de-orbits: its altitude eases from its orbit down to 0 between
// deorbit.t0 and deorbit.t1 (time-compressed, illustrative), glowing below ~120 km and flaring out.
//
// config (window.SCENE):
//   assets: { elements, day, night }        elements json + equirect day / night-lights maps
//   timeScale (sim s per video s, default 60), tOffset (sim s at video 0)
//   cam: [{ t, lat, lon, dist, fov?, shiftY? }]   inertial camera: direction from Earth's centre
//         (lat/lon in the Earth-fixed frame at sim t=0), distance in Earth radii, vertical fov,
//         shiftY = fraction of the frame height to move Earth down (+) in the picture
//   follow: { t0, t1, back, up, fov }       optional: ride behind the focus satellite (km)
//   focus: { lat, lon, color, size, trail (deg of orbit), deorbit: { t0, t1 }, thrust: [t0, t1] }
//   dot: { size, color }, dimShadow (0..1), stars (count)
import * as THREE from 'three';

const CFG = window.SCENE || {};
const W = CFG.width || 1080;
const H = CFG.height || 1920;
const RE_KM = 6378.137;
const MU = 398600.4418;
const TS = CFG.timeScale ?? 60;
const T_OFF = CFG.tOffset ?? 0;
const DOT = { size: 3.4, color: '#d6f0ff', ...(CFG.dot || {}) };
const DIM = CFG.dimShadow ?? 0.32;
const D2R = Math.PI / 180;

// seeded RNG (mulberry32) — no Math.random in a seek-rendered scene
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const smooth = (u) => u * u * (3 - 2 * u);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

// ECI (z = north) → three (y up): x→x, z→y, y→−z. Earth texture: Greenwich at +X, east toward −Z.
const eci2three = (x, y, z, out) => out.set(x, z, -y);

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.setClearColor(0x000000, 1);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, W / H, 0.001, 200);

const ready = (async () => {
  const A = CFG.assets || {};
  const data = await (await fetch(A.elements)).json();
  const loader = new THREE.TextureLoader();
  const load = (u) => new Promise((res, rej) => loader.load(u, res, undefined, rej));
  const [dayTex, nightTex] = await Promise.all([load(A.day), load(A.night)]);
  for (const t of [dayTex, nightTex]) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; }
  build(data, dayTex, nightTex);
})();

let S = null;   // built state

function build(data, dayTex, nightTex) {
  const sunEci = new THREE.Vector3(...data.sunEci);
  const sun = eci2three(sunEci.x, sunEci.y, sunEci.z, new THREE.Vector3()).normalize();
  const gmst0 = data.gmstDeg * D2R;

  // stars
  const R = rng(7);
  const NS = CFG.stars ?? 2600;
  const sp = new Float32Array(NS * 3), sb = new Float32Array(NS);
  for (let i = 0; i < NS; i++) {
    const u = R() * 2 - 1, th = R() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    sp.set([90 * s * Math.cos(th), 90 * u, 90 * s * Math.sin(th)], i * 3);
    sb[i] = Math.pow(R(), 3.2);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  sg.setAttribute('b', new THREE.BufferAttribute(sb, 1));
  scene.add(new THREE.Points(sg, new THREE.ShaderMaterial({
    vertexShader: `attribute float b; varying float vb; void main(){ vb=b; gl_PointSize = 1.2 + 2.2*b; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `varying float vb; void main(){ vec2 c=gl_PointCoord-0.5; float a=smoothstep(0.5,0.0,length(c)); gl_FragColor=vec4(vec3(0.75,0.82,1.0)*(0.25+0.75*vb), a*(0.35+0.65*vb)); }`,
    transparent: true, depthWrite: false,
  })));

  // Earth
  const earthMat = new THREE.ShaderMaterial({
    uniforms: { dayTex: { value: dayTex }, nightTex: { value: nightTex }, sunDir: { value: sun } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform sampler2D dayTex; uniform sampler2D nightTex; uniform vec3 sunDir; varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 n=normalize(vN); float d=dot(n,sunDir);
        vec3 day=texture2D(dayTex,vUv).rgb; vec3 night=texture2D(nightTex,vUv).rgb;
        float lit=smoothstep(-0.10,0.22,d);
        vec3 dcol=day*(0.14+0.95*max(d,0.0));
        vec3 ncol=pow(night,vec3(1.6))*vec3(1.25,0.95,0.62)*1.6 + day*0.025;
        vec3 col=mix(ncol,dcol,lit);
        vec3 v=normalize(cameraPosition-vW); float rim=pow(1.0-max(dot(n,v),0.0),2.6);
        col+=vec3(0.28,0.55,1.0)*rim*(0.12+0.85*smoothstep(-0.35,0.45,d));
        gl_FragColor=vec4(col,1.0);
        #include <colorspace_fragment>
      }`,
  });
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 120), earthMat);
  scene.add(earth);
  // atmosphere halo
  const halo = new THREE.Mesh(new THREE.SphereGeometry(1.028, 96, 64), new THREE.ShaderMaterial({
    uniforms: { sunDir: { value: sun } },
    vertexShader: `varying vec3 vN; varying vec3 vW; void main(){ vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform vec3 sunDir; varying vec3 vN; varying vec3 vW; void main(){ vec3 v=normalize(cameraPosition-vW); float f=pow(1.0-abs(dot(normalize(vN),v)),5.0); float d=dot(normalize(vN),sunDir); gl_FragColor=vec4(vec3(0.35,0.62,1.0)*f*(0.15+0.9*smoothstep(-0.4,0.5,d)), f); }`,
    side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  scene.add(halo);

  // swarm
  const el = data.el;
  const N = el.length;
  const inc = new Float32Array(N), raan = new Float32Array(N), u0 = new Float32Array(N), nr = new Float32Array(N), rad = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const [I, O, U, n] = el[i];
    inc[i] = I * D2R; raan[i] = O * D2R; u0[i] = U * D2R; nr[i] = n * 2 * Math.PI / 86400;
    rad[i] = Math.cbrt(MU / (nr[i] * nr[i])) / RE_KM;
  }
  const pos = new Float32Array(N * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dotMat = new THREE.ShaderMaterial({
    uniforms: { sunDir: { value: sun }, size: { value: DOT.size }, col: { value: new THREE.Color(DOT.color) }, dim: { value: DIM }, fade: { value: 1 } },
    vertexShader: `uniform vec3 sunDir; uniform float size; uniform float dim; varying float vL;
      void main(){ vec3 p=position; float along=dot(p,sunDir); vec3 perp=p-along*sunDir; float sh=(along<0.0 && length(perp)<1.0)?1.0:0.0; vL=mix(1.0,dim,sh);
        vec4 mv=modelViewMatrix*vec4(p,1.0); gl_PointSize=size*(7.0/max(-mv.z,0.4)); gl_PointSize=clamp(gl_PointSize,2.0,size*3.0); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 col; uniform float fade; varying float vL; void main(){ vec2 c=gl_PointCoord-0.5; float r=length(c); float a=smoothstep(0.5,0.08,r); gl_FragColor=vec4(col*vL*1.15, a*fade*(0.35+0.65*vL)); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const swarm = new THREE.Points(g, dotMat);
  swarm.frustumCulled = false;
  scene.add(swarm);

  // focus satellite
  const F = CFG.focus || null;
  let fi = -1;
  if (F) {
    // nearest sub-satellite point to (lat, lon) at sim time T_OFF
    const tgt = new THREE.Vector3();
    const la = F.lat * D2R, lo = F.lon * D2R + gmst0 + (360.98564736629 / 86400) * D2R * T_OFF;
    tgt.set(Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la));
    let best = -2;
    const p = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      if (F.minInc && el[i][0] < F.minInc) continue;
      eciUnit(i, T_OFF, p);
      const dd = p.dot(tgt);
      if (dd > best) { best = dd; fi = i; }
    }
  }
  const focusGroup = new THREE.Group();
  scene.add(focusGroup);
  const fcol = new THREE.Color(F?.color || '#ff9a2a');
  const sprite = (c, s, op = 1) => {
    const m = new THREE.SpriteMaterial({ map: glowTex(), color: c, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, opacity: op });
    const sp = new THREE.Sprite(m); sp.scale.set(s, s, 1); return sp;
  };
  const fDot = sprite(fcol, 0.05);
  const fCore = sprite(new THREE.Color('#ffffff'), 0.016);
  const fFlare = sprite(new THREE.Color('#ffb347'), 0.0, 0);
  const fThrust = sprite(new THREE.Color('#9fd8ff'), 0.0, 0);
  focusGroup.add(fDot, fCore, fFlare, fThrust);
  const TRN = 420;
  const trailPos = new Float32Array(TRN * 3), trailCol = new Float32Array(TRN * 3);
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  tg.setAttribute('color', new THREE.BufferAttribute(trailCol, 3));
  const trail = new THREE.Points(tg, new THREE.ShaderMaterial({
    uniforms: { size: { value: CFG.focus?.trailSize ?? 9 } },
    vertexShader: `attribute vec3 color; varying vec3 vC; uniform float size; void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=size*(0.35+0.65*max(max(color.r,color.g),color.b))*(7.0/max(-mv.z,0.4)); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `varying vec3 vC; void main(){ vec2 c=gl_PointCoord-0.5; float a=smoothstep(0.5,0.0,length(c)); gl_FragColor=vec4(vC*a, a); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
  }));
  trail.frustumCulled = false;
  focusGroup.add(trail);
  // optional: the focus satellite's whole orbit as a faint dotted ring (depth-tested, so the far side hides)
  const RN = 720, ringPos = new Float32Array(RN * 3);
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(ringPos, 3));
  const ring = new THREE.Points(rg, new THREE.ShaderMaterial({ uniforms: { col: { value: fcol }, op: { value: F?.ring ?? 0 } },
    vertexShader: `void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=2.6*(7.0/max(-mv.z,0.4)); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 col; uniform float op; void main(){ vec2 c=gl_PointCoord-0.5; float a=smoothstep(0.5,0.0,length(c)); gl_FragColor=vec4(col*a*op, a*op); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  ring.frustumCulled = false; ring.visible = !!F?.ring; scene.add(ring);
  focusGroup.visible = fi >= 0;

  S = { ring, ringPos, RN, fThrust, TRN, earth, halo, swarm, g, pos, N, inc, raan, u0, nr, rad, gmst0, fi, F, fDot, fCore, fFlare, trail, trailPos, trailCol, fcol, dotMat };

  function eciUnit(i, tsim, out) {
    const u = el[i][2] * D2R + (el[i][3] * 2 * Math.PI / 86400) * tsim;
    const O = el[i][1] * D2R, I = el[i][0] * D2R;
    const cu = Math.cos(u), su = Math.sin(u), cO = Math.cos(O), sO = Math.sin(O), cI = Math.cos(I), sI = Math.sin(I);
    return out.set(cO * cu - sO * su * cI, sO * cu + cO * su * cI, su * sI);
  }
}

let _glow = null;
function glowTex() {
  if (_glow) return _glow;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  _glow = new THREE.CanvasTexture(c);
  return _glow;
}

// satellite i at sim time tsim → three position (Earth radii); altScale shrinks the altitude (de-orbit)
const _v = new THREE.Vector3();
function satPos(i, tsim, out, altOverride) {
  const u = S.u0[i] + S.nr[i] * tsim;
  const O = S.raan[i], I = S.inc[i];
  const cu = Math.cos(u), su = Math.sin(u), cO = Math.cos(O), sO = Math.sin(O), cI = Math.cos(I), sI = Math.sin(I);
  const r = altOverride ?? S.rad[i];
  return eci2three(r * (cO * cu - sO * su * cI), r * (sO * cu + cO * su * cI), r * su * sI, out);
}
function satVel(i, tsim, out) {   // unit direction of motion
  const a = satPos(i, tsim, new THREE.Vector3()), b = satPos(i, tsim + 5, new THREE.Vector3());
  return out.copy(b).sub(a).normalize();
}

function lerpKeys(keys, t, fields) {
  if (!keys || !keys.length) return null;
  if (t <= keys[0].t) return { ...keys[0] };
  const last = keys[keys.length - 1];
  if (t >= last.t) return { ...last };
  let k = 0; while (keys[k + 1].t < t) k++;
  const a = keys[k], b = keys[k + 1], u = smooth((t - a.t) / (b.t - a.t));
  const o = { ...a };
  for (const f of fields) if (a[f] !== undefined && b[f] !== undefined) {
    if (f === 'lon') { let d = b.lon - a.lon; if (d > 180) d -= 360; if (d < -180) d += 360; o.lon = a.lon + d * u; }
    else o[f] = a[f] + (b[f] - a[f]) * u;
  }
  return o;
}

function altitudeOf(t) {   // focus de-orbit: radius in Earth radii, or null before
  const D = S.F?.deorbit;
  if (!D) return null;
  const r0 = S.rad[S.fi];
  if (t <= D.t0) return r0;
  const u = clamp01((t - D.t0) / (D.t1 - D.t0));
  const e = u * u * u;   // slow at first, then it drops fast as the air thickens
  return r0 + (1.0 - r0) * e;
}

function renderAt(t) {
  if (!S) return;
  const tsim = T_OFF + t * TS;
  // Earth spin
  const rot = S.gmst0 + (360.98564736629 / 86400) * D2R * tsim;
  S.earth.rotation.y = rot;
  // swarm
  const p = _v;
  for (let i = 0; i < S.N; i++) {
    satPos(i, tsim, p);
    S.pos[i * 3] = p.x; S.pos[i * 3 + 1] = p.y; S.pos[i * 3 + 2] = p.z;
  }
  if (S.fi >= 0) { S.pos[S.fi * 3] = 0; S.pos[S.fi * 3 + 1] = 0; S.pos[S.fi * 3 + 2] = 0; }   // drawn by the focus group
  S.g.attributes.position.needsUpdate = true;

  // focus
  const fp = new THREE.Vector3();
  if (S.fi >= 0) {
    const F = S.F;
    const rr = altitudeOf(t) ?? S.rad[S.fi];
    satPos(S.fi, tsim, fp, rr);
    const altKm = (rr - 1) * RE_KM;
    const D = F.deorbit;
    const burnU = D ? clamp01((120 - altKm) / 70) : 0;          // glows below 120 km, full by 50 km
    const gone = D ? clamp01((t - D.t1) / 0.5) : 0;
    const flare = D ? Math.max(0, 1 - Math.abs(t - D.t1) / 0.6) : 0;
    const sz = F.size ?? 0.05;
    S.fDot.position.copy(fp); S.fCore.position.copy(fp); S.fFlare.position.copy(fp);
    const fc = S.fcol.clone().lerp(new THREE.Color('#ffd27a'), burnU);
    S.fDot.material.color.copy(fc);
    S.fDot.scale.setScalar(sz * (1 + 1.6 * burnU) * (1 - gone));
    S.fCore.scale.setScalar(sz * 0.32 * (1 + burnU) * (1 - gone));
    S.fFlare.material.opacity = Math.min(1, flare * 1.2) * (1 - gone * 0.6);
    S.fFlare.scale.setScalar(sz * 5 * flare);
    // retro burn: exhaust points along the direction of motion
    const TH = F.thrust;
    const th = TH ? clamp01((t - TH[0]) / 0.15) * clamp01((TH[1] - t) / 0.25) * (0.8 + 0.2 * Math.sin(t * 40)) : 0;
    const vd = satVel(S.fi, tsim, new THREE.Vector3());
    S.fThrust.position.copy(fp).addScaledVector(vd, sz * 0.55);
    S.fThrust.material.opacity = th;
    S.fThrust.scale.setScalar(sz * 1.6 * th);
    // trail: the path it just flew (same de-orbit profile), brighter and hotter at the head
    const span = (F.trail ?? 40) * D2R / S.nr[S.fi];   // sim seconds of orbit
    for (let k = 0; k < S.TRN; k++) {
      const back = (k / (S.TRN - 1)) * span;
      const tv = t - back / TS;
      const rk = altitudeOf(tv) ?? S.rad[S.fi];
      satPos(S.fi, tsim - back, _v, rk);
      S.trailPos.set([_v.x, _v.y, _v.z], k * 3);
      const a = Math.pow(1 - k / (S.TRN - 1), 1.6) * (1 - gone);
      const hot = D ? clamp01((120 - (rk - 1) * RE_KM) / 70) : 0;
      const c = S.fcol.clone().lerp(new THREE.Color('#ffe2a0'), hot);
      S.trailCol.set([c.r * a, c.g * a, c.b * a], k * 3);
    }
    if (S.ring.visible) {
      const per = 2 * Math.PI / S.nr[S.fi];
      for (let k = 0; k < S.RN; k++) { satPos(S.fi, tsim + (k / S.RN) * per, _v, rr); S.ringPos.set([_v.x, _v.y, _v.z], k * 3); }
      S.ring.geometry.attributes.position.needsUpdate = true;
    }
    S.trail.geometry.attributes.position.needsUpdate = true;
    S.trail.geometry.attributes.color.needsUpdate = true;
  }

  // camera
  const fl = CFG.follow;
  if (fl && S.fi >= 0 && t >= fl.t0 && t <= fl.t1) {
    const vdir = satVel(S.fi, tsim, new THREE.Vector3());
    const up = fp.clone().normalize();
    const camPos = fp.clone().addScaledVector(vdir, -(fl.back ?? 800) / RE_KM).addScaledVector(up, (fl.up ?? 250) / RE_KM);
    camera.position.copy(camPos);
    camera.up.copy(up);
    const look = fp.clone().addScaledVector(vdir, (fl.ahead ?? 600) / RE_KM).addScaledVector(up, -(fl.down ?? 300) / RE_KM);
    camera.lookAt(look);
    camera.fov = fl.fov ?? 50;
    camera.clearViewOffset();
  } else {
    const k = lerpKeys(CFG.cam || [{ t: 0, lat: 20, lon: 0, dist: 4.2, fov: 30 }], t, ['lat', 'lon', 'dist', 'fov', 'shiftY']);
    const la = k.lat * D2R, lo = k.lon * D2R + S.gmst0 + (360.98564736629 / 86400) * D2R * T_OFF;
    const dir = eci2three(Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la), new THREE.Vector3());
    camera.position.copy(dir.multiplyScalar(k.dist));
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.fov = k.fov ?? 30;
    if (k.shiftY) camera.setViewOffset(W, H, 0, -k.shiftY * H, W, H); else camera.clearViewOffset();
  }
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
}

window.addEventListener('hf-seek', (e) => { if (S) renderAt(e.detail.time); else ready.then(() => renderAt(e.detail.time)); });
window.__hf = window.__hf || {};
window.__hf.buildReady = window.__hf.buildReady || {};
window.__hf.buildReady.scene = ready.then(() => { renderAt(window.__hfThreeTime || 0); return true; });
