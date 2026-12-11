// Schwarzschild black hole with a thin accretion disc, rendered by integrating null geodesics
// per pixel. The lensing (seeing the far side of the disc over the top and under the bottom),
// the shadow and the photon ring all fall out of the integration; none of it is faked with a
// bent texture. Doppler beaming and gravitational redshift are applied to the disc emission,
// which is why one side is much brighter — the real asymmetry Interstellar chose to suppress.
//
// Units: G = c = M = 1. Horizon r = 2, photon sphere r = 3, ISCO r = 6.
// References:
//   James, von Tunzelmann, Franklin & Thorne, "Gravitational lensing by spinning black holes in
//   astrophysics, and in the movie Interstellar", Class. Quantum Grav. 32 065001 (2015).
//   Shakura & Sunyaev (1973) for the T ∝ r^-3/4 thin-disc temperature profile.
//
// Seek-safe: every uniform is a pure function of the seek time. No rAF loop, no RNG state.
import * as THREE from 'three';

const CFG = window.SCENE || {};
const W = CFG.width || 1080;
const H = CFG.height || 1920;
const DUR = CFG.duration || 8;

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

const uniforms = {
  uRes: { value: new THREE.Vector2(W, H) },
  uTime: { value: 0 },
  uCamPos: { value: new THREE.Vector3(0, 1.6, 26) },
  uCamTarget: { value: new THREE.Vector3(0, 0, 0) },
  uFov: { value: 42 },
  uDiscIn: { value: CFG.discIn ?? 6.0 },
  uDiscOut: { value: CFG.discOut ?? 18.0 },
  uExposure: { value: CFG.exposure ?? 1.0 },
  uBeaming: { value: CFG.beaming ?? 1.0 },
  uSpin: { value: CFG.discSpin ?? 1.0 },
  // A world parked on a circular orbit at the inner edge. w = radius; xyz = centre, set per frame.
  uPlanet: { value: new THREE.Vector4(0, 0, 0, CFG.planetRadius ?? 0.62) },
  uPlanetOn: { value: CFG.planet ? 1.0 : 0.0 },
};

const material = new THREE.ShaderMaterial({
  uniforms,
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
  `,
  fragmentShader: `
    precision highp float;
    varying vec2 vUv;
    uniform vec2 uRes;
    uniform float uTime, uFov, uDiscIn, uDiscOut, uExposure, uBeaming, uSpin, uPlanetOn;
    uniform vec3 uCamPos, uCamTarget;
    uniform vec4 uPlanet;

    const float PI = 3.14159265359;

    // ---- hash / value noise (deterministic, no state) ----
    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float vnoise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
      float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      for (int i = 0; i < 5; i++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; }
      return v;
    }

    // ---- proper 3D hashes: a 2D hash of (i.xy + i.z*k) collides along lines and streaks stars ----
    float hash13(vec3 p3) {
      p3 = fract(p3 * 0.1031);
      p3 += dot(p3, p3.zyx + 31.32);
      return fract((p3.x + p3.y) * p3.z);
    }
    vec3 hash33(vec3 p3) {
      p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
      p3 += dot(p3, p3.yxz + 33.33);
      return fract((p3.xxy + p3.yxx) * p3.zyx);
    }

    // ---- starfield, sampled in the ray's final (lensed) direction ----
    vec3 stars(vec3 dir) {
      vec3 col = vec3(0.0);
      for (int k = 0; k < 3; k++) {
        float sc = 58.0 + float(k) * 86.0;
        vec3 p = dir * sc;
        vec3 i = floor(p);
        vec3 f = fract(p);
        vec3 rnd = hash33(i);
        if (rnd.x > 0.885) {
          // keep the star away from the cell faces so it is never clipped
          vec3 centre = vec3(0.3) + 0.4 * vec3(rnd.y, rnd.z, hash13(i + 7.17));
          float d = length(f - centre);
          float mag = (rnd.x - 0.885) / 0.115;
          float b = smoothstep(0.17, 0.0, d) * (0.25 + 0.75 * mag * mag);
          float warm = hash13(i + 19.3);
          col += b * mix(vec3(0.66, 0.75, 1.0), vec3(1.0, 0.85, 0.66), warm) * 1.15;
        }
      }
      // faint galactic band so the background is not dead black
      float band = exp(-abs(dir.y) * 3.4);
      col += band * vec3(0.016, 0.018, 0.032) * (0.55 + 0.45 * fbm(dir.xz * 3.0));
      return col;
    }

    // ---- blackbody-ish colour for a disc temperature in arbitrary units ----
    vec3 tempColor(float t) {
      // t in [0,1], 0 = cool outer disc (deep orange), 1 = hot inner edge (blue-white)
      vec3 cool = vec3(1.0, 0.33, 0.06);
      vec3 mid  = vec3(1.0, 0.72, 0.33);
      vec3 hot  = vec3(0.86, 0.93, 1.0);
      return t < 0.5 ? mix(cool, mid, t / 0.5) : mix(mid, hot, (t - 0.5) / 0.5);
    }

    // ---- disc emission at radius r, azimuth th ----
    vec3 discEmission(float r, float th, out float emis) {
      float x = (r - uDiscIn) / (uDiscOut - uDiscIn);          // 0 at ISCO, 1 at outer edge
      // Keplerian shear: inner material laps the outer material
      float omega = pow(r, -1.5) * uSpin;
      float sw = th - omega * uTime * 7.0;
      // filamentary structure: stretched far more in azimuth than in radius
      float n = fbm(vec2(sw * 3.2, r * 1.5)) * 0.55
              + fbm(vec2(sw * 9.0, r * 4.0)) * 0.30
              + fbm(vec2(sw * 22.0, r * 9.0)) * 0.15;
      float bands = pow(clamp(n, 0.0, 1.0), 1.5) * 1.75 + 0.18;
      // radial falloff: bright at the inner edge, fading out, soft edges both ends
      float fall = pow(1.0 - clamp(x, 0.0, 1.0), 1.6);
      float inner = smoothstep(0.0, 0.07, x);                  // soften the ISCO edge
      float outer = 1.0 - smoothstep(0.62, 1.0, x);            // long fade, so the rim is not a hard line
      emis = fall * bands * inner * outer;
      // Shakura-Sunyaev: T proportional to r^(-3/4), mapped to [0,1] across the disc
      float tnorm = clamp(pow(uDiscIn / r, 0.75), 0.0, 1.0);
      tnorm = smoothstep(0.42, 1.0, tnorm);
      return tempColor(tnorm);
    }

    // geodesic RHS: d2u/dphi2 = -u + 3 M u^2, with M = 1
    float accel(float u) { return -u + 3.0 * u * u; }

    void main() {
      vec2 frag = vUv * uRes;
      vec2 ndc = (frag - 0.5 * uRes) / uRes.y;                 // square pixels, y normalised

      // camera basis
      vec3 fw = normalize(uCamTarget - uCamPos);
      vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
      vec3 up = cross(rt, fw);
      float tanHalf = tan(radians(uFov) * 0.5);
      vec3 rd = normalize(fw + rt * ndc.x * tanHalf * 2.0 + up * ndc.y * tanHalf * 2.0);
      vec3 ro = uCamPos;

      float r0 = length(ro);
      vec3 e1 = ro / r0;                                        // radial unit vector
      vec3 perp = rd - dot(rd, e1) * e1;
      float perpLen = length(perp);

      vec3 color = vec3(0.0);
      float transmit = 1.0;                                     // how much background still shows

      if (perpLen < 1e-5) {
        // dead-on radial ray: straight in, straight to the horizon
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
      }
      vec3 e2 = perp / perpLen;

      float cosA = dot(rd, e1);
      float sinA = perpLen;

      float u = 1.0 / r0;
      float w = -u * cosA / sinA;                               // du/dphi at phi = 0
      float phi = 0.0;
      float h = 0.022;

      float prevY = ro.y;
      float prevR = r0;
      float prevPhi = 0.0;
      bool captured = false;
      vec3 prevP = ro;
      vec3 lastP = ro + rd * 1e-3;
      vec3 dir = rd;

      for (int i = 0; i < 520; i++) {
        // RK4 on (u, w)
        float k1u = w,                 k1w = accel(u);
        float k2u = w + 0.5 * h * k1w, k2w = accel(u + 0.5 * h * k1u);
        float k3u = w + 0.5 * h * k2w, k3w = accel(u + 0.5 * h * k2u);
        float k4u = w + h * k3w,       k4w = accel(u + h * k3u);
        float un = u + (h / 6.0) * (k1u + 2.0 * k2u + 2.0 * k3u + k4u);
        float wn = w + (h / 6.0) * (k1w + 2.0 * k2w + 2.0 * k3w + k4w);
        float phin = phi + h;

        if (un <= 1e-5) break;                                  // escaped to infinity
        float rn = 1.0 / un;
        vec3 pn = rn * (cos(phin) * e1 + sin(phin) * e2);
        float yn = pn.y;

        // The planet is opaque. Intersect the *segment* with the sphere — testing whether the
        // discrete step point lands inside quantises the silhouette into visible scallops.
        // Only the parameter is found here; shading waits until after the disc, so that whichever
        // of the two is reached first along this step is the one that wins.
        float planetS = -1.0;
        if (uPlanetOn > 0.5) {
          vec3 sd = pn - lastP;
          vec3 oc = lastP - uPlanet.xyz;
          float A = dot(sd, sd);
          float B = 2.0 * dot(oc, sd);
          float Cq = dot(oc, oc) - uPlanet.w * uPlanet.w;
          float dsc = B * B - 4.0 * A * Cq;
          if (dsc > 0.0 && A > 1e-9) {
            float sq = sqrt(dsc);
            float s0 = (-B - sq) / (2.0 * A);
            float s1 = (-B + sq) / (2.0 * A);
            planetS = (s0 >= 0.0 && s0 <= 1.0) ? s0 : ((s1 >= 0.0 && s1 <= 1.0) ? s1 : -1.0);
          }
        }

        // disc crossing: sign change of y between steps, and only if it precedes the planet
        if (prevY * yn < 0.0) {
          float f = prevY / (prevY - yn);                       // linear interp to the crossing
          float rc = mix(prevR, rn, f);
          if (rc > uDiscIn && rc < uDiscOut && (planetS < 0.0 || f < planetS)) {
            float pc = mix(prevPhi, phin, f);
            vec3 pc3 = rc * (cos(pc) * e1 + sin(pc) * e2);
            float th = atan(pc3.z, pc3.x);

            float emis;
            vec3 base = discEmission(rc, th, emis);

            if (emis > 0.0005) {
              // --- redshift / beaming ---
              // emitter: circular Keplerian orbit in the equatorial plane
              vec3 radial = normalize(vec3(pc3.x, 0.0, pc3.z));
              vec3 vhat = normalize(cross(vec3(0.0, 1.0, 0.0), radial)) * sign(uSpin);
              // Circular geodesic, speed as measured by a local static observer:
              //   v = sqrt(M/r) / sqrt(1 - 2M/r)   -> exactly 0.5c at the ISCO (r = 6M). M = 1.
              float vmag = clamp(sqrt(1.0 / rc) / sqrt(max(1.0 - 2.0 / rc, 1e-3)), 0.0, 0.95);
              float gamma = 1.0 / sqrt(max(1.0 - vmag * vmag, 1e-3));

              // photon direction at the crossing, in world space
              vec3 tang = normalize((pn - (prevR * (cos(prevPhi) * e1 + sin(prevPhi) * e2))));
              float mu = dot(normalize(-tang), vhat);           // towards the observer along the orbit
              float dop = 1.0 / max(gamma * (1.0 - vmag * mu), 1e-3);
              float grav = sqrt(max(1.0 - 2.0 / rc, 1e-3));     // gravitational redshift
              float g = dop * grav;
              float boost = pow(max(g, 0.0), 3.0 * uBeaming + 1.0);

              // blueshifted side also shifts colour towards white-blue
              vec3 shifted = mix(base, vec3(0.80, 0.90, 1.0), clamp((g - 1.0) * 0.55, 0.0, 0.55));
              color += transmit * shifted * emis * boost * 0.62;
              transmit *= clamp(1.0 - emis * 0.86, 0.0, 1.0);
            }
          }
        }

        // the planet, if this step reached it (after any disc in front of it)
        if (planetS >= 0.0) {
          vec3 hit = lastP + (pn - lastP) * planetS;
          vec3 nrm = normalize(hit - uPlanet.xyz);
          vec3 lightDir = normalize(-uPlanet.xyz);             // the hot inner disc lies towards the hole
          float lam = clamp(dot(nrm, lightDir), 0.0, 1.0);
          float view = clamp(dot(nrm, normalize(uCamPos - hit)), 0.0, 1.0);
          float rim = pow(1.0 - view, 3.0);
          // an ocean world sitting inside a luminous disc: lit from the hole, plus a strong
          // ambient wash, because the whole sky around it glows
          float cl = fbm(vec2(atan(nrm.z, nrm.x) * 2.4, nrm.y * 3.4));
          vec3 ocean = mix(vec3(0.06, 0.12, 0.19), vec3(0.20, 0.26, 0.32), smoothstep(0.52, 0.78, cl));
          vec3 lit = ocean * (0.42 + 1.55 * lam)
                   + vec3(1.0, 0.74, 0.46) * rim * 0.95 * (0.30 + lam)
                   + vec3(1.0, 0.86, 0.66) * pow(lam, 24.0) * 0.45;   // glint off water
          color += transmit * lit;
          transmit = 0.0;
          captured = true;                                      // nothing behind it
          break;
        }

        u = un; w = wn; phi = phin;
        prevY = yn; prevR = rn; prevPhi = phin;
        prevP = lastP; lastP = pn;

        if (rn < 2.02) { captured = true; break; }              // through the horizon
        if (rn > 90.0 && w < 0.0) break;                        // escaped, heading out
        if (transmit < 0.01) break;                             // disc is opaque here
      }

      if (!captured && transmit > 0.001) {
        // the last two integrated points give the outgoing direction, valid even at escape
        vec3 d = lastP - prevP;
        dir = length(d) > 1e-6 ? normalize(d) : rd;
        color += transmit * stars(dir);
      }

      // exposure + filmic-ish tone curve, then gamma
      color *= uExposure;
      color = color / (1.0 + color * 0.34);                     // gentle, so beaming stays visible
      color = pow(max(color, 0.0), vec3(1.0 / 2.2));
      gl_FragColor = vec4(color, 1.0);
    }
  `,
});

scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));

// ---- camera move: a slow push-in with the inclination easing down a little ----
// Pure function of t so the render can seek frames in any order.
// Far enough out that the shadow, the photon ring and the arc lensed over the top all sit in
// frame with space around them; the disc still runs off both sides, which is what sells the scale.
const START = CFG.camStart || { dist: 74.0, incl: 14.0 };
const END = CFG.camEnd || { dist: 58.0, incl: 10.0 };

function easeInOut(x) {
  return x < 0.5 ? 2.0 * x * x : 1.0 - Math.pow(-2.0 * x + 2.0, 2) / 2.0;
}

function renderAt(t) {
  const k = easeInOut(Math.min(Math.max(t / DUR, 0), 1));
  const dist = START.dist + (END.dist - START.dist) * k;
  const incl = (START.incl + (END.incl - START.incl) * k) * (Math.PI / 180);
  const yaw = (CFG.yaw ?? 0) * (Math.PI / 180) + (CFG.yawRate ?? 0) * t * (Math.PI / 180);

  uniforms.uTime.value = t;
  if (CFG.planet) {
    // circular orbit at the inner edge; Keplerian rate so the motion matches the disc it sits in
    const pr = CFG.planetOrbit ?? 7.4;
    const om = Math.pow(pr, -1.5) * (CFG.planetRate ?? 7.0);
    const ang = (CFG.planetPhase ?? 0) + om * t;
    uniforms.uPlanet.value.set(Math.cos(ang) * pr, 0, Math.sin(ang) * pr, CFG.planetRadius ?? 0.62);
  }
  uniforms.uCamPos.value.set(
    Math.sin(yaw) * Math.cos(incl) * dist,
    Math.sin(incl) * dist,
    Math.cos(yaw) * Math.cos(incl) * dist,
  );
  uniforms.uCamTarget.value.set(0, 0, 0);
  renderer.render(scene, camera);
}

window.addEventListener('hf-seek', (e) => renderAt(e.detail.time));
renderAt(window.__hfThreeTime || 0);

window.__hf = window.__hf || {};
window.__hf.buildReady = window.__hf.buildReady || {};
window.__hf.buildReady.scene = Promise.resolve(true);
