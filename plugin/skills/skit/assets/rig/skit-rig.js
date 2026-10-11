/* /skit stick-figure rig — builds one character's whole performance onto one paused GSAP timeline.
 *
 *   SkitRig.attach(tl, rootEl, {
 *     speaker: 'A', mouth: MOUTH, duration: 15.2, seed: 7,
 *     gestures: [{ t0, t1, kind: 'present' | 'beat' | 'point' | 'shrug' }],
 *     moods:    [{ t0, t1, tag: 'smug' | 'confused' | 'nervous' | 'surprised' | 'laugh' }],
 *   })
 *
 * rootEl wraps one figure from scripts/lib/characters.mjs (part contract documented there). MOUTH is
 * voice/mouth.json. Everything is keyed to absolute times and seeded, never Math.random, so any frame
 * renders the same whatever the seek order. At `duration` every part is back at its frame-0 pose (loop).
 */
(function () {
  var P = {
    neck: '300 350', hips: '300 612', eyes: '299 232',
    shoulderIn: '330 388', elbowIn: '374 506', shoulderOut: '270 388', elbowOut: '234 508',
    browL: '259 178', browR: '341 178',
  };
  var SHAPES = ['rest', 'mbp', 'ee', 'aa', 'oh'];
  // Arm rotations (degrees): [upperIn, foreIn, upperOut, foreOut]
  var POSES = {
    present: [-45, -95, 0, 0],   // partner-side hand out and up, palm toward them
    beat: [-28, -62, 0, 0],      // smaller, hand forward at chest height
    point: [-18, -160, 0, 0],    // finger up: "wait"
    shrug: [-32, -84, 30, 86],   // both palms up
  };

  function rng(seed) {
    var s = seed >>> 0 || 1;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function overlaps(a0, a1, spans) {
    for (var i = 0; i < spans.length; i++) if (a0 < spans[i][1] && a1 > spans[i][0]) return true;
    return false;
  }

  function attach(tl, root, o) {
    var q = function (sel) { return root.querySelector(sel); };
    var sp = o.speaker, M = o.mouth, end = o.duration;
    var rand = rng(o.seed || (sp === 'A' ? 11 : 29));
    var upper = q('.sk-upper'), wrap = q('.sk-head-wrap'), head = q('.sk-head');
    var browL = q('.sk-brow-l'), browR = q('.sk-brow-r');
    var eyesOpen = q('.sk-eyes-open'), eyesClosed = q('.sk-eyes-closed'), pupils = q('.sk-pupils');
    var armIn = q('.sk-arm-in'), foreIn = q('.sk-fore-in'), armOut = q('.sk-arm-out'), foreOut = q('.sk-fore-out');
    var shades = q('.sk-shades'), sweat = q('.sk-sweat');
    var vein = q('.sk-vein'), soot = q('.sk-soot'), smoke = q('.sk-smoke');
    var mouths = {};
    SHAPES.forEach(function (s) { mouths[s] = q('.sk-mouth-' + s); });

    var own = M.turns.filter(function (t) { return t.speaker === sp; });
    var speaking = own.map(function (t) { return [Math.max(0, t.speechStart - 0.1), Math.min(end, t.speechEnd + 0.2)]; });

    // Frame-0 pose (also the loop pose).
    tl.set([eyesOpen], { opacity: 1 }, 0);
    tl.set([eyesClosed, shades, sweat, vein, soot, smoke].filter(Boolean), { opacity: 0 }, 0);
    SHAPES.forEach(function (s) { tl.set(mouths[s], { opacity: s === 'rest' ? 1 : 0 }, 0); });

    // Lip-sync: one set per shape per change, so every frame has exactly one mouth.
    (M[sp] || []).forEach(function (e) {
      if (e.t >= end) return;
      SHAPES.forEach(function (s) { tl.set(mouths[s], { opacity: s === e.shape ? 1 : 0 }, e.t); });
    });

    // Talking head: seeded bobs and tilts while speaking, neutral at the end of each turn.
    speaking.forEach(function (w) {
      var t = w[0] + 0.08;
      while (t < w[1] - 0.3) {
        var step = 0.3 + rand() * 0.2;
        tl.to(head, { rotation: (rand() - 0.5) * 8, y: -3 - rand() * 8, duration: step, ease: 'sine.inOut', svgOrigin: P.neck }, t);
        t += step;
      }
      tl.to(head, { rotation: 0, y: 0, duration: 0.25, ease: 'sine.inOut', svgOrigin: P.neck }, Math.max(w[0], w[1] - 0.25));
    });

    // Listener nods at the other speaker's sentence ends (unless about to answer).
    (M.sentenceEnds || []).forEach(function (s) {
      if (s.speaker === sp || s.t + 0.5 > end) return;
      if (overlaps(s.t - 0.05, s.t + 0.5, speaking)) return;
      tl.to(head, { y: 8, rotation: 3, duration: 0.14, ease: 'power2.out', svgOrigin: P.neck }, s.t - 0.05);
      tl.to(head, { y: 0, rotation: 0, duration: 0.26, ease: 'power2.inOut', svgOrigin: P.neck }, s.t + 0.1);
    });

    // Arm gestures.
    (o.gestures || []).forEach(function (g) { gesture(g.kind, g.t0, Math.min(end - 0.35, g.t1)); });

    // Moods: props and faces held over a span.
    (o.moods || []).forEach(function (m) {
      var a = m.t0, b = Math.min(end - 0.35, m.t1), tag = m.tag;
      if (b - a < 0.2) return;
      if (/soot|singe|burnt/.test(tag)) {
        // Blast aftermath: soot on the face, two wisps of smoke curling off the hair. Layers over other moods.
        if (!soot) return;
        tl.set(soot, { opacity: 1 }, a).set(soot, { opacity: 0 }, b);
        tl.fromTo(smoke, { opacity: 0.9, y: 0 }, { opacity: 0, y: -40, duration: 1.6, ease: 'power1.out', immediateRender: false }, a);
        for (var st = a + 2.2; st < b - 1.6; st += 3.4) {
          tl.fromTo(smoke, { opacity: 0.7, y: 0 }, { opacity: 0, y: -40, duration: 1.6, ease: 'power1.out', immediateRender: false }, st);
        }
      } else if (/ang|furious|mad\b/.test(tag)) {
        tl.to(browL, { rotation: 18, y: 8, duration: 0.12, svgOrigin: P.browL }, a).to(browL, { rotation: 0, y: 0, duration: 0.25, svgOrigin: P.browL }, b);
        tl.to(browR, { rotation: -18, y: 8, duration: 0.12, svgOrigin: P.browR }, a).to(browR, { rotation: 0, y: 0, duration: 0.25, svgOrigin: P.browR }, b);
        if (vein) {
          tl.fromTo(vein, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.18, ease: 'back.out(3)', svgOrigin: '375 172', immediateRender: false }, a);
          tl.to(vein, { scale: 1.15, duration: 0.2, yoyo: true, repeat: Math.max(1, Math.floor((b - a - 0.4) / 0.2) | 1), svgOrigin: '375 172' }, a + 0.2);
          tl.to(vein, { opacity: 0, duration: 0.15 }, b);
        }
        tl.to(head, { x: 6, duration: 0.05, yoyo: true, repeat: 5, svgOrigin: P.neck }, a);
      } else if (/smug|proud|cool/.test(tag)) {
        tl.fromTo(shades, { opacity: 0, y: -60 }, { opacity: 1, y: 0, duration: 0.22, ease: 'back.out(1.8)', immediateRender: false }, a);
        tl.to(wrap, { rotation: -5, duration: 0.25, ease: 'power2.out', svgOrigin: P.neck }, a);
        tl.to(wrap, { rotation: 0, duration: 0.3, ease: 'power2.inOut', svgOrigin: P.neck }, b);
        tl.to(shades, { opacity: 0, y: -60, duration: 0.2, ease: 'power2.in' }, b);
      } else if (/confus|skeptic|doubt|hmm/.test(tag)) {
        tl.to(browL, { rotation: 14, y: 6, duration: 0.18, svgOrigin: P.browL }, a).to(browL, { rotation: 0, y: 0, duration: 0.25, svgOrigin: P.browL }, b);
        tl.to(browR, { rotation: -8, y: -12, duration: 0.18, svgOrigin: P.browR }, a).to(browR, { rotation: 0, y: 0, duration: 0.25, svgOrigin: P.browR }, b);
        tl.to(wrap, { rotation: 6, duration: 0.25, ease: 'power2.out', svgOrigin: P.neck }, a).to(wrap, { rotation: 0, duration: 0.3, svgOrigin: P.neck }, b);
      } else if (/nervous|worr|scared|panic/.test(tag)) {
        tl.to(browL, { rotation: -16, y: -8, duration: 0.18, svgOrigin: P.browL }, a).to(browL, { rotation: 0, y: 0, duration: 0.25, svgOrigin: P.browL }, b);
        tl.to(browR, { rotation: 16, y: -8, duration: 0.18, svgOrigin: P.browR }, a).to(browR, { rotation: 0, y: 0, duration: 0.25, svgOrigin: P.browR }, b);
        tl.to(pupils, { scale: 0.7, duration: 0.15, svgOrigin: P.eyes }, a).to(pupils, { scale: 1, duration: 0.2, svgOrigin: P.eyes }, b);
        tl.fromTo(sweat, { opacity: 0, y: -10 }, { opacity: 1, y: 0, duration: 0.2, immediateRender: false }, a + 0.1);
        tl.to(sweat, { y: 26, duration: Math.max(0.3, b - a - 0.3), ease: 'power1.in' }, a + 0.3);
        tl.to(sweat, { opacity: 0, duration: 0.15 }, b);
        tl.set(sweat, { y: 0 }, b + 0.16);
      } else if (/surpris|shock|wow|excit/.test(tag)) {
        tl.to([browL, browR], { y: -16, duration: 0.14, ease: 'power2.out' }, a).to([browL, browR], { y: 0, duration: 0.25 }, b);
        tl.to(eyesOpen, { scale: 1.15, duration: 0.16, ease: 'back.out(2.2)', svgOrigin: P.eyes }, a).to(eyesOpen, { scale: 1, duration: 0.25, svgOrigin: P.eyes }, b);
        tl.to(head, { y: -10, duration: 0.14, ease: 'power2.out', svgOrigin: P.neck }, a).to(head, { y: 0, duration: 0.3, svgOrigin: P.neck }, a + 0.3);
        // The "oh" mouth holds until this character's next line (a reaction cut often runs right into it).
        var ohEnd = b;
        speaking.forEach(function (w) { if (w[0] >= a && w[0] < ohEnd) ohEnd = w[0]; });
        if (ohEnd - a >= 0.3 && !overlaps(a, ohEnd, speaking)) {
          SHAPES.forEach(function (s) { tl.set(mouths[s], { opacity: s === 'oh' ? 1 : 0 }, a); });
          SHAPES.forEach(function (s) { tl.set(mouths[s], { opacity: s === 'rest' ? 1 : 0 }, ohEnd); });
        }
      } else if (/laugh|chuckl|smil/.test(tag)) {
        tl.set(eyesOpen, { opacity: 0 }, a).set(eyesClosed, { opacity: 1 }, a).set(eyesOpen, { opacity: 1 }, b).set(eyesClosed, { opacity: 0 }, b);
      }
    });

    // Blinks every 2.2–4.5s, never on frame 0 and never in the last half second.
    var bt = 0.8 + rand() * 1.4;
    while (bt < end - 0.5) {
      tl.set(eyesOpen, { opacity: 0 }, bt).set(eyesClosed, { opacity: 1 }, bt);
      tl.set(eyesOpen, { opacity: 1 }, bt + 0.11).set(eyesClosed, { opacity: 0 }, bt + 0.11);
      bt += 2.2 + rand() * 2.3;
    }

    // Breathing: an even number of half-cycles so it lands back on the rest pose.
    var half = 1.5;
    var halves = Math.floor(end / half);
    if (halves % 2) halves--;
    if (halves >= 2) tl.to(upper, { scaleY: 1.012, duration: half, ease: 'sine.inOut', repeat: halves - 1, yoyo: true, svgOrigin: P.hips }, 0);

    function gesture(kind, a, b) {
      var pose = POSES[kind] || POSES.beat;
      if (b - a < 0.45) return;
      var up = Math.min(0.22, (b - a) / 3);
      var parts = [[armIn, P.shoulderIn, pose[0]], [foreIn, P.elbowIn, pose[1]], [armOut, P.shoulderOut, pose[2]], [foreOut, P.elbowOut, pose[3]]];
      parts.forEach(function (p, i) {
        if (!p[2]) return;
        tl.to(p[0], { rotation: p[2], duration: up, ease: 'back.out(1.6)', svgOrigin: p[1] }, a);
        // a small seeded wobble while held, so the hand keeps talking
        if (i === 1 && b - a > 1) tl.to(p[0], { rotation: p[2] + 8 + rand() * 6, duration: (b - a - up - 0.25) / 2, ease: 'sine.inOut', yoyo: true, repeat: 1, svgOrigin: p[1] }, a + up);
        tl.to(p[0], { rotation: 0, duration: 0.25, ease: 'power2.inOut', svgOrigin: p[1] }, b - 0.25);
      });
    }
  }

  window.SkitRig = { attach: attach };
})();
