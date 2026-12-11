// Sunset over the sea, seen from any height: the horizon drops as you climb and a sun that has
// already set comes back. One or more stacked panels, each with its own keyframed eye height.
//
// Nothing here is keyframed by eye. The Sun's position comes from the NOAA solar-position algorithm
// (Meeus) for the real place and date; "dt" in the keys is real seconds after the street sunset
// (eye 1.7 m), found by search with the same model. The horizon is where a ray grazes a sphere of
// effective radius R' = 7.63e6 m — chosen so the dip of the sea horizon equals the nautical-almanac
// value 1.76'·√h (which already includes terrestrial refraction). Sky objects are lifted by
// Bennett's refraction (34.5' at the horizon, held constant below it), so sunset at height h lands
// at a true solar altitude of −(0.833° + dip): the same rule as build/sunset.py in the Burj Khalifa
// run (+2:39 at 452 m on 21 Oct 2026). Small-angle forms keep it inside float32.
//
// config (window.SCENE):
//   lat, lon, date 'YYYY-MM-DD', tz (hours)      place + day (default Burj Khalifa, 21 Oct 2026)
//   vfov (deg)                                     vertical field of view of each panel (telephoto)
//   azOffset (deg)                                 view azimuth relative to the street-sunset sun
//   panels: [{ y0, y1, keys }]                     stacked viewports, 0 = top of the frame (default: one)
//   keys: [{ t, h, dt, pitch?, vfov? }]            per panel (or top-level for one panel): video second,
//                                                   eye height (m), seconds after street sunset, view
//                                                   centre elevation (deg; default puts the horizon 62% down)
//   ease: 'smooth' | 'linear'                      between keys (default smooth)
//   haze (0..1), waves (0..1)
import * as THREE from 'three';

const CFG = window.SCENE || {};
const W = CFG.width || 1080;
const H = CFG.height || 1920;
const LAT = CFG.lat ?? 25.1972, LON = CFG.lon ?? 55.2744, TZ = CFG.tz ?? 4;
const DATE = CFG.date || '2026-10-21';
const VFOV = CFG.vfov ?? 4.0;
const AZ_OFF = CFG.azOffset ?? 0;
const HAZE = CFG.haze ?? 0.55;
const WAVES = CFG.waves ?? 1.0;
const EASE = CFG.ease || 'smooth';
const RP = 7.63e6;                         // effective Earth radius for the sea horizon (m)
const D2R = Math.PI / 180;

// ── NOAA solar position (true, geometric), t in ms UTC → { alt, az } degrees, az from north
function sunPos(ms) {
  const jd = ms / 86400000 + 2440587.5;
  const T = (jd - 2451545) / 36525;
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const Mr = M * D2R;
  const C = Math.sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * Mr) * (0.019993 - 0.000101 * T) + Math.sin(3 * Mr) * 0.000289;
  const lam = L0 + C - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * T) * D2R);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos((125.04 - 1934.136 * T) * D2R);
  const dec = Math.asin(Math.sin(eps * D2R) * Math.sin(lam * D2R)) / D2R;
  const y = Math.tan((eps / 2) * D2R) ** 2;
  const L0r = L0 * D2R;
  const eqt = 4 / D2R * (y * Math.sin(2 * L0r) - 2 * e * Math.sin(Mr) + 4 * e * y * Math.sin(Mr) * Math.cos(2 * L0r) - 0.5 * y * y * Math.sin(4 * L0r) - 1.25 * e * e * Math.sin(2 * Mr));
  const d = new Date(ms);
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60 + d.getUTCMilliseconds() / 60000;
  const ha = (mins + eqt + 4 * LON) / 4 - 180;
  const la = LAT * D2R, de = dec * D2R, h = ha * D2R;
  const cz = Math.sin(la) * Math.sin(de) + Math.cos(la) * Math.cos(de) * Math.cos(h);
  const zen = Math.acos(Math.min(1, Math.max(-1, cz)));
  let az = Math.acos(Math.min(1, Math.max(-1, (Math.sin(la) * Math.cos(zen) - Math.sin(de)) / (Math.cos(la) * Math.sin(zen))))) / D2R;
  az = ha > 0 ? (az + 180) % 360 : (540 - az) % 360;
  return { alt: 90 - zen / D2R, az, dec };
}
const dipDeg = (h) => (1.76 * Math.sqrt(Math.max(h, 0))) / 60;
// street sunset: true altitude of the centre reaches −(0.833° + dip(1.7 m)); 1 s search from 13:00 UTC
const [YY, MM, DD] = DATE.split('-').map(Number);
const SUNSET_MS = (() => {
  const target = -0.833 - dipDeg(1.7);
  let t = Date.UTC(YY, MM - 1, DD, 11 - TZ, 0, 0);        // 11:00 local, well before sunset
  for (let i = 0; i < 20 * 3600; i++, t += 1000) if (sunPos(t).alt <= target) return t;
  return t;
})();
const AZ0 = sunPos(SUNSET_MS).az;
window.__horizon = { sunsetMs: SUNSET_MS, sunsetLocal: new Date(SUNSET_MS + TZ * 3600e3).toISOString().slice(11, 19), az0: AZ0 };

// ── keys
const panels = (CFG.panels && CFG.panels.length ? CFG.panels : [{ y0: 0, y1: 1, keys: CFG.keys || [{ t: 0, h: 1.7, dt: -60 }] }]);
const smooth = (u) => u * u * (3 - 2 * u);
function at(keys, t) {
  if (t <= keys[0].t) return { ...keys[0] };
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (t <= b.t) {
      let u = (t - a.t) / Math.max(1e-6, b.t - a.t);
      if ((b.ease || EASE) === 'smooth') u = smooth(u);
      const o = {};
      for (const k of ['h', 'dt', 'pitch', 'vfov']) if (a[k] != null || b[k] != null) o[k] = (a[k] ?? b[k]) + ((b[k] ?? a[k]) - (a[k] ?? b[k])) * u;
      // eye height eases in √h, so the horizon drop reads as steady motion rather than all at the end
      if (a.h != null && b.h != null) o.h = (Math.sqrt(a.h) + (Math.sqrt(b.h) - Math.sqrt(a.h)) * u) ** 2;
      return o;
    }
  }
  return { ...keys.at(-1) };
}

// ── renderer + one full-screen shader
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.autoClear = false;
const scene = new THREE.Scene();
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

const frag = /* glsl */ `
precision highp float;
uniform vec2 uRes;            // panel size (px)
uniform vec2 uOrigin;         // panel origin (px, GL coords)
uniform float uVfov;          // rad
uniform float uPitch;         // rad, view centre elevation (apparent, w.r.t. true horizontal)
uniform float uH;             // eye height (m)
uniform float uRp;            // effective radius (m)
uniform float uSunAlt;        // true altitude of sun centre (rad)
uniform float uSunDaz;        // sun azimuth minus view azimuth (rad)
uniform float uTime;          // s
uniform float uHaze;
uniform float uWaves;
const float D = 0.017453292519943295;
const float SUN_R = 0.2665 * D;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1, 0)), c = hash(i + vec2(0, 1)), d = hash(i + vec2(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// Bennett refraction (rad) for an apparent elevation (rad); held at its horizon value below 0
float refr(float e) {
  float ed = max(e / D, 0.0);
  return (1.0 / tan((ed + 7.31 / (ed + 4.4)) * D)) / 60.0 * D;
}

// sky colour (display space) at elevation eRel above the local visible horizon, psi from the sun (rad)
vec3 sky(float eRel, float psi, float sunRel) {
  float ed = eRel / D;
  vec3 horiz = vec3(0.99, 0.50, 0.17);
  vec3 mid   = vec3(0.86, 0.40, 0.22);
  vec3 top   = vec3(0.36, 0.25, 0.36);
  vec3 c = mix(horiz, mid, smoothstep(0.0, 3.0, ed));
  c = mix(c, top, smoothstep(3.0, 11.0, ed));
  float pd = psi / D;
  c += vec3(1.0, 0.72, 0.36) * (0.50 * exp(-pd / 0.55) + 0.22 * exp(-pd / 2.4));
  // dusk: the whole sky dims once the sun is below this observer's horizon
  float dusk = mix(0.72, 1.0, smoothstep(-1.5, 0.5, sunRel / D));
  return c * dusk;
}
vec3 softclip(vec3 c) { return mix(c, 0.8 + 0.2 * (1.0 - exp(-(c - 0.8) / 0.2)), step(0.8, c)); }
float waveTex(float x, float s, float alpha, float px, float t) {
  // three octaves of wave streaks on the surface; each fades once it spans fewer than ~4 pixel rows
  float acc = 0.0, wsum = 0.0;
  for (int i = 0; i < 3; i++) {
    float lam = i == 0 ? 22.0 : (i == 1 ? 6.0 : 1.6);
    float fade = clamp(lam * alpha / max(s, 0.5) / px / 4.0, 0.0, 1.0);
    vec2 q = vec2(x / (lam * 4.0), s / lam) + vec2(0.0, t * (0.5 + 0.4 * float(i)));
    float n = vnoise(q + float(i) * 13.7) * 0.65 + vnoise(q * 2.3 + 5.1) * 0.35;
    acc += (n - 0.5) * fade; wsum += 1.0;
  }
  return acc / wsum * 2.0;   // ~ -1..1, 0 when nothing resolves
}

void main() {
  vec2 px = gl_FragCoord.xy - uOrigin;
  vec2 ndc = (px / uRes) * 2.0 - 1.0;                       // -1..1
  float halfV = 0.5 * uVfov;
  float aspect = uRes.x / uRes.y;
  float pxa = uVfov / uRes.y;                                // rad per pixel
  // apparent elevation and azimuth offset of this pixel (small-angle pinhole)
  float e = uPitch + ndc.y * halfV;
  float daz = ndc.x * halfV * aspect;
  float dip = sqrt(2.0 * uH / uRp);
  float eRel = e + dip;                                       // elevation above the visible horizon

  // the sun, in true coordinates: lift every sky pixel by refraction, then test against the disc
  float eTrue = e - refr(e);
  vec2 sd = vec2((daz - uSunDaz) * cos(uSunAlt), eTrue - uSunAlt);
  float r = length(sd) / SUN_R;
  float sunApp = uSunAlt + refr(uSunAlt + 0.009);            // apparent elevation of the centre (approx)
  float sunRel = sunApp + dip;                                // centre above the visible horizon
  float psi = length(vec2(daz - uSunDaz, e - sunApp));
  float low = smoothstep(-0.4, 2.5, sunRel / D);              // extinction: redder and dimmer near the horizon
  vec3 sunCol = mix(vec3(1.0, 0.55, 0.20), vec3(1.0, 0.86, 0.60), low);

  vec3 col;
  if (eRel > 0.0) {
    col = sky(eRel, psi, sunRel);
    if (r < 1.0) {
      // bright disc, limb only slightly darker, always brighter than the glow around it
      float mu = sqrt(max(0.0, 1.0 - r * r));
      vec3 rim = mix(vec3(1.0, 0.70, 0.30), vec3(1.0, 0.90, 0.62), low);
      vec3 core = vec3(1.0, 0.98, 0.90);
      vec3 disc = mix(rim, core, smoothstep(0.0, 0.85, mu)) * (1.45 + 0.35 * low);
      col = mix(col, disc, smoothstep(1.0, 0.985, r));
    }
    // thin haze streaks low in the sky
    float st = vnoise(vec2(daz / (0.9 * D), eRel / (0.11 * D)) + 3.3) * vnoise(vec2(daz / (2.3 * D), eRel / (0.25 * D)) + 9.1);
    col *= 1.0 - 0.10 * st * smoothstep(0.15, 0.6, eRel / D) * (1.0 - smoothstep(1.5, 3.5, eRel / D));
    col = mix(col, vec3(0.95, 0.58, 0.32), uHaze * 0.35 * exp(-eRel / (0.16 * D)));
  } else {
    // sea: distance to the hit (small-angle quadratic on the sphere of radius R')
    float disc = max(e * e - 2.0 * uH / uRp, 0.0);
    float s = uRp * (-e - sqrt(disc));                        // metres
    float alpha = sqrt(disc);                                 // grazing angle at the hit (rad)
    float x = s * daz;                                        // lateral metres
    float wv = waveTex(x, s, alpha, pxa, uTime) * uWaves;
    // wave facets tilt toward you, so the sea mirrors sky from ~6° up: darker than the horizon sky
    float ad = alpha / D;
    vec3 refl = sky((ad + 6.0) * D, length(vec2(daz - uSunDaz, (ad + 6.0) * D)), sunRel);
    vec3 deep = vec3(0.035, 0.035, 0.06);
    float F = 0.30 + 0.12 * wv;
    vec3 c = deep + refl * F;
    // the far sea goes bright at grazing angles: a luminous band just under the horizon
    c = mix(c, sky(0.0, length(vec2(daz - uSunDaz, sunApp)), sunRel) * 0.82, exp(-ad / 0.10));
    // sun glitter: a column under the sun, wider closer in, sparkling where the waves resolve
    float vis = clamp((sunRel + SUN_R) / (2.0 * SUN_R), 0.0, 1.0);
    float w = (0.16 + 0.75 * ad) * D;
    float colm = exp(-pow((daz - uSunDaz) / w, 2.0));
    float spark = clamp(1.0 + 2.6 * wv, 0.05, 3.5);
    vec3 glc = mix(vec3(1.0, 0.58, 0.22), vec3(1.0, 0.82, 0.48), low);
    c += glc * colm * spark * vis * (0.95 + 0.4 * low) * (0.35 + 0.65 * exp(-ad / 0.9));
    col = mix(c, vec3(0.9, 0.55, 0.32) * 0.7, uHaze * 0.4 * exp(-ad / 0.14));
  }
  col = softclip(col);
  // gentle grain so flat gradients don't band in the encode
  col += (hash(gl_FragCoord.xy + fract(uTime * 7.0) * 91.0) - 0.5) * (3.0 / 255.0);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const uniforms = {
  uRes: { value: new THREE.Vector2(W, H) }, uOrigin: { value: new THREE.Vector2(0, 0) },
  uVfov: { value: VFOV * D2R }, uPitch: { value: 0 }, uH: { value: 1.7 }, uRp: { value: RP },
  uSunAlt: { value: 0 }, uSunDaz: { value: 0 }, uTime: { value: 0 }, uHaze: { value: HAZE }, uWaves: { value: WAVES },
};
const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: frag, depthTest: false, depthWrite: false });
scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));

const state = [];
function renderAt(t) {
  renderer.setScissorTest(true);
  state.length = 0;
  for (const p of panels) {
    const k = at(p.keys, t);
    const vf = k.vfov ?? p.vfov ?? VFOV;
    const y0 = Math.round(p.y0 * H), y1 = Math.round(p.y1 * H);
    const ph = y1 - y0, glY = H - y1;
    const sun = sunPos(SUNSET_MS + (k.dt ?? 0) * 1000);
    const dip = dipDeg(k.h);
    const pitch = k.pitch ?? p.pitch ?? (-dip + 0.12 * vf);
    uniforms.uRes.value.set(W, ph);
    uniforms.uOrigin.value.set(0, glY);
    uniforms.uVfov.value = vf * D2R;
    uniforms.uPitch.value = pitch * D2R;
    uniforms.uH.value = k.h;
    uniforms.uSunAlt.value = sun.alt * D2R;
    uniforms.uSunDaz.value = (sun.az - AZ0 - AZ_OFF) * D2R;
    uniforms.uTime.value = t;
    renderer.setViewport(0, glY, W, ph);
    renderer.setScissor(0, glY, W, ph);
    renderer.render(scene, cam);
    // where things land on screen, for overlays: horizon row and sun-centre row (px from the top of the frame)
    const rowOf = (eDeg) => y0 + ph * (0.5 - (eDeg - pitch) / vf);
    const sunApp = sun.alt + 0.575;   // approx lift near the horizon
    state.push({ h: k.h, dt: k.dt, horizonY: rowOf(-dip), sunY: rowOf(sunApp), sunAlt: sun.alt, visibleTop: sunApp + 0.2665 + dip });
  }
  window.__horizonState = state;
}

window.addEventListener('hf-seek', (e) => renderAt(e.detail.time));
renderAt(window.__hfThreeTime || 0);

window.__hf = window.__hf || {};
window.__hf.buildReady = window.__hf.buildReady || {};
window.__hf.buildReady.scene = Promise.resolve(true);
