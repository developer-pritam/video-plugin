// Flat vector sets for /skit, drawn as one 1080×1920 SVG (the "world" the camera moves over).
//
//   const set = scene('cafe');   // { svg, seats: { A: { x, top, scale }, B: {...} }, far? }
//
// A set may also return `far`: a backdrop SVG drawn behind `svg` (which is then transparent where the sky
// shows). The builder puts far-away effects (explosions, jets, smoke) between the two, so they happen
// behind the scenery instead of on top of it.
//
// Seats are where each stool-sitting figure goes in the wide shot: x = the figure's centre line,
// top = where its 600×1100 box starts, scale = box → world. A sits left facing right, B right facing left.
// Every set keeps the same seat geometry so camera framing works unchanged across sets.

const SEATS = { A: { x: 290, top: 488, scale: 0.82 }, B: { x: 790, top: 488, scale: 0.82 } };

export const SCENES = { cafe, border };

export function scene(name) {
  const fn = SCENES[name];
  if (!fn) throw new Error(`unknown scene "${name}" (have: ${Object.keys(SCENES).join(', ')})`);
  const out = fn();
  return typeof out === 'string' ? { svg: out, seats: SEATS } : { ...out, seats: SEATS };
}

function cafe() {
  const wood = '#6b4430';
  const lamps = [180, 540, 900]
    .map(
      (x) => `
    <circle cx="${x}" cy="330" r="260" fill="url(#glow)"/>
    <path d="M${x},0 L${x},244" stroke="#1b1b1b" stroke-width="4"/>
    <path d="M${x - 66},312 C${x - 62},262 ${x - 34},242 ${x},242 C${x + 34},242 ${x + 62},262 ${x + 66},312 Z" fill="#d99a3e"/>
    <path d="M${x - 66},312 L${x + 66},312" stroke="#b07a2c" stroke-width="6"/>
    <ellipse cx="${x}" cy="316" rx="30" ry="10" fill="#fff4cf"/>`,
    )
    .join('');

  // Chalk "writing": rows of short strokes, no real text.
  const chalkRows = [];
  const rng = seeded(7);
  for (let r = 0; r < 6; r++) {
    const y = 452 + r * 34;
    let x = 372;
    const end = 700 - (r % 2) * 40;
    while (x < end - 30) {
      const w = 18 + rng() * 46;
      chalkRows.push(`<path d="M${x.toFixed(0)},${y} L${(x + w).toFixed(0)},${y + (rng() - 0.5) * 3}"/>`);
      x += w + 12;
    }
    chalkRows.push(`<path d="M${end + 6},${y} L${end + 34},${y}" stroke="#f2c14e"/>`);
  }

  const mug = (x, y, body, s = 1) => `
    <g transform="translate(${x} ${y}) scale(${s})">
      <path d="M26,10 C44,10 46,34 26,36" fill="none" stroke="${shadeHex(body, -0.25)}" stroke-width="7"/>
      <rect x="-26" y="0" width="52" height="46" rx="8" fill="${body}"/>
      <rect x="-26" y="0" width="52" height="9" rx="4" fill="${shadeHex(body, 0.18)}"/>
    </g>`;
  const jar = (x, y, fill, h = 70) => `
    <g transform="translate(${x} ${y})">
      <rect x="-24" y="${-h}" width="48" height="${h}" rx="10" fill="${fill}"/>
      <rect x="-24" y="${-h}" width="48" height="${h}" rx="10" fill="#dff1ea" opacity="0.28"/>
      <rect x="-20" y="${-h - 12}" width="40" height="14" rx="4" fill="#3a2a22"/>
      <rect x="-14" y="${-h + 22}" width="28" height="22" rx="3" fill="#efe6d2" opacity="0.9"/>
    </g>`;
  const plant = (x, y) => `
    <g transform="translate(${x} ${y})">
      <path d="M0,-40 C-30,-80 -60,-90 -70,-120 C-40,-118 -10,-96 0,-50 C6,-100 30,-130 60,-136 C56,-100 30,-70 4,-40 Z" fill="#5f9a5a"/>
      <path d="M0,-40 C-10,-90 0,-130 20,-160 C30,-120 20,-80 4,-40 Z" fill="#4d8449"/>
      <path d="M-30,-44 L30,-44 L22,0 L-22,0 Z" fill="#c9683f"/>
    </g>`;
  const plates = (x, y) =>
    [0, 1, 2, 3, 4]
      .map((i) => `<rect x="${x - 50}" y="${y - 10 - i * 11}" width="100" height="9" rx="4" fill="${i % 2 ? '#e9e2d4' : '#d8d0c0'}"/>`)
      .join('');

  const shelf = (x1, x2, y) => `
    <rect x="${x1}" y="${y}" width="${x2 - x1}" height="20" fill="${wood}"/>
    <rect x="${x1}" y="${y + 20}" width="${x2 - x1}" height="8" fill="#000" opacity="0.18"/>`;

  const panels = [0, 1, 2, 3, 4, 5]
    .map((i) => `<rect x="${24 + i * 176}" y="930" width="152" height="270" rx="6" fill="none" stroke="#5f3c28" stroke-width="7"/>`)
    .join('');
  const boards = Array.from({ length: 12 }, (_, i) => `<path d="M${i * 92 + 46},70 L${i * 92 + 46},860" stroke="#34503f" stroke-width="4"/>`).join('');
  const floorLines = [1300, 1350, 1420, 1510, 1630, 1780].map((y) => `<path d="M0,${y} L1080,${y}" stroke="#41352f" stroke-width="5"/>`).join('');
  const seams = [
    [180, 1260, 1300], [640, 1260, 1300], [420, 1300, 1350], [900, 1300, 1350], [120, 1350, 1420], [700, 1350, 1420],
    [360, 1420, 1510], [980, 1420, 1510], [200, 1510, 1630], [760, 1510, 1630], [480, 1630, 1780], [60, 1780, 1920], [840, 1780, 1920],
  ].map(([x, a, b]) => `<path d="M${x},${a} L${x},${b}" stroke="#41352f" stroke-width="5"/>`).join('');

  return `<svg viewBox="0 0 1080 1920" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
  <defs>
    <radialGradient id="glow"><stop offset="0" stop-color="#ffd98f" stop-opacity="0.42"/><stop offset="1" stop-color="#ffd98f" stop-opacity="0"/></radialGradient>
    <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#584840"/><stop offset="1" stop-color="#3a2f2b"/></linearGradient>
    <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34503f"/><stop offset="1" stop-color="#46674f"/></linearGradient>
  </defs>
  <rect width="1080" height="880" fill="url(#wall)"/>
  ${boards}
  <rect width="1080" height="70" fill="#243629"/>
  ${lamps}

  <!-- menu board -->
  <rect x="330" y="360" width="420" height="300" rx="12" fill="${wood}"/>
  <rect x="346" y="376" width="388" height="268" rx="6" fill="#26302c"/>
  <path d="M400,414 C430,400 470,420 500,408 C530,398 560,418 600,406 C630,398 660,414 680,408" fill="none" stroke="#f4efe4" stroke-width="7" stroke-linecap="round" opacity="0.9"/>
  <g fill="none" stroke="#f4efe4" stroke-width="5" stroke-linecap="round" opacity="0.62">${chalkRows.join('')}</g>
  <g fill="none" stroke="#f4efe4" stroke-width="4" stroke-linecap="round" opacity="0.7">
    <path d="M662,592 L700,592 L694,626 L668,626 Z M700,600 C714,600 714,616 698,616"/>
    <path d="M672,580 C666,570 678,566 672,556 M688,580 C682,570 694,566 688,556"/>
  </g>

  <!-- shelves -->
  ${shelf(24, 300, 470)}${shelf(24, 300, 660)}${shelf(780, 1056, 470)}${shelf(780, 1056, 660)}
  ${mug(70, 424, '#e9e2d4')}${mug(140, 424, '#d86a4a')}${mug(210, 424, '#f2c14e')}${jar(270, 470, '#6b4430', 64)}
  ${jar(64, 660, '#4a2e22', 80)}${jar(126, 660, '#8a5a3b', 64)}${plant(230, 660)}
  ${plant(830, 470)}${mug(930, 424, '#9cc2b8')}${mug(1000, 424, '#e9e2d4')}
  ${plates(850, 660)}${jar(948, 660, '#4a2e22', 76)}${jar(1012, 660, '#c98e5b', 60)}

  <!-- bar counter the stools stand in front of -->
  <rect x="0" y="850" width="1080" height="46" fill="#c98e5b"/>
  <rect x="0" y="850" width="1080" height="8" fill="#e0a877"/>
  <rect x="0" y="896" width="1080" height="12" fill="#8d5c38"/>
  <rect x="0" y="908" width="1080" height="332" fill="#7a4f35"/>
  ${panels}
  <path d="M0,1182 L1080,1182" stroke="#d6a24a" stroke-width="12"/>
  <path d="M130,1182 L130,1240 M540,1182 L540,1240 M950,1182 L950,1240" stroke="#b8862f" stroke-width="8"/>
  <rect x="0" y="1226" width="1080" height="34" fill="#553524"/>

  <!-- on the counter -->
  ${mug(118, 804, '#f4efe4', 1.1)}
  <path d="M86,852 L182,852" stroke="#d8d0c0" stroke-width="8" stroke-linecap="round"/>
  ${mug(962, 804, '#d86a4a', 1.1)}
  <path d="M930,852 L1026,852" stroke="#d8d0c0" stroke-width="8" stroke-linecap="round"/>
  <g transform="translate(540 850)">
    <path d="M-70,0 L70,0 L58,-12 L-58,-12 Z" fill="#d8d0c0"/>
    <path d="M-60,-12 C-60,-100 60,-100 60,-12 Z" fill="#dff1ea" opacity="0.35" stroke="#f4efe4" stroke-opacity="0.6" stroke-width="4"/>
    <path d="M-40,-14 C-36,-44 -4,-44 0,-14 Z M4,-14 C8,-38 36,-38 40,-14 Z" fill="#d99a3e"/>
    <circle cx="0" cy="-94" r="7" fill="#f4efe4"/>
  </g>

  <!-- floor -->
  <rect x="0" y="1260" width="1080" height="660" fill="url(#floor)"/>
  ${floorLines}${seams}
</svg>`;
}

// A roadside chai stall at the India–Pakistan border at dusk: sky and hills (far), then the fence, the two
// gates with their flags, the stall counter and the dirt ground. The POV card hides world y < ~520, so
// everything that matters (flags, gate tops, the sky the explosions use) sits in the 520–850 band.
// Flag groups carry class "set-flag" + data-pole="x y" so the builder can make them flutter.
function border() {
  const rng = seeded(11);
  const far = `<svg viewBox="0 0 1080 1920" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
  <defs>
    <linearGradient id="bsky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1c2248"/><stop offset="0.45" stop-color="#4a3868"/>
      <stop offset="0.72" stop-color="#b4566a"/><stop offset="0.86" stop-color="#ef8f55"/><stop offset="1" stop-color="#f7b867"/>
    </linearGradient>
    <radialGradient id="bsun"><stop offset="0" stop-color="#fff0c4"/><stop offset="0.35" stop-color="#ffd27a" stop-opacity="0.9"/><stop offset="1" stop-color="#ffb35c" stop-opacity="0"/></radialGradient>
    <linearGradient id="bwar" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3a0e12"/><stop offset="0.6" stop-color="#8f2414"/><stop offset="1" stop-color="#ff6a1f"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="880" fill="url(#bsky)"/>
  <circle cx="540" cy="708" r="190" fill="url(#bsun)"/>
  <rect id="sky-war" width="1080" height="880" fill="url(#bwar)" opacity="0"/>
  <path d="M0,690 C90,660 170,672 250,650 C330,628 400,664 470,652 C560,636 640,668 720,648 C800,628 880,660 960,642 C1010,632 1050,646 1080,640 L1080,880 L0,880 Z" fill="#6a4062"/>
  <path d="M0,728 C120,706 220,720 330,704 C450,688 560,716 680,700 C800,684 920,712 1080,696 L1080,880 L0,880 Z" fill="#4c3150"/>
</svg>`;

  const ground = `<path d="M0,752 C200,744 400,750 540,746 C700,742 880,750 1080,744 L1080,880 L0,880 Z" fill="#a07a52"/>
  <path d="M0,790 C260,782 520,792 780,784 C900,780 1000,786 1080,782 L1080,880 L0,880 Z" fill="#8c6844"/>`;

  // Border fence: posts + three strands of barbed wire, broken where the two gates stand.
  const posts = [];
  for (let x = 12; x < 1080; x += 70) if (x < 360 || x > 720) posts.push(`<rect x="${x}" y="682" width="9" height="130" fill="#3a3036"/>`);
  const wire = [704, 732, 760]
    .map((y) => {
      const seg = (a, b) => {
        let d = `M${a},${y}`;
        const barbs = [];
        for (let x = a + 18; x < b; x += 26) {
          d += ` L${x},${y + (rng() - 0.5) * 3}`;
          barbs.push(`M${x - 5},${y - 5} L${x + 5},${y + 5} M${x + 5},${y - 5} L${x - 5},${y + 5}`);
        }
        return `<path d="${d} L${b},${y}" fill="none" stroke="#3a3036" stroke-width="3"/><path d="${barbs.join(' ')}" stroke="#3a3036" stroke-width="2.5"/>`;
      };
      return seg(0, 368) + seg(712, 1080);
    })
    .join('');

  // Two ceremonial gates, one per side, a gap (the zero line) between them.
  const gate = (x0, band) => `
    <g>
      <rect x="${x0}" y="598" width="26" height="214" fill="#efe3cc" stroke="#3a3036" stroke-width="4"/>
      <rect x="${x0 + 124}" y="598" width="26" height="214" fill="#efe3cc" stroke="#3a3036" stroke-width="4"/>
      <rect x="${x0 - 8}" y="590" width="166" height="18" rx="3" fill="#efe3cc" stroke="#3a3036" stroke-width="4"/>
      <rect x="${x0 - 8}" y="608" width="166" height="9" fill="${band}"/>
      <path d="M${x0 + 26},640 L${x0 + 124},640 M${x0 + 26},770 L${x0 + 124},770" stroke="#5a4c50" stroke-width="6"/>
      <path d="${Array.from({ length: 7 }, (_, i) => `M${x0 + 38 + i * 13},640 L${x0 + 38 + i * 13},770`).join(' ')}" stroke="#5a4c50" stroke-width="4"/>
    </g>`;
  const chakra = Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 12;
    return `M${(60 + 9 * Math.cos(a)).toFixed(1)},${(40 + 9 * Math.sin(a)).toFixed(1)} L${(60 - 9 * Math.cos(a)).toFixed(1)},${(40 - 9 * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
  const star = (cx, cy, r) =>
    Array.from({ length: 10 }, (_, i) => {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? r * 0.42 : r;
      return `${i ? 'L' : 'M'}${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`;
    }).join(' ') + ' Z';
  // Flags are 120×80, hoist at the pole, both flying right (one wind).
  const indiaFlag = `<g class="set-flag" data-pole="0 0" transform="translate(386 534)">
      <rect width="120" height="27" fill="#ff9933"/><rect y="27" width="120" height="26" fill="#ffffff"/><rect y="53" width="120" height="27" fill="#138808"/>
      <circle cx="60" cy="40" r="10" fill="none" stroke="#000080" stroke-width="2.5"/><path d="${chakra}" stroke="#000080" stroke-width="1.4"/>
      <rect width="120" height="80" fill="none" stroke="#3a3036" stroke-width="2" opacity="0.5"/>
    </g>`;
  const pakFlag = `<g class="set-flag" data-pole="0 0" transform="translate(586 534)">
      <rect width="120" height="80" fill="#01411c"/><rect width="30" height="80" fill="#ffffff"/>
      <circle cx="76" cy="41" r="22" fill="#ffffff"/><circle cx="83" cy="35" r="19" fill="#01411c"/>
      <path d="${star(90, 30, 8)}" fill="#ffffff"/>
      <rect width="120" height="80" fill="none" stroke="#3a3036" stroke-width="2" opacity="0.5"/>
    </g>`;
  const pole = (x) => `<rect x="${x - 3}" y="524" width="6" height="288" fill="#8d8f96"/><circle cx="${x}" cy="522" r="6" fill="#d9b24a"/>`;

  // Stall: bamboo poles with marigold strings, a steel counter, a chai pot on a stove, cutting-chai glasses.
  const bamboo = (x) => `<rect x="${x - 13}" y="0" width="26" height="1262" fill="#c9a25a"/>
    ${[160, 420, 700, 980, 1180].map((y) => `<rect x="${x - 14}" y="${y}" width="28" height="7" fill="#a47f3c"/>`).join('')}`;
  const marigolds = (x) =>
    Array.from({ length: 7 }, (_, i) => `<circle cx="${x + (i % 2 ? 4 : -4)}" cy="${538 + i * 26}" r="13" fill="${i % 2 ? '#f59e1b' : '#f2c14e'}" stroke="#b86b0c" stroke-width="3"/>`).join('');
  const glass = (x) => `
    <g transform="translate(${x} 850)">
      <path d="M-17,-52 L17,-52 L13,0 L-13,0 Z" fill="#e8f3f4" opacity="0.55" stroke="#f7fbfb" stroke-width="3"/>
      <path d="M-15,-36 L15,-36 L13,0 L-13,0 Z" fill="#b8692e"/>
      <path d="M-15,-36 L15,-36 L15,-40 L-15,-40 Z" fill="#e9c9a0"/>
    </g>`;
  const jar = (x) => `
    <g transform="translate(${x} 850)">
      <rect x="-34" y="-104" width="68" height="104" rx="12" fill="#dff1ea" opacity="0.4" stroke="#f4efe4" stroke-width="3"/>
      ${[0, 1, 2, 3].map((i) => `<rect x="-24" y="${-26 - i * 20}" width="48" height="15" rx="4" fill="${i % 2 ? '#d99a52' : '#c98640'}"/>`).join('')}
      <rect x="-28" y="-118" width="56" height="16" rx="5" fill="#b8322a"/>
    </g>`;
  const pot = `
    <g transform="translate(540 850)">
      <rect x="-86" y="-22" width="172" height="22" rx="4" fill="#26262b"/>
      <path d="M-58,-22 L-58,-30 L58,-30 L58,-22" fill="#1b1b1f"/>
      <path d="M-40,-30 C-30,-40 30,-40 40,-30 Z" fill="#3aa0ff" opacity="0.8"/>
      <path d="M-66,-34 L66,-34 L60,-104 L-60,-104 Z" fill="#c7ccd1" stroke="#6d737a" stroke-width="4" stroke-linejoin="round"/>
      <path d="M-60,-104 L60,-104" stroke="#e7ebee" stroke-width="8"/>
      <ellipse cx="0" cy="-104" rx="58" ry="10" fill="#b36a31"/>
      <path d="M-50,-88 L-50,-44" stroke="#ffffff" stroke-opacity="0.35" stroke-width="7" stroke-linecap="round"/>
      <path d="M-20,-120 C-34,-140 -6,-150 -20,-172 M14,-122 C0,-142 28,-152 14,-176" fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-width="7" stroke-linecap="round"/>
    </g>`;
  const pebbles = Array.from({ length: 26 }, () => {
    const x = rng() * 1080;
    const y = 1300 + rng() * 600;
    return `<ellipse cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" rx="${(8 + rng() * 14).toFixed(0)}" ry="${(4 + rng() * 6).toFixed(0)}" fill="#5e4430" opacity="0.55"/>`;
  }).join('');

  const svg = `<svg viewBox="0 0 1080 1920" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
  <defs>
    <linearGradient id="bground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8d6a48"/><stop offset="1" stop-color="#5f4631"/></linearGradient>
    <linearGradient id="bsteel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e4e8eb"/><stop offset="1" stop-color="#9aa1a8"/></linearGradient>
  </defs>
  ${ground}
  ${posts.join('')}${wire}
  ${gate(368, '#ff9933')}${gate(562, '#01411c')}
  <path d="M540,752 L540,850" stroke="#f4efe4" stroke-width="8" stroke-dasharray="14 10"/>
  ${pole(386)}${pole(586)}
  ${indiaFlag}${pakFlag}

  ${bamboo(26)}${bamboo(1054)}
  ${marigolds(26)}${marigolds(1054)}

  <!-- counter -->
  <rect x="0" y="850" width="1080" height="44" fill="url(#bsteel)"/>
  <rect x="0" y="894" width="1080" height="12" fill="#6d737a"/>
  <rect x="0" y="906" width="1080" height="334" fill="#2f7f86"/>
  ${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<path d="M${60 + i * 120},906 L${60 + i * 120},1240" stroke="#26686e" stroke-width="6"/>`).join('')}
  <rect x="330" y="960" width="420" height="150" rx="18" fill="#f6ecd4" stroke="#b8322a" stroke-width="8"/>
  <text x="540" y="1058" text-anchor="middle" font-family="'Kohinoor Devanagari','Noto Sans Devanagari','Geeza Pro','Noto Naskh Arabic',sans-serif" font-size="66" font-weight="700" fill="#b8322a">चाय · چائے</text>
  <path d="M0,1226 L1080,1226" stroke="#1f5a5f" stroke-width="28"/>
  ${jar(74)}${glass(176)}${pot}${glass(904)}${jar(1006)}

  <!-- ground -->
  <rect x="0" y="1240" width="1080" height="680" fill="url(#bground)"/>
  ${pebbles}
</svg>`;
  return { svg, far };
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shadeHex(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * (1 + amt)))));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}
