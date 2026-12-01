// 隨筆花園：動態天候背景主題註冊庫
// 每款主題為自包含物件：{ sky, css?, thumbSvg, mount(scope), onScreenChange?(screen, scope) }
// 雙軌支援：複雜客製劇本註冊於 BG_THEMES；一般靜態圖或通用粒子效果可直接定義於 catalog.json bgThemes。

// 將含濾鏡／漸層的靜態 SVG 轉為單一 Data URI，讓瀏覽器只光柵化一次並於多粒子間共用同一張 GPU 貼圖
function svgToDataUri(svg) {
  return 'data:image/svg+xml,' + encodeURIComponent(svg.trim().replace(/\s+/g, ' '));
}

function withAssetVer(url, ver) {
  if (!url || !ver) return url;
  if (/^(data:|https?:)/i.test(url) || url.includes('?')) return url;
  return `${url}?v=${ver}`;
}

// =========================================================================
// 1. 可選共用原語函式（純函式 helper，主題可自由決定是否呼叫）
// =========================================================================

/**
 * 飄浮雲朵引擎原語（morning / sunset 共用）：
 * - 預編譯雲朵貼圖複用（零執行期 SVG 濾鏡重繪）
 * - 3 朵初始雲以負 animation-delay 立即展開於畫面 22% / 58% / 85%
 * - 第 4、5 朵雲依負反饋機率幾何分佈單次排程進場，到齊後零常駐計時器
 */
export function mountCloudDrift(scope, { cloudUri, baseW = 320, baseH = 180, pad = 24, backdropHtml = '' }) {
  if (backdropHtml) scope.setBackHtml(backdropHtml);

  const paddedW = baseW + pad * 2;
  const paddedH = baseH + pad * 2;

  const spawnOne = (initialOffsetPercent = null) => {
    const el = scope.createElement('div', 'absolute pointer-events-none');
    if (!el) return;
    el.id = scope.uid('c');

    const normY = Math.max(14, Math.min(64, scope.normal(38.0, 9.5)));
    const zDist = scope.prng();
    const scale = 0.28 + zDist * 0.16;
    const opacity = (0.70 + zDist * 0.25).toFixed(3);
    const isForeground = zDist > 0.72; // 近景蓋過花園島上方
    const duration = 22 + (1.0 - zDist) * 16 + scope.prng() * 4;
    const delaySec = initialOffsetPercent !== null ? -(initialOffsetPercent * duration) : 0;

    if (el.style) {
      el.style.top = normY + '%';
      el.style.left = '0px';
      el.style.zIndex = isForeground ? '30' : '5';
      el.style.willChange = 'transform';
      el.style.animation = `cloudFloatLeftToRight ${duration.toFixed(2)}s linear infinite ${delaySec.toFixed(2)}s both`;
    }

    const w = (paddedW * scale).toFixed(1);
    const h = (paddedH * scale).toFixed(1);
    const m = (-pad * scale).toFixed(1);
    el.innerHTML = `<img src="${cloudUri}" alt="" decoding="async" class="block pointer-events-none select-none" style="width:${w}px;height:${h}px;margin:${m}px 0 0 ${m}px;max-width:none;opacity:${opacity};"/>`;

    if (isForeground) scope.appendFore(el);
    else scope.appendBack(el);

    scope.on(el, 'animationiteration', () => {
      const nextY = Math.max(14, Math.min(64, scope.normal(38.0, 9.5)));
      if (el.style) el.style.top = nextY + '%';
    });
  };

  // 初始預熱 3 朵雲
  spawnOne(0.22);
  spawnOne(0.58);
  spawnOne(0.85);

  // 原每 0.5s 負反饋機率 P = max(0, 0.20 - 0.04 * count)：count=3 時 P=0.08，count=4 時 P=0.04，count=5 時 P=0
  // 直接以幾何分佈取樣精確等待時間排程第 4、5 朵雲，免除永久 500ms 空轉 setInterval
  const sampleGeomMs = (p) => {
    const u = Math.min(0.999999, scope.prng());
    return (1 + Math.floor(Math.log(1 - u) / Math.log(1 - p))) * 500;
  };
  const wait4 = sampleGeomMs(0.08);
  const wait5 = wait4 + sampleGeomMs(0.04);
  scope.after(wait4, () => spawnOne(null));
  scope.after(wait5, () => spawnOne(null));
}

/**
 * 動態隨機閃爍微粒池原語（固定節點池複用 Object Pool）：
 * 節點只建立一次，animationend 時原地更新座標／尺寸／快取貼圖並重播動畫，執行期零 DOM 增刪與零 SVG 重解析
 */
export function mountTwinklePool(scope, {
  layer = 'back',
  poolSize = 14,
  staggerMs = 200,
  respawnRange = [100, 500],
  leftRange = [6, 90],
  topRange = [5, 63],
  durRange = [2.4, 5.0],
  nodeClass = 'dynamic-star-node',
  render
}) {
  const append = layer === 'fore' ? (el) => scope.appendFore(el) : (el) => scope.appendBack(el);

  const placeAndPlay = (el) => {
    const left = leftRange[0] + scope.prng() * (leftRange[1] - leftRange[0]);
    const top = topRange[0] + scope.prng() * (topRange[1] - topRange[0]);
    const dur = durRange[0] + scope.prng() * (durRange[1] - durRange[0]);
    const spec = render(scope);

    if (el.style) {
      el.style.left = left + '%';
      el.style.top = top + '%';
      if (spec && typeof spec === 'object' && spec.size) {
        el.style.width = spec.size + 'px';
        el.style.height = spec.size + 'px';
      }
      el.style.animation = 'none';
      if (typeof el.offsetWidth === 'number') void el.offsetWidth;
      el.style.animation = '';
      el.style.animationDuration = dur + 's';
    }

    if (typeof spec === 'string') {
      el.innerHTML = scope.scopeSvg(spec);
    } else if (spec && el.firstElementChild) {
      const img = el.firstElementChild;
      img.src = spec.src;
      img.style.width = spec.boxPx + 'px';
      img.style.height = spec.boxPx + 'px';
      img.style.margin = spec.marginPx + 'px';
    }
  };

  for (let i = 0; i < poolSize; i++) {
    scope.after(i * staggerMs, () => {
      const el = scope.createElement(
        'div',
        nodeClass,
        '<img alt="" decoding="async" class="block pointer-events-none select-none" style="max-width:none;"/>'
      );
      if (!el) return;
      placeAndPlay(el);

      scope.on(el, 'animationend', () => {
        if (el.style) el.style.animation = 'none';
        const delay = respawnRange[0] + scope.prng() * (respawnRange[1] - respawnRange[0]);
        scope.after(delay, () => placeAndPlay(el));
      });

      append(el);
    });
  }
}

/**
 * 宣告式飄落精靈原語（花瓣、落葉、雪片等）：使用 scope.prng() 確定性分布並依 fgRatio 分層
 */
export function mountFallingSprites(scope, {
  sprite,
  count = 16,
  sizeRange = [12, 22],
  durRange = [9, 16],
  swayPx = 16,
  spin = true,
  fgRatio = 0.33
} = {}) {
  if (!sprite) return;
  const n = Math.max(1, Number(count) || 16);
  const minS = Number(sizeRange[0] ?? 12);
  const maxS = Number(sizeRange[1] ?? 22);
  const minD = Number(durRange[0] ?? 9);
  const maxD = Number(durRange[1] ?? 16);
  const foreList = [];
  const backList = [];

  for (let i = 0; i < n; i++) {
    const left = (4 + scope.prng() * 92).toFixed(1) + '%';
    const size = (minS + scope.prng() * (maxS - minS)).toFixed(1);
    const dur = (minD + scope.prng() * (maxD - minD)).toFixed(2);
    const del = (-scope.prng() * Number(dur)).toFixed(2);
    const swayDur = (3.4 + scope.prng() * 1.8).toFixed(2);
    const spinDur = (12 + scope.prng() * 10).toFixed(1);
    const item = { left, size, dur, del, swayDur, spinDur };
    if (scope.prng() < fgRatio) foreList.push(item);
    else backList.push(item);
  }

  const renderList = (list) => list.map((it) => {
    const imgHtml = `<img src="${sprite}" alt="" decoding="async" class="block pointer-events-none select-none" style="width:${it.size}px;height:${it.size}px;object-fit:contain;max-width:none;"/>`;
    const inner = spin
      ? `<div class="bg-decl-spin" style="width:${it.size}px;height:${it.size}px;--spin-dur:${it.spinDur}s;">${imgHtml}</div>`
      : imgHtml;
    return `
      <div class="bg-decl-fall-wrap" style="left:${it.left};--fall-dur:${it.dur}s;--fall-del:${it.del}s;">
        <div class="bg-decl-sway-wrap" style="--sway-x:${swayPx}px;--sway-dur:${it.swayDur}s;--sway-del:${it.del}s;">
          ${inner}
        </div>
      </div>`;
  }).join('');

  if (foreList.length) scope.setForeHtml(renderList(foreList));
  if (backList.length) scope.setBackHtml(renderList(backList));
}

/**
 * 宣告式上升精靈原語（泡泡、天燈、光塵等）
 */
export function mountRisingSprites(scope, {
  sprite,
  count = 10,
  sizeRange = [20, 40],
  durRange = [10, 15],
  risePx = 620,
  fgRatio = 0.33
} = {}) {
  if (!sprite) return;
  const n = Math.max(1, Number(count) || 10);
  const minS = Number(sizeRange[0] ?? 20);
  const maxS = Number(sizeRange[1] ?? 40);
  const minD = Number(durRange[0] ?? 10);
  const maxD = Number(durRange[1] ?? 15);
  const foreList = [];
  const backList = [];

  for (let i = 0; i < n; i++) {
    const left = (6 + scope.prng() * 88).toFixed(1) + '%';
    const size = (minS + scope.prng() * (maxS - minS)).toFixed(1);
    const dur = (minD + scope.prng() * (maxD - minD)).toFixed(2);
    const del = (-scope.prng() * Number(dur)).toFixed(2);
    const item = { left, size, dur, del };
    if (scope.prng() < fgRatio) foreList.push(item);
    else backList.push(item);
  }

  const renderList = (list) => list.map((it) => `
    <div class="bg-decl-rise-wrap" style="left:${it.left};bottom:-60px;--dur:${it.dur}s;--del:${it.del}s;--rise-h:-${Math.abs(Number(risePx) || 620)}px;">
      <div class="bg-decl-wobble-wrap" style="width:${it.size}px;height:${it.size}px;">
        <img src="${sprite}" alt="" decoding="async" class="block pointer-events-none select-none" style="width:${it.size}px;height:${it.size}px;object-fit:contain;max-width:none;"/>
      </div>
    </div>`).join('');

  if (foreList.length) scope.setForeHtml(renderList(foreList));
  if (backList.length) scope.setBackHtml(renderList(backList));
}

// =========================================================================
// 2. 預編譯貼圖資源（模組載入時建立一次，所有實例共用單一 GPU 貼圖）
// =========================================================================

const MORNING_CLOUD_URI = svgToDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="-24 -24 368 228">
    <defs>
      <linearGradient id="cg" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="65%" stop-color="#f0f6f9"/>
        <stop offset="100%" stop-color="#d4e3eb"/>
      </linearGradient>
      <filter id="cf" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur in="SourceGraphic" stdDeviation="3.8" result="softEdge"/>
        <feDropShadow dx="0" dy="5" stdDeviation="4.5" flood-color="#2a5368" flood-opacity="0.14"/>
      </filter>
    </defs>
    <g filter="url(#cf)">
      <path d="M 55 135 C 25 135, 12 115, 20 95 C 15 72, 38 52, 62 56 C 78 28, 115 18, 145 28 C 170 10, 212 14, 232 40 C 260 30, 290 52, 295 80 C 318 90, 322 118, 305 135 Z" fill="url(#cg)"/>
      <circle cx="145" cy="50" r="26" fill="#ffffff" opacity="0.65"/>
      <circle cx="205" cy="54" r="30" fill="#ffffff" opacity="0.6"/>
      <circle cx="85" cy="72" r="20" fill="#ffffff" opacity="0.55"/>
      <ellipse cx="165" cy="115" rx="85" ry="16" fill="#e0ecf2" opacity="0.7"/>
    </g>
  </svg>
`);

const SUNSET_CLOUD_URI = svgToDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="-24 -24 388 228">
    <defs>
      <linearGradient id="scg" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#fed7aa"/>
        <stop offset="25%" stop-color="#fca5a5"/>
        <stop offset="70%" stop-color="#c084fc"/>
        <stop offset="100%" stop-color="#47265a"/>
      </linearGradient>
      <linearGradient id="gr" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fef08a"/>
        <stop offset="50%" stop-color="#f59e0b"/>
        <stop offset="100%" stop-color="#ec4899"/>
      </linearGradient>
      <filter id="scf" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur in="SourceGraphic" stdDeviation="3.6" result="softEdge"/>
        <feDropShadow dx="0" dy="6" stdDeviation="5.5" flood-color="#180c2e" flood-opacity="0.32"/>
      </filter>
    </defs>
    <g filter="url(#scf)">
      <path d="M 60 135 C 30 135, 14 115, 22 95 C 16 70, 42 50, 68 54 C 85 24, 122 15, 155 25 C 182 8, 225 12, 248 38 C 278 28, 308 50, 312 78 C 335 88, 338 116, 320 135 Z"
            fill="url(#scg)" stroke="url(#gr)" stroke-width="2.5"/>
      <path d="M 65 52 C 85 24, 122 15, 155 25 C 182 8, 225 12, 248 38 C 278 28, 308 50, 312 78"
            fill="none" stroke="#fef08a" stroke-width="3" opacity="0.85"/>
      <circle cx="155" cy="46" r="28" fill="#fed7aa" opacity="0.45"/>
      <circle cx="218" cy="50" r="32" fill="#fb923c" opacity="0.4"/>
      <ellipse cx="175" cy="118" rx="95" ry="16" fill="#6d3d7d" opacity="0.4"/>
    </g>
  </svg>
`);

const STAR_URI_CACHE = new Map();
function getStarDataUri(color) {
  let uri = STAR_URI_CACHE.get(color);
  if (!uri) {
    uri = svgToDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-12 -12 72 72">
        <defs>
          <filter id="sg" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="2.6" result="blur"/>
            <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>
        <g filter="url(#sg)">
          <path d="M 24 2 C 24 16, 18 20, 2 24 C 18 28, 24 32, 24 46 C 24 32, 30 28, 46 24 C 30 20, 24 16, 24 2 Z" fill="${color}"/>
          <path d="M 24 10 C 24 19, 20 21, 10 24 C 20 27, 24 29, 24 38 C 24 29, 28 27, 38 24 C 28 21, 24 19, 24 10 Z" fill="${color}" opacity="0.7" transform="rotate(45 24 24)"/>
          <circle cx="24" cy="24" r="2.8" fill="#ffffff"/>
        </g>
      </svg>
    `);
    STAR_URI_CACHE.set(color, uri);
  }
  return uri;
}

const METEOR_URI_CACHE = new Map();
function makeMeteorImgHtml({ length = 150, isBolide = false } = {}) {
  const key = `${length}_${isBolide ? 1 : 0}`;
  const headX = 14;
  const headY = 14;
  const totalW = length + 24;
  const totalH = 28;
  const pad = 16;
  let uri = METEOR_URI_CACHE.get(key);

  if (!uri) {
    const rHoriz = isBolide ? 16 : 10;
    const rVert = isBolide ? 16 : 10;
    const rDiag = isBolide ? 8 : 5;
    const coreThick = isBolide ? 3.4 : 2.2;
    const sheathThick = isBolide ? 8.5 : 5.0;

    const tailCorePath = `M ${headX} ${headY - coreThick / 2} L ${totalW} ${headY - 0.4} L ${totalW} ${headY + 0.4} L ${headX} ${headY + coreThick / 2} Z`;
    const tailSheathPath = `M ${headX} ${headY - sheathThick / 2} L ${totalW} ${headY - 0.8} L ${totalW} ${headY + 0.8} L ${headX} ${headY + sheathThick / 2} Z`;

    const diagFlare = isBolide ? `
      <g transform="rotate(45 ${headX} ${headY})">
        <path d="M ${headX - rDiag} ${headY} Q ${headX} ${headY - 0.7} ${headX + rDiag} ${headY} Q ${headX} ${headY + 0.7} ${headX - rDiag} ${headY} Z" fill="#ffffff" opacity="0.85"/>
        <path d="M ${headX} ${headY - rDiag} Q ${headX - 0.7} ${headY} ${headX} ${headY + rDiag} Q ${headX + 0.7} ${headY} ${headX - rDiag} Z" fill="#ffffff" opacity="0.85"/>
      </g>` : '';

    uri = svgToDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${totalW + pad * 2} ${totalH + pad * 2}">
        <defs>
          <linearGradient id="tc" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
            <stop offset="10%" stop-color="#ffffff" stop-opacity="0.95"/>
            <stop offset="28%" stop-color="#38bdf8" stop-opacity="0.9"/>
            <stop offset="60%" stop-color="#2563eb" stop-opacity="0.55"/>
            <stop offset="85%" stop-color="#1e3a8a" stop-opacity="0.2"/>
            <stop offset="100%" stop-color="#1e3a8a" stop-opacity="0"/>
          </linearGradient>
          <linearGradient id="ts" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.85"/>
            <stop offset="25%" stop-color="#60a5fa" stop-opacity="0.6"/>
            <stop offset="65%" stop-color="#2563eb" stop-opacity="0.3"/>
            <stop offset="100%" stop-color="#1d4ed8" stop-opacity="0"/>
          </linearGradient>
          <filter id="tg" x="-30%" y="-50%" width="160%" height="200%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="2.4" result="blur"/>
            <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>
        <g filter="url(#tg)">
          <path d="${tailSheathPath}" fill="url(#ts)" opacity="0.75"/>
          <circle cx="${headX}" cy="${headY}" r="${isBolide ? 14 : 8}" fill="#2563eb" opacity="0.35"/>
          <circle cx="${headX}" cy="${headY}" r="${isBolide ? 8 : 5}" fill="#38bdf8" opacity="0.75"/>
        </g>
        <path d="${tailCorePath}" fill="url(#tc)"/>
        <path d="M ${headX - rHoriz} ${headY} Q ${headX} ${headY - 1} ${headX + rHoriz} ${headY} Q ${headX} ${headY + 1} ${headX - rHoriz} ${headY} Z" fill="#ffffff"/>
        <path d="M ${headX} ${headY - rVert} Q ${headX - 1} ${headY} ${headX} ${headY + rVert} Q ${headX + 1} ${headY} ${headX} ${headY - rVert} Z" fill="#ffffff"/>
        ${diagFlare}
        <circle cx="${headX}" cy="${headY}" r="${isBolide ? 2.8 : 2.0}" fill="#ffffff"/>
      </svg>
    `);
    METEOR_URI_CACHE.set(key, uri);
  }

  return `<img src="${uri}" alt="" decoding="async" class="block pointer-events-none select-none" style="width:${totalW + pad * 2}px;height:${totalH + pad * 2}px;margin:${-pad}px;max-width:none;"/>`;
}

const RAINBOW_URI = (() => {
  const X0 = 200;
  const Y0 = 240;
  const cos15 = 0.9659;
  const sin15 = 0.2588;
  const arcs = [
    { r: 195, color: '#f472b6', opacity: 0.68, width: 16 },
    { r: 187, color: '#fba866', opacity: 0.65, width: 16 },
    { r: 179, color: '#fde047', opacity: 0.68, width: 16 },
    { r: 171, color: '#6ee7b7', opacity: 0.62, width: 16 },
    { r: 163, color: '#38bdf8', opacity: 0.68, width: 16 },
    { r: 155, color: '#818cf8', opacity: 0.60, width: 16 },
    { r: 147, color: '#c084fc', opacity: 0.68, width: 16 }
  ];
  const arcD = (r) => {
    const startX = (X0 - r * cos15).toFixed(2);
    const y = (Y0 - r * sin15).toFixed(2);
    const endX = (X0 + r * cos15).toFixed(2);
    return `M ${startX} ${y} A ${r} ${r} 0 0 1 ${endX} ${y}`;
  };
  const paths = arcs.map((a) =>
    `<path d="${arcD(a.r)}" stroke="${a.color}" stroke-opacity="${a.opacity}" stroke-width="${a.width}" stroke-linecap="round"/>`
  ).join('');

  return svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 250">
      <defs>
        <linearGradient id="rf" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#000000" stop-opacity="0"/>
          <stop offset="12%" stop-color="#ffffff" stop-opacity="0.95"/>
          <stop offset="88%" stop-color="#ffffff" stop-opacity="0.95"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
        </linearGradient>
        <filter id="rblur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="5.5"/>
        </filter>
        <mask id="rm">
          <rect x="0" y="0" width="400" height="250" fill="url(#rf)"/>
        </mask>
      </defs>
      <g mask="url(#rm)" fill="none">
        <g filter="url(#rblur)">
          <path d="${arcD(171)}" stroke="#ffffff" stroke-width="58" stroke-opacity="0.35"/>
          ${paths}
          <path d="${arcD(200)}" stroke="#ffffff" stroke-width="3" stroke-opacity="0.55"/>
        </g>
      </g>
    </svg>
  `);
})();

const GOD_RAYS_URI = svgToDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" preserveAspectRatio="none">
    <defs>
      <linearGradient id="ray1" x1="80%" y1="0%" x2="20%" y2="100%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.55"/>
        <stop offset="35%" stop-color="#fef08a" stop-opacity="0.32"/>
        <stop offset="75%" stop-color="#bae6fd" stop-opacity="0.12"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="ray2" x1="90%" y1="0%" x2="35%" y2="100%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.6"/>
        <stop offset="40%" stop-color="#fde047" stop-opacity="0.35"/>
        <stop offset="85%" stop-color="#fbcfe8" stop-opacity="0.1"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="ray3" x1="65%" y1="0%" x2="5%" y2="100%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.45"/>
        <stop offset="45%" stop-color="#fef08a" stop-opacity="0.25"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </linearGradient>
      <filter id="rg" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="8.5"/>
      </filter>
    </defs>
    <g filter="url(#rg)">
      <polygon points="260,-20 340,-20 120,420 40,420" fill="url(#ray1)"/>
      <polygon points="350,-20 420,-20 230,420 150,420" fill="url(#ray2)"/>
      <polygon points="180,-20 230,-20 30,420 -30,420" fill="url(#ray3)"/>
    </g>
  </svg>
`);

const BOKEH_SPARKLE_URI = svgToDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
    <path d="M 12 2 Q 12 12 2 12 Q 12 12 12 22 Q 12 12 22 12 Q 12 12 12 2 Z" fill="#ffffff"/>
  </svg>
`);

function makeMoistureBokehHtml() {
  const particles = [
    { top: '14%', left: '24%', size: 12, dur: '5.2s', del: '0.2s', color: 'bg-white/60', sparkle: true },
    { top: '22%', left: '42%', size: 18, dur: '6.8s', del: '1.5s', color: 'bg-amber-100/50', sparkle: false },
    { top: '16%', left: '68%', size: 14, dur: '5.8s', del: '0.8s', color: 'bg-sky-200/55', sparkle: true },
    { top: '28%', left: '78%', size: 10, dur: '7.2s', del: '2.1s', color: 'bg-pink-200/45', sparkle: false },
    { top: '12%', left: '52%', size: 22, dur: '6.0s', del: '3.0s', color: 'bg-white/65', sparkle: true },
    { top: '30%', left: '32%', size: 13, dur: '5.5s', del: '1.2s', color: 'bg-emerald-100/50', sparkle: false },
    { top: '24%', left: '18%', size: 16, dur: '6.4s', del: '2.5s', color: 'bg-amber-200/40', sparkle: false }
  ];

  return particles.map((p) => {
    const sparkleHtml = p.sparkle
      ? `<img src="${BOKEH_SPARKLE_URI}" alt="" decoding="async" class="w-full h-full pointer-events-none select-none"/>`
      : '';
    return `
      <div class="anim-bokeh-drift absolute rounded-full ${p.color} pointer-events-none flex items-center justify-center"
           style="top: ${p.top}; left: ${p.left}; width: ${p.size}px; height: ${p.size}px; --b-dur: ${p.dur}; --b-del: ${p.del}; box-shadow: 0 0 4px rgba(255,255,255,0.65);">
        ${sparkleHtml}
      </div>`;
  }).join('');
}

const SOAP_BUBBLE_URI = svgToDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 200 200">
    <defs>
      <radialGradient id="sp" cx="36%" cy="32%" r="64%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.45"/>
        <stop offset="25%" stop-color="#ffffff" stop-opacity="0.08"/>
        <stop offset="65%" stop-color="#38bdf8" stop-opacity="0.12"/>
        <stop offset="85%" stop-color="#c084fc" stop-opacity="0.28"/>
        <stop offset="96%" stop-color="#f472b6" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#0284c7" stop-opacity="0.55"/>
      </radialGradient>
      <linearGradient id="fl" x1="12%" y1="15%" x2="88%" y2="85%">
        <stop offset="0%" stop-color="#f472b6" stop-opacity="0.48"/>
        <stop offset="22%" stop-color="#fbbf24" stop-opacity="0.42"/>
        <stop offset="45%" stop-color="#34d399" stop-opacity="0.45"/>
        <stop offset="70%" stop-color="#38bdf8" stop-opacity="0.52"/>
        <stop offset="88%" stop-color="#818cf8" stop-opacity="0.50"/>
        <stop offset="100%" stop-color="#c084fc" stop-opacity="0.58"/>
      </linearGradient>
      <linearGradient id="sw" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.7"/>
        <stop offset="48%" stop-color="#4ade80" stop-opacity="0.6"/>
        <stop offset="100%" stop-color="#f472b6" stop-opacity="0.75"/>
      </linearGradient>
      <filter id="bds" x="-45%" y="-45%" width="190%" height="190%">
        <feDropShadow dx="0" dy="6" stdDeviation="8" flood-color="#38bdf8" flood-opacity="0.4"/>
        <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#c084fc" flood-opacity="0.25"/>
      </filter>
      <filter id="swb" x="-10%" y="-20%" width="120%" height="140%">
        <feGaussianBlur stdDeviation="0.6"/>
      </filter>
    </defs>
    <g filter="url(#bds)">
      <circle cx="50" cy="50" r="44" fill="url(#sp)"/>
      <circle cx="50" cy="50" r="44" fill="url(#fl)"/>
      <circle cx="50" cy="50" r="44.5" fill="none" stroke="rgba(255,255,255,0.88)" stroke-width="1.6"/>
      <circle cx="50" cy="50" r="43.2" fill="none" stroke="url(#fl)" stroke-width="1.8" opacity="0.65"/>
      <path d="M 22 72 A 36 36 0 0 0 78 72" fill="none" stroke="url(#sw)" stroke-width="3.0" stroke-linecap="round" opacity="0.65" filter="url(#swb)"/>
      <path d="M 10.5 37.2 A 41.5 41.5 0 0 1 48.6 8.5 A 37 37 0 0 0 14.8 38.6 Q 11.5 38.5 10.5 37.2 Z" fill="#ffffff" opacity="0.96"/>
      <ellipse cx="45" cy="15" rx="3.5" ry="1.8" transform="rotate(-30 45 15)" fill="#ffffff" opacity="0.95"/>
      <circle cx="18" cy="42" r="1.8" fill="#ffffff" opacity="0.9"/>
      <path d="M 67.5 87.6 A 41.5 41.5 0 0 0 90.1 60.7 A 38.5 38.5 0 0 1 69.2 84.8 Z" fill="#ffffff" opacity="0.65"/>
      <path d="M 64 88 A 42 42 0 0 0 89 63" fill="none" stroke="rgba(56, 189, 248, 0.7)" stroke-width="1.4" stroke-linecap="round"/>
    </g>
  </svg>
`);

function buildSnowflakeUri(variant) {
  const angles = [0, 60, 120, 180, 240, 300];
  const arm = variant === 'plate'
    ? `<line x1="50" y1="50" x2="50" y2="12"/><path d="M 44 19 L 50 14 L 56 19"/><line x1="45" y1="29" x2="55" y2="29"/>`
    : `<line x1="50" y1="50" x2="50" y2="9"/><path d="M 41 21 L 50 14 L 59 21"/><path d="M 38 33 L 50 25 L 62 33"/><circle cx="50" cy="9" r="2.2" fill="#ffffff" stroke="none"/>`;
  const arms = angles.map((a) => `<g transform="rotate(${a} 50 50)">${arm}</g>`).join('');
  const core = variant === 'plate'
    ? `<polygon points="50,37 61,43.5 61,56.5 50,63 39,56.5 39,43.5" fill="#dcebf7" fill-opacity="0.52" stroke="#ffffff" stroke-width="2.6"/>
       <polygon points="50,44 55,47 55,53 50,56 45,53 45,47" fill="#ffffff" stroke="none"/>`
    : `<polygon points="50,42 57,46 57,54 50,58 43,54 43,46" fill="#dcebf7" fill-opacity="0.72" stroke="#ffffff" stroke-width="2.2"/>
       <circle cx="50" cy="50" r="2.8" fill="#9ec0de" stroke="none"/>`;

  return svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="-25 -25 150 150">
      <defs>
        <filter id="sfds" x="-35%" y="-35%" width="170%" height="170%">
          <feDropShadow dx="0" dy="5" stdDeviation="7" flood-color="#355f87" flood-opacity="0.72"/>
        </filter>
      </defs>
      <g filter="url(#sfds)">
        <g fill="none" stroke="#648bb3" stroke-width="6.0" stroke-opacity="0.62" stroke-linecap="round" stroke-linejoin="round">${arms}</g>
        <g fill="none" stroke="#ffffff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round">${arms}${core}</g>
      </g>
    </svg>
  `);
}

const SNOWFLAKE_URIS = {
  dendrite: buildSnowflakeUri('dendrite'),
  plate: buildSnowflakeUri('plate')
};

const SNOW_PELLET_URI = svgToDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 -8 24 24">
    <defs>
      <radialGradient id="pg" cx="35%" cy="35%" r="65%">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="55%" stop-color="#ffffff"/>
        <stop offset="90%" stop-color="#e8f1fa"/>
        <stop offset="100%" stop-color="#91b8da" stop-opacity="0.78"/>
      </radialGradient>
      <filter id="pds" x="-80%" y="-80%" width="260%" height="260%">
        <feDropShadow dx="0" dy="1" stdDeviation="1.6" flood-color="#3a638d" flood-opacity="0.68"/>
        <feDropShadow dx="0" dy="0" stdDeviation="2" flood-color="#ffffff" flood-opacity="0.85"/>
      </filter>
    </defs>
    <circle cx="4" cy="4" r="4" fill="url(#pg)" stroke="#5c84aa" stroke-opacity="0.58" stroke-width="0.75" filter="url(#pds)"/>
  </svg>
`);

// =========================================================================
// 3. 主題註冊表（BG_THEMES）
// =========================================================================
// ponytail: 單檔同步註冊庫適合 <=12~15 款主題；未來若超過規模或需多人並行，
// 將本檔改為聚合 bg-themes/<id>.js 即可，BgManager 與 Theme 契約不變。

export const BG_THEMES = {
  morning: {
    sky: 'linear-gradient(180deg, #8dc5d8 0%, #b8dddc 42%, #dbeef0 75%, #f4f8f7 100%)',
    css: `
      @keyframes cloudFloatLeftToRight {
        0% { transform: translate3d(-240px, 0, 0); }
        100% { transform: translate3d(calc(100vw + 120px), 0, 0); }
      }
    `,
    thumbSvg: `
      <svg viewBox="0 0 40 40" class="w-full h-full rounded-lg overflow-hidden">
        <defs>
          <linearGradient id="tGradMorningSky" x1="0" y1="0" x2="0.1" y2="1">
            <stop offset="0%" stop-color="#57b2d4"/><stop offset="56%" stop-color="#a6dde6"/><stop offset="100%" stop-color="#edf7f6"/>
          </linearGradient>
          <radialGradient id="tMorningSunGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#fef9c3" stop-opacity="0.95"/>
            <stop offset="48%" stop-color="#fde047" stop-opacity="0.45"/>
            <stop offset="100%" stop-color="#fde047" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="tMorningSun" x1="0.15" y1="0.1" x2="0.9" y2="0.9">
            <stop offset="0%" stop-color="#fffbeb"/><stop offset="45%" stop-color="#fde047"/><stop offset="100%" stop-color="#f59e0b"/>
          </linearGradient>
          <linearGradient id="tMorningCloud" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ffffff"/><stop offset="72%" stop-color="#f7fbfc"/><stop offset="100%" stop-color="#cde5ed"/>
          </linearGradient>
        </defs>
        <rect width="40" height="40" fill="url(#tGradMorningSky)"/>
        <path d="M3.5 13h9a2.1 2.1 0 0 0 .2-4.1 3 3 0 0 0-5.7-.9 2.3 2.3 0 0 0-3.5 5Z" fill="#ffffff" opacity="0.52"/>
        <circle cx="28.5" cy="11.5" r="12.5" fill="url(#tMorningSunGlow)"/>
        <circle cx="28.5" cy="11.5" r="5.5" fill="url(#tMorningSun)"/>
        <path d="M9.5 31.8h20a4.6 4.6 0 0 0 .4-9.15 6.4 6.4 0 0 0-12.1-3.15 5.2 5.2 0 0 0-8.5 3.9 4.25 4.25 0 0 0 .2 8.4Z" fill="#4f99b8" opacity="0.22"/>
        <path d="M9.5 30.8h20a4.6 4.6 0 0 0 .4-9.15 6.4 6.4 0 0 0-12.1-3.15 5.2 5.2 0 0 0-8.5 3.9 4.25 4.25 0 0 0 .2 8.4Z" fill="url(#tMorningCloud)"/>
        <path d="M21 17.3a5.8 5.8 0 0 1 6.7 3.8" fill="none" stroke="#fffbeb" stroke-width="0.9" stroke-linecap="round" opacity="0.95"/>
      </svg>`,
    mount(scope) {
      mountCloudDrift(scope, { cloudUri: MORNING_CLOUD_URI, baseW: 320, baseH: 180, pad: 24 });
    }
  },

  sunset: {
    sky: 'linear-gradient(180deg, #1d1b46 0%, #3e3268 25%, #76476e 50%, #c4645c 74%, #f2b87e 100%)',
    css: `
      @keyframes sunsetSunPulse {
        0%, 100% { transform: scale(1); opacity: 0.85; }
        50% { transform: scale(1.06); opacity: 0.98; }
      }
      @keyframes sunsetSunGlowPulse {
        0%, 100% { opacity: 0; }
        50% { opacity: 1; }
      }
      .anim-sunset-sun {
        box-shadow: 0 0 25px rgba(255, 180, 100, 0.6);
        animation: sunsetSunPulse 6.5s ease-in-out infinite;
        will-change: transform, opacity;
      }
      .anim-sunset-sun-glow {
        box-shadow: 0 0 35px rgba(255, 140, 60, 0.85);
        animation: sunsetSunGlowPulse 6.5s ease-in-out infinite;
        will-change: opacity;
      }
    `,
    thumbSvg: `
      <svg viewBox="0 0 40 40" class="w-full h-full rounded-lg overflow-hidden">
        <defs>
          <linearGradient id="tGradSunsetSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#1b1742"/><stop offset="42%" stop-color="#763f68"/><stop offset="76%" stop-color="#d46858"/><stop offset="100%" stop-color="#f7c482"/>
          </linearGradient>
          <radialGradient id="tSunsetHalo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#fffbeb" stop-opacity="0.95"/>
            <stop offset="38%" stop-color="#fdba74" stop-opacity="0.5"/>
            <stop offset="100%" stop-color="#fb923c" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="tSunsetSun" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#fffbeb"/><stop offset="52%" stop-color="#fed7aa"/><stop offset="100%" stop-color="#fb923c"/>
          </linearGradient>
          <linearGradient id="tSunsetHillBack" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#6b3460"/><stop offset="100%" stop-color="#3c1e49"/>
          </linearGradient>
        </defs>
        <rect width="40" height="40" fill="url(#tGradSunsetSky)"/>
        <circle cx="20" cy="23.5" r="16.5" fill="url(#tSunsetHalo)"/>
        <circle cx="20" cy="23.5" r="7.2" fill="url(#tSunsetSun)"/>
        <path d="M3 19.5c2.2 0 3.2-1.4 5.2-1.4 1.8 0 2.6 1 4.3 1h1.5c.8 0 1.2.9 0 .9H3c-.8 0-.8-.5 0-.5Z" fill="#fbcfe8" opacity="0.34"/>
        <path d="M25.5 16c1.8 0 2.6-1.2 4.3-1.2 1.5 0 2.2.8 3.6.8h2.6c.7 0 .7.8 0 .8H25.5c-.7 0-.7-.4 0-.4Z" fill="#fde68a" opacity="0.36"/>
        <path d="M0 29 Q11 26.3 22 29 T40 28.4 L40 40 L0 40 Z" fill="url(#tSunsetHillBack)"/>
        <path d="M0 32.8 Q14 29.6 27 32.8 T40 31.8 L40 40 L0 40 Z" fill="#261338"/>
        <path d="M1 29.1 Q11 26.5 22 29.1" fill="none" stroke="#fdba74" stroke-width="0.65" opacity="0.55"/>
        <path d="M9.5 6.8 L9.9 8.1 L11.2 8.5 L9.9 8.9 L9.5 10.2 L9.1 8.9 L7.8 8.5 L9.1 8.1 Z" fill="#fef3c7" opacity="0.9"/>
        <circle cx="31.5" cy="9.5" r="0.7" fill="#fef3c7" opacity="0.75"/>
      </svg>`,
    mount(scope) {
      mountCloudDrift(scope, {
        cloudUri: SUNSET_CLOUD_URI,
        baseW: 340,
        baseH: 180,
        pad: 24,
        backdropHtml: `
          <div class="anim-sunset-sun absolute top-[22%] left-[45%] w-24 h-24 rounded-full bg-gradient-to-tr from-amber-400 via-orange-300 to-yellow-100 pointer-events-none">
            <div class="anim-sunset-sun-glow absolute inset-0 rounded-full pointer-events-none"></div>
          </div>
          <div class="absolute top-[28%] left-[10%] w-44 h-44 rounded-full bg-orange-400/20 blur-3xl pointer-events-none"></div>
        `
      });
    }
  },

  night: {
    sky: 'linear-gradient(180deg, #090e1f 0%, #101730 38%, #162440 72%, #22354c 100%)',
    css: `
      @keyframes dynamicStarCycle {
        0% { transform: scale(0.2) rotate(0deg); opacity: 0; }
        20% { transform: scale(1.05) rotate(5deg); opacity: 0.95; }
        50% { transform: scale(1.25) rotate(10deg); opacity: 1; }
        80% { transform: scale(0.85) rotate(5deg); opacity: 0.7; }
        100% { transform: scale(0.2) rotate(0deg); opacity: 0; }
      }
      .dynamic-star-node {
        position: absolute;
        pointer-events: none;
        animation: dynamicStarCycle ease-in-out forwards;
        will-change: transform, opacity;
      }
      @keyframes meteorFlyGlide {
        0% { transform: translate3d(220px, -244px, 0) rotate(-48deg); opacity: 0; }
        4% { opacity: 1; }
        48% { transform: translate3d(-420px, 466px, 0) rotate(-48deg); opacity: 0; }
        100% { transform: translate3d(-420px, 466px, 0) rotate(-48deg); opacity: 0; }
      }
      .meteor-track {
        position: absolute;
        opacity: 0;
        transform: translate3d(220px, -244px, 0) rotate(-48deg);
        animation: meteorFlyGlide var(--meteor-dur, 15s) cubic-bezier(0.15, 0.25, 0.2, 1) infinite var(--meteor-del, 0s) both;
        pointer-events: none;
        will-change: transform, opacity;
      }
    `,
    thumbSvg: `
      <svg viewBox="0 0 40 40" class="w-full h-full rounded-lg overflow-hidden">
        <defs>
          <linearGradient id="tGradNightSky" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0%" stop-color="#060b1c"/><stop offset="52%" stop-color="#0f1b38"/><stop offset="100%" stop-color="#1e355b"/>
          </linearGradient>
          <radialGradient id="tNightNebula" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.26"/>
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="tNightMeteorTail" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stop-color="#ffffff"/><stop offset="35%" stop-color="#7dd3fc" stop-opacity="0.85"/><stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
          </linearGradient>
          <radialGradient id="tNightMeteorGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/><stop offset="45%" stop-color="#7dd3fc" stop-opacity="0.7"/><stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="40" height="40" fill="url(#tGradNightSky)"/>
        <ellipse cx="22" cy="20" rx="19" ry="8.5" transform="rotate(-36 22 20)" fill="url(#tNightNebula)"/>
        <path d="M13.6 8.2a5.5 5.5 0 1 0 5.3 7.4 4.35 4.35 0 0 1-5.3-7.4Z" fill="#fde68a"/>
        <polygon points="14.5,27.2 33.2,10.8 16.3,29" fill="url(#tNightMeteorTail)"/>
        <circle cx="15.4" cy="28.1" r="4" fill="url(#tNightMeteorGlow)"/>
        <path d="M15.4 25 L16 27.5 L18.5 28.1 L16 28.7 L15.4 31.2 L14.8 28.7 L12.3 28.1 L14.8 27.5 Z" fill="#ffffff"/>
        <path d="M29.2 7.5 L29.7 9.4 L31.6 9.9 L29.7 10.4 L29.2 12.3 L28.7 10.4 L26.8 9.9 L28.7 9.4 Z" fill="#fef9c3"/>
        <circle cx="29.8" cy="27.2" r="1" fill="#bae6fd" opacity="0.88"/>
        <circle cx="24" cy="23.5" r="0.65" fill="#7dd3fc" opacity="0.75"/>
        <circle cx="7.8" cy="23.2" r="0.75" fill="#e0f2fe" opacity="0.8"/>
      </svg>`,
    mount(scope) {
      const getMeteorDur = (baseDur) => (baseDur / (0.50 + 0.50 * scope.prng())).toFixed(2) + 's';
      const foreMeteors = [
        { top: '45%', right: '12%', length: 190, isBolide: true,  dur: getMeteorDur(13.6), del: '1.2s' },
        { top: '56%', right: '28%', length: 135, isBolide: false, dur: getMeteorDur(10.0), del: '6.8s' }
      ];
      const backMeteors = [
        { top: '8%',  right: '8%',  length: 210, isBolide: true,  dur: getMeteorDur(13.6), del: '2.4s' },
        { top: '18%', right: '40%', length: 145, isBolide: false, dur: getMeteorDur(10.0), del: '5.0s' },
        { top: '28%', right: '14%', length: 90,  isBolide: false, dur: getMeteorDur(7.6),  del: '8.4s' },
        { top: '14%', right: '68%', length: 85,  isBolide: false, dur: getMeteorDur(7.6),  del: '0.6s' }
      ];
      const renderMeteors = (list) => list.map((m) => `
        <div class="meteor-track" style="top: ${m.top}; right: ${m.right}; width: ${m.length + 24}px; height: 28px; --meteor-dur: ${m.dur}; --meteor-del: ${m.del};">
          ${makeMeteorImgHtml({ length: m.length, isBolide: m.isBolide })}
        </div>`).join('');

      scope.setForeHtml(renderMeteors(foreMeteors));
      scope.setBackHtml(renderMeteors(backMeteors));

      const starColors = ['#ffffff', '#ffffff', '#ffffff', '#e0f2fe', '#fff9d2', '#ffe4e6'];
      mountTwinklePool(scope, {
        layer: 'back',
        poolSize: 14,
        staggerMs: 200,
        respawnRange: [100, 500],
        leftRange: [6, 90],
        topRange: [5, 63],
        durRange: [2.4, 5.0],
        render: (s) => {
          const size = 8 + Math.floor(s.prng() * 7);
          const color = starColors[Math.floor(s.prng() * starColors.length)];
          return {
            src: getStarDataUri(color),
            size,
            boxPx: size * 1.5,
            marginPx: -size * 0.25
          };
        }
      });
    }
  },

  rain: {
    sky: 'linear-gradient(180deg, #b8e2d9 0%, #d8f0e8 48%, #eef7f1 100%)',
    css: `
      @keyframes rainPhaseControl {
        0%, 38.89% { opacity: 0.95; transform: translate3d(0, 0, 0); }
        50% { opacity: 0; transform: translate3d(0, 6px, 0); }
        94.43% { opacity: 0; transform: translate3d(0, 6px, 0); }
        94.44%, 100% { opacity: 0.95; transform: translate3d(0, 0, 0); }
      }
      .anim-rain-weather-cycle { animation: rainPhaseControl 18s ease-in-out infinite; will-change: transform, opacity; }
      @keyframes rainbowFadeDeep {
        0%, 44.44% { opacity: 0; }
        45% { opacity: 0.15; }
        58% { opacity: 0.95; }
        75% { opacity: 0.95; }
        94.44%, 100% { opacity: 0; }
      }
      @keyframes rainbowClipDeep {
        0%, 44.44% { clip-path: polygon(0 0, 0% 0, 0% 100%, 0 100%); }
        45% { clip-path: polygon(0 0, 5% 0, 5% 100%, 0 100%); }
        58% { clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%); }
        77.78% { clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%); }
        94.44%, 100% { clip-path: polygon(100% 0, 100% 0, 100% 100%, 100% 100%); }
      }
      .rainbow-stage-wrapper {
        position: absolute;
        top: 8%;
        left: 50%;
        transform: translateX(-50%) scale(1);
        transform-origin: center top;
        width: 94%;
        max-width: 430px;
        pointer-events: none;
        will-change: top, transform;
      }
      #app-container[data-screen="home"] .rainbow-stage-wrapper {
        top: calc(48% - 30px) !important;
        transform: translateX(-50%) scale(0.80) !important;
      }
      .anim-rainbow-deep {
        animation:
          rainbowFadeDeep 18s cubic-bezier(0.35, 0, 0.25, 1) infinite,
          rainbowClipDeep 18s cubic-bezier(0.35, 0, 0.25, 1) infinite;
        will-change: opacity, clip-path;
      }
      @keyframes godRaysShimmer {
        0%, 100% { opacity: 0.65; transform: scale(1); }
        50% { opacity: 0.95; transform: scale(1.02); }
      }
      .anim-god-rays { animation: godRaysShimmer 7s ease-in-out infinite alternate; pointer-events: none; will-change: transform, opacity; }
      @keyframes bokehDrift {
        0%, 100% { transform: translate3d(0, 0px, 0) scale(0.9); opacity: 0.4; }
        50% { transform: translate3d(0, -12px, 0) scale(1.15); opacity: 0.9; }
      }
      .anim-bokeh-drift { animation: bokehDrift var(--b-dur, 6s) ease-in-out infinite alternate var(--b-del, 0s); pointer-events: none; will-change: transform, opacity; }
      @keyframes rainLocalGlide {
        0% { transform: translate3d(200px, 0, 0); opacity: 0; }
        18% { opacity: 0.45; }
        82% { opacity: 0.45; }
        100% { transform: translate3d(-260px, 0, 0); opacity: 0; }
      }
      .rain-track { position: absolute; transform: rotate(-74deg); transform-origin: center center; pointer-events: none; }
      .rain-bar, .rain-bar-fg { width: 44px; height: 2.2px; opacity: 0; border-radius: 9999px; animation: rainLocalGlide 2.2s linear infinite 0s both; will-change: transform, opacity; }
      .rain-bar { background: linear-gradient(to right, rgba(255, 255, 255, 0.75) 0%, rgba(56, 189, 248, 0.48) 45%, rgba(14, 165, 233, 0.22) 80%, transparent 100%); box-shadow: 0 0 3px rgba(56, 189, 248, 0.25); }
      .rain-bar-fg { background: linear-gradient(to right, rgba(255, 255, 255, 0.8) 0%, rgba(56, 189, 248, 0.52) 45%, rgba(14, 165, 233, 0.25) 80%, transparent 100%); box-shadow: 0 0 3px rgba(56, 189, 248, 0.28); }
    `,
    thumbSvg: `
      <svg viewBox="0 0 40 40" class="w-full h-full rounded-lg overflow-hidden">
        <defs>
          <linearGradient id="tGradRainSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#87cdd5"/><stop offset="56%" stop-color="#c6eae6"/><stop offset="100%" stop-color="#eef8f4"/>
          </linearGradient>
          <linearGradient id="tRainCloud" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#d4ebee"/>
          </linearGradient>
        </defs>
        <rect width="40" height="40" fill="url(#tGradRainSky)"/>
        <path d="M7 27 A13 13 0 0 1 33 27" fill="none" stroke="#fb7185" stroke-width="2" stroke-linecap="round" opacity="0.92"/>
        <path d="M9 27 A11 11 0 0 1 31 27" fill="none" stroke="#fbbf24" stroke-width="2" stroke-linecap="round" opacity="0.92"/>
        <path d="M11 27 A9 9 0 0 1 29 27" fill="none" stroke="#4ade80" stroke-width="2" stroke-linecap="round" opacity="0.88"/>
        <path d="M13 27 A7 7 0 0 1 27 27" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" opacity="0.94"/>
        <path d="M4.5 30.8h10a2.4 2.4 0 0 0 .2-4.7 3.4 3.4 0 0 0-6.4-1.1 2.8 2.8 0 0 0-3.8 5.8Z" fill="#63a8b5" opacity="0.2"/>
        <path d="M25.2 30.8h10.3a2.3 2.3 0 0 0 .3-4.5 3.3 3.3 0 0 0-6.1-1.1 2.7 2.7 0 0 0-4.5 5.6Z" fill="#63a8b5" opacity="0.2"/>
        <path d="M4.5 29.8h10a2.4 2.4 0 0 0 .2-4.7 3.4 3.4 0 0 0-6.4-1.1 2.8 2.8 0 0 0-3.8 5.8Z" fill="url(#tRainCloud)"/>
        <path d="M25.2 29.8h10.3a2.3 2.3 0 0 0 .3-4.5 3.3 3.3 0 0 0-6.1-1.1 2.7 2.7 0 0 0-4.5 5.6Z" fill="url(#tRainCloud)"/>
        <path d="M11.8 8c0 0-1.15 1.8-1.15 2.55a1.15 1.15 0 0 0 2.3 0C12.95 9.8 11.8 8 11.8 8Z" fill="#ffffff" opacity="0.9"/>
        <path d="M28.2 7.5c0 0-1 1.55-1 2.2a1 1 0 0 0 2 0c0-.65-1-2.2-1-2.2Z" fill="#ffffff" opacity="0.88"/>
        <path d="M20 5.5 L20.4 6.8 L21.7 7.2 L20.4 7.6 L20 8.9 L19.6 7.6 L18.3 7.2 L19.6 6.8 Z" fill="#fef9c3" opacity="0.9"/>
      </svg>`,
    mount(scope) {
      const foreTracks = [
        { top: '48%', left: '38%', dur: '2.0s', del: '2.2s' },
        { top: '54%', left: '50%', dur: '2.2s', del: '2.6s' },
        { top: '62%', left: '42%', dur: '1.9s', del: '3.0s' },
        { top: '66%', left: '58%', dur: '2.3s', del: '3.4s' },
        { top: '56%', left: '66%', dur: '2.1s', del: '2.8s' },
        { top: '64%', left: '32%', dur: '2.0s', del: '3.6s' }
      ];
      const backTracks = [
        { top: '6%',  left: '16%', dur: '2.1s', del: '2.3s' },
        { top: '10%', left: '68%', dur: '2.4s', del: '2.7s' },
        { top: '14%', left: '84%', dur: '1.95s', del: '3.1s' },
        { top: '18%', left: '42%', dur: '2.3s', del: '3.5s' },
        { top: '24%', left: '12%', dur: '2.05s', del: '2.9s' },
        { top: '28%', left: '76%', dur: '2.5s', del: '3.8s' },
        { top: '34%', left: '18%', dur: '2.2s', del: '3.2s' },
        { top: '38%', left: '86%', dur: '2.6s', del: '2.5s' },
        { top: '44%', left: '14%', dur: '2.15s', del: '3.3s' },
        { top: '78%', left: '86%', dur: '2.35s', del: '3.9s' },
        { top: '82%', left: '18%', dur: '2.0s', del: '2.6s' },
        { top: '86%', left: '82%', dur: '2.5s', del: '3.7s' }
      ];
      const renderTracks = (list, isFg) => list.map((t) => `
        <div class="rain-track" style="top: ${t.top}; left: ${t.left};">
          <div class="${isFg ? 'rain-bar-fg' : 'rain-bar'}" style="animation-duration: ${t.dur}; animation-delay: ${t.del};"></div>
        </div>`).join('');

      scope.setForeHtml(`
        <div id="rainbow-stage-container" class="rainbow-stage-wrapper pointer-events-none">
          <div class="anim-rainbow-deep w-full">
            <img src="${RAINBOW_URI}" alt="" decoding="async" class="w-full h-auto block pointer-events-none select-none"/>
          </div>
        </div>
        <div class="anim-rain-weather-cycle absolute inset-0 pointer-events-none">${renderTracks(foreTracks, true)}</div>
      `);
      scope.setBackHtml(`
        <img src="${GOD_RAYS_URI}" alt="" decoding="async" class="anim-god-rays absolute inset-0 w-full h-full pointer-events-none select-none"/>
        ${makeMoistureBokehHtml()}
        <div class="anim-rain-weather-cycle absolute inset-0 pointer-events-none">${renderTracks(backTracks, false)}</div>
        <div class="absolute top-[38%] left-[8%] w-36 h-36 rounded-full bg-white/28 blur-2xl pointer-events-none"></div>
      `);
    }
  },

  bubbles: {
    sky: 'linear-gradient(180deg, #abd9cf 0%, #cfe6eb 48%, #f3ebf2 100%)',
    css: `
      @keyframes soapBubbleRiseUp {
        0% { transform: translate3d(0, 0, 0); opacity: 0; }
        8% { opacity: 0.95; }
        82% { opacity: 0.95; }
        94% { opacity: 0; transform: translate3d(0, calc(var(--rise-h, -620px) * 0.95), 0); }
        100% { opacity: 0; transform: translate3d(0, var(--rise-h, -620px), 0); }
      }
      .bubble-riser {
        position: absolute;
        animation: soapBubbleRiseUp var(--dur, 11s) linear infinite var(--del, 0s);
        pointer-events: none;
        will-change: transform, opacity;
      }
      @keyframes soapBubbleWobbleInner {
        0% { transform: translate3d(-16px, 0, 0) rotate(-3deg) scaleY(0.97) scaleX(1.03); }
        50% { transform: translate3d(0px, 0, 0) rotate(2deg) scaleY(1.02) scaleX(0.98); }
        100% { transform: translate3d(16px, 0, 0) rotate(-2deg) scaleY(0.96) scaleX(1.04); }
      }
      .bubble-wobbler {
        animation: soapBubbleWobbleInner 4.2s ease-in-out infinite alternate;
        pointer-events: none;
        will-change: transform;
      }
    `,
    thumbSvg: `
      <svg viewBox="0 0 40 40" class="w-full h-full rounded-lg overflow-hidden">
        <defs>
          <linearGradient id="tGradBubblesSky" x1="0" y1="0" x2="0.2" y2="1">
            <stop offset="0%" stop-color="#7ecbc0"/><stop offset="52%" stop-color="#c6e3e6"/><stop offset="100%" stop-color="#edd9ef"/>
          </linearGradient>
          <radialGradient id="tBubbleSphMain" cx="34%" cy="28%" r="68%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.72"/>
            <stop offset="46%" stop-color="#7dd3fc" stop-opacity="0.24"/>
            <stop offset="78%" stop-color="#e879f9" stop-opacity="0.34"/>
            <stop offset="94%" stop-color="#fbcfe8" stop-opacity="0.62"/>
            <stop offset="100%" stop-color="#ffffff" stop-opacity="0.94"/>
          </radialGradient>
        </defs>
        <rect width="40" height="40" fill="url(#tGradBubblesSky)"/>
        <circle cx="15" cy="24" r="9" fill="url(#tBubbleSphMain)" stroke="#ffffff" stroke-width="1.1"/>
        <path d="M10.2 21.3a5.5 5.5 0 0 1 4.6-3.1" fill="none" stroke="#ffffff" stroke-width="1.35" stroke-linecap="round"/>
        <path d="M13.5 30.8a7 7 0 0 0 7.1-5.2" fill="none" stroke="#f0abfc" stroke-width="1.1" stroke-linecap="round" opacity="0.65"/>
        <circle cx="18.5" cy="28.3" r="0.95" fill="#ffffff" opacity="0.9"/>
        <circle cx="28" cy="13.5" r="5.8" fill="url(#tBubbleSphMain)" stroke="#ffffff" stroke-width="0.95"/>
        <path d="M25 11.6a3.5 3.5 0 0 1 3-1.8" fill="none" stroke="#ffffff" stroke-width="1.1" stroke-linecap="round"/>
        <circle cx="29.5" cy="28" r="3" fill="url(#tBubbleSphMain)" stroke="#ffffff" stroke-width="0.85"/>
        <path d="M9.5 9.5 L9.9 10.8 L11.2 11.2 L9.9 11.6 L9.5 12.9 L9.1 11.6 L7.8 11.2 L9.1 10.8 Z" fill="#ffffff" opacity="0.9"/>
        <path d="M33.5 21.5 L33.8 22.4 L34.7 22.7 L33.8 23 L33.5 23.9 L33.2 23 L32.3 22.7 L33.2 22.4 Z" fill="#ffffff" opacity="0.8"/>
      </svg>`,
    mount(scope) {
      const foreBubbles = [
        { left: '36%', dur: '10.5s', del: '-1.5s', size: 41, riseH: '-540px' },
        { left: '48%', dur: '12.5s', del: '-5.2s', size: 46, riseH: '-740px' },
        { left: '60%', dur: '11.0s', del: '-8.8s', size: 39, riseH: '-620px' }
      ];
      const backBubbles = [
        { left: '8%',  dur: '13.5s', del: '-2.0s', size: 23, riseH: '-470px' },
        { left: '18%', dur: '10.0s', del: '-6.5s', size: 31, riseH: '-670px' },
        { left: '26%', dur: '12.5s', del: '-10.0s', size: 25, riseH: '-570px' },
        { left: '74%', dur: '11.5s', del: '-3.5s', size: 22, riseH: '-750px' },
        { left: '82%', dur: '14.0s', del: '-7.5s', size: 33, riseH: '-500px' },
        { left: '92%', dur: '10.5s', del: '-1.0s', size: 24, riseH: '-690px' }
      ];
      const renderBubbles = (list) => list.map((b) => `
        <div class="bubble-riser anim-soap-bubble" style="left: ${b.left}; bottom: -60px; --dur: ${b.dur}; --del: ${b.del}; --rise-h: ${b.riseH};">
          <div class="bubble-wobbler" style="width: ${b.size}px; height: ${b.size}px;">
            <img src="${SOAP_BUBBLE_URI}" alt="" decoding="async" class="block pointer-events-none select-none" style="width: ${b.size * 2}px; height: ${b.size * 2}px; margin: ${-b.size * 0.5}px; max-width: none;"/>
          </div>
        </div>`).join('');

      scope.setForeHtml(renderBubbles(foreBubbles));
      scope.setBackHtml(`
        ${renderBubbles(backBubbles)}
        <div class="absolute top-[32%] right-[12%] w-32 h-32 rounded-full bg-pink-100/30 blur-2xl pointer-events-none"></div>
      `);
    }
  },

  snow: {
    sky: 'linear-gradient(180deg, #cfdbe6 0%, #e3ebf2 36%, #f2f6fa 72%, #fbfdfe 100%)',
    css: `
      @keyframes snowMistBreathe {
        0%, 100% { opacity: 0.65; }
        50% { opacity: 0.92; }
      }
      .anim-snow-mist {
        animation: snowMistBreathe 9s ease-in-out infinite;
        pointer-events: none;
        will-change: opacity;
      }
      @keyframes snowDiamondGlint {
        0%, 100% { opacity: 0.12; transform: scale(0.75); }
        50% { opacity: 0.85; transform: scale(1.15); }
      }
      .snow-glint {
        position: absolute;
        border-radius: 9999px;
        background: radial-gradient(circle, #ffffff 0%, #dbeafe 55%, transparent 100%);
        box-shadow: 0 0 6px rgba(148, 182, 214, 0.55);
        animation: snowDiamondGlint var(--g-dur, 4.5s) ease-in-out infinite var(--g-del, 0s);
        pointer-events: none;
        will-change: transform, opacity;
      }
      @keyframes snowFallDrift {
        0% { transform: translate3d(0, -32px, 0); opacity: 0; }
        8% { opacity: var(--snow-op, 0.92); }
        88% { opacity: var(--snow-op, 0.92); }
        100% { transform: translate3d(-28px, 105vh, 0); opacity: 0; }
      }
      @keyframes snowSwayX {
        0% { transform: translate3d(calc(var(--sway-x, 12px) * -1), 0, 0); }
        100% { transform: translate3d(var(--sway-x, 12px), 0, 0); }
      }
      @keyframes snowSpin {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
      }
      .snow-fall-wrap {
        position: absolute;
        top: 0;
        opacity: 0;
        animation: snowFallDrift var(--fall-dur, 12s) linear infinite var(--fall-del, 0s) both;
        pointer-events: none;
        will-change: transform, opacity;
      }
      .snow-sway-wrap {
        animation: snowSwayX var(--sway-dur, 4.2s) ease-in-out infinite alternate var(--sway-del, 0s);
        pointer-events: none;
        will-change: transform;
      }
      .snow-spin {
        animation: snowSpin var(--spin-dur, 18s) linear infinite;
        pointer-events: none;
        will-change: transform;
      }
    `,
    thumbSvg: `
      <svg viewBox="0 0 40 40" class="w-full h-full rounded-lg overflow-hidden">
        <defs>
          <linearGradient id="tGradSnowSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#7fa4c9"/><stop offset="56%" stop-color="#b4cfe6"/><stop offset="100%" stop-color="#e4eef7"/>
          </linearGradient>
          <radialGradient id="tSnowAura" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.45"/><stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
          </radialGradient>
          <g id="tSnowArm">
            <line x1="0" y1="0" x2="0" y2="-10.4"/>
            <path d="M-2.2 -7.3 L0 -5.1 L2.2 -7.3"/>
            <circle cx="0" cy="-10.8" r="0.9" fill="currentColor" stroke="none"/>
          </g>
        </defs>
        <rect width="40" height="40" fill="url(#tGradSnowSky)"/>
        <circle cx="20" cy="20" r="14" fill="url(#tSnowAura)"/>
        <g transform="translate(20.6,20.8)" color="#638cb5" stroke="#638cb5" stroke-width="1.5" stroke-linecap="round" fill="none" opacity="0.45">
          <use href="#tSnowArm"/><use href="#tSnowArm" transform="rotate(60)"/><use href="#tSnowArm" transform="rotate(120)"/>
          <use href="#tSnowArm" transform="rotate(180)"/><use href="#tSnowArm" transform="rotate(240)"/><use href="#tSnowArm" transform="rotate(300)"/>
        </g>
        <g transform="translate(20,20)" color="#ffffff" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" fill="none">
          <use href="#tSnowArm"/><use href="#tSnowArm" transform="rotate(60)"/><use href="#tSnowArm" transform="rotate(120)"/>
          <use href="#tSnowArm" transform="rotate(180)"/><use href="#tSnowArm" transform="rotate(240)"/><use href="#tSnowArm" transform="rotate(300)"/>
          <polygon points="0,-2.8 2.4,-1.4 2.4,1.4 0,2.8 -2.4,1.4 -2.4,-1.4" fill="#ffffff" stroke="none"/>
          <polygon points="0,-1.4 1.2,-0.7 1.2,0.7 0,1.4 -1.2,0.7 -1.2,-0.7" fill="#cbe1f4" stroke="none"/>
        </g>
        <circle cx="8.5" cy="9.5" r="1.4" fill="#ffffff" opacity="0.92"/>
        <circle cx="31.5" cy="10.5" r="1.1" fill="#ffffff" opacity="0.88"/>
        <circle cx="9.5" cy="30.5" r="1.15" fill="#ffffff" opacity="0.85"/>
        <circle cx="30.5" cy="30" r="1.5" fill="#ffffff" opacity="0.92"/>
        <path d="M32 20 L32.3 20.9 L33.2 21.2 L32.3 21.5 L32 22.4 L31.7 21.5 L30.8 21.2 L31.7 20.9 Z" fill="#ffffff" opacity="0.9"/>
      </svg>`,
    mount(scope) {
      // 1. 白雪飄飄（細雪粉）：24 顆共用單一預編譯 GPU 貼圖，1:2 前後景景深分層
      const backPellets = [
        { left: '5%',  size: 4,   dur: '14.5s', del: '-2.1s',  swayX: '10px', swayDur: '4.6s', op: 0.78 },
        { left: '11%', size: 5,   dur: '12.5s', del: '-7.4s',  swayX: '14px', swayDur: '3.9s', op: 0.85 },
        { left: '17%', size: 3.5, dur: '16.0s', del: '-11.2s', swayX: '9px',  swayDur: '5.0s', op: 0.72 },
        { left: '23%', size: 4.5, dur: '13.5s', del: '-4.8s',  swayX: '12px', swayDur: '4.2s', op: 0.82 },
        { left: '29%', size: 5,   dur: '11.8s', del: '-9.3s',  swayX: '15px', swayDur: '3.7s', op: 0.86 },
        { left: '35%', size: 4,   dur: '15.2s', del: '-1.4s',  swayX: '10px', swayDur: '4.8s', op: 0.76 },
        { left: '42%', size: 3.5, dur: '16.5s', del: '-6.0s',  swayX: '8px',  swayDur: '5.1s', op: 0.70 },
        { left: '49%', size: 5.5, dur: '12.2s', del: '-10.5s', swayX: '14px', swayDur: '4.0s', op: 0.88 },
        { left: '55%', size: 4,   dur: '14.8s', del: '-3.6s',  swayX: '11px', swayDur: '4.5s', op: 0.78 },
        { left: '61%', size: 5,   dur: '13.0s', del: '-8.2s',  swayX: '13px', swayDur: '4.1s', op: 0.84 },
        { left: '68%', size: 3.5, dur: '15.8s', del: '-0.9s',  swayX: '9px',  swayDur: '4.9s', op: 0.74 },
        { left: '74%', size: 4.5, dur: '12.8s', del: '-5.5s',  swayX: '12px', swayDur: '3.8s', op: 0.82 },
        { left: '80%', size: 5,   dur: '14.0s', del: '-12.1s', swayX: '14px', swayDur: '4.3s', op: 0.85 },
        { left: '86%', size: 4,   dur: '15.4s', del: '-4.0s',  swayX: '10px', swayDur: '4.7s', op: 0.76 },
        { left: '92%', size: 4.5, dur: '13.2s', del: '-9.8s',  swayX: '13px', swayDur: '4.0s', op: 0.83 },
        { left: '97%', size: 3.5, dur: '16.2s', del: '-2.7s',  swayX: '9px',  swayDur: '5.2s', op: 0.72 }
      ];
      const forePellets = [
        { left: '14%', size: 6,   dur: '9.2s',  del: '-1.8s', swayX: '16px', swayDur: '3.6s', op: 0.94 },
        { left: '28%', size: 7,   dur: '8.4s',  del: '-5.1s', swayX: '18px', swayDur: '3.4s', op: 0.96 },
        { left: '39%', size: 5.5, dur: '10.2s', del: '-7.9s', swayX: '14px', swayDur: '4.0s', op: 0.90 },
        { left: '47%', size: 7.5, dur: '7.8s',  del: '-3.3s', swayX: '19px', swayDur: '3.2s', op: 0.96 },
        { left: '58%', size: 6,   dur: '9.6s',  del: '-6.4s', swayX: '15px', swayDur: '3.8s', op: 0.92 },
        { left: '67%', size: 7,   dur: '8.8s',  del: '-0.6s', swayX: '17px', swayDur: '3.5s', op: 0.95 },
        { left: '78%', size: 5.5, dur: '10.5s', del: '-4.5s', swayX: '14px', swayDur: '4.1s', op: 0.90 },
        { left: '89%', size: 6.5, dur: '9.0s',  del: '-8.7s', swayX: '16px', swayDur: '3.7s', op: 0.94 }
      ];

      // 2. 雪花飄落（六角冰晶）：12 朵共用 2 張預編譯 GPU 貼圖，1:2 前後景景深分層
      const backFlakes = [
        { left: '9%',  size: 12, variant: 'dendrite', dur: '16.5s', del: '-3.2s',  swayX: '14px', spinDur: '20s', op: 0.86 },
        { left: '21%', size: 15, variant: 'plate',    dur: '14.5s', del: '-10.4s', swayX: '16px', spinDur: '24s', op: 0.90 },
        { left: '33%', size: 11, variant: 'dendrite', dur: '18.5s', del: '-6.1s',  swayX: '12px', spinDur: '19s', op: 0.82 },
        { left: '45%', size: 14, variant: 'plate',    dur: '15.5s', del: '-13.8s', swayX: '15px', spinDur: '22s', op: 0.88 },
        { left: '57%', size: 16, variant: 'dendrite', dur: '14.0s', del: '-1.5s',  swayX: '17px', spinDur: '17s', op: 0.92 },
        { left: '70%', size: 12, variant: 'plate',    dur: '17.5s', del: '-8.7s',  swayX: '13px', spinDur: '23s', op: 0.84 },
        { left: '82%', size: 15, variant: 'dendrite', dur: '15.0s', del: '-4.9s',  swayX: '16px', spinDur: '18s', op: 0.90 },
        { left: '93%', size: 13, variant: 'plate',    dur: '16.8s', del: '-11.6s', swayX: '14px', spinDur: '21s', op: 0.86 }
      ];
      const foreFlakes = [
        { left: '19%', size: 19, variant: 'dendrite', dur: '11.2s', del: '-2.4s', swayX: '20px', spinDur: '16s', op: 0.96 },
        { left: '43%', size: 22, variant: 'plate',    dur: '10.2s', del: '-6.9s', swayX: '22px', spinDur: '20s', op: 0.98 },
        { left: '64%', size: 17, variant: 'dendrite', dur: '12.4s', del: '-9.1s', swayX: '18px', spinDur: '17s', op: 0.95 },
        { left: '83%', size: 20, variant: 'plate',    dur: '10.8s', del: '-4.2s', swayX: '21px', spinDur: '19s', op: 0.97 }
      ];

      const glints = [
        { top: '13%', left: '22%', size: 7, dur: '4.2s', del: '0.3s' },
        { top: '18%', left: '73%', size: 6, dur: '5.1s', del: '1.7s' },
        { top: '26%', left: '48%', size: 8, dur: '4.8s', del: '2.9s' },
        { top: '34%', left: '15%', size: 6, dur: '5.5s', del: '0.9s' },
        { top: '31%', left: '84%', size: 7, dur: '4.4s', del: '2.2s' }
      ];

      const renderPellets = (list) => list.map((p) => `
        <div class="snow-fall-wrap" style="left: ${p.left}; --fall-dur: ${p.dur}; --fall-del: ${p.del}; --snow-op: ${p.op};">
          <div class="snow-sway-wrap" style="width: ${p.size}px; height: ${p.size}px; --sway-x: ${p.swayX}; --sway-dur: ${p.swayDur}; --sway-del: ${p.del};">
            <img src="${SNOW_PELLET_URI}" alt="" decoding="async" class="block pointer-events-none select-none" style="width: ${p.size * 3}px; height: ${p.size * 3}px; margin: ${-p.size}px; max-width: none;"/>
          </div>
        </div>`).join('');

      const renderFlakes = (list) => list.map((f) => `
        <div class="snow-fall-wrap" style="left: ${f.left}; --fall-dur: ${f.dur}; --fall-del: ${f.del}; --snow-op: ${f.op};">
          <div class="snow-sway-wrap" style="--sway-x: ${f.swayX}; --sway-dur: 4.4s; --sway-del: ${f.del};">
            <div class="snow-spin" style="width: ${f.size}px; height: ${f.size}px; --spin-dur: ${f.spinDur};">
              <img src="${SNOWFLAKE_URIS[f.variant]}" alt="" decoding="async" class="block pointer-events-none select-none" style="width: ${(f.size * 1.5).toFixed(1)}px; height: ${(f.size * 1.5).toFixed(1)}px; margin: ${(-f.size * 0.25).toFixed(1)}px; max-width: none;"/>
            </div>
          </div>
        </div>`).join('');

      const renderGlints = glints.map((g) => `
        <div class="snow-glint" style="top: ${g.top}; left: ${g.left}; width: ${g.size}px; height: ${g.size}px; --g-dur: ${g.dur}; --g-del: ${g.del};"></div>`
      ).join('');

      scope.setForeHtml(`
        ${renderPellets(forePellets)}
        ${renderFlakes(foreFlakes)}
      `);
      scope.setBackHtml(`
        <div class="anim-snow-mist absolute -top-12 left-1/2 -translate-x-1/2 w-[110%] h-44 rounded-full bg-white/38 blur-3xl pointer-events-none"></div>
        <div class="anim-snow-mist absolute top-[24%] left-[6%] w-40 h-40 rounded-full bg-[#e8f0f7]/55 blur-2xl pointer-events-none"></div>
        <div class="anim-snow-mist absolute top-[20%] right-[8%] w-44 h-44 rounded-full bg-white/40 blur-3xl pointer-events-none"></div>
        ${renderGlints}
        ${renderPellets(backPellets)}
        ${renderFlakes(backFlakes)}
      `);
    }
  }
};

// =========================================================================
// 4. 宣告式背景編譯器（供 catalog.json bgThemes 純設定檔主題使用）
// =========================================================================

export const DECLARATIVE_EFFECT_CSS = {
  fall: `
    @keyframes bgDeclFallDrift {
      0% { transform: translate3d(0, -36px, 0); opacity: 0; }
      10% { opacity: 0.92; }
      88% { opacity: 0.92; }
      100% { transform: translate3d(-24px, 105vh, 0); opacity: 0; }
    }
    @keyframes bgDeclSwayX {
      0% { transform: translate3d(calc(var(--sway-x, 16px) * -1), 0, 0); }
      100% { transform: translate3d(var(--sway-x, 16px), 0, 0); }
    }
    @keyframes bgDeclSpin {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }
    .bg-decl-fall-wrap {
      position: absolute;
      top: 0;
      opacity: 0;
      animation: bgDeclFallDrift var(--fall-dur, 12s) linear infinite var(--fall-del, 0s) both;
      pointer-events: none;
      will-change: transform, opacity;
    }
    .bg-decl-sway-wrap {
      animation: bgDeclSwayX var(--sway-dur, 4.2s) ease-in-out infinite alternate var(--sway-del, 0s);
      pointer-events: none;
      will-change: transform;
    }
    .bg-decl-spin {
      animation: bgDeclSpin var(--spin-dur, 16s) linear infinite;
      pointer-events: none;
      will-change: transform;
    }
  `,
  rise: `
    @keyframes bgDeclRiseUp {
      0% { transform: translate3d(0, 0, 0); opacity: 0; }
      8% { opacity: 0.95; }
      82% { opacity: 0.95; }
      100% { opacity: 0; transform: translate3d(0, var(--rise-h, -620px), 0); }
    }
    @keyframes bgDeclWobbleX {
      0% { transform: translate3d(-14px, 0, 0) rotate(-3deg); }
      100% { transform: translate3d(14px, 0, 0) rotate(3deg); }
    }
    .bg-decl-rise-wrap {
      position: absolute;
      animation: bgDeclRiseUp var(--dur, 12s) linear infinite var(--del, 0s);
      pointer-events: none;
      will-change: transform, opacity;
    }
    .bg-decl-wobble-wrap {
      animation: bgDeclWobbleX 4s ease-in-out infinite alternate;
      pointer-events: none;
      will-change: transform;
    }
  `,
  twinkle: `
    @keyframes bgDeclTwinkleCycle {
      0% { transform: scale(0.2) rotate(0deg); opacity: 0; }
      25% { transform: scale(1.05) rotate(6deg); opacity: 0.95; }
      55% { transform: scale(1.22) rotate(10deg); opacity: 1; }
      100% { transform: scale(0.2) rotate(0deg); opacity: 0; }
    }
    .bg-decl-twinkle-node {
      position: absolute;
      pointer-events: none;
      animation: bgDeclTwinkleCycle ease-in-out forwards;
      will-change: transform, opacity;
    }
  `,
  cloudDrift: `
    @keyframes cloudFloatLeftToRight {
      0% { transform: translate3d(-240px, 0, 0); }
      100% { transform: translate3d(450px, 0, 0); }
    }
  `
};

/**
 * 將 catalog.json 中的宣告式背景條目編譯為 BgManager 標準 Theme 物件。
 * @param {{ id: string, sky?: string, image?: string, thumb?: string, effect?: object }} entry
 * @param {string} [assetVer='']
 */
export function compileDeclarativeTheme(entry, assetVer = '') {
  if (!entry || (!entry.sky && !entry.image)) {
    throw new Error(`Declarative bgTheme "${entry?.id || 'unknown'}" requires sky or image`);
  }

  const imageUrl = entry.image ? withAssetVer(entry.image, assetVer) : '';
  const compiledSky = imageUrl
    ? `url('${imageUrl}') center/cover no-repeat${entry.sky ? `, ${entry.sky}` : ''}`
    : entry.sky;

  const thumbUrl = entry.thumb ? withAssetVer(entry.thumb, assetVer) : '';
  const thumbSvg = thumbUrl
    ? `<img src="${thumbUrl}" alt="" class="w-full h-full object-cover rounded-lg"/>`
    : `<div class="w-full h-full rounded-lg" style="background: ${compiledSky};"></div>`;

  const eff = entry.effect || null;
  if (!eff) {
    return { sky: compiledSky, css: '', thumbSvg, mount() {} };
  }

  const css = DECLARATIVE_EFFECT_CSS[eff.type];
  if (!css) {
    throw new Error(`Unsupported declarative background effect type: ${eff.type}`);
  }

  if (eff.type === 'fall') {
    const sprite = withAssetVer(eff.sprite, assetVer);
    return {
      sky: compiledSky,
      css,
      thumbSvg,
      mount(scope) {
        mountFallingSprites(scope, { ...eff, sprite });
      }
    };
  }

  if (eff.type === 'rise') {
    const sprite = withAssetVer(eff.sprite, assetVer);
    return {
      sky: compiledSky,
      css,
      thumbSvg,
      mount(scope) {
        mountRisingSprites(scope, { ...eff, sprite });
      }
    };
  }

  if (eff.type === 'twinkle') {
    const colors = Array.isArray(eff.colors) && eff.colors.length
      ? eff.colors
      : ['#ffffff', '#fff9d2', '#e0f2fe'];
    const customSprite = eff.sprite ? withAssetVer(eff.sprite, assetVer) : '';
    return {
      sky: compiledSky,
      css,
      thumbSvg,
      mount(scope) {
        mountTwinklePool(scope, {
          layer: eff.layer || 'back',
          poolSize: eff.count || 14,
          staggerMs: eff.staggerMs ?? 200,
          respawnRange: eff.respawnRange || [100, 500],
          leftRange: eff.leftRange || [6, 90],
          topRange: eff.topRange || [5, 63],
          durRange: eff.durRange || [2.4, 5.0],
          nodeClass: 'bg-decl-twinkle-node',
          render: (s) => {
            const size = 8 + Math.floor(s.prng() * 7);
            const color = colors[Math.floor(s.prng() * colors.length)];
            return {
              src: customSprite || getStarDataUri(color),
              size,
              boxPx: size * 1.5,
              marginPx: -size * 0.25
            };
          }
        });
      }
    };
  }

  // eff.type === 'cloudDrift'
  const cloudUri = eff.cloudImage
    ? withAssetVer(eff.cloudImage, assetVer)
    : (eff.preset === 'sunset' ? SUNSET_CLOUD_URI : MORNING_CLOUD_URI);
  return {
    sky: compiledSky,
    css,
    thumbSvg,
    mount(scope) {
      mountCloudDrift(scope, {
        cloudUri,
        baseW: eff.baseW || 320,
        baseH: eff.baseH || 180,
        pad: eff.pad ?? 24
      });
    }
  };
}
