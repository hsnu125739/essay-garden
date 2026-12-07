// 隨筆花園：Cozy Forest 設計系統、自製 Duotone SVG 圖標庫與 2.5D 手繪圖素渲染引擎
import {
  addDays,
  countEssayWords,
  getRarityProbabilities,
  getDecorAvailability,
  hasStreakBrokenYesterday,
  isCellForbidden,
  calcRequiredDays,
  canStorePlant,
  canPlaceStoredPlant,
  canStoreDecor,
  calcOverflowEnergy,
  getUserGroupSeedsUsedToday,
  canCreateGroupToday,
  listGroupBackpackPlants,
  previewForbiddenExpansionRecall
} from './engine.js?v=20261207b';
import { DEMO_ESSAY_ID } from './store.js?v=20261207b';
import { createGardenStore } from './cloud-store.js?v=20261207b';
import { bgManager } from './bg-manager.js?v=20261207b';
import {
  getPlantSpriteSpec,
  getDecorSpriteSpec as resolveDecorSpriteSpec,
  createIslandStage
} from './island-stage.js?v=20261207b';
import { createReactionTray } from './reaction-tray.js?v=20261207b';
import { createIntroScreen } from './intro-screen.js?v=20261207b';

const ASSET_VER = '20261207b';
const TAIL_PULL_THRESHOLD_PX = 52;

const RARITY_ZH = {
  common: '普通',
  rare: '稀有',
  epic: '史詩',
  legendary: '傳說'
};

const RARITY_STYLE = {
  common: { dot: '#8aa38c', badge: 'bg-[#eef4ee] text-[#456649] border-[#cfe0d0]', card: 'border-[#e5dec9] bg-white' },
  rare: { dot: '#5d9ec4', badge: 'bg-[#ebf4fa] text-[#2f6b8e] border-[#c8e1f0]', card: 'border-[#d2e4f0] bg-white' },
  epic: { dot: '#8d75c9', badge: 'bg-[#f3eefc] text-[#5e439c] border-[#dbd0f5]', card: 'border-[#d6c9f2] bg-white shadow-[0_2px_10px_-3px_rgba(141,117,201,0.2)]' },
  legendary: { dot: '#d9982b', badge: 'bg-[#fdf6e2] text-[#9a6312] border-[#f0db9c]', card: 'border-[#ebd18a] bg-gradient-to-b from-[#fffef8] to-[#fdf6e5] shadow-[0_4px_14px_-4px_rgba(217,152,43,0.26)]' }
};

function renderEmptySlotHtml(iconName, text) {
  return `<div class="py-3.5 px-3 rounded-2xl bg-[#f6f0e4]/75 border border-[#e8dfc9] flex items-center justify-center gap-2 text-[#786b5e]"><span class="w-7 h-7 rounded-xl bg-white/85 border border-[#e5dec9] flex items-center justify-center shrink-0">${icon(iconName, 'w-3.5 h-3.5')}</span><span class="text-xs font-medium">${text}</span></div>`;
}

let CARD_STYLES = [];
let CARD_STYLE_MAP = {};

function initCatalogLookups(cat) {
  CARD_STYLES = Array.isArray(cat?.cardStyles) ? cat.cardStyles : [];
  CARD_STYLE_MAP = Object.fromEntries(CARD_STYLES.map(c => [c.id, c]));
}

function resolveEssayCardStyle(essay) {
  if (essay?.cardStyle && CARD_STYLE_MAP[essay.cardStyle]) {
    return CARD_STYLE_MAP[essay.cardStyle];
  }
  const idStr = String(essay?.id || '');
  let hash = 0;
  for (let i = 0; i < idStr.length; i++) hash += idStr.charCodeAt(i);
  return CARD_STYLES[hash % CARD_STYLES.length];
}

function isDemoEssay(essay) {
  return essay?.id === DEMO_ESSAY_ID || essay?.id === 'essay_welcome' || Boolean(essay?.isDemo);
}

function resolveEssayMeta(essay, uid, garden) {
  const isDemo = isDemoEssay(essay);
  const isAuthor = !isDemo && Boolean(essay?.authorUid) && essay.authorUid === uid;
  const isGroup = !isDemo && garden?.type === 'group';
  const hideReactions = isGroup && Boolean(essay?.private);
  const authorDisplayName = isDemo
    ? (essay?.authorName || '美地嚮導')
    : store.getMemberDisplayName(essay?.authorUid);
  return { isDemo, isAuthor, isGroup, hideReactions, authorDisplayName };
}

function memoStyleAttr(card) {
  return `--memo-img:url('./assets/card/${card.id}.webp?v=${ASSET_VER}');--memo-bg:${card.bg};`;
}

function renderCardPickerHtml(selectedId) {
  const active = CARD_STYLE_MAP[selectedId] || CARD_STYLES[0];
  return `
    <div class="space-y-1.5">
      <div class="flex items-center justify-between text-xs">
        <span class="font-semibold text-[#5c5046]">便條紙款式</span>
        <span data-card-picker-name class="font-bold text-[#1d4237]">${active.name}</span>
      </div>
      <div class="flex items-center justify-between gap-1.5 px-0.5 py-0.5">
        ${CARD_STYLES.map(st => {
          const isSel = st.id === active.id;
          const ringCls = isSel ? 'ring-2 ring-[#2b5e4e] ring-offset-1 scale-105' : 'opacity-80 hover:opacity-100';
          return `<button type="button" data-pick-card="${st.id}" title="${st.name}" aria-label="${st.name}" aria-pressed="${isSel}"
            class="h-8 flex-1 rounded-lg border border-[#d8cbb8] transition overflow-hidden flex flex-col ${ringCls}"
            style="background-color:${st.bg}">
            <svg viewBox="0 0 28 20" class="w-full h-full block pointer-events-none" preserveAspectRatio="none">
              <rect width="28" height="20" fill="${st.bg}"/>
              <rect width="28" height="14" fill="${st.swatchBg}"/>
              ${st.motif}
            </svg>
          </button>`;
        }).join('')}
      </div>
    </div>`;
}

function bindCardPicker(rootEl, memoWrapEl, initialId, onChange) {
  const nameEl = rootEl.querySelector('[data-card-picker-name]');
  const buttons = rootEl.querySelectorAll('[data-pick-card]');
  buttons.forEach(btn => {
    btn.onclick = () => {
      const nextId = btn.dataset.pickCard;
      const st = CARD_STYLE_MAP[nextId];
      if (!st) return;
      if (memoWrapEl) {
        memoWrapEl.style.setProperty('--memo-img', `url('./assets/card/${st.id}.webp?v=${ASSET_VER}')`);
        memoWrapEl.style.setProperty('--memo-bg', st.bg);
      }
      if (nameEl) nameEl.textContent = st.name;
      buttons.forEach(b => {
        const active = b.dataset.pickCard === nextId;
        b.setAttribute('aria-pressed', String(active));
        b.classList.toggle('ring-2', active);
        b.classList.toggle('ring-[#2b5e4e]', active);
        b.classList.toggle('ring-offset-1', active);
        b.classList.toggle('scale-105', active);
        b.classList.toggle('opacity-80', !active);
      });
      if (onChange) onChange(nextId);
    };
  });
}

let store;
let config;
let catalog;
let islandStage = null;
let reactionTray = null;

const INTERACTIVE_MODALS = new Set(['editor', 'read_essay', 'auth']);
const renderedEssayMap = new Map();

const ui = {
  screen: 'home', // 'home' | 'garden' | 'essays'
  viewingGardenId: null,
  viewingRegionId: null,
  viewingEssayMonth: null,
  essaysAnim: null, // null | 'enter' | 'month'
  activeModal: null,
  modalData: null,
  placingMode: null,
  carouselDidDrag: false
};
let essaysTransitionTimer = null;
let pendingWriteLock = false;
const loadingEssayMonths = new Set();

function resolveEssayById(essayId) {
  if (!essayId) return null;
  if (ui.activeModal === 'read_essay' && ui.modalData?.id === essayId) {
    return ui.modalData;
  }
  return renderedEssayMap.get(essayId) || null;
}

async function runLockedAction(btnEl, loadingLabel, actionFn, onError = null) {
  if (pendingWriteLock) {
    showToast('雲端同步處理中，請稍候…');
    return;
  }
  if (btnEl && btnEl.disabled) return;
  pendingWriteLock = true;
  let origHtml = null;
  if (btnEl) {
    origHtml = btnEl.innerHTML;
    btnEl.disabled = true;
    btnEl.dataset.loading = 'true';
    if (loadingLabel) btnEl.textContent = loadingLabel;
  }
  try {
    await actionFn();
  } catch (err) {
    if (onError) onError(err);
    else showToast(err?.message || '操作失敗，請稍後再試');
  } finally {
    pendingWriteLock = false;
    if (btnEl && btnEl.isConnected) {
      btnEl.disabled = false;
      delete btnEl.dataset.loading;
      if (origHtml !== null) btnEl.innerHTML = origHtml;
    }
  }
}

function syncMonthTransition() {
  const monthTransition = store.checkMonthTransition();
  if (monthTransition?.needsPersonalThemePick) {
    ui.activeModal = 'theme_picker';
    ui.modalData = { month: monthTransition.month };
  } else {
    if (ui.activeModal === 'theme_picker') {
      ui.activeModal = null;
      ui.modalData = null;
    }
    if (monthTransition?.autoResolvedGroupTheme) {
      const tName = catalog.themes[monthTransition.autoResolvedGroupTheme]?.name;
      showToast(`新月份開始！團體區域已定案為「${tName}」`);
    }
  }
}

function refreshAfterBackgroundSync() {
  if (INTERACTIVE_MODALS.has(ui.activeModal)) {
    renderScreen();
    return;
  }
  syncMonthTransition();
  renderApp();
}

function clearEssaysTransition() {
  clearTimeout(essaysTransitionTimer);
  essaysTransitionTimer = null;
  const homeEl = document.getElementById('screen-home');
  if (homeEl) {
    homeEl.classList.remove('home-fade-out', 'absolute', 'inset-x-0', 'bottom-0', 'z-0');
    homeEl.classList.add('z-10');
    homeEl.style.top = '';
    if (ui.screen !== 'home') homeEl.classList.add('hidden');
  }
  const essaysHeader = document.querySelector('#screen-essays > header');
  if (essaysHeader) essaysHeader.classList.remove('essays-header-in');
}

function resetViewingRegion() {
  ui.viewingGardenId = null;
  ui.viewingRegionId = null;
}

function startPlacingMode(mode, { resetView = false, screen = null } = {}) {
  ui.placingMode = mode;
  ui.activeModal = null;
  if (resetView) resetViewingRegion();
  if (screen) ui.screen = screen;
  renderApp();
}

function goHome() {
  ui.screen = 'home';
  ui.essaysAnim = null;
  ui.placingMode = null;
  ui.activeModal = null;
  clearEssaysTransition();
  islandStage?.resetView();
  renderApp();
}

function openAllEssaysScreen() {
  clearEssaysTransition();
  const homeEl = document.getElementById('screen-home');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const animateEnter = !reduceMotion && ui.screen === 'home' && homeEl;
  const homeTop = animateEnter ? homeEl.offsetTop : 0;

  ui.screen = 'essays';
  ui.viewingEssayMonth = null;
  ui.essaysAnim = animateEnter ? 'enter' : null;
  ui.activeModal = null;
  renderApp();
  const listEl = document.getElementById('essays-day-list');
  if (listEl) listEl.scrollTop = 0;

  if (animateEnter) {
    homeEl.classList.remove('hidden', 'z-10');
    homeEl.style.top = `${homeTop}px`;
    homeEl.classList.add('absolute', 'inset-x-0', 'bottom-0', 'z-0', 'home-fade-out');
    essaysTransitionTimer = setTimeout(() => {
      clearEssaysTransition();
    }, 230);
  }
}

// ============================================================================
// 1. 自製 24x24 圓角雙色 (Duotone) SVG 圖標系統（零系統 Emoji，符合 Cozy UI 規範）
// ============================================================================
function icon(name, cls = 'w-4 h-4', style = '') {
  const paths = {
    sprout: `
      <path d="M8.5 20.5h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M12 20.5V10.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M12 13.8C8 13.8 5 11.2 4.8 7.4C8.4 7 11.6 9.3 12 13.8Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M12 11.2C12.4 6.8 15.6 4.5 19.2 4.9C19 8.7 16 11.2 12 11.2Z" fill="currentColor" fill-opacity="0.32" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`,
    quill: `
      <path d="M19.8 4.2C16.2 4 11.4 6.3 8.4 10.6C7.6 11.8 7.1 13.2 7.2 14.5L10.3 11.4" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M19.8 4.2C19.6 7.8 17.3 12.6 13 15.6C11.8 16.4 10.4 16.9 9.1 16.8L5.2 19.2L7.2 14.5" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M5.2 19.2L15.4 9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M4.2 20.2H11.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity="0.55"/>`,
    flame: `
      <path d="M12.2 3.2C14.8 6.4 18.2 8.9 18.2 13.6C18.2 17.3 15.4 20.2 12 20.2C8.6 20.2 5.8 17.3 5.8 13.6C5.8 11.1 7.1 9.2 8.4 7.7C8.6 9.3 9.5 10.2 10.2 10.5C9.8 7.6 10.8 5 12.2 3.2Z" fill="#f59e0b" fill-opacity="0.28" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M12 13.2C13.3 14.3 14 15.6 13.7 17C13.4 18.1 12.7 18.6 12 18.6C11.1 18.6 10.3 17.8 10.3 16.6C10.3 15.3 11.1 14.2 12 13.2Z" fill="#f59e0b" fill-opacity="0.55"/>`,
    bolt: `
      <path d="M13.6 3.5C13.9 3.1 14.6 3.4 14.4 3.9L12.7 10.2H17.1C17.8 10.2 18.2 11 17.7 11.6L10.4 20.5C10.1 20.9 9.4 20.6 9.6 20.1L11.3 13.8H6.9C6.2 13.8 5.8 13 6.3 12.4L13.6 3.5Z" fill="#38bdf8" fill-opacity="0.32" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`,
    pouch: `
      <path d="M8.8 7.5C6.2 9.6 4.8 12.7 5.2 15.8C5.6 18.6 8.3 20.2 12 20.2C15.7 20.2 18.4 18.6 18.8 15.8C19.2 12.7 17.8 9.6 15.2 7.5Z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M8.8 7.5L7.6 4.4C9.1 5 10.5 4.2 12 4C13.5 4.2 14.9 5 16.4 4.4L15.2 7.5" fill="currentColor" fill-opacity="0.26" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M8.2 7.8H15.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M12 11.6C10.7 12.5 10.3 14.1 11.1 15.2C11.9 16.1 13.3 15.7 13.7 14.4C14 13.3 13.2 12.2 12 11.6Z" fill="currentColor" fill-opacity="0.35"/>`,
    shop: `
      <path d="M4.8 10.5V18.8C4.8 19.7 5.5 20.4 6.4 20.4H17.6C18.5 20.4 19.2 19.7 19.2 18.8V10.5" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M3.5 9.2L5.2 4.4C5.4 3.9 5.9 3.6 6.4 3.6H17.6C18.1 3.6 18.6 3.9 18.8 4.4L20.5 9.2C20.5 10.6 19.2 11.5 17.8 11.4C16.6 11.3 15.7 10.5 15.4 9.5C15.1 10.6 14 11.4 12 11.4C10 11.4 8.9 10.6 8.6 9.5C8.3 10.5 7.4 11.3 6.2 11.4C4.8 11.5 3.5 10.6 3.5 9.2Z" fill="#df8a2b" fill-opacity="0.28" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M9.6 20.4V15.6C9.6 14.8 10.3 14.1 11.1 14.1H12.9C13.7 14.1 14.4 14.8 14.4 15.6V20.4" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>`,
    book: `
      <path d="M12 6.2C10.1 4.8 7.3 4.4 4.6 5.2C4.2 5.3 3.9 5.7 3.9 6.2V17.4C3.9 18.1 4.5 18.6 5.2 18.4C7.7 17.8 10.2 18.2 12 19.5C13.8 18.2 16.3 17.8 18.8 18.4C19.5 18.6 20.1 18.1 20.1 17.4V6.2C20.1 5.7 19.8 5.3 19.4 5.2C16.7 4.4 13.9 4.8 12 6.2Z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M12 6.2V19.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M6.8 9.2H9.5M6.8 12.2H9.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.65"/>
      <path d="M14.6 12.8C14.6 10.5 16.1 9.1 17.6 9.3C17.6 11.4 16.3 12.8 14.6 12.8Z" fill="currentColor" fill-opacity="0.35"/>`,
    album: `
      <rect x="3.8" y="4.8" width="16.4" height="14.4" rx="3.4" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8"/>
      <circle cx="8.6" cy="9.4" r="1.5" fill="currentColor" fill-opacity="0.75"/>
      <path d="M4.3 16.2C6.8 13.2 9.4 12.6 11.6 14.6C13.3 16.1 14.9 11.5 19.7 14.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
    users: `
      <circle cx="9.2" cy="8.4" r="2.9" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.8"/>
      <path d="M4.2 18.8C4.4 15.6 6.5 13.8 9.2 13.8C11.9 13.8 14 15.6 14.2 18.8" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="15.9" cy="9.4" r="2.2" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.7"/>
      <path d="M15.4 14.4C17.6 14.6 19.4 16.1 19.7 18.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`,
    settings: `
      <path d="M10.29 5.31L10.76 3.19L13.24 3.19L13.71 5.31L15.52 6.07L17.35 4.89L19.11 6.65L17.93 8.48L18.69 10.29L20.81 10.76L20.81 13.24L18.69 13.71L17.93 15.52L19.11 17.35L17.35 19.11L15.52 17.93L13.71 18.69L13.24 20.81L10.76 20.81L10.29 18.69L8.48 17.93L6.65 19.11L4.89 17.35L6.07 15.52L5.31 13.71L3.19 13.24L3.19 10.76L5.31 10.29L6.07 8.48L4.89 6.65L6.65 4.89L8.48 6.07Z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <circle cx="12" cy="12" r="3" fill="#fffdf8" stroke="currentColor" stroke-width="1.8"/>`,
    lock: `
      <rect x="5.4" y="10.4" width="13.2" height="9.6" rx="3.2" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8"/>
      <path d="M8.4 10.4V7.6C8.4 5.5 10 4 12 4C14 4 15.6 5.5 15.6 7.6V10.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="12" cy="15.1" r="1.2" fill="currentColor"/>`,
    chevLeft: `
      <path d="M15 5L8 12L15 19" stroke="#ffffff" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.88"/>
      <path d="M15 5L8 12L15 19" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
    chevRight: `
      <path d="M9 5L16 12L9 19" stroke="#ffffff" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.88"/>
      <path d="M9 5L16 12L9 19" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
    arrowLeft: `
      <path d="M18.5 12H5.8M5.8 12L11.2 6.6M5.8 12L11.2 17.4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
    expand: `
      <path d="M14.5 4.5H19.5V9.5M19.2 4.8L13.8 10.2M9.5 19.5H4.5V14.5M4.8 19.2L10.2 13.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`,
    heart: `
      <path d="M12 19.8C12 19.8 4.8 15 4.8 9.6C4.8 7 6.8 5 9.3 5C10.8 5 11.7 5.8 12 6.6C12.3 5.8 13.2 5 14.7 5C17.2 5 19.2 7 19.2 9.6C19.2 15 12 19.8 12 19.8Z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`,
    heartFilled: `
      <path d="M12 19.8C12 19.8 4.8 15 4.8 9.6C4.8 7 6.8 5 9.3 5C10.8 5 11.7 5.8 12 6.6C12.3 5.8 13.2 5 14.7 5C17.2 5 19.2 7 19.2 9.6C19.2 15 12 19.8 12 19.8Z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M8.4 8.6C8.5 7.8 9.1 7.2 9.9 7.2" stroke="#fffdf8" stroke-width="1.5" stroke-linecap="round"/>`,
    sunCheer: `
      <circle cx="12" cy="12" r="4.2" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.8"/>
      <path d="M12 3.5V5.3M12 18.7V20.5M3.5 12H5.3M18.7 12H20.5M6 6L7.3 7.3M16.7 16.7L18 18M18 6L16.7 7.3M7.3 16.7L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
    hugWarm: `
      <path d="M12 19C12 19 6.2 15.2 6.2 11C6.2 8.9 7.8 7.3 9.7 7.3C10.9 7.3 11.7 7.9 12 8.7C12.3 7.9 13.1 7.3 14.3 7.3C16.2 7.3 17.8 8.9 17.8 11C17.8 15.2 12 19 12 19Z" fill="currentColor" fill-opacity="0.26" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/>
      <path d="M4.2 10.6C3.5 13 4.8 15.8 7.6 17.4M19.8 10.6C20.5 13 19.2 15.8 16.4 17.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
    sproutReact: `
      <path d="M12 20V10.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
      <path d="M12 13.6C8.1 13.6 5.1 11.1 4.9 7.3C8.5 6.9 11.6 9.2 12 13.6Z" fill="currentColor" fill-opacity="0.32" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M12 11C12.4 6.7 15.5 4.4 19.1 4.8C18.9 8.6 15.9 11 12 11Z" fill="currentColor" fill-opacity="0.32" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`,
    sparkleReact: `
      <path d="M12 3.6C12.7 7.6 14.4 9.3 18.4 10C14.4 10.7 12.7 12.4 12 16.4C11.3 12.4 9.6 10.7 5.6 10C9.6 9.3 11.3 7.6 12 3.6Z" fill="currentColor" fill-opacity="0.3" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M18.2 15.2L18.8 16.8L20.4 17.4L18.8 18L18.2 19.6L17.6 18L16 17.4L17.6 16.8Z" fill="currentColor"/>
      <circle cx="6.2" cy="17.2" r="1.1" fill="currentColor" opacity="0.8"/>`
  };
  const styleAttr = style ? ` style="${style}"` : '';
  return `<svg viewBox="0 0 24 24" fill="none" class="${cls} shrink-0"${styleAttr}>${paths[name] || paths.sprout}</svg>`;
}

function syncToastOffset() {
  const el = document.getElementById('toast-bar');
  if (!el || el.classList.contains('hidden')) return;
  const banner = document.getElementById('priority-banner');
  const bannerVisible = banner && !banner.classList.contains('hidden') && banner.offsetHeight > 0;
  el.style.top = bannerVisible ? `${banner.offsetHeight + 8}px` : '';
}

function showToast(msg) {
  const el = document.getElementById('toast-bar');
  if (el) {
    el.textContent = msg;
    el.classList.remove('hidden');
    syncToastOffset();
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      el.classList.add('hidden');
      el.textContent = '';
    }, 3200);
  }
}

// ============================================================================
// 2. 2.5D 手繪圖素映射與等距島嶼渲染引擎（縮放基準與單格寬度皆讀取自 game-config.json spriteScale）
// ============================================================================
function getDecorSpriteSpec(itemId) {
  const item = store?.getDecorItem(itemId);
  return resolveDecorSpriteSpec(itemId, item ? { [itemId]: item } : null, catalog?.decor?.[0]);
}

function getDecorItemsForRegion(region) {
  const items = (catalog?.decor || [])
    .filter(d => d.theme === 'common' || d.theme === region.theme)
    .map(d => ({ ...d, avail: getDecorAvailability(d, region, catalog?.themes) }));
  return {
    commonItems: items.filter(d => d.theme === 'common'),
    themeItems: items.filter(d => d.theme !== 'common')
  };
}

function formatDecorTierLabel(item) {
  if (item.theme === 'common') return '三島通用';
  const thName = catalog?.themes?.[item.theme]?.name || item.theme;
  return item.minSize > 5 ? `${thName}・${item.minSize}×${item.minSize} 解鎖` : `${thName}・基礎款`;
}

// 依原島嶼／月份／品種／完美狀態合併背包內已長成植物，供背包與空格選單共用
function groupStoredPlants(plantsMap) {
  const groups = new Map();
  for (const p of Object.values(plantsMap || {})) {
    if (!p || !p.speciesId) continue;
    const isPerf = !p.hadWilt;
    const key = `${p.originGardenId || ''}|${p.month || ''}|${p.speciesId}|${isPerf ? 1 : 0}`;
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      groups.set(key, {
        key,
        sample: p,
        species: store.getSpecies(p.speciesId) || catalog.species[0],
        isPerfect: isPerf,
        count: 1
      });
    }
  }
  return Array.from(groups.values()).sort((a, b) => (
    String(b.sample.month || '').localeCompare(String(a.sample.month || ''))
    || a.species.name.localeCompare(b.species.name, 'zh-Hant')
  ));
}

function formatStoredPlantOriginLabel(storedPlant, orderedRegions) {
  const found = (orderedRegions || []).find(item => item.region?.id === storedPlant.originGardenId);
  if (found) {
    const g = store.getGarden(found.gardenId);
    const scopeName = g?.type === 'group' ? g.name : '個人花園';
    return `${storedPlant.month} ・ ${scopeName}`;
  }
  return `${storedPlant.month || ''} ・ 原種植島嶼`;
}

// 渲染單株植物預覽（用於彈窗詳情、開種子畫面與圖鑑卡片）
function renderPlantPreviewHTML(sp, plantState = null, { clearSkeleton = false } = {}) {
  const state = plantState || {
    requiredDays: sp.requiredDays,
    evalState: { stage: 'grown', progress: sp.requiredDays, miss: 0, isPerfect: true, hadWilt: false }
  };
  const spec = getPlantSpriteSpec(sp, state);
  const flipStyle = state.flipped ? ' style="transform:scaleX(-1)"' : '';
  const onLoadAttr = clearSkeleton
    ? ` onload="this.parentElement?.classList.remove('img-skeleton')"`
    : '';
  return `<img src="${spec.path}?v=${ASSET_VER}" alt="${escapeHtml(sp.name)}" decoding="async"${onLoadAttr} data-detail-preview="1"${flipStyle} class="w-full h-full object-contain drop-shadow-sm"/>`;
}

// 組合島嶼顯示名稱：個人為「YYYY-MM ・ 主題」，團體為「YYYY-MM ・ 主題（團名）」
function formatRegionTitle(region, garden, themeName) {
  const base = `${region.month} ・ ${themeName}`;
  return garden?.type === 'group' && garden?.name ? `${base}（${garden.name}）` : base;
}

// ============================================================================
// 3. 主畫面與全螢幕花園渲染
// ============================================================================
function initStaticIcons() {
  document.getElementById('btn-home-settings').innerHTML = icon('settings', 'w-[22px] h-[22px] text-[#2b5e4e]');
  document.getElementById('home-prev-month').innerHTML = icon('chevLeft', 'w-7 h-7');
  document.getElementById('home-next-month').innerHTML = icon('chevRight', 'w-7 h-7');

  document.getElementById('btn-back-home').innerHTML = `${icon('chevLeft', 'w-4 h-4')}<span>返回</span>`;
  document.getElementById('btn-essays-back-home').innerHTML = icon('arrowLeft', 'w-4 h-4');
  document.getElementById('essays-prev-month').innerHTML = icon('chevLeft', 'w-4 h-4');
  document.getElementById('essays-next-month').innerHTML = icon('chevRight', 'w-4 h-4');
  document.getElementById('full-prev-month').innerHTML = icon('chevLeft', 'w-8 h-8');
  document.getElementById('full-next-month').innerHTML = icon('chevRight', 'w-8 h-8');

  const navItems = [
    ['shop', '商店／擴地'],
    ['bag', '背包'],
    ['dex', '圖鑑'],
    ['album', '相簿'],
    ['group', '團體']
  ];
  navItems.forEach(([key, label]) => {
    const el = document.getElementById(`nav-btn-${key}`);
    if (!el) return;
    const badgeHtml = key === 'bag'
      ? '<span id="nav-bag-badge" class="hidden absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-bold leading-[16px] text-center text-[#fffdf8] shadow-sm"></span>'
      : '';
    el.innerHTML = `<span class="garden-nav-ico-wrap"><img src="./assets/nav/journal/${key}.webp?v=${ASSET_VER}" alt="${label}" decoding="async" class="garden-nav-ico"/>${badgeHtml}</span>`;
  });
}

function formatEssayTime(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function renderEssayCardHtml(e, idx, { uid, user, todayKey, garden, compact = false }) {
  const { isDemo, isAuthor, hideReactions, authorDisplayName } = resolveEssayMeta(e, uid, garden);
  const isToday = e.dayKey === todayKey;
  const isYesterday = e.dayKey === addDays(todayKey, -1);
  const subLabel = compact ? formatEssayTime(e.createdAt) : (isToday ? '今天' : (isYesterday ? '昨天' : e.dayKey.slice(5)));
  const authorLabel = isAuthor ? '我' : authorDisplayName;
  const avatarChar = isDemo ? '美' : (Array.from((isAuthor ? user.displayName : authorDisplayName) || authorLabel)[0] || '我');
  const avatarCls = isDemo || isAuthor
    ? 'bg-[#2b5e4e] text-[#fffdf8]'
    : 'bg-[#df8a2b]/20 text-[#9a5210] border border-[#df8a2b]/35';
  const { myReaction } = reactionTray.getSummary(e, uid);
  const footerRight = hideReactions
    ? `<span class="text-[#786b5e]/80 shrink-0" title="私密隨筆">${icon('lock', 'w-3.5 h-3.5')}</span>`
    : `<button type="button" data-react-btn="${e.id}" data-tray-align="right" data-active-reaction="${myReaction || ''}" aria-label="${escapeHtml(reactionTray.getAriaLabel(e, uid))}" class="inline-flex items-center gap-0.5 shrink-0 py-0.5 -my-0.5 rounded-full transition">${reactionTray.renderBtnInner(e, uid)}</button>`;
  const card = resolveEssayCardStyle(e);
  const sizeCls = compact
    ? 'w-[42%] min-w-[150px] h-[clamp(152px,23vh,198px)] pt-11 pb-2.5 px-[17px]'
    : 'w-[45%] h-[clamp(196px,31vh,264px)] card-float pt-12 pb-3.5 px-[17px]';
  const textCls = compact
    ? 'memo-text text-xs text-[#382e26] leading-snug whitespace-pre-wrap break-words text-justify [text-align-last:left]'
    : 'memo-text text-[13px] text-[#382e26] leading-[1.48] whitespace-pre-wrap break-words text-justify [text-align-last:left]';
  const floatStyle = compact ? '' : `animation-delay:${(idx % 3) * 1.1}s`;

  return `
    <div role="button" tabindex="0" data-essay-id="${e.id}" style="${memoStyleAttr(card)}${floatStyle}" class="essay-card shrink-0 ${sizeCls} memo-note flex flex-col justify-between cursor-pointer active:scale-[0.98] transition">
      <div class="essay-text-wrap flex-1 w-full overflow-hidden min-h-0"><div class="${textCls}">${escapeHtml(e.content)}</div></div>
      <span class="flex items-center justify-between gap-1 w-full pt-1.5 mt-1 border-t border-[#d8cbb8]/55 text-xs">
        <span class="flex items-center gap-1 min-w-0">
          <span class="w-5 h-5 rounded-full ${avatarCls} text-xs font-bold flex items-center justify-center shrink-0">${escapeHtml(avatarChar)}</span>
          <span class="font-bold text-[11px] leading-tight ${!compact && isToday ? 'text-[#2b5e4e]' : 'text-[#382e26]'} truncate">${escapeHtml(authorLabel)}・${subLabel}</span>
        </span>
        ${footerRight}
      </span>
    </div>`;
}

function updateEssayCardLineClamps(containerEl = document) {
  const cards = containerEl?.querySelectorAll ? containerEl.querySelectorAll('.essay-card') : [];
  if (!cards || !cards.length) return;

  cards.forEach(cardEl => {
    const wrapEl = cardEl.querySelector('.essay-text-wrap');
    const textEl = cardEl.querySelector('.memo-text');
    if (!wrapEl || !textEl) return;

    const textArea_h = wrapEl.clientHeight || wrapEl.getBoundingClientRect().height;
    if (textArea_h <= 0) return;

    const computedStyle = window.getComputedStyle(textEl);
    let line_h = parseFloat(computedStyle.lineHeight);
    if (!line_h || isNaN(line_h)) {
      const fontSize = parseFloat(computedStyle.fontSize) || 13;
      line_h = fontSize * 1.48;
    }

    // 隨筆卡文字區域高度 (textArea_h) 與行高 (line_h) 相除取高斯 (Math.floor)
    const lines = Math.floor(textArea_h / line_h);
    const maxLines = Math.max(1, lines);

    textEl.style.webkitLineClamp = String(maxLines);
    textEl.style.setProperty('-webkit-line-clamp', String(maxLines));
  });
}

function bindEssayCards(containerEl) {
  updateEssayCardLineClamps(containerEl);
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => updateEssayCardLineClamps(containerEl));
  }
  if (typeof ResizeObserver !== 'undefined' && containerEl && !containerEl.__clampObserver) {
    containerEl.__clampObserver = new ResizeObserver(() => {
      updateEssayCardLineClamps(containerEl);
    });
    containerEl.__clampObserver.observe(containerEl);
  }
}

function renderScreen() {
  const uid = store.getCurrentUserId();
  const user = store.currentUser();
  const activeGarden = store.currentGarden();

  // 取得依時間排序的所有月份區域清單，供左右箭頭切換
  const orderedRegions = store.getOrderedRegionsList();
  let curIdx = orderedRegions.findIndex(
    x => x.gardenId === (ui.viewingGardenId || activeGarden.id) &&
         x.region.id === (ui.viewingRegionId || activeGarden.activeRegionId)
  );
  if (curIdx === -1) curIdx = orderedRegions.length - 1;

  const currentViewItem = orderedRegions[curIdx] || {
    gardenId: activeGarden.id,
    gardenName: activeGarden.name,
    ...store.getEvaluatedRegion(activeGarden.id, activeGarden.activeRegionId)
  };
  const viewGarden = store.getGarden(currentViewItem.gardenId) || activeGarden;
  const evalData = currentViewItem;

  const hasPrevMonth = curIdx > 0;
  const hasNextMonth = curIdx < orderedRegions.length - 1;
  const stepMonth = (delta) => {
    const target = orderedRegions[curIdx + delta];
    if (!target) return;
    ui.viewingGardenId = target.gardenId;
    ui.viewingRegionId = target.region.id;
    ui.placingMode = null;
    islandStage?.resetView();
    renderApp();
  };

  const todayKey = store.currentDayKey(activeGarden);
  const { seedsGiven: activeSeedsGiven, dailyCap: activeDailyCap } = store.getTodaySeedQuota(activeGarden);
  const activeSeedBag = store.getActiveSeedBag(activeGarden, user);
  const bagCount = Object.values(activeSeedBag).reduce((a, b) => a + b, 0);
  const mult = store.getCurrentUserMultiplier();

  const defaultTheme = Object.values(catalog.themes)[0];
  const themeInfo = catalog.themes[evalData.region.theme] || defaultTheme;
  document.body.dataset.theme = themeInfo.id;
  if (themeInfo.pageBg) document.body.style.background = themeInfo.pageBg;
  const grownCount = evalData.plantsWithState.filter(p => p.evalState.stage === 'grown').length;
  const growingCount = evalData.plantsWithState.filter(p => p.evalState.stage === 'growing').length;
  const isArchived = evalData.region.status === 'archived' || evalData.region.status === 'snapshot';
  const statusBadge = isArchived ? '已封存' : '經營中';

  // 1. 優先提示條
  const banner = store.getPriorityBanner();
  const bannerEl = document.getElementById('priority-banner');
  if (banner) {
    bannerEl.classList.remove('hidden');
    bannerEl.textContent = banner.text;
    bannerEl.onclick = () => {
      if (banner.action === 'makeup') handleMakeUpClick();
      else if (banner.action === 'open_group') {
        ui.screen = 'garden';
        ui.activeModal = 'group';
        renderApp();
      } else if (banner.action === 'open_garden') {
        ui.screen = 'garden';
        ui.activeModal = null;
        renderApp();
      } else {
        openEditorModal();
      }
    };
  } else {
    bannerEl.classList.add('hidden');
  }
  syncToastOffset();

  // 2. 切換首頁、所有隨筆頁與全螢幕花園
  const isGroup = activeGarden.type === 'group';
  document.getElementById('screen-home').classList.toggle('hidden', ui.screen !== 'home');
  document.getElementById('screen-essays').classList.toggle('hidden', ui.screen !== 'essays');
  document.getElementById('screen-garden').classList.toggle('hidden', ui.screen !== 'garden');

  bgManager.setScreen(ui.screen);

  if (ui.screen === 'home') {
    const seedsGiven = activeSeedsGiven;
    const dailyCap = activeDailyCap;
    const personalGroupFull = isGroup && getUserGroupSeedsUsedToday(user, todayKey) >= dailyCap;
    const seedsLeft = personalGroupFull ? 0 : Math.max(0, dailyCap - seedsGiven);
    const composerPrompt = isGroup
      ? (seedsLeft > 0 ? '寫篇隨筆抽種子' : '寫篇隨筆賺能量')
      : (seedsLeft > 0 ? '寫下今日隨筆抽種子⋯' : '寫下今日隨筆獲取能量⋯');
    const composerBadgeCls = seedsLeft > 0
      ? 'bg-[#2b5e4e]/10 text-[#1d4237]'
      : 'bg-amber-50 text-[#c87119] border border-amber-200/80';

    const composerBtn = document.getElementById('btn-write-composer');
    composerBtn.innerHTML = `
      <img src="./assets/icons/leaf-pen.webp?v=${ASSET_VER}" alt="" class="w-7 h-7 object-contain shrink-0 ml-1" />
      <span class="flex-1 min-w-0 ${isGroup ? 'text-[11px] sm:text-xs' : 'text-xs'} text-[#786b5e] truncate">
        ${composerPrompt}
      </span>
      <span class="shrink-0 flex items-center gap-1 pr-1 text-[11px] sm:text-xs font-bold whitespace-nowrap">
        <span class="px-1.5 py-0.5 rounded-full ${composerBadgeCls}">${isGroup ? `團 ${seedsGiven}/${dailyCap}` : `${seedsGiven}/${dailyCap}`}</span>
        <span class="w-px h-3 bg-[#e5dec9]" aria-hidden="true"></span>
        <span id="home-stat-streak" class="flex items-center gap-0.5 text-[#c87119]" title="連續 ${user.streak.count} 天 (×${mult})">${icon('flame', 'w-3.5 h-3.5')}<span>${user.streak.count}天${mult > 1 ? `×${mult}` : ''}</span></span>
      </span>`;
    composerBtn.onclick = () => openEditorModal();

    const carousel = document.getElementById('essay-carousel');
    const allEssays = store.getCarouselEssays();
    const homeEssays = allEssays.slice(0, config.homeEssayLimit);
    renderedEssayMap.clear();
    homeEssays.forEach(e => renderedEssayMap.set(e.id, e));

    const tailWavePath = 'M0,0 L136,0 L136,36 Q124.6,29 113.3,36 T90.6,36 T68,36 T45.3,36 T22.6,36 T0,36 Z';
    const tailBtnHtml = `
      <button type="button" id="btn-all-essays-tail" data-all-essays-tail="1" class="tail-stack-btn relative shrink-0 w-[34%] h-[clamp(196px,31vh,264px)] text-center cursor-pointer mr-1.5">
        <span data-tail-s2 class="tail-stack-sheet tail-stack-s2" aria-hidden="true">
          <svg class="absolute top-0 left-0 w-full h-11 pointer-events-none" viewBox="0 0 136 44" preserveAspectRatio="none"><path d="${tailWavePath}" fill="#f0a6b3" fill-opacity="0.9"/></svg>
        </span>
        <span data-tail-s1 class="tail-stack-sheet tail-stack-s1" aria-hidden="true">
          <svg class="absolute top-0 left-0 w-full h-11 pointer-events-none" viewBox="0 0 136 44" preserveAspectRatio="none"><path d="${tailWavePath}" fill="#b4cf8e" fill-opacity="0.9"/></svg>
        </span>
        <span data-tail-card class="tail-stack-card">
          <span class="tail-stack-washi" aria-hidden="true"></span>
          <span class="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none" aria-hidden="true">
            <svg class="relative z-[1] w-full h-11 pointer-events-none" viewBox="0 0 136 44" preserveAspectRatio="none"><path d="${tailWavePath}" fill="#9aa5cc" fill-opacity="0.88"/></svg>
            <span class="tail-stack-grain"></span>
          </span>
          <span data-tail-arrow class="relative z-[2] w-7 h-7 mb-[1px] rounded-full bg-[#2b5e4e]/12 text-[#2b5e4e] flex items-center justify-center transition-colors">${icon('arrowLeft', 'w-4 h-4')}</span>
          <span data-tail-label class="relative z-[2] text-[13px] font-bold text-[#1d4237] leading-[22px]">向左滑動<br/>查看全部</span>
          <span class="relative z-[2] mt-[2px] h-[18px] px-2.5 rounded-full bg-[#fffdf8]/88 text-[#5c5046] border border-[#dfd2ba] text-[11px] font-semibold leading-none inline-flex items-center justify-center tabular-nums">共 ${allEssays.length} 則</span>
        </span>
      </button>`;
    let cardsHtml = '';
    if (allEssays.length === 0) {
      cardsHtml = `
        <button type="button" data-empty-write="1" class="flex-1 min-w-[60%] h-[clamp(196px,31vh,264px)] rounded-2xl sky-card border border-[#d6c9ae] px-4 flex flex-col items-center justify-center gap-1.5 text-center hover:bg-[#fffdf8]/95 transition">
          ${icon('sprout', 'w-5 h-5 text-[#2b5e4e]')}
          <span class="text-xs font-bold text-[#1d4237]">還沒有隨筆紀錄</span>
          <span class="text-xs text-[#786b5e]">點擊上方輸入框寫下今天的第一篇隨筆吧</span>
        </button>${tailBtnHtml}`;
    } else {
      cardsHtml = homeEssays.map((e, idx) => renderEssayCardHtml(e, idx, { uid, user, todayKey, garden: activeGarden, compact: false })).join('') + tailBtnHtml;
    }
    carousel.innerHTML = cardsHtml;

    const emptyWriteBtn = carousel.querySelector('[data-empty-write]');
    if (emptyWriteBtn) emptyWriteBtn.onclick = () => openEditorModal();
    const tailBtn = carousel.querySelector('[data-all-essays-tail]');
    if (tailBtn) {
      tailBtn.onclick = () => {
        if (ui.carouselDidDrag) return;
        openAllEssaysScreen();
      };
    }
    bindEssayCards(carousel);

    // 左右月份切換與下方資訊
    const homePrevBtn = document.getElementById('home-prev-month');
    const homeNextBtn = document.getElementById('home-next-month');
    homePrevBtn.disabled = !hasPrevMonth;
    homeNextBtn.disabled = !hasNextMonth;
    homePrevBtn.onclick = () => stepMonth(-1);
    homeNextBtn.onclick = () => stepMonth(1);

    document.getElementById('home-region-month-title').textContent = formatRegionTitle(evalData.region, viewGarden, themeInfo.name);
    document.getElementById('btn-enter-fullscreen-garden').innerHTML = `<span>${statusBadge}</span>${icon('expand', 'w-3 h-3 text-[#2b5e4e]')}`;
    document.getElementById('home-region-subinfo').innerHTML = `
      <span>${evalData.region.size}×${evalData.region.size} 格</span>
      <span>・</span>
      <span>長成 ${grownCount}</span>
      <span>・</span>
      <span>成長中 ${growingCount}</span>`;

    islandStage.render(viewGarden, evalData);
  } else if (ui.screen === 'essays') {
    const animMode = ui.essaysAnim;
    ui.essaysAnim = null;
    const essaysHeader = document.querySelector('#screen-essays > header');
    essaysHeader.classList.remove('essays-header-in');
    if (animMode === 'enter') {
      void essaysHeader.offsetWidth;
      essaysHeader.classList.add('essays-header-in');
    }

    const allEssays = store.getCarouselEssays();
    const todayMonth = todayKey.slice(0, 7);
    const regionMonths = store.getOrderedRegionsList().map(r => r.region?.month).filter(Boolean);
    const knownMonths = [...allEssays.map(e => e.dayKey.slice(0, 7)), ...regionMonths];
    if (ui.viewingEssayMonth) knownMonths.push(ui.viewingEssayMonth);
    knownMonths.sort();
    let minMonth = knownMonths.length > 0 && knownMonths[0] < todayMonth ? knownMonths[0] : todayMonth;
    if (store.hasMoreEssayHistory()) {
      minMonth = addDays(`${minMonth}-01`, -1).slice(0, 7);
    }
    const maxMonth = knownMonths.length > 0 && knownMonths[knownMonths.length - 1] > todayMonth ? knownMonths[knownMonths.length - 1] : todayMonth;
    const months = [];
    let [cy, cm] = minMonth.split('-').map(Number);
    const [ey, em] = maxMonth.split('-').map(Number);
    while (cy < ey || (cy === ey && cm <= em)) {
      months.push(`${cy}-${String(cm).padStart(2, '0')}`);
      cm++;
      if (cm > 12) { cm = 1; cy++; }
    }
    let monthIdx = ui.viewingEssayMonth ? months.indexOf(ui.viewingEssayMonth) : -1;
    if (monthIdx === -1) monthIdx = months.length - 1;
    const activeMonth = months[monthIdx];
    ui.viewingEssayMonth = activeMonth;

    if (
      !store.isEssayMonthLoaded(activeMonth) &&
      !loadingEssayMonths.has(activeMonth)
    ) {
      loadingEssayMonths.add(activeMonth);
      store.ensureEssayMonthLoaded(activeMonth)
        .then(() => {
          loadingEssayMonths.delete(activeMonth);
          if (ui.screen === 'essays') {
            if (INTERACTIVE_MODALS.has(ui.activeModal)) renderScreen();
            else renderApp();
          }
        })
        .catch((err) => {
          loadingEssayMonths.delete(activeMonth);
          showToast(err?.message || '載入歷史月份隨筆失敗');
        });
    }

    const [yearStr, monthStr] = activeMonth.split('-');
    document.getElementById('essays-month-title').textContent = `${yearStr}年${monthStr}月 所有隨筆`;

    const listEl = document.getElementById('essays-day-list');
    const prevBtn = document.getElementById('essays-prev-month');
    const nextBtn = document.getElementById('essays-next-month');
    prevBtn.disabled = monthIdx <= 0;
    nextBtn.disabled = monthIdx >= months.length - 1;
    const stepEssayMonth = (delta) => {
      const target = months[monthIdx + delta];
      if (!target) return;
      clearEssaysTransition();
      ui.viewingEssayMonth = target;
      ui.essaysAnim = 'month';
      renderApp();
      listEl.scrollTop = 0;
    };
    prevBtn.onclick = () => stepEssayMonth(-1);
    nextBtn.onclick = () => stepEssayMonth(1);

    const monthEssays = allEssays.filter(e => e.dayKey.slice(0, 7) === activeMonth);
    renderedEssayMap.clear();
    monthEssays.forEach(e => renderedEssayMap.set(e.id, e));
    const byDay = new Map();
    for (const e of monthEssays) {
      if (!byDay.has(e.dayKey)) byDay.set(e.dayKey, []);
      byDay.get(e.dayKey).push(e);
    }
    const dayGroups = Array.from(byDay.entries()).sort((a, b) => b[0].localeCompare(a[0]));
    const yesterdayKey = addDays(todayKey, -1);

    document.getElementById('essays-total-subtitle').textContent = `共 ${monthEssays.length} 則・${dayGroups.length} 天`;
    const prevScroll = listEl.scrollTop;

    if (dayGroups.length === 0) {
      const isCurrentMonth = activeMonth === todayKey.slice(0, 7);
      listEl.innerHTML = isCurrentMonth ? `
        <div class="py-12 px-2 flex justify-center">
          <div class="w-full cozy-card rounded-3xl p-6 text-center space-y-3">
            <div class="w-12 h-12 mx-auto rounded-2xl bg-[#2b5e4e]/10 text-[#2b5e4e] flex items-center justify-center">
              ${icon('quill', 'w-6 h-6')}
            </div>
            <div class="space-y-1">
              <div class="font-bold text-sm text-[#1d4237]">本月尚未留下隨筆紀錄</div>
              <p class="text-xs text-[#786b5e] leading-relaxed">寫下今天的小故事或生活微光，收集種子陪伴花園成長吧</p>
            </div>
            <button type="button" id="btn-essays-empty-write" class="px-4 py-2 rounded-xl bg-[#2b5e4e] text-[#fffdf8] text-xs font-bold inline-flex items-center gap-1.5 shadow-sm hover:bg-[#1d4237] transition">
              ${icon('quill', 'w-3.5 h-3.5')}
              <span>寫下本月第一則隨筆</span>
            </button>
          </div>
        </div>` : `
        <div class="py-12 px-2 flex justify-center">
          <div class="w-full sky-card rounded-3xl p-6 text-center space-y-2.5">
            <div class="w-11 h-11 mx-auto rounded-2xl bg-[#f6f0e4] text-[#786b5e] flex items-center justify-center border border-[#e5dec9]">
              ${icon('book', 'w-5 h-5')}
            </div>
            <div class="space-y-1">
              <div class="font-bold text-sm text-[#1d4237]">這個月份沒有隨筆紀錄</div>
              <p class="text-xs text-[#786b5e]">這段時光保留在記憶裡，可切換其他月份翻閱回顧</p>
            </div>
          </div>
        </div>`;
      const writeFirstBtn = document.getElementById('btn-essays-empty-write');
      if (writeFirstBtn) writeFirstBtn.onclick = () => openEditorModal();
    } else {
      const shouldFly = animMode === 'enter' || animMode === 'month';
      listEl.innerHTML = dayGroups.map(([dayKey, items], rowIdx) => {
        items.sort((a, b) => b.createdAt - a.createdAt);
        const dayTitle = dayKey === todayKey
          ? `今天・${dayKey.slice(5)}`
          : (dayKey === yesterdayKey ? `昨天・${dayKey.slice(5)}` : dayKey);
        const flyCls = shouldFly ? ' essay-row-fly-in' : '';
        const k = Math.min(rowIdx, 4);
        const flyStyle = shouldFly ? ` style="--row-delay:${40 * k + 24 * k * k}ms"` : '';
        return `
          <section data-essay-day-row="${dayKey}"${flyStyle} class="space-y-1.5${flyCls}">
            <div class="flex items-center justify-between text-xs px-0.5">
              <span class="font-extrabold text-[#1d4237] sky-pill rounded-full px-2.5 py-0.5">${dayTitle}</span>
              <span class="font-semibold text-[#5c5046]">${items.length} 則</span>
            </div>
            <div class="essay-scroll-row essay-day-row flex items-stretch gap-2.5 overflow-x-auto no-scrollbar -mx-4 px-4 py-1 cursor-grab">
              ${items.map((e, idx) => renderEssayCardHtml(e, idx, { uid, user, todayKey, garden: activeGarden, compact: true })).join('')}
            </div>
          </section>`;
      }).join('');
      bindEssayCards(listEl);
    }
    listEl.scrollTop = prevScroll;
  } else {
    // 渲染全螢幕花園
    const fullHeaderTitle = formatRegionTitle(evalData.region, viewGarden, themeInfo.name);
    const headerTitleEl = document.getElementById('garden-header-title');
    headerTitleEl.textContent = fullHeaderTitle;
    headerTitleEl.title = fullHeaderTitle;
    document.getElementById('garden-header-energy').innerHTML = `${icon('bolt', 'w-3.5 h-3.5 text-[#0284c7]')}<span>${user.energy}</span>`;

    const limBagCount = Object.values(user.limitedSeeds || {}).reduce((a, b) => a + b, 0);
    const totalBagCount = bagCount + limBagCount;
    const bagBadgeEl = document.getElementById('nav-bag-badge');
    if (bagBadgeEl) {
      if (totalBagCount > 0) {
        bagBadgeEl.textContent = String(totalBagCount);
        bagBadgeEl.classList.remove('hidden', 'bg-[#df8a2b]', 'bg-[#2b5e4e]');
        bagBadgeEl.classList.add(bagCount >= config.seedBagCap ? 'bg-[#df8a2b]' : 'bg-[#2b5e4e]');
      } else {
        bagBadgeEl.classList.add('hidden');
      }
    }

    const fullPrevBtn = document.getElementById('full-prev-month');
    const fullNextBtn = document.getElementById('full-next-month');
    fullPrevBtn.disabled = !hasPrevMonth;
    fullNextBtn.disabled = !hasNextMonth;
    fullPrevBtn.onclick = () => stepMonth(-1);
    fullNextBtn.onclick = () => stepMonth(1);

    const fullBadgeEl = document.getElementById('full-region-badge');
    if (fullBadgeEl) {
      fullBadgeEl.textContent = statusBadge;
      fullBadgeEl.dataset.archived = isArchived ? 'true' : 'false';
    }
    const fullSubinfoEl = document.getElementById('full-region-subinfo');
    if (fullSubinfoEl) {
      const subText = `${evalData.region.size}×${evalData.region.size}格・已長成${grownCount}株 / 成長中${growingCount}株`;
      fullSubinfoEl.textContent = subText;
      fullSubinfoEl.title = subText;
    }

    const placeBar = document.getElementById('placing-banner');
    if (ui.placingMode) {
      placeBar.classList.remove('hidden');
      document.getElementById('placing-text').textContent = ui.placingMode.label;
    } else {
      placeBar.classList.add('hidden');
    }

    renderGardenBgSelectorBar();

    islandStage.render(viewGarden, evalData);
  }

  reactionTray?.syncConnected();
}

function renderApp() {
  renderScreen();
  renderModal();
}

function renderGardenBgSelectorBar() {
  const bar = document.getElementById('garden-bg-selector-bar');
  if (!bar) return;
  if (ui.screen !== 'garden') {
    bar.classList.add('hidden');
    return;
  }

  const unlocked = store.getUnlockedBgThemes();
  if (!unlocked || unlocked.length <= 1) {
    bar.classList.add('hidden');
    bar.innerHTML = '';
    return;
  }

  const prevScrollLeft = bar.scrollLeft;
  bar.classList.remove('hidden');
  const bgCatalog = bgManager.getThemeCatalog();
  const currentActive = store.getActiveBgTheme();

  // 內層用 w-max min-w-full justify-center px-3：少量背景時自動置中；超過容器寬度時以 scrollLeft=0 為左緣基準，避免 flex justify-center 負向溢出導致最左側按鈕無法捲動呈現
  bar.innerHTML = `<div class="flex items-center justify-center gap-2 px-3 w-max min-w-full">${unlocked.map(tid => {
    const item = bgCatalog.find(t => t.id === tid);
    if (!item) return '';
    const isActive = item.id === currentActive;
    return `
      <button type="button" data-switch-bg="${item.id}"
              class="relative shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-2xl transition-all ${
                isActive
                  ? 'bg-white/95 text-[#1d4237] shadow-md ring-2 ring-[#2b5e4e] scale-105 font-extrabold'
                  : 'bg-white/60 hover:bg-white/85 text-[#5c5046] font-semibold'
              } backdrop-blur">
        <div class="w-6 h-6 rounded-lg overflow-hidden shrink-0 shadow-sm border border-white/40">
          ${item.thumbSvg}
        </div>
        <span class="text-xs whitespace-nowrap">${item.name}</span>
        ${isActive ? '<span class="w-1.5 h-1.5 rounded-full bg-[#2b5e4e]"></span>' : ''}
      </button>
    `;
  }).join('')}</div>`;
  bar.scrollLeft = prevScrollLeft;

  if (!bar.dataset.wheelBound) {
    bar.dataset.wheelBound = '1';
    bar.addEventListener('wheel', (e) => {
      if (bar.scrollWidth <= bar.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        bar.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }

  bar.querySelectorAll('[data-switch-bg]').forEach(btn => {
    btn.onclick = () => {
      const res = store.setBgTheme(btn.dataset.switchBg);
      renderGardenBgSelectorBar();
      bar.querySelector(`[data-switch-bg="${btn.dataset.switchBg}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      Promise.resolve(res).catch(err => {
        showToast(err?.message || '切換天候背景失敗');
        renderGardenBgSelectorBar();
      });
    };
  });
}

async function commitDecorPlacement({ gardenId, regionId, itemId, x, y, source }) {
  if (source === 'backpack') {
    await store.placeStoredDecor(gardenId, regionId, itemId, x, y);
    return '已從背包擺放裝飾！';
  }
  await store.buyAndPlaceDecor(gardenId, regionId, itemId, x, y);
  return '已購買並擺放裝飾！';
}

function requestDecorPlacement({ gardenId, region, itemId, x, y, source, fromPicker = false, btnEl = null }) {
  const g = store.getGarden(gardenId);
  const currentMonth = store.currentDayKey(g).slice(0, 7);
  if (region.status !== 'active' || region.month !== currentMonth) {
    const item = store.getDecorItem(itemId);
    const curEnergy = store.currentUser()?.energy ?? 0;
    if (source === 'buy' && item && curEnergy < item.cost) {
      showToast(`能量不足（需要 ${item.cost} 能量，目前僅有 ${curEnergy} 能量）`);
      return;
    }
    ui.activeModal = 'confirm_archived_decor';
    ui.modalData = { gardenId, regionId: region.id, regionStatus: region.status, itemId, x, y, source, fromPicker };
    renderModal();
    return;
  }
  runLockedAction(btnEl, fromPicker ? (source === 'backpack' ? '擺放中...' : '購買中...') : null, async () => {
    const msg = await commitDecorPlacement({ gardenId, regionId: region.id, itemId, x, y, source });
    ui.placingMode = null;
    ui.activeModal = null;
    ui.modalData = null;
    showToast(msg);
    renderApp();
  });
}

function handleGardenCellClick(gardenId, evalData, x, y) {
  const { region, plantsWithState, decorList } = evalData;

  if (ui.placingMode) {
    if (isCellForbidden(region, x, y, config)) {
      showToast('此位置禁止擺放物件');
      return;
    }
    const mode = ui.placingMode;
    if (mode.type === 'decor' || mode.type === 'stored_decor') {
      requestDecorPlacement({
        gardenId,
        region,
        itemId: mode.id,
        x,
        y,
        source: mode.type === 'stored_decor' ? 'backpack' : 'buy',
        fromPicker: false
      });
      return;
    }
    const placeTextEl = document.getElementById('placing-text');
    const prevPlaceText = placeTextEl ? placeTextEl.textContent : mode.label;
    if (placeTextEl) placeTextEl.textContent = '正在寫入雲端，請稍候…';
    runLockedAction(null, null, async () => {
      if (mode.type === 'seed' || mode.type === 'limited') {
        await store.plantSeed(mode.id, x, y, mode.type === 'limited');
        showToast(mode.type === 'limited'
          ? '已種下里程碑限定植物！永久完美綻放'
          : '成功種下幼苗！寫隨筆即可推進成長天數');
      } else if (mode.type === 'stored_plant') {
        await store.placeStoredPlant(gardenId, region.id, mode.id, x, y);
        showToast('植物擺放完成！');
      } else if (mode.type === 'move') {
        await store.moveGridItem(gardenId, region.id, mode.kind, mode.id, x, y);
        showToast('已移動至新位置');
      }
      ui.placingMode = null;
      renderApp();
    }, (err) => {
      if (err?.code === 'CELL_OCCUPIED' && placeTextEl && placeTextEl.isConnected) {
        placeTextEl.textContent = prevPlaceText;
      } else {
        ui.placingMode = null;
        renderApp();
      }
      showToast(err?.message || '操作失敗，請稍後再試');
    });
    return;
  }

  const plant = plantsWithState.find(p => p.x === x && p.y === y);
  if (plant) {
    ui.activeModal = 'plant_detail';
    ui.modalData = { gardenId, regionId: region.id, regionStatus: region.status, plant };
    renderModal();
    return;
  }

  const dec = decorList.find(d => d.x === x && d.y === y);
  if (dec) {
    ui.activeModal = 'decor_detail';
    ui.modalData = { gardenId, regionId: region.id, regionStatus: region.status, decor: dec };
    renderModal();
    return;
  }

  if (region.status === 'snapshot') {
    showToast('唯讀快照無法修改');
    return;
  }
  if (isCellForbidden(region, x, y, config)) return;
  ui.activeModal = 'cell_picker';
  ui.modalData = { gardenId, regionId: region.id, regionStatus: region.status, x, y };
  renderModal();
}

function openEditorModal(modalData = null) {
  if (store && typeof store.ping === 'function') {
    store.ping();
  }
  ui.activeModal = 'editor';
  ui.modalData = modalData;
  renderModal();
}

function handleMakeUpClick() {
  const makeUp = store.canMakeUpYesterday();
  if (!makeUp.available) {
    showToast('昨天已有隨筆紀錄，無須補寫');
    return;
  }
  if (!makeUp.canAfford) {
    const curEnergy = store.currentUser()?.energy ?? 0;
    showToast(`能量不足（需要 ${makeUp.cost} 能量，目前持有 ${curEnergy} 能量）`);
    return;
  }
  const draftEl = ui.activeModal === 'editor' ? document.getElementById('essay-input') : null;
  const draftPrivEl = ui.activeModal === 'editor' ? document.getElementById('essay-private') : null;
  openEditorModal({
    mode: 'makeup',
    draftContent: draftEl ? draftEl.value : '',
    draftPrivate: draftPrivEl ? draftPrivEl.checked : false
  });
}

function bindDetailFlipBtn(btnEl, { gardenId, regionId, kind, item, box }) {
  if (!btnEl) return;
  const syncFlippedUI = () => {
    const liveObj = store.getGridItem(gardenId, regionId, kind, item.id);
    const isFlipped = Boolean(liveObj ? liveObj.flipped : item.flipped);
    item.flipped = isFlipped;
    const previewImg = box.querySelector('[data-detail-preview]');
    if (previewImg) previewImg.style.transform = isFlipped ? 'scaleX(-1)' : '';
    renderScreen();
  };
  btnEl.onclick = () => {
    runLockedAction(btnEl, '轉向中...', async () => {
      const req = store.flipGridItem(gardenId, regionId, kind, item.id);
      syncFlippedUI();
      await req;
      syncFlippedUI();
    }, (err) => {
      syncFlippedUI();
      showToast(err?.message || '改變方向失敗');
    });
  };
}

// ============================================================================
// 4. 彈窗（Modal）渲染器
// ============================================================================
function renderModal() {
  document.querySelectorAll('#garden-bottom-nav [data-open-modal]').forEach(btn => {
    btn.classList.toggle('is-selected', btn.dataset.openModal === ui.activeModal);
  });

  const overlay = document.getElementById('modal-overlay');
  const box = document.getElementById('modal-box');
  if (!ui.activeModal) {
    reactionTray?.close();
    overlay.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  overlay.classList.remove('hidden');

  const uid = store.getCurrentUserId();
  const user = store.currentUser();
  const garden = store.currentGarden();

  // 0. 雲端單一帳密登入／自動建帳彈窗（無獨立註冊頁，重複帳號視為登入）
  if (ui.activeModal === 'auth') {
    box.innerHTML = `
      <form id="auth-form" class="space-y-3.5 text-xs">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-xl bg-[#2b5e4e] text-[#fffdf8] flex items-center justify-center shadow-sm">${icon('sprout', 'w-4 h-4')}</div>
          <div>
            <h3 class="font-extrabold text-base text-[#1d4237]">進入隨筆花園</h3>
            <p class="text-[#786b5e]">首次輸入新帳號即自動建立花園；輸入既有帳號則直接登入並永久保持登入狀態</p>
          </div>
        </div>

        <div class="space-y-2.5 bg-[#f6f0e4] p-3.5 rounded-2xl border border-[#e5dec9]">
          <div class="space-y-1">
            <label for="inp-auth-username" class="font-bold text-[#1d4237] block">帳號（2～24 字元，不可含空白）</label>
            <input id="inp-auth-username" type="text" autocomplete="username" placeholder="輸入你的帳號名稱" class="w-full rounded-xl border border-[#e5dec9] bg-white px-3 py-2 text-xs text-[#382e26] focus:outline-none focus:border-[#2b5e4e]"/>
          </div>
          <div class="space-y-1">
            <label for="inp-auth-password" class="font-bold text-[#1d4237] block">密碼（至少 4 字元）</label>
            <input id="inp-auth-password" type="password" autocomplete="current-password" placeholder="輸入密碼" class="w-full rounded-xl border border-[#e5dec9] bg-white px-3 py-2 text-xs text-[#382e26] focus:outline-none focus:border-[#2b5e4e]"/>
          </div>
          <div id="auth-error-msg" class="hidden text-rose-700 font-semibold pt-0.5"></div>
        </div>

        <button type="submit" id="btn-auth-submit" class="w-full py-2.5 rounded-xl bg-[#2b5e4e] text-[#fffdf8] text-sm font-bold shadow-sm hover:bg-[#1d4237] transition">進入花園</button>
      </form>`;

    const formEl = document.getElementById('auth-form');
    const userInp = document.getElementById('inp-auth-username');
    const passInp = document.getElementById('inp-auth-password');
    const errEl = document.getElementById('auth-error-msg');
    const submitBtn = document.getElementById('btn-auth-submit');

    formEl.onsubmit = (ev) => {
      ev.preventDefault();
      if (errEl) {
        errEl.classList.add('hidden');
        errEl.textContent = '';
      }
      runLockedAction(submitBtn, '連線進入中...', async () => {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Taipei';
        const res = await store.authenticate(userInp.value.trim(), passInp.value, tz);
        ui.activeModal = null;
        resetViewingRegion();
        ui.viewingEssayMonth = null;
        showToast(res.isNewUser ? `歡迎來到隨筆花園，${store.currentUser().displayName}！` : `歡迎回來，${store.currentUser().displayName}！`);
        syncMonthTransition();
        renderApp();
      }, (err) => {
        const msg = err?.message || '帳號或密碼驗證失敗';
        if (errEl) {
          errEl.textContent = msg;
          errEl.classList.remove('hidden');
        }
        showToast(msg);
      });
    };
    return;
  }

  // 1. 全螢幕寫作編輯器（支援今日撰寫與昨日補寫模式）
  if (ui.activeModal === 'editor') {
    const isGroup = garden.type === 'group';
    const makeUp = store.canMakeUpYesterday();
    const isMakeUpMode = ui.modalData?.mode === 'makeup';
    const todayKey = store.currentDayKey(garden);
    const { seedsGiven, dailyCap } = store.getTodaySeedQuota(garden);
    const isSeedCapReached = !isMakeUpMode && (
      seedsGiven >= dailyCap
      || (isGroup && getUserGroupSeedsUsedToday(user, todayKey) >= dailyCap)
    );
    const evalActive = store.getEvaluatedRegion(garden.id, garden.activeRegionId);
    const hasRescuablePlant = Boolean(evalActive?.plantsWithState?.some((p) =>
      p.evalState?.stage === 'withering' ||
      (p.evalState?.stage === 'dead' && store.canRescuePlantByMakeUp(garden.id, p))
    ));
    const showMakeUpHint = !isMakeUpMode && makeUp.available && (hasStreakBrokenYesterday(user.streak, todayKey) || hasRescuablePlant);
    const draftContent = ui.modalData?.draftContent || '';
    const draftPrivate = Boolean(ui.modalData?.draftPrivate);
    let selectedCardId = store.getPreferredCardStyle();
    const initCard = CARD_STYLE_MAP[selectedCardId] || CARD_STYLES[0];
    const editorTitle = isMakeUpMode ? `補寫昨日隨筆（${makeUp.yesterdayKey}）` : '撰寫今日隨筆';
    const placeholderText = isMakeUpMode
      ? `補寫昨天的隨筆想法（至少 ${config.minWords} 字即可完成補寫）...`
      : (isSeedCapReached
        ? `寫下今天的隨筆想法（今日 ${dailyCap} 顆種子名額已滿，滿 ${config.minWords} 字每 ${config.overflowWordsPerEnergy} 字可轉 1 能量，單篇上限 ${config.maxOverflowEnergyPerEssay ?? 10}）...`
        : `寫下今天的隨筆想法（至少 ${config.minWords} 字即可獲得種子，字數越多稀有度越高）...`);
    const submitBtnCls = isMakeUpMode
      ? 'px-5 py-2 rounded-xl bg-[#df8a2b] text-[#fffdf8] text-sm font-bold shadow-sm hover:bg-[#c87119] transition'
      : 'px-5 py-2 rounded-xl bg-[#2b5e4e] text-[#fffdf8] text-sm font-bold shadow-sm hover:bg-[#1d4237] transition';
    const submitBtnText = isMakeUpMode ? `完成補寫(-${makeUp.cost}能量)` : '完成結算';

    box.innerHTML = `
      <div class="space-y-3 max-h-[85vh] overflow-y-auto">
        <div class="flex items-center justify-between">
          <h3 class="font-bold text-base text-[#1d4237] flex items-center gap-1.5"><img src="./assets/icons/leaf-pen.webp?v=${ASSET_VER}" alt="" class="w-5 h-5 object-contain shrink-0" /><span>${editorTitle}</span></h3>
          <button type="button" id="modal-close" class="text-[#786b5e] hover:text-[#382e26] text-xs font-semibold px-2 py-1">關閉</button>
        </div>
        ${showMakeUpHint ? `
          <div class="p-2.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between text-xs text-amber-900">
            <span>昨天尚未寫隨筆！建議先補寫昨天以保住連續倍率與植物</span>
            <button type="button" id="btn-editor-makeup" class="px-3 py-1 rounded-xl bg-[#df8a2b] text-white font-semibold shrink-0 ml-2">補寫 (${makeUp.cost} 能量)</button>
          </div>` : ''}
        ${renderCardPickerHtml(selectedCardId)}
        <div id="editor-memo-wrap" class="memo-note w-full pt-[26%] pb-[11%] px-[17px]" style="${memoStyleAttr(initCard)}">
          <textarea id="essay-input" rows="4" placeholder="${placeholderText}" class="w-full bg-transparent text-sm text-[#382e26] leading-relaxed resize-none focus:outline-none select-text text-justify [text-align-last:left]">${escapeHtml(draftContent)}</textarea>
        </div>

        <div class="bg-[#f6f0e4] rounded-2xl p-3 space-y-2 text-xs">
          <div class="flex items-center justify-between gap-2">
            <span id="live-word-count" class="inline-flex items-center gap-1.5 min-w-0 font-bold text-[#1d4237] whitespace-nowrap"></span>
            <div class="inline-flex items-center gap-1.5 shrink-0 text-[11px] text-[#786b5e] whitespace-nowrap tabular-nums">
              ${isMakeUpMode ? `<span>持有能量 ${user.energy}</span>` : (isSeedCapReached ? `<span>今日種子 ${dailyCap}/${dailyCap} 已滿</span>` : `
                <span>保底 ${user.pity}/${config.pityThreshold}</span>
                <span class="text-[#c9bea6]" aria-hidden="true">・</span>
                <button type="button" id="btn-toggle-prob-detail" aria-expanded="false" class="font-semibold text-[#2b5e4e] hover:text-[#1d4237] transition inline-flex items-center gap-0.5">
                  <span>詳情</span>
                  <span data-prob-caret>▾</span>
                </button>
              `)}
            </div>
          </div>
          ${isMakeUpMode ? `
            <div class="text-[#786b5e]">補寫昨日隨筆可恢復連續天數與植物成長狀態（補寫無種子與能量獎勵）</div>
          ` : (isSeedCapReached ? `
            <div class="text-[#786b5e]">今日 ${dailyCap} 顆種子名額已滿，本篇每 ${config.overflowWordsPerEnergy} 字轉換為 1 能量（單篇上限 +${config.maxOverflowEnergyPerEssay ?? 10}，仍可推進連簽與植物成長）</div>
          ` : `
            <div class="space-y-1.5">
              <div id="inspiration-bar-wrap" class="w-full h-2 rounded-full overflow-hidden bg-[#e7decb]">
                <div id="inspiration-bar-fill" class="h-full rounded-full transition-all duration-300" style="width:0%; background:linear-gradient(90deg, #9ec5ab 0%, #4b8f74 62%, #d49b42 100%);"></div>
              </div>
              <div id="prob-detail-panel" class="hidden space-y-1.5">
                <div class="w-full h-2 rounded-full overflow-hidden flex bg-[#e5dec9]" id="prob-bar"></div>
                <div class="grid grid-cols-4 gap-1 text-center text-[11px] text-[#5c5046] tabular-nums" id="prob-labels"></div>
              </div>
            </div>
          `)}
        </div>

        <div class="flex items-center ${isGroup ? 'justify-between' : 'justify-end'} pt-1">
          ${isGroup ? `
            <label class="flex items-center gap-2 text-xs text-[#5c5046] cursor-pointer select-none">
              <input type="checkbox" id="essay-private" class="rounded text-[#2b5e4e]" ${draftPrivate ? 'checked' : ''}/>
              <span class="inline-flex items-center gap-1">${icon('lock', 'w-3.5 h-3.5')}設為私密隨筆（僅自己可見）</span>
            </label>` : ''}
          <button type="button" id="btn-submit-essay" class="${submitBtnCls}">${submitBtnText}</button>
        </div>
      </div>`;

    bindCardPicker(box, document.getElementById('editor-memo-wrap'), selectedCardId, (id) => {
      selectedCardId = id;
      store.setPreferredCardStyle(id);
    });

    const toggleProbBtn = document.getElementById('btn-toggle-prob-detail');
    const inspirationBarWrap = document.getElementById('inspiration-bar-wrap');
    const probDetailPanel = document.getElementById('prob-detail-panel');
    if (toggleProbBtn && inspirationBarWrap && probDetailPanel) {
      toggleProbBtn.onclick = () => {
        const willShow = probDetailPanel.classList.contains('hidden');
        inspirationBarWrap.classList.toggle('hidden', willShow);
        probDetailPanel.classList.toggle('hidden', !willShow);
        toggleProbBtn.setAttribute('aria-expanded', willShow ? 'true' : 'false');
        const caret = toggleProbBtn.querySelector('[data-prob-caret]');
        if (caret) caret.textContent = willShow ? '▴' : '▾';
      };
    }

    const input = document.getElementById('essay-input');
    const wordCountEl = document.getElementById('live-word-count');
    const renderWordBadge = (w, badgeText, ready) => {
      const badgeCls = ready ? 'bg-[#2b5e4e]/12 text-[#2b5e4e]' : 'bg-[#ebe2cf] text-[#6d5f52]';
      wordCountEl.innerHTML = `<span>${w} 字</span><span class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${badgeCls}">${badgeText}</span>`;
    };
    const updateWordStats = () => {
      const w = countEssayWords(input.value);
      if (isMakeUpMode) {
        renderWordBadge(w, w < config.minWords ? `還差 ${config.minWords - w} 字` : '可補寫', w >= config.minWords);
        return;
      }
      if (isSeedCapReached) {
        renderWordBadge(w, w < config.minWords ? `還差 ${config.minWords - w} 字` : `轉 +${calcOverflowEnergy(w, config)} 能量`, w >= config.minWords);
        return;
      }

      const capEnd = config.rarityFormula.offset + config.rarityFormula.cap;
      const pct = w < config.minWords
        ? Math.max(4, (w / Math.max(1, config.minWords)) * 18)
        : 18 + Math.min(1, Math.max(0, w - config.rarityFormula.offset) / Math.max(1, config.rarityFormula.cap)) * 82;
      const stageBadge = w < config.minWords
        ? `還差 ${config.minWords - w} 字`
        : (w < 30 ? '微光靈感' : (w < 60 ? '暖風滋養' : (w < capEnd ? '繁花綻放' : '奇蹟滿盈')));
      renderWordBadge(w, stageBadge, w >= config.minWords);
      document.getElementById('inspiration-bar-fill').style.width = `${pct.toFixed(1)}%`;

      const probs = getRarityProbabilities(Math.max(w, config.minWords), config);
      document.getElementById('prob-bar').innerHTML = `
        <div class="h-full transition-all" style="background:#aba398;width:${probs.common.toFixed(1)}%"></div>
        <div class="h-full transition-all" style="background:#6ba2c2;width:${probs.rare.toFixed(1)}%"></div>
        <div class="h-full transition-all" style="background:#9d88c9;width:${probs.epic.toFixed(1)}%"></div>
        <div class="h-full transition-all" style="background:#dfb056;width:${probs.legendary.toFixed(1)}%"></div>`;
      document.getElementById('prob-labels').innerHTML = `
        <span class="text-[#6b6257]">普通 ${probs.common.toFixed(1)}%</span>
        <span class="text-[#3f7291] font-semibold">稀有 ${probs.rare.toFixed(1)}%</span>
        <span class="text-[#6b5399] font-semibold">史詩 ${probs.epic.toFixed(1)}%</span>
        <span class="text-[#a36e1c] font-bold">傳說 ${probs.legendary.toFixed(1)}%</span>`;
    };
    input.addEventListener('input', updateWordStats);
    updateWordStats();

    const makeUpBtn = document.getElementById('btn-editor-makeup');
    if (makeUpBtn) makeUpBtn.onclick = handleMakeUpClick;

    const submitBtn = document.getElementById('btn-submit-essay');
    submitBtn.onclick = () => {
      const priv = isGroup ? document.getElementById('essay-private').checked : true;
      if (isMakeUpMode) {
        runLockedAction(submitBtn, '補寫中...', async () => {
          const { streak, makeUpSummary } = await store.makeUpYesterday(input.value, priv, selectedCardId);
          ui.activeModal = null;
          ui.modalData = null;
          const baseMsg = makeUpSummary?.bridgedPreviousStreak
            ? `補寫完成（-${makeUp.cost} 能量）！已銜接先前連簽，恢復為 ${streak.count} 天`
            : `補寫完成（-${makeUp.cost} 能量）！因前日未有紀錄，連簽自昨日起累計 ${streak.count} 天`;
          const rescueParts = [];
          if ((makeUpSummary?.revivedCount || 0) > 0) rescueParts.push(`救活 ${makeUpSummary.revivedCount} 株枯死植物`);
          if ((makeUpSummary?.savedWitherCount || 0) > 0) rescueParts.push(`守護 ${makeUpSummary.savedWitherCount} 株枯萎中植物`);
          showToast(rescueParts.length ? `${baseMsg}（${rescueParts.join('、')}）` : baseMsg);
          renderApp();
        });
      } else {
        runLockedAction(submitBtn, '結算中...', async () => {
          const { result } = await store.submitEssay(input.value, priv, uid, selectedCardId);
          ui.activeModal = 'reward';
          ui.modalData = result;
          renderApp();
        }, (err) => {
          if (err?.code === 'MONTH_ROLLED_OVER') {
            syncMonthTransition();
            renderApp();
          }
          showToast(err?.message || '操作失敗，請稍後再試');
        });
      }
    };
    return;
  }

  // 2. 完成隨筆後的開種子與能量結算畫面
  if (ui.activeModal === 'reward') {
    const r = ui.modalData;
    const sp = r.seedSpeciesId ? store.getSpecies(r.seedSpeciesId) : null;
    const rarityBadge = {
      common: { label: '普通', cls: 'bg-stone-100 text-stone-800 border-stone-300' },
      rare: { label: '稀有', cls: 'bg-sky-50 text-sky-900 border-sky-300' },
      epic: { label: '史詩', cls: 'bg-purple-50 text-purple-900 border-purple-300' },
      legendary: { label: '傳說', cls: 'bg-amber-50 text-amber-900 border-amber-400' }
    }[r.seedRarity || 'common'];

    const rewardReqLabel = !sp ? '' : (garden.type === 'group'
      ? (garden.memberUids.length >= 2
        ? `成長需求：${calcRequiredDays(sp.requiredDays, garden.memberUids.length, config)} 成長點（基礎 ${sp.requiredDays} × ${store.getGroupGrowthMultiplier(garden.memberUids.length)}）`
        : `基礎成長需求：${sp.requiredDays}（滿 2 人種植時依人數倍率折算）`)
      : `基礎成長需求：${sp.requiredDays} 天`);

    box.innerHTML = `
      <div class="text-center space-y-4 py-1">
        <div class="text-xs font-bold text-[#2b5e4e]">隨筆完成結算（${r.wordCount} 字）</div>
        ${sp ? `
          <div class="p-4 rounded-2xl border-2 ${rarityBadge.cls} space-y-2">
            ${r.isPity ? `<div class="text-xs font-bold text-purple-700">保底觸發！（第 11 顆必出史詩以上）</div>` : ''}
            <div class="w-28 h-28 mx-auto flex items-center justify-center">
              ${renderPlantPreviewHTML(sp)}
            </div>
            <div class="inline-block px-2.5 py-0.5 rounded-full text-xs font-bold border ${rarityBadge.cls}">${rarityBadge.label}種子</div>
            <div class="text-lg font-extrabold text-[#1d4237]">${sp.name}</div>
            <div class="text-xs text-[#786b5e]">${rewardReqLabel}</div>
            ${r.rewardType === 'seed_decomposed' ? `<div class="text-xs text-amber-700 font-semibold">（背包種子上限 30 顆已滿，自動分解為 +${r.decomposedEnergy} 能量）</div>` : ''}
          </div>` : `
          <div class="p-4 rounded-2xl bg-[#f6f0e4] border border-[#e5dec9] space-y-1">
            <div class="font-bold text-[#1d4237]">今日 3 顆種子名額已滿</div>
            <div class="text-xs text-[#5c5046]">本篇字數轉換能量：+${r.overflowEnergy} 能量</div>
          </div>`}

        <div class="bg-[#f6f0e4] rounded-2xl p-3 text-xs space-y-1 text-left">
          <div class="flex justify-between"><span>連續寫作天數</span><span class="font-bold">${r.streakCount} 天 (倍率 ×${r.streakMultiplier})</span></div>
          ${r.dailyBaseEnergy > 0 ? `<div class="flex justify-between text-[#2b5e4e]"><span>今日首篇基礎能量</span><span class="font-bold">+${r.dailyBaseEnergy}</span></div>` : ''}
          <div class="flex justify-between text-[#5c5046]"><span>成長中植物推進</span><span class="font-bold">今日已貢獻 +1 天</span></div>
          ${r.milestoneUnlocked ? `<div class="flex justify-between text-[#c87119] font-bold pt-1 border-t border-[#e5dec9]"><span>達成里程碑限定植物</span><span>獲得「${r.milestoneUnlocked.name}」！</span></div>` : ''}
        </div>

        ${r.rewardType === 'seed' && store.isGroupSoloRestricted(garden) ? `
          <div class="rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-900 font-semibold">
            目前團內僅 1 人：已為你放進本團種子袋，待第 2 位成員加入後即可種植！
          </div>
        ` : ''}

        <div class="grid grid-cols-2 gap-2 pt-1">
          ${r.rewardType === 'seed' && !store.isGroupSoloRestricted(garden) ? `
            <button id="btn-reward-plant-now" class="py-2.5 rounded-xl bg-[#2b5e4e] text-[#fffdf8] text-xs font-bold shadow-sm">馬上種下</button>
            <button id="btn-reward-bag" class="py-2.5 rounded-xl bg-[#f6f0e4] text-[#382e26] text-xs font-semibold">放進背包</button>
          ` : `
            <button id="btn-reward-bag" class="col-span-2 py-2.5 rounded-xl bg-[#2b5e4e] text-[#fffdf8] text-xs font-bold">${r.rewardType === 'seed' ? '收進種子袋' : '返回花園'}</button>
          `}
        </div>
      </div>`;

    const plantNowBtn = document.getElementById('btn-reward-plant-now');
    if (plantNowBtn) {
      plantNowBtn.onclick = () => {
        startPlacingMode(
          { type: 'seed', id: r.seedSpeciesId, label: `正在種植「${sp.name}」：請點選花園上的空位光圈` },
          { resetView: true, screen: 'garden' }
        );
      };
    }
    document.getElementById('btn-reward-bag').onclick = () => {
      ui.activeModal = null;
      renderApp();
    };
    return;
  }

  // 3. 閱讀／編輯隨筆
  if (ui.activeModal === 'read_essay') {
    const e = ui.modalData;
    const { isDemo, isAuthor, isGroup, hideReactions, authorDisplayName } = resolveEssayMeta(e, uid, garden);
    let selectedCardId = resolveEssayCardStyle(e).id;
    const initCard = CARD_STYLE_MAP[selectedCardId];
    const { myReaction } = reactionTray.getSummary(e, uid);
    const modalReactBtnHtml = hideReactions
      ? ''
      : `<button type="button" data-react-btn="${e.id}" data-tray-align="left" data-active-reaction="${myReaction || ''}" aria-label="${escapeHtml(reactionTray.getAriaLabel(e, uid))}" class="inline-flex items-center justify-center gap-1 min-w-[52px] px-2.5 py-1 rounded-full bg-[#f6f0e4] border border-[#e5dec9] transition">${reactionTray.renderBtnInner(e, uid)}</button>`;

    box.innerHTML = `
      <div class="space-y-3 max-h-[85vh] overflow-y-auto no-scrollbar">
        <div class="flex items-center justify-between">
          <div class="text-xs text-[#786b5e]">${e.dayKey} ・ 作者：<span class="font-bold text-[#382e26]">${escapeHtml(authorDisplayName)}</span> (<span id="edit-word-count">${countEssayWords(e.content)}</span> 字)</div>
          <button type="button" id="modal-close" class="text-[#786b5e] text-xs font-semibold px-2 py-1">關閉</button>
        </div>
        ${isDemo ? `
          <div id="edit-memo-wrap" class="memo-note w-full pt-[26%] pb-[11%] px-[17px]" style="${memoStyleAttr(initCard)}">
            <div class="whitespace-pre-wrap leading-relaxed select-text text-sm text-[#382e26] min-h-[96px] text-justify [text-align-last:left]">${escapeHtml(e.content)}</div>
          </div>
          <div class="flex items-center justify-between gap-2 text-xs pt-1">
            <div class="flex items-center gap-2">
              ${modalReactBtnHtml}
              <span class="text-xs text-[#786b5e] select-none">← 長按可以選擇不同回應</span>
            </div>
          </div>
        ` : (isAuthor ? `
          ${renderCardPickerHtml(selectedCardId)}
          <div id="edit-memo-wrap" class="memo-note w-full pt-[26%] pb-[11%] px-[17px]" style="${memoStyleAttr(initCard)}">
            <textarea id="edit-essay-text" rows="5" class="w-full bg-transparent text-sm text-[#382e26] leading-relaxed resize-none focus:outline-none select-text text-justify [text-align-last:left]">${escapeHtml(e.content)}</textarea>
          </div>
          <div class="flex items-center justify-between flex-wrap gap-2 text-xs pt-1">
            <div class="flex items-center gap-2">
              ${isGroup ? `
                <label class="flex items-center gap-1.5 text-[#5c5046] cursor-pointer select-none whitespace-nowrap shrink-0">
                  <input type="checkbox" id="edit-essay-priv" ${e.private ? 'checked' : ''}/>
                  <span>私密隨筆</span>
                </label>` : ''}
              ${modalReactBtnHtml}
            </div>
            <button type="button" id="btn-save-essay" class="px-4 py-2 rounded-xl bg-[#2b5e4e] text-[#fffdf8] font-semibold whitespace-nowrap shrink-0">儲存修改（不重算獎勵）</button>
          </div>
        ` : `
          <div class="memo-note w-full pt-[26%] pb-[12%] px-[17px] text-sm text-[#382e26]" style="${memoStyleAttr(initCard)}"><p class="whitespace-pre-wrap leading-relaxed select-text text-justify [text-align-last:left]">${escapeHtml(e.content)}</p></div>
          ${!hideReactions ? `<div class="flex items-center justify-end text-xs pt-1">${modalReactBtnHtml}</div>` : ''}
        `)}
      </div>`;
    if (isAuthor) {
      bindCardPicker(box, document.getElementById('edit-memo-wrap'), selectedCardId, (id) => {
        selectedCardId = id;
        store.setPreferredCardStyle(id);
      });
      const editInput = document.getElementById('edit-essay-text');
      const wordCountEl = document.getElementById('edit-word-count');
      if (editInput && wordCountEl) {
        editInput.addEventListener('input', () => {
          wordCountEl.textContent = String(countEssayWords(editInput.value));
        });
      }
    }
    const saveBtn = document.getElementById('btn-save-essay');
    if (saveBtn) {
      saveBtn.onclick = () => {
        const txt = document.getElementById('edit-essay-text').value;
        const priv = isGroup ? document.getElementById('edit-essay-priv').checked : Boolean(e.private);
        runLockedAction(saveBtn, '儲存中...', async () => {
          await store.updateEssayContent(e.id, txt, priv, selectedCardId, e.dayKey, e.authorUid);
          ui.activeModal = null;
          showToast('已更新隨筆內容');
          renderApp();
        });
      };
    }
    return;
  }

  // 4. 點選植物詳情卡（隨寫隨筆的日子自然長大，無能量升級）
  if (ui.activeModal === 'plant_detail') {
    const { gardenId, regionId, regionStatus, plant } = ui.modalData;
    const sp = store.getSpecies(plant.speciesId);
    const st = plant.evalState;
    const isMine = plant.plantedBy === uid;
    const planterName = store.getMemberDisplayName(plant.plantedBy);
    const canMakeUp = store.canMakeUpYesterday().available;
    const canRescueDead = store.canRescuePlantByMakeUp(gardenId, plant);
    const plantRegion = store.getRegion(gardenId, regionId) || { id: regionId, status: regionStatus };
    const canStore = canStorePlant(plant, st, plantRegion, uid);
    const isGroupPlant = store.getGarden(gardenId)?.type === 'group' || regionStatus === 'snapshot';

    const stageLabel = {
      growing: isGroupPlant
        ? `成長中 Lv${st.level}・已累積 ${st.progress} / ${plant.requiredDays} 成長點（團員每人有寫作 +1）`
        : `成長中 Lv${st.level}（已累積 ${st.progress} / ${plant.requiredDays} 天）`,
      grown: st.isPerfect ? `已完美長成（全程無枯萎 Perfect・永久安全）` : `已完全長成（永久安全，不會枯萎）`,
      withering: `枯萎中（枯萎前 Lv${st.level}，今天寫隨筆即可恢復，否則明天死亡！）`,
      dead: `已乾枯死亡 Lv${st.level}（可花 ${config.clearWitheredCost} 能量清除）`
    }[st.stage];

    box.innerHTML = `
      <div class="space-y-3 text-xs">
        <div class="flex items-center justify-between">
          <div>
            <span class="font-extrabold text-base text-[#1d4237]">${sp.name}</span>
            <span class="ml-1.5 px-2 py-0.5 rounded-full bg-[#2b5e4e]/12 text-[#1d4237] font-bold">${sp.rarity.toUpperCase()}</span>
          </div>
          <button id="modal-close" class="text-[#786b5e] font-semibold px-2 py-1">關閉</button>
        </div>

        <div class="w-36 h-36 mx-auto flex items-center justify-center bg-[#f6f0e4] rounded-2xl border border-[#e5dec9] p-2">
          ${renderPlantPreviewHTML(sp, plant)}
        </div>

        <div class="bg-[#f6f0e4] rounded-2xl p-3 space-y-1.5 text-[#5c5046]">
          <div>狀態：<span class="font-bold text-[#1d4237]">${stageLabel}</span></div>
          ${st.stage === 'growing' ? `
            <div class="w-full h-2 rounded-full bg-[#e5dec9] overflow-hidden">
              <div class="h-full bg-[#2b5e4e] transition-all" style="width:${Math.min(100, Math.round((st.progress / plant.requiredDays) * 100))}%"></div>
            </div>
            <div class="text-[#628b78]">剛種下為 Lv1，隔天起每日寫隨筆累積進度成長；全程無枯萎可長成 Perfect</div>
          ` : ''}
          <div>種植者：${escapeHtml(planterName)} ・ 種下日期：${plant.plantedDay}</div>
        </div>

        ${regionStatus !== 'snapshot' ? `
          <div class="grid grid-cols-2 gap-2 pt-1">
            ${st.stage === 'withering' ? `
              <button id="btn-plant-write-rescue" class="${canMakeUp ? '' : 'col-span-2 '}py-2.5 px-2 rounded-xl bg-[#2b5e4e] text-white font-bold">立即寫隨筆恢復</button>
              ${canMakeUp ? `<button id="btn-plant-makeup" class="py-2.5 px-2 rounded-xl bg-[#df8a2b] text-white font-bold">補寫昨天保 Perfect (${config.makeUpCost} 能量)</button>` : ''}
            ` : ''}
            ${st.stage === 'dead' ? `
              ${canRescueDead ? `<button id="btn-plant-makeup" class="py-2.5 px-2 rounded-xl bg-[#df8a2b] text-white font-bold">補寫昨天救活 (${config.makeUpCost} 能量)</button>` : ''}
              <button id="btn-plant-clear" class="${canRescueDead ? '' : 'col-span-2 '}py-2.5 px-2 rounded-xl bg-rose-700 text-white font-bold">清除枯枝 (${config.clearWitheredCost} 能量)</button>
            ` : ''}
            ${isMine ? `
              <button id="btn-plant-move" class="py-2.5 px-3 rounded-xl bg-[#f6f0e4] text-[#382e26] font-semibold border border-[#e5dec9] whitespace-nowrap">移動位置</button>
              <button id="btn-plant-flip" class="py-2.5 px-3 rounded-xl bg-[#f6f0e4] text-[#382e26] font-semibold border border-[#e5dec9] whitespace-nowrap">改變方向</button>
              ${canStore ? `<button id="btn-plant-store" class="col-span-2 py-2.5 px-3 rounded-xl bg-emerald-50 text-[#1d4237] font-semibold border border-[#2b5e4e]/30">收回背包（記錄為 ${escapeHtml(plantRegion.month || '')} 植物）</button>` : ''}
            ` : ''}
          </div>
        ` : `<div class="text-center text-[#786b5e]">（唯讀快照區域）</div>`}
      </div>`;

    const writeRescueBtn = document.getElementById('btn-plant-write-rescue');
    if (writeRescueBtn) writeRescueBtn.onclick = () => { ui.activeModal = null; openEditorModal(); };

    const mkBtn = document.getElementById('btn-plant-makeup');
    if (mkBtn) mkBtn.onclick = handleMakeUpClick;

    const clrBtn = document.getElementById('btn-plant-clear');
    if (clrBtn) {
      clrBtn.onclick = () => {
        runLockedAction(clrBtn, '清除中...', async () => {
          await store.clearDeadPlant(gardenId, regionId, plant.id);
          showToast('已清除枯枝');
          ui.activeModal = null;
          renderApp();
        });
      };
    }
    const mvBtn = document.getElementById('btn-plant-move');
    if (mvBtn) {
      mvBtn.onclick = () => {
        startPlacingMode({ type: 'move', kind: 'plant', id: plant.id, label: `正在移動「${sp.name}」：請點選目標空位光圈` });
      };
    }
    const storePlantBtn = document.getElementById('btn-plant-store');
    if (storePlantBtn) {
      storePlantBtn.onclick = () => {
        runLockedAction(storePlantBtn, '收回中...', async () => {
          await store.storePlant(gardenId, regionId, plant.id);
          showToast(`已將「${sp.name}」收回背包（${plantRegion.month || ''}）`);
          ui.activeModal = null;
          renderApp();
        });
      };
    }
    bindDetailFlipBtn(document.getElementById('btn-plant-flip'), { gardenId, regionId, kind: 'plant', item: plant, box });
    return;
  }

  // 5. 點選裝飾詳情卡
  if (ui.activeModal === 'decor_detail') {
    const { gardenId, regionId, regionStatus, decor, confirmRemove } = ui.modalData;
    const item = store.getDecorItem(decor.itemId);
    const isMine = decor.placedBy === uid;
    const spec = getDecorSpriteSpec(decor.itemId);
    const decorGarden = store.getGarden(gardenId);
    const decorRegion = decorGarden?.regions[regionId] || { id: regionId, status: regionStatus };
    const currentMonth = store.currentDayKey(decorGarden).slice(0, 7);
    const canStore = canStoreDecor(decor, decorRegion, currentMonth, uid);

    if (confirmRemove && regionStatus !== 'snapshot' && isMine && !canStore) {
      box.innerHTML = `
        <div class="space-y-3 text-xs">
          <div class="flex items-center justify-between">
            <span class="font-extrabold text-base text-[#1d4237]">確認移除裝飾</span>
            <button id="modal-close" class="text-[#786b5e] font-semibold px-2 py-1">關閉</button>
          </div>
          <div class="w-24 h-24 mx-auto flex items-center justify-center bg-[#f6f0e4] rounded-2xl border border-[#e5dec9] p-2">
            <img src="${spec.path}?v=${ASSET_VER}" data-detail-preview="1"${decor.flipped ? ' style="transform:scaleX(-1)"' : ''} class="w-full h-full object-contain"/>
          </div>
          <div class="bg-rose-50 border border-rose-200 rounded-2xl p-3 text-center space-y-1">
            <div class="font-bold text-rose-900">確定要移除「${escapeHtml(item.name)}」嗎？</div>
            <div class="text-rose-700">非當月島嶼裝飾無法收回背包，移除後將永久消失且不會退還能量。</div>
          </div>
          <div class="grid grid-cols-2 gap-2 pt-1">
            <button id="btn-decor-remove-cancel" class="py-2.5 rounded-xl bg-[#f6f0e4] text-[#382e26] font-semibold border border-[#e5dec9]">取消</button>
            <button id="btn-decor-remove-confirm" class="py-2.5 rounded-xl bg-rose-700 text-white font-bold">確認移除</button>
          </div>
        </div>`;
      document.getElementById('btn-decor-remove-cancel').onclick = () => {
        ui.modalData.confirmRemove = false;
        renderModal();
      };
      const confirmBtn = document.getElementById('btn-decor-remove-confirm');
      confirmBtn.onclick = () => {
        runLockedAction(confirmBtn, '移除中...', async () => {
          await store.removeDecor(gardenId, regionId, decor.id);
          showToast('已移除裝飾');
          ui.activeModal = null;
          renderApp();
        });
      };
      return;
    }
    box.innerHTML = `
      <div class="space-y-3 text-xs">
        <div class="flex items-center justify-between">
          <span class="font-extrabold text-base text-[#1d4237]">${item.name}</span>
          <button id="modal-close" class="text-[#786b5e] font-semibold px-2 py-1">關閉</button>
        </div>
        <div class="w-28 h-28 mx-auto flex items-center justify-center bg-[#f6f0e4] rounded-2xl border border-[#e5dec9] p-2">
          <img src="${spec.path}?v=${ASSET_VER}" data-detail-preview="1"${decor.flipped ? ' style="transform:scaleX(-1)"' : ''} class="w-full h-full object-contain"/>
        </div>
        <div class="text-[#5c5046] text-center">${formatDecorTierLabel(item)}</div>
        ${regionStatus !== 'snapshot' && isMine ? `
          ${!canStore ? `<div class="text-center text-[11px] text-[#786b5e] bg-[#f6f0e4] border border-[#e5dec9] rounded-xl px-3 py-2" style="text-wrap:pretty">已封存或非當月島嶼的裝飾不可收回背包，僅可移動、轉向或永久移除。</div>` : ''}
          <div class="flex flex-wrap gap-2 pt-1">
            <button id="btn-decor-move" class="flex-1 py-2.5 rounded-xl bg-[#f6f0e4] text-[#382e26] font-semibold border border-[#e5dec9] whitespace-nowrap">移動位置</button>
            <button id="btn-decor-flip" class="flex-1 py-2.5 rounded-xl bg-[#f6f0e4] text-[#382e26] font-semibold border border-[#e5dec9] whitespace-nowrap">改變方向</button>
            ${canStore
              ? `<button id="btn-decor-store" class="w-full py-2.5 rounded-xl bg-emerald-50 text-[#1d4237] font-semibold border border-[#2b5e4e]/30">收回背包（可重複擺放）</button>`
              : `<button id="btn-decor-remove" class="w-full py-2.5 rounded-xl bg-rose-100 text-rose-800 font-semibold">移除（不退能量）</button>`}
          </div>
        ` : `<div class="text-[#786b5e] text-center">僅擺放者本人可移動、收回或移除</div>`}
      </div>`;
    const mv = document.getElementById('btn-decor-move');
    if (mv) {
      mv.onclick = () => {
        startPlacingMode({ type: 'move', kind: 'decor', id: decor.id, label: `正在移動「${item.name}」：請點選空位光圈` });
      };
    }
    bindDetailFlipBtn(document.getElementById('btn-decor-flip'), { gardenId, regionId, kind: 'decor', item: decor, box });
    const storeDecorBtn = document.getElementById('btn-decor-store');
    if (storeDecorBtn) {
      storeDecorBtn.onclick = () => {
        runLockedAction(storeDecorBtn, '收回中...', async () => {
          await store.storeDecor(gardenId, regionId, decor.id);
          showToast(`已將「${item.name}」收回背包`);
          ui.activeModal = null;
          renderApp();
        });
      };
    }
    const rm = document.getElementById('btn-decor-remove');
    if (rm) {
      rm.onclick = () => {
        ui.modalData.confirmRemove = true;
        renderModal();
      };
    }
    return;
  }

  // 6. 點選空格快速選單
  if (ui.activeModal === 'cell_picker') {
    const { gardenId, regionId, regionStatus, x, y } = ui.modalData;
    const pickerGarden = store.getGarden(gardenId);
    const pickerRegion = pickerGarden?.regions[regionId];
    const isSoloGroup = store.isGroupSoloRestricted(pickerGarden);
    const activeSeeds = store.getActiveSeedBag(pickerGarden, user);
    const seedEntries = Object.entries(activeSeeds).filter(([, c]) => c > 0);
    const limEntries = Object.entries(user.limitedSeeds || {}).filter(([, c]) => c > 0);
    const compatibleStoredPlants = groupStoredPlants(user.backpack?.plants).filter(g => canPlaceStoredPlant(g.sample, pickerRegion));
    const ownedDecorEntries = Object.entries(user.backpack?.decor || {})
      .filter(([, c]) => c > 0)
      .map(([id, cnt]) => {
        const item = store.getDecorItem(id);
        return item ? { item, cnt, avail: getDecorAvailability(item, pickerRegion, catalog.themes) } : null;
      })
      .filter(Boolean);
    const compatibleBagDecor = ownedDecorEntries.filter(x => x.avail.unlocked);
    const { commonItems, themeItems } = getDecorItemsForRegion(pickerRegion);
    const pickerThemeName = catalog.themes[pickerRegion?.theme]?.name || '本島';
    const renderPickerDecorBtns = (list) => list.map(d => (
      d.avail.unlocked
        ? `<button data-buy-decor="${d.id}" class="p-2.5 rounded-xl border border-[#e5dec9] bg-white hover:border-[#2b5e4e] text-left flex justify-between items-center">
            <span class="font-medium">${d.name}</span><span class="text-[#c87119] font-bold">${d.cost} 能量</span>
          </button>`
        : `<div title="${d.avail.reason}" class="p-2.5 rounded-xl border border-[#e5dec9] bg-[#f7f4ed] text-[#8b7e70] text-left flex justify-between items-center opacity-70 cursor-not-allowed">
            <span class="font-medium">${d.name}</span><span class="inline-flex items-center gap-0.5 text-[11px] font-semibold">${icon('lock', 'w-3 h-3')}${d.minSize}×${d.minSize}</span>
          </div>`
    )).join('');

    box.innerHTML = `
      <div class="space-y-3 text-xs max-h-[75vh] overflow-y-auto">
        <div class="flex items-center justify-between">
          <span class="font-extrabold text-sm text-[#1d4237]">位置 (${x}, ${y})：選擇種植或佈置</span>
          <button id="modal-close" class="text-[#786b5e] font-semibold px-2 py-1">關閉</button>
        </div>

        ${isSoloGroup ? `
          <div class="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
            <div class="font-bold">團體人數不足（目前僅 1 人）</div>
            <div>團內僅 1 人時僅開放寫隨筆收集團體種子；滿 2 人後立即開放種植、擺放與購買裝飾！</div>
          </div>
        ` : `
        ${regionStatus === 'active' ? `
          <div class="space-y-1.5">
            <div class="font-bold text-[#382e26]">從背包種下種子${pickerGarden?.type === 'group' ? '（本團限定）' : '（個人限定）'}</div>
            ${seedEntries.length === 0 && limEntries.length === 0 ? `<div class="text-[#786b5e] py-1">目前沒有可用種子，寫一篇隨筆來獲得種子吧！</div>` : ''}
            <div class="grid grid-cols-2 gap-1.5">
              ${limEntries.map(([sid, cnt]) => {
                const sp = store.getSpecies(sid);
                return `<button data-plant-lim="${sid}" class="p-2.5 rounded-xl border border-amber-300 bg-amber-50 text-left flex justify-between items-center font-semibold">
                  <span>${sp.name}</span><span class="font-bold">x${cnt}</span>
                </button>`;
              }).join('')}
              ${seedEntries.map(([sid, cnt]) => {
                const sp = store.getSpecies(sid);
                const isGroupPicker = pickerGarden?.type === 'group';
                const reqVal = isGroupPicker ? calcRequiredDays(sp.requiredDays, pickerGarden.memberUids.length, config) : sp.requiredDays;
                return `<button data-plant-seed="${sid}" class="p-2.5 rounded-xl border border-[#e5dec9] bg-white hover:border-[#2b5e4e] text-left flex justify-between items-center">
                  <span class="font-medium">${sp.name} (${reqVal}${isGroupPicker ? '點' : '天'})</span><span class="font-bold text-[#2b5e4e]">x${cnt}</span>
                </button>`;
              }).join('')}
            </div>
          </div>
        ` : `<div class="text-amber-800 bg-amber-50 p-2.5 rounded-xl">封存區域不可種植新種子；可擺放本島同月份植物，或從背包／商店擺放裝飾（擺放後無法再收回）。</div>`}

        ${compatibleStoredPlants.length > 0 ? `
          <div class="space-y-1.5 pt-2 border-t border-[#e5dec9]">
            <div class="font-bold text-[#382e26]">從背包擺放植物（${escapeHtml(pickerRegion?.month || '')} 本島限定）</div>
            <div class="grid grid-cols-2 gap-1.5">
              ${compatibleStoredPlants.map(g => `
                <button data-place-stored-plant="${g.sample.id}" class="p-2.5 rounded-xl border border-[#2b5e4e]/35 bg-emerald-50/70 hover:border-[#2b5e4e] text-left flex justify-between items-center">
                  <span class="font-medium">${g.species.name}${g.isPerfect ? ' ★' : ''}</span><span class="font-bold text-[#2b5e4e]">x${g.count}</span>
                </button>`).join('')}
            </div>
          </div>` : ''}

        ${compatibleBagDecor.length > 0 ? `
          <div class="space-y-1.5 pt-2 border-t border-[#e5dec9]">
            <div class="font-bold text-[#382e26]">從背包免費擺放裝飾品</div>
            <div class="grid grid-cols-2 gap-1.5">
              ${compatibleBagDecor.map(x => `
                <button data-place-stored-decor="${x.item.id}" class="p-2.5 rounded-xl border border-[#2b5e4e]/35 bg-emerald-50/70 hover:border-[#2b5e4e] text-left flex justify-between items-center">
                  <span class="font-medium">${x.item.name}</span><span class="font-bold text-[#2b5e4e]">x${x.cnt}</span>
                </button>`).join('')}
            </div>
          </div>` : ''}

        <div class="space-y-2 pt-2 border-t border-[#e5dec9]">
          <div class="font-bold text-[#382e26]">直接購買裝飾擺放（持有能量：${user.energy}）</div>
          <div class="text-[11px] font-semibold text-[#5c5046]">通用裝飾（三島適用）</div>
          <div class="grid grid-cols-2 gap-1.5">${renderPickerDecorBtns(commonItems)}</div>
          <div class="text-[11px] font-semibold text-[#5c5046] pt-1">${pickerThemeName}專屬（${pickerRegion?.size || 5}×${pickerRegion?.size || 5} 格）</div>
          <div class="grid grid-cols-2 gap-1.5">${renderPickerDecorBtns(themeItems)}</div>
        </div>
        `}
      </div>`;

    [
      ['[data-plant-seed]', 'plantSeed', false, '已種下種子！'],
      ['[data-plant-lim]', 'plantLim', true, '已種下里程碑限定植物！']
    ].forEach(([sel, key, isLim, msg]) => {
      box.querySelectorAll(sel).forEach(b => {
        b.onclick = () => {
          runLockedAction(b, '種植中...', async () => {
            await store.plantSeed(b.dataset[key], x, y, isLim);
            ui.activeModal = null;
            showToast(msg);
            renderApp();
          });
        };
      });
    });
    box.querySelectorAll('[data-place-stored-plant]').forEach(b => {
      b.onclick = () => {
        runLockedAction(b, '擺放中...', async () => {
          await store.placeStoredPlant(gardenId, regionId, b.dataset.placeStoredPlant, x, y);
          ui.activeModal = null;
          showToast('植物擺放完成！');
          renderApp();
        });
      };
    });
    box.querySelectorAll('[data-place-stored-decor]').forEach(b => {
      b.onclick = () => {
        requestDecorPlacement({
          gardenId,
          region: pickerRegion,
          itemId: b.dataset.placeStoredDecor,
          x,
          y,
          source: 'backpack',
          fromPicker: true,
          btnEl: b
        });
      };
    });
    box.querySelectorAll('[data-buy-decor]').forEach(b => {
      b.onclick = () => {
        requestDecorPlacement({
          gardenId,
          region: pickerRegion,
          itemId: b.dataset.buyDecor,
          x,
          y,
          source: 'buy',
          fromPicker: true,
          btnEl: b
        });
      };
    });
    return;
  }

  // 6b. 非當月（已封存）島嶼擺放裝飾品再次確認
  if (ui.activeModal === 'confirm_archived_decor') {
    const { gardenId, regionId, regionStatus, itemId, x, y, source, fromPicker } = ui.modalData;
    const item = store.getDecorItem(itemId);
    const spec = getDecorSpriteSpec(itemId);
    const costLabel = source === 'backpack' ? '來自背包（免費擺放）' : `購買並擺放（消耗 ${item.cost} 能量）`;
    box.innerHTML = `
      <div class="space-y-3 text-xs">
        <div class="flex items-center justify-between">
          <span class="font-extrabold text-base text-[#1d4237]">確認擺放裝飾</span>
          <button id="modal-close" class="text-[#786b5e] font-semibold px-2 py-1">關閉</button>
        </div>
        <div class="w-24 h-24 mx-auto flex items-center justify-center bg-[#f6f0e4] rounded-2xl border border-[#e5dec9] p-2">
          <img src="${spec.path}?v=${ASSET_VER}" class="w-full h-full object-contain"/>
        </div>
        <div class="text-center space-y-0.5">
          <div class="font-bold text-sm text-[#1d4237]">${escapeHtml(item.name)}</div>
          <div class="text-[#786b5e]">${costLabel}</div>
        </div>
        <div class="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-center space-y-1">
          <div class="font-bold text-amber-900">非當月島嶼，擺放後無法再次收回背包</div>
          <div class="text-amber-800">之後僅可於此島嶼移動位置、調整方向或永久移除（不退還能量）。</div>
        </div>
        <div class="grid grid-cols-2 gap-2 pt-1">
          <button id="btn-archived-decor-cancel" class="py-2.5 rounded-xl bg-[#f6f0e4] text-[#382e26] font-semibold border border-[#e5dec9]">取消</button>
          <button id="btn-archived-decor-confirm" class="py-2.5 rounded-xl bg-[#2b5e4e] text-white font-bold">確認擺放</button>
        </div>
      </div>`;
    document.getElementById('btn-archived-decor-cancel').onclick = () => {
      if (fromPicker) {
        ui.activeModal = 'cell_picker';
        ui.modalData = { gardenId, regionId, regionStatus, x, y };
      } else {
        ui.activeModal = null;
        ui.modalData = null;
      }
      renderModal();
    };
    const confirmBtn = document.getElementById('btn-archived-decor-confirm');
    confirmBtn.onclick = () => {
      runLockedAction(confirmBtn, '擺放中...', async () => {
        const msg = await commitDecorPlacement({ gardenId, regionId, itemId, x, y, source });
        ui.placingMode = null;
        ui.activeModal = null;
        ui.modalData = null;
        showToast(msg);
        renderApp();
      });
    };
    return;
  }

  // 7. 背包（最上方：種子（依個人/團體分離，各上限 30）／中間：植物（無上限）／最下方：裝飾品（無上限））
  if (ui.activeModal === 'bag') {
    const activeReg = garden.regions[garden.activeRegionId];
    const viewGarden = store.getGarden(ui.viewingGardenId) || garden;
    const viewRegion = viewGarden.regions[ui.viewingRegionId] || activeReg;
    const isGroupGarden = garden.type === 'group';
    const isSoloActive = store.isGroupSoloRestricted(garden);
    const isSoloView = store.isGroupSoloRestricted(viewGarden);
    const activeSeeds = store.getActiveSeedBag(garden, user);
    const orderedRegions = store.getOrderedRegionsList();
    const seedEntries = Object.entries(activeSeeds).filter(([, c]) => c > 0);
    const personalReserveEntries = isGroupGarden ? Object.entries(user.seeds || {}).filter(([, c]) => c > 0) : [];
    const personalReserveCount = personalReserveEntries.reduce((acc, [, c]) => acc + c, 0);
    const limEntries = Object.entries(user.limitedSeeds || {}).filter(([, c]) => c > 0);
    const totalSeeds = seedEntries.reduce((acc, [, c]) => acc + c, 0);
    const storedPlantGroups = groupStoredPlants(user.backpack?.plants);
    const totalStoredPlants = storedPlantGroups.reduce((acc, g) => acc + g.count, 0);
    const storedDecorEntries = Object.entries(user.backpack?.decor || {})
      .filter(([, c]) => c > 0)
      .map(([itemId, cnt]) => {
        const item = store.getDecorItem(itemId);
        return item ? { item, cnt } : null;
      })
      .filter(Boolean);
    const totalStoredDecor = storedDecorEntries.reduce((acc, d) => acc + d.cnt, 0);

    box.innerHTML = `
      <div class="space-y-4 text-xs max-h-[75vh] overflow-y-auto">
        <div class="flex items-center justify-between">
          <span class="font-extrabold text-base text-[#1d4237] flex items-center gap-1.5">${icon('pouch', 'w-4 h-4')}<span>背包</span></span>
          <button id="modal-close" class="text-[#786b5e] font-semibold px-2 py-1">關閉</button>
        </div>

        <!-- 1. 最上方：種子 -->
        <section class="space-y-2">
          <div class="flex items-center justify-between">
            <span class="font-bold text-[#1d4237]">${isGroupGarden ? '本團團體種子袋' : '個人種子袋'}</span>
            <span class="text-[11px] font-semibold ${totalSeeds >= config.seedBagCap ? 'text-[#c87119]' : 'text-[#5c5046]'}">容量 ${totalSeeds} / ${config.seedBagCap}</span>
          </div>
          <p class="text-[11px] text-[#786b5e]">${isGroupGarden ? '僅可用於目前所屬團體島，退出團體時將會清空（個人種子袋已妥善保留）；滿 30 顆時新種子自動分解為能量。' : '僅可用於個人島；滿 30 顆時新種子自動分解為能量。'}</p>
          ${isSoloActive ? `<div class="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold">目前團內僅 1 人，僅開放寫隨筆收集種子；滿 2 人後即可種植。</div>` : ''}

          ${limEntries.length > 0 ? `
            <div class="space-y-1">
              <div class="text-[11px] font-bold text-[#c87119]">里程碑限定植物（不占上限、直接長成）</div>
              ${limEntries.map(([sid, cnt]) => {
                const sp = store.getSpecies(sid);
                return `<div class="p-2.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between">
                  <div class="font-bold">${sp.name} x${cnt}</div>
                  ${isSoloActive
                    ? `<button type="button" disabled class="px-2.5 py-1 rounded-xl bg-[#ece6da] text-[#8b7e70] font-semibold cursor-not-allowed">滿 2 人可種</button>`
                    : `<button data-bag-plant-lim="${sid}" class="px-3 py-1 rounded-xl bg-[#df8a2b] text-white font-semibold">種下</button>`}
                </div>`;
              }).join('')}
            </div>` : ''}

          <div class="space-y-1.5">
            ${seedEntries.length === 0 ? renderEmptySlotHtml('pouch', `目前沒有${isGroupGarden ? '本團' : '一般'}種子`) : ''}
            ${seedEntries.map(([sid, cnt]) => {
              const sp = store.getSpecies(sid);
              const decomp = config.decomposeEnergy[sp.rarity] || 2;
              const rarityZh = RARITY_ZH[sp.rarity] || sp.rarity.toUpperCase();
              const rStyle = RARITY_STYLE[sp.rarity] || RARITY_STYLE.common;
              const reqText = isGroupGarden
                ? (isSoloActive
                  ? `基礎 ${sp.requiredDays}（滿 2 人折算）`
                  : `需 ${calcRequiredDays(sp.requiredDays, garden.memberUids.length, config)} 點（${sp.requiredDays}×${store.getGroupGrowthMultiplier(garden.memberUids.length)}）`)
                : `需求 ${sp.requiredDays} 天`;
              return `
                <div class="p-2.5 rounded-2xl bg-white border border-[#e5dec9] flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2 flex-1 min-w-0">
                    <div class="w-10 h-10 rounded-xl bg-[#f6f0e4] p-1 shrink-0">
                      ${renderPlantPreviewHTML(sp)}
                    </div>
                    <div class="flex-1 min-w-0">
                      <div class="font-bold text-[#1d4237] truncate">${sp.name} x${cnt}</div>
                      <div class="text-[#786b5e] flex items-center gap-1 whitespace-nowrap">
                        <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${rStyle.dot}" aria-hidden="true"></span>
                        <span>${rarityZh} ・ ${reqText}</span>
                      </div>
                    </div>
                  </div>
                  <div class="flex gap-1.5 shrink-0">
                    <button data-bag-decomp="${sid}" class="px-2 py-1.5 rounded-xl bg-white border border-[#ddd2bc] text-[#6d5f52] font-semibold hover:bg-[#f6f0e4] transition whitespace-nowrap shrink-0">分解 (+${decomp})</button>
                    ${isSoloActive
                      ? `<button type="button" disabled class="px-2.5 py-1.5 rounded-xl bg-[#ece6da] text-[#8b7e70] font-semibold cursor-not-allowed whitespace-nowrap shrink-0">滿 2 人可種</button>`
                      : `<button data-bag-plant="${sid}" class="px-3 py-1.5 rounded-xl bg-[#2b5e4e] text-[#fffdf8] font-bold shadow-sm hover:bg-[#1d4237] transition whitespace-nowrap shrink-0">種下</button>`}
                  </div>
                </div>`;
            }).join('')}
          </div>
          ${personalReserveCount > 0 ? `
            <div class="p-2 rounded-xl bg-[#f6f0e4] border border-[#e5dec9] text-[11px] text-[#5c5046]">
              另保留 <strong class="text-[#1d4237]">${personalReserveCount} 顆個人種子</strong>（退團回到個人島後可繼續種植）。
            </div>` : ''}
        </section>

        <!-- 2. 中間：植物 -->
        <section class="space-y-2 pt-3 border-t border-[#e5dec9]">
          <div class="flex items-center justify-between">
            <span class="font-bold text-[#1d4237]">植物</span>
            <span class="text-[11px] font-semibold text-[#5c5046]">${totalStoredPlants} 株・無上限</span>
          </div>
          <p class="text-[11px] text-[#786b5e]">僅已完全長成的植物可收回；限擺回原本所屬月份的同一座島嶼，不可跨島。</p>
          <div class="space-y-1.5">
            ${storedPlantGroups.length === 0 ? renderEmptySlotHtml('sprout', '目前沒有收回的植物') : ''}
            ${storedPlantGroups.map(g => {
              const sample = g.sample;
              const sp = g.species;
              const canPlace = !isSoloView && canPlaceStoredPlant(sample, viewRegion);
              const originLabel = formatStoredPlantOriginLabel(sample, orderedRegions);
              const disabledLabel = isSoloView ? '團內滿 2 人可擺' : (viewRegion?.status === 'snapshot' ? '快照唯讀' : `限 ${sample.month} 原島嶼`);
              return `
                <div class="p-2.5 rounded-2xl bg-white border border-[#e5dec9] flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2 flex-1 min-w-0">
                    <div class="w-10 h-10 rounded-xl bg-[#f6f0e4] p-1 shrink-0">
                      ${renderPlantPreviewHTML(sp, { ...sample, evalState: { stage: 'grown', isPerfect: g.isPerfect, hadWilt: !g.isPerfect } })}
                    </div>
                    <div class="flex-1 min-w-0">
                      <div class="font-bold text-[#1d4237] flex items-center gap-1 min-w-0">
                        <span class="truncate">${sp.name} x${g.count}</span>${g.isPerfect ? '<span class="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 whitespace-nowrap shrink-0">Perfect</span>' : ''}
                      </div>
                      <div class="text-[11px] text-[#786b5e] truncate">${escapeHtml(originLabel)}</div>
                    </div>
                  </div>
                  <div class="shrink-0">
                    ${canPlace
                      ? `<button data-bag-place-plant="${sample.id}" class="px-3 py-1.5 rounded-xl bg-[#2b5e4e] text-[#fffdf8] font-semibold whitespace-nowrap shrink-0">擺放</button>`
                      : `<button type="button" disabled class="px-2.5 py-1.5 rounded-xl bg-[#ece6da] text-[#8b7e70] font-semibold cursor-not-allowed whitespace-nowrap shrink-0">${escapeHtml(disabledLabel)}</button>`}
                  </div>
                </div>`;
            }).join('')}
          </div>
        </section>

        <!-- 3. 最下方：裝飾品 -->
        <section class="space-y-2 pt-3 border-t border-[#e5dec9]">
          <div class="flex items-center justify-between">
            <span class="font-bold text-[#1d4237]">裝飾品</span>
            <span class="text-[11px] font-semibold text-[#5c5046]">${totalStoredDecor} 個・無上限</span>
          </div>
          <p class="text-[11px] text-[#786b5e]">僅當月活動島嶼的裝飾可收回；可擺放至任一符合主題／尺寸的非快照島嶼（擺放至非當月島嶼後無法收回）。</p>
          <div class="space-y-1.5">
            ${storedDecorEntries.length === 0 ? renderEmptySlotHtml('shop', '目前沒有收回的裝飾品') : ''}
            ${storedDecorEntries.map(({ item, cnt }) => {
              const spec = getDecorSpriteSpec(item.id);
              const isSnap = viewRegion?.status === 'snapshot';
              const avail = getDecorAvailability(item, viewRegion, catalog.themes);
              const canPlace = !isSoloView && !isSnap && avail.unlocked;
              const disabledLabel = isSoloView ? '團內滿 2 人可擺' : (isSnap ? '快照唯讀' : avail.reason);
              return `
                <div class="p-2.5 rounded-2xl bg-white border border-[#e5dec9] flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2 flex-1 min-w-0">
                    <div class="w-10 h-10 rounded-xl bg-[#f6f0e4] p-1 shrink-0">
                      <img src="${spec.path}?v=${ASSET_VER}" loading="lazy" decoding="async" class="w-full h-full object-contain"/>
                    </div>
                    <div class="flex-1 min-w-0">
                      <div class="font-bold text-[#1d4237] truncate">${item.name} x${cnt}</div>
                      <div class="text-[11px] text-[#786b5e] truncate">${formatDecorTierLabel(item)}</div>
                    </div>
                  </div>
                  <div class="shrink-0">
                    ${canPlace
                      ? `<button data-bag-place-decor="${item.id}" class="px-3 py-1.5 rounded-xl bg-[#df8a2b] text-white font-semibold whitespace-nowrap shrink-0">擺放</button>`
                      : `<button type="button" disabled class="px-2.5 py-1.5 rounded-xl bg-[#ece6da] text-[#8b7e70] font-semibold cursor-not-allowed whitespace-nowrap shrink-0">${escapeHtml(disabledLabel)}</button>`}
                  </div>
                </div>`;
            }).join('')}
          </div>
        </section>
      </div>`;

    [
      ['[data-bag-plant]', 'bagPlant', 'seed', '正在種植'],
      ['[data-bag-plant-lim]', 'bagPlantLim', 'limited', '正在種植限定']
    ].forEach(([sel, key, type, prefix]) => {
      box.querySelectorAll(sel).forEach(b => {
        b.onclick = () => {
          const sp = store.getSpecies(b.dataset[key]);
          startPlacingMode(
            { type, id: sp.id, label: `${prefix}「${sp.name}」：請點選花園上的空位光圈` },
            { resetView: true }
          );
        };
      });
    });
    box.querySelectorAll('[data-bag-place-plant]').forEach(b => {
      b.onclick = () => {
        const stored = user.backpack?.plants?.[b.dataset.bagPlacePlant];
        if (!stored) return;
        const sp = store.getSpecies(stored.speciesId);
        startPlacingMode({
          type: 'stored_plant',
          id: stored.id,
          label: `正在擺放「${sp.name}」（${stored.month}）：請點選空位光圈`
        });
      };
    });
    box.querySelectorAll('[data-bag-place-decor]').forEach(b => {
      b.onclick = () => {
        const item = store.getDecorItem(b.dataset.bagPlaceDecor);
        if (!item) return;
        const suffix = viewRegion?.status === 'active' ? '' : '（擺上非當月島嶼後不可收回）';
        startPlacingMode({
          type: 'stored_decor',
          id: item.id,
          label: `正在擺放背包裝飾「${item.name}」${suffix}：請點選空位光圈`
        });
      };
    });
    box.querySelectorAll('[data-bag-decomp]').forEach(b => {
      b.onclick = () => {
        runLockedAction(b, '分解中...', async () => {
          const gain = await store.decomposeSeed(b.dataset.bagDecomp, 1, isGroupGarden ? 'group' : 'personal');
          showToast(`已分解種子獲得 +${gain} 能量`);
          renderApp();
        });
      };
    });
    return;
  }

  // 8. 商店（裝飾購買 + 擴充地塊 + 天候動態背景）
  if (ui.activeModal === 'shop') {
    const activeReg = garden.regions[garden.activeRegionId];
    const viewGarden = store.getGarden(ui.viewingGardenId) || garden;
    const decorReg = viewGarden.regions[ui.viewingRegionId] || activeReg;
    const isViewingActiveRegion = viewGarden.id === garden.id && decorReg.id === activeReg.id && decorReg.status === 'active';
    const isSoloActive = store.isGroupSoloRestricted(garden);
    const isSoloDecor = store.isGroupSoloRestricted(viewGarden);
    const { commonItems, themeItems } = getDecorItemsForRegion(decorReg);
    const shopThemeName = catalog.themes[decorReg.theme]?.name || '本島';
    const renderShopDecorCards = (list) => list.map(d => {
      const spec = getDecorSpriteSpec(d.id);
      return `
        <div class="p-2.5 rounded-2xl bg-white border border-[#e5dec9] flex flex-col justify-between gap-2 ${d.avail.unlocked ? '' : 'opacity-75'}">
          <div class="flex items-center gap-2">
            <div class="w-11 h-11 rounded-xl bg-[#f6f0e4] p-1 shrink-0 ${d.avail.unlocked ? '' : 'grayscale'}">
              <img src="${spec.path}?v=${ASSET_VER}" class="w-full h-full object-contain"/>
            </div>
            <div class="min-w-0">
              <div class="font-bold text-[#1d4237] truncate">${d.name}</div>
              <div class="text-[11px] text-[#786b5e]">${formatDecorTierLabel(d)}</div>
            </div>
          </div>
          ${isSoloDecor ? `
            <button type="button" disabled class="w-full py-1.5 rounded-xl bg-[#ece6da] text-[#8b7e70] font-semibold cursor-not-allowed">團內滿 2 人開放購買</button>
          ` : (d.avail.unlocked ? `
            <button data-shop-decor="${d.id}" class="w-full py-1.5 rounded-xl bg-[#df8a2b] text-white font-bold">購買擺放 (${d.cost} 能量)</button>
          ` : `
            <button type="button" disabled class="w-full py-1.5 rounded-xl bg-[#ece6da] text-[#8b7e70] font-semibold flex items-center justify-center gap-1 cursor-not-allowed">${icon('lock', 'w-3.5 h-3.5')}<span>${d.minSize}×${d.minSize} 解鎖 (${d.cost} 能量)</span></button>
          `)}
        </div>`;
    }).join('');
    const expCost = store.getExpansionCost(garden, activeReg);
    const peakMembers = store.getPeakMemberCount(garden);
    const expandPreview = activeReg.size < 9 ? previewForbiddenExpansionRecall(activeReg, activeReg.size + 1, config) : null;
    const isConfirmingExpand = Boolean(isViewingActiveRegion && ui.modalData?.confirmExpand && expandPreview?.totalAffected > 0);
    const bgThemes = bgManager.getThemeCatalog();
    const unlockedBgList = store.getUnlockedBgThemes();
    const activeBg = store.getActiveBgTheme();

    box.innerHTML = `
      <div class="space-y-3 text-xs max-h-[75vh] overflow-y-auto">
        <div class="flex items-center justify-between">
          <span class="font-extrabold text-base text-[#1d4237] flex items-center gap-1.5">${icon('shop', 'w-4 h-4')}<span>花園商店（持有能量：${user.energy}）</span></span>
          <button id="modal-close" class="text-[#786b5e] font-semibold px-2 py-1">關閉</button>
        </div>

        ${isSoloActive ? `
          <div class="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
            <div class="font-bold">目前團內僅 1 人</div>
            <div>團內僅 1 人時僅開放寫隨筆收集種子；待第 2 位成員加入後即開放擴地與購買物品。</div>
          </div>
        ` : ''}

        <div class="p-3 rounded-2xl bg-[#f6f0e4] border border-[#e5dec9] space-y-2 ${isViewingActiveRegion ? '' : 'opacity-60'}">
          <div class="flex items-center justify-between gap-2">
            <div>
              <div class="font-bold text-[#1d4237]">擴充當月區域地塊</div>
              <div class="text-[#786b5e]">目前 ${activeReg.size}×${activeReg.size}，上限 9×9${garden.type === 'group' ? `（團體依歷史最高 ${peakMembers} 人計費）` : ''}</div>
            </div>
            ${!isViewingActiveRegion
              ? `<button type="button" disabled class="px-3 py-2 rounded-xl bg-[#ece6da] text-[#8b7e70] font-semibold shrink-0 cursor-not-allowed">僅限當月擴地</button>`
              : (activeReg.size < 9 && expCost !== null ? (
                isSoloActive
                  ? `<button type="button" disabled class="px-3 py-2 rounded-xl bg-[#ece6da] text-[#8b7e70] font-semibold shrink-0 cursor-not-allowed">滿 2 人開放</button>`
                  : (isConfirmingExpand ? '' : `<button id="btn-shop-expand" class="px-3.5 py-2 rounded-xl bg-[#2b5e4e] text-[#fffdf8] font-bold shrink-0">擴地 (${expCost} 能量)</button>`)
              ) : `<span class="text-[#2b5e4e] font-bold">已達最大 (9×9)</span>`)}
          </div>
          ${isConfirmingExpand ? `
            <div class="p-2.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <div class="text-amber-900 font-semibold">擴建至 ${expandPreview.nextSize}×${expandPreview.nextSize} 後將出現新景觀地形，位於該位置的 ${expandPreview.totalAffected} 件裝飾／已成熟植物將自動收回各自背包（成長中植物將移至鄰近空位），確定花費 ${expCost} 能量擴建嗎？</div>
              <div class="flex gap-2 justify-end">
                <button type="button" id="btn-shop-expand-cancel" class="px-3 py-1.5 rounded-xl bg-white border border-[#e5dec9] text-[#5c5046] font-semibold">取消</button>
                <button type="button" id="btn-shop-expand-confirm" class="px-3 py-1.5 rounded-xl bg-[#2b5e4e] text-white font-bold">確認擴地 (-${expCost})</button>
              </div>
            </div>
          ` : ''}
        </div>

        <div class="space-y-1.5">
          <div class="font-bold text-[#382e26] flex items-center justify-between">
            <span>天候與動態背景（為花園更換獨特天空景致）</span>
            <span class="text-[11px] text-[#786b5e]">已解鎖 ${unlockedBgList.length}/${bgThemes.length}</span>
          </div>
          <div class="grid grid-cols-2 gap-2">
            ${bgThemes.map(t => {
              const isOwned = unlockedBgList.includes(t.id);
              const isActive = activeBg === t.id;
              return `
                <div class="p-2.5 rounded-2xl bg-white border border-[#e5dec9] flex flex-col justify-between gap-2 shadow-sm">
                  <div class="flex items-center gap-2 min-w-0">
                    <div class="w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-[#e5dec9]">
                      ${t.thumbSvg}
                    </div>
                    <div class="min-w-0">
                      <div class="font-bold text-[#1d4237] flex items-center gap-1 flex-wrap">
                        <span>${t.name}</span>
                        ${t.cost === 0 ? '<span class="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-800 font-semibold">預設</span>' : ''}
                      </div>
                      <div class="text-[11px] text-[#786b5e] leading-snug line-clamp-2">${t.desc}</div>
                    </div>
                  </div>
                  ${isActive ? `
                    <span class="w-full py-1.5 rounded-xl bg-[#2b5e4e] text-white text-center font-bold shadow-sm block">使用中</span>
                  ` : isOwned ? `
                    <button data-apply-bg="${t.id}" class="w-full py-1.5 rounded-xl bg-white border border-[#2b5e4e] text-[#2b5e4e] font-bold hover:bg-[#2b5e4e]/10 transition">套用</button>
                  ` : `
                    <button data-buy-bg="${t.id}" data-cost="${t.cost}" class="w-full py-1.5 rounded-xl bg-[#df8a2b] text-white font-bold hover:brightness-105 transition">購買 (${t.cost} 能量)</button>
                  `}
                </div>`;
            }).join('')}
          </div>
        </div>

        <div class="space-y-2">
          <div class="font-bold text-[#382e26]">庭園裝飾品（購買後點選空位光圈直接擺放）</div>
          <div class="text-[11px] font-semibold text-[#5c5046]">通用裝飾（三島皆適用・${commonItems.length} 款）</div>
          <div class="grid grid-cols-2 gap-2">${renderShopDecorCards(commonItems)}</div>
          <div class="text-[11px] font-semibold text-[#5c5046] pt-1">${shopThemeName}專屬（目前 ${decorReg.size}×${decorReg.size}・${themeItems.length} 款）</div>
          <div class="grid grid-cols-2 gap-2">${renderShopDecorCards(themeItems)}</div>
        </div>
      </div>`;

    const formatExpandSuccessToast = (size, recall) => {
      const base = `擴地成功！花園已擴大為 ${size}×${size}`;
      if (!recall) return base;
      const storedCount = (recall.recalledDecor?.length || 0) + (recall.recalledPlants?.length || 0);
      const movedCount = recall.relocatedPlants?.length || 0;
      const parts = [];
      if (storedCount > 0) parts.push(`已自動收回 ${storedCount} 件裝飾／成熟植物至各自背包`);
      if (movedCount > 0) parts.push(`${movedCount} 株成長中植物已移至鄰近空位`);
      return parts.length ? `${base}（${parts.join('，')}）` : base;
    };
    const executeExpand = (btn) => {
      runLockedAction(btn, '擴地中...', async () => {
        const r = await store.expandActiveRegion();
        ui.modalData = null;
        showToast(formatExpandSuccessToast(r.size, r.recallSummary));
        renderApp();
      });
    };
    const expBtn = document.getElementById('btn-shop-expand');
    if (expBtn) {
      expBtn.onclick = () => {
        if (expandPreview && expandPreview.totalAffected > 0) {
          if (expCost !== null && user.energy < expCost) {
            showToast(`能量不足（需要 ${expCost} 能量）`);
            return;
          }
          ui.modalData = { ...(ui.modalData || {}), confirmExpand: true };
          renderModal();
          return;
        }
        executeExpand(expBtn);
      };
    }
    const expCancelBtn = document.getElementById('btn-shop-expand-cancel');
    if (expCancelBtn) {
      expCancelBtn.onclick = () => {
        ui.modalData = { ...(ui.modalData || {}), confirmExpand: false };
        renderModal();
      };
    }
    const expConfirmBtn = document.getElementById('btn-shop-expand-confirm');
    if (expConfirmBtn) {
      expConfirmBtn.onclick = () => executeExpand(expConfirmBtn);
    }
    box.querySelectorAll('[data-shop-decor]').forEach(b => {
      b.onclick = () => {
        const item = store.getDecorItem(b.dataset.shopDecor);
        if (user.energy < item.cost) {
          showToast(`能量不足（需要 ${item.cost} 能量，目前僅有 ${user.energy} 能量）`);
          return;
        }
        startPlacingMode(
          { type: 'decor', id: item.id, label: `正在擺放「${item.name}」(${item.cost} 能量)：請點選空位光圈` },
          { resetView: true }
        );
      };
    });

    box.querySelectorAll('[data-apply-bg]').forEach(b => {
      b.onclick = () => {
        const res = store.setBgTheme(b.dataset.applyBg);
        showToast('已套用天候背景景致');
        renderApp();
        Promise.resolve(res).catch(err => {
          showToast(err?.message || '切換天候背景失敗');
          renderApp();
        });
      };
    });

    box.querySelectorAll('[data-buy-bg]').forEach(b => {
      b.onclick = () => {
        const tid = b.dataset.buyBg;
        runLockedAction(b, '購買中...', async () => {
          const res = await store.buyBgTheme(tid);
          if (res.success) {
            showToast('購買成功！已解鎖並套用新天候背景');
            renderApp();
          } else {
            showToast(res.reason || '購買失敗');
          }
        });
      };
    });

    return;
  }

  // 9. 圖鑑
  if (ui.activeModal === 'dex') {
    const collectedCount = Object.keys(user.dex || {}).length;
    const totalSpecies = catalog.species.length;
    const dexPct = totalSpecies > 0 ? Math.round((collectedCount / totalSpecies) * 100) : 0;
    const filterTabs = [
      { id: 'all', label: '全部' },
      ...Object.entries(RARITY_ZH).map(([id, label]) => ({ id, label }))
    ];
    box.innerHTML = `
      <div class="space-y-3 text-xs max-h-[80vh] overflow-y-auto">
        <div class="flex items-center justify-between">
          <span class="font-extrabold text-base text-[#1d4237] flex items-center gap-1.5">${icon('book', 'w-4 h-4')}<span>植物圖鑑 (${collectedCount} / ${totalSpecies})</span></span>
          <button id="modal-close" class="text-[#786b5e] font-semibold px-2 py-1">關閉</button>
        </div>

        <div class="p-2.5 rounded-2xl bg-[#f6f0e4]/85 border border-[#e5dec9] space-y-2">
          <div class="flex items-center justify-between text-[11px]">
            <span class="font-semibold text-[#5c5046]">圖鑑收集進度</span>
            <span class="font-bold text-[#1d4237] tabular-nums">${dexPct}%</span>
          </div>
          <div class="w-full h-2 rounded-full bg-[#e6ddca] overflow-hidden">
            <div class="h-full rounded-full transition-all" style="width:${dexPct}%;background:linear-gradient(90deg,#88bfa0 0%,#2b5e4e 100%);"></div>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap pt-0.5">
            ${filterTabs.map((t, i) => `
              <button type="button" data-dex-filter="${t.id}" class="px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${i === 0 ? 'bg-[#2b5e4e] text-[#fffdf8] border-[#2b5e4e]' : 'bg-white text-[#5c5046] border-[#e2d6be] hover:bg-[#faf5ea]'}">${t.label}</button>
            `).join('')}
          </div>
        </div>

        <div class="grid grid-cols-3 gap-2">
          ${catalog.species.map(sp => {
            const unlocked = Boolean(user.dex[sp.id]);
            const rarityZh = RARITY_ZH[sp.rarity] || sp.rarity;
            const rStyle = RARITY_STYLE[sp.rarity] || RARITY_STYLE.common;
            const cardCls = unlocked ? rStyle.card : 'border-[#e5dec9] bg-[#f6f0e4]/60 opacity-65';
            const badgeCls = unlocked ? rStyle.badge : 'bg-[#ece5d5] text-[#786b5e] border-[#dcd3be]';
            return `
              <div data-dex-card data-dex-rarity="${sp.rarity}" class="p-2.5 rounded-2xl border ${cardCls} text-center space-y-1.5">
                <div class="w-14 h-14 mx-auto rounded-xl img-skeleton flex items-center justify-center ${unlocked ? '' : 'brightness-0 opacity-20'}">
                  ${renderPlantPreviewHTML(sp, null, { clearSkeleton: true })}
                </div>
                <div class="font-bold text-[#1d4237] truncate">${unlocked ? sp.name : '？？？'}</div>
                <span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeCls}">${rarityZh}</span>
              </div>`;
          }).join('')}
        </div>
      </div>`;

    box.querySelectorAll('[data-dex-filter]').forEach(btn => {
      btn.onclick = () => {
        const fid = btn.dataset.dexFilter;
        box.querySelectorAll('[data-dex-filter]').forEach(b => {
          const active = b.dataset.dexFilter === fid;
          b.className = `px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${active ? 'bg-[#2b5e4e] text-[#fffdf8] border-[#2b5e4e]' : 'bg-white text-[#5c5046] border-[#e2d6be] hover:bg-[#faf5ea]'}`;
        });
        box.querySelectorAll('[data-dex-card]').forEach(card => {
          card.classList.toggle('hidden', fid !== 'all' && card.dataset.dexRarity !== fid);
        });
      };
    });
    return;
  }

  // 10. 月份相簿
  if (ui.activeModal === 'album') {
    const allRegions = store.getOrderedRegionsList().slice().reverse();
    box.innerHTML = `
      <div class="space-y-3 text-xs max-h-[75vh] overflow-y-auto">
        <div class="flex items-center justify-between">
          <span class="font-extrabold text-base text-[#1d4237] flex items-center gap-1.5">${icon('album', 'w-4 h-4')}<span>月份相簿（所有區域一覽）</span></span>
          <button id="modal-close" class="text-[#786b5e] font-semibold px-2 py-1">關閉</button>
        </div>

        <div class="space-y-2">
          ${allRegions.map(item => {
            const isSnap = item.region.status === 'snapshot';
            const isGrp = store.getGarden(item.gardenId)?.type === 'group';
            const scopeLabel = isSnap
              ? (item.region.name || item.gardenName || '團體快照')
              : (isGrp ? `團體・${item.gardenName}` : '個人');
            const statusShort = isSnap ? '快照' : (item.region.status === 'archived' ? '封存' : '當月');
            const scopeCls = isSnap
              ? 'bg-amber-100 text-amber-800'
              : (isGrp ? 'bg-[#2b5e4e]/12 text-[#1d4237]' : 'bg-[#f6f0e4] text-[#5c5046]');
            return `
            <div class="p-3 rounded-2xl bg-white border border-[#e5dec9] flex items-center justify-between gap-2">
              <div class="flex items-center gap-2.5 flex-1 min-w-0">
                <div class="w-12 h-12 rounded-xl img-skeleton shrink-0 flex items-center justify-center">
                  <img src="./assets/islands/${item.region.theme}_${Math.min(9, Math.max(5, item.region.size || 5))}x${Math.min(9, Math.max(5, item.region.size || 5))}.webp?v=${ASSET_VER}" decoding="async" onload="this.parentElement?.classList.remove('img-skeleton')" class="w-12 h-12 object-contain"/>
                </div>
                <div class="flex-1 min-w-0">
                  <div class="font-bold text-[#1d4237] truncate">${item.region.month} ・ ${catalog.themes[item.region.theme]?.name}</div>
                  <div class="flex items-center gap-1.5 mt-1 min-w-0">
                    <span class="text-[11px] text-[#786b5e] whitespace-nowrap shrink-0">${statusShort}・${item.region.size}×${item.region.size} 格</span>
                    <span class="text-[10px] px-1.5 py-0.5 rounded-full font-semibold min-w-0 truncate ${scopeCls}">${escapeHtml(scopeLabel)}</span>
                  </div>
                </div>
              </div>
              <button data-view-gid="${item.gardenId}" data-view-rid="${item.region.id}" class="px-3 py-1.5 rounded-xl bg-[#2b5e4e] text-[#fffdf8] font-semibold whitespace-nowrap shrink-0">切換檢視</button>
            </div>`;
          }).join('')}
        </div>
      </div>`;

    box.querySelectorAll('[data-view-rid]').forEach(b => {
      b.onclick = () => {
        ui.viewingGardenId = b.dataset.viewGid;
        ui.viewingRegionId = b.dataset.viewRid;
        ui.activeModal = null;
        islandStage?.resetView();
        renderApp();
      };
    });
    return;
  }

  // 11. 小圈子多人經營
  if (ui.activeModal === 'group') {
    const todayKey = store.currentDayKey(garden);
    const { seedsGiven: groupSeedsGiven, dailyCap } = store.getTodaySeedQuota(garden);
    const todayWriters = store.getTodayWriters(garden);

    if (garden.type === 'personal') {
      const canCreateToday = canCreateGroupToday(user, todayKey);
      const groupThemeList = Object.values(catalog.themes);
      const defaultGroupTheme = groupThemeList[0]?.id || 'flowerbed';
      box.innerHTML = `
        <div class="space-y-4 text-xs">
          <div class="flex items-center justify-between">
            <span class="font-extrabold text-base text-[#1d4237] flex items-center gap-1.5">${icon('users', 'w-4 h-4')}<span>小圈子多人共同經營</span></span>
            <button id="modal-close" class="text-[#786b5e] font-semibold px-2 py-1">關閉</button>
          </div>
          <p class="text-[#5c5046] leading-relaxed">開團或加入時，你目前的個人區域會自動封存至相簿，並切換為 6×6 的多人共用花園（團員每人有寫作各貢獻 +1 成長點，需滿 2 人開放建設；詳細差異將於入團後說明）。</p>

          <div class="p-3.5 rounded-2xl bg-[#f6f0e4] border border-[#e5dec9] space-y-2.5">
            <div class="font-bold text-[#1d4237]">建立新的多人花園</div>
            <input id="inp-group-name" type="text" placeholder="輸入小圈子名稱（例：晨光共筆團）" class="w-full rounded-xl border border-[#e5dec9] bg-white p-2 text-xs"/>
            <input type="hidden" id="sel-group-theme" value="${defaultGroupTheme}"/>
            <div class="space-y-1.5">
              <div class="text-[11px] font-semibold text-[#5c5046]">選擇初始共同島嶼主題</div>
              <div class="grid grid-cols-3 gap-2">
                ${groupThemeList.map((t, idx) => `
                  <button type="button" data-pick-group-theme="${t.id}" aria-pressed="${idx === 0}" class="p-2 rounded-2xl border text-center space-y-1 transition ${idx === 0 ? 'border-[#2b5e4e] bg-white ring-2 ring-[#2b5e4e]/25 font-extrabold text-[#1d4237]' : 'border-[#e5dec9] bg-white/75 text-[#5c5046] hover:bg-white'}">
                    <img src="./assets/islands/${t.id}_5x5.webp?v=${ASSET_VER}" decoding="async" class="w-12 h-12 mx-auto object-contain"/>
                    <div class="text-[11px] truncate">${t.name}</div>
                  </button>
                `).join('')}
              </div>
            </div>
            ${canCreateToday
              ? `<button id="btn-create-group" class="w-full py-2.5 rounded-xl bg-[#2b5e4e] text-[#fffdf8] font-bold">封存個人區並開團</button>`
              : `<button type="button" id="btn-create-group" disabled class="w-full py-2.5 rounded-xl bg-[#ece6da] text-[#8b7e70] font-semibold cursor-not-allowed">今日曾退團，明日凌晨 ${config.dayBoundaryHour}:00 後可再建新團</button>`}
          </div>

          <div class="p-3.5 rounded-2xl bg-white border border-[#e5dec9] space-y-2">
            <div class="font-bold text-[#1d4237]">輸入邀請碼加入圈友花園</div>
            <div class="flex gap-2">
              <input id="inp-invite-code" type="text" placeholder="6 碼邀請碼" class="flex-1 rounded-xl border border-[#e5dec9] p-2 text-xs uppercase"/>
              <button id="btn-join-group" class="px-4 py-2 rounded-xl bg-[#382e26] text-white font-semibold">加入</button>
            </div>
          </div>
        </div>`;

      const selThemeHidden = document.getElementById('sel-group-theme');
      box.querySelectorAll('[data-pick-group-theme]').forEach(btn => {
        btn.onclick = () => {
          const picked = btn.dataset.pickGroupTheme;
          if (selThemeHidden) selThemeHidden.value = picked;
          box.querySelectorAll('[data-pick-group-theme]').forEach(b => {
            const act = b.dataset.pickGroupTheme === picked;
            b.setAttribute('aria-pressed', act ? 'true' : 'false');
            b.className = `p-2 rounded-2xl border text-center space-y-1 transition ${act ? 'border-[#2b5e4e] bg-white ring-2 ring-[#2b5e4e]/25 font-extrabold text-[#1d4237]' : 'border-[#e5dec9] bg-white/75 text-[#5c5046] hover:bg-white'}`;
          });
        };
      });

      const createGrpBtn = document.getElementById('btn-create-group');
      if (createGrpBtn && canCreateToday) {
        createGrpBtn.onclick = () => {
          const name = document.getElementById('inp-group-name').value.trim() || '晨光共筆花園';
          const th = document.getElementById('sel-group-theme').value;
          runLockedAction(createGrpBtn, '開團中...', async () => {
            const { inviteCode } = await store.createGroupGarden(name, th);
            resetViewingRegion();
            syncMonthTransition();
            if (ui.activeModal !== 'theme_picker') {
              ui.activeModal = 'group_welcome';
              ui.modalData = { isCreator: true, inviteCode };
            }
            showToast(`已建立多人花園！邀請碼：${inviteCode}`);
            renderApp();
          });
        };
      }
      const joinGrpBtn = document.getElementById('btn-join-group');
      joinGrpBtn.onclick = () => {
        const code = document.getElementById('inp-invite-code').value;
        runLockedAction(joinGrpBtn, '加入中...', async () => {
          await store.joinGroupByCode(code);
          resetViewingRegion();
          syncMonthTransition();
          if (ui.activeModal !== 'theme_picker') {
            ui.activeModal = 'group_welcome';
            ui.modalData = { isCreator: false, inviteCode: '' };
          }
          showToast('成功加入多人花園！');
          renderApp();
        });
      };
    } else {
      const mult = store.getGroupGrowthMultiplier(garden.memberUids.length);
      const peakMembers = store.getPeakMemberCount(garden);
      const caps = store.getCapabilities();
      const isSoloGroup = store.isGroupSoloRestricted(garden);
      const rescuedNames = store.getYesterdayRescueNames(garden).map(escapeHtml);
      const groupSeedCount = Object.values(user.groupSeeds || {}).reduce((a, b) => a + b, 0);
      const groupBackpackPlantsCount = listGroupBackpackPlants(
        user.backpack,
        new Set(Object.keys(garden.regions || {}))
      ).length;
      const resumablePersonal = store.getResumablePersonalRegion();
      const resumeThemeName = resumablePersonal ? (catalog.themes[resumablePersonal.theme]?.name || resumablePersonal.theme) : '';
      const isConfirmingLeave = Boolean(ui.modalData?.confirmLeave);
      const selectedLeaveTheme = resumablePersonal?.theme || ui.modalData?.leaveTheme || Object.keys(catalog.themes)[0] || 'flowerbed';
      box.innerHTML = `
        <div class="space-y-3 text-xs max-h-[80vh] overflow-y-auto">
          <div class="flex items-center justify-between">
            <div>
              <span class="font-extrabold text-base text-[#1d4237]">${escapeHtml(garden.name)}</span>
              <span class="ml-1 text-[#786b5e]">(${garden.memberUids.length}/5 人・最高 ${peakMembers} 人・倍率 ×${mult})</span>
            </div>
            <button id="modal-close" class="text-[#786b5e] font-semibold px-2 py-1">關閉</button>
          </div>

          ${isSoloGroup ? `
            <div class="p-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900">
              目前團內僅 1 人：僅開放寫隨筆抽團體種子存入背包，待第 2 位成員加入後即解鎖種植、購買裝飾與擴地功能！
            </div>
          ` : ''}

          <div class="p-2.5 rounded-2xl bg-[#f6f0e4] border border-[#e5dec9] flex items-center justify-between">
            <span>邀請碼：<strong class="text-sm tracking-wider text-[#1d4237]">${garden.inviteCode || 'GROUP6'}</strong></span>
            <span class="text-[#5c5046]">時區：${garden.timezone}</span>
          </div>

          <div class="space-y-1.5">
            <div class="flex items-center justify-between">
              <span class="font-bold text-[#382e26]">成員今日狀態（今日種子：${groupSeedsGiven}/${dailyCap}）</span>
              ${caps.supportsLocalDebug ? `<button id="btn-sim-teammate" class="px-2.5 py-1 rounded-xl bg-[#2b5e4e] text-[#fffdf8] font-semibold">模擬圈友寫一篇</button>` : ''}
            </div>
            ${rescuedNames.length > 0 ? `
              <div class="px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[#1d4237] text-[11px] font-semibold">
                昨日全團無隨筆，感謝 ${rescuedNames.join('、')} 補寫守護了團體小島！
              </div>
            ` : ''}
            ${garden.memberUids.map(mUid => {
              const m = garden.members[mUid] || { displayName: mUid, streakCount: 0 };
              const wroteToday = Boolean(todayWriters[mUid]);
              return `
                <div class="p-2.5 rounded-2xl bg-white border border-[#e5dec9] flex items-center justify-between">
                  <div>
                    <div class="font-bold text-[#1d4237]">${escapeHtml(m.displayName)} ${mUid === uid ? '(我)' : ''}</div>
                    <div class="text-[#786b5e]">連續寫作 ${m.streakCount || 0} 天</div>
                  </div>
                  <span class="px-2.5 py-1 rounded-full font-bold ${wroteToday ? 'bg-[#2b5e4e]/15 text-[#1d4237]' : 'bg-[#f6f0e4] text-[#786b5e]'}">
                    ${wroteToday ? '今日已貢獻 +1天' : '尚未寫作'}
                  </span>
                </div>`;
            }).join('')}
          </div>

          <div class="p-3 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
            <div class="font-bold text-amber-900">下個月主題區域投票（每月最後 3 天開放）</div>
            ${garden.themeVote ? `
              <div class="grid grid-cols-3 gap-1.5">
                ${Object.keys(catalog.themes).map(th => {
                  const myVote = garden.themeVote.votes[uid] === th;
                  const cnt = Object.values(garden.themeVote.votes).filter(v => v === th).length;
                  return `<button data-vote-theme="${th}" class="py-2 px-1 rounded-xl border ${myVote ? 'bg-[#df8a2b] text-white border-[#c87119]' : 'bg-white text-[#382e26] border-amber-300'} font-semibold">
                    ${catalog.themes[th].name} (${cnt}票)
                  </button>`;
                }).join('')}
              </div>
            ` : `<div class="text-amber-800">${caps.supportsMonthJump ? '目前非每月最後 3 天（可在「設定 → 時間測試」跳至月底體驗投票）' : '目前非每月最後 3 天（將於每月最後 3 天開放投票）'}</div>`}
          </div>

          <div class="pt-2 border-t border-[#e5dec9] space-y-2">
            <div class="text-[#786b5e]" style="text-wrap:pretty">退出團體時，會在相簿保留共用區域唯讀快照並<strong class="text-rose-700">銷毀未種下的本團團體種子與背包中未擺回的本團植物</strong>，並${resumablePersonal ? `切回本月原本的「${escapeHtml(resumeThemeName)}」個人島（保留原尺寸 ${resumablePersonal.size}×${resumablePersonal.size} 與植物）` : '建立本月新個人區域'}（今日內不可再自建新團）：</div>
            ${isConfirmingLeave ? `
              <div class="p-3 rounded-2xl bg-rose-50 border border-rose-200 space-y-2 text-rose-900">
                <div class="font-bold">確定要退出「${escapeHtml(garden.name)}」並${resumablePersonal ? `切回原本的「${escapeHtml(resumeThemeName)}」個人島` : `建立「${escapeHtml(catalog.themes[selectedLeaveTheme]?.name || selectedLeaveTheme)}」個人區`}嗎？</div>
                <div class="text-rose-700">退團將立即銷毀 <strong>${groupSeedCount} 顆本團種子</strong> 與 <strong>${groupBackpackPlantsCount} 株背包中尚未擺回的本團植物</strong>（無法復原）。</div>
                <div class="flex gap-2 justify-end pt-1">
                  <button type="button" id="btn-leave-cancel" class="px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-[#5c5046] font-semibold">再想想</button>
                  <button type="button" id="btn-leave-confirm" class="px-3.5 py-1.5 rounded-xl bg-rose-700 text-white font-bold">確認退出</button>
                </div>
              </div>
            ` : `
              <div class="flex gap-2 items-center">
                ${resumablePersonal
                  ? `<div class="flex-1 rounded-xl border border-[#e5dec9] bg-[#f6f0e4]/70 px-3 py-2 text-[#1d4237] font-semibold">切回原個人島：${escapeHtml(resumeThemeName)}（${resumablePersonal.size}×${resumablePersonal.size}）</div>`
                  : `<select id="sel-leave-theme" class="flex-1 rounded-xl border border-[#e5dec9] bg-white p-2">
                      ${Object.values(catalog.themes).map(t => `<option value="${t.id}" ${t.id === selectedLeaveTheme ? 'selected' : ''}>新個人區：${t.name}</option>`).join('')}
                    </select>`}
                <button id="btn-leave-group" class="px-3.5 py-2 rounded-xl bg-rose-100 text-rose-800 font-bold whitespace-nowrap shrink-0">退出團體</button>
              </div>
            `}
          </div>
        </div>`;

      const simBtn = document.getElementById('btn-sim-teammate');
      if (simBtn) {
        simBtn.onclick = () => {
          try {
            store.simulateTeammateWrite();
            showToast('圈友「小沐」完成了一篇隨筆！成長中植物 +1 天');
            renderApp();
          } catch (err) { showToast(err.message); }
        };
      }
      box.querySelectorAll('[data-vote-theme]').forEach(b => {
        b.onclick = () => {
          runLockedAction(b, '投票中...', async () => {
            await store.castGroupThemeVote(b.dataset.voteTheme);
            showToast('已更新你的主題投票！');
            renderApp();
          });
        };
      });
      const leaveBtn = document.getElementById('btn-leave-group');
      if (leaveBtn) {
        leaveBtn.onclick = () => {
          const newTh = document.getElementById('sel-leave-theme')?.value || selectedLeaveTheme;
          ui.modalData = { ...(ui.modalData || {}), confirmLeave: true, leaveTheme: newTh };
          renderModal();
        };
      }
      const leaveCancelBtn = document.getElementById('btn-leave-cancel');
      if (leaveCancelBtn) {
        leaveCancelBtn.onclick = () => {
          ui.modalData = { ...(ui.modalData || {}), confirmLeave: false };
          renderModal();
        };
      }
      const leaveConfirmBtn = document.getElementById('btn-leave-confirm');
      if (leaveConfirmBtn) {
        leaveConfirmBtn.onclick = () => {
          runLockedAction(leaveConfirmBtn, '退出中...', async () => {
            const leaveOut = await store.leaveGroupGarden(selectedLeaveTheme);
            resetViewingRegion();
            syncMonthTransition();
            ui.activeModal = null;
            ui.modalData = null;
            showToast(leaveOut?.resumed ? '已保存團體快照至相簿，並切回原本的個人花園' : '已保存團體快照至相簿，並切換回新個人花園');
            renderApp();
          });
        };
      }
    }
    return;
  }

  // 11b. 開團／入團後的團體迎新差異說明
  if (ui.activeModal === 'group_welcome') {
    const inviteCode = ui.modalData?.inviteCode || garden?.inviteCode || '';
    const showInvite = Boolean(ui.modalData?.isCreator && inviteCode);
    const diffCards = [
      [
        '1. 成長點、擴地需求與人數門檻',
        '團體島由 6×6 起跳（個人島 5×5），需滿 2 人才開放種植、佈置與擴地（僅 1 人時可先寫隨筆存種子）。植物成長需求與擴地所需能量都會隨團員人數上升；植物改以「成長點」計算，團員每人有寫作各 +1 點（種下後需求點數即固定，不隨退團重算）。全團只要任 1 人有寫作，團體植物就不會枯萎，比個人島更不容易斷簽枯死。'
      ],
      [
        '2. 每日種子名額與專屬種子袋',
        '全團共用每日種子名額（人數越多上限越高，最多 5 顆），抽得種子存於本團限定種子袋。原本的個人種子會妥善保留不動；但退團時，本團尚未種下的種子與背包中未擺回的本團植物將會清空。'
      ],
      [
        '3. 隨筆隱私與原本的個人島',
        '團體寫作預設公開給團員閱讀；若勾選「私密隨筆」則僅自己可見，仍照常領種子並貢獻 +1 成長點。原本的個人島會自動封存至相簿，裡頭尚未長成的個人植物仍會隨你每日寫作繼續長大。'
      ],
      [
        '4. 換月投票與退團快照',
        '個人島跨月自選主題；團體島改於每月最後 3 天由團員共同投票決定下月主題。退團時會把當下團體島凍結成唯讀快照留存於個人相簿（且退團當日內不可再自建新團）。'
      ]
    ];

    box.innerHTML = `
      <div class="space-y-3 text-xs max-h-[80vh] overflow-y-auto">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="font-extrabold text-base text-[#1d4237] flex items-center gap-1.5">${icon('users', 'w-4 h-4 shrink-0')}<span class="truncate">歡迎來到「${escapeHtml(garden?.name || '團體共用花園')}」</span></div>
            <div class="text-[11px] text-[#786b5e] mt-0.5">團體島與個人島的 4 個主要差異</div>
          </div>
          <button id="modal-close" class="text-[#786b5e] font-semibold px-2 py-1 shrink-0 whitespace-nowrap">關閉</button>
        </div>

        ${showInvite ? `
          <div class="p-2.5 rounded-2xl bg-[#f6f0e4] border border-[#e5dec9] flex items-center justify-between gap-2">
            <span>邀請碼：<strong class="text-sm tracking-wider text-[#1d4237]">${escapeHtml(inviteCode)}</strong></span>
            <span class="text-[11px] text-[#5c5046] truncate">傳給朋友即可一起經營</span>
          </div>
        ` : ''}

        <div class="space-y-2">
          ${diffCards.map(([title, desc]) => `
            <div class="p-3 rounded-2xl bg-white border border-[#e5dec9] space-y-1">
              <div class="font-bold text-[#1d4237]">${title}</div>
              <p class="text-[#5c5046] leading-relaxed">${desc}</p>
            </div>
          `).join('')}
        </div>

        <div class="flex gap-2 pt-1">
          <button type="button" id="btn-group-welcome-info" class="flex-1 py-2.5 px-3 rounded-xl bg-[#f6f0e4] text-[#382e26] font-semibold border border-[#e5dec9] whitespace-nowrap">查看團體資訊</button>
          <button type="button" id="btn-group-welcome-enter" class="flex-1 py-2.5 px-3 rounded-xl bg-[#2b5e4e] text-[#fffdf8] font-bold whitespace-nowrap">直接進入島嶼</button>
        </div>
      </div>`;

    document.getElementById('btn-group-welcome-info').onclick = () => {
      ui.activeModal = 'group';
      ui.modalData = null;
      renderModal();
    };
    document.getElementById('btn-group-welcome-enter').onclick = () => {
      ui.activeModal = null;
      ui.modalData = null;
      renderModal();
    };
    return;
  }

  // 12. 強制換月選主題彈窗
  if (ui.activeModal === 'theme_picker') {
    const { month } = ui.modalData;
    box.innerHTML = `
      <div class="space-y-3 text-xs">
        <div class="font-extrabold text-base text-[#1d4237]">迎接新月份 (${month})：請選擇本月花園主題</div>
        <p class="text-[#5c5046]">上個月的區域已封存至相簿（可透過花園島左右箭頭隨時翻閱）。主題決定本月的種子池：</p>
        <div class="space-y-2">
          ${Object.values(catalog.themes).map(t => `
            <button data-pick-month-theme="${t.id}" class="w-full p-3 rounded-2xl bg-white border border-[#e5dec9] hover:border-[#2b5e4e] flex items-center gap-3 text-left transition">
              <img src="./assets/islands/${t.id}_5x5.webp?v=${ASSET_VER}" class="w-14 h-14 object-contain shrink-0"/>
              <div>
                <div class="font-bold text-sm text-[#1d4237]">${t.name}</div>
                <div class="text-[#786b5e] mt-0.5">${t.desc}</div>
              </div>
            </button>
          `).join('')}
        </div>
      </div>`;
    box.querySelectorAll('[data-pick-month-theme]').forEach(b => {
      b.onclick = () => {
        runLockedAction(b, '建立中...', async () => {
          await store.startNewMonthRegion(b.dataset.pickMonthTheme, month);
          resetViewingRegion();
          ui.activeModal = null;
          showToast(`已建立 ${month} 主題區域！`);
          renderApp();
        });
      };
    });
    return;
  }

  // 13. 設定面板（依 Store 能力宣告自動呈現本機測試工具或雲端帳號資訊，支援雙軌一鍵切換）
  if (ui.activeModal === 'settings') {
    const todayKey = store.currentDayKey(garden);
    const caps = store.getCapabilities();
    box.innerHTML = `
      <div class="space-y-3 text-xs max-h-[80vh] overflow-y-auto">
        <div class="flex items-center justify-between">
          <span class="font-extrabold text-base text-[#1d4237] flex items-center gap-1.5">${icon('settings', 'w-4 h-4')}<span>${caps.hasAccountAuth ? '個人與花園設定' : '設定 ＆ 管理者測試面板'}</span></span>
          <button id="modal-close" class="text-[#786b5e] font-semibold px-2 py-1">關閉</button>
        </div>

        <div class="p-3 rounded-2xl bg-[#f6f0e4] border border-[#e5dec9] space-y-2">
          <div class="font-bold text-[#1d4237]">個人資料與時區</div>
          <div class="flex gap-2">
            <input id="inp-user-name" type="text" value="${escapeHtml(user.displayName)}" class="flex-1 rounded-xl border border-[#e5dec9] bg-white p-2"/>
            <button id="btn-save-name" class="px-3.5 py-2 rounded-xl bg-[#2b5e4e] text-[#fffdf8] font-semibold">儲存名稱</button>
          </div>
          <div class="text-[#786b5e]">換日分界：凌晨 04:00 ・ 目前花園遊戲日：<strong class="whitespace-nowrap">${todayKey}</strong></div>
        </div>

        ${caps.supportsLocalDebug ? `
          <div class="p-3 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
            <div class="flex items-center justify-between">
              <div class="font-bold text-amber-900">管理者測試面板（時間推進與能量模擬）</div>
              <span class="text-[10px] px-2 py-0.5 rounded-full bg-amber-200 text-amber-800 font-semibold">本機測試</span>
            </div>
            <div class="grid grid-cols-2 gap-1.5">
              <button id="btn-sim-nextday" class="py-2 px-2 rounded-xl bg-[#df8a2b] text-white font-bold">+1 天（進入明天）</button>
              <button id="btn-sim-skip2" class="py-2 px-2 rounded-xl bg-rose-700 text-white font-bold">+2 天（測試斷簽枯萎）</button>
              <button id="btn-sim-month-end" class="py-2 px-2 rounded-xl bg-[#2b5e4e] text-white font-bold">跳至本月最後一天</button>
              <button id="btn-sim-add-energy" class="py-2 px-2 rounded-xl bg-[#382e26] text-white font-bold">+200 測試能量</button>
            </div>
          </div>

          <div class="pt-2 border-t border-[#e5dec9] flex justify-between items-center gap-2">
            <button id="btn-reset-all" class="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-800 font-semibold whitespace-nowrap">重置初始示範資料</button>
            <button id="btn-switch-mode" class="px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-800 font-semibold whitespace-nowrap">切換為雲端多人版</button>
          </div>
        ` : `
          <div class="pt-2 border-t border-[#e5dec9] flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span class="text-[#786b5e] truncate">目前登入 ID：<strong>${escapeHtml(user.uid)}</strong></span>
            <div class="flex gap-2 justify-end shrink-0">
              <button id="btn-switch-mode" class="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-800 font-bold whitespace-nowrap">切換為管理者測試版</button>
              <button id="btn-logout" class="px-3.5 py-1.5 rounded-xl bg-rose-100 text-rose-800 font-bold whitespace-nowrap">登出帳號</button>
            </div>
          </div>
        `}
      </div>`;

    const saveNameBtn = document.getElementById('btn-save-name');
    saveNameBtn.onclick = () => {
      const val = document.getElementById('inp-user-name').value.trim();
      if (!val) {
        showToast('顯示名稱不可為空白');
        return;
      }
      runLockedAction(saveNameBtn, '儲存中...', async () => {
        await store.updateDisplayName(val);
        showToast('已更新名稱');
        renderApp();
      });
    };

    const switchModeBtn = document.getElementById('btn-switch-mode');
    if (switchModeBtn) {
      switchModeBtn.onclick = () => {
        const targetMode = caps.isCloud ? 'local' : 'cloud';
        const u = new URL(window.location.href);
        u.searchParams.set('mode', targetMode);
        window.location.href = u.toString();
      };
    }

    if (caps.supportsLocalDebug) {
      document.getElementById('btn-sim-nextday').onclick = () => {
        const nextKey = store.advanceSimulationDays(1);
        showToast(`已進入下一天（${nextKey}）`);
        syncMonthTransition();
        renderApp();
      };
      document.getElementById('btn-sim-skip2').onclick = () => {
        const nextKey = store.advanceSimulationDays(2);
        showToast(`已快轉 2 天（${nextKey}）`);
        syncMonthTransition();
        renderApp();
      };
      document.getElementById('btn-sim-month-end').onclick = () => {
        const nextKey = store.advanceToMonthEnd();
        showToast(`已跳至本月最後一天（${nextKey}）`);
        syncMonthTransition();
        renderApp();
      };
      document.getElementById('btn-sim-add-energy').onclick = () => {
        store.grantDebugEnergy(200);
        showToast('已增加 200 測試能量');
        renderApp();
      };
      document.getElementById('btn-reset-all').onclick = () => {
        store.resetAllData();
        resetViewingRegion();
        ui.viewingEssayMonth = null;
        ui.essaysAnim = null;
        syncMonthTransition();
        showToast('已重置為初始示範狀態');
        goHome();
      };
    } else {
      const logoutBtn = document.getElementById('btn-logout');
      logoutBtn.onclick = () => {
        runLockedAction(logoutBtn, '登出中...', async () => {
          await store.logout();
          resetViewingRegion();
          ui.viewingEssayMonth = null;
          ui.activeModal = 'auth';
          showToast('已登出帳號');
          renderApp();
        });
      };
    }
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ============================================================================
// 5. 啟動初始化
// ============================================================================
function resolveIntroMeta(activeStore, cat) {
  const fallbackMonth = activeStore.currentDayKey().slice(0, 7);
  if (!activeStore.isAuthenticated()) {
    const fbName = cat.themes?.flowerbed?.name || '春櫻花圃';
    return {
      island: 'flowerbed',
      sky: 'morning',
      issueLabel: `${fallbackMonth.replace('-', '.')} ・ ${fbName}`
    };
  }
  const g = activeStore.currentGarden();
  const reg = g?.regions?.[g?.activeRegionId];
  const island = reg?.theme || 'flowerbed';
  const month = reg?.month || fallbackMonth;
  const themeName = cat.themes?.[island]?.name || '';
  const sky = activeStore.getActiveBgTheme() || 'morning';
  return {
    island,
    sky,
    issueLabel: themeName ? `${month.replace('-', '.')} ・ ${themeName}` : month.replace('-', '.')
  };
}

function waitIslandImageLoaded(theme, size) {
  if (typeof Image === 'undefined') return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = `./assets/islands/${theme}_${size}x${size}.webp?v=${ASSET_VER}`;
    if (img.complete) resolve();
  });
}

async function boot() {
  initStaticIcons();
  const introScreen = createIntroScreen({ overlayEl: document.getElementById('intro-overlay') });
  let pendingAuthAfterIntro = false;

  const [cfgRes, catRes, cloudCfg] = await Promise.all([
    fetch(`./config/game-config.json?v=${ASSET_VER}`),
    fetch(`./config/catalog.json?v=${ASSET_VER}`),
    fetch(`./config/cloud-config.json?v=${ASSET_VER}`).then(r => (r.ok ? r.json() : { mode: 'local' })).catch(() => ({ mode: 'local' }))
  ]);
  config = await cfgRes.json();
  catalog = await catRes.json();
  initCatalogLookups(catalog);

  const openAuthWhenReady = () => {
    if (introScreen.isActive()) {
      pendingAuthAfterIntro = true;
      return;
    }
    ui.activeModal = 'auth';
    renderApp();
  };

  store = createGardenStore(config, catalog, {
    cloudConfig: cloudCfg,
    onAuthInvalid: () => {
      openAuthWhenReady();
      showToast('登入憑證已失效，請重新輸入帳號密碼');
    }
  });

  window.__introScreen = introScreen;
  introScreen.start({
    ...resolveIntroMeta(store, catalog),
    onComplete: () => {
      if (pendingAuthAfterIntro || !store.isAuthenticated()) {
        pendingAuthAfterIntro = false;
        ui.activeModal = 'auth';
        renderModal();
      }
    }
  });

  islandStage = createIslandStage({
    config,
    catalog,
    getSpeciesMeta: (id) => store.getSpecies(id),
    getDecorMeta: (id) => store.getDecorItem(id),
    assetVer: ASSET_VER,
    getScreen: () => ui.screen,
    isPlacingMode: () => Boolean(ui.placingMode),
    onCellClick: handleGardenCellClick
  });
  islandStage.bind();

  const enterFullGarden = () => {
    clearEssaysTransition();
    islandStage.resetView();
    ui.screen = 'garden';
    renderApp();
  };
  document.getElementById('home-garden-card').onclick = (e) => {
    if (e.target.closest('[data-island-retry]')) {
      islandStage.retryVisibleIsland();
      return;
    }
    enterFullGarden();
  };
  document.getElementById('btn-enter-fullscreen-garden').onclick = enterFullGarden;

  // 防止花園頁雙指手勢觸發瀏覽器整頁放大（連同上下操作列），確保只有花園舞台區域縮放
  const gardenScreen = document.getElementById('screen-garden');
  const preventNativeMultiTouchZoom = (e) => {
    if (e.touches && e.touches.length > 1) e.preventDefault();
  };
  gardenScreen.addEventListener('touchstart', preventNativeMultiTouchZoom, { passive: false });
  gardenScreen.addEventListener('touchmove', preventNativeMultiTouchZoom, { passive: false });
  const preventSafariGesture = (e) => {
    if (ui.screen === 'garden') e.preventDefault();
  };
  document.addEventListener('gesturestart', preventSafariGesture, { passive: false });
  document.addEventListener('gesturechange', preventSafariGesture, { passive: false });

  window.addEventListener('resize', () => {
    islandStage.alignActiveViewBox();
    updateEssayCardLineClamps();
  });

  const updateTailPullFeedback = (rowEl, pullPx) => {
    const tail = rowEl?.querySelector('[data-all-essays-tail]');
    if (!tail) return;
    const ready = pullPx >= TAIL_PULL_THRESHOLD_PX;
    const t = pullPx > 0 ? Math.min(1, pullPx / TAIL_PULL_THRESHOLD_PX) : 0;
    const shift = pullPx > 0 ? Math.min(28, pullPx * 0.35) : 0;
    tail.classList.toggle('is-pulling', t > 0.01);
    tail.style.transition = pullPx > 0 ? 'none' : 'transform 180ms ease';
    tail.style.transform = shift ? `translateX(-${shift.toFixed(1)}px)` : '';
    const card = tail.querySelector('[data-tail-card]');
    const s1 = tail.querySelector('[data-tail-s1]');
    const s2 = tail.querySelector('[data-tail-s2]');
    if (card && s1 && s2) {
      if (t <= 0.001) {
        card.style.transform = '';
        s1.style.transform = '';
        s2.style.transform = '';
      } else {
        card.style.transform = `translateX(${(-16 * t).toFixed(1)}px) rotate(${(-6.2 * t).toFixed(2)}deg)`;
        s1.style.transform = `translateX(${(2 - 10 * t).toFixed(1)}px) translateY(${(-0.5 - 0.5 * t).toFixed(1)}px) rotate(${(2.2 - 4.4 * t).toFixed(2)}deg)`;
        s2.style.transform = `translateX(${(1 - 5 * t).toFixed(1)}px) translateY(${(-1 - 0.5 * t).toFixed(1)}px) rotate(${(4.5 - 3.2 * t).toFixed(2)}deg)`;
      }
    }
    const arrow = tail.querySelector('[data-tail-arrow]');
    const label = tail.querySelector('[data-tail-label]');
    if (arrow) {
      arrow.classList.toggle('bg-[#2b5e4e]', ready);
      arrow.classList.toggle('text-[#fffdf8]', ready);
      arrow.classList.toggle('bg-[#2b5e4e]/12', !ready);
      arrow.classList.toggle('text-[#2b5e4e]', !ready);
    }
    if (label) {
      label.innerHTML = ready ? '放開即可<br/>查看全部' : '向左滑動<br/>查看全部';
    }
  };

  const bindEssayRowDrag = (rootEl, { enableTailPull = false } = {}) => {
    if (!rootEl) return;
    let drag = null;
    let resetTimer = null;

    rootEl.addEventListener('selectstart', (e) => {
      if (e.target.closest('.essay-scroll-row')) e.preventDefault();
    });
    rootEl.addEventListener('dragstart', (e) => {
      if (e.target.closest('.essay-scroll-row')) e.preventDefault();
    });

    rootEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      if (e.target.closest('[data-react-btn]') || e.target.closest('[data-empty-write]')) return;
      const rowEl = e.target.closest('.essay-scroll-row');
      if (!rowEl) return;
      e.preventDefault();
      clearTimeout(resetTimer);
      ui.carouselDidDrag = false;
      drag = {
        rowEl,
        pointerId: e.pointerId,
        startX: e.clientX,
        startScrollLeft: rowEl.scrollLeft,
        dragged: false,
        overscroll: 0
      };
    });

    window.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      const dx = e.clientX - drag.startX;
      if (!drag.dragged && Math.abs(dx) > 5) {
        drag.dragged = true;
        ui.carouselDidDrag = true;
        drag.rowEl.classList.add('is-dragging');
      }
      if (drag.dragged) {
        const maxScroll = Math.max(0, drag.rowEl.scrollWidth - drag.rowEl.clientWidth);
        const targetScroll = drag.startScrollLeft - dx;
        drag.rowEl.scrollLeft = Math.max(0, Math.min(maxScroll, targetScroll));
        if (enableTailPull && drag.rowEl.querySelector('[data-all-essays-tail]')) {
          drag.overscroll = Math.max(0, targetScroll - maxScroll);
          updateTailPullFeedback(drag.rowEl, drag.overscroll);
        }
      }
    });

    const endDrag = (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      const { rowEl, dragged: wasDragged, overscroll } = drag;
      drag = null;
      rowEl.classList.remove('is-dragging');
      if (enableTailPull) updateTailPullFeedback(rowEl, 0);
      if (wasDragged) {
        resetTimer = setTimeout(() => { ui.carouselDidDrag = false; }, 50);
      }
      if (enableTailPull && e.type === 'pointerup' && overscroll >= TAIL_PULL_THRESHOLD_PX) {
        openAllEssaysScreen();
      }
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);

    if (enableTailPull) {
      let touchPull = null;
      rootEl.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1 || e.target.closest('[data-react-btn]')) return;
        touchPull = {
          startX: e.touches[0].clientX,
          startY: e.touches[0].clientY,
          edgeX: null,
          overscroll: 0
        };
      }, { passive: true });
      rootEl.addEventListener('touchmove', (e) => {
        if (!touchPull || e.touches.length !== 1 || !rootEl.querySelector('[data-all-essays-tail]')) return;
        const clientX = e.touches[0].clientX;
        const dx = touchPull.startX - clientX;
        const dy = Math.abs(touchPull.startY - e.touches[0].clientY);
        const maxScroll = Math.max(0, rootEl.scrollWidth - rootEl.clientWidth);
        if (rootEl.scrollLeft < maxScroll - 2) {
          touchPull.edgeX = null;
          if (touchPull.overscroll > 0) {
            touchPull.overscroll = 0;
            updateTailPullFeedback(rootEl, 0);
          }
          return;
        }
        if (Math.abs(dx) > dy || touchPull.overscroll > 0) {
          if (touchPull.edgeX === null) touchPull.edgeX = clientX;
          touchPull.overscroll = Math.max(0, touchPull.edgeX - clientX);
          updateTailPullFeedback(rootEl, touchPull.overscroll);
        }
      }, { passive: true });
      const endTouch = (e) => {
        if (!touchPull) return;
        const pulled = touchPull.overscroll;
        touchPull = null;
        updateTailPullFeedback(rootEl, 0);
        if (e.type === 'touchend' && pulled >= TAIL_PULL_THRESHOLD_PX) {
          openAllEssaysScreen();
        }
      };
      rootEl.addEventListener('touchend', endTouch);
      rootEl.addEventListener('touchcancel', endTouch);
    }
  };
  bindEssayRowDrag(document.getElementById('essay-carousel'), { enableTailPull: true });
  bindEssayRowDrag(document.getElementById('essays-day-list'), { enableTailPull: false });

  const closeDismissibleModal = () => {
    if (reactionTray?.isOpen()) {
      reactionTray.close();
      return;
    }
    if (ui.activeModal && ui.activeModal !== 'theme_picker' && ui.activeModal !== 'auth') {
      ui.activeModal = null;
      renderModal();
    }
  };
  document.getElementById('modal-overlay').onclick = (e) => {
    if (e.target === e.currentTarget) closeDismissibleModal();
  };
  document.getElementById('modal-box').addEventListener('click', (ev) => {
    if (!ev.target.closest('#modal-close')) return;
    ui.activeModal = null;
    ui.modalData = null;
    renderModal();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDismissibleModal();
  });

  const appContainer = document.getElementById('app-container');
  reactionTray = createReactionTray({
    rootEl: appContainer,
    trayEl: document.getElementById('reaction-tray'),
    reactions: catalog.reactions,
    getCurrentUserId: () => store.getCurrentUserId(),
    resolveEssayById,
    onSetReaction: (essay, reactionId, uid) =>
      store.setEssayReaction(essay.id, reactionId, uid, essay.dayKey, essay.authorUid),
    onError: showToast,
    renderIcon: icon
  });
  reactionTray.bind();

  const openEssayCard = (essayId) => {
    const essay = resolveEssayById(essayId);
    if (!essay) return;
    ui.activeModal = 'read_essay';
    ui.modalData = essay;
    renderModal();
  };
  appContainer.addEventListener('click', (e) => {
    if (e.target.closest('[data-react-btn]') || e.target.closest('[data-reaction-opt]')) return;
    const cardEl = e.target.closest('.essay-card[data-essay-id]');
    if (cardEl && !ui.carouselDidDrag) openEssayCard(cardEl.dataset.essayId);
  });
  appContainer.addEventListener('keydown', (e) => {
    if (!e.target.matches('.essay-card[data-essay-id]')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openEssayCard(e.target.dataset.essayId);
    }
  });

  document.getElementById('btn-back-home').onclick = goHome;
  document.getElementById('btn-essays-back-home').onclick = goHome;

  document.getElementById('btn-cancel-placing').onclick = () => {
    ui.placingMode = null;
    renderApp();
  };

  document.querySelectorAll('[data-open-modal]').forEach(btn => {
    btn.onclick = () => {
      if (!store.isAuthenticated()) {
        ui.activeModal = 'auth';
        renderModal();
        return;
      }
      ui.activeModal = btn.dataset.openModal;
      renderModal();
    };
  });

  // 初始化動態天候與背景深模組（綁定 Store 狀態訂閱接縫）
  bgManager.init({
    stageId: 'app-container',
    backLayerId: 'dynamic-bg-layer',
    foreLayerId: 'dynamic-fg-layer',
    store,
    assetVer: ASSET_VER
  });

  window.__store = store;
  window.__bgManager = bgManager;
  window.__renderApp = renderApp;

  const caps = store.getCapabilities();
  // 首屏立即渲染（若有 localStorage 快取則 < 300ms 秒開首繪，無須等待 GAS 回應）
  if (!caps.hasAccountAuth) syncMonthTransition();
  renderApp();

  const markIntroReady = async () => {
    const g = store.isAuthenticated() ? store.currentGarden() : null;
    const reg = g?.regions?.[g?.activeRegionId];
    const theme = reg?.theme || 'flowerbed';
    const size = reg?.size || config.regionSize?.personal || 5;
    await waitIslandImageLoaded(theme, size);
    introScreen.setReady();
  };

  // 背景同步最新狀態（雲端有快取走 Stale-While-Revalidate 秒開；無快取則等資料載完再撥雲）
  if (store.isAuthenticated()) {
    const syncPromise = store.initSession()
      .then((session) => {
        if (session?.synced) refreshAfterBackgroundSync();
      })
      .catch((err) => {
        if (err?.code === 'AUTH_INVALID') {
          openAuthWhenReady();
        } else {
          showToast(err?.message || '目前為離線模式，顯示本機快取資料');
        }
      });

    if (store.hasLocalData()) {
      markIntroReady();
    } else {
      syncPromise.finally(() => markIntroReady());
    }
  } else {
    markIntroReady();
  }
}

if (document.getElementById('app-container')) {
  boot();
}
