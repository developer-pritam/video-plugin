#!/usr/bin/env node
// Camera waypoints for the canvas-collage pattern: one big "world" of evidence, one continuous
// camera move across it (no hard cuts). Computes the world transform that frames each scene's
// target rect, plus a gentle drift within the scene, so the composition just plays the numbers.
//
//   node camera.mjs plan --layout layout.json --timing voice/timing.json --out camera.json [--pad 0.92] [--drift 0.04]
//
// layout.json:
//   { "world": {"width":6000,"height":9000},
//     "scenes": [ { "id":"s1", "target":{"x":300,"y":400,"w":1400,"h":2400}, "zoom":"fit"|1.4, "drift":0.05,
//                   "transition":"move"|"cut"|"whip" }, … ] }
//
// Per scene it also reports where the target lands on screen, so captions can be placed in the empty
// band instead of on top of the content, and flags beats whose target leaves most of the frame empty.
//
// camera.json (per scene): { id, start:{x,y,scale}, end:{x,y,scale}, targetCenter, fitScale, warnings }
// The composition applies it to a world layer with `transform-origin: 0 0`:
//   transform: translate(Xpx, Ypx) scale(S)
// and tweens from `start` to `end` across the scene, so the move never stops.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { done, ensureDir, fail, parseArgs } from './lib/common.mjs';

const args = parseArgs();
const VW = Number(args.vw || 1080);
const VH = Number(args.vh || 1920);
const PAD = Number(args.pad ?? 0.92); // target fills this share of the frame
const DRIFT = Number(args.drift ?? 0.04); // default zoom added across a scene

function transformFor(center, scale) {
  return { x: round(VW / 2 - center.x * scale), y: round(VH / 2 - center.y * scale), scale: round(scale, 4) };
}

function plan() {
  if (!args.layout) fail('--layout is required');
  const layout = JSON.parse(readFileSync(resolve(String(args.layout)), 'utf8'));
  const timing = args.timing ? JSON.parse(readFileSync(resolve(String(args.timing)), 'utf8')) : null;
  const world = layout.world || {};
  if (!world.width || !world.height) fail('layout.world needs width and height');

  const byId = new Map((timing?.scenes || []).map((s) => [s.id, s]));
  const out = [];
  const warnings = [];

  for (const sc of layout.scenes || []) {
    const t = sc.target;
    if (!t || !t.w || !t.h) fail(`scene ${sc.id}: target needs x, y, w, h`);
    const center = { x: t.x + t.w / 2, y: t.y + t.h / 2 };
    const fitScale = Math.min((VW * PAD) / t.w, (VH * PAD) / t.h);
    const base = sc.zoom === undefined || sc.zoom === 'fit' ? fitScale : Number(sc.zoom);
    const drift = sc.drift === undefined ? DRIFT : Number(sc.drift);
    const start = transformFor(center, base);
    const end = transformFor(center, base * (1 + drift));

    // The world must still cover the frame at this scale, or the canvas edge shows.
    const minScale = Math.max(VW / world.width, VH / world.height);
    if (base < minScale) warnings.push(`${sc.id}: scale ${round(base, 3)} is below ${round(minScale, 3)} — the world does not cover the frame (zoom in, or enlarge the world)`);
    for (const [name, tr] of [['start', start], ['end', end]]) {
      const right = tr.x + world.width * tr.scale;
      const bottom = tr.y + world.height * tr.scale;
      if (tr.x > 0 || tr.y > 0 || right < VW || bottom < VH) {
        warnings.push(`${sc.id} (${name}): camera sees past the world edge — move the target away from the border or grow the world`);
      }
    }

    const scene = byId.get(sc.id);
    // where the target sits on screen at arrival — drives caption placement and the empty-frame check
    const screen = { x: start.x + t.x * base, y: start.y + t.y * base, w: t.w * base, h: t.h * base };
    const below = VH - (screen.y + screen.h);
    const above = screen.y;
    const caption = below >= 380 ? { position: 'bottom', y: Math.round(Math.min(VH - 330, screen.y + screen.h + 60)) }
      : above >= 380 ? { position: 'top', y: Math.round(Math.max(250, screen.y - 240)) }
      : { position: 'bottom', y: VH - 450, overlaps: true }; // full-frame beat: overlay low, pill keeps it legible
    const coverage = round((screen.w * screen.h) / (VW * VH), 3);
    if (coverage < 0.34) warnings.push(`${sc.id}: target covers only ${Math.round(coverage * 100)}% of the frame — zoom in or put supporting elements around it, or the shot reads as empty`);
    out.push({
      id: sc.id,
      start,
      end,
      transition: sc.transition || 'move',
      targetCenter: { x: round(center.x), y: round(center.y) },
      screen: { x: Math.round(screen.x), y: Math.round(screen.y), w: Math.round(screen.w), h: Math.round(screen.h) },
      coverage,
      caption,
      fitScale: round(fitScale, 4),
      time: scene ? { start: scene.start, end: scene.end, duration: scene.duration } : null,
    });
  }

  // How far the camera travels between beats, in frame-widths per second: a rough motion-sickness check.
  const moves = [];
  for (let i = 1; i < out.length; i++) {
    if (out[i].transition === 'cut') continue; // a cut has no travel
    const a = out[i - 1].end;
    const b = out[i].start;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const secs = out[i].time?.duration || 2;
    moves.push({ from: out[i - 1].id, to: out[i].id, framesPerSecond: round(dist / VW / secs, 2) });
  }
  const fast = moves.filter((m) => m.framesPerSecond > 2.5);
  if (fast.length) warnings.push(`fast camera moves (>2.5 frame-widths/s): ${fast.map((m) => `${m.from}→${m.to}`).join(', ')} — place those targets closer together or hold longer`);

  const file = resolve(String(args.out || 'camera.json'));
  ensureDir(dirname(file));
  writeFileSync(file, JSON.stringify({ viewport: { width: VW, height: VH }, world, pad: PAD, scenes: out }, null, 2));
  done({ ok: true, file, scenes: out.length, moves, warnings });
}

function round(x, d = 2) {
  return Math.round(x * 10 ** d) / 10 ** d;
}

try {
  if (args._[0] === 'plan') plan();
  else fail('usage: camera.mjs plan --layout layout.json [--timing voice/timing.json] --out camera.json');
} catch (err) {
  fail(err.message);
}
