// 隨筆花園：進場過場動畫深模組（Deep Module）
// 職責：無 DOM 狀態機（createIntroCycle）+ 瀏覽器 SVG/雲霧視差適配器（createIntroScreen）

const STYLE_ID = 'essay-garden-intro-styles';
const VALID_ISLANDS = new Set(['forest', 'flowerbed', 'oasis']);
const VALID_SKIES = new Set(['morning', 'sunset', 'night', 'rain', 'bubbles', 'snow']);

const CLOUD_RATIO = 360 / 240;
const CLOUD_PATHS = [
  'M4 240C2 178 24 128 64 116C74 72 114 42 162 46C198 20 250 28 276 68C314 74 344 108 352 152C358 184 358 214 356 240Z',
  'M4 240C4 182 28 134 72 126C92 78 140 44 190 54C226 24 278 38 296 82C330 92 352 128 354 170C356 196 356 220 356 240Z',
  'M4 240C2 174 26 122 76 110C100 62 150 32 204 44C244 22 292 42 308 86C338 100 354 136 354 176C356 202 356 222 356 240Z'
];
const CLOUD_TIERS = ['far', 'mid', 'near'];
const FILL_BY_TIER = {
  far: 'var(--intro-mist-far)',
  mid: 'var(--intro-mist-mid)',
  near: 'var(--intro-mist-near)'
};

/**
 * 無 DOM 純幾何計算：依視窗寬高算出嚴格等比（1.5:1）且隨長寬比自動增補排數與欄數的雲霧配置。
 */
export function computeIntroCloudLayout(vw, vh) {
  const safeW = Math.max(240, Number(vw) || 375);
  const safeH = Math.max(320, Number(vh) || 667);
  const cloudH = Math.max(180, Math.min(safeW * 0.62, safeH * 0.44, 380));
  const cloudW = cloudH * CLOUD_RATIO;

  const startY = Math.round(safeH * 0.02);
  const endY = safeH - cloudH * 0.80;
  const spanY = Math.max(0, endY - startY);
  const maxRowStep = cloudH * 0.56;
  const rows = Math.max(3, Math.ceil(spanY / maxRowStep) + 1);
  const rowStep = rows > 1 ? spanY / (rows - 1) : 0;

  const halfSpan = safeW * 0.5 + cloudW * 0.22;
  const maxColStep = cloudW * 0.62;
  const colsPerSide = Math.max(1, Math.ceil(Math.max(0, halfSpan - cloudW) / maxColStep) + 1);

  const outerBleed = cloudW * 0.18;
  const innerTargetLeft = safeW * 0.5 + cloudW * 0.24 - cloudW;
  const colStep = colsPerSide > 1 ? Math.max(cloudW * 0.32, (innerTargetLeft + outerBleed) / (colsPerSide - 1)) : 0;

  const clouds = [];
  for (let r = 0; r < rows; r += 1) {
    const tierIdx = Math.min(2, Math.floor(((r + 0.5) * 3) / rows));
    const tier = CLOUD_TIERS[tierIdx];
    const baseTop = startY + r * rowStep;
    const rowShiftPx = (r % 2 === 1 ? -1 : 1) * cloudW * 0.03;

    for (let c = 0; c < colsPerSide; c += 1) {
      clouds.push({
        side: 'l',
        tier,
        leftPx: -outerBleed + rowShiftPx + c * colStep,
        topPx: baseTop,
        widthPx: cloudW,
        heightPx: cloudH,
        variant: (r + c) % CLOUD_PATHS.length,
        flip: false
      });
      clouds.push({
        side: 'r',
        tier,
        leftPx: safeW + outerBleed - cloudW + rowShiftPx - c * colStep,
        topPx: baseTop + cloudH * 0.07,
        widthPx: cloudW,
        heightPx: cloudH,
        variant: (r + c + 1) % CLOUD_PATHS.length,
        flip: true
      });
    }
  }

  return { cloudW, cloudH, rows, colsPerSide, clouds };
}

const DEFAULT_TIMERS = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id)
};

/**
 * 進場過場無 DOM 狀態機：管理單輪繪製計時、慢網重繪迴圈、就緒標記與略過/離場切換。
 */
export function createIntroCycle({
  cycleMs = 2500,
  exitMs = 1520,
  isReducedMotion = false,
  timers = DEFAULT_TIMERS,
  onRedraw = null,
  onPartingStart = null,
  onComplete = null
} = {}) {
  const effCycleMs = isReducedMotion ? 180 : cycleMs;
  const effExitMs = isReducedMotion ? 220 : exitMs;

  let phase = 'idle'; // 'idle' | 'drawing' | 'parting' | 'done'
  let isReady = false;
  let redrawCount = 0;
  let activeTimerId = null;

  function clearActiveTimer() {
    if (activeTimerId !== null) {
      timers.clearTimeout(activeTimerId);
      activeTimerId = null;
    }
  }

  function startParting() {
    if (phase === 'parting' || phase === 'done') return;
    clearActiveTimer();
    phase = 'parting';
    if (typeof onPartingStart === 'function') onPartingStart();
    activeTimerId = timers.setTimeout(() => {
      activeTimerId = null;
      if (phase === 'done') return;
      phase = 'done';
      if (typeof onComplete === 'function') onComplete();
    }, effExitMs);
  }

  function scheduleCycle() {
    clearActiveTimer();
    activeTimerId = timers.setTimeout(() => {
      activeTimerId = null;
      if (phase !== 'drawing') return;
      if (isReady) {
        startParting();
        return;
      }
      redrawCount += 1;
      if (typeof onRedraw === 'function') onRedraw(redrawCount);
      scheduleCycle();
    }, effCycleMs);
  }

  return {
    start() {
      clearActiveTimer();
      phase = 'drawing';
      isReady = false;
      redrawCount = 0;
      scheduleCycle();
    },
    setReady() {
      isReady = true;
    },
    skip() {
      if (phase === 'drawing' && isReady) {
        startParting();
      }
    },
    dispose() {
      clearActiveTimer();
      phase = 'done';
    },
    getState() {
      return { phase, isReady, redrawCount };
    }
  };
}

const INTRO_CSS = `
  #intro-overlay.intro-overlay {
    position: fixed;
    inset: 0;
    z-index: 60;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    user-select: none;
    touch-action: manipulation;
    font-family: "PingFang TC", "Hiragino Sans CNS", "Microsoft JhengHei", -apple-system, BlinkMacSystemFont, sans-serif;
    --intro-paper-c1: #fffdf8;
    --intro-paper-c2: #f8f1e3;
    --intro-paper-c3: #ede2cd;
    --intro-mist-far: #e2d8c7;
    --intro-mist-mid: #f1e8da;
    --intro-mist-near: #fffdf8;
    --intro-ink-main: #2b5e4e;
    --intro-ink-title: #1d4237;
    --intro-ink-sub: #786b5e;
    --intro-seed-gold: #df8a2b;
    --intro-petal-fill: #fff1cc;
    --intro-petal-stroke: #df8a2b;
    --intro-leaf-fill: #cde7cf;
    --intro-bark-fill: #c79a74;
    --intro-bark-stroke: #6e4e3d;
    --intro-canopy-back: #86bc8e;
    --intro-canopy-mid: #a4d2aa;
    --intro-canopy-front: #c2e5c3;
    --intro-cactus-fill: #bfe0be;
    --intro-lotus-back: #ffd6b2;
    --intro-lotus-mid: #ffb79c;
    --intro-lotus-front: #fff0be;
    --intro-lotus-stroke: #c66a3c;
    --intro-sand-stroke: #c8944f;
  }
  #intro-overlay.intro-overlay[data-sky="sunset"] {
    --intro-paper-c1: #fff8f0;
    --intro-paper-c2: #f8e5d7;
    --intro-paper-c3: #eecac0;
    --intro-mist-far: #efd0c5;
    --intro-mist-mid: #f8e3d9;
    --intro-mist-near: #fff6ee;
    --intro-ink-main: #8f4141;
    --intro-ink-title: #5f2d34;
    --intro-ink-sub: #8b5a55;
    --intro-seed-gold: #e07b39;
    --intro-petal-fill: #ffe2c4;
    --intro-petal-stroke: #d96b38;
    --intro-leaf-fill: #e4d2ba;
    --intro-bark-fill: #c79476;
    --intro-bark-stroke: #6e423e;
    --intro-canopy-back: #a8b98f;
    --intro-canopy-mid: #c1cc9f;
    --intro-canopy-front: #dbe1bc;
    --intro-cactus-fill: #c7d9b5;
  }
  #intro-overlay.intro-overlay[data-sky="night"] {
    --intro-paper-c1: #1c2947;
    --intro-paper-c2: #131c34;
    --intro-paper-c3: #0b1122;
    --intro-mist-far: #263961;
    --intro-mist-mid: #1f2f52;
    --intro-mist-near: #182544;
    --intro-ink-main: #93cfad;
    --intro-ink-title: #f6e9cc;
    --intro-ink-sub: #b4c2dc;
    --intro-seed-gold: #f0c96d;
    --intro-petal-fill: #30426b;
    --intro-petal-stroke: #f0c96d;
    --intro-leaf-fill: #274a47;
    --intro-bark-fill: #6f5443;
    --intro-bark-stroke: #d4b48a;
    --intro-canopy-back: #203d3c;
    --intro-canopy-mid: #284b47;
    --intro-canopy-front: #335c54;
    --intro-cactus-fill: #2b4d48;
    --intro-lotus-back: #5d3e4b;
    --intro-lotus-mid: #7d4c55;
    --intro-lotus-front: #4a405f;
    --intro-lotus-stroke: #f0c96d;
    --intro-sand-stroke: #d7b16a;
  }
  #intro-overlay.intro-overlay[data-sky="rain"] {
    --intro-paper-c1: #f9fefb;
    --intro-paper-c2: #e7f6ef;
    --intro-paper-c3: #d4ece2;
    --intro-mist-far: #d7efe6;
    --intro-mist-mid: #eaf7f2;
    --intro-mist-near: #f8fdfb;
    --intro-ink-main: #226252;
    --intro-ink-title: #17493d;
    --intro-ink-sub: #547d70;
    --intro-seed-gold: #e59934;
    --intro-petal-fill: #fff3ca;
    --intro-petal-stroke: #df8f2e;
    --intro-leaf-fill: #bde7cd;
    --intro-bark-fill: #bc9373;
    --intro-bark-stroke: #63493a;
    --intro-canopy-back: #7bc098;
    --intro-canopy-mid: #9ad4b0;
    --intro-canopy-front: #bce8cb;
    --intro-cactus-fill: #b4e2c2;
  }
  #intro-overlay.intro-overlay[data-sky="bubbles"] {
    --intro-paper-c1: #fdfafe;
    --intro-paper-c2: #f1ebf8;
    --intro-paper-c3: #e3ddf2;
    --intro-mist-far: #e2daf2;
    --intro-mist-mid: #efeaf8;
    --intro-mist-near: #fbf8fe;
    --intro-ink-main: #2a5760;
    --intro-ink-title: #1d424b;
    --intro-ink-sub: #6b6884;
    --intro-seed-gold: #e28d6b;
    --intro-petal-fill: #ffe8e3;
    --intro-petal-stroke: #da7d73;
    --intro-leaf-fill: #c1e4de;
    --intro-bark-fill: #be9784;
    --intro-bark-stroke: #624a4c;
    --intro-canopy-back: #83bfb9;
    --intro-canopy-mid: #9fd2cb;
    --intro-canopy-front: #bfe4de;
    --intro-cactus-fill: #b9dfd8;
    --intro-lotus-back: #f8d4e4;
    --intro-lotus-mid: #f3b8ce;
    --intro-lotus-front: #fff0e6;
    --intro-lotus-stroke: #c46e8d;
  }
  #intro-overlay.intro-overlay[data-sky="snow"] {
    --intro-paper-c1: #fcfdff;
    --intro-paper-c2: #eef4fa;
    --intro-paper-c3: #dde7f2;
    --intro-mist-far: #dce7f3;
    --intro-mist-mid: #ecf2f9;
    --intro-mist-near: #fafcfe;
    --intro-ink-main: #355868;
    --intro-ink-title: #223d4c;
    --intro-ink-sub: #657b8a;
    --intro-seed-gold: #e29d47;
    --intro-petal-fill: #fff2d4;
    --intro-petal-stroke: #d98e3a;
    --intro-leaf-fill: #c6dee3;
    --intro-bark-fill: #ad8d78;
    --intro-bark-stroke: #5b4840;
    --intro-canopy-back: #88afb8;
    --intro-canopy-mid: #a4c6cf;
    --intro-canopy-front: #c5dfe5;
    --intro-cactus-fill: #b4d4da;
  }

  #intro-overlay.is-parting { pointer-events: none; }
  #intro-overlay.is-hidden { display: none; pointer-events: none; }

  #intro-overlay .intro-mist-tint {
    position: absolute;
    inset: 0;
    background: radial-gradient(circle at 50% 42%, var(--intro-paper-c1) 0%, var(--intro-paper-c2) 58%, var(--intro-paper-c3) 100%);
    transition: opacity 720ms ease-out 200ms;
  }
  #intro-overlay.is-parting .intro-mist-tint { opacity: 0; }

  #intro-overlay .intro-mist-clouds {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 2;
  }
  #intro-overlay .intro-mist-cloud {
    position: absolute;
    pointer-events: none;
    will-change: transform, opacity;
    filter: drop-shadow(0 -3px 8px rgba(32, 56, 48, 0.055));
  }
  #intro-overlay .intro-mist-cloud[data-tier="far"] {
    opacity: 1;
    z-index: 2;
    transition: transform 1500ms cubic-bezier(0.32, 0.08, 0.2, 1), opacity 480ms ease-in 980ms;
  }
  #intro-overlay .intro-mist-cloud[data-tier="mid"] {
    opacity: 1;
    z-index: 3;
    transition: transform 1180ms cubic-bezier(0.32, 0.08, 0.2, 1), opacity 420ms ease-in 720ms;
  }
  #intro-overlay .intro-mist-cloud[data-tier="near"] {
    opacity: 1;
    z-index: 4;
    transition: transform 860ms cubic-bezier(0.32, 0.08, 0.2, 1), opacity 360ms ease-in 480ms;
  }
  #intro-overlay.is-parting .intro-mist-cloud[data-tier="far"] {
    transform: translate3d(calc(var(--intro-dir, -1) * 104vw), -6px, 0);
    opacity: 0;
  }
  #intro-overlay.is-parting .intro-mist-cloud[data-tier="mid"] {
    transform: translate3d(calc(var(--intro-dir, -1) * 116vw), 0, 0);
    opacity: 0;
  }
  #intro-overlay.is-parting .intro-mist-cloud[data-tier="near"] {
    transform: translate3d(calc(var(--intro-dir, -1) * 128vw), 6px, 0);
    opacity: 0;
  }

  #intro-overlay .intro-sky-deco {
    display: none;
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 5;
    transition: opacity 500ms ease;
  }
  #intro-overlay[data-sky="rain"] .intro-sky-deco-rain,
  #intro-overlay[data-sky="bubbles"] .intro-sky-deco-bubbles,
  #intro-overlay[data-sky="snow"] .intro-sky-deco-snow { display: block; }
  #intro-overlay.is-parting .intro-sky-deco { opacity: 0; }

  #intro-overlay .intro-deco-rainbow {
    position: absolute;
    top: 8%;
    left: 50%;
    transform: translateX(-50%);
    width: min(100%, 440px);
    height: auto;
  }
  #intro-overlay .intro-deco-bubble {
    position: absolute;
    border-radius: 9999px;
    background: radial-gradient(circle at 32% 28%, rgba(255, 255, 255, 0.92) 0%, rgba(145, 215, 245, 0.32) 55%, rgba(226, 162, 242, 0.44) 100%);
    border: 1.4px solid rgba(255, 255, 255, 0.95);
    box-shadow: 0 2px 8px rgba(130, 120, 175, 0.16);
    animation: intro-bubble-drift 1900ms ease-out both;
  }
  #intro-overlay .intro-deco-flake {
    position: absolute;
    color: #7fa7c4;
    filter: drop-shadow(0 0 6px rgba(255, 255, 255, 0.95));
    animation: intro-snow-fall 2000ms ease-out both;
  }

  #intro-overlay .intro-hero-center {
    position: relative;
    z-index: 8;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    transition:
      opacity 900ms ease-out 240ms,
      transform 1180ms cubic-bezier(0.32, 0.08, 0.2, 1);
  }
  #intro-overlay.is-parting .intro-hero-center { opacity: 0; transform: translateY(-22px) scale(0.96); }

  #intro-overlay .intro-skip-hint {
    position: absolute;
    bottom: max(22px, calc(14px + env(safe-area-inset-bottom, 0px)));
    left: 50%;
    transform: translateX(-50%);
    z-index: 15;
    font-size: 12px;
    color: var(--intro-ink-sub);
    opacity: 0.72;
    letter-spacing: 0.06em;
    white-space: nowrap;
    transition: opacity 220ms ease;
  }
  #intro-overlay.is-parting .intro-skip-hint { opacity: 0; }

  #intro-overlay .intro-illo-group { display: none; }
  #intro-overlay[data-island="forest"] .intro-illo-group[data-illo="forest"],
  #intro-overlay[data-island="flowerbed"] .intro-illo-group[data-illo="flowerbed"],
  #intro-overlay[data-island="oasis"] .intro-illo-group[data-illo="oasis"] { display: block; }

  #intro-overlay .is-anim-reset,
  #intro-overlay .is-anim-reset * { animation-name: none !important; }

  @keyframes intro-bubble-drift { 0% { opacity: 0; transform: translateY(16px) scale(0.75); } 45% { opacity: 0.94; } 100% { opacity: 0.82; transform: translateY(-22px) scale(1); } }
  @keyframes intro-snow-fall { 0% { opacity: 0; transform: translateY(-10px) rotate(0deg); } 45% { opacity: 0.94; } 100% { opacity: 0.82; transform: translateY(20px) rotate(28deg); } }
  @keyframes intro-stroke-draw { to { stroke-dashoffset: 0; } }
  @keyframes intro-fade-up { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes intro-seed-fall { 0% { opacity: 0; transform: translateY(-22px) scale(0.8); } 100% { opacity: 1; transform: translateY(0) scale(1); } }
  @keyframes intro-ripple-out { 0% { opacity: 0.72; transform: scale(0.4); } 100% { opacity: 0; transform: scale(1.7); } }
  @keyframes intro-leaf-l { 0% { opacity: 0; transform: scale(0) rotate(14deg); } 100% { opacity: 1; transform: scale(1) rotate(0); } }
  @keyframes intro-leaf-r { 0% { opacity: 0; transform: scale(0) rotate(-14deg); } 100% { opacity: 1; transform: scale(1) rotate(0); } }
  @keyframes intro-bloom-pop { 0% { opacity: 0; transform: scale(0.18) rotate(-14deg); } 100% { opacity: 1; transform: scale(1) rotate(0); } }
  @keyframes intro-grow-up { 0% { opacity: 0; transform: scaleY(0.15) scaleX(0.84); } 100% { opacity: 1; transform: scaleY(1) scaleX(1); } }
  @keyframes intro-arm-out-l { 0% { opacity: 0; transform: scale(0.2) rotate(12deg); } 100% { opacity: 1; transform: scale(1) rotate(0); } }
  @keyframes intro-arm-out-r { 0% { opacity: 0; transform: scale(0.2) rotate(-12deg); } 100% { opacity: 1; transform: scale(1) rotate(0); } }
  @keyframes intro-soft-fade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes intro-pollen-rise { 0% { opacity: 0; transform: translateY(6px); } 35% { opacity: 0.92; } 100% { opacity: 0; transform: translateY(-18px); } }

  #intro-overlay .intro-draw-ground { stroke-dasharray: 100; stroke-dashoffset: 100; animation: intro-stroke-draw 520ms ease-out 60ms forwards; }
  #intro-overlay .intro-draw-stem { stroke-dasharray: 100; stroke-dashoffset: 100; animation: intro-stroke-draw 620ms cubic-bezier(0.25, 0.46, 0.45, 0.94) 300ms forwards; }
  #intro-overlay .intro-anim-seed { transform-origin: 90px 128px; animation: intro-seed-fall 480ms cubic-bezier(0.22, 1, 0.36, 1) 80ms both; }
  #intro-overlay .intro-anim-rip { transform-origin: 90px 131px; animation: intro-ripple-out 700ms ease-out 260ms both; }
  #intro-overlay .intro-anim-leaf-l { transform-origin: 90px 100px; animation: intro-leaf-l 460ms cubic-bezier(0.34, 1.56, 0.64, 1) 480ms both; }
  #intro-overlay .intro-anim-leaf-r { transform-origin: 90.5px 89px; animation: intro-leaf-r 460ms cubic-bezier(0.34, 1.56, 0.64, 1) 600ms both; }
  #intro-overlay .intro-anim-bloom-center { transform-origin: 90px 55px; animation: intro-bloom-pop 560ms cubic-bezier(0.34, 1.56, 0.64, 1) 860ms both; }
  #intro-overlay .intro-anim-trunk { transform-origin: 90px 127px; animation: intro-grow-up 640ms cubic-bezier(0.22, 1, 0.36, 1) 240ms both; }
  #intro-overlay .intro-t-wave-1 { animation: intro-bloom-pop 500ms cubic-bezier(0.34, 1.56, 0.64, 1) 520ms both; }
  #intro-overlay .intro-t-wave-2 { animation: intro-bloom-pop 520ms cubic-bezier(0.34, 1.56, 0.64, 1) 680ms both; }
  #intro-overlay .intro-t-wave-3 { animation: intro-bloom-pop 540ms cubic-bezier(0.34, 1.56, 0.64, 1) 840ms both; }
  #intro-overlay .intro-anim-cactus-body { transform-origin: 90px 128px; animation: intro-grow-up 760ms cubic-bezier(0.22, 1, 0.36, 1) 220ms both; }
  #intro-overlay .intro-anim-cactus-arml { transform-origin: 80px 104px; animation: intro-arm-out-l 560ms cubic-bezier(0.34, 1.56, 0.64, 1) 580ms both; }
  #intro-overlay .intro-anim-cactus-armr { transform-origin: 100px 96px; animation: intro-arm-out-r 560ms cubic-bezier(0.34, 1.56, 0.64, 1) 680ms both; }
  #intro-overlay .intro-anim-spines { animation: intro-soft-fade 420ms ease-out 820ms both; }
  #intro-overlay .intro-anim-lotus { transform-origin: 90px 64px; animation: intro-bloom-pop 640ms cubic-bezier(0.34, 1.56, 0.64, 1) 960ms both; }
  #intro-overlay .intro-anim-bud-side { transform-origin: 114px 69px; animation: intro-bloom-pop 500ms cubic-bezier(0.34, 1.56, 0.64, 1) 1080ms both; }
  #intro-overlay .intro-anim-pollen { animation: intro-pollen-rise 1500ms ease-out 1120ms both; }
  #intro-overlay .intro-t-up-1 { animation: intro-fade-up 580ms ease-out 260ms both; }
  #intro-overlay .intro-t-up-2 { animation: intro-fade-up 580ms ease-out 420ms both; }
  #intro-overlay .intro-t-up-3 { animation: intro-fade-up 580ms ease-out 560ms both; }

  @media (prefers-reduced-motion: reduce) {
    #intro-overlay * { animation: none !important; }
    #intro-overlay .intro-mist-tint,
    #intro-overlay .intro-mist-cloud,
    #intro-overlay .intro-sky-deco,
    #intro-overlay .intro-hero-center { transition-duration: 200ms !important; transition-delay: 0ms !important; }
  }
`;

function injectStylesOnce() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = INTRO_CSS;
  document.head.appendChild(style);
}

function renderMistCloudsMarkup(vw, vh) {
  const { clouds } = computeIntroCloudLayout(vw, vh);
  return clouds.map((c) => {
    const dir = c.side === 'r' ? 1 : -1;
    const path = `<path d="${CLOUD_PATHS[c.variant % CLOUD_PATHS.length]}" fill="${FILL_BY_TIER[c.tier]}"/>`;
    const body = c.flip ? `<g transform="translate(360 0) scale(-1 1)">${path}</g>` : path;
    return `<svg class="intro-mist-cloud" data-tier="${c.tier}" viewBox="0 0 360 240" fill="none" style="left:${c.leftPx.toFixed(1)}px;top:${c.topPx.toFixed(1)}px;width:${c.widthPx.toFixed(1)}px;height:${c.heightPx.toFixed(1)}px;--intro-dir:${dir};">${body}</svg>`;
  }).join('');
}

function buildOverlayMarkup() {
  const flakeSvg = (size) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17"/><path d="M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5"/></svg>`;

  return `
    <div class="intro-mist-tint"></div>
    <div class="intro-mist-clouds" aria-hidden="true"></div>

    <div class="intro-sky-deco intro-sky-deco-rain" aria-hidden="true">
      <svg class="intro-deco-rainbow" viewBox="0 0 340 200" fill="none">
        <g opacity="0.28">
          <path d="M24 168A146 146 0 0 1 316 168" stroke="#f7a098" stroke-width="5" stroke-linecap="round"/>
          <path d="M30 170A140 140 0 0 1 310 170" stroke="#f7d388" stroke-width="5" stroke-linecap="round"/>
          <path d="M36 172A134 134 0 0 1 304 172" stroke="#9fdcb9" stroke-width="5" stroke-linecap="round"/>
          <path d="M42 174A128 128 0 0 1 298 174" stroke="#9ad2eb" stroke-width="5" stroke-linecap="round"/>
        </g>
      </svg>
    </div>

    <div class="intro-sky-deco intro-sky-deco-bubbles" aria-hidden="true">
      <span class="intro-deco-bubble" style="width:18px;height:18px;left:18%;top:28%;animation-delay:120ms;"></span>
      <span class="intro-deco-bubble" style="width:12px;height:12px;left:76%;top:24%;animation-delay:280ms;"></span>
      <span class="intro-deco-bubble" style="width:15px;height:15px;left:80%;top:62%;animation-delay:200ms;"></span>
      <span class="intro-deco-bubble" style="width:10px;height:10px;left:22%;top:66%;animation-delay:360ms;"></span>
    </div>

    <div class="intro-sky-deco intro-sky-deco-snow" aria-hidden="true">
      <span class="intro-deco-flake" style="left:18%;top:18%;animation-delay:80ms;">${flakeSvg(15)}</span>
      <span class="intro-deco-flake" style="left:78%;top:22%;animation-delay:260ms;">${flakeSvg(13)}</span>
      <span class="intro-deco-flake" style="left:14%;top:52%;animation-delay:180ms;">${flakeSvg(13)}</span>
      <span class="intro-deco-flake" style="left:82%;top:56%;animation-delay:340ms;">${flakeSvg(14)}</span>
    </div>

    <div class="intro-hero-center">
      <svg id="intro-plant-svg" width="160" height="142" viewBox="0 0 180 164" fill="none" style="overflow:visible;">
        <g class="intro-illo-group" data-illo="forest">
          <ellipse class="intro-anim-rip" cx="90" cy="133" rx="22" ry="6" stroke="var(--intro-seed-gold)" stroke-width="1.5" stroke-opacity="0.7"/>
          <path class="intro-draw-ground" pathLength="100" d="M36 136C58 126 76 125 90 125C104 125 122 126 144 136" stroke="var(--intro-ink-main)" stroke-width="2.2" stroke-linecap="round"/>
          <path class="intro-draw-ground" pathLength="100" d="M56 142C74 138 106 138 124 142" stroke="var(--intro-ink-sub)" stroke-width="1.4" stroke-linecap="round" stroke-opacity="0.45"/>
          <g class="intro-anim-seed"><path d="M90 120C93.5 123 94.5 127 90 130C85.5 127 86.5 123 90 120Z" fill="var(--intro-seed-gold)"/></g>
          <g transform="translate(90 127) scale(0.88) translate(-90 -127)">
            <g class="intro-anim-trunk">
              <path d="M83 127C85 114 86 105 86 95L94 95C94 105 95 114 97 127C92 125.5 88 125.5 83 127Z" fill="var(--intro-bark-fill)" stroke="var(--intro-bark-stroke)" stroke-width="2" stroke-linejoin="round"/>
              <path d="M90 110C89.5 115 89.5 120 90 124" stroke="var(--intro-bark-stroke)" stroke-width="1.2" stroke-linecap="round" stroke-opacity="0.45"/>
            </g>
            <g class="intro-t-wave-1" style="transform-origin:90px 108px;">
              <path d="M46 105C58 84 74 76 90 76C106 76 122 84 134 105C122 110 110 104 100 109C93 111 87 111 80 109C70 104 58 110 46 105Z" fill="var(--intro-canopy-back)" stroke="var(--intro-ink-main)" stroke-width="2" stroke-linejoin="round"/>
              <path d="M66 98L70 91M114 98L110 91" stroke="var(--intro-ink-main)" stroke-width="1.3" stroke-linecap="round" stroke-opacity="0.45"/>
            </g>
            <g class="intro-t-wave-2" style="transform-origin:90px 84px;">
              <path d="M57 81C67 61 79 53 90 53C101 53 113 61 123 81C113 86 104 81 97 84C92 86 88 86 83 84C76 81 67 86 57 81Z" fill="var(--intro-canopy-mid)" stroke="var(--intro-ink-main)" stroke-width="2" stroke-linejoin="round"/>
              <path d="M75 74L78 68M105 74L102 68" stroke="var(--intro-ink-main)" stroke-width="1.3" stroke-linecap="round" stroke-opacity="0.45"/>
            </g>
            <g class="intro-t-wave-3" style="transform-origin:90px 59px;">
              <path d="M69 57C76 40 84 31 90 31C96 31 104 40 111 57C103 61 96 58 90 61C84 58 77 61 69 57Z" fill="var(--intro-canopy-front)" stroke="var(--intro-ink-main)" stroke-width="2" stroke-linejoin="round"/>
              <path d="M85 49L88 43M95 49L92 43" stroke="var(--intro-ink-main)" stroke-width="1.3" stroke-linecap="round" stroke-opacity="0.45"/>
              <circle cx="90" cy="28" r="2.6" fill="var(--intro-seed-gold)"/>
            </g>
          </g>
          <circle class="intro-anim-pollen" cx="58" cy="48" r="2.2" fill="var(--intro-seed-gold)"/>
          <circle class="intro-anim-pollen" cx="122" cy="46" r="2.1" fill="var(--intro-seed-gold)" style="animation-delay:1260ms;"/>
        </g>

        <g class="intro-illo-group" data-illo="flowerbed">
          <ellipse class="intro-anim-rip" cx="90" cy="131" rx="22" ry="6" stroke="var(--intro-seed-gold)" stroke-width="1.5" stroke-opacity="0.7"/>
          <path class="intro-draw-ground" pathLength="100" d="M40 135C58 125 76 123 90 123C104 123 122 125 140 135" stroke="var(--intro-ink-main)" stroke-width="2.2" stroke-linecap="round"/>
          <g class="intro-anim-seed"><path d="M90 118C94 121.5 95.5 126 90 129.5C84.5 126 86 121.5 90 118Z" fill="var(--intro-seed-gold)"/></g>
          <path class="intro-draw-stem" pathLength="100" d="M90 123C89 106 92 88 90 58" stroke="var(--intro-ink-main)" stroke-width="2.6" stroke-linecap="round"/>
          <g class="intro-anim-leaf-l">
            <path d="M90 100C73 99 61 89 62 79C73 78 85 86 90 100Z" fill="var(--intro-leaf-fill)" stroke="var(--intro-ink-main)" stroke-width="2" stroke-linejoin="round"/>
            <path d="M88 98C79 91 72 86 68 82" stroke="var(--intro-ink-main)" stroke-width="1.2" stroke-linecap="round" stroke-opacity="0.65"/>
          </g>
          <g class="intro-anim-leaf-r">
            <path d="M90.5 89C108 88 119 78 118 68C107 67 95 75 90.5 89Z" fill="var(--intro-leaf-fill)" stroke="var(--intro-ink-main)" stroke-width="2" stroke-linejoin="round"/>
            <path d="M92.5 87C102 80 108 75 112 71" stroke="var(--intro-ink-main)" stroke-width="1.2" stroke-linecap="round" stroke-opacity="0.65"/>
          </g>
          <g class="intro-anim-bloom-center">
            <circle cx="90" cy="43" r="7.5" fill="var(--intro-petal-fill)" stroke="var(--intro-petal-stroke)" stroke-width="1.8"/>
            <circle cx="101" cy="51" r="7.5" fill="var(--intro-petal-fill)" stroke="var(--intro-petal-stroke)" stroke-width="1.8"/>
            <circle cx="97" cy="63.5" r="7.5" fill="var(--intro-petal-fill)" stroke="var(--intro-petal-stroke)" stroke-width="1.8"/>
            <circle cx="83" cy="63.5" r="7.5" fill="var(--intro-petal-fill)" stroke="var(--intro-petal-stroke)" stroke-width="1.8"/>
            <circle cx="79" cy="51" r="7.5" fill="var(--intro-petal-fill)" stroke="var(--intro-petal-stroke)" stroke-width="1.8"/>
            <circle cx="90" cy="55" r="5.4" fill="var(--intro-seed-gold)"/>
          </g>
          <circle class="intro-anim-pollen" cx="64" cy="48" r="2.3" fill="var(--intro-seed-gold)"/>
          <circle class="intro-anim-pollen" cx="116" cy="45" r="2.1" fill="var(--intro-seed-gold)" style="animation-delay:1260ms;"/>
        </g>

        <g class="intro-illo-group" data-illo="oasis">
          <path class="intro-draw-ground" pathLength="100" d="M32 133C56 123 76 128 94 126C112 124 128 127 148 134" stroke="var(--intro-sand-stroke)" stroke-width="2.1" stroke-linecap="round"/>
          <path class="intro-draw-ground" pathLength="100" d="M52 140C72 136 108 136 128 140" stroke="var(--intro-sand-stroke)" stroke-width="1.4" stroke-linecap="round" stroke-opacity="0.5"/>
          <g class="intro-anim-cactus-arml"><path d="M81 108C70 108 62 104 60 95C59 89 59 84 61 80C63 76 69 76 70 81C71 86 71 91 73 94C75 96 78 96 81 96" fill="var(--intro-cactus-fill)" stroke="var(--intro-ink-main)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>
          <g class="intro-anim-cactus-armr"><path d="M99 101C110 101 118 96 119 86C120 80 120 75 117 71C114 68 109 69 109 74C108 79 108 84 106 87C104 89 101 89 99 89" fill="var(--intro-cactus-fill)" stroke="var(--intro-ink-main)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>
          <g class="intro-anim-cactus-body">
            <path d="M80 128C79 106 79 84 80 74C81 66 85 62 90 62C95 62 99 66 100 74C101 84 101 106 100 128C94 126.5 86 126.5 80 128Z" fill="var(--intro-cactus-fill)" stroke="var(--intro-ink-main)" stroke-width="2.1" stroke-linejoin="round"/>
            <path d="M86 67C85.5 85 85.5 106 86 124M94 67C94.5 85 94.5 106 94 124" stroke="var(--intro-ink-main)" stroke-width="1.2" stroke-linecap="round" stroke-opacity="0.35"/>
          </g>
          <g class="intro-anim-spines" stroke="var(--intro-ink-main)" stroke-width="1.2" stroke-linecap="round" opacity="0.6">
            <line x1="80" y1="80" x2="77" y2="78"/><line x1="100" y1="78" x2="103" y2="76"/>
            <line x1="80" y1="115" x2="77" y2="114"/><line x1="100" y1="114" x2="103" y2="112"/>
            <line x1="60" y1="89" x2="57" y2="87"/><line x1="119" y1="80" x2="122" y2="78"/>
          </g>
          <g class="intro-anim-lotus">
            <path d="M83 63C85 60 95 60 97 63" stroke="var(--intro-ink-main)" stroke-width="1.8" stroke-linecap="round"/>
            <path d="M90 61C82 58 72 52 72 44C72 39 78 39 83 45C87 50 89 56 90 61Z" fill="var(--intro-lotus-back)" stroke="var(--intro-lotus-stroke)" stroke-width="1.6" stroke-linejoin="round"/>
            <path d="M90 61C98 58 108 52 108 44C108 39 102 39 97 45C93 50 91 56 90 61Z" fill="var(--intro-lotus-back)" stroke="var(--intro-lotus-stroke)" stroke-width="1.6" stroke-linejoin="round"/>
            <path d="M90 62C83 56 78 47 80 39C82 34 87 36 89 44C90 50 90 56 90 62Z" fill="var(--intro-lotus-mid)" stroke="var(--intro-lotus-stroke)" stroke-width="1.6" stroke-linejoin="round"/>
            <path d="M90 62C97 56 102 47 100 39C98 34 93 36 91 44C90 50 90 56 90 62Z" fill="var(--intro-lotus-mid)" stroke="var(--intro-lotus-stroke)" stroke-width="1.6" stroke-linejoin="round"/>
            <path d="M90 62C84 54 84 41 90 34C96 41 96 54 90 62Z" fill="var(--intro-lotus-front)" stroke="var(--intro-lotus-stroke)" stroke-width="1.7" stroke-linejoin="round"/>
            <circle cx="90" cy="48" r="2.8" fill="var(--intro-seed-gold)"/>
          </g>
          <g class="intro-anim-bud-side"><path d="M114 69C110 64 111 58 114 55C117 58 118 64 114 69Z" fill="var(--intro-lotus-mid)" stroke="var(--intro-lotus-stroke)" stroke-width="1.4" stroke-linejoin="round"/></g>
          <circle class="intro-anim-pollen" cx="68" cy="42" r="2.2" fill="var(--intro-seed-gold)"/>
          <circle class="intro-anim-pollen" cx="114" cy="38" r="2" fill="var(--intro-seed-gold)" style="animation-delay:1260ms;"/>
        </g>
      </svg>

      <div class="intro-t-up-1" style="margin-top:2px;font-size:20px;font-weight:800;letter-spacing:0.16em;color:var(--intro-ink-title);">隨筆花園</div>
      <div class="intro-t-up-2" style="margin-top:5px;font-size:12px;font-weight:600;color:var(--intro-ink-sub);">寫下今日片段，灌溉一座小島</div>
      <div class="intro-t-up-3" id="intro-issue-label" style="margin-top:3px;font-size:12px;font-weight:700;color:var(--intro-ink-main);"></div>
    </div>
    <span class="intro-skip-hint">載入花園資料中…</span>
  `;
}

/**
 * 瀏覽器進場過場 DOM 適配器：管理單次 CSS 注入、植物重繪、雲霧視差撥開與點擊略過。
 */
export function createIntroScreen({
  overlayEl,
  cycleMs = 2500,
  exitMs = 1520,
  reducedMotion,
  timers = DEFAULT_TIMERS
} = {}) {
  const isReducedMotion = reducedMotion !== undefined
    ? Boolean(reducedMotion)
    : Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  let cycle = null;
  let userOnComplete = null;
  let initialized = false;
  let listenersBound = false;

  const onClickSkip = () => cycle?.skip();
  const onKeySkip = (e) => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
      e.preventDefault();
      cycle?.skip();
    }
  };

  function ensureDom() {
    if (!overlayEl) return;
    injectStylesOnce();
    if (!initialized) {
      overlayEl.innerHTML = buildOverlayMarkup();
      overlayEl.classList.add('intro-overlay');
      overlayEl.setAttribute('role', 'button');
      overlayEl.setAttribute('tabindex', '0');
      overlayEl.setAttribute('aria-label', '隨筆花園進場過場，載入完成後點擊可略過');
      initialized = true;
    }
  }

  function bindListeners() {
    if (!overlayEl || listenersBound) return;
    overlayEl.addEventListener('click', onClickSkip);
    overlayEl.addEventListener('keydown', onKeySkip);
    listenersBound = true;
  }

  function unbindListeners() {
    if (!overlayEl || !listenersBound) return;
    overlayEl.removeEventListener('click', onClickSkip);
    overlayEl.removeEventListener('keydown', onKeySkip);
    listenersBound = false;
  }

  function resetAnimation(node) {
    if (!node || !overlayEl) return;
    node.classList.add('is-anim-reset');
    void node.getBoundingClientRect();
    void overlayEl.offsetWidth;
    node.classList.remove('is-anim-reset');
  }

  function finishOverlay() {
    if (overlayEl) {
      overlayEl.parentElement?.removeAttribute('data-intro-drawing');
      overlayEl.classList.add('is-hidden');
      overlayEl.setAttribute('aria-hidden', 'true');
    }
    unbindListeners();
    const cb = userOnComplete;
    userOnComplete = null;
    if (typeof cb === 'function') cb();
  }

  return {
    start({ island = 'flowerbed', sky = 'morning', issueLabel = '', onComplete = null } = {}) {
      if (!overlayEl) {
        if (typeof onComplete === 'function') onComplete();
        return;
      }
      cycle?.dispose();
      ensureDom();
      userOnComplete = onComplete;

      overlayEl.dataset.island = VALID_ISLANDS.has(island) ? island : 'flowerbed';
      overlayEl.dataset.sky = VALID_SKIES.has(sky) ? sky : 'morning';

      const labelEl = overlayEl.querySelector('#intro-issue-label');
      if (labelEl) labelEl.textContent = issueLabel || '';

      const hintEl = overlayEl.querySelector('.intro-skip-hint');
      if (hintEl) hintEl.textContent = '載入花園資料中…';

      overlayEl.parentElement?.setAttribute('data-intro-drawing', 'true');
      overlayEl.classList.remove('intro-preload', 'is-parting', 'is-hidden');
      overlayEl.setAttribute('aria-hidden', 'false');

      const cloudsWrap = overlayEl.querySelector('.intro-mist-clouds');
      if (cloudsWrap) {
        const vw = overlayEl.clientWidth || globalThis.innerWidth || 375;
        const vh = overlayEl.clientHeight || globalThis.innerHeight || 667;
        cloudsWrap.innerHTML = renderMistCloudsMarkup(vw, vh);
      }

      resetAnimation(overlayEl);
      bindListeners();

      const plantSvg = overlayEl.querySelector('#intro-plant-svg');
      cycle = createIntroCycle({
        cycleMs,
        exitMs,
        isReducedMotion,
        timers,
        onRedraw: () => resetAnimation(plantSvg),
        onPartingStart: () => {
          overlayEl.parentElement?.removeAttribute('data-intro-drawing');
          overlayEl.classList.add('is-parting');
        },
        onComplete: finishOverlay
      });
      cycle.start();
    },

    setReady() {
      if (!overlayEl || !cycle) return;
      const hintEl = overlayEl.querySelector('.intro-skip-hint');
      if (hintEl) hintEl.textContent = '輕觸畫面略過';
      cycle.setReady();
    },

    isActive() {
      const phase = cycle?.getState().phase;
      return phase === 'drawing' || phase === 'parting';
    },

    getState() {
      return cycle ? cycle.getState() : { phase: 'idle', isReady: false, redrawCount: 0 };
    },

    dismiss() {
      cycle?.dispose();
      finishOverlay();
    }
  };
}
