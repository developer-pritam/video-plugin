/* /duo character rig — builds a character's whole performance onto one paused GSAP timeline.
 *
 *   DuoRig.attach(tl, rootEl, { speaker: 'A', mouth: MOUTH, duration: 11.2, seed: 7 })
 *
 * rootEl wraps one inline character.svg (see references/characters.md for the part contract).
 * MOUTH is voice/mouth.json. Everything is keyed to absolute times and seeded, never Math.random,
 * so any frame renders the same no matter the seek order. At `duration` every part is back at its
 * frame-0 pose, so the reel loops cleanly.
 */
(function () {
  var NECK = '300 540';
  var SHOULDER = '440 622';
  var HIPS = '300 900';
  var SHAPES = ['rest', 'mbp', 'ee', 'aa', 'oh'];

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
    var sp = o.speaker;
    var M = o.mouth;
    var end = o.duration;
    var rand = rng(o.seed || (sp === 'A' ? 11 : 29));
    var head = q('.head'), wrap = q('.head-wrap'), body = q('.body');
    var browL = q('.brow-l'), browR = q('.brow-r');
    var eyesOpen = q('.eyes-open'), eyesClosed = q('.eyes-closed'), pupils = q('.pupils');
    var armUp = q('.arm-g-up'), armDown = q('.arm-g-down');
    var mouths = {};
    SHAPES.forEach(function (s) { mouths[s] = q('.mouth-' + s); });

    var own = M.turns.filter(function (t) { return t.speaker === sp; });
    var speaking = own.map(function (t) { return [Math.max(0, t.speechStart - 0.15), Math.min(end, t.speechEnd + 0.3)]; });

    // Frame-0 pose (also the loop pose).
    tl.set(root, { scale: 0.97, filter: 'brightness(0.86)', transformOrigin: '50% 100%' }, 0);
    tl.set(pupils, { x: 7 }, 0);
    tl.set([eyesOpen, armDown], { opacity: 1 }, 0);
    tl.set([eyesClosed, armUp], { opacity: 0 }, 0);
    SHAPES.forEach(function (s) { tl.set(mouths[s], { opacity: s === 'rest' ? 1 : 0 }, 0); });

    // Lip-sync: one set per shape per change, so every frame has exactly one mouth.
    (M[sp] || []).forEach(function (e) {
      if (e.t >= end) return;
      SHAPES.forEach(function (s) { tl.set(mouths[s], { opacity: s === e.shape ? 1 : 0 }, e.t); });
    });

    // Spotlight: the speaker steps up and brightens; the listener eases back.
    speaking.forEach(function (w) {
      tl.fromTo(root, { scale: 0.97, filter: 'brightness(0.86)' }, { scale: 1, filter: 'brightness(1)', duration: 0.25, ease: 'power2.out', immediateRender: false }, w[0]);
      tl.fromTo(root, { scale: 1, filter: 'brightness(1)' }, { scale: 0.97, filter: 'brightness(0.86)', duration: 0.35, ease: 'power2.inOut', immediateRender: false }, w[1]);
    });

    // Talking head: small seeded bobs while speaking, back to neutral at the end of each turn.
    speaking.forEach(function (w) {
      var t = w[0] + 0.1;
      while (t < w[1] - 0.35) {
        var step = 0.38 + rand() * 0.22;
        tl.to(head, { rotation: (rand() - 0.5) * 7, y: -2 - rand() * 7, duration: step, ease: 'sine.inOut', svgOrigin: NECK }, t);
        t += step;
      }
      tl.to(head, { rotation: 0, y: 0, duration: 0.3, ease: 'sine.inOut', svgOrigin: NECK }, Math.max(w[0], w[1] - 0.3));
    });

    // Listener nods at the other speaker's sentence ends (not when about to answer).
    (M.sentenceEnds || []).forEach(function (s) {
      if (s.speaker === sp || s.t + 0.5 > end) return;
      if (overlaps(s.t - 0.05, s.t + 0.5, speaking)) return;
      tl.to(head, { y: 9, rotation: 2, duration: 0.16, ease: 'power2.out', svgOrigin: NECK }, s.t - 0.05);
      tl.to(head, { y: 0, rotation: 0, duration: 0.28, ease: 'power2.inOut', svgOrigin: NECK }, s.t + 0.13);
    });

    // Questions: head tilts, brows lift, palm comes up.
    (M.questions || []).forEach(function (qn) {
      if (qn.speaker !== sp) return;
      var a = qn.start, b = Math.min(end - 0.4, qn.end + 0.45);
      tl.to(wrap, { rotation: -7, duration: 0.3, ease: 'power2.out', svgOrigin: NECK }, a);
      tl.to(wrap, { rotation: 0, duration: 0.35, ease: 'power2.inOut', svgOrigin: NECK }, b);
      brows(a, b, { y: -12 });
      gesture(a + 0.05, b);
    });

    // Explaining: a hand gesture at the start of every turn long enough to carry one.
    if (o.role !== 'asker') {
      own.forEach(function (t) {
        var len = t.speechEnd - t.speechStart;
        if (len < 1.4) return;
        gesture(t.speechStart + 0.2, Math.min(t.speechEnd - 0.1, t.speechStart + 0.2 + Math.min(2.6, len * 0.6)));
        brows(t.speechStart, t.speechStart + 0.7, { y: -8 });
      });
    }

    // Expression tags from the script: [confused] [surprised] [laughs] …
    (M.expressions || []).forEach(function (x) {
      if (x.speaker !== sp) return;
      var a = x.t, b = Math.min(end - 0.4, x.t + 1.3);
      if (/confus|skeptic|doubt|hmm/.test(x.tag)) {
        tl.to(browL, { rotation: 12, y: 4, duration: 0.2, svgOrigin: '244 298' }, a).to(browL, { rotation: 0, y: 0, duration: 0.3, svgOrigin: '244 298' }, b);
        tl.to(browR, { rotation: -12, y: 4, duration: 0.2, svgOrigin: '356 298' }, a).to(browR, { rotation: 0, y: 0, duration: 0.3, svgOrigin: '356 298' }, b);
      } else if (/surpris|shock|excit|wow/.test(x.tag)) {
        brows(a, b, { y: -16 });
        tl.to(eyesOpen, { scale: 1.14, duration: 0.18, ease: 'back.out(2)', svgOrigin: '300 360' }, a).to(eyesOpen, { scale: 1, duration: 0.3, svgOrigin: '300 360' }, b);
      } else if (/laugh|chuckl|smil/.test(x.tag)) {
        tl.set(eyesOpen, { opacity: 0 }, a).set(eyesClosed, { opacity: 1 }, a).set(eyesOpen, { opacity: 1 }, b).set(eyesClosed, { opacity: 0 }, b);
      }
    });

    // Blinks every 2.5–5s, never on frame 0 and never in the last half second.
    var bt = 0.9 + rand() * 1.4;
    while (bt < end - 0.5) {
      tl.set(eyesOpen, { opacity: 0 }, bt).set(eyesClosed, { opacity: 1 }, bt);
      tl.set(eyesOpen, { opacity: 1 }, bt + 0.12).set(eyesClosed, { opacity: 0 }, bt + 0.12);
      bt += 2.5 + rand() * 2.5;
    }

    // Breathing: an even number of half-cycles so it lands back on the rest pose.
    var half = 1.6;
    var halves = Math.floor(end / half);
    if (halves % 2) halves--;
    if (halves >= 2) tl.to(body, { scaleY: 1.012, duration: half, ease: 'sine.inOut', repeat: halves - 1, yoyo: true, svgOrigin: HIPS }, 0);

    function brows(a, b, to) {
      tl.to([browL, browR], { y: to.y, duration: 0.2, ease: 'power2.out' }, a);
      tl.to([browL, browR], { y: 0, duration: 0.3, ease: 'power2.inOut' }, b);
    }

    function gesture(a, b) {
      if (b - a < 0.5) return;
      tl.set(armDown, { opacity: 0 }, a).set(armUp, { opacity: 1 }, a);
      tl.fromTo(armUp, { rotation: 14, scale: 0.94 }, { rotation: 0, scale: 1, duration: 0.24, ease: 'back.out(2.2)', svgOrigin: SHOULDER, immediateRender: false }, a);
      tl.to(armUp, { rotation: -5, duration: Math.max(0.3, (b - a - 0.3) / 2), ease: 'sine.inOut', yoyo: true, repeat: 1, svgOrigin: SHOULDER }, a + 0.25);
      tl.set(armUp, { opacity: 0, rotation: 0 }, b).set(armDown, { opacity: 1 }, b);
    }
  }

  /* Take the characters off screen for beats whose visual needs the whole frame.
   * The voice keeps playing and the rig keeps running underneath, so they come back mid-performance.
   *
   *   DuoRig.offstage(tl, ['#char-A', '#char-B', '#desk'], [[4.4, 6.76]], { mode: 'cut' })
   *
   * mode 'cut' (default) hides them on the same frame the scene cuts; 'slide' drops them below
   * the frame over `ease` seconds at the window start and brings them back up from its end.
   */
  function offstage(tl, targets, windows, o) {
    o = o || {};
    var mode = o.mode || 'cut';
    var d = o.ease || 0.35;
    windows.forEach(function (w) {
      if (mode === 'slide') {
        tl.fromTo(targets, { yPercent: 0 }, { yPercent: 115, duration: d, ease: 'power2.in', immediateRender: false }, w[0]);
        tl.fromTo(targets, { yPercent: 115 }, { yPercent: 0, duration: d, ease: 'power2.out', immediateRender: false }, w[1]);
      } else {
        tl.set(targets, { autoAlpha: 0 }, w[0]);
        tl.set(targets, { autoAlpha: 1 }, w[1]);
      }
    });
  }

  window.DuoRig = { attach: attach, offstage: offstage };
})();
