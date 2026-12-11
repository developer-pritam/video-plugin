// Real photographs as a card: a slow push-in and a cross-dissolve between frames of the same scene,
// so the motion on screen is motion that actually happened between the exposures. Use it when the
// archive has two or more frames of one event and nothing needs to be simulated.
//
// config: { cardTop, cardH, frames: ["early","late"], dissolveAt, dissolveFor, push,
//           mark: { x, y, r, label, from },      // a point in card pixels, called out after the cut
//           credit: "..." }
import { run, text, clamp, smooth, easeInOut, image, fadeWin, GOLD, W, H, DUR } from '../engine.js';

run({
  ownBg: true,
  async build(ctx) {
    const c = ctx.cfg;
    ctx.imgs = await Promise.all(c.frames.map((k) => image(ctx.assets[k])));
  },
  draw(g, t, ctx) {
    const c = ctx.cfg;
    const top = c.cardTop ?? 430, ch = c.cardH ?? 750;
    g.drawImage(ctx.bg, 0, 0);
    if (c.backdrop) {                                    // the same frame, blurred to fill the 9:16 field
      const k = W / ctx.imgs[0].width, bh = ctx.imgs[0].height * k * 2.56, bw = W * 2.56;
      g.save();
      g.filter = 'blur(46px) brightness(0.6) saturate(1.35)';
      g.drawImage(ctx.imgs[0], W / 2 - bw / 2, top + ch / 2 - bh / 2, bw, bh);
      g.restore();
      const sh = g.createLinearGradient(0, 0, 0, H);
      sh.addColorStop(0, 'rgba(4,6,13,0.62)');
      sh.addColorStop(0.22, 'rgba(4,6,13,0.2)');
      sh.addColorStop(0.72, 'rgba(4,6,13,0.38)');
      sh.addColorStop(1, 'rgba(4,6,13,0.8)');
      g.fillStyle = sh;
      g.fillRect(0, 0, W, H);
    }
    const s = 1 + (c.push ?? 0.07) * easeInOut(t / DUR);
    const dw = W * s, dh = ch * s;
    const dx = W / 2 - dw / 2, dy = top + ch / 2 - dh / 2;

    g.save();
    g.beginPath();
    g.rect(0, top, W, ch);
    g.clip();
    if (c.grade) g.filter = c.grade;
    g.drawImage(ctx.imgs[0], dx, dy, dw, dh);
    const a = smooth((t - c.dissolveAt) / (c.dissolveFor ?? 0.35));
    if (a > 0) {
      g.globalAlpha = a;
      g.drawImage(ctx.imgs[1], dx, dy, dw, dh);
      g.globalAlpha = 1;
    }
    g.filter = 'none';
    // where the subject was in the earlier frame, once the later one is up
    if (c.mark) {
      const ma = fadeWin(t, [c.mark.from, null], 0.5) * clamp(a * 1.5);
      if (ma > 0) {
        const mx = dx + c.mark.x * s, my = dy + c.mark.y * s, r = (c.mark.r ?? 34) * s;
        g.save();
        g.globalAlpha = ma * 0.85;
        g.strokeStyle = GOLD;
        g.lineWidth = 2;
        g.setLineDash([6, 7]);
        g.beginPath();
        g.arc(mx, my, r, 0, Math.PI * 2);
        g.stroke();
        g.restore();
        text(g, c.mark.label, mx + r + 16, my + 8, { size: 25, weight: 600, align: 'left', color: GOLD, alpha: ma, shadow: true });
      }
    }
    g.restore();

    g.save();
    g.globalAlpha = 0.14;
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1.5;
    g.strokeRect(0.75, top + 0.75, W - 1.5, ch - 1.5);
    g.restore();
    if (c.credit) text(g, c.credit, W / 2, top + ch + 40, { size: 20, weight: 500, color: 'rgba(165,173,201,0.8)' });
  },
});
