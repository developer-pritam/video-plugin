#!/usr/bin/env node
// Final packaging for a rendered reel.
//
//   node deliver.mjs --render out/build/composition/render.mp4 --out-dir out --work-dir out/build
//        [--name beagle-2] [--music track.mp3] [--music-volume 0.22] [--music-start 0] [--duck 10] [--cover-at 0] [--extras]
//
// Produces in --out-dir:
//   <name>.mp4         voice + SFX + music looped/faded, ducked under the voice (sidechain), −14 LUFS
//                      (--name = the video's short kebab name, e.g. beagle-2; default reel)
// With --extras (only when the user asks for them), also keeps in --work-dir (default: --out-dir):
//   cover.jpg          frame at --cover-at   cover-grid.jpg  center 3:4 crop (profile grid preview)
//   reel-no-music.mp4  voice + SFX only, −14 LUFS  (for adding trending audio in the app)
// Without --extras those are intermediates and are deleted once reel.mp4 is verified.
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { done, ensureDir, fail, loadEnv, log, parseArgs, probe, run } from './lib/common.mjs';

loadEnv();
const args = parseArgs();
const render = args.render && resolve(String(args.render));
const outDir = resolve(String(args['out-dir'] || '.'));
const workDir = resolve(String(args['work-dir'] || outDir));
const extras = !!args.extras;
const warnings = [];

try {
  if (!render || !existsSync(render)) fail('--render <rendered mp4> is required');
  ensureDir(outDir);
  ensureDir(workDir);
  const info = probe(render);
  if (!info?.hasVideo) fail('render has no video stream');
  if (info.width !== 1080 || info.height !== 1920) warnings.push(`render is ${info.width}x${info.height}; Instagram expects 1080x1920`);
  const duration = info.duration;

  // Reels open on an establishing title card, which is the cover. Older reels without one pass --cover-at <t>.
  let coverAt = args['cover-at'] != null ? Number(args['cover-at']) : 0;
  coverAt = Math.max(0, Math.min(coverAt, duration - 0.05));

  const cover = join(workDir, 'cover.jpg');
  const grid = join(workDir, 'cover-grid.jpg');
  ff(['-ss', String(coverAt), '-i', render, '-frames:v', '1', '-q:v', '2', cover], 'extract cover');
  ff(['-i', cover, '-vf', 'crop=1080:1440:0:240', '-q:v', '2', grid], 'grid preview');

  // 1) Bake the cover as frame 0 (thumbnail grabbers use frame 0) and normalize loudness of voice + SFX.
  const noMusic = join(workDir, 'reel-no-music.mp4');
  const baseArgs = ['-i', render, '-i', cover, '-filter_complex', "[1:v]scale=iw:ih,format=yuv420p[c];[0:v][c]overlay=0:0:enable='eq(n,0)'[v]", '-map', '[v]'];
  const videoEnc = ['-c:v', 'libx264', '-crf', '18', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-r', '30', '-movflags', '+faststart'];
  if (info.hasAudio) {
    ff([...baseArgs, '-map', '0:a', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', ...videoEnc, noMusic], 'bake cover');
  } else {
    ff([...baseArgs, ...videoEnc, noMusic], 'bake cover');
    warnings.push('render has no audio track (no voice/SFX)');
  }

  // 2) Music: loop/trim to length, fade in/out, duck under voice + SFX with a sidechain compressor.
  const reel = join(outDir, `${String(args.name || 'reel').replace(/\.mp4$/, '')}.mp4`);
  const music = args.music && resolve(String(args.music));
  let musicUsed = null;
  if (music && existsSync(music)) {
    const vol = Number(args['music-volume'] ?? 0.22);
    const start = Number(args['music-start'] ?? 0);
    const ratio = Number(args.duck ?? 10);
    const fadeOut = Math.max(0, duration - 1.5).toFixed(2);
    const musicChain = `[1:a]atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=0.4,afade=t=out:st=${fadeOut}:d=1.5,volume=${vol}[m]`;
    const filter = info.hasAudio
      ? `${musicChain};[0:a]asplit=2[vo][sc];[m][sc]sidechaincompress=threshold=0.02:ratio=${ratio}:attack=15:release=350[md];[vo][md]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[a]`
      : `${musicChain};[m]loudnorm=I=-14:TP=-1.5:LRA=11[a]`;
    ff(
      ['-i', noMusic, '-stream_loop', '-1', '-ss', String(start), '-i', music, '-filter_complex', filter, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-t', duration.toFixed(3), '-movflags', '+faststart', reel],
      'music mix',
    );
    musicUsed = { file: music, volume: vol, start, duckRatio: ratio };
  } else {
    if (music) warnings.push(`music file not found: ${music}`);
    copyFileSync(noMusic, reel);
  }

  // 3) Verify.
  const final = probe(reel);
  const frame0 = psnr(reel, cover);
  if (frame0 != null && frame0 < 30) warnings.push(`frame 0 differs from cover.jpg (PSNR ${frame0} dB)`);
  const loudness = { reel: lufs(reel), reelNoMusic: info.hasAudio && extras ? lufs(noMusic) : null };
  if (!extras) for (const f of [cover, grid, noMusic]) rmSync(f, { force: true });
  done({
    ok: true,
    files: extras ? { reel, reelNoMusic: noMusic, cover, coverGrid: grid } : { reel },
    video: { width: final?.width, height: final?.height, fps: final?.fps, duration: final?.duration, hasAudio: final?.hasAudio },
    coverAt,
    frame0Psnr: frame0,
    loudness,
    music: musicUsed,
    warnings,
  });
} catch (err) {
  fail(err.message);
}

function ff(argv, label) {
  log(label);
  const r = run('ffmpeg', ['-y', '-v', 'error', ...argv]);
  if (r.code !== 0) throw new Error(`ffmpeg ${label} failed: ${r.stderr.slice(-500)}`);
}

function lufs(file) {
  const r = run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128', '-f', 'null', '-']);
  const m = r.stderr.match(/Integrated loudness:\s*\n\s*I:\s*(-?[\d.]+) LUFS/);
  return m ? Number(m[1]) : null;
}

function psnr(video, image) {
  const r = run('ffmpeg', ['-hide_banner', '-nostats', '-i', video, '-i', image, '-lavfi', '[0:v]select=eq(n\\,0),format=yuv420p[a];[1:v]format=yuv420p[b];[a][b]psnr', '-frames:v', '1', '-f', 'null', '-']);
  const m = r.stderr.match(/average:([\d.]+|inf)/);
  if (!m) return null;
  return m[1] === 'inf' ? 99 : Math.round(Number(m[1]) * 10) / 10;
}
