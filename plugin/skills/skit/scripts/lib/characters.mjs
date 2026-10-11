// Stick-figure characters for /skit, generated as inline SVG.
//
//   stickFigure({ hair: 'messy', hairColor: '#3d2b22', shirt: '#2f6b64', skin: '#ecd3a8' })
//
// Every figure is drawn facing right, seated on a bar stool, in a 600×1100 box: head centre (300,245),
// neck (300,350), shoulders (270|330,388), hips (300,612), stool feet on y=1060. The figure on the right of
// a two-shot is mirrored by its wrapper, so "inner" parts (the gesture arm, the reaching leg) face the partner.
//
// Part contract used by assets/rig/skit-rig.js (class names, not ids, so two figures can share a page):
//   .sk-upper      torso + arms + head (breathing, scaled from the hips)
//   .sk-head-wrap  tilts from the neck        .sk-head   bobs while talking
//   .sk-eyes-open / .sk-eyes-closed / .sk-pupils / .sk-brow-l / .sk-brow-r
//   .sk-mouth-{rest,mbp,ee,aa,oh}   exactly one visible at a time
//   .sk-arm-in > .sk-fore-in        partner-side arm (shoulder 330,388 / elbow 374,506)
//   .sk-arm-out > .sk-fore-out      far arm (shoulder 270,388 / elbow 234,508)
//   .sk-shades / .sk-sweat / .sk-vein / .sk-soot / .sk-smoke   props toggled by expression tags

export const PIVOTS = {
  neck: '300 350',
  hips: '300 612',
  shoulderIn: '330 388',
  elbowIn: '374 506',
  shoulderOut: '270 388',
  elbowOut: '234 508',
  eyes: '299 232',
};

const INK = '#141414';
const HAIR = {
  // Short and tufted, a few spikes breaking the outline.
  messy: {
    front:
      'M199,236 C193,196 204,166 228,150 L222,128 L250,142 L258,116 L282,136 L300,112 L316,136 L342,118 L346,144 L372,132 L370,158 C392,176 404,204 401,232 C391,212 378,202 364,198 C368,210 366,219 358,225 C348,205 331,193 309,191 C314,203 312,211 305,217 C291,201 269,193 249,195 C254,206 251,215 242,221 C230,210 218,214 211,226 Z',
  },
  // Side-swept fringe, ponytail out the back (left, since the figure faces right).
  ponytail: {
    back: 'M226,176 C168,170 128,228 136,300 C140,340 150,372 170,388 C176,360 172,332 180,300 C190,262 208,236 236,222 Z',
    front:
      'M198,244 C192,180 234,138 302,137 C368,137 408,178 402,238 C392,214 374,198 350,190 C356,202 356,212 350,220 C330,196 300,186 268,190 C244,204 222,222 206,250 Z',
    tie: '<ellipse cx="212" cy="206" rx="15" ry="19" transform="rotate(-38 212 206)" fill="VAR" stroke="#141414" stroke-width="5"/>',
  },
  // Soft side part, a sweep of fringe to the front.
  quiff: {
    front:
      'M200,238 C190,176 232,132 300,128 C338,120 380,132 400,160 C416,186 408,214 400,234 C394,214 380,196 356,186 C340,196 312,196 284,190 C258,196 228,212 206,244 Z',
  },
};

export function stickFigure(o = {}) {
  const skin = o.skin || '#ecd3a8';
  const hairColor = o.hairColor || '#3d2b22';
  const shirt = o.shirt || '#2f6b64';
  const shirtShade = o.shirtShade || shade(shirt, -0.22);
  const stool = o.stool || { top: '#3b4f7c', side: '#2b3a5e', under: '#1f2a44', leg: '#26324c', ring: '#8e9ab8' };
  const hair = HAIR[o.hair || 'messy'] || HAIR.messy;
  const lashes = o.lashes
    ? `<path d="M226,214 L212,204 M230,226 L214,222" class="s" stroke-width="5"/>`
    : '';
  const collar = o.collar === false ? '' : `<path d="M287,379 L300,404 L313,379 Z" fill="${o.collarColor || '#f4efe4'}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`;

  return `<svg viewBox="0 0 600 1100" xmlns="http://www.w3.org/2000/svg" class="sk-figure">
  <style>.s{fill:none;stroke:${INK};stroke-linecap:round;stroke-linejoin:round}</style>
  <ellipse cx="300" cy="1064" rx="160" ry="22" fill="#000" opacity="0.22"/>
  <g class="sk-stool">
    <path d="M232,652 L208,1060 M368,652 L392,1060" stroke="${stool.under}" stroke-width="15" stroke-linecap="round"/>
    <path d="M258,656 L246,1068 M342,656 L354,1068" stroke="${stool.leg}" stroke-width="15" stroke-linecap="round"/>
    <path d="M204,898 A104,22 0 0 0 396,898" fill="none" stroke="${stool.ring}" stroke-width="10" stroke-linecap="round"/>
    <path d="M236,650 C250,720 350,720 364,650" fill="none" stroke="${stool.leg}" stroke-width="12"/>
    <ellipse cx="300" cy="650" rx="120" ry="34" fill="${stool.under}"/>
    <rect x="180" y="614" width="240" height="36" fill="${stool.side}"/>
    <ellipse cx="300" cy="614" rx="120" ry="34" fill="${stool.top}"/>
    <path d="M206,606 C240,590 300,586 352,590" fill="none" stroke="#ffffff" stroke-opacity="0.18" stroke-width="8" stroke-linecap="round"/>
  </g>
  <g class="sk-legs">
    <path d="M288,612 L198,694 L226,888" class="s" stroke-width="11"/>
    <ellipse cx="220" cy="900" rx="44" ry="23" transform="rotate(-8 220 900)" fill="${skin}" stroke="${INK}" stroke-width="7"/>
    <path d="M314,612 L428,684 L468,1026" class="s" stroke-width="11"/>
    <ellipse cx="488" cy="1038" rx="47" ry="24" transform="rotate(6 488 1038)" fill="${skin}" stroke="${INK}" stroke-width="7"/>
  </g>
  <g class="sk-upper">
    <path d="M300,338 L300,384" class="s" stroke-width="10"/>
    <path d="M266,381 Q300,371 334,381 L323,616 Q300,622 277,616 Z" fill="${shirt}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
    <path d="M300,410 L300,600" stroke="${shirtShade}" stroke-width="10" opacity="0.55"/>
    ${collar}
    <g class="sk-arm-out">
      <path d="M270,390 L234,508" class="s" stroke-width="10"/>
      <g class="sk-fore-out">
        <path d="M234,508 L246,634" class="s" stroke-width="10"/>
        <ellipse cx="248" cy="642" rx="21" ry="16" transform="rotate(30 248 642)" fill="${INK}"/>
      </g>
    </g>
    <g class="sk-head-wrap">
      <g class="sk-head">
        ${hair.back ? `<path d="${hair.back}" fill="${hairColor}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>` : ''}
        <ellipse cx="300" cy="245" rx="102" ry="98" fill="${skin}" stroke="${INK}" stroke-width="8"/>
        <path d="${hair.front}" fill="${hairColor}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
        ${hair.tie ? hair.tie.replace('VAR', o.tieColor || '#f2c14e') : ''}
        <path class="sk-brow-l" d="M236,182 Q258,172 282,180" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
        <path class="sk-brow-r" d="M318,180 Q342,172 364,182" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
        <g class="sk-eyes-open">
          <circle cx="262" cy="232" r="36" fill="#fbf8f2" stroke="${INK}" stroke-width="7"/>
          <circle cx="336" cy="232" r="36" fill="#fbf8f2" stroke="${INK}" stroke-width="7"/>
          <g class="sk-pupils">
            <circle cx="274" cy="229" r="12.5" fill="${INK}"/>
            <circle cx="348" cy="229" r="12.5" fill="${INK}"/>
          </g>
          ${lashes}
        </g>
        <g class="sk-eyes-closed" opacity="0">
          <path d="M228,238 Q262,254 296,238 M302,238 Q336,254 370,238" class="s" stroke-width="7"/>
        </g>
        <g class="sk-mouth-rest"><path d="M300,300 Q319,314 338,300" class="s" stroke-width="6"/></g>
        <g class="sk-mouth-mbp" opacity="0"><path d="M300,305 L337,305" class="s" stroke-width="6"/></g>
        <g class="sk-mouth-ee" opacity="0">
          <path d="M291,293 Q318,300 346,293 Q342,324 318,326 Q295,324 291,293 Z" fill="#fbf8f2" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
          <path d="M294,307 L343,307" class="s" stroke-width="3"/>
        </g>
        <g class="sk-mouth-aa" opacity="0">
          <path d="M295,291 Q318,296 342,291 Q344,334 318,338 Q292,334 295,291 Z" fill="#3a1a14" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
          <path d="M299,295 L338,295 L336,303 L301,303 Z" fill="#fbf8f2"/>
          <ellipse cx="319" cy="328" rx="13" ry="6" fill="#d8605a"/>
        </g>
        <g class="sk-mouth-oh" opacity="0"><ellipse cx="318" cy="311" rx="13" ry="17" fill="#3a1a14" stroke="${INK}" stroke-width="6"/></g>
        <g class="sk-shades" opacity="0">
          <path d="M222,214 L298,214 L292,252 Q262,268 232,252 Z M302,214 L378,214 L370,252 Q340,268 308,252 Z" fill="#151515" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
          <path d="M298,220 L302,220" class="s" stroke-width="8"/>
          <path d="M238,224 L256,224 M318,224 L336,224" stroke="#ffffff" stroke-opacity="0.55" stroke-width="5" stroke-linecap="round"/>
        </g>
        <g class="sk-sweat" opacity="0">
          <path d="M392,172 C380,196 374,208 382,218 C390,228 406,222 406,208 C406,198 398,186 392,172 Z" fill="#9fdcff" stroke="${INK}" stroke-width="4"/>
        </g>
        <g class="sk-soot" opacity="0">
          <ellipse cx="246" cy="286" rx="30" ry="16" fill="#1e1a18" opacity="0.75"/>
          <ellipse cx="366" cy="282" rx="22" ry="13" fill="#1e1a18" opacity="0.7"/>
          <ellipse cx="318" cy="170" rx="34" ry="12" fill="#1e1a18" opacity="0.65"/>
          <path d="M214,262 C224,256 232,264 240,258 M348,300 C356,294 364,302 372,296" class="s" stroke="#2a2420" stroke-width="5" opacity="0.6"/>
        </g>
        <g class="sk-smoke" opacity="0">
          <path d="M270,120 C250,96 290,84 270,58 C256,40 280,26 272,8" fill="none" stroke="#8b8b8b" stroke-width="12" stroke-linecap="round" opacity="0.8"/>
          <path d="M338,126 C322,104 356,92 340,66 C330,50 350,36 344,20" fill="none" stroke="#a3a3a3" stroke-width="10" stroke-linecap="round" opacity="0.7"/>
        </g>
        <g class="sk-vein" opacity="0">
          <path d="M366,150 C366,166 358,168 350,168 M384,150 C384,166 392,168 400,168 M366,194 C366,178 358,176 350,176 M384,194 C384,178 392,176 400,176" fill="none" stroke="#e0302a" stroke-width="7" stroke-linecap="round"/>
        </g>
      </g>
    </g>
    <g class="sk-arm-in">
      <path d="M330,390 L374,506" class="s" stroke-width="10"/>
      <g class="sk-fore-in">
        <path d="M374,506 L368,632" class="s" stroke-width="10"/>
        <ellipse cx="368" cy="640" rx="21" ry="16" transform="rotate(-30 368 640)" fill="${INK}"/>
      </g>
    </g>
  </g>
</svg>`;
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * (1 + amt)))));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}
