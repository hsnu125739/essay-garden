// 隨筆花園（Essay Garden）：Google Apps Script 權威後端（V8 + Sheets API v4）
// 對齊 docs/architecture.md（28 個 Action、標準錯誤碼）

const SPREADSHEET_ID = '1UBt7fuHru0fJv1QLStpvaIr2YxIg2vO9sM8yrd-cTAE';
const BACKUP_FOLDER_NAME = '隨筆花園-自動備份';
const MAX_ESSAY_CELL_CHARS = 49000;
const PASSWORD_ROUNDS = 400;

// <SYNC:GAME_CONFIG:START>
const GAME_CONFIG = {
  dayBoundaryHour: 4,
  minWords: 10,
  dailySeedCap: 3,
  seedBagCap: 30,
  homeEssayLimit: 10,
  rarityFormula: { cap: 130, offset: 20 },
  pityThreshold: 10,
  decomposeEnergy: { common: 2, rare: 5, epic: 10, legendary: 20 },
  dailyBaseEnergy: 10,
  streakMultipliers: [[1, 1], [7, 1.5], [30, 2]],
  overflowWordsPerEnergy: 10,
  maxOverflowEnergyPerEssay: 10,
  milestones: [7, 30, 100, 365],
  clearWitheredCost: 5,
  makeUpCost: 30,
  regionSize: { personal: 5, group: 6 },
  personalExpansionCosts: [60, 140, 220, 330],
  groupExpansionCosts: { '1': [100, 200, 300], '2': [200, 400, 550], '3': [300, 550, 800], '4': [400, 750, 1050], '5': [500, 900, 1300] },
  groupGrowthMultiplier: { '1': 1, '2': 1.5, '3': 2, '4': 2.5, '5': 3 },
  maxGroupMembers: 5,
  forbiddenCells: { flowerbed: { '9': [[1, 2], [1, 3], [2, 2], [2, 3]] }, forest: { '5': [[4, 4]], '6': [[5, 5]], '7': [[6, 6]], '8': [[7, 7]], '9': [[8, 8], [0, 5]] }, oasis: { '7': [[6, 0]], '8': [[7, 0], [4, 2], [4, 3], [5, 3]], '9': [[8, 0], [4, 2], [4, 3], [5, 3], [4, 5], [5, 5]] } }
};
// <SYNC:GAME_CONFIG:END>

// <SYNC:CATALOG:START>
const CATALOG = {
  themes: {
    flowerbed: { id: 'flowerbed', name: '春櫻花圃' },
    forest: { id: 'forest', name: '迷霧森林' },
    oasis: { id: 'oasis', name: '沙漠綠洲' }
  },
  species: [
    ['fb_c1', '紫薰衣草', 'flowerbed', 'common', 1],
    ['fb_c2', '白雛菊叢', 'flowerbed', 'common', 1],
    ['fb_c3', '暖陽向日葵', 'flowerbed', 'common', 2],
    ['fb_c4', '粉鬱金香', 'flowerbed', 'common', 2],
    ['fb_c5', '藍風信子', 'flowerbed', 'common', 2],
    ['fb_r1', '緋紅玫瑰叢', 'flowerbed', 'rare', 2],
    ['fb_r2', '晨露繡球花', 'flowerbed', 'rare', 3],
    ['fb_r3', '香檳山茶花', 'flowerbed', 'rare', 3],
    ['fb_r4', '紫藤花架', 'flowerbed', 'rare', 3],
    ['fb_e1', '黃金桂花樹', 'flowerbed', 'epic', 3],
    ['fb_e2', '霓虹藍花楹', 'flowerbed', 'epic', 4],
    ['fb_l1', '千本櫻神木', 'flowerbed', 'legendary', 5],
    ['fo_c1', '翠玉蕨叢', 'forest', 'common', 1],
    ['fo_c2', '紅傘小蘑菇', 'forest', 'common', 1],
    ['fo_c3', '青苔橡木苗', 'forest', 'common', 2],
    ['fo_c4', '白樺幼樹', 'forest', 'common', 2],
    ['fo_c5', '森之鈴蘭', 'forest', 'common', 2],
    ['fo_r1', '星光螢菇', 'forest', 'rare', 2],
    ['fo_r2', '秋霞紅楓樹', 'forest', 'rare', 3],
    ['fo_r3', '金扇銀杏樹', 'forest', 'rare', 3],
    ['fo_r4', '幽谷翠竹', 'forest', 'rare', 3],
    ['fo_e1', '蒼翠盆景古松', 'forest', 'epic', 3],
    ['fo_e2', '幻紫靈芝叢', 'forest', 'epic', 4],
    ['fo_l1', '螢火世界樹', 'forest', 'legendary', 5],
    ['oa_c1', '玉露多肉', 'oasis', 'common', 1],
    ['oa_c2', '沙漠蘆薈', 'oasis', 'common', 1],
    ['oa_c3', '團扇仙人掌', 'oasis', 'common', 2],
    ['oa_c4', '石蓮花座', 'oasis', 'common', 2],
    ['oa_c5', '沙洲蘆葦叢', 'oasis', 'common', 2],
    ['oa_r1', '金冠仙人掌', 'oasis', 'rare', 2],
    ['oa_r2', '沙漠玫瑰木', 'oasis', 'rare', 3],
    ['oa_r3', '綠洲睡蓮', 'oasis', 'rare', 3],
    ['oa_r4', '龍血小樹', 'oasis', 'rare', 3],
    ['oa_e1', '綠洲椰棗樹', 'oasis', 'epic', 3],
    ['oa_e2', '猴麵包巨木', 'oasis', 'epic', 4],
    ['oa_l1', '海市蜃樓神木', 'oasis', 'legendary', 5],
    ['cm_c1', '幸運四葉草', 'common', 'common', 1],
    ['cm_c2', '甜美草莓叢', 'common', 'common', 2],
    ['cm_r1', '陽光小柑橘', 'common', 'rare', 2],
    ['cm_r2', '藍莓果樹叢', 'common', 'rare', 3],
    ['cm_e1', '月光銀樺樹', 'common', 'epic', 4],
    ['cm_l1', '彩虹祈願樹', 'common', 'legendary', 5],
    ['lim_7', '七日初心盆栽', 'limited', 'legendary', 1, 7],
    ['lim_30', '滿月桂冠神木', 'limited', 'legendary', 1, 30],
    ['lim_100', '百日星河櫻', 'limited', 'legendary', 1, 100],
    ['lim_365', '永恆時光古松', 'limited', 'legendary', 1, 365]
  ].map(function (r) {
    var obj = { id: r[0], name: r[1], theme: r[2], rarity: r[3], requiredDays: r[4] };
    if (r[5] !== undefined) obj.milestone = r[5];
    return obj;
  }),
  decor: [
    { id: 'dec_bench', name: '暖木小長椅', theme: 'common', minSize: 5, cost: 50 },
    { id: 'dec_mailbox', name: '紅頂小信箱', theme: 'common', minSize: 5, cost: 50 },
    { id: 'dec_campfire', name: '暖光營火堆', theme: 'common', minSize: 5, cost: 50 },
    { id: 'dec_telescope', name: '星象黃銅鏡', theme: 'common', minSize: 5, cost: 50 },
    { id: 'dec_star_lamp', name: '星月鍛鐵立燈', theme: 'common', minSize: 5, cost: 50 },
    { id: 'dec_tea_table', name: '原木隨筆小茶桌', theme: 'common', minSize: 5, cost: 50 },
    { id: 'dec_birdbath', name: '雕花鳥浴盆', theme: 'flowerbed', minSize: 5, cost: 50 },
    { id: 'dec_cart', name: '花語手推車', theme: 'flowerbed', minSize: 5, cost: 50 },
    { id: 'dec_pond', name: '竹筧流泉缽', theme: 'flowerbed', minSize: 5, cost: 50 },
    { id: 'dec_swing', name: '原木花鞦韆', theme: 'flowerbed', minSize: 5, cost: 50 },
    { id: 'dec_arch', name: '繁花拱門架', theme: 'flowerbed', minSize: 6, cost: 80 },
    { id: 'dec_windmill', name: '荷蘭小風車', theme: 'flowerbed', minSize: 7, cost: 100 },
    { id: 'dec_fountain', name: '石雕小噴泉', theme: 'flowerbed', minSize: 8, cost: 120 },
    { id: 'dec_gazebo', name: '木造小涼亭', theme: 'flowerbed', minSize: 9, cost: 150 },
    { id: 'dec_lantern', name: '青苔石燈籠', theme: 'forest', minSize: 5, cost: 50 },
    { id: 'dec_rock', name: '山水景觀石', theme: 'forest', minSize: 5, cost: 50 },
    { id: 'dec_signpost', name: '木質路標牌', theme: 'forest', minSize: 5, cost: 50 },
    { id: 'dec_well', name: '青苔古石井', theme: 'forest', minSize: 5, cost: 50 },
    { id: 'dec_bridge', name: '弧形小木橋', theme: 'forest', minSize: 6, cost: 80 },
    { id: 'dec_booknook', name: '林間書報亭', theme: 'forest', minSize: 7, cost: 100 },
    { id: 'dec_torii', name: '朱紅小鳥居', theme: 'forest', minSize: 8, cost: 120 },
    { id: 'dec_mushroomhouse', name: '童話蘑菇屋', theme: 'forest', minSize: 9, cost: 150 },
    { id: 'dec_amphora', name: '彩繪陶水壺群', theme: 'oasis', minSize: 5, cost: 50 },
    { id: 'dec_tea_rug', name: '織錦茗茶毯', theme: 'oasis', minSize: 5, cost: 50 },
    { id: 'dec_parasol', name: '流蘇遮陽傘座', theme: 'oasis', minSize: 5, cost: 50 },
    { id: 'dec_sundial', name: '古銅羅盤日晷台', theme: 'oasis', minSize: 5, cost: 50 },
    { id: 'dec_sand_arch', name: '赤陶砂岩拱門', theme: 'oasis', minSize: 6, cost: 80 },
    { id: 'dec_sand_fountain', name: '砂岩流泉柱', theme: 'oasis', minSize: 7, cost: 100 },
    { id: 'dec_tent', name: '星塵沙丘帳', theme: 'oasis', minSize: 8, cost: 120 },
    { id: 'dec_oasis_shrine', name: '砂岩庇蔭水龕', theme: 'oasis', minSize: 9, cost: 150 }
  ],
  bgThemes: [
    { id: 'morning', name: '晴空白雲', cost: 0 },
    { id: 'sunset', name: '黃昏暮霞', cost: 50 },
    { id: 'night', name: '靜謐星河', cost: 60 },
    { id: 'rain', name: '雨後彩虹', cost: 80 },
    { id: 'bubbles', name: '夢幻泡泡', cost: 80 },
    { id: 'snow', name: '北地雪景', cost: 80 }
  ],
  cardStyles: [
    { id: 'card1', name: '雛菊霧藍' },
    { id: 'card2', name: '晴空雲朵' },
    { id: 'card3', name: '暖棕咖啡' },
    { id: 'card4', name: '抹茶格紋' },
    { id: 'card5', name: '蜂蜜暖黃' },
    { id: 'card6', name: '櫻花愛心' },
    { id: 'card7', name: '星空彎月' }
  ],
  reactions: [
    { id: 'sparkle', label: '感動' },
    { id: 'sprout', label: '萌芽' },
    { id: 'hug', label: '抱抱' },
    { id: 'cheer', label: '加油' },
    { id: 'love', label: '喜歡' }
  ]
};
// <SYNC:CATALOG:END>

const SPECIES_MAP = Object.fromEntries(CATALOG.species.map(function (s) { return [s.id, s]; }));
const DECOR_MAP = Object.fromEntries(CATALOG.decor.map(function (d) { return [d.id, d]; }));
const BG_THEME_MAP = Object.fromEntries(CATALOG.bgThemes.map(function (b) { return [b.id, b]; }));

const VALID_THEMES = Object.fromEntries(Object.keys(CATALOG.themes).map(function (k) { return [k, true]; }));
const VALID_CARD_STYLES = Object.fromEntries(CATALOG.cardStyles.map(function (c) { return [c.id, true]; }));
const VALID_REACTIONS = Object.fromEntries(CATALOG.reactions.map(function (r) { return [r.id, true]; }));

const HEADERS = {
  users: [
    'uid', 'username', 'password_hash', 'session_hashes_json', 'display_name',
    'timezone', 'active_group_id', 'energy', 'pity', 'streak_count',
    'streak_last_day', 'streak_prev_count', 'streak_prev_last_day',
    'seeds_json', 'limited_seeds_json', 'milestones_json', 'dex_json',
    'makeup_days_json', 'created_at', 'updated_at',
    'unlocked_bg_themes_json', 'backpack_json', 'group_state_json'
  ],
  groups: [
    'group_id', 'name', 'owner_uid', 'status', 'invite_code',
    'member_uids_json', 'former_member_uids_json', 'timezone',
    'theme_vote_month', 'theme_votes_json', 'makeup_days_json',
    'created_at', 'updated_at', 'peak_member_count'
  ],
  gardens: [
    'garden_id', 'owner_type', 'owner_id', 'month', 'theme',
    'status', 'snapshot_name', 'size', 'expansions', 'items_json',
    'created_at', 'updated_at'
  ]
};

const USERNAME_RE = /^[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AFA-Za-z0-9_.-]{2,24}$/;
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

// ----------------------------------------------------------------------------
// 1. 可注入環境接縫（GAS 執行期自動繫結原生全域服務；Node 測試可替換）
// ----------------------------------------------------------------------------
function createDefaultEnv() {
  return {
    spreadsheetId: SPREADSHEET_ID,
    nowMs: function () { return Date.now(); },
    rng: function () { return Math.random(); },
    getUuid: function () { return Utilities.getUuid(); },
    sha256Bytes: function (input) {
      return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input, Utilities.Charset.UTF_8);
    },
    LockService: typeof LockService !== 'undefined' ? LockService : null,
    CacheService: typeof CacheService !== 'undefined' ? CacheService : null,
    SpreadsheetApp: typeof SpreadsheetApp !== 'undefined' ? SpreadsheetApp : null,
    Sheets: typeof Sheets !== 'undefined' ? Sheets : null,
    ContentService: typeof ContentService !== 'undefined' ? ContentService : null,
    DriveApp: typeof DriveApp !== 'undefined' ? DriveApp : null
  };
}

let ENV = createDefaultEnv();

function __setGasEnv(overrides) {
  ENV = Object.assign(createDefaultEnv(), overrides || {});
}

function appError(code, message) {
  var err = new Error(message);
  err.code = code;
  err.isAppError = true;
  return err;
}

// ----------------------------------------------------------------------------
// 2. 核心規則純函式（由 tools/sync_catalog.py 自 src/engine.js 單向同步）
// ----------------------------------------------------------------------------
// <SYNC:ENGINE:START>
// 隨筆花園：核心規則與惰性結算引擎（無外部依賴，瀏覽器與 Node 皆可直接 import）

// 1. 遊戲日計算（凌晨 dayBoundaryHour 點換日，回傳 YYYY-MM-DD）
function getGameDayKey(dateOrMs = Date.now(), timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone, boundaryHour = 4) {
  const d = new Date(typeof dateOrMs === 'number' ? dateOrMs : dateOrMs.getTime());
  const shifted = new Date(d.getTime() - boundaryHour * 3600 * 1000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(shifted);
  const y = parts.find(p => p.type === 'year').value;
  const m = parts.find(p => p.type === 'month').value;
  const day = parts.find(p => p.type === 'day').value;
  return `${y}-${m}-${day}`;
}

function addDays(dayKey, delta) {
  const [y, m, d] = dayKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function isLastDayOfMonth(dayKey) {
  const nextDay = addDays(dayKey, 1);
  return nextDay.slice(0, 7) !== dayKey.slice(0, 7);
}

// 團體主題投票視窗：每月最後 3 天開放（含最後一天）
function isThemeVoteWindowOpen(dayKey) {
  return addDays(dayKey, 3).slice(0, 7) !== dayKey.slice(0, 7);
}

// 2. 字數計算：不算空白與標點；CJK 字元 1 字算 1，英文／數字連續單字算 1
function countEssayWords(text) {
  if (!text) return 0;
  const cjkMatches = text.match(/[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]/g) || [];
  const nonCjk = text.replace(/[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]/g, ' ');
  const wordMatches = nonCjk.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || [];
  return cjkMatches.length + wordMatches.length;
}

// 3. 稀有度機率公式（以 rarityFormula.cap 正規化，確保於 offset + cap 平滑收斂且總和恆為 100%）
function getRarityProbabilities(wordCount, config) {
  const minW = config.minWords;
  if (wordCount < minW) return { common: 0, rare: 0, epic: 0, legendary: 0 };
  const cap = Math.max(1, config.rarityFormula.cap);
  const u = Math.min(Math.max(0, wordCount - config.rarityFormula.offset), cap) / cap;
  const d = 1 + 10 * u;
  const common = Math.max(0, 80 - (520 * u) / d);
  const rare = 17 + (380 * u) / d;
  const epic = 3 + (100 * u) / d;
  const legendary = (40 * u) / d;
  return { common, rare, epic, legendary };
}

// 抽種子稀有度與品種（含 10 顆保底：第 11 顆必出史詩以上，依史詩:傳說比例分配；剛好 10 字固定史詩）
function rollSeed(wordCount, currentPity, theme, catalogSpecies, config, rng = Math.random) {
  const probs = getRarityProbabilities(wordCount, config);
  const isPity = currentPity >= config.pityThreshold;
  let rarity;

  if (isPity) {
    const highSum = probs.epic + probs.legendary;
    if (probs.legendary <= 0 || highSum <= 0) {
      rarity = 'epic';
    } else {
      rarity = rng() * highSum < probs.epic ? 'epic' : 'legendary';
    }
  } else {
    const r = rng() * 100;
    if (r < probs.common) rarity = 'common';
    else if (r < probs.common + probs.rare) rarity = 'rare';
    else if (r < probs.common + probs.rare + probs.epic) rarity = 'epic';
    else rarity = 'legendary';
  }

  const nextPity = (rarity === 'epic' || rarity === 'legendary') ? 0 : currentPity + 1;
  // 種子池：當月主題 + 通用植物，同稀有度等機率抽取
  const pool = catalogSpecies.filter(
    s => (s.theme === theme || s.theme === 'common') && s.rarity === rarity
  );
  const chosen = pool[Math.floor(rng() * pool.length)] || catalogSpecies[0];
  return { speciesId: chosen.id, rarity, isPity, nextPity };
}

// 4. 連續天數倍率（design.md §6）
function getStreakMultiplier(streakCount, config) {
  let mult = 1;
  for (const [days, m] of config.streakMultipliers) {
    if (streakCount >= days) mult = m;
  }
  return mult;
}

// 更新連續天數（當天第一篇寫作時呼叫）
function advanceStreakOnWrite(streak, todayKey) {
  const yesterday = addDays(todayKey, -1);
  if (streak.lastDay === todayKey) return { ...streak };
  if (streak.lastDay === yesterday) {
    return {
      count: streak.count + 1,
      lastDay: todayKey,
      prevCount: streak.count,
      prevLastDay: streak.lastDay
    };
  }
  return {
    count: 1,
    lastDay: todayKey,
    prevCount: streak.count || 0,
    prevLastDay: streak.lastDay || null
  };
}

// 補寫昨天時修補連續天數（data-model.md §6.2）
function repairStreakOnMakeUp(streak, todayKey) {
  const yesterday = addDays(todayKey, -1);
  const dayBefore = addDays(todayKey, -2);
  if (streak.lastDay === todayKey) {
    // 今天已經寫過（剛剛被歸 1）
    if (streak.prevLastDay === dayBefore) {
      return { ...streak, count: (streak.prevCount || 0) + 2 };
    }
    return { ...streak, count: Math.max(streak.count, 2) };
  }
  // 今天還沒寫
  if (streak.lastDay === dayBefore) {
    return { ...streak, count: (streak.count || 0) + 1, lastDay: yesterday };
  }
  return { ...streak, count: 1, lastDay: yesterday };
}

// 5. 種下時計算需求天數（含多人倍率無條件進位）
function calcRequiredDays(baseDays, memberCount, config) {
  const maxMembers = Number(config?.maxGroupMembers || 5);
  const mult = config.groupGrowthMultiplier[String(Math.min(maxMembers, Math.max(1, memberCount)))] || 1;
  return Math.ceil(baseDays * mult);
}

// 依進度計算植物外觀等級：n = requiredDays + 1 天成熟的第 i = progress + 1 天為 floor(4/(n-1)*(i-1)) + 1
function calcPlantLevel(progress, requiredDays) {
  const req = Math.max(1, Number(requiredDays) || 1);
  const prog = Math.max(0, Number(progress) || 0);
  if (prog >= req) return 5;
  return Math.min(4, Math.floor((4 * prog) / req) + 1);
}

// 6. 惰性結算單株植物狀態（Lv1 剛種下 -> 每日撰寫推進進度至 requiredDays 滿級 Lv5；缺寫 day_1 -> day_2 wilt -> day_3 dead；枯萎當天寫作可恢復原級，但無緣 perfect）
// daysMap: { [dayKey]: { essays, lastEssayAt, writers: { [uid]: ts }, madeUp } }
// gardenType: 'personal' | 'group'
// 回傳 { stage: 'growing'|'grown'|'withering'|'dead', progress, level, miss, hadWilt, isPerfect, finalStage }
function evaluatePlantState(plant, daysMap, todayKey, gardenType = 'personal') {
  if (plant.limited || plant.finalStage === 'grown') {
    const hadWilt = Boolean(plant.hadWilt);
    return {
      stage: 'grown',
      progress: plant.requiredDays,
      level: 5,
      miss: 0,
      hadWilt,
      isPerfect: !hadWilt,
      finalStage: 'grown'
    };
  }
  if (plant.finalStage === 'dead') {
    return { stage: 'dead', progress: 0, level: plant.finalLevel ?? 1, miss: 2, hadWilt: true, isPerfect: false, finalStage: 'dead' };
  }
  if (plant.frozen) {
    return { ...plant.frozen, miss: 0, finalStage: null };
  }

  const contribOnDay = (dayKey) => {
    const rec = daysMap[dayKey];
    if (!rec) return 0;
    if (gardenType === 'personal') {
      return (rec.essays || 0) > 0 ? 1 : 0;
    }
    return Object.keys(rec.writers || {}).length;
  };

  const isMadeUp = (dayKey) => Boolean(daysMap[dayKey]?.madeUp);

  // 種下當天固定顯示 Lv1，隔天起有寫至少一篇才逐步成長
  if (plant.plantedDay >= todayKey) {
    return { stage: 'growing', progress: 0, level: 1, miss: 0, hadWilt: false, isPerfect: false, finalStage: null };
  }

  let progress = 0;
  let miss = 0;
  let hadWilt = false;

  const yesterdayKey = addDays(todayKey, -1);
  let curDay = addDays(plant.plantedDay, 1);

  while (curDay <= yesterdayKey) {
    const c = contribOnDay(curDay);
    if (c > 0) {
      // 枯萎狀態當天有寫：恢復至枯萎前的 Level（不額外進級，但留下枯萎紀錄）
      if (miss === 1) {
        miss = 0;
      } else {
        progress += c;
      }
    } else if (isMadeUp(curDay)) {
      miss = 0;
    } else {
      miss += 1;
      if (miss === 1) hadWilt = true;
      if (miss >= 2) {
        return { stage: 'dead', progress, level: calcPlantLevel(progress, plant.requiredDays), miss, hadWilt: true, isPerfect: false, finalStage: 'dead' };
      }
    }

    if (progress >= plant.requiredDays) {
      return { stage: 'grown', progress: plant.requiredDays, level: 5, miss: 0, hadWilt, isPerfect: !hadWilt, finalStage: 'grown' };
    }
    curDay = addDays(curDay, 1);
  }

  const todayContrib = contribOnDay(todayKey);
  const preMatureLevel = calcPlantLevel(progress, plant.requiredDays);
  if (miss === 1) {
    if (todayContrib > 0) {
      return { stage: 'growing', progress, level: preMatureLevel, miss: 0, hadWilt: true, isPerfect: false, finalStage: null };
    }
    return { stage: 'withering', progress, level: preMatureLevel, miss: 1, hadWilt: true, isPerfect: false, finalStage: null };
  }

  if (todayContrib > 0) {
    progress += todayContrib;
    if (progress >= plant.requiredDays) {
      return { stage: 'grown', progress: plant.requiredDays, level: 5, miss: 0, hadWilt, isPerfect: !hadWilt, finalStage: 'grown' };
    }
  }

  return { stage: 'growing', progress, level: calcPlantLevel(progress, plant.requiredDays), miss: 0, hadWilt, isPerfect: false, finalStage: null };
}

// 7. 判定裝飾品於目標島嶼是否符合主題與擴地解鎖尺寸（通用類 common 三島皆宜，專屬類限同主題且須達 minSize）
function getDecorAvailability(item, region, themes) {
  if (!item || !region) return { unlocked: false, reason: '找不到裝飾或島嶼資料' };
  if (item.theme !== 'common' && item.theme !== region.theme) {
    const themeName = themes?.[item.theme]?.name || item.theme;
    return { unlocked: false, reason: `僅限「${themeName}」使用` };
  }
  const curSize = Number(region.size) || 5;
  const reqSize = Number(item.minSize) || 5;
  if (curSize < reqSize) {
    return { unlocked: false, reason: `需擴建至 ${reqSize}×${reqSize} 解鎖` };
  }
  return { unlocked: true, reason: '' };
}

// 8. 計算花園格子物件的動態縮放寬度（若相鄰兩物件轉換後寬度相加 > maxTotalWidth，則按兩者寬度等比縮小）
// items: [{ key: "x,y", x, y, width }] -> 回傳 Map<key, effectiveWidth>
function computeNeighborAdjustedScales(items, maxTotalWidth) {
  const byCoord = new Map(items.map(it => [`${Number(it.x)},${Number(it.y)}`, it]));
  const result = new Map();

  for (const it of items) {
    const x = Number(it.x);
    const y = Number(it.y);
    const wA = it.width;
    let minFactor = 1.0;

    // 檢查上下左右 4 個相鄰格子
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nb = byCoord.get(`${x + dx},${y + dy}`);
      if (nb) {
        const wB = nb.width;
        if (wA + wB > maxTotalWidth) {
          const factor = maxTotalWidth / (wA + wB);
          if (factor < minFactor) minFactor = factor;
        }
      }
    }
    result.set(`${x},${y}`, wA * minFactor);
  }
  return result;
}

// 9. 團體換月主題投票定案（design.md §8 & data-model.md §6.4：唯一最高票勝出；平票從平票選項隨機；無人投從全部隨機，以 hash(gid+month) 決定）
function resolveGroupThemeVote(gardenId, monthKey, votesMap = {}, allThemes = ['flowerbed', 'forest', 'oasis']) {
  const counts = {};
  for (const t of allThemes) counts[t] = 0;
  for (const choice of Object.values(votesMap || {})) {
    if (counts[choice] !== undefined) counts[choice] += 1;
  }
  const maxVotes = Math.max(...Object.values(counts));
  const candidates = maxVotes === 0
    ? allThemes
    : allThemes.filter(t => counts[t] === maxVotes);

  if (candidates.length === 1) return candidates[0];

  // Deterministic hash(gardenId + monthKey)
  const seedStr = `${gardenId}:${monthKey}`;
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const idx = (h >>> 0) % candidates.length;
  return candidates[idx];
}

// 10. 惰性結算單一區域（含唯讀快照凍結植物保留，純查詢不改寫原始區域）
function evaluateRegionState(region, daysMap, todayKey, gardenType = 'personal') {
  if (!region) return null;
  const safeDays = daysMap || {};
  const isSnapshot = region.status === 'snapshot';

  const plantsWithState = Object.values(region.plants || {}).map(p => {
    const evalState = isSnapshot && p.frozen
      ? { ...p.frozen, miss: 0, finalStage: null }
      : evaluatePlantState(p, safeDays, todayKey, gardenType);
    return { ...p, evalState };
  });

  const decorList = Object.values(region.decor || {});
  return { region, plantsWithState, decorList, todayKey };
}

// 11. 檢查昨天是否可補寫（個人昨天 essays === 0 且尚未 madeUp）
function canMakeUpYesterday(user, todayKey, config) {
  const yesterdayKey = addDays(todayKey, -1);
  const cost = config.makeUpCost;
  if (!user) {
    return { available: false, canAfford: false, yesterdayKey, cost };
  }
  const yRec = (user.days || {})[yesterdayKey];
  const notWritten = !yRec || (yRec.essays || 0) === 0;
  const notMadeUp = !yRec || !yRec.madeUp;
  return {
    available: notWritten && notMadeUp,
    canAfford: (user.energy || 0) >= cost,
    yesterdayKey,
    cost
  };
}

// 12. 檢查連續天數是否剛好在昨天中斷（昨天未寫且前天仍有連勝紀錄）
function hasStreakBrokenYesterday(streak, todayKey) {
  if (!streak) return false;
  const dayBefore = addDays(todayKey, -2);
  if (streak.lastDay === todayKey) {
    return streak.prevLastDay === dayBefore && (streak.prevCount || 0) > 0;
  }
  return streak.lastDay === dayBefore && (streak.count || 0) > 0;
}

// 13. 模擬將昨天標記為已補寫後，判斷單株植物是否可脫離死亡狀態
function canRescuePlantByMakeUp(plant, baseDays, todayKey, gardenType = 'personal') {
  if (!plant) return false;
  const safeDays = baseDays || {};
  const yesterdayKey = addDays(todayKey, -1);
  const simulatedDays = {
    ...safeDays,
    [yesterdayKey]: { ...(safeDays[yesterdayKey] || {}), madeUp: true }
  };
  return evaluatePlantState(plant, simulatedDays, todayKey, gardenType).stage !== 'dead';
}

// 計算昨日補寫對指定區域可救回（死亡->存活）與可保住完美（枯萎->恢復）的植物數量
function countMakeUpRescueImpact(region, baseDays, todayKey, gardenType = 'personal') {
  if (!region) return { revivedCount: 0, savedWitherCount: 0 };
  const safeDays = baseDays || {};
  let revivedCount = 0;
  let savedWitherCount = 0;
  for (const p of Object.values(region.plants || {})) {
    const st = evaluatePlantState(p, safeDays, todayKey, gardenType);
    if (st.stage === 'dead' && canRescuePlantByMakeUp(p, safeDays, todayKey, gardenType)) {
      revivedCount += 1;
    } else if (st.stage === 'withering') {
      savedWitherCount += 1;
    }
  }
  return { revivedCount, savedWitherCount };
}

// 14. 嚴格檢查格子 (x, y) 是否已被植物或裝飾占用（相容 region 與 garden.items 結構）
function isCellOccupied(itemsOrRegion, x, y, ignoreItemId = null) {
  if (!itemsOrRegion) return false;
  const src = itemsOrRegion.items || itemsOrRegion;
  const nx = Number(x);
  const ny = Number(y);
  const matches = item => item && item.id !== ignoreItemId && Number(item.x) === nx && Number(item.y) === ny;
  return Object.values(src.plants || {}).some(matches) || Object.values(src.decor || {}).some(matches);
}

// 15. 檢查格子 (x, y) 是否在禁止擺放設定中（依島嶼主題與尺寸判定）
function isCellForbidden(region, x, y, config) {
  const list = config?.forbiddenCells?.[region?.theme]?.[String(region?.size)];
  if (!Array.isArray(list) || list.length === 0) return false;
  const nx = Number(x);
  const ny = Number(y);
  return list.some(pair => pair[0] === nx && pair[1] === ny);
}

// 16. 正規化背包資料結構（{ plants: {}, decor: {} }）
function normalizeBackpack(raw) {
  const plants = {};
  if (raw?.plants && typeof raw.plants === 'object' && !Array.isArray(raw.plants)) {
    for (const [id, p] of Object.entries(raw.plants)) {
      if (p && typeof p === 'object' && p.speciesId) {
        plants[id] = { ...p, id: p.id || id };
      }
    }
  }
  const decor = {};
  if (raw?.decor && typeof raw.decor === 'object' && !Array.isArray(raw.decor)) {
    for (const [itemId, cnt] of Object.entries(raw.decor)) {
      const n = Number(cnt);
      if (itemId && Number.isFinite(n) && n > 0) decor[itemId] = Math.floor(n);
    }
  }
  return { plants, decor };
}

// 17. 判定島上植物是否可收回背包（非快照、種植者本人、且已完全長成）
function canStorePlant(plant, evalState, region, uid) {
  if (!plant || !evalState || !region || !uid) return false;
  if (region.status === 'snapshot') return false;
  if (plant.plantedBy !== uid) return false;
  return evalState.stage === 'grown';
}

// 18. 判定背包內植物是否可擺放至目標島嶼（非快照、限同月份且同一座原島嶼，不可跨島）
function canPlaceStoredPlant(storedPlant, region) {
  if (!storedPlant || !region) return false;
  if (region.status === 'snapshot') return false;
  const regionId = region.id || region.gardenId;
  return Boolean(regionId && storedPlant.originGardenId === regionId && storedPlant.month === region.month);
}

// 19. 判定島上裝飾是否可收回背包（僅當月經營中島嶼且為擺放者本人）
function canStoreDecor(decor, region, currentMonth, uid) {
  if (!decor || !region || !uid) return false;
  if (region.status !== 'active' || region.month !== currentMonth) return false;
  return decor.placedBy === uid;
}

// 15. 計算頂部優先提示條（順序：團體換月投票 -> 枯萎搶救 -> 昨天斷簽／剛死植物補寫 -> 月底裝飾收回提醒）
function computePriorityBanner({ garden, user, evalActive, todayKey, config } = {}) {
  if (!garden || !user || !evalActive) return null;

  // 1. 團體最後 3 天投票提醒
  if (garden.type === 'group' && garden.themeVote && !(garden.themeVote.votes || {})[user.uid]) {
    const prefix = isLastDayOfMonth(todayKey) ? '明天換月！' : '月底將至！';
    return {
      type: 'vote',
      text: `${prefix}點此投票選擇 ${garden.themeVote.month} 的團體主題區域`,
      action: 'open_group'
    };
  }

  // 2. 枯萎中植物搶救提醒（day_1 沒寫 -> day_2 枯萎；當天寫隨筆可恢復原等級，否則 day_3 死亡）
  const witheringCount = (evalActive.plantsWithState || []).filter(p => p.evalState?.stage === 'withering').length;
  if (witheringCount > 0) {
    return {
      type: 'wither_urgent',
      text: `有 ${witheringCount} 株植物正在枯萎中！今天寫隨筆即可恢復原等級，否則明天將死亡`,
      action: 'write'
    };
  }

  // 3. 昨天沒寫可補寫提醒（含連勝中斷或剛跨入第 2 缺日枯死的可救活植物）
  const makeUpInfo = canMakeUpYesterday(user, todayKey, config);
  if (makeUpInfo.available) {
    const baseDays = garden.type === 'personal' ? user.days : garden.days;
    const rescuableDead = (evalActive.plantsWithState || []).filter(
      p => p.evalState?.stage === 'dead' && canRescuePlantByMakeUp(p, baseDays, todayKey, garden.type)
    ).length;
    if (hasStreakBrokenYesterday(user.streak, todayKey) || rescuableDead > 0) {
      const recoveredCount = (user.streak?.prevCount || 0) + 2;
      let makeupText = `昨天沒寫隨筆！可花 ${makeUpInfo.cost} 能量補寫昨天，保住連續天數與植物成長進度`;
      if (rescuableDead > 0) {
        makeupText = `有 ${rescuableDead} 株植物剛枯死！今天可花 ${makeUpInfo.cost} 能量補寫昨天立即救活`;
      } else if (user.streak?.lastDay === todayKey) {
        makeupText = `昨天斷簽了！今天內仍可花 ${makeUpInfo.cost} 能量補寫昨天，將連續天數救回為 ${recoveredCount} 天`;
      }
      return {
        type: 'makeup',
        text: makeupText,
        action: 'makeup'
      };
    }
  }

  // 4. 月底最後 3 天且當月島上有本人可收回裝飾時提醒收回
  const currentMonth = todayKey.slice(0, 7);
  if (
    isThemeVoteWindowOpen(todayKey)
    && (evalActive.decorList || []).some(d => canStoreDecor(d, evalActive.region, currentMonth, user.uid))
  ) {
    return {
      type: 'month_end_recall',
      text: '月底將至！換月後舊島裝飾不可收回，點此前往花園確認是否先收回背包',
      action: 'open_garden'
    };
  }

  return null;
}

// 16. 篩選並排序首頁隨筆輪播（跨花園自己的所有隨筆 + 目前活動花園公開隨筆，排除示範舊資料，時間新到舊）
function selectCarouselEssays(gardens, uid, activeGardenId) {
  const merged = new Map();
  for (const g of Object.values(gardens || {})) {
    if (!g) continue;
    for (const e of g.essays || []) {
      if (!e || e.id === 'essay_demo_welcome' || e.id === 'essay_welcome') continue;
      if (Boolean(uid) && e.authorUid === uid) {
        merged.set(e.id, e);
      } else if (g.id === activeGardenId && !e.private) {
        merged.set(e.id, e);
      }
    }
  }
  return Array.from(merged.values()).sort(
    (a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)
  );
}

// 17. 依 createdAt 由舊到新排序已評估區域清單，並將目前啟用中區域（activeRegionId 且非封存/快照）置於最後
function orderEvaluatedRegions(regionsWithEval, activeRegionId) {
  const isActiveItem = item => Boolean(
    activeRegionId
    && item?.region?.id === activeRegionId
    && (!item.region.status || item.region.status === 'active')
  );
  return [...(regionsWithEval || [])].sort((a, b) => {
    const aActive = isActiveItem(a) ? 1 : 0;
    const bActive = isActiveItem(b) ? 1 : 0;
    if (aActive !== bActive) return aActive - bActive;
    return Number(a?.region?.createdAt || 0) - Number(b?.region?.createdAt || 0);
  });
}

// 17b. 尋找指定月份中可從封存狀態恢復為經營中的個人區域（嚴格排除唯讀快照）
function findResumablePersonalRegion(personalRegions, monthKey) {
  if (!Array.isArray(personalRegions) || !monthKey) return null;
  let best = null;
  for (const r of personalRegions) {
    if (!r || r.status === 'snapshot' || r.month !== monthKey) continue;
    if (!best || Number(r.createdAt || 0) >= Number(best.createdAt || 0)) {
      best = r;
    }
  }
  return best;
}

// 18. 計算超額字數轉換能量（含單篇上限，防長文灌水）
function calcOverflowEnergy(wordCount, config) {
  const raw = Math.floor((Number(wordCount) || 0) / config.overflowWordsPerEnergy);
  const cap = Number(config.maxOverflowEnergyPerEssay);
  return Number.isFinite(cap) && cap > 0 ? Math.min(cap, raw) : raw;
}

// 19. 判定團體島是否處於「僅 1 人」限制狀態（僅開放寫隨筆抽種子進袋，不開放擴地、買／擺物品、種植）
function isGroupSoloRestricted(gardenOrGroup) {
  if (!gardenOrGroup) return false;
  const isGroup = gardenOrGroup.type === 'group' || gardenOrGroup.ownerType === 'group' || Array.isArray(gardenOrGroup.memberUids) && !gardenOrGroup.personalGardenId && gardenOrGroup.type !== 'personal';
  if (!isGroup) return false;
  return (gardenOrGroup.memberUids || []).length < 2;
}

// 20. 依區域類型與團體歷史最高人數取得下一次擴地能量需求（已達 9x9 回傳 null）
function getExpansionCost(ownerType, expansions, peakMembers, config) {
  const idx = Number(expansions || 0);
  if (idx < 0) return null;
  if (ownerType === 'group') {
    const peak = Math.min(config.maxGroupMembers || 5, Math.max(1, Number(peakMembers) || 1));
    const table = config.groupExpansionCosts?.[String(peak)];
    return Array.isArray(table) && idx < table.length ? table[idx] : null;
  }
  const table = config.personalExpansionCosts;
  return Array.isArray(table) && idx < table.length ? table[idx] : null;
}

// 21. 依目標花園取得對應種子袋（個人 seeds／團體 groupSeeds，互斥不可混用）
function getActiveSeedBag(user, gardenOrType) {
  if (!user) return {};
  const isGroup = gardenOrType === 'group'
    || gardenOrType?.type === 'group'
    || gardenOrType?.ownerType === 'group';
  if (isGroup) {
    if (!user.groupSeeds || typeof user.groupSeeds !== 'object') user.groupSeeds = {};
    return user.groupSeeds;
  }
  if (!user.seeds || typeof user.seeds !== 'object') user.seeds = {};
  return user.seeds;
}

function getUserGroupSeedsUsedToday(user, dayKey) {
  if (!user || !dayKey) return 0;
  return user.groupSeedDay === dayKey ? Number(user.groupSeedsToday || 0) : 0;
}

function canCreateGroupToday(user, todayKey) {
  if (!user || !todayKey) return true;
  return !user.lastLeftGroupDay || user.lastLeftGroupDay !== todayKey;
}

// 21b. 計算每日種子池上限：個人固定 config.dailySeedCap (3)；團體 1~3 人為 3、4 人為 4、5 人為 5
function getDailySeedCap(gardenOrGroup, config) {
  const baseCap = Number(config?.dailySeedCap || 3);
  if (!gardenOrGroup) return baseCap;
  const isGroup = gardenOrGroup === 'group'
    || gardenOrGroup?.type === 'group'
    || gardenOrGroup?.ownerType === 'group'
    || (Array.isArray(gardenOrGroup?.memberUids) && !gardenOrGroup?.personalGardenId && gardenOrGroup?.type !== 'personal');
  if (!isGroup) return baseCap;
  const members = Array.isArray(gardenOrGroup.memberUids)
    ? gardenOrGroup.memberUids.length
    : Number(gardenOrGroup.memberCount || 1);
  return Math.max(baseCap, Math.min(Number(config?.maxGroupMembers || 5), Math.max(1, members)));
}

// 21c. 列出／銷毀背包內屬於特定團體區域（originGardenId）的已收回未擺放植物
function listGroupBackpackPlants(backpack, groupRegionIds) {
  const plants = backpack?.plants;
  if (!plants || !groupRegionIds) return [];
  const hasId = groupRegionIds instanceof Set
    ? (id) => groupRegionIds.has(id)
    : (id) => Boolean(groupRegionIds[id]);
  return Object.values(plants).filter((p) => p && hasId(p.originGardenId));
}

function purgeGroupBackpackPlants(backpack, groupRegionIds) {
  const list = listGroupBackpackPlants(backpack, groupRegionIds);
  for (const p of list) {
    delete backpack.plants[p.id];
  }
  return list.length;
}

// 22. 預覽擴建後因新景觀禁區而受影響的物件數量（供確認提示）
function previewForbiddenExpansionRecall(region, nextSize, config) {
  if (!region) return { nextSize, decorIds: [], plantIds: [], totalAffected: 0 };
  const probe = { theme: region.theme, size: Number(nextSize) };
  const decorIds = Object.values(region.decor || {})
    .filter(d => isCellForbidden(probe, d.x, d.y, config))
    .map(d => d.id);
  const plantIds = Object.values(region.plants || {})
    .filter(p => isCellForbidden(probe, p.x, p.y, config))
    .map(p => p.id);
  return { nextSize: probe.size, decorIds, plantIds, totalAffected: decorIds.length + plantIds.length };
}

function findNearestFreeCell(region, size, fromX, fromY, ignorePlantId, config) {
  const probe = { theme: region.theme, size };
  const candidates = [];
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      if (isCellForbidden(probe, x, y, config)) continue;
      if (isCellOccupied(region, x, y, ignorePlantId)) continue;
      candidates.push({
        x,
        y,
        dist: Math.abs(x - Number(fromX)) + Math.abs(y - Number(fromY)),
        depth: x + y
      });
    }
  }
  candidates.sort((a, b) => a.dist - b.dist || a.depth - b.depth || a.x - b.x || a.y - b.y);
  return candidates[0] ? { x: candidates[0].x, y: candidates[0].y } : null;
}

// 23. 擴地至 nextSize 時，自動收回落入新禁區的裝飾／已成熟植物至原擁有者背包，並就近移位成長中植物
function applyForbiddenExpansionRecall({ region, nextSize, usersByUid, config, nowMs, resolvePlantEvalState }) {
  const probe = { theme: region.theme, size: Number(nextSize) };
  const recalledDecor = [];
  const recalledPlants = [];
  const relocatedPlants = [];
  const clearedDeadPlants = [];
  const touchedUids = new Set();
  const regionId = region.id || region.gardenId;
  const items = region.items || region;

  for (const dec of Object.values(items.decor || {})) {
    if (!isCellForbidden(probe, dec.x, dec.y, config)) continue;
    const owner = usersByUid?.[dec.placedBy];
    if (owner) {
      owner.backpack = normalizeBackpack(owner.backpack);
      owner.backpack.decor[dec.itemId] = (owner.backpack.decor[dec.itemId] || 0) + 1;
      owner.updatedAt = nowMs;
      touchedUids.add(owner.uid);
    }
    delete items.decor[dec.id];
    recalledDecor.push({ id: dec.id, itemId: dec.itemId, ownerUid: dec.placedBy, x: dec.x, y: dec.y });
  }

  for (const pl of Object.values(items.plants || {})) {
    if (!isCellForbidden(probe, pl.x, pl.y, config)) continue;
    const ev = resolvePlantEvalState(pl);
    if (pl.limited || ev?.stage === 'grown') {
      const owner = usersByUid?.[pl.plantedBy];
      if (owner) {
        owner.backpack = normalizeBackpack(owner.backpack);
        owner.backpack.plants[pl.id] = {
          id: pl.id,
          speciesId: pl.speciesId,
          plantedBy: pl.plantedBy,
          plantedDay: pl.plantedDay,
          plantedAt: pl.plantedAt,
          requiredDays: pl.requiredDays,
          limited: Boolean(pl.limited),
          finalStage: 'grown',
          hadWilt: Boolean(ev?.hadWilt),
          finalLevel: 5,
          flipped: Boolean(pl.flipped),
          frozen: null,
          month: region.month,
          originGardenId: regionId
        };
        owner.updatedAt = nowMs;
        touchedUids.add(owner.uid);
      }
      delete items.plants[pl.id];
      recalledPlants.push({ id: pl.id, speciesId: pl.speciesId, ownerUid: pl.plantedBy, x: pl.x, y: pl.y });
    } else if (ev?.stage === 'dead') {
      delete items.plants[pl.id];
      clearedDeadPlants.push({ id: pl.id, speciesId: pl.speciesId, ownerUid: pl.plantedBy, x: pl.x, y: pl.y });
    } else {
      const free = findNearestFreeCell({ ...items, theme: region.theme }, probe.size, pl.x, pl.y, pl.id, config);
      if (free) {
        const from = { x: pl.x, y: pl.y };
        pl.x = free.x;
        pl.y = free.y;
        relocatedPlants.push({ id: pl.id, speciesId: pl.speciesId, from, to: free });
      }
    }
  }

  return { recalledDecor, recalledPlants, relocatedPlants, clearedDeadPlants, touchedUids: Array.from(touchedUids) };
}

// 24. 單篇隨筆寫作獎勵與連勝／里程碑純函式結算（無副作用，供前端與 GAS 共用）
function settleEssayWrite({
  wordCount,
  dayKey,
  theme,
  isGroup,
  dailySeedCap,
  seedsGivenToday,
  userGroupSeedsUsed,
  userPity,
  userEnergy,
  userStreak,
  userMilestones,
  targetBag,
  isFirstEssayToday,
  catalogSpecies,
  config
}, rng = Math.random) {
  const result = {
    wordCount,
    rewardType: null,
    seedSpeciesId: null,
    seedRarity: null,
    isPity: false,
    decomposedEnergy: 0,
    overflowEnergy: 0,
    dailyBaseEnergy: 0,
    streakCount: Number(userStreak?.count || 0),
    streakMultiplier: 1,
    milestoneUnlocked: null
  };

  let nextPity = Number(userPity || 0);
  let nextEnergy = Number(userEnergy || 0);
  let addedBagSeedId = null;
  let nextGroupSeedDay = null;
  let nextGroupSeedsToday = null;
  const unlockedDexIds = [];

  const canGrantSeed = Number(seedsGivenToday || 0) < dailySeedCap
    && (!isGroup || Number(userGroupSeedsUsed || 0) < dailySeedCap);

  if (canGrantSeed) {
    const roll = rollSeed(wordCount, nextPity, theme, catalogSpecies, config, rng);
    nextPity = roll.nextPity;
    unlockedDexIds.push(roll.speciesId);

    const bagTotal = Object.values(targetBag || {}).reduce((a, b) => a + Number(b || 0), 0);
    if (bagTotal < config.seedBagCap) {
      addedBagSeedId = roll.speciesId;
      result.rewardType = 'seed';
    } else {
      const decomp = config.decomposeEnergy[roll.rarity] || 2;
      nextEnergy += decomp;
      result.rewardType = 'seed_decomposed';
      result.decomposedEnergy = decomp;
    }
    if (isGroup) {
      nextGroupSeedDay = dayKey;
      nextGroupSeedsToday = Number(userGroupSeedsUsed || 0) + 1;
    }
    result.seedSpeciesId = roll.speciesId;
    result.seedRarity = roll.rarity;
    result.isPity = roll.isPity;
  } else {
    const overflow = calcOverflowEnergy(wordCount, config);
    nextEnergy += overflow;
    result.rewardType = 'energy';
    result.overflowEnergy = overflow;
  }

  let nextStreak = {
    count: Number(userStreak?.count || 0),
    lastDay: userStreak?.lastDay || null,
    prevCount: Number(userStreak?.prevCount || 0),
    prevLastDay: userStreak?.prevLastDay || null
  };
  const unlockedMilestones = [];
  const unlockedLimitedSeeds = [];

  if (isFirstEssayToday) {
    nextStreak = advanceStreakOnWrite(nextStreak, dayKey);
    const mult = getStreakMultiplier(nextStreak.count, config);
    const baseE = Math.round(config.dailyBaseEnergy * mult);
    nextEnergy += baseE;
    result.dailyBaseEnergy = baseE;
    result.streakCount = nextStreak.count;
    result.streakMultiplier = mult;

    const existingMs = new Set(userMilestones || []);
    for (const ms of config.milestones) {
      if (nextStreak.count >= ms && !existingMs.has(ms)) {
        existingMs.add(ms);
        unlockedMilestones.push(ms);
        const limSp = catalogSpecies.find(s => s.theme === 'limited' && s.milestone === ms);
        if (limSp) {
          unlockedLimitedSeeds.push(limSp.id);
          if (!unlockedDexIds.includes(limSp.id)) unlockedDexIds.push(limSp.id);
          result.milestoneUnlocked = limSp;
        }
      }
    }
  } else {
    result.streakMultiplier = getStreakMultiplier(nextStreak.count, config);
  }

  const reward = result.rewardType === 'energy'
    ? { type: 'energy', energy: result.overflowEnergy }
    : { type: 'seed', speciesId: result.seedSpeciesId };

  return {
    result,
    reward,
    canGrantSeed,
    nextPity,
    nextEnergy,
    nextStreak,
    addedBagSeedId,
    nextGroupSeedDay,
    nextGroupSeedsToday,
    unlockedMilestones,
    unlockedLimitedSeeds,
    unlockedDexIds
  };
}
// <SYNC:ENGINE:END>

// ----------------------------------------------------------------------------
// 3. 密碼與 Session 雜湊（單向加鹽 SHA-256 + 常數時間比對）
// ----------------------------------------------------------------------------
function appendSessionHashLru(user, sessionHash, limit) {
  var maxLen = limit || 10;
  var next = (user.sessionHashes || []).filter(function (h) { return h && h !== sessionHash; });
  next.push(sessionHash);
  if (next.length > maxLen) next = next.slice(next.length - maxLen);
  user.sessionHashes = next;
}

function bytesToHex(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    out += (b < 16 ? '0' : '') + b.toString(16);
  }
  return out;
}

function sha256Hex(str) {
  return bytesToHex(ENV.sha256Bytes(String(str)));
}

function timingSafeEqualStr(a, b) {
  var sa = String(a);
  var sb = String(b);
  var diff = sa.length ^ sb.length;
  var len = Math.max(sa.length, sb.length);
  for (var i = 0; i < len; i++) {
    var ca = i < sa.length ? sa.charCodeAt(i) : 0;
    var cb = i < sb.length ? sb.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

function randomHex256() {
  return (ENV.getUuid() + ENV.getUuid()).replace(/-/g, '');
}

function hashPassword(password, fixedSalt) {
  var salt = fixedSalt || sha256Hex(ENV.getUuid() + ':' + ENV.nowMs() + ':' + ENV.rng()).slice(0, 32);
  var acc = salt + ':' + password;
  for (var i = 0; i < PASSWORD_ROUNDS; i++) {
    acc = sha256Hex(acc + ':' + salt + ':' + password);
  }
  return 's256$' + salt + '$' + acc;
}

function verifyPassword(password, storedHash) {
  var parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== 's256') return false;
  var expected = hashPassword(password, parts[1]);
  return timingSafeEqualStr(expected, storedHash);
}

// ----------------------------------------------------------------------------
// 4. Google Sheets 批次讀寫與序列化工具（全走 RAW 模式）
// ----------------------------------------------------------------------------
function colToLetter(col1) {
  var s = '';
  var n = col1;
  while (n > 0) {
    var rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function parseJsonCell(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch (err) {
    throw new Error('Corrupt JSON cell: ' + err.message);
  }
}

function normalizeUnlockedBgThemes(raw) {
  var parsed = parseJsonCell(raw, null);
  var srcList = Array.isArray(parsed)
    ? parsed
    : (parsed && Array.isArray(parsed.unlocked) ? parsed.unlocked : []);
  var unlocked = ['morning'];
  var seen = { morning: true };
  for (var i = 0; i < srcList.length; i++) {
    var tid = String(srcList[i] || '').trim();
    if (tid && BG_THEME_MAP[tid] && !seen[tid]) {
      seen[tid] = true;
      unlocked.push(tid);
    }
  }
  return unlocked;
}

function normalizeBackpackState(raw) {
  return normalizeBackpack(parseJsonCell(raw, null));
}

function normalizeGroupState(raw) {
  var parsed = parseJsonCell(raw, null);
  var seeds = {};
  if (parsed && parsed.seeds && typeof parsed.seeds === 'object' && !Array.isArray(parsed.seeds)) {
    var keys = Object.keys(parsed.seeds);
    for (var i = 0; i < keys.length; i++) {
      var sid = keys[i];
      var cnt = Number(parsed.seeds[sid]);
      if (sid && Number.isFinite(cnt) && cnt > 0) seeds[sid] = Math.floor(cnt);
    }
  }
  return {
    seeds: seeds,
    seedDay: parsed && typeof parsed.seedDay === 'string' ? parsed.seedDay : '',
    seedsToday: Math.max(0, Number((parsed && parsed.seedsToday) || 0)),
    lastLeftDay: parsed && typeof parsed.lastLeftDay === 'string' ? parsed.lastLeftDay : ''
  };
}

function randId4() {
  return Math.floor(ENV.rng() * 0x10000).toString(36).padStart(4, '0').slice(0, 4);
}

function randomTokenHex() {
  return randomHex256();
}

function makeId(prefix, nowMs) {
  return prefix + nowMs + '_' + randId4();
}

function normalizeTimeZone(tz) {
  var s = String(tz || '').trim() || 'Asia/Taipei';
  try {
    Intl.DateTimeFormat(undefined, { timeZone: s });
    return s;
  } catch (err) {
    throw appError('VALIDATION_ERROR', '無效的時區設定');
  }
}

function isTestUid(uid) {
  return String(uid || '').indexOf('u_test_') === 0;
}

function valuesBatchGet(ranges) {
  if (!ranges.length) return [];
  var res = ENV.Sheets.Spreadsheets.Values.batchGet(ENV.spreadsheetId, {
    ranges: ranges,
    valueRenderOption: 'UNFORMATTED_VALUE'
  });
  return res.valueRanges || [];
}

function valuesBatchWrite(dataItems) {
  if (!dataItems.length) return;
  ENV.Sheets.Spreadsheets.Values.batchUpdate(
    { valueInputOption: 'RAW', data: dataItems },
    ENV.spreadsheetId
  );
}

function ensureSheetCapacity(sheetName, neededRow, neededCol, optSpreadsheet, optHeaders) {
  var ss = optSpreadsheet || ENV.SpreadsheetApp.openById(ENV.spreadsheetId);
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw appError('NOT_FOUND', '找不到工作表：' + sheetName);

  var mutated = false;
  var maxRows = sheet.getMaxRows();
  if (neededRow > maxRows) {
    var addRows = Math.max(100, neededRow - maxRows);
    sheet.insertRowsAfter(maxRows, addRows);
    if (sheetName === 'essays') {
      sheet.getRange(maxRows + 1, 1, addRows, sheet.getMaxColumns()).setNumberFormat('@');
    }
    mutated = true;
  }
  var maxCols = sheet.getMaxColumns();
  var prevCols = maxCols;
  if (neededCol > maxCols) {
    var addCols = neededCol - maxCols;
    sheet.insertColumnsAfter(maxCols, addCols);
    if (sheetName === 'essays') {
      sheet.getRange(1, maxCols + 1, sheet.getMaxRows(), addCols).setNumberFormat('@');
    }
    mutated = true;
  }
  if (mutated && ENV.SpreadsheetApp && typeof ENV.SpreadsheetApp.flush === 'function') {
    ENV.SpreadsheetApp.flush();
  }
  if (neededCol > prevCols && Array.isArray(optHeaders) && optHeaders.length > prevCols) {
    var missingHeaders = optHeaders.slice(prevCols);
    if (missingHeaders.length > 0) {
      valuesBatchWrite([{
        range: sheetName + '!' + colToLetter(prevCols + 1) + '1:' + colToLetter(optHeaders.length) + '1',
        values: [missingHeaders]
      }]);
    }
  }
  return sheet;
}

function isCapacityOverflowError(err) {
  var msg = String((err && err.message) || err || '');
  return /exceeds.*(grid limits|max.*row|max.*col|committed sheet max)|範圍超出/i.test(msg);
}

// 樂觀批寫：日常寫入免開 SpreadsheetApp.openById，僅於工作表網格超限時才按需擴容並重試一次
function writeBatchWithAutoCapacity(writes, capacityChecks) {
  if (!writes || !writes.length) return;
  try {
    valuesBatchWrite(writes);
  } catch (err) {
    if (!capacityChecks || !capacityChecks.length || !isCapacityOverflowError(err)) throw err;
    var ss = ENV.SpreadsheetApp.openById(ENV.spreadsheetId);
    for (var i = 0; i < capacityChecks.length; i++) {
      var chk = capacityChecks[i];
      ensureSheetCapacity(chk.name, chk.row, chk.col, ss, chk.headers);
    }
    valuesBatchWrite(writes);
  }
}

function formatEssaysColumnText(col1) {
  var ss = ENV.SpreadsheetApp.openById(ENV.spreadsheetId);
  var sheet = ss.getSheetByName('essays');
  if (!sheet) throw appError('NOT_FOUND', '找不到工作表：essays');
  if (col1 > sheet.getMaxColumns()) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), col1 - sheet.getMaxColumns());
  }
  sheet.getRange(1, col1, sheet.getMaxRows(), 1).setNumberFormat('@');
  if (ENV.SpreadsheetApp && typeof ENV.SpreadsheetApp.flush === 'function') {
    ENV.SpreadsheetApp.flush();
  }
}

function buildHeaderIndex(headerRow, fallbackHeaders) {
  var map = {};
  for (var i = 0; i < fallbackHeaders.length; i++) {
    map[fallbackHeaders[i]] = i;
  }
  if (Array.isArray(headerRow) && headerRow.length > 0) {
    for (var c = 0; c < headerRow.length; c++) {
      var name = String(headerRow[c] || '').trim();
      if (name) map[name] = c;
    }
  }
  return map;
}

function rowArrayToUser(row, rowIdx, colIdx) {
  var c = colIdx || TABLE_SPECS.users.defaultColIdx;
  var unlockedBg = normalizeUnlockedBgThemes(row[c.unlocked_bg_themes_json]);
  var backpack = normalizeBackpackState(row[c.backpack_json]);
  var grpState = normalizeGroupState(row[c.group_state_json]);
  return {
    rowIdx: rowIdx,
    uid: String(row[c.uid] || ''),
    username: String(row[c.username] || ''),
    passwordHash: String(row[c.password_hash] || ''),
    sessionHashes: parseJsonCell(row[c.session_hashes_json], []),
    displayName: String(row[c.display_name] || ''),
    timezone: String(row[c.timezone] || 'Asia/Taipei'),
    activeGroupId: String(row[c.active_group_id] || ''),
    energy: Number(row[c.energy] || 0),
    pity: Number(row[c.pity] || 0),
    streakCount: Number(row[c.streak_count] || 0),
    streakLastDay: String(row[c.streak_last_day] || ''),
    streakPrevCount: Number(row[c.streak_prev_count] || 0),
    streakPrevLastDay: String(row[c.streak_prev_last_day] || ''),
    seeds: parseJsonCell(row[c.seeds_json], {}),
    limitedSeeds: parseJsonCell(row[c.limited_seeds_json], {}),
    milestones: parseJsonCell(row[c.milestones_json], []),
    dex: parseJsonCell(row[c.dex_json], []),
    makeupDays: parseJsonCell(row[c.makeup_days_json], []),
    createdAt: Number(row[c.created_at] || 0),
    updatedAt: Number(row[c.updated_at] || 0),
    unlockedBgThemes: unlockedBg,
    backpack: backpack,
    groupSeeds: grpState.seeds,
    groupSeedDay: grpState.seedDay,
    groupSeedsToday: grpState.seedsToday,
    lastLeftGroupDay: grpState.lastLeftDay
  };
}

function userToRowArray(u) {
  return [
    u.uid,
    u.username,
    u.passwordHash,
    JSON.stringify(u.sessionHashes || []),
    u.displayName,
    u.timezone,
    u.activeGroupId || '',
    Number(u.energy || 0),
    Number(u.pity || 0),
    Number(u.streakCount || 0),
    u.streakLastDay || '',
    Number(u.streakPrevCount || 0),
    u.streakPrevLastDay || '',
    JSON.stringify(u.seeds || {}),
    JSON.stringify(u.limitedSeeds || {}),
    JSON.stringify(u.milestones || []),
    JSON.stringify(u.dex || []),
    JSON.stringify(u.makeupDays || []),
    Number(u.createdAt || 0),
    Number(u.updatedAt || 0),
    JSON.stringify(u.unlockedBgThemes || ['morning']),
    JSON.stringify(u.backpack || { plants: {}, decor: {} }),
    JSON.stringify({
      seeds: u.groupSeeds || {},
      seedDay: u.groupSeedDay || '',
      seedsToday: Number(u.groupSeedsToday || 0),
      lastLeftDay: u.lastLeftGroupDay || ''
    })
  ];
}

function rowArrayToGroup(row, rowIdx, colIdx) {
  var c = colIdx || TABLE_SPECS.groups.defaultColIdx;
  var memberUids = parseJsonCell(row[c.member_uids_json], []);
  return {
    rowIdx: rowIdx,
    groupId: String(row[c.group_id] || ''),
    name: String(row[c.name] || ''),
    ownerUid: String(row[c.owner_uid] || ''),
    status: String(row[c.status] || 'active'),
    inviteCode: String(row[c.invite_code] || ''),
    memberUids: memberUids,
    formerMemberUids: parseJsonCell(row[c.former_member_uids_json], []),
    timezone: String(row[c.timezone] || 'Asia/Taipei'),
    themeVoteMonth: String(row[c.theme_vote_month] || ''),
    themeVotes: parseJsonCell(row[c.theme_votes_json], {}),
    makeupDays: parseJsonCell(row[c.makeup_days_json], []),
    createdAt: Number(row[c.created_at] || 0),
    updatedAt: Number(row[c.updated_at] || 0),
    peakMemberCount: Math.max(Number(row[c.peak_member_count] || 0), memberUids.length || 1)
  };
}

function groupToRowArray(g) {
  var memberLen = (g.memberUids && g.memberUids.length) || 1;
  return [
    g.groupId,
    g.name,
    g.ownerUid,
    g.status || 'active',
    g.inviteCode || '',
    JSON.stringify(g.memberUids || []),
    JSON.stringify(g.formerMemberUids || []),
    g.timezone || 'Asia/Taipei',
    g.themeVoteMonth || '',
    JSON.stringify(g.themeVotes || {}),
    JSON.stringify(g.makeupDays || []),
    Number(g.createdAt || 0),
    Number(g.updatedAt || 0),
    Math.max(Number(g.peakMemberCount || 0), memberLen)
  ];
}

function rowArrayToGarden(row, rowIdx, colIdx) {
  var c = colIdx || TABLE_SPECS.gardens.defaultColIdx;
  var items = parseJsonCell(row[c.items_json], { plants: {}, decor: {} });
  if (!items.plants) items.plants = {};
  if (!items.decor) items.decor = {};
  return {
    rowIdx: rowIdx,
    gardenId: String(row[c.garden_id] || ''),
    ownerType: String(row[c.owner_type] || 'personal'),
    ownerId: String(row[c.owner_id] || ''),
    month: String(row[c.month] || ''),
    theme: String(row[c.theme] || 'flowerbed'),
    status: String(row[c.status] || 'active'),
    snapshotName: String(row[c.snapshot_name] || ''),
    size: Number(row[c.size] || 5),
    expansions: Number(row[c.expansions] || 0),
    items: items,
    createdAt: Number(row[c.created_at] || 0),
    updatedAt: Number(row[c.updated_at] || 0)
  };
}

function gardenToRowArray(g) {
  return [
    g.gardenId,
    g.ownerType,
    g.ownerId,
    g.month,
    g.theme,
    g.status,
    g.snapshotName || '',
    Number(g.size),
    Number(g.expansions || 0),
    JSON.stringify(g.items || { plants: {}, decor: {} }),
    Number(g.createdAt || 0),
    Number(g.updatedAt || 0)
  ];
}

function buildTableSpec(name, toRowArray) {
  var colCount = HEADERS[name].length;
  var endCol = colToLetter(colCount);
  return {
    name: name,
    colCount: colCount,
    endCol: endCol,
    headers: HEADERS[name],
    defaultColIdx: buildHeaderIndex(null, HEADERS[name]),
    loadRange: name + '!A1:' + endCol,
    toRowArray: toRowArray
  };
}

const TABLE_SPECS = {
  users: buildTableSpec('users', userToRowArray),
  groups: buildTableSpec('groups', groupToRowArray),
  gardens: buildTableSpec('gardens', gardenToRowArray)
};

function loadCoreTables() {
  var vRanges = valuesBatchGet([
    TABLE_SPECS.users.loadRange,
    TABLE_SPECS.groups.loadRange,
    TABLE_SPECS.gardens.loadRange
  ]);
  var userVals = (vRanges[0] && vRanges[0].values) || [];
  var groupVals = (vRanges[1] && vRanges[1].values) || [];
  var gardenVals = (vRanges[2] && vRanges[2].values) || [];

  var userColIdx = buildHeaderIndex(userVals[0], TABLE_SPECS.users.headers);
  var groupColIdx = buildHeaderIndex(groupVals[0], TABLE_SPECS.groups.headers);
  var gardenColIdx = buildHeaderIndex(gardenVals[0], TABLE_SPECS.gardens.headers);

  var users = [];
  var userByUid = {};
  var userByName = {};
  for (var i = 1; i < userVals.length; i++) {
    if (!userVals[i][userColIdx.uid]) continue;
    var u = rowArrayToUser(userVals[i], i + 1, userColIdx);
    users.push(u);
    userByUid[u.uid] = u;
    userByName[u.username.trim().toLowerCase()] = u;
  }

  var groups = [];
  var groupById = {};
  for (var j = 1; j < groupVals.length; j++) {
    if (!groupVals[j][groupColIdx.group_id]) continue;
    var grp = rowArrayToGroup(groupVals[j], j + 1, groupColIdx);
    groups.push(grp);
    groupById[grp.groupId] = grp;
  }

  var gardens = [];
  var gardenById = {};
  for (var k = 1; k < gardenVals.length; k++) {
    if (!gardenVals[k][gardenColIdx.garden_id]) continue;
    var gd = rowArrayToGarden(gardenVals[k], k + 1, gardenColIdx);
    gardens.push(gd);
    gardenById[gd.gardenId] = gd;
  }

  return {
    users: users,
    userByUid: userByUid,
    userByName: userByName,
    nextUserRow: Math.max(2, userVals.length + 1),
    groups: groups,
    groupById: groupById,
    nextGroupRow: Math.max(2, groupVals.length + 1),
    gardens: gardens,
    gardenById: gardenById,
    nextGardenRow: Math.max(2, gardenVals.length + 1)
  };
}

function commitMutations(mutations) {
  if (!mutations) return;
  var tableOrder = ['users', 'groups', 'gardens'];
  var activeTables = [];
  var items = [];

  for (var t = 0; t < tableOrder.length; t++) {
    var key = tableOrder[t];
    var list = mutations[key];
    if (!list || !list.length) continue;
    var deduped = new Map();
    var maxRow = 0;
    for (var i = 0; i < list.length; i++) {
      var rec = list[i];
      if (!rec || !rec.rowIdx) continue;
      deduped.set(rec.rowIdx, rec);
      if (rec.rowIdx > maxRow) maxRow = rec.rowIdx;
    }
    if (maxRow <= 0) continue;
    activeTables.push({ spec: TABLE_SPECS[key], maxRow: maxRow, deduped: deduped });
  }

  if (!activeTables.length) return;
  var checks = [];
  for (var a = 0; a < activeTables.length; a++) {
    var entry = activeTables[a];
    checks.push({
      name: entry.spec.name,
      row: entry.maxRow,
      col: entry.spec.colCount,
      headers: entry.spec.headers
    });
    entry.deduped.forEach(function (rec, rowIdx) {
      items.push({
        range: entry.spec.name + '!A' + rowIdx + ':' + entry.spec.endCol + rowIdx,
        values: [entry.spec.toRowArray(rec)]
      });
    });
  }
  writeBatchWithAutoCapacity(items, checks);
}

// ----------------------------------------------------------------------------
// 5. 隨筆矩陣讀取與彙算（batchGet + 視窗收斂）
// ----------------------------------------------------------------------------
function loadEssaysIndex() {
  var vRanges = valuesBatchGet(['essays!1:1', 'essays!A2:A']);
  var hdrRow = (vRanges[0] && vRanges[0].values && vRanges[0].values[0]) || [];
  var dayRows = (vRanges[1] && vRanges[1].values) || [];

  var uidToCol = {};
  for (var c = 1; c < hdrRow.length; c++) {
    var uid = String(hdrRow[c] || '').trim();
    if (uid) uidToCol[uid] = c + 1;
  }

  var dayToRow = {};
  var rowEntries = [];
  for (var r = 0; r < dayRows.length; r++) {
    var dk = String((dayRows[r] && dayRows[r][0]) || '').trim();
    if (dk) {
      dayToRow[dk] = r + 2;
      rowEntries.push({ rowIdx: r + 2, dayKey: dk });
    }
  }

  return {
    uidToCol: uidToCol,
    nextCol1: Math.max(2, hdrRow.length + 1),
    dayToRow: dayToRow,
    rowEntries: rowEntries,
    nextRowIdx: Math.max(2, dayRows.length + 2)
  };
}

function buildRowSegments(rowIndices) {
  if (!rowIndices.length) return [];
  var sorted = rowIndices.slice().sort(function (a, b) { return a - b; });
  var segs = [[sorted[0], sorted[0]]];
  for (var i = 1; i < sorted.length; i++) {
    var last = segs[segs.length - 1];
    if (sorted[i] === last[1] + 1) last[1] = sorted[i];
    else segs.push([sorted[i], sorted[i]]);
  }
  return segs;
}

function fetchEssaysMatrixSlice(index, targetUids, rowFilterFn) {
  var matchingRows = index.rowEntries.filter(function (e) { return rowFilterFn(e.dayKey); });
  if (!matchingRows.length) return {};

  var rowToDay = {};
  var rowNums = [];
  for (var i = 0; i < matchingRows.length; i++) {
    rowToDay[matchingRows[i].rowIdx] = matchingRows[i].dayKey;
    rowNums.push(matchingRows[i].rowIdx);
  }
  var segs = buildRowSegments(rowNums);

  var validUids = [];
  var ranges = [];
  var rangeMeta = [];
  for (var u = 0; u < targetUids.length; u++) {
    var uid = targetUids[u];
    var col1 = index.uidToCol[uid];
    if (!col1) continue;
    validUids.push(uid);
    var colLtr = colToLetter(col1);
    for (var s = 0; s < segs.length; s++) {
      ranges.push('essays!' + colLtr + segs[s][0] + ':' + colLtr + segs[s][1]);
      rangeMeta.push({ uid: uid, startRow: segs[s][0] });
    }
  }
  if (!ranges.length) return {};

  var vRanges = valuesBatchGet(ranges);
  var out = {};
  for (var v = 0; v < vRanges.length; v++) {
    var meta = rangeMeta[v];
    var colVals = (vRanges[v] && vRanges[v].values) || [];
    if (!out[meta.uid]) out[meta.uid] = {};
    for (var r = 0; r < colVals.length; r++) {
      var rawCell = colVals[r] && colVals[r][0];
      if (!rawCell) continue;
      var dk = rowToDay[meta.startRow + r];
      if (!dk) continue;
      out[meta.uid][dk] = parseJsonCell(rawCell, []);
    }
  }
  return out;
}

function readSingleEssayCell(index, dayKey, uid) {
  var col1 = index.uidToCol[uid];
  var rowIdx = index.dayToRow[dayKey];
  if (!col1 || !rowIdx) return { rowIdx: rowIdx || 0, col1: col1 || 0, list: [] };
  var colLtr = colToLetter(col1);
  var vRanges = valuesBatchGet(['essays!' + colLtr + rowIdx]);
  var vals = vRanges[0] && vRanges[0].values;
  var raw = vals && vals[0] && vals[0][0];
  return { rowIdx: rowIdx, col1: col1, list: raw ? parseJsonCell(raw, []) : [] };
}

function summarizeUserEssayDay(list, madeUp) {
  var arr = list || [];
  var words = 0;
  var lastAt = 0;
  var seedsGiven = 0;
  for (var j = 0; j < arr.length; j++) {
    words += Number(arr[j].wordCount || 0);
    if (Number(arr[j].createdAt || 0) > lastAt) lastAt = Number(arr[j].createdAt || 0);
    if (!arr[j].groupId && arr[j].reward && arr[j].reward.type === 'seed') {
      seedsGiven += 1;
    }
  }
  return {
    essays: arr.length,
    words: words,
    lastEssayAt: lastAt,
    madeUp: Boolean(madeUp),
    seedsGiven: seedsGiven
  };
}

function computeUserAndGroupDays(user, group, matrixByUid) {
  var userDays = {};
  var myCells = matrixByUid[user.uid] || {};
  var myDaysKeys = Object.keys(myCells);
  for (var i = 0; i < myDaysKeys.length; i++) {
    var dk = myDaysKeys[i];
    userDays[dk] = summarizeUserEssayDay(myCells[dk], false);
  }
  for (var m = 0; m < user.makeupDays.length; m++) {
    var mdk = user.makeupDays[m];
    if (!userDays[mdk]) userDays[mdk] = summarizeUserEssayDay([], true);
    else userDays[mdk].madeUp = true;
  }

  var groupDays = {};
  if (group) {
    var allMemberUids = Array.from(new Set(group.memberUids.concat(group.formerMemberUids)));
    for (var u = 0; u < allMemberUids.length; u++) {
      var mUid = allMemberUids[u];
      var cells = matrixByUid[mUid] || {};
      var dks = Object.keys(cells);
      for (var d = 0; d < dks.length; d++) {
        var gdk = dks[d];
        var list = cells[gdk] || [];
        for (var e = 0; e < list.length; e++) {
          var item = list[e];
          if (item.groupId !== group.groupId) continue;
          if (!groupDays[gdk]) groupDays[gdk] = { seedsGiven: 0, writers: {}, madeUp: false };
          if (item.reward && item.reward.type === 'seed') groupDays[gdk].seedsGiven += 1;
          var prevTs = groupDays[gdk].writers[mUid] || 0;
          if (Number(item.createdAt || 0) > prevTs) groupDays[gdk].writers[mUid] = Number(item.createdAt || 0);
        }
      }
    }
    for (var gm = 0; gm < group.makeupDays.length; gm++) {
      var gmdk = group.makeupDays[gm];
      if (!groupDays[gmdk]) groupDays[gmdk] = { seedsGiven: 0, writers: {}, madeUp: true };
      else groupDays[gmdk].madeUp = true;
    }
  }

  return { userDays: userDays, groupDays: groupDays };
}

function buildEssayDto(rawEssay, authorUid, dayKey, userByUid) {
  var author = userByUid[authorUid];
  return {
    id: rawEssay.id,
    gardenId: rawEssay.gardenId,
    groupId: rawEssay.groupId || '',
    authorUid: authorUid,
    authorName: author ? author.displayName : authorUid,
    dayKey: dayKey,
    content: rawEssay.content,
    wordCount: rawEssay.wordCount,
    private: Boolean(rawEssay.private),
    cardStyle: rawEssay.cardStyle || null,
    reward: rawEssay.reward,
    reactions: rawEssay.reactions || {},
    createdAt: rawEssay.createdAt,
    updatedAt: rawEssay.updatedAt
  };
}

// ----------------------------------------------------------------------------
// 6. DTO 序列化（嚴格過濾敏感欄位與私密隨筆）
// ----------------------------------------------------------------------------
function toUserDto(u) {
  return {
    uid: u.uid,
    username: u.username,
    displayName: u.displayName,
    timezone: u.timezone,
    activeGroupId: u.activeGroupId || '',
    energy: u.energy,
    pity: u.pity,
    streak: {
      count: u.streakCount,
      lastDay: u.streakLastDay || null,
      prevCount: u.streakPrevCount,
      prevLastDay: u.streakPrevLastDay || null
    },
    seeds: u.seeds,
    groupSeeds: u.groupSeeds || {},
    groupSeedDay: u.groupSeedDay || '',
    groupSeedsToday: Number(u.groupSeedsToday || 0),
    lastLeftGroupDay: u.lastLeftGroupDay || '',
    limitedSeeds: u.limitedSeeds,
    milestones: u.milestones,
    dex: u.dex,
    makeupDays: u.makeupDays,
    unlockedBgThemes: u.unlockedBgThemes || ['morning'],
    backpack: u.backpack || { plants: {}, decor: {} }
  };
}

function toGroupDto(grp) {
  if (!grp) return null;
  var memberLen = (grp.memberUids && grp.memberUids.length) || 1;
  return {
    groupId: grp.groupId,
    name: grp.name,
    ownerUid: grp.ownerUid,
    status: grp.status,
    inviteCode: grp.inviteCode,
    memberUids: grp.memberUids,
    formerMemberUids: grp.formerMemberUids,
    peakMemberCount: Math.max(Number(grp.peakMemberCount || 0), memberLen),
    timezone: grp.timezone,
    themeVoteMonth: grp.themeVoteMonth || '',
    themeVotes: grp.themeVotes || {},
    makeupDays: grp.makeupDays || []
  };
}

function toGardenDto(g) {
  return {
    gardenId: g.gardenId,
    ownerType: g.ownerType,
    ownerId: g.ownerId,
    month: g.month,
    theme: g.theme,
    status: g.status,
    snapshotName: g.snapshotName || '',
    size: g.size,
    expansions: g.expansions,
    items: g.items,
    createdAt: g.createdAt,
    updatedAt: g.updatedAt
  };
}

function buildMemberDirectoryAndSummaries(user, group, gardens, essays, userByUid) {
  var dir = {};
  dir[user.uid] = user.displayName;
  var summaries = [];

  if (group) {
    var allUids = group.memberUids.concat(group.formerMemberUids);
    for (var i = 0; i < allUids.length; i++) {
      var u = userByUid[allUids[i]];
      if (u) dir[u.uid] = u.displayName;
    }
    for (var j = 0; j < group.memberUids.length; j++) {
      var mu = userByUid[group.memberUids[j]];
      if (mu) {
        summaries.push({
          uid: mu.uid,
          displayName: mu.displayName,
          streakCount: mu.streakCount,
          streakLastDay: mu.streakLastDay || null
        });
      }
    }
  }

  for (var g = 0; g < gardens.length; g++) {
    var plants = Object.values((gardens[g].items && gardens[g].items.plants) || {});
    for (var p = 0; p < plants.length; p++) {
      var pu = userByUid[plants[p].plantedBy];
      if (pu) dir[pu.uid] = pu.displayName;
    }
    var decors = Object.values((gardens[g].items && gardens[g].items.decor) || {});
    for (var d = 0; d < decors.length; d++) {
      var du = userByUid[decors[d].placedBy];
      if (du) dir[du.uid] = du.displayName;
    }
  }

  for (var e = 0; e < essays.length; e++) {
    var eu = userByUid[essays[e].authorUid];
    if (eu) dir[eu.uid] = eu.displayName;
  }

  return { memberDirectory: dir, groupMemberSummaries: summaries };
}

// ----------------------------------------------------------------------------
// 7. 換月檢查、植物懶回寫與 Bootstrap 共用引擎
// ----------------------------------------------------------------------------
function getRecentMonthsSet(todayKey, limit) {
  var rawNum = limit === undefined || limit === null || limit === '' ? 2 : parseStrictInt(limit);
  var count = Math.min(60, Math.max(1, rawNum === null ? 2 : rawNum));
  var months = [];
  var ym = todayKey.slice(0, 7).split('-').map(Number);
  var y = ym[0];
  var m = ym[1];
  for (var i = 0; i < count; i++) {
    months.push(y + '-' + String(m).padStart(2, '0'));
    m -= 1;
    if (m < 1) { m = 12; y -= 1; }
  }
  return { set: Object.fromEntries(months.map(function (k) { return [k, true]; })), oldestMonth: months[months.length - 1] };
}

function getRelevantGardensForUser(tables, user, group) {
  var out = [];
  for (var i = 0; i < tables.gardens.length; i++) {
    var g = tables.gardens[i];
    if (g.ownerType === 'personal' && g.ownerId === user.uid) out.push(g);
    else if (group && g.ownerType === 'group' && g.ownerId === group.groupId) out.push(g);
  }
  return out;
}

function findMinEvalDayKey(gardens, todayKey) {
  var minDay = addDays(todayKey, -7);
  for (var i = 0; i < gardens.length; i++) {
    if (gardens[i].status === 'snapshot') continue;
    var plants = Object.values((gardens[i].items && gardens[i].items.plants) || {});
    for (var p = 0; p < plants.length; p++) {
      var pl = plants[p];
      if (!pl.finalStage && pl.plantedDay && pl.plantedDay < minDay) {
        minDay = pl.plantedDay;
      }
    }
  }
  return minDay;
}

function collectVisibleEssays(matrixByUid, user, group, allowedMonthsSet, userByUid) {
  var essays = [];
  var uids = [user.uid];
  if (group) {
    for (var i = 0; i < group.memberUids.length; i++) {
      if (group.memberUids[i] !== user.uid) uids.push(group.memberUids[i]);
    }
  }

  for (var u = 0; u < uids.length; u++) {
    var aUid = uids[u];
    var cells = matrixByUid[aUid] || {};
    var dks = Object.keys(cells);
    for (var d = 0; d < dks.length; d++) {
      var dk = dks[d];
      if (allowedMonthsSet && !allowedMonthsSet[dk.slice(0, 7)]) continue;
      var arr = cells[dk] || [];
      for (var k = 0; k < arr.length; k++) {
        var raw = arr[k];
        if (aUid === user.uid) {
          essays.push(buildEssayDto(raw, aUid, dk, userByUid));
        } else if (group && raw.groupId === group.groupId && !raw.private) {
          essays.push(buildEssayDto(raw, aUid, dk, userByUid));
        }
      }
    }
  }
  essays.sort(function (a, b) { return Number(b.createdAt || 0) - Number(a.createdAt || 0); });
  return essays;
}

function hasOlderVisibleEssays(essayIndex, user, group, recent, minEvalDay, matrixByUid) {
  var hasCandidateRows = essayIndex.rowEntries.some(function (e) {
    return e.dayKey.slice(0, 7) < recent.oldestMonth;
  });
  if (!hasCandidateRows) return false;

  var visibleUids = [user.uid];
  if (group) {
    for (var i = 0; i < group.memberUids.length; i++) {
      if (group.memberUids[i] !== user.uid) visibleUids.push(group.memberUids[i]);
    }
  }

  function hasVisibleOlderInMatrix(mat) {
    for (var u = 0; u < visibleUids.length; u++) {
      var aUid = visibleUids[u];
      var cells = mat[aUid];
      if (!cells) continue;
      var dks = Object.keys(cells);
      for (var d = 0; d < dks.length; d++) {
        var dk = dks[d];
        if (dk.slice(0, 7) >= recent.oldestMonth) continue;
        var arr = cells[dk] || [];
        if (aUid === user.uid) {
          if (arr.length > 0) return true;
        } else if (group) {
          for (var k = 0; k < arr.length; k++) {
            if (arr[k].groupId === group.groupId && !arr[k].private) return true;
          }
        }
      }
    }
    return false;
  }

  if (hasVisibleOlderInMatrix(matrixByUid)) return true;

  var olderMatrix = fetchEssaysMatrixSlice(essayIndex, visibleUids, function (dk) {
    return dk.slice(0, 7) < recent.oldestMonth && dk < minEvalDay;
  });
  return hasVisibleOlderInMatrix(olderMatrix);
}

function computeBootstrapState(tables, essayIndex, user, essayMonthsLimit, nowMs) {
  var group = user.activeGroupId ? tables.groupById[user.activeGroupId] : null;
  var gardens = getRelevantGardensForUser(tables, user, group);
  var activeTz = group ? group.timezone : user.timezone;
  var todayKey = getGameDayKey(nowMs, activeTz, GAME_CONFIG.dayBoundaryHour);
  var recent = getRecentMonthsSet(todayKey, essayMonthsLimit || 2);
  var minEvalDay = findMinEvalDayKey(gardens, todayKey);

  var targetUids = [user.uid];
  if (group) {
    targetUids = Array.from(new Set(targetUids.concat(group.memberUids, group.formerMemberUids)));
  }

  var matrixByUid = fetchEssaysMatrixSlice(essayIndex, targetUids, function (dk) {
    return dk >= minEvalDay || Boolean(recent.set[dk.slice(0, 7)]);
  });

  var days = computeUserAndGroupDays(user, group, matrixByUid);
  var hasMoreEssayHistory = hasOlderVisibleEssays(essayIndex, user, group, recent, minEvalDay, matrixByUid);

  // 檢查是否需要寫回（團體開票／跨月自動開島／植物成熟或連缺>=3天死亡懶回寫）
  var needsGroupVoteOpen = false;
  var needsGroupMonthTransition = false;
  var currentGroupMonth = null;
  var nextVoteMonth = null;
  var activeGroupGarden = null;

  if (group) {
    var gToday = getGameDayKey(nowMs, group.timezone, GAME_CONFIG.dayBoundaryHour);
    currentGroupMonth = gToday.slice(0, 7);
    if (isThemeVoteWindowOpen(gToday)) {
      nextVoteMonth = addDays(gToday, 3).slice(0, 7);
      if (group.themeVoteMonth !== nextVoteMonth) needsGroupVoteOpen = true;
    }
    for (var g = 0; g < gardens.length; g++) {
      if (gardens[g].ownerType === 'group' && gardens[g].status === 'active') {
        activeGroupGarden = gardens[g];
        break;
      }
    }
    if (activeGroupGarden && activeGroupGarden.month !== currentGroupMonth) {
      needsGroupMonthTransition = true;
    }
  }

  var plantMutations = [];
  for (var gi = 0; gi < gardens.length; gi++) {
    var gd = gardens[gi];
    if (gd.status === 'snapshot') continue;
    var gTz = gd.ownerType === 'group' && group ? group.timezone : user.timezone;
    var gdToday = getGameDayKey(nowMs, gTz, GAME_CONFIG.dayBoundaryHour);
    var srcDays = gd.ownerType === 'group' ? days.groupDays : days.userDays;

    var plants = Object.values(gd.items.plants || {});
    var changed = false;
    for (var pi = 0; pi < plants.length; pi++) {
      var pl = plants[pi];
      if (pl.finalStage) continue;
      var ev = evaluatePlantState(pl, srcDays, gdToday, gd.ownerType);
      if (ev.stage === 'grown') {
        pl.finalStage = 'grown';
        pl.hadWilt = Boolean(ev.hadWilt);
        pl.finalLevel = 5;
        changed = true;
      } else if (ev.stage === 'dead' && !canRescuePlantByMakeUp(pl, srcDays, gdToday, gd.ownerType)) {
        // 僅在連缺 >= 3 天（已過補寫昨天救活視窗）時才永久寫回 finalStage='dead'
        pl.finalStage = 'dead';
        pl.hadWilt = true;
        pl.finalLevel = ev.level;
        changed = true;
      }
    }
    if (changed) plantMutations.push(gd);
  }

  return {
    group: group,
    gardens: gardens,
    matrixByUid: matrixByUid,
    userDays: days.userDays,
    groupDays: days.groupDays,
    recent: recent,
    hasMoreEssayHistory: hasMoreEssayHistory,
    needsWriteback: needsGroupVoteOpen || needsGroupMonthTransition || plantMutations.length > 0,
    needsGroupVoteOpen: needsGroupVoteOpen,
    nextVoteMonth: nextVoteMonth,
    needsGroupMonthTransition: needsGroupMonthTransition,
    currentGroupMonth: currentGroupMonth,
    activeGroupGarden: activeGroupGarden,
    plantMutations: plantMutations
  };
}

function buildGardenRecord(tables, opts) {
  var prefix = opts.prefix || (isTestUid(opts.prefixUid || opts.ownerId) ? 'g_test_' : 'g_');
  var garden = {
    rowIdx: tables.nextGardenRow,
    gardenId: makeId(prefix, opts.nowMs),
    ownerType: opts.ownerType,
    ownerId: opts.ownerId,
    month: opts.month,
    theme: opts.theme,
    status: opts.status || 'active',
    snapshotName: opts.snapshotName || '',
    size: opts.size || GAME_CONFIG.regionSize[opts.ownerType],
    expansions: opts.expansions || 0,
    items: opts.items || { plants: {}, decor: {} },
    createdAt: opts.nowMs,
    updatedAt: opts.nowMs
  };
  tables.nextGardenRow += 1;
  tables.gardens.push(garden);
  tables.gardenById[garden.gardenId] = garden;
  return garden;
}

function archiveActivePersonalGardens(tables, uid, nowMs, rejectSameMonth) {
  var archived = [];
  for (var i = 0; i < tables.gardens.length; i++) {
    var gd = tables.gardens[i];
    if (gd.ownerType === 'personal' && gd.ownerId === uid && gd.status === 'active') {
      if (rejectSameMonth && gd.month === rejectSameMonth) {
        throw appError('VALIDATION_ERROR', '本月已經建立個人活動花園');
      }
      gd.status = 'archived';
      gd.updatedAt = nowMs;
      archived.push(gd);
    }
  }
  return archived;
}

function collectBootstrapWritebackMutations(tables, state, nowMs) {
  var groupUpdates = [];
  var gardenUpdates = [];

  if (state.needsGroupMonthTransition && state.group && state.activeGroupGarden) {
    var votes = state.group.themeVoteMonth === state.currentGroupMonth ? state.group.themeVotes : {};
    var winTheme = resolveGroupThemeVote(state.group.groupId, state.currentGroupMonth, votes, Object.keys(CATALOG.themes));
    state.activeGroupGarden.status = 'archived';
    state.activeGroupGarden.updatedAt = nowMs;
    gardenUpdates.push(state.activeGroupGarden);

    var newGarden = buildGardenRecord(tables, {
      prefixUid: state.group.ownerUid,
      ownerType: 'group',
      ownerId: state.group.groupId,
      month: state.currentGroupMonth,
      theme: winTheme,
      nowMs: nowMs
    });
    state.gardens.push(newGarden);
    gardenUpdates.push(newGarden);

    state.group.themeVoteMonth = '';
    state.group.themeVotes = {};
    state.group.updatedAt = nowMs;
  }

  if (state.needsGroupVoteOpen && state.group) {
    state.group.themeVoteMonth = state.nextVoteMonth;
    state.group.themeVotes = {};
    state.group.updatedAt = nowMs;
  }

  if ((state.needsGroupVoteOpen || state.needsGroupMonthTransition) && state.group) {
    groupUpdates.push(state.group);
  }

  for (var i = 0; i < state.plantMutations.length; i++) {
    var gd = state.plantMutations[i];
    if (state.activeGroupGarden && gd.gardenId === state.activeGroupGarden.gardenId && state.needsGroupMonthTransition) {
      continue; // already queued above
    }
    gd.updatedAt = nowMs;
    gardenUpdates.push(gd);
  }

  return { groups: groupUpdates, gardens: gardenUpdates };
}

function applyBootstrapWritebacksLocked(tables, state, nowMs) {
  commitMutations(collectBootstrapWritebackMutations(tables, state, nowMs));
}

function finalizeBootstrapResponse(tables, user, state) {
  var essays = collectVisibleEssays(state.matrixByUid, user, state.group, state.recent.set, tables.userByUid);
  var dirInfo = buildMemberDirectoryAndSummaries(user, state.group, state.gardens, essays, tables.userByUid);

  return {
    user: toUserDto(user),
    group: toGroupDto(state.group),
    gardens: state.gardens.map(toGardenDto),
    essays: essays,
    userDays: state.userDays,
    groupDays: state.groupDays,
    memberDirectory: dirInfo.memberDirectory,
    groupMemberSummaries: dirInfo.groupMemberSummaries,
    hasMoreEssayHistory: state.hasMoreEssayHistory
  };
}

// ----------------------------------------------------------------------------
// 8. 共用驗證與鎖工具
// ----------------------------------------------------------------------------
function withScriptLock(fn) {
  var lock = ENV.LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    throw appError('LOCK_TIMEOUT', '伺服器忙碌中，請稍後再試');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function authenticateSession(tables, authToken) {
  var token = String(authToken || '').trim();
  if (!token) throw appError('AUTH_INVALID', '尚未登入或登入憑證無效');
  var tokenHash = sha256Hex(token);

  for (var i = 0; i < tables.users.length; i++) {
    var u = tables.users[i];
    var hashes = u.sessionHashes || [];
    for (var h = 0; h < hashes.length; h++) {
      if (timingSafeEqualStr(hashes[h], tokenHash)) {
        return { user: u, tokenHash: tokenHash };
      }
    }
  }
  throw appError('AUTH_INVALID', '登入憑證無效或已登出，請重新輸入帳號密碼');
}

function getActiveTargetGarden(tables, user) {
  var group = user.activeGroupId ? tables.groupById[user.activeGroupId] : null;
  var ownerType = group ? 'group' : 'personal';
  var ownerId = group ? group.groupId : user.uid;
  var tz = group ? group.timezone : user.timezone;
  var todayKey = getGameDayKey(ENV.nowMs(), tz, GAME_CONFIG.dayBoundaryHour);
  var currentMonth = todayKey.slice(0, 7);

  var activeGarden = null;
  var rolledOver = false;
  for (var i = 0; i < tables.gardens.length; i++) {
    var g = tables.gardens[i];
    if (g.ownerType === ownerType && g.ownerId === ownerId && g.status === 'active') {
      if (g.month !== currentMonth) {
        rolledOver = true;
      } else {
        activeGarden = g;
      }
      break;
    }
  }
  return { group: group, garden: activeGarden, rolledOver: rolledOver, tz: tz, todayKey: todayKey };
}

function assertGardenInteractive(tables, garden) {
  if (garden.ownerType === 'group') {
    var grp = tables.groupById[garden.ownerId];
    if (isGroupSoloRestricted(grp)) {
      throw appError('GROUP_SOLO_RESTRICTED', '團體人數需達 2 人以上才開放建設團體島嶼（目前僅開放寫隨筆收集種子）');
    }
  }
}

function assertGardenAccess(tables, user, gardenId) {
  var garden = tables.gardenById[gardenId];
  if (!garden) throw appError('NOT_FOUND', '找不到指定花園區域');
  if (garden.ownerType === 'personal') {
    if (garden.ownerId !== user.uid) throw appError('FORBIDDEN', '無權限操作他人的花園');
  } else if (garden.ownerType === 'group') {
    if (!user.activeGroupId || garden.ownerId !== user.activeGroupId) {
      throw appError('FORBIDDEN', '無權限操作非所屬團體花園');
    }
  } else {
    throw appError('FORBIDDEN', '未知的花園權限類型');
  }
  return garden;
}

function parseStrictInt(val) {
  if (val === null || val === undefined || typeof val === 'boolean') return null;
  if (typeof val === 'string') {
    var s = val.trim();
    if (!s || !/^-?\d+$/.test(s)) return null;
    var parsed = Number(s);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  if (typeof val === 'number') {
    return Number.isSafeInteger(val) ? val : null;
  }
  return null;
}

function assertValidCoords(garden, x, y) {
  var nx = parseStrictInt(x);
  var ny = parseStrictInt(y);
  if (nx === null || ny === null || nx < 0 || ny < 0 || nx >= garden.size || ny >= garden.size) {
    throw appError('OUT_OF_BOUNDS', '座標超出花園格子範圍');
  }
  return { nx: nx, ny: ny };
}

function generateUniqueInviteCode(tables) {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var used = {};
  for (var i = 0; i < tables.groups.length; i++) {
    if (tables.groups[i].status === 'active' && tables.groups[i].inviteCode) {
      used[tables.groups[i].inviteCode] = true;
    }
  }
  for (var attempt = 0; attempt < 50; attempt++) {
    var code = '';
    for (var c = 0; c < 6; c++) {
      code += chars[Math.floor(ENV.rng() * chars.length)];
    }
    if (!used[code]) return code;
  }
  throw appError('LOCK_TIMEOUT', '無法產生唯一邀請碼，請再試一次');
}

function writeEssayCell(essayIndex, dayKey, uid, dayList) {
  var serialized = JSON.stringify(dayList);
  if (serialized.length > MAX_ESSAY_CELL_CHARS) {
    throw appError('CELL_LIMIT_EXCEEDED', '單日隨筆儲存容量已達上限，請拆分至其他日期或精簡內容');
  }
  if (serialized.length >= 40000 && typeof console !== 'undefined' && console.warn) {
    console.warn('writeEssayCell approaching 50k limit: dayKey=' + dayKey + ' uid=' + uid + ' len=' + serialized.length);
  }
  var col1 = essayIndex.uidToCol[uid];
  if (!col1) throw appError('NOT_FOUND', '找不到使用者隨筆欄位');

  var rowIdx = essayIndex.dayToRow[dayKey];
  var writes = [];
  if (!rowIdx) {
    rowIdx = essayIndex.nextRowIdx;
    essayIndex.nextRowIdx += 1;
    essayIndex.dayToRow[dayKey] = rowIdx;
    essayIndex.rowEntries.push({ rowIdx: rowIdx, dayKey: dayKey });
    writes.push({ range: 'essays!A' + rowIdx, values: [[dayKey]] });
  }
  writes.push({ range: 'essays!' + colToLetter(col1) + rowIdx, values: [[serialized]] });
  writeBatchWithAutoCapacity(writes, [{ name: 'essays', row: rowIdx, col: col1 }]);
}

// ----------------------------------------------------------------------------
// 9. 28 個 Action 處理器
// ----------------------------------------------------------------------------
function handlePing() {
  return { pong: true };
}

function handleAuth(payload) {
  var rawUsername = String((payload && payload.username) || '').trim();
  var password = payload && typeof payload.password === 'string' ? payload.password : '';
  if (!USERNAME_RE.test(rawUsername)) {
    throw appError('VALIDATION_ERROR', '帳號須為 2～24 字元（僅限中英文、數字或 _ - .，不可含空白）');
  }
  if (password.length < 4 || password.length > 128) {
    throw appError('VALIDATION_ERROR', '密碼長度須為 4～128 字元');
  }
  var normUsername = rawUsername.toLowerCase();
  var tz = normalizeTimeZone(payload && payload.timezone);

  var tables = loadCoreTables();
  var now = ENV.nowMs();
  var existing = tables.userByName[normUsername];
  var sessionToken = randomTokenHex();
  var sessionHash = sha256Hex(sessionToken);
  var isNewUser = false;
  var user;
  var essayIndex;

  if (existing) {
    if (!verifyPassword(password, existing.passwordHash)) {
      throw appError('AUTH_INVALID', '此帳號已存在，但密碼不正確；若要建立新帳號請換一個帳號');
    }
    essayIndex = loadEssaysIndex();
    user = existing;
    appendSessionHashLru(user, sessionHash, 10);
    user.updatedAt = now;
    commitMutations({ users: [user] });
  } else {
    essayIndex = loadEssaysIndex();
    isNewUser = true;
    var uid = normUsername.indexOf('u_test_') === 0 ? normUsername : makeId('u_', now);
    // 若非測試帳號碰巧撞 uid，補一次隨機
    while (tables.userByUid[uid]) {
      uid = makeId('u_', now);
    }

    user = {
      rowIdx: tables.nextUserRow,
      uid: uid,
      username: normUsername,
      passwordHash: hashPassword(password),
      sessionHashes: [sessionHash],
      displayName: rawUsername,
      timezone: tz,
      activeGroupId: '',
      energy: 65,
      pity: 0,
      streakCount: 0,
      streakLastDay: '',
      streakPrevCount: 0,
      streakPrevLastDay: '',
      seeds: {},
      groupSeeds: {},
      groupSeedDay: '',
      groupSeedsToday: 0,
      lastLeftGroupDay: '',
      limitedSeeds: {},
      milestones: [],
      dex: [],
      makeupDays: [],
      createdAt: now,
      updatedAt: now,
      unlockedBgThemes: ['morning'],
      backpack: { plants: {}, decor: {} }
    };
    tables.nextUserRow += 1;
    tables.users.push(user);
    tables.userByUid[user.uid] = user;
    tables.userByName[user.username] = user;

    var todayKey = getGameDayKey(now, tz, GAME_CONFIG.dayBoundaryHour);
    var initGarden = buildGardenRecord(tables, {
      ownerType: 'personal',
      ownerId: uid,
      month: todayKey.slice(0, 7),
      theme: 'flowerbed',
      nowMs: now
    });

    // 在 essays 第 1 列最右側新增 uid 欄並顯式設為純文字 @ 格式
    var newCol1 = essayIndex.nextCol1;
    essayIndex.nextCol1 += 1;
    essayIndex.uidToCol[uid] = newCol1;
    formatEssaysColumnText(newCol1);
    valuesBatchWrite([{ range: 'essays!' + colToLetter(newCol1) + '1', values: [[uid]] }]);

    commitMutations({ users: [user], gardens: [initGarden] });
  }

  var state = computeBootstrapState(tables, essayIndex, user, 2, now);
  if (state.needsWriteback) {
    applyBootstrapWritebacksLocked(tables, state, now);
  }
  return {
    sessionToken: sessionToken,
    isNewUser: isNewUser,
    bootstrap: finalizeBootstrapResponse(tables, user, state)
  };
}

function handleLogout(payload, ctx) {
  var u = ctx.user;
  u.sessionHashes = (u.sessionHashes || []).filter(function (h) {
    return !timingSafeEqualStr(h, ctx.tokenHash);
  });
  u.updatedAt = ENV.nowMs();
  commitMutations({ users: [u] });
  return { loggedOut: true };
}

function handleBootstrap(payload, ctx) {
  var limit = payload && payload.essayMonthsLimit;
  var now = ENV.nowMs();
  var essayIndex = loadEssaysIndex();
  var state = computeBootstrapState(ctx.tables, essayIndex, ctx.user, limit, now);

  if (!state.needsWriteback) {
    return finalizeBootstrapResponse(ctx.tables, ctx.user, state);
  }

  // 若偵測到需自動寫回（開票／跨月建島／植物定案），進鎖重讀以防競態（TC-R07）
  return withScriptLock(function () {
    var freshTables = loadCoreTables();
    var freshAuth = authenticateSession(freshTables, ctx.authToken);
    var freshIndex = loadEssaysIndex();
    var freshNow = ENV.nowMs();
    var freshState = computeBootstrapState(freshTables, freshIndex, freshAuth.user, limit, freshNow);
    if (freshState.needsWriteback) {
      applyBootstrapWritebacksLocked(freshTables, freshState, freshNow);
    }
    return finalizeBootstrapResponse(freshTables, freshAuth.user, freshState);
  });
}

function handleGetEssaysByMonth(payload, ctx) {
  var month = String((payload && payload.month) || '').trim();
  if (!/^\d{4}-\d{2}$/.test(month)) throw appError('VALIDATION_ERROR', '月份格式須為 YYYY-MM');

  var user = ctx.user;
  var group = user.activeGroupId ? ctx.tables.groupById[user.activeGroupId] : null;
  var essayIndex = loadEssaysIndex();
  var targetUids = [user.uid];
  if (group) {
    for (var i = 0; i < group.memberUids.length; i++) {
      if (group.memberUids[i] !== user.uid) targetUids.push(group.memberUids[i]);
    }
  }
  var matrix = fetchEssaysMatrixSlice(essayIndex, targetUids, function (dk) {
    return dk.slice(0, 7) === month;
  });
  var allowed = {};
  allowed[month] = true;
  var essays = collectVisibleEssays(matrix, user, group, allowed, ctx.tables.userByUid);
  var dir = {};
  dir[user.uid] = user.displayName;
  for (var e = 0; e < essays.length; e++) {
    var eu = ctx.tables.userByUid[essays[e].authorUid];
    if (eu) dir[eu.uid] = eu.displayName;
  }
  var hasOlderMonths = hasOlderVisibleEssays(
    essayIndex,
    user,
    group,
    { oldestMonth: month },
    month + '-01',
    {}
  );
  return { month: month, essays: essays, memberDirectory: dir, hasOlderMonths: hasOlderMonths };
}

function handleUpdateDisplayName(payload, ctx) {
  var name = String((payload && payload.displayName) || '').trim();
  if (!name || name.length > 30) {
    throw appError('VALIDATION_ERROR', '暱稱長度須為 1～30 字元');
  }
  var now = ENV.nowMs();
  ctx.user.displayName = name;
  ctx.user.updatedAt = now;
  commitMutations({ users: [ctx.user] });
  return { displayName: name, updatedAt: now };
}

function handleSubmitEssay(payload, ctx) {
  var content = payload && typeof payload.content === 'string' ? payload.content : '';
  var wordCount = countEssayWords(content);
  if (wordCount < GAME_CONFIG.minWords) {
    throw appError('VALIDATION_ERROR', '字數需至少 ' + GAME_CONFIG.minWords + ' 字（目前 ' + wordCount + ' 字）');
  }

  var cardStyle = payload && payload.cardStyle ? String(payload.cardStyle).trim() : null;
  if (cardStyle && !VALID_CARD_STYLES[cardStyle]) {
    throw appError('VALIDATION_ERROR', '無效的便條紙款式');
  }

  var user = ctx.user;
  var target = getActiveTargetGarden(ctx.tables, user);
  if (!target.garden) {
    if (target.rolledOver) {
      throw appError('MONTH_ROLLED_OVER', '月份已切換，正在為你同步新月份花園…');
    }
    throw appError('READ_ONLY_GARDEN', '尚未建立本月活動花園，請先選擇本月主題');
  }

  var now = ENV.nowMs();
  var dayKey = target.todayKey;
  var essayIndex = loadEssaysIndex();

  // 讀取今日所需統計：本人當日列 + 若在團體則同團全部成員當日列
  var queryUids = target.group
    ? Array.from(new Set([user.uid].concat(target.group.memberUids, target.group.formerMemberUids)))
    : [user.uid];
  var todayMatrix = fetchEssaysMatrixSlice(essayIndex, queryUids, function (dk) { return dk === dayKey; });
  var myTodayList = (todayMatrix[user.uid] && todayMatrix[user.uid][dayKey]) || [];

  // 個人與團體種子額度依各自花園獨立計算（TC-A11）
  var seedsGivenToday = 0;
  if (target.group) {
    for (var i = 0; i < queryUids.length; i++) {
      var list = (todayMatrix[queryUids[i]] && todayMatrix[queryUids[i]][dayKey]) || [];
      for (var k = 0; k < list.length; k++) {
        if (list[k].groupId === target.group.groupId && list[k].reward && list[k].reward.type === 'seed') {
          seedsGivenToday += 1;
        }
      }
    }
  } else {
    for (var j = 0; j < myTodayList.length; j++) {
      if (!myTodayList[j].groupId && myTodayList[j].reward && myTodayList[j].reward.type === 'seed') {
        seedsGivenToday += 1;
      }
    }
  }

  var dailySeedCap = getDailySeedCap(target.group, GAME_CONFIG);
  var userGroupSeedsUsed = target.group ? getUserGroupSeedsUsedToday(user, dayKey) : 0;
  var targetBag = getActiveSeedBag(user, target.group ? 'group' : 'personal');
  var settled = settleEssayWrite({
    wordCount: wordCount,
    dayKey: dayKey,
    theme: target.garden.theme,
    isGroup: Boolean(target.group),
    dailySeedCap: dailySeedCap,
    seedsGivenToday: seedsGivenToday,
    userGroupSeedsUsed: userGroupSeedsUsed,
    userPity: user.pity,
    userEnergy: user.energy,
    userStreak: {
      count: user.streakCount,
      lastDay: user.streakLastDay || null,
      prevCount: user.streakPrevCount,
      prevLastDay: user.streakPrevLastDay || null
    },
    userMilestones: user.milestones,
    targetBag: targetBag,
    isFirstEssayToday: myTodayList.length === 0,
    catalogSpecies: CATALOG.species,
    config: GAME_CONFIG
  }, ENV.rng);
  var result = settled.result;

  var isPrivate = (payload && payload.isPrivate !== undefined && payload.isPrivate !== null)
    ? Boolean(payload.isPrivate)
    : !target.group;

  var rawEssay = {
    id: 'e_' + dayKey.replace(/-/g, '') + '_' + now + '_' + randId4(),
    gardenId: target.garden.gardenId,
    groupId: target.group ? target.group.groupId : '',
    content: content,
    wordCount: wordCount,
    private: isPrivate,
    cardStyle: cardStyle,
    reward: settled.reward,
    reactions: {},
    createdAt: now,
    updatedAt: now
  };

  var updatedDayList = myTodayList.concat([rawEssay]);
  // 先寫隨筆儲存格（內含 49,000 字元上限檢查，超限時不寫使用者列）
  writeEssayCell(essayIndex, dayKey, user.uid, updatedDayList);

  user.pity = settled.nextPity;
  user.energy = settled.nextEnergy;
  user.streakCount = settled.nextStreak.count;
  user.streakLastDay = settled.nextStreak.lastDay || '';
  user.streakPrevCount = settled.nextStreak.prevCount || 0;
  user.streakPrevLastDay = settled.nextStreak.prevLastDay || '';
  if (settled.addedBagSeedId) {
    targetBag[settled.addedBagSeedId] = (targetBag[settled.addedBagSeedId] || 0) + 1;
  }
  if (settled.nextGroupSeedDay !== null) {
    user.groupSeedDay = settled.nextGroupSeedDay;
    user.groupSeedsToday = settled.nextGroupSeedsToday;
  }
  for (var um = 0; um < settled.unlockedMilestones.length; um++) {
    user.milestones.push(settled.unlockedMilestones[um]);
  }
  for (var ul = 0; ul < settled.unlockedLimitedSeeds.length; ul++) {
    var limId = settled.unlockedLimitedSeeds[ul];
    user.limitedSeeds[limId] = (user.limitedSeeds[limId] || 0) + 1;
  }
  for (var ud = 0; ud < settled.unlockedDexIds.length; ud++) {
    var dexId = settled.unlockedDexIds[ud];
    if (!user.dex.includes(dexId)) user.dex.push(dexId);
  }
  user.updatedAt = now;
  commitMutations({ users: [user] });

  var days = computeUserAndGroupDays(user, target.group, Object.assign({}, todayMatrix, {
    [user.uid]: Object.assign({}, todayMatrix[user.uid] || {}, { [dayKey]: updatedDayList })
  }));

  return {
    essay: buildEssayDto(rawEssay, user.uid, dayKey, ctx.tables.userByUid),
    result: result,
    user: toUserDto(user),
    userDaysDay: days.userDays[dayKey],
    groupDaysDay: target.group ? days.groupDays[dayKey] : null
  };
}

function handleUpdateEssay(payload, ctx) {
  var essayId = String((payload && payload.essayId) || '').trim();
  var dayKey = String((payload && payload.dayKey) || '').trim();
  var authorUid = String((payload && payload.authorUid) || '').trim();
  var content = payload && typeof payload.content === 'string' ? payload.content : '';

  if (!essayId || !DAY_KEY_RE.test(dayKey) || !authorUid) {
    throw appError('VALIDATION_ERROR', '缺少隨筆定位資訊（essayId / dayKey / authorUid）');
  }
  if (authorUid !== ctx.user.uid) {
    throw appError('FORBIDDEN', '只有作者本人可以編輯自己的隨筆');
  }
  var wordCount = countEssayWords(content);
  if (wordCount === 0) {
    throw appError('VALIDATION_ERROR', '隨筆內容不可為空');
  }

  var cardStyle = payload.cardStyle;
  if (cardStyle !== undefined && cardStyle !== null && cardStyle !== '') {
    cardStyle = String(cardStyle).trim();
    if (!VALID_CARD_STYLES[cardStyle]) throw appError('VALIDATION_ERROR', '無效的便條紙款式');
  }

  var essayIndex = loadEssaysIndex();
  var cell = readSingleEssayCell(essayIndex, dayKey, authorUid);
  var targetIdx = cell.list.findIndex(function (e) { return e.id === essayId; });
  if (targetIdx === -1) throw appError('NOT_FOUND', '找不到可編輯的隨筆');

  var now = ENV.nowMs();
  var target = cell.list[targetIdx];
  target.content = content;
  target.wordCount = wordCount;
  if (payload.isPrivate !== undefined) target.private = Boolean(payload.isPrivate);
  if (cardStyle !== undefined) {
    target.cardStyle = cardStyle || null;
  }
  target.updatedAt = now;

  writeEssayCell(essayIndex, dayKey, authorUid, cell.list);

  return {
    essay: buildEssayDto(target, authorUid, dayKey, ctx.tables.userByUid),
    userDaysDay: summarizeUserEssayDay(cell.list, ctx.user.makeupDays.includes(dayKey))
  };
}

function handleSetReaction(payload, ctx) {
  var essayId = String((payload && payload.essayId) || '').trim();
  var dayKey = String((payload && payload.dayKey) || '').trim();
  var authorUid = String((payload && payload.authorUid) || '').trim();
  var reactionId = payload && payload.reactionId ? String(payload.reactionId).trim() : null;

  if (!essayId || !DAY_KEY_RE.test(dayKey) || !authorUid) {
    throw appError('VALIDATION_ERROR', '缺少隨筆定位資訊（essayId / dayKey / authorUid）');
  }
  if (reactionId && !VALID_REACTIONS[reactionId]) {
    throw appError('VALIDATION_ERROR', '無效的表情反應類型');
  }

  var essayIndex = loadEssaysIndex();
  var cell = readSingleEssayCell(essayIndex, dayKey, authorUid);
  var target = cell.list.find(function (e) { return e.id === essayId; });
  if (!target) throw appError('NOT_FOUND', '找不到該篇隨筆');

  var isMine = authorUid === ctx.user.uid;
  var inSameGroup = Boolean(target.groupId && ctx.user.activeGroupId && target.groupId === ctx.user.activeGroupId);
  if (!isMine && (!inSameGroup || target.private)) {
    throw appError('FORBIDDEN', '無權限對此隨筆進行反應');
  }
  if (target.groupId && target.private) {
    throw appError('FORBIDDEN', '團體私密隨筆不開放表情反應');
  }

  if (!target.reactions || typeof target.reactions !== 'object') target.reactions = {};
  if (!reactionId) delete target.reactions[ctx.user.uid];
  else target.reactions[ctx.user.uid] = reactionId;

  writeEssayCell(essayIndex, dayKey, authorUid, cell.list);
  return { essayId: essayId, reactions: target.reactions };
}

function handleMakeUpYesterday(payload, ctx) {
  var user = ctx.user;
  var target = getActiveTargetGarden(ctx.tables, user);
  var group = target.group;
  var now = ENV.nowMs();
  var todayKey = target.todayKey;
  var yesterdayKey = addDays(todayKey, -1);

  if (user.makeupDays.includes(yesterdayKey)) {
    throw appError('VALIDATION_ERROR', '昨天已補寫過');
  }

  var essayIndex = loadEssaysIndex();
  var cell = readSingleEssayCell(essayIndex, yesterdayKey, user.uid);
  if (cell.list.length > 0) {
    throw appError('VALIDATION_ERROR', '昨天已有隨筆紀錄，無須補寫');
  }
  if (user.energy < GAME_CONFIG.makeUpCost) {
    throw appError('INSUFFICIENT_ENERGY', '能量不足（需 ' + GAME_CONFIG.makeUpCost + ' 能量）');
  }

  var content = payload && typeof payload.content === 'string' ? payload.content : '';
  var wordCount = countEssayWords(content);
  if (wordCount < GAME_CONFIG.minWords) {
    throw appError('VALIDATION_ERROR', '字數需至少 ' + GAME_CONFIG.minWords + ' 字（目前 ' + wordCount + ' 字）');
  }

  var cardStyle = payload && payload.cardStyle ? String(payload.cardStyle).trim() : null;
  if (cardStyle && !VALID_CARD_STYLES[cardStyle]) {
    throw appError('VALIDATION_ERROR', '無效的便條紙款式');
  }

  var ownerType = group ? 'group' : 'personal';
  var ownerId = group ? group.groupId : user.uid;
  var yesterdayMonth = yesterdayKey.slice(0, 7);
  var targetGardenId = target.garden ? target.garden.gardenId : '';
  for (var gi = 0; gi < ctx.tables.gardens.length; gi++) {
    var gd = ctx.tables.gardens[gi];
    if (gd.ownerType === ownerType && gd.ownerId === ownerId && gd.month === yesterdayMonth && gd.status !== 'snapshot') {
      targetGardenId = gd.gardenId;
      break;
    }
  }

  var isPrivate = (payload && payload.isPrivate !== undefined && payload.isPrivate !== null)
    ? Boolean(payload.isPrivate)
    : !group;

  var rawEssay = {
    id: 'e_' + yesterdayKey.replace(/-/g, '') + '_' + now + '_' + randId4(),
    gardenId: targetGardenId,
    groupId: group ? group.groupId : '',
    content: content,
    wordCount: wordCount,
    private: isPrivate,
    cardStyle: cardStyle,
    reward: null,
    reactions: {},
    createdAt: now,
    updatedAt: now
  };

  var updatedDayList = cell.list.concat([rawEssay]);
  // 先寫隨筆儲存格（內含 49,000 字元上限檢查，超限時不扣能量）
  writeEssayCell(essayIndex, yesterdayKey, user.uid, updatedDayList);

  user.energy -= GAME_CONFIG.makeUpCost;
  user.makeupDays.push(yesterdayKey);
  var streakInput = {
    count: user.streakCount,
    lastDay: user.streakLastDay || null,
    prevCount: user.streakPrevCount,
    prevLastDay: user.streakPrevLastDay || null
  };
  var bridgedPreviousStreak = hasStreakBrokenYesterday(streakInput, todayKey);
  var repaired = repairStreakOnMakeUp(streakInput, todayKey);
  user.streakCount = repaired.count;
  user.streakLastDay = repaired.lastDay || '';
  user.streakPrevCount = repaired.prevCount || 0;
  user.streakPrevLastDay = repaired.prevLastDay || '';
  user.updatedAt = now;

  var mutatedGroups = [];
  if (group && !group.makeupDays.includes(yesterdayKey)) {
    group.makeupDays.push(yesterdayKey);
    group.updatedAt = now;
    mutatedGroups.push(group);
  }
  commitMutations({ users: [user], groups: mutatedGroups });

  var yMatrix = {};
  if (group) {
    var queryUids = Array.from(new Set([user.uid].concat(group.memberUids, group.formerMemberUids)));
    yMatrix = fetchEssaysMatrixSlice(essayIndex, queryUids, function (dk) { return dk === yesterdayKey; });
  }
  yMatrix[user.uid] = Object.assign({}, yMatrix[user.uid] || {}, { [yesterdayKey]: updatedDayList });
  var days = computeUserAndGroupDays(user, group, yMatrix);

  var userDto = toUserDto(user);
  return {
    essay: buildEssayDto(rawEssay, user.uid, yesterdayKey, ctx.tables.userByUid),
    user: userDto,
    streak: userDto.streak,
    yesterdayKey: yesterdayKey,
    bridgedPreviousStreak: bridgedPreviousStreak,
    userDaysDay: days.userDays[yesterdayKey],
    groupDaysDay: group ? days.groupDays[yesterdayKey] : null
  };
}

function handlePlantSeed(payload, ctx) {
  var gardenId = String((payload && payload.gardenId) || '').trim();
  var speciesId = String((payload && payload.speciesId) || '').trim();
  var isLimited = Boolean(payload && payload.isLimited);
  var garden = assertGardenAccess(ctx.tables, ctx.user, gardenId);

  if (garden.status !== 'active') throw appError('READ_ONLY_GARDEN', '封存或快照區域無法種植新植物');
  assertGardenInteractive(ctx.tables, garden);
  var coords = assertPlaceableCoords(garden, payload && payload.x, payload && payload.y);

  var sp = SPECIES_MAP[speciesId];
  if (!sp) throw appError('SEED_NOT_FOUND', '找不到該植物品種');
  var bag = isLimited ? ctx.user.limitedSeeds : getActiveSeedBag(ctx.user, garden);
  if (!bag[speciesId] || bag[speciesId] <= 0) {
    throw appError('SEED_NOT_FOUND', '沒有該品種的種子');
  }

  bag[speciesId] -= 1;
  if (bag[speciesId] <= 0) delete bag[speciesId];

  var group = garden.ownerType === 'group' ? ctx.tables.groupById[garden.ownerId] : null;
  var memberCount = group ? group.memberUids.length : 1;
  var reqDays = isLimited ? 1 : calcRequiredDays(sp.requiredDays, memberCount, GAME_CONFIG);
  var now = ENV.nowMs();
  var tz = group ? group.timezone : ctx.user.timezone;
  var pid = makeId('plant_', now);

  var plant = {
    id: pid,
    speciesId: speciesId,
    x: coords.nx,
    y: coords.ny,
    plantedBy: ctx.user.uid,
    plantedDay: getGameDayKey(now, tz, GAME_CONFIG.dayBoundaryHour),
    plantedAt: now,
    requiredDays: reqDays,
    limited: isLimited,
    finalStage: isLimited ? 'grown' : null,
    hadWilt: false,
    finalLevel: isLimited ? 5 : null,
    frozen: null
  };

  garden.items.plants[pid] = plant;
  garden.updatedAt = now;
  ctx.user.updatedAt = now;

  commitMutations({ gardens: [garden], users: [ctx.user] });

  return { plant: plant, user: toUserDto(ctx.user) };
}

// 預取指定花園未定案植物所需的單次 essays 切片，避免擴地迴圈 N+1 重複讀表
function buildGardenPlantEvalResolver(garden, tables, fallbackUser, nowMs, candidatePlants) {
  var group = garden.ownerType === 'group' ? tables.groupById[garden.ownerId] : null;
  var tz = group ? group.timezone : fallbackUser.timezone;
  var todayKey = getGameDayKey(nowMs, tz, GAME_CONFIG.dayBoundaryHour);

  var minPlantedDay = null;
  var ownerUids = [];
  var plantsToCheck = candidatePlants || Object.values((garden.items && garden.items.plants) || {});
  for (var i = 0; i < plantsToCheck.length; i++) {
    var p = plantsToCheck[i];
    if (!p || p.finalStage) continue;
    if (!minPlantedDay || p.plantedDay < minPlantedDay) minPlantedDay = p.plantedDay;
    if (p.plantedBy && !ownerUids.includes(p.plantedBy)) ownerUids.push(p.plantedBy);
  }

  var matrix = null;
  var groupDays = null;
  var userDaysByUid = {};
  if (minPlantedDay) {
    var essayIndex = loadEssaysIndex();
    var targetUids = group
      ? Array.from(new Set(group.memberUids.concat(group.formerMemberUids)))
      : (ownerUids.length ? ownerUids : [fallbackUser.uid]);
    matrix = fetchEssaysMatrixSlice(essayIndex, targetUids, function (dk) { return dk >= minPlantedDay; });
    if (group) {
      groupDays = computeUserAndGroupDays(fallbackUser, group, matrix).groupDays;
    }
  }

  return function (plant) {
    if (plant.finalStage) {
      return evaluatePlantState(plant, {}, todayKey, garden.ownerType);
    }
    var daysMap;
    if (group) {
      daysMap = groupDays;
    } else {
      var owner = tables.userByUid[plant.plantedBy] || fallbackUser;
      if (!userDaysByUid[owner.uid]) {
        userDaysByUid[owner.uid] = computeUserAndGroupDays(owner, null, matrix).userDays;
      }
      daysMap = userDaysByUid[owner.uid];
    }
    return evaluatePlantState(plant, daysMap, todayKey, garden.ownerType);
  };
}

function resolveGardenPlantEvalState(plant, garden, tables, user, nowMs) {
  return buildGardenPlantEvalResolver(garden, tables, user, nowMs, [plant])(plant);
}

function assertPlaceableCoords(garden, rawX, rawY, ignoreItemId) {
  var coords = assertValidCoords(garden, rawX, rawY);
  if (isCellForbidden(garden, coords.nx, coords.ny, GAME_CONFIG)) {
    throw appError('VALIDATION_ERROR', '此位置禁止擺放物件');
  }
  if (isCellOccupied(garden, coords.nx, coords.ny, ignoreItemId)) {
    throw appError('CELL_OCCUPIED', '此位置已經有植物或裝飾，不能重疊擺放');
  }
  return coords;
}

function handleClearDeadPlant(payload, ctx) {
  var gardenId = String((payload && payload.gardenId) || '').trim();
  var plantId = String((payload && payload.plantId) || '').trim();
  var garden = assertGardenAccess(ctx.tables, ctx.user, gardenId);

  if (garden.status === 'snapshot') throw appError('READ_ONLY_GARDEN', '唯讀快照無法修改');
  var plant = garden.items.plants[plantId];
  if (!plant) throw appError('NOT_FOUND', '找不到該株植物');

  var now = ENV.nowMs();
  var evalState = resolveGardenPlantEvalState(plant, garden, ctx.tables, ctx.user, now);

  if (evalState.stage !== 'dead') throw appError('VALIDATION_ERROR', '只有已死亡的枯枝可以清除');
  if (ctx.user.energy < GAME_CONFIG.clearWitheredCost) {
    throw appError('INSUFFICIENT_ENERGY', '能量不足（需要 ' + GAME_CONFIG.clearWitheredCost + ' 能量）');
  }

  ctx.user.energy -= GAME_CONFIG.clearWitheredCost;
  ctx.user.updatedAt = now;
  delete garden.items.plants[plantId];
  garden.updatedAt = now;

  commitMutations({ gardens: [garden], users: [ctx.user] });

  return { plantId: plantId, energy: ctx.user.energy };
}

function handleStorePlant(payload, ctx) {
  var gardenId = String((payload && payload.gardenId) || '').trim();
  var plantId = String((payload && payload.plantId) || '').trim();
  var garden = assertGardenAccess(ctx.tables, ctx.user, gardenId);

  if (garden.status === 'snapshot') throw appError('READ_ONLY_GARDEN', '唯讀快照無法修改');
  var plant = garden.items.plants[plantId];
  if (!plant) throw appError('NOT_FOUND', '找不到該株植物');
  if (plant.plantedBy !== ctx.user.uid) throw appError('FORBIDDEN', '只能收回自己種植的植物');

  var now = ENV.nowMs();
  var evalState = resolveGardenPlantEvalState(plant, garden, ctx.tables, ctx.user, now);
  if (!canStorePlant(plant, evalState, garden, ctx.user.uid)) {
    throw appError('VALIDATION_ERROR', '只有已完全長成的植物可以收回背包');
  }

  if (!ctx.user.backpack || typeof ctx.user.backpack !== 'object') {
    ctx.user.backpack = { plants: {}, decor: {} };
  }
  var stored = {
    id: plant.id,
    speciesId: plant.speciesId,
    plantedBy: plant.plantedBy,
    plantedDay: plant.plantedDay,
    plantedAt: plant.plantedAt,
    requiredDays: plant.requiredDays,
    limited: Boolean(plant.limited),
    finalStage: 'grown',
    hadWilt: Boolean(evalState.hadWilt),
    finalLevel: 5,
    flipped: Boolean(plant.flipped),
    frozen: null,
    month: garden.month,
    originGardenId: garden.gardenId
  };

  delete garden.items.plants[plantId];
  ctx.user.backpack.plants[plantId] = stored;
  garden.updatedAt = now;
  ctx.user.updatedAt = now;

  commitMutations({ gardens: [garden], users: [ctx.user] });
  return { plantId: plantId, backpack: ctx.user.backpack };
}

function handlePlaceStoredPlant(payload, ctx) {
  var gardenId = String((payload && payload.gardenId) || '').trim();
  var plantId = String((payload && payload.plantId) || '').trim();
  var garden = assertGardenAccess(ctx.tables, ctx.user, gardenId);

  if (garden.status === 'snapshot') throw appError('READ_ONLY_GARDEN', '唯讀快照無法佈置');
  assertGardenInteractive(ctx.tables, garden);
  var bp = ctx.user.backpack && ctx.user.backpack.plants ? ctx.user.backpack.plants : {};
  var stored = bp[plantId];
  if (!stored) throw appError('NOT_FOUND', '背包中找不到該株植物');
  if (!canPlaceStoredPlant(stored, garden)) {
    throw appError('VALIDATION_ERROR', '此植物僅限擺放回原本所屬月份的同一座島嶼');
  }

  var coords = assertPlaceableCoords(garden, payload && payload.x, payload && payload.y);
  var now = ENV.nowMs();
  var placed = {
    id: stored.id,
    speciesId: stored.speciesId,
    x: coords.nx,
    y: coords.ny,
    plantedBy: ctx.user.uid,
    plantedDay: stored.plantedDay,
    plantedAt: stored.plantedAt,
    requiredDays: stored.requiredDays,
    limited: Boolean(stored.limited),
    finalStage: 'grown',
    hadWilt: Boolean(stored.hadWilt),
    finalLevel: 5,
    flipped: Boolean(stored.flipped),
    frozen: null
  };

  delete bp[plantId];
  garden.items.plants[placed.id] = placed;
  garden.updatedAt = now;
  ctx.user.updatedAt = now;

  commitMutations({ gardens: [garden], users: [ctx.user] });
  return { plant: placed, backpack: ctx.user.backpack };
}

function handleStoreDecor(payload, ctx) {
  var gardenId = String((payload && payload.gardenId) || '').trim();
  var decorId = String((payload && payload.decorId) || '').trim();
  var garden = assertGardenAccess(ctx.tables, ctx.user, gardenId);

  var dec = garden.items.decor[decorId];
  if (!dec) throw appError('NOT_FOUND', '找不到該裝飾');
  if (dec.placedBy !== ctx.user.uid) throw appError('FORBIDDEN', '只能收回自己擺放的裝飾');

  var group = garden.ownerType === 'group' ? ctx.tables.groupById[garden.ownerId] : null;
  var tz = group ? group.timezone : ctx.user.timezone;
  var now = ENV.nowMs();
  var currentMonth = getGameDayKey(now, tz, GAME_CONFIG.dayBoundaryHour).slice(0, 7);
  if (!canStoreDecor(dec, garden, currentMonth, ctx.user.uid)) {
    throw appError('VALIDATION_ERROR', '只有當月經營中島嶼上的裝飾品可以收回背包');
  }

  if (!ctx.user.backpack || typeof ctx.user.backpack !== 'object') {
    ctx.user.backpack = { plants: {}, decor: {} };
  }
  ctx.user.backpack.decor[dec.itemId] = (ctx.user.backpack.decor[dec.itemId] || 0) + 1;
  delete garden.items.decor[decorId];
  garden.updatedAt = now;
  ctx.user.updatedAt = now;

  commitMutations({ gardens: [garden], users: [ctx.user] });
  return { decorId: decorId, itemId: dec.itemId, backpack: ctx.user.backpack };
}

function handlePlaceStoredDecor(payload, ctx) {
  var gardenId = String((payload && payload.gardenId) || '').trim();
  var itemId = String((payload && payload.itemId) || '').trim();
  var garden = assertGardenAccess(ctx.tables, ctx.user, gardenId);

  if (garden.status === 'snapshot') throw appError('READ_ONLY_GARDEN', '唯讀快照無法佈置');
  assertGardenInteractive(ctx.tables, garden);
  var decorBag = ctx.user.backpack && ctx.user.backpack.decor ? ctx.user.backpack.decor : {};
  if (!decorBag[itemId] || decorBag[itemId] <= 0) {
    throw appError('NOT_FOUND', '背包中沒有該裝飾品');
  }
  var item = DECOR_MAP[itemId];
  if (!item) throw appError('NOT_FOUND', '找不到該裝飾商品');
  var avail = getDecorAvailability(item, garden, CATALOG.themes);
  if (!avail.unlocked) throw appError('VALIDATION_ERROR', avail.reason);

  var coords = assertPlaceableCoords(garden, payload && payload.x, payload && payload.y);
  var now = ENV.nowMs();
  var did = makeId('decor_', now);
  var decor = { id: did, itemId: itemId, x: coords.nx, y: coords.ny, placedBy: ctx.user.uid, placedAt: now };

  decorBag[itemId] -= 1;
  if (decorBag[itemId] <= 0) delete decorBag[itemId];
  garden.items.decor[did] = decor;
  garden.updatedAt = now;
  ctx.user.updatedAt = now;

  commitMutations({ gardens: [garden], users: [ctx.user] });
  return { decor: decor, backpack: ctx.user.backpack };
}

function handleBuyAndPlaceDecor(payload, ctx) {
  var gardenId = String((payload && payload.gardenId) || '').trim();
  var itemId = String((payload && payload.itemId) || '').trim();
  var garden = assertGardenAccess(ctx.tables, ctx.user, gardenId);

  if (garden.status === 'snapshot') throw appError('READ_ONLY_GARDEN', '唯讀快照無法佈置');
  assertGardenInteractive(ctx.tables, garden);
  var item = DECOR_MAP[itemId];
  if (!item) throw appError('NOT_FOUND', '找不到該裝飾商品');
  var avail = getDecorAvailability(item, garden, CATALOG.themes);
  if (!avail.unlocked) throw appError('VALIDATION_ERROR', avail.reason);
  if (ctx.user.energy < item.cost) {
    throw appError('INSUFFICIENT_ENERGY', '能量不足（需要 ' + item.cost + ' 能量）');
  }
  var coords = assertPlaceableCoords(garden, payload && payload.x, payload && payload.y);

  var now = ENV.nowMs();
  var did = makeId('decor_', now);
  var decor = { id: did, itemId: itemId, x: coords.nx, y: coords.ny, placedBy: ctx.user.uid, placedAt: now };

  ctx.user.energy -= item.cost;
  ctx.user.updatedAt = now;
  garden.items.decor[did] = decor;
  garden.updatedAt = now;

  commitMutations({ gardens: [garden], users: [ctx.user] });

  return { decor: decor, energy: ctx.user.energy };
}

function handleRemoveDecor(payload, ctx) {
  var gardenId = String((payload && payload.gardenId) || '').trim();
  var decorId = String((payload && payload.decorId) || '').trim();
  var garden = assertGardenAccess(ctx.tables, ctx.user, gardenId);

  if (garden.status === 'snapshot') throw appError('READ_ONLY_GARDEN', '唯讀快照無法修改');
  var dec = garden.items.decor[decorId];
  if (!dec) throw appError('NOT_FOUND', '找不到該裝飾');
  if (dec.placedBy !== ctx.user.uid) throw appError('FORBIDDEN', '只能拆除自己擺放的裝飾');

  delete garden.items.decor[decorId];
  garden.updatedAt = ENV.nowMs();
  commitMutations({ gardens: [garden] });

  return { decorId: decorId };
}

function handleMoveGridItem(payload, ctx) {
  var gardenId = String((payload && payload.gardenId) || '').trim();
  var kind = String((payload && payload.kind) || '').trim();
  var itemId = String((payload && payload.itemId) || '').trim();
  if (kind !== 'plant' && kind !== 'decor') throw appError('VALIDATION_ERROR', '無效的物件類型');

  var garden = assertGardenAccess(ctx.tables, ctx.user, gardenId);
  if (garden.status === 'snapshot') throw appError('READ_ONLY_GARDEN', '唯讀快照無法移動');

  var bucket = kind === 'plant' ? garden.items.plants : garden.items.decor;
  var obj = bucket[itemId];
  if (!obj) throw appError('NOT_FOUND', '找不到要移動的物件');
  var ownerField = kind === 'plant' ? 'plantedBy' : 'placedBy';
  if (obj[ownerField] !== ctx.user.uid) {
    throw appError('FORBIDDEN', kind === 'plant' ? '只能移動自己種植的植物' : '只能移動自己擺放的裝飾');
  }

  var coords = assertPlaceableCoords(garden, payload && payload.newX, payload && payload.newY, itemId);

  obj.x = coords.nx;
  obj.y = coords.ny;
  garden.updatedAt = ENV.nowMs();
  commitMutations({ gardens: [garden] });

  return { kind: kind, itemId: itemId, x: coords.nx, y: coords.ny };
}

function handleFlipGridItem(payload, ctx) {
  var gardenId = String((payload && payload.gardenId) || '').trim();
  var kind = String((payload && payload.kind) || '').trim();
  var itemId = String((payload && payload.itemId) || '').trim();
  if (kind !== 'plant' && kind !== 'decor') throw appError('VALIDATION_ERROR', '無效的物件類型');
  if (!payload || typeof payload.flipped !== 'boolean') {
    throw appError('VALIDATION_ERROR', '缺少有效的方向參數');
  }

  var garden = assertGardenAccess(ctx.tables, ctx.user, gardenId);
  if (garden.status === 'snapshot') throw appError('READ_ONLY_GARDEN', '唯讀快照無法修改');

  var bucket = kind === 'plant' ? garden.items.plants : garden.items.decor;
  var obj = bucket[itemId];
  if (!obj) throw appError('NOT_FOUND', '找不到要調整方向的物件');
  var ownerField = kind === 'plant' ? 'plantedBy' : 'placedBy';
  if (obj[ownerField] !== ctx.user.uid) {
    throw appError('FORBIDDEN', kind === 'plant' ? '只能調整自己種植的植物方向' : '只能調整自己擺放的裝飾方向');
  }

  obj.flipped = payload.flipped;
  garden.updatedAt = ENV.nowMs();
  commitMutations({ gardens: [garden] });

  return { kind: kind, itemId: itemId, flipped: Boolean(obj.flipped) };
}

function handleDecomposeSeed(payload, ctx) {
  var speciesId = String((payload && payload.speciesId) || '').trim();
  var rawCount = payload && payload.count !== undefined ? payload.count : 1;
  var count = parseStrictInt(rawCount);
  if (count === null || count < 1) throw appError('VALIDATION_ERROR', '分解數量必須為正整數');

  var pool = payload && payload.pool ? String(payload.pool).trim() : (ctx.user.activeGroupId ? 'group' : 'personal');
  if (pool !== 'personal' && pool !== 'group') throw appError('VALIDATION_ERROR', '無效的種子袋類型');

  var sp = SPECIES_MAP[speciesId];
  if (!sp) throw appError('SEED_NOT_FOUND', '找不到該植物品種');
  var bag = getActiveSeedBag(ctx.user, pool);
  var owned = bag[speciesId] || 0;
  if (owned < count) throw appError('SEED_NOT_FOUND', '種子數量不足');

  var gain = (GAME_CONFIG.decomposeEnergy[sp.rarity] || 2) * count;
  bag[speciesId] = owned - count;
  if (bag[speciesId] <= 0) delete bag[speciesId];
  ctx.user.energy += gain;
  ctx.user.updatedAt = ENV.nowMs();

  commitMutations({ users: [ctx.user] });
  return {
    energy: ctx.user.energy,
    seeds: ctx.user.seeds,
    groupSeeds: ctx.user.groupSeeds || {},
    pool: pool
  };
}

function handleExpandGarden(payload, ctx) {
  var gardenId = String((payload && payload.gardenId) || '').trim();
  var garden = assertGardenAccess(ctx.tables, ctx.user, gardenId);

  if (garden.status !== 'active') throw appError('READ_ONLY_GARDEN', '只有當月活動區域可以擴地');
  assertGardenInteractive(ctx.tables, garden);

  var grp = garden.ownerType === 'group' ? ctx.tables.groupById[garden.ownerId] : null;
  var peakMembers = grp ? Math.max(Number(grp.peakMemberCount || 0), (grp.memberUids && grp.memberUids.length) || 1) : 1;
  var cost = getExpansionCost(garden.ownerType, garden.expansions, peakMembers, GAME_CONFIG);
  if (garden.size >= 9 || cost === null) {
    throw appError('VALIDATION_ERROR', '已達最大土地尺寸（9×9）');
  }
  if (ctx.user.energy < cost) {
    throw appError('INSUFFICIENT_ENERGY', '能量不足（需要 ' + cost + ' 能量）');
  }

  var now = ENV.nowMs();
  var nextSize = garden.size + 1;
  var nextProbe = { theme: garden.theme, size: nextSize };
  var forbiddenPlants = Object.values((garden.items && garden.items.plants) || {}).filter(function (pl) {
    return pl && isCellForbidden(nextProbe, pl.x, pl.y, GAME_CONFIG);
  });
  var evalResolver = buildGardenPlantEvalResolver(garden, ctx.tables, ctx.user, now, forbiddenPlants);
  var recall = applyForbiddenExpansionRecall({
    region: garden,
    nextSize: nextSize,
    usersByUid: ctx.tables.userByUid,
    config: GAME_CONFIG,
    nowMs: now,
    resolvePlantEvalState: evalResolver
  });

  ctx.user.energy -= cost;
  ctx.user.updatedAt = now;
  garden.expansions += 1;
  garden.size = nextSize;
  garden.updatedAt = now;

  var mutatedUsers = [ctx.user];
  for (var i = 0; i < recall.touchedUids.length; i++) {
    var tu = ctx.tables.userByUid[recall.touchedUids[i]];
    if (tu && tu.uid !== ctx.user.uid) mutatedUsers.push(tu);
  }
  commitMutations({ gardens: [garden], users: mutatedUsers });

  return {
    garden: toGardenDto(garden),
    energy: ctx.user.energy,
    backpack: ctx.user.backpack,
    recallSummary: {
      recalledDecor: recall.recalledDecor,
      recalledPlants: recall.recalledPlants,
      relocatedPlants: recall.relocatedPlants,
      clearedDeadPlants: recall.clearedDeadPlants
    }
  };
}

function handleCreateGroup(payload, ctx) {
  if (ctx.user.activeGroupId) {
    throw appError('VALIDATION_ERROR', '你已經在團體花園中，請先退出再建團');
  }
  var now = ENV.nowMs();
  var tz = ctx.user.timezone || 'Asia/Taipei';
  var todayKey = getGameDayKey(now, tz, GAME_CONFIG.dayBoundaryHour);
  if (!canCreateGroupToday(ctx.user, todayKey)) {
    throw appError('VALIDATION_ERROR', '今日已退出過團體，請於明日（凌晨 ' + GAME_CONFIG.dayBoundaryHour + ':00 後）再建立新團體');
  }
  var theme = String((payload && payload.theme) || 'forest').trim();
  if (!VALID_THEMES[theme]) throw appError('VALIDATION_ERROR', '無效的花園主題');
  var name = String((payload && payload.name) || '').trim() || '晨光共筆花園';
  if (name.length > 30) throw appError('VALIDATION_ERROR', '團體名稱不可超過 30 字元');

  var archivedGardens = archiveActivePersonalGardens(ctx.tables, ctx.user.uid, now);
  var gardenUpdates = archivedGardens.slice();

  var isTest = isTestUid(ctx.user.uid);
  var grpId = makeId(isTest ? 'grp_test_' : 'grp_', now);
  var code = generateUniqueInviteCode(ctx.tables);
  var newGroup = {
    rowIdx: ctx.tables.nextGroupRow,
    groupId: grpId,
    name: name,
    ownerUid: ctx.user.uid,
    status: 'active',
    inviteCode: code,
    memberUids: [ctx.user.uid],
    formerMemberUids: [],
    timezone: tz,
    themeVoteMonth: '',
    themeVotes: {},
    makeupDays: [],
    createdAt: now,
    updatedAt: now,
    peakMemberCount: 1
  };
  ctx.tables.nextGroupRow += 1;

  var newGarden = buildGardenRecord(ctx.tables, {
    ownerType: 'group',
    ownerId: grpId,
    prefixUid: ctx.user.uid,
    month: todayKey.slice(0, 7),
    theme: theme,
    nowMs: now
  });
  gardenUpdates.push(newGarden);

  ctx.user.activeGroupId = grpId;
  ctx.user.groupSeeds = {};
  ctx.user.updatedAt = now;

  commitMutations({ groups: [newGroup], gardens: gardenUpdates, users: [ctx.user] });

  return {
    group: toGroupDto(newGroup),
    garden: toGardenDto(newGarden),
    archivedPersonalGardenId: archivedGardens.length ? archivedGardens[0].gardenId : null
  };
}

function handleJoinGroup(payload, ctx) {
  if (ctx.user.activeGroupId) {
    throw appError('VALIDATION_ERROR', '你已經在團體花園中，請先退出後再加入其他團體');
  }
  var code = String((payload && payload.inviteCode) || '').trim().toUpperCase();
  if (!code) throw appError('INVITE_NOT_FOUND', '請輸入邀請碼');

  var group = ctx.tables.groups.find(function (g) {
    return g.status === 'active' && g.inviteCode === code;
  });
  if (!group) throw appError('INVITE_NOT_FOUND', '找不到此邀請碼或團體已解散');

  var alreadyIn = group.memberUids.includes(ctx.user.uid);
  if (!alreadyIn && group.memberUids.length >= GAME_CONFIG.maxGroupMembers) {
    throw appError('GROUP_FULL', '該團體人數已滿（上限 ' + GAME_CONFIG.maxGroupMembers + ' 人）');
  }

  var now = ENV.nowMs();
  var gardenUpdates = archiveActivePersonalGardens(ctx.tables, ctx.user.uid, now);

  if (!alreadyIn) group.memberUids.push(ctx.user.uid);
  group.formerMemberUids = group.formerMemberUids.filter(function (id) { return id !== ctx.user.uid; });
  group.peakMemberCount = Math.max(Number(group.peakMemberCount || 0), group.memberUids.length);
  group.updatedAt = now;
  ctx.user.activeGroupId = group.groupId;
  ctx.user.groupSeeds = {};
  ctx.user.updatedAt = now;

  var essayIndex = loadEssaysIndex();
  var state = computeBootstrapState(ctx.tables, essayIndex, ctx.user, 2, now);
  var groupUpdates = [group];
  if (state.needsWriteback) {
    var wb = collectBootstrapWritebackMutations(ctx.tables, state, now);
    groupUpdates = groupUpdates.concat(wb.groups);
    gardenUpdates = gardenUpdates.concat(wb.gardens);
  }
  commitMutations({ groups: groupUpdates, gardens: gardenUpdates, users: [ctx.user] });
  var res = finalizeBootstrapResponse(ctx.tables, ctx.user, state);

  return {
    group: res.group,
    gardens: res.gardens,
    groupDays: res.groupDays,
    memberDirectory: res.memberDirectory,
    groupMemberSummaries: res.groupMemberSummaries
  };
}

function handleLeaveGroup(payload, ctx) {
  if (!ctx.user.activeGroupId) throw appError('VALIDATION_ERROR', '目前不在團體花園中');

  var group = ctx.tables.groupById[ctx.user.activeGroupId];
  if (!group) throw appError('NOT_FOUND', '找不到目前所屬團體');

  var now = ENV.nowMs();
  var pToday = getGameDayKey(now, ctx.user.timezone, GAME_CONFIG.dayBoundaryHour);
  var pMonth = pToday.slice(0, 7);
  var myPersonalGardens = ctx.tables.gardens.filter(function (g) {
    return g.ownerType === 'personal' && g.ownerId === ctx.user.uid;
  });
  var resumed = findResumablePersonalRegion(myPersonalGardens, pMonth);
  var newTheme = '';
  if (!resumed) {
    newTheme = String((payload && payload.newPersonalTheme) || 'flowerbed').trim();
    if (!VALID_THEMES[newTheme]) throw appError('VALIDATION_ERROR', '無效的花園主題');
  }

  var activeGroupGarden = ctx.tables.gardens.find(function (g) {
    return g.ownerType === 'group' && g.ownerId === group.groupId && g.status === 'active';
  });

  var isTest = isTestUid(ctx.user.uid);
  var gardenUpdates = [];
  var snapshotGarden = null;

  if (activeGroupGarden) {
    var essayIndex = loadEssaysIndex();
    var allUids = Array.from(new Set(group.memberUids.concat(group.formerMemberUids)));
    var gToday = getGameDayKey(now, group.timezone, GAME_CONFIG.dayBoundaryHour);
    var minDay = findMinEvalDayKey([activeGroupGarden], gToday);
    var matrix = fetchEssaysMatrixSlice(essayIndex, allUids, function (dk) { return dk >= minDay; });
    var days = computeUserAndGroupDays(ctx.user, group, matrix);

    var frozenPlants = {};
    var plantsList = Object.values(activeGroupGarden.items.plants || {});
    for (var i = 0; i < plantsList.length; i++) {
      var p = plantsList[i];
      var ev = evaluatePlantState(p, days.groupDays, gToday, 'group');
      frozenPlants[p.id] = Object.assign({}, p, {
        frozen: {
          stage: ev.stage,
          progress: ev.progress,
          level: ev.level,
          hadWilt: Boolean(ev.hadWilt),
          isPerfect: Boolean(ev.isPerfect)
        }
      });
    }

    snapshotGarden = buildGardenRecord(ctx.tables, {
      prefix: isTest ? 'snap_test_' : 'snap_',
      ownerType: 'personal',
      ownerId: ctx.user.uid,
      month: activeGroupGarden.month,
      theme: activeGroupGarden.theme,
      status: 'snapshot',
      snapshotName: group.name + '（快照）',
      size: activeGroupGarden.size,
      expansions: activeGroupGarden.expansions,
      items: {
        plants: frozenPlants,
        decor: JSON.parse(JSON.stringify(activeGroupGarden.items.decor || {}))
      },
      nowMs: now
    });
    gardenUpdates.push(snapshotGarden);
  }

  group.memberUids = group.memberUids.filter(function (id) { return id !== ctx.user.uid; });
  if (!group.formerMemberUids.includes(ctx.user.uid)) {
    group.formerMemberUids.push(ctx.user.uid);
  }
  if (group.memberUids.length === 0) {
    group.status = 'archived';
    group.inviteCode = '';
  }
  group.updatedAt = now;

  var targetPersonalGarden;
  var resumedExisting = false;
  if (resumed) {
    resumed.status = 'active';
    resumed.updatedAt = now;
    targetPersonalGarden = resumed;
    resumedExisting = true;
    gardenUpdates.push(resumed);
  } else {
    targetPersonalGarden = buildGardenRecord(ctx.tables, {
      ownerType: 'personal',
      ownerId: ctx.user.uid,
      month: pMonth,
      theme: newTheme,
      nowMs: now
    });
    gardenUpdates.push(targetPersonalGarden);
  }

  var groupGardenIds = {};
  for (var gg = 0; gg < ctx.tables.gardens.length; gg++) {
    var gdItem = ctx.tables.gardens[gg];
    if (gdItem.ownerType === 'group' && gdItem.ownerId === group.groupId) {
      groupGardenIds[gdItem.gardenId] = true;
    }
  }
  ctx.user.activeGroupId = '';
  ctx.user.groupSeeds = {};
  purgeGroupBackpackPlants(ctx.user.backpack, groupGardenIds);
  ctx.user.lastLeftGroupDay = pToday;
  ctx.user.updatedAt = now;

  commitMutations({ groups: [group], gardens: gardenUpdates, users: [ctx.user] });

  return {
    snapshotGarden: snapshotGarden ? toGardenDto(snapshotGarden) : null,
    newPersonalGarden: toGardenDto(targetPersonalGarden),
    resumedPersonalGarden: resumedExisting,
    user: toUserDto(ctx.user)
  };
}

function handleCastThemeVote(payload, ctx) {
  var groupId = String((payload && payload.groupId) || '').trim();
  var theme = String((payload && payload.theme) || '').trim();
  if (!VALID_THEMES[theme]) throw appError('VALIDATION_ERROR', '無效的花園主題');
  var group = ctx.tables.groupById[groupId];
  if (!group) throw appError('NOT_FOUND', '找不到指定團體');
  if (!ctx.user.activeGroupId || group.groupId !== ctx.user.activeGroupId || !group.memberUids.includes(ctx.user.uid)) {
    throw appError('FORBIDDEN', '非該團體現任成員無法投票');
  }

  var now = ENV.nowMs();
  var gToday = getGameDayKey(now, group.timezone, GAME_CONFIG.dayBoundaryHour);
  if (!isThemeVoteWindowOpen(gToday)) {
    throw appError('VALIDATION_ERROR', '僅於每月最後 3 天開放下個月主題投票');
  }

  var nextMonth = addDays(gToday, 3).slice(0, 7);
  if (group.themeVoteMonth !== nextMonth) {
    group.themeVoteMonth = nextMonth;
    group.themeVotes = {};
  }
  group.themeVotes[ctx.user.uid] = theme;
  group.updatedAt = now;

  commitMutations({ groups: [group] });
  return { themeVoteMonth: group.themeVoteMonth, themeVotes: group.themeVotes };
}

function handleStartNewMonthGarden(payload, ctx) {
  if (ctx.user.activeGroupId) {
    throw appError('VALIDATION_ERROR', '團體花園換月會依投票自動定案，不可手動建立個人區域');
  }
  var theme = String((payload && payload.theme) || '').trim();
  if (!VALID_THEMES[theme]) throw appError('VALIDATION_ERROR', '無效的花園主題');

  var now = ENV.nowMs();
  var todayKey = getGameDayKey(now, ctx.user.timezone, GAME_CONFIG.dayBoundaryHour);
  var currentMonth = todayKey.slice(0, 7);
  var gardenUpdates = archiveActivePersonalGardens(ctx.tables, ctx.user.uid, now, currentMonth);

  var newGarden = buildGardenRecord(ctx.tables, {
    ownerType: 'personal',
    ownerId: ctx.user.uid,
    month: currentMonth,
    theme: theme,
    nowMs: now
  });
  gardenUpdates.push(newGarden);

  commitMutations({ gardens: gardenUpdates });
  return { garden: toGardenDto(newGarden) };
}

function handleBuyBgTheme(payload, ctx) {
  var themeId = String((payload && payload.themeId) || '').trim();
  var theme = BG_THEME_MAP[themeId];
  if (!theme) throw appError('NOT_FOUND', '找不到該天候背景商品');

  var user = ctx.user;
  if (!Array.isArray(user.unlockedBgThemes)) user.unlockedBgThemes = ['morning'];
  if (!user.unlockedBgThemes.includes('morning')) user.unlockedBgThemes.unshift('morning');

  var now = ENV.nowMs();
  if (user.unlockedBgThemes.includes(themeId)) {
    return {
      alreadyOwned: true,
      energy: user.energy,
      unlockedBgThemes: user.unlockedBgThemes
    };
  }

  if (user.energy < theme.cost) {
    throw appError('INSUFFICIENT_ENERGY', '能量不足（需要 ' + theme.cost + ' 能量）');
  }

  user.energy -= theme.cost;
  user.unlockedBgThemes.push(themeId);
  user.updatedAt = now;
  commitMutations({ users: [user] });

  return {
    alreadyOwned: false,
    energy: user.energy,
    unlockedBgThemes: user.unlockedBgThemes
  };
}

// ----------------------------------------------------------------------------
// 10. 統一路由入口（doGet / doPost）與每日自動備份
// ----------------------------------------------------------------------------
const ACTION_HANDLERS = {
  ping: { lock: false, auth: false, fn: handlePing },
  auth: { lock: true, auth: false, fn: handleAuth },
  logout: { lock: true, auth: true, fn: handleLogout },
  bootstrap: { lock: false, auth: true, fn: handleBootstrap },
  getEssaysByMonth: { lock: false, auth: true, fn: handleGetEssaysByMonth },
  updateDisplayName: { lock: true, auth: true, fn: handleUpdateDisplayName },
  submitEssay: { lock: true, auth: true, fn: handleSubmitEssay },
  updateEssay: { lock: true, auth: true, fn: handleUpdateEssay },
  setReaction: { lock: true, auth: true, fn: handleSetReaction },
  makeUpYesterday: { lock: true, auth: true, fn: handleMakeUpYesterday },
  plantSeed: { lock: true, auth: true, fn: handlePlantSeed },
  clearDeadPlant: { lock: true, auth: true, fn: handleClearDeadPlant },
  storePlant: { lock: true, auth: true, fn: handleStorePlant },
  placeStoredPlant: { lock: true, auth: true, fn: handlePlaceStoredPlant },
  buyAndPlaceDecor: { lock: true, auth: true, fn: handleBuyAndPlaceDecor },
  removeDecor: { lock: true, auth: true, fn: handleRemoveDecor },
  storeDecor: { lock: true, auth: true, fn: handleStoreDecor },
  placeStoredDecor: { lock: true, auth: true, fn: handlePlaceStoredDecor },
  moveGridItem: { lock: true, auth: true, fn: handleMoveGridItem },
  flipGridItem: { lock: true, auth: true, fn: handleFlipGridItem },
  decomposeSeed: { lock: true, auth: true, fn: handleDecomposeSeed },
  expandGarden: { lock: true, auth: true, fn: handleExpandGarden },
  createGroup: { lock: true, auth: true, fn: handleCreateGroup },
  joinGroup: { lock: true, auth: true, fn: handleJoinGroup },
  leaveGroup: { lock: true, auth: true, fn: handleLeaveGroup },
  castThemeVote: { lock: true, auth: true, fn: handleCastThemeVote },
  startNewMonthGarden: { lock: true, auth: true, fn: handleStartNewMonthGarden },
  buyBgTheme: { lock: true, auth: true, fn: handleBuyBgTheme }
};

function dispatchRequest(req) {
  var action = req && req.action ? String(req.action).trim() : '';
  var spec = ACTION_HANDLERS[action];
  if (!spec) throw appError('VALIDATION_ERROR', '不支援的操作類型：' + action);

  var payload = (req && req.payload && typeof req.payload === 'object') ? req.payload : {};
  var authToken = req && req.authToken ? String(req.authToken) : '';

  var run = function () {
    if (!spec.auth) return spec.fn(payload);
    var tables = loadCoreTables();
    var authInfo = authenticateSession(tables, authToken);
    var rawMutId = payload && typeof payload.clientMutationId === 'string' ? payload.clientMutationId.trim() : '';
    var mutId = rawMutId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
    var cache = spec.lock && mutId && ENV.CacheService && typeof ENV.CacheService.getScriptCache === 'function'
      ? ENV.CacheService.getScriptCache()
      : null;
    var cacheKey = cache ? ('mut_' + authInfo.user.uid.slice(-16) + '_' + mutId) : '';
    if (cache && cacheKey) {
      var cachedRaw = cache.get(cacheKey);
      if (cachedRaw) return JSON.parse(cachedRaw);
    }
    var out = spec.fn(payload, {
      tables: tables,
      user: authInfo.user,
      tokenHash: authInfo.tokenHash,
      authToken: authToken
    });
    if (cache && cacheKey && out !== undefined) {
      var serialized = JSON.stringify(out);
      if (serialized.length < 95000) cache.put(cacheKey, serialized, 600);
    }
    return out;
  };

  return spec.lock ? withScriptLock(run) : run();
}

function jsonOut(obj) {
  var text = JSON.stringify(obj);
  if (!ENV.ContentService) return text;
  return ENV.ContentService.createTextOutput(text).setMimeType(ENV.ContentService.MimeType.JSON);
}

function doGet() {
  return jsonOut({ ok: true, serverTimeMs: ENV.nowMs(), data: { status: 'ready' } });
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents;
    if (!raw) throw appError('VALIDATION_ERROR', '缺少請求內容');
    var req;
    try {
      req = JSON.parse(raw);
    } catch (_parseErr) {
      throw appError('VALIDATION_ERROR', '請求 JSON 格式錯誤');
    }
    var data = dispatchRequest(req);
    return jsonOut({ ok: true, serverTimeMs: ENV.nowMs(), data: data });
  } catch (err) {
    if (err && err.isAppError && err.code) {
      return jsonOut({ ok: false, serverTimeMs: ENV.nowMs(), code: err.code, message: err.message });
    }
    var rawMsg = String((err && err.message) || '');
    if (typeof console !== 'undefined' && console.error) {
      console.error('[doPost unexpected error]', err && err.stack ? err.stack : rawMsg);
    }
    if (/Quota exceeded|Rate Limit/i.test(rawMsg)) {
      return jsonOut({ ok: false, serverTimeMs: ENV.nowMs(), code: 'LOCK_TIMEOUT', message: '伺服器配額暫時忙碌，請稍後再試' });
    }
    return jsonOut({ ok: false, serverTimeMs: ENV.nowMs(), code: 'INTERNAL_ERROR', message: '系統發生未預期錯誤，請稍後再試' });
  }
}

function runDailyBackup() {
  var now = ENV.nowMs();
  var dayKey = getGameDayKey(now, 'Asia/Taipei', GAME_CONFIG.dayBoundaryHour);
  var folders = ENV.DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
  var folder = folders.hasNext() ? folders.next() : ENV.DriveApp.createFolder(BACKUP_FOLDER_NAME);
  var prefix = 'backup_';
  var name = prefix + dayKey;
  ENV.DriveApp.getFileById(ENV.spreadsheetId).makeCopy(name, folder);

  // 保留最近 14 份每日備份 + 每月 1 號永久快照
  var cutoffDay = addDays(dayKey, -14);
  var files = folder.getFiles();
  while (files.hasNext()) {
    var f = files.next();
    var fn = f.getName();
    if (fn.indexOf(prefix) !== 0) continue;
    var fDay = fn.slice(prefix.length);
    if (!DAY_KEY_RE.test(fDay)) continue;
    if (fDay < cutoffDay && fDay.slice(8, 10) !== '01') {
      f.setTrashed(true);
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SPREADSHEET_ID: SPREADSHEET_ID,
    GAME_CONFIG: GAME_CONFIG,
    CATALOG: CATALOG,
    HEADERS: HEADERS,
    __setGasEnv: __setGasEnv,
    dispatchRequest: dispatchRequest,
    doGet: doGet,
    doPost: doPost,
    runDailyBackup: runDailyBackup,
    getGameDayKey: getGameDayKey,
    addDays: addDays,
    isLastDayOfMonth: isLastDayOfMonth,
    isThemeVoteWindowOpen: isThemeVoteWindowOpen,
    countEssayWords: countEssayWords,
    getRarityProbabilities: getRarityProbabilities,
    rollSeed: rollSeed,
    getStreakMultiplier: getStreakMultiplier,
    advanceStreakOnWrite: advanceStreakOnWrite,
    repairStreakOnMakeUp: repairStreakOnMakeUp,
    calcRequiredDays: calcRequiredDays,
    calcPlantLevel: calcPlantLevel,
    evaluatePlantState: evaluatePlantState,
    getDecorAvailability: getDecorAvailability,
    resolveGroupThemeVote: resolveGroupThemeVote,
    canRescuePlantByMakeUp: canRescuePlantByMakeUp,
    hasStreakBrokenYesterday: hasStreakBrokenYesterday,
    isCellOccupied: isCellOccupied,
    isCellForbidden: isCellForbidden,
    canStorePlant: canStorePlant,
    canPlaceStoredPlant: canPlaceStoredPlant,
    canStoreDecor: canStoreDecor,
    calcOverflowEnergy: calcOverflowEnergy,
    isGroupSoloRestricted: isGroupSoloRestricted,
    getExpansionCost: getExpansionCost,
    getActiveSeedBag: getActiveSeedBag,
    getUserGroupSeedsUsedToday: getUserGroupSeedsUsedToday,
    canCreateGroupToday: canCreateGroupToday,
    getDailySeedCap: getDailySeedCap,
    purgeGroupBackpackPlants: purgeGroupBackpackPlants,
    findNearestFreeCell: findNearestFreeCell,
    applyForbiddenExpansionRecall: applyForbiddenExpansionRecall,
    settleEssayWrite: settleEssayWrite
  };
}
