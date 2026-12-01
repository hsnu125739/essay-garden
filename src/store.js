// 隨筆花園：資料狀態管理與儲存層（支援本機持久化 + Firebase 雲端同步）
import {
  getGameDayKey,
  addDays,
  isLastDayOfMonth,
  isThemeVoteWindowOpen,
  countEssayWords,
  getStreakMultiplier,
  repairStreakOnMakeUp,
  calcRequiredDays,
  resolveGroupThemeVote,
  evaluateRegionState,
  canMakeUpYesterday,
  hasStreakBrokenYesterday,
  canRescuePlantByMakeUp,
  countMakeUpRescueImpact,
  isCellOccupied,
  isCellForbidden,
  normalizeBackpack,
  canStorePlant,
  canPlaceStoredPlant,
  canStoreDecor,
  getDecorAvailability,
  computePriorityBanner,
  selectCarouselEssays,
  orderEvaluatedRegions,
  isGroupSoloRestricted,
  getExpansionCost,
  getActiveSeedBag,
  getUserGroupSeedsUsedToday,
  canCreateGroupToday,
  getDailySeedCap,
  purgeGroupBackpackPlants,
  applyForbiddenExpansionRecall,
  settleEssayWrite
} from './engine.js?v=20261201f';

export const DEMO_ESSAY_ID = 'essay_demo_welcome';
export const USER_PREFS_STORAGE_KEY = 'essay_garden_user_prefs_v1';
const DEMO_REACTIONS_KEY = 'essay_garden_demo_reactions_v1';
const PREF_TTL_MS = 180 * 86400 * 1000;

function readStorageJson(storage, key) {
  if (!storage || !key) return {};
  const raw = storage.getItem(key);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_err) {
    return {};
  }
}

function readUserPrefsMap(storage) {
  return readStorageJson(storage, USER_PREFS_STORAGE_KEY);
}

function readUserPref(storage, uid, field, fallback = '') {
  if (!uid) return fallback;
  const map = readUserPrefsMap(storage);
  const entry = map[uid];
  if (!entry || typeof entry !== 'object') return fallback;
  if (entry.updatedAt && Date.now() - Number(entry.updatedAt) > PREF_TTL_MS) return fallback;
  const val = typeof entry[field] === 'string' ? entry[field].trim() : '';
  return val || fallback;
}

function writeUserPref(storage, uid, field, value) {
  const cleaned = typeof value === 'string' ? value.trim() : '';
  if (!storage || !uid || !cleaned) return;
  const now = Date.now();
  const map = readUserPrefsMap(storage);
  for (const k of Object.keys(map)) {
    const ts = Number(map[k]?.updatedAt || 0);
    if (ts > 0 && now - ts > PREF_TTL_MS) delete map[k];
  }
  const cur = map[uid] && typeof map[uid] === 'object' ? { ...map[uid] } : {};
  cur[field] = cleaned;
  cur.updatedAt = now;
  map[uid] = cur;
  storage.setItem(USER_PREFS_STORAGE_KEY, JSON.stringify(map));
}

export function clearUserPrefs(storage, uid) {
  if (!storage) return;
  if (!uid) {
    storage.removeItem(USER_PREFS_STORAGE_KEY);
    return;
  }
  const map = readUserPrefsMap(storage);
  if (uid in map) {
    delete map[uid];
    storage.setItem(USER_PREFS_STORAGE_KEY, JSON.stringify(map));
  }
}

export function readActiveBgTheme(storage, uid, unlockedBgThemes = ['morning']) {
  const candidate = readUserPref(storage, uid, 'activeBgTheme', '');
  return candidate && Array.isArray(unlockedBgThemes) && unlockedBgThemes.includes(candidate) ? candidate : 'morning';
}

export function writeActiveBgTheme(storage, uid, themeId) {
  writeUserPref(storage, uid, 'activeBgTheme', themeId);
}

export function readPreferredCardStyle(storage, uid, fallbackStyle = 'card1') {
  return readUserPref(storage, uid, 'cardStyle', fallbackStyle);
}

export function writePreferredCardStyle(storage, uid, styleId) {
  writeUserPref(storage, uid, 'cardStyle', styleId);
}

export function writeDemoEssayCardStyle(storage, styleId, uid = 'user_me') {
  writeUserPref(storage, uid, 'demoCardStyle', styleId);
}

export function applyDemoEssayReaction(storage, actorUid, reactionId) {
  if (!actorUid) return null;
  const reactions = readStorageJson(storage, DEMO_REACTIONS_KEY);
  if (!reactionId || reactions[actorUid] === reactionId) {
    delete reactions[actorUid];
  } else {
    reactions[actorUid] = reactionId;
  }
  if (storage) storage.setItem(DEMO_REACTIONS_KEY, JSON.stringify(reactions));
  return reactions[actorUid] || null;
}

export function buildDemoWelcomeEssay(createdAtMs, storage = null, uid = 'user_me') {
  const ts = Number.isFinite(Number(createdAtMs)) && Number(createdAtMs) > 0
    ? Number(createdAtMs)
    : (Date.now() - 86400000);
  const welcomeContent = '歡迎來到美地隨筆！\n每則寫滿 10 字以上即可抽種子；將種子栽種在島上陪你一同成長！\n累積能量還能解鎖裝飾、新背景以及擴建島嶼，開始一起記錄生活微光、經營美地吧！';
  return {
    id: DEMO_ESSAY_ID,
    isDemo: true,
    authorUid: 'guide_meidi',
    authorName: '美地嚮導',
    regionId: '',
    dayKey: getGameDayKey(ts),
    content: welcomeContent,
    wordCount: countEssayWords(welcomeContent),
    private: false,
    cardStyle: readUserPref(storage, uid, 'demoCardStyle', 'card2'),
    reactions: readStorageJson(storage, DEMO_REACTIONS_KEY),
    createdAt: ts,
    updatedAt: ts
  };
}

export const LOCAL_STATE_STORAGE_KEY = 'essay_garden_state_v4';

export function createMemoryStorage() {
  const mem = new Map();
  return {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k)
  };
}

// 隨筆花園共用狀態查詢、訂閱與偏好深模組（由本機 GardenStore 與雲端 CloudGardenStore 共用）
export class GardenStateBase {
  constructor(config, catalog, storage = globalThis.localStorage || createMemoryStorage()) {
    this.config = config;
    this.catalog = catalog;
    this.storage = storage;
    this.speciesMap = Object.fromEntries(catalog.species.map(s => [s.id, s]));
    this.decorMap = Object.fromEntries(catalog.decor.map(d => [d.id, d]));
    this.bgThemeMap = Object.fromEntries((catalog.bgThemes || []).map(b => [b.id, b]));
    this.subscribers = new Set();
    this.state = null;
  }

  subscribe(listener) {
    if (typeof listener === 'function') {
      this.subscribers.add(listener);
      return () => this.subscribers.delete(listener);
    }
    return () => {};
  }

  saveState() {}

  notify() {
    this.saveState();
    for (const fn of this.subscribers) {
      try {
        fn(this.state);
      } catch (err) {
        console.error(`${this.constructor.name} subscriber error:`, err);
      }
    }
  }

  getCapabilities() {
    return {
      isCloud: false,
      hasAccountAuth: false,
      supportsLocalDebug: true,
      supportsMonthJump: true
    };
  }

  isAuthenticated() {
    return true;
  }

  hasMoreEssayHistory() {
    return false;
  }

  isEssayMonthLoaded(_month) {
    return true;
  }

  async ensureEssayMonthLoaded(_month) {
    return [];
  }

  async initSession() {
    return { authenticated: true, synced: false, state: this.state };
  }

  async ping() {
    return { ok: true, local: true };
  }

  // 目前模擬時間（支援在設定中推進天數測試換日／斷簽／換月）
  nowMs() {
    return Date.now() + (this.state?.timeOffsetDays || 0) * 86400 * 1000;
  }

  getCurrentUserId() {
    return this.state.currentUserId;
  }

  currentUser() {
    return this.state.users[this.state.currentUserId];
  }

  getGarden(gardenId) {
    return (gardenId && this.state?.gardens?.[gardenId]) || null;
  }

  getRegion(gardenId, regionId) {
    return (regionId && this.getGarden(gardenId)?.regions?.[regionId]) || null;
  }

  getGridItem(gardenId, regionId, kind, itemId) {
    const region = this.getRegion(gardenId, regionId);
    if (!region || !itemId) return null;
    const bucketKey = kind === 'plant' ? 'plants' : 'decor';
    return region[bucketKey]?.[itemId] || null;
  }

  getSpecies(speciesId) {
    return this.speciesMap[speciesId] || null;
  }

  getDecorItem(itemId) {
    return this.decorMap[itemId] || null;
  }

  currentGarden() {
    const user = this.currentUser();
    return this.state.gardens[user.activeGardenId];
  }

  currentDayKey(garden = this.currentGarden()) {
    const user = this.currentUser();
    const tz = garden?.timezone || user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Taipei';
    return getGameDayKey(this.nowMs(), tz, this.config.dayBoundaryHour);
  }

  getTodaySeedQuota(garden = this.currentGarden()) {
    if (!garden) return { seedsGiven: 0, dailyCap: 0 };
    const todayKey = this.currentDayKey(garden);
    const dailyCap = getDailySeedCap(garden, this.config);
    if (garden.type === 'personal') {
      const uid = this.getCurrentUserId();
      let seedsGiven = 0;
      for (const e of garden.essays || []) {
        if (!e.groupId && e.authorUid === uid && e.dayKey === todayKey && e.reward?.type === 'seed') {
          seedsGiven += 1;
        }
      }
      return { seedsGiven, dailyCap };
    }
    return {
      seedsGiven: Number(garden.days?.[todayKey]?.seedsGiven || 0),
      dailyCap
    };
  }

  getTodayWriters(garden = this.currentGarden()) {
    if (!garden) return {};
    const todayKey = this.currentDayKey(garden);
    return { ...(garden.days?.[todayKey]?.writers || {}) };
  }

  getYesterdayRescueNames(garden = this.currentGarden()) {
    if (!garden) return [];
    const yesterdayKey = addDays(this.currentDayKey(garden), -1);
    const yDay = garden.days?.[yesterdayKey];
    if (!yDay?.madeUp || !yDay?.writers) return [];
    return Object.keys(yDay.writers).map(mUid => this.getMemberDisplayName(mUid));
  }

  getMemberDisplayName(uid) {
    if (!uid) return '旅人';
    if (this.state.memberDirectory && this.state.memberDirectory[uid]) {
      return this.state.memberDirectory[uid];
    }
    const garden = this.currentGarden();
    if (garden?.members?.[uid]?.displayName) {
      return garden.members[uid].displayName;
    }
    if (this.state.users?.[uid]?.displayName) {
      return this.state.users[uid].displayName;
    }
    return '旅人';
  }

  getCurrentUserMultiplier() {
    return getStreakMultiplier(this.currentUser().streak.count, this.config);
  }

  getGroupGrowthMultiplier(memberCount) {
    return this.config.groupGrowthMultiplier[String(memberCount)] || 1;
  }

  getPeakMemberCount(garden = this.currentGarden()) {
    if (!garden || garden.type !== 'group') return 1;
    return Math.max(Number(garden.peakMemberCount || 0), (garden.memberUids || []).length || 1);
  }

  isGroupSoloRestricted(garden = this.currentGarden()) {
    return isGroupSoloRestricted(garden);
  }

  getActiveSeedBag(garden = this.currentGarden(), user = this.currentUser()) {
    return getActiveSeedBag(user, garden);
  }

  getExpansionCost(garden = this.currentGarden(), region = null) {
    if (!garden) return null;
    const reg = region || garden.regions?.[garden.activeRegionId];
    if (!reg) return null;
    return getExpansionCost(garden.type, reg.expansions, this.getPeakMemberCount(garden), this.config);
  }

  _resolveRegionTarget(gardenId, regionId) {
    const garden = this.getGarden(gardenId);
    const region = (regionId && garden?.regions?.[regionId]) || null;
    return { garden, region };
  }

  _findEssayById(essayId) {
    for (const g of Object.values(this.state.gardens || {})) {
      const found = (g.essays || []).find(e => e.id === essayId);
      if (found) return { garden: g, essay: found };
    }
    return null;
  }

  // 取得區域內所有植物的即時純推算結果（唯讀查詢，不改寫植物狀態）
  getEvaluatedRegion(gardenId, regionId) {
    const { garden, region } = this._resolveRegionTarget(gardenId, regionId);
    if (!garden || !region) return null;

    const user = this.currentUser();
    const todayKey = this.currentDayKey(garden);
    const daysSource = garden.type === 'personal' ? user.days : garden.days;
    return evaluateRegionState(region, daysSource, todayKey, garden.type);
  }

  // 取得首頁隨筆輪播（跨花園自己的所有隨筆 + 目前團體公開隨筆，依時間新到舊）
  getCarouselEssays() {
    const uid = this.state.currentUserId;
    const activeGid = this.currentUser()?.activeGardenId;
    const essays = selectCarouselEssays(this.state.gardens, uid, activeGid);

    // 示範隨筆寫死在前端，後端無資料；日期為昨天
    if (!uid || !uid.startsWith('u_test_')) {
      const garden = this.state.gardens[activeGid] || Object.values(this.state.gardens)[0];
      const todayKey = this.currentDayKey(garden);
      const yesterdayKey = addDays(todayKey, -1);
      const demoTs = new Date(`${yesterdayKey}T20:00:00`).getTime() || (this.nowMs() - 86400000);
      essays.push(buildDemoWelcomeEssay(demoTs, this.storage, uid));
      essays.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    }

    return essays;
  }

  // 檢查昨天是否可補寫（個人昨天 essays == 0 且尚未 madeUp）
  canMakeUpYesterday() {
    const garden = this.currentGarden();
    return canMakeUpYesterday(this.currentUser(), this.currentDayKey(garden), this.config);
  }

  canRescuePlantByMakeUp(gardenId, plant) {
    if (!this.canMakeUpYesterday().available) return false;
    const garden = this.getGarden(gardenId) || this.currentGarden();
    if (!garden) return false;
    const baseDays = garden.type === 'personal' ? this.currentUser().days : garden.days;
    return canRescuePlantByMakeUp(plant, baseDays, this.currentDayKey(garden), garden.type);
  }

  // 嚴格檢查目標格子 (x, y) 是否已被任何植物或裝飾占用（同一位置絕對不可擺兩樣東西）
  isCellOccupied(region, x, y, ignoreItemId = null) {
    return isCellOccupied(region, x, y, ignoreItemId);
  }

  // 檢查目標格子 (x, y) 是否在禁止擺放設定中
  isCellForbidden(region, x, y) {
    return isCellForbidden(region, x, y, this.config);
  }

  _recordPreferredCardStyle(styleId, user = this.currentUser()) {
    const validStyle = typeof styleId === 'string' && styleId.trim() ? styleId.trim() : '';
    if (!validStyle) return null;
    writePreferredCardStyle(this.storage, user?.uid, validStyle);
    return validStyle;
  }

  getPreferredCardStyle() {
    return readPreferredCardStyle(this.storage, this.state.currentUserId, 'card1');
  }

  setPreferredCardStyle(styleId) {
    const validStyle = this._recordPreferredCardStyle(styleId);
    if (!validStyle) return null;
    this.notify();
    return validStyle;
  }

  // 取得已解鎖之天候動態背景
  getUnlockedBgThemes() {
    const user = this.currentUser();
    if (!user.unlockedBgThemes || !Array.isArray(user.unlockedBgThemes)) {
      user.unlockedBgThemes = ['morning'];
    }
    if (!user.unlockedBgThemes.includes('morning')) {
      user.unlockedBgThemes.unshift('morning');
    }
    return user.unlockedBgThemes;
  }

  // 取得目前啟用之背景（純唯讀查詢記憶體快取；載入與切換邊界負責同步 USER_PREFS_STORAGE_KEY）
  getActiveBgTheme() {
    const user = this.currentUser();
    const unlocked = this.getUnlockedBgThemes();
    return user?.activeBgTheme && unlocked.includes(user.activeBgTheme)
      ? user.activeBgTheme
      : 'morning';
  }

  // 切換啟用背景（純前端設定）
  setBgTheme(themeId) {
    const user = this.currentUser();
    const unlocked = this.getUnlockedBgThemes();
    if (!unlocked.includes(themeId)) return false;
    writeActiveBgTheme(this.storage, user.uid, themeId);
    user.activeBgTheme = themeId;
    this.notify();
    return true;
  }

  // 取得依時間由舊到新排序的所有區域清單（供花園島左右箭頭 ◀ ▶ 切換月份檢視）
  getOrderedRegionsList() {
    const user = this.currentUser();
    const activeGarden = this.currentGarden();
    const list = [];

    const collect = (g) => {
      if (!g) return;
      for (const r of Object.values(g.regions || {})) {
        const ev = this.getEvaluatedRegion(g.id, r.id);
        if (ev) list.push({ gardenId: g.id, gardenName: r.name || g.name, ...ev });
      }
    };

    collect(this.state.gardens[user.personalGardenId]);
    if (user.activeGardenId !== user.personalGardenId) {
      collect(activeGarden);
    }

    return orderEvaluatedRegions(list, activeGarden?.activeRegionId);
  }

  // 取得頂部優先提示條（screens.md §2.3）
  getPriorityBanner() {
    if (this.state?.isPlaceholder) return null;
    const garden = this.currentGarden();
    if (!garden || !garden.activeRegionId) return null;

    const evalActive = this.getEvaluatedRegion(garden.id, garden.activeRegionId);
    if (!evalActive) return null;
    return computePriorityBanner({
      garden,
      user: this.currentUser(),
      evalActive,
      todayKey: this.currentDayKey(garden),
      config: this.config
    });
  }
}

export class GardenStore extends GardenStateBase {
  constructor(config, catalog, storage = globalThis.localStorage || createMemoryStorage()) {
    super(config, catalog, storage);
    this.state = this.loadState();
  }

  loadState() {
    const raw = this.storage.getItem(LOCAL_STATE_STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.users && parsed.gardens && parsed.currentUserId && parsed.users[parsed.currentUserId]) {
          for (const g of Object.values(parsed.gardens || {})) {
            if (Array.isArray(g.essays)) {
              g.essays = g.essays.filter(e => !String(e.id || '').startsWith('essay_demo') && e.id !== 'essay_welcome');
            }
          }
          for (const u of Object.values(parsed.users || {})) {
            if (u) {
              u.backpack = normalizeBackpack(u.backpack);
              u.unlockedBgThemes = Array.from(new Set(['morning', ...(Array.isArray(u.unlockedBgThemes) ? u.unlockedBgThemes : [])]));
              u.activeBgTheme = readActiveBgTheme(this.storage, u.uid, u.unlockedBgThemes);
            }
          }
          return parsed;
        }
        console.error('[GardenStore] Stored state schema invalid; backing up and resetting.');
      } catch (err) {
        console.error('[GardenStore] Stored state JSON corrupted; backing up and resetting:', err);
      }
      this.storage.setItem(`${LOCAL_STATE_STORAGE_KEY}_corrupted_backup`, raw);
    }
    return this.createInitialState();
  }

  saveState() {
    this.storage.setItem(LOCAL_STATE_STORAGE_KEY, JSON.stringify(this.state));
  }

  resetAllData() {
    this.storage.removeItem(LOCAL_STATE_STORAGE_KEY);
    this.storage.removeItem(DEMO_REACTIONS_KEY);
    clearUserPrefs(this.storage);
    this.state = this.createInitialState();
    this.notify();
  }

  updateDisplayName(name) {
    const trimmed = String(name || '').trim();
    if (!trimmed) return;
    const uid = this.state.currentUserId;
    const user = this.currentUser();
    user.displayName = trimmed;
    const garden = this.currentGarden();
    if (garden?.members?.[uid]) {
      garden.members[uid].displayName = trimmed;
    }
    this.notify();
  }

  advanceSimulationDays(deltaDays) {
    this.state.timeOffsetDays = (this.state.timeOffsetDays || 0) + Number(deltaDays);
    this.notify();
    return this.currentDayKey();
  }

  advanceToMonthEnd() {
    let guard = 0;
    while (!isLastDayOfMonth(this.currentDayKey()) && guard < 35) {
      this.state.timeOffsetDays = (this.state.timeOffsetDays || 0) + 1;
      guard++;
    }
    this.notify();
    return this.currentDayKey();
  }

  grantDebugEnergy(amount) {
    this.currentUser().energy += Number(amount);
    this.notify();
    return this.currentUser().energy;
  }

  createInitialState() {
    const uid = 'user_me';
    const gid = 'garden_personal_me';
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const todayKey = getGameDayKey(Date.now(), tz, this.config.dayBoundaryHour);
    const monthKey = todayKey.slice(0, 7);
    const prevMonthKey = addDays(`${monthKey}-01`, -2).slice(0, 7);
    const prevRid = `reg_${prevMonthKey}_0`;
    const rid = `reg_${monthKey}_1`;

    return {
      timeOffsetDays: 0,
      currentUserId: uid,
      users: {
        [uid]: {
          uid,
          displayName: '旅人作家',
          personalGardenId: gid,
          activeGardenId: gid,
          energy: 65,
          seeds: { fb_c1: 1, fb_r1: 1, fo_r2: 1 },
          groupSeeds: {},
          groupSeedDay: '',
          groupSeedsToday: 0,
          lastLeftGroupDay: '',
          limitedSeeds: {},
          backpack: { plants: {}, decor: {} },
          pity: 0,
          streak: { count: 1, lastDay: addDays(todayKey, -1), prevCount: 0, prevLastDay: null },
          milestones: [],
          unlockedBgThemes: ['morning'],
          activeBgTheme: readActiveBgTheme(this.storage, uid, ['morning']),
          dex: { fb_c1: true, fb_r1: true, fo_r2: true, fb_l1: true, fo_e1: true },
          days: {
            [addDays(todayKey, -1)]: { essays: 1, words: 45, lastEssayAt: Date.now() - 86400000, madeUp: false }
          }
        }
      },
      gardens: {
        [gid]: {
          id: gid,
          type: 'personal',
          name: '我的隨筆花園',
          memberUids: [uid],
          members: {
            [uid]: { displayName: '旅人作家', streakCount: 1, lastDay: addDays(todayKey, -1) }
          },
          timezone: tz,
          activeRegionId: rid,
          themeVote: null,
          days: {
            [addDays(todayKey, -1)]: { seedsGiven: 1, writers: { [uid]: Date.now() - 86400000 }, madeUp: false }
          },
          regions: {
            [prevRid]: {
              id: prevRid,
              theme: 'forest',
              month: prevMonthKey,
              status: 'archived',
              size: this.config.regionSize.personal,
              expansions: 0,
              createdAt: Date.now() - 35 * 86400000,
              plants: {
                p_prev1: {
                  id: 'p_prev1',
                  speciesId: 'fo_e1',
                  x: 2,
                  y: 2,
                  plantedBy: uid,
                  plantedDay: addDays(todayKey, -38),
                  plantedAt: Date.now() - 38 * 86400000,
                  requiredDays: 3,
                  limited: false,
                  finalStage: 'grown',
                  frozen: null
                },
                p_prev2: {
                  id: 'p_prev2',
                  speciesId: 'fo_r2',
                  x: 1,
                  y: 2,
                  plantedBy: uid,
                  plantedDay: addDays(todayKey, -34),
                  plantedAt: Date.now() - 34 * 86400000,
                  requiredDays: 3,
                  limited: false,
                  finalStage: 'grown',
                  frozen: null
                },
                p_prev3: {
                  id: 'p_prev3',
                  speciesId: 'fo_r1',
                  x: 3,
                  y: 3,
                  plantedBy: uid,
                  plantedDay: addDays(todayKey, -32),
                  plantedAt: Date.now() - 32 * 86400000,
                  requiredDays: 2,
                  limited: false,
                  finalStage: 'grown',
                  frozen: null
                }
              },
              decor: {
                d_prev1: { id: 'd_prev1', itemId: 'dec_torii', x: 2, y: 0, placedBy: uid }
              }
            },
            [rid]: {
              id: rid,
              theme: 'flowerbed',
              month: monthKey,
              status: 'active',
              size: this.config.regionSize.personal,
              expansions: 0,
              createdAt: Date.now() - 3 * 86400000,
              plants: {
                p_demo1: {
                  id: 'p_demo1',
                  speciesId: 'fb_l1',
                  x: 1,
                  y: 1,
                  plantedBy: uid,
                  plantedDay: addDays(todayKey, -6),
                  plantedAt: Date.now() - 6 * 86400000,
                  requiredDays: 5,
                  limited: false,
                  finalStage: 'grown',
                  frozen: null
                },
                p_demo2: {
                  id: 'p_demo2',
                  speciesId: 'fo_e1',
                  x: 3,
                  y: 1,
                  plantedBy: uid,
                  plantedDay: addDays(todayKey, -4),
                  plantedAt: Date.now() - 4 * 86400000,
                  requiredDays: 3,
                  limited: false,
                  finalStage: 'grown',
                  frozen: null
                },
                p_demo3: {
                  id: 'p_demo3',
                  speciesId: 'fb_r1',
                  x: 2,
                  y: 3,
                  plantedBy: uid,
                  plantedDay: addDays(todayKey, -1),
                  plantedAt: Date.now() - 86000000,
                  requiredDays: 2,
                  limited: false,
                  finalStage: null,
                  frozen: null
                }
              },
              decor: {
                d_demo1: { id: 'd_demo1', itemId: 'dec_lantern', x: 1, y: 3, placedBy: uid }
              }
            }
          },
          essays: []
        }
      },
      invites: {}
    };
  }

  // 檢查換月與團體最後一天開票（data-model.md §6.4）
  checkMonthTransition() {
    const garden = this.currentGarden();
    if (!garden || !garden.activeRegionId) return null;
    const activeRegion = garden.regions[garden.activeRegionId];
    const todayKey = this.currentDayKey(garden);
    const currentMonth = todayKey.slice(0, 7);

    // 團體：每月最後 3 天開啟下個月投票
    if (garden.type === 'group' && isThemeVoteWindowOpen(todayKey)) {
      const nextMonth = addDays(todayKey, 3).slice(0, 7);
      if (!garden.themeVote || garden.themeVote.month !== nextMonth) {
        garden.themeVote = { month: nextMonth, votes: {} };
        this.saveState();
      }
    }

    // 若已經換月
    if (activeRegion && activeRegion.month !== currentMonth) {
      if (garden.type === 'group') {
        // 團體換月自動依投票結果定案
        const votes = garden.themeVote?.month === currentMonth ? garden.themeVote.votes : {};
        const winningTheme = resolveGroupThemeVote(garden.id, currentMonth, votes, Object.keys(this.catalog.themes));
        this.startNewMonthRegion(winningTheme, currentMonth);
        garden.themeVote = null;
        this.notify();
        return { autoResolvedGroupTheme: winningTheme, month: currentMonth };
      } else {
        // 個人花園強制跳出選主題
        return { needsPersonalThemePick: true, month: currentMonth };
      }
    }
    return null;
  }

  startNewMonthRegion(theme, monthKey = this.currentDayKey().slice(0, 7), targetGarden = this.currentGarden()) {
    if (targetGarden.activeRegionId && targetGarden.regions[targetGarden.activeRegionId]) {
      targetGarden.regions[targetGarden.activeRegionId].status = 'archived';
    }
    const rid = `reg_${monthKey}_${Math.random().toString(36).slice(2, 6)}`;
    const initSize = targetGarden.type === 'group'
      ? this.config.regionSize.group
      : this.config.regionSize.personal;

    targetGarden.regions[rid] = {
      id: rid,
      theme,
      month: monthKey,
      status: 'active',
      size: initSize,
      expansions: 0,
      createdAt: this.nowMs(),
      plants: {},
      decor: {}
    };
    targetGarden.activeRegionId = rid;
    this.notify();
    return rid;
  }

  castGroupThemeVote(theme) {
    const garden = this.currentGarden();
    if (!garden || garden.type !== 'group' || !garden.themeVote) return;
    garden.themeVote.votes[this.state.currentUserId] = theme;
    this.notify();
  }

  // 完成一篇隨筆（data-model.md §6.1）
  submitEssay(content, isPrivate = undefined, writerUid = this.state.currentUserId, cardStyle = null) {
    const wordCount = countEssayWords(content);
    if (wordCount < this.config.minWords) {
      throw new Error(`字數需至少 ${this.config.minWords} 字（目前 ${wordCount} 字）`);
    }

    const user = this.state.users[writerUid];
    const garden = this.state.gardens[user.activeGardenId];
    const activeRegion = garden.regions[garden.activeRegionId];
    const dayKey = this.currentDayKey(garden);
    const now = this.nowMs();

    if (!user.days[dayKey]) {
      user.days[dayKey] = { essays: 0, words: 0, lastEssayAt: 0, madeUp: false };
    }
    if (!garden.days[dayKey]) {
      garden.days[dayKey] = { seedsGiven: 0, writers: {}, madeUp: false };
    }

    const userDay = user.days[dayKey];
    const gardenDay = garden.days[dayKey];

    // 1. 判斷種子名額與計算獎勵／連勝／里程碑純結算
    const isGroupGarden = garden.type === 'group';
    const dailyCap = getDailySeedCap(garden, this.config);
    const userGroupUsed = isGroupGarden ? getUserGroupSeedsUsedToday(user, dayKey) : 0;
    const targetBag = getActiveSeedBag(user, garden);
    const settled = settleEssayWrite({
      wordCount,
      dayKey,
      theme: activeRegion.theme,
      isGroup: isGroupGarden,
      dailySeedCap: dailyCap,
      seedsGivenToday: gardenDay.seedsGiven,
      userGroupSeedsUsed: userGroupUsed,
      userPity: user.pity,
      userEnergy: user.energy,
      userStreak: user.streak,
      userMilestones: user.milestones,
      targetBag,
      isFirstEssayToday: userDay.essays === 0,
      catalogSpecies: this.catalog.species,
      config: this.config
    });

    // 2. 套用結算結果至記憶體狀態
    user.pity = settled.nextPity;
    user.energy = settled.nextEnergy;
    user.streak = settled.nextStreak;
    if (settled.canGrantSeed) gardenDay.seedsGiven += 1;
    if (settled.addedBagSeedId) {
      targetBag[settled.addedBagSeedId] = (targetBag[settled.addedBagSeedId] || 0) + 1;
    }
    if (settled.nextGroupSeedDay !== null) {
      user.groupSeedDay = settled.nextGroupSeedDay;
      user.groupSeedsToday = settled.nextGroupSeedsToday;
    }
    user.milestones.push(...settled.unlockedMilestones);
    for (const limId of settled.unlockedLimitedSeeds) {
      user.limitedSeeds[limId] = (user.limitedSeeds[limId] || 0) + 1;
    }
    for (const dexId of settled.unlockedDexIds) {
      user.dex[dexId] = true;
    }
    const result = settled.result;

    // 3. 更新每日紀錄與團體成員冗余資訊
    userDay.essays += 1;
    userDay.words += wordCount;
    userDay.lastEssayAt = now;
    gardenDay.writers[writerUid] = now;

    if (garden.members[writerUid]) {
      garden.members[writerUid].streakCount = user.streak.count;
      garden.members[writerUid].lastDay = user.streak.lastDay;
    }

    const validCardStyle = this._recordPreferredCardStyle(cardStyle, user);
    const resolvedPrivate = isPrivate === undefined ? garden.type !== 'group' : Boolean(isPrivate);

    // 4. 建立隨筆文件
    const essay = {
      id: `essay_${now}_${Math.random().toString(36).slice(2, 6)}`,
      authorUid: writerUid,
      authorName: user.displayName,
      regionId: activeRegion.id,
      dayKey,
      content,
      wordCount,
      private: resolvedPrivate,
      cardStyle: validCardStyle,
      reward: settled.reward,
      createdAt: now,
      updatedAt: now
    };
    garden.essays.unshift(essay);

    this.notify();
    return { essay, result };
  }

  // 編輯既有隨筆（僅作者本人，更新字數但不重算獎勵）
  updateEssayContent(essayId, newContent, isPrivate, cardStyle) {
    const uid = this.state.currentUserId;
    const user = this.currentUser();
    const found = this._findEssayById(essayId);
    if (!found) throw new Error('找不到可編輯的隨筆');
    const target = found.essay;
    if (!target.authorUid || target.authorUid !== uid) {
      throw new Error('只有作者本人可以編輯自己的隨筆');
    }
    const wordCount = countEssayWords(newContent);
    if (wordCount === 0) {
      throw new Error('隨筆內容不可為空');
    }
    const prevWords = Number(target.wordCount || 0);
    const userDay = user?.days?.[target.dayKey];
    if (userDay) {
      userDay.words = Math.max(0, (userDay.words || 0) - prevWords + wordCount);
    }
    target.content = newContent;
    target.wordCount = wordCount;
    if (isPrivate !== undefined) {
      target.private = Boolean(isPrivate);
    }
    if (cardStyle !== undefined) {
      target.cardStyle = cardStyle;
      this._recordPreferredCardStyle(cardStyle, user);
    }
    target.updatedAt = this.nowMs();
    this.notify();
    return target;
  }

  setEssayCardStyle(essayId, styleId) {
    const validStyle = typeof styleId === 'string' && styleId.trim() ? styleId.trim() : '';
    if (!validStyle) return null;
    if (essayId === DEMO_ESSAY_ID || essayId === 'essay_welcome') {
      writeDemoEssayCardStyle(this.storage, validStyle, this.state.currentUserId);
      this.notify();
      return validStyle;
    }
    this._recordPreferredCardStyle(validStyle);
    const found = this._findEssayById(essayId);
    if (found && (!found.essay.authorUid || found.essay.authorUid === this.state.currentUserId)) {
      found.essay.cardStyle = validStyle;
      found.essay.updatedAt = this.nowMs();
    }
    this.notify();
    return validStyle;
  }

  // 設定或取消隨筆反應（短按愛心／長按滑選其他反應，多人團體中的私密隨筆不開放反應）
  setEssayReaction(essayId, reactionId, actorUid = this.state.currentUserId) {
    if (essayId === DEMO_ESSAY_ID || essayId === 'essay_welcome') {
      const res = applyDemoEssayReaction(this.storage, actorUid, reactionId);
      this.notify();
      return res;
    }
    const found = this._findEssayById(essayId);
    if (!found) throw new Error('找不到該篇隨筆');
    const target = found.essay;
    if (target.private && this.currentGarden()?.type === 'group') return null;
    if (!target.reactions || typeof target.reactions !== 'object') {
      target.reactions = {};
    }
    if (!reactionId) {
      delete target.reactions[actorUid];
    } else {
      target.reactions[actorUid] = reactionId;
    }
    this.notify();
    return target.reactions[actorUid] || null;
  }

  // 執行補寫昨天（實際撰寫昨日隨筆：扣 30 能量、無種子與能量獎勵、修復連勝並計入昨日寫作貢獻）
  makeUpYesterday(content, isPrivate = undefined, cardStyle = null) {
    const status = this.canMakeUpYesterday();
    if (!status.available) throw new Error('昨天已有紀錄或已補寫過');
    if (!status.canAfford) throw new Error(`能量不足（需 ${this.config.makeUpCost} 能量）`);

    const wordCount = countEssayWords(content);
    if (wordCount < this.config.minWords) {
      throw new Error(`字數需至少 ${this.config.minWords} 字（目前 ${wordCount} 字）`);
    }

    const uid = this.state.currentUserId;
    const user = this.state.users[uid];
    const garden = this.currentGarden();
    const todayKey = this.currentDayKey(garden);
    const yesterdayKey = status.yesterdayKey;
    const now = this.nowMs();
    const bridgedPreviousStreak = hasStreakBrokenYesterday(user.streak, todayKey);
    const activeReg = garden.regions?.[garden.activeRegionId];
    const rescueImpact = countMakeUpRescueImpact(
      activeReg,
      garden.type === 'personal' ? user.days : garden.days,
      todayKey,
      garden.type
    );

    const yesterdayMonth = yesterdayKey.slice(0, 7);
    const matchedRegion = Object.values(garden.regions || {}).find(
      r => r && r.month === yesterdayMonth && r.status !== 'snapshot'
    );
    const targetRegionId = matchedRegion?.id || garden.activeRegionId || '';

    user.energy -= this.config.makeUpCost;
    if (!user.days[yesterdayKey]) {
      user.days[yesterdayKey] = { essays: 0, words: 0, lastEssayAt: 0, madeUp: true };
    }
    user.days[yesterdayKey].essays += 1;
    user.days[yesterdayKey].words += wordCount;
    user.days[yesterdayKey].lastEssayAt = now;
    user.days[yesterdayKey].madeUp = true;

    if (!garden.days[yesterdayKey]) {
      garden.days[yesterdayKey] = { seedsGiven: 0, writers: {}, madeUp: false };
    }
    garden.days[yesterdayKey].writers[uid] = now;
    if (garden.type === 'group') {
      garden.days[yesterdayKey].madeUp = true;
    }

    user.streak = repairStreakOnMakeUp(user.streak, todayKey);
    if (garden.members[uid]) {
      garden.members[uid].streakCount = user.streak.count;
      garden.members[uid].lastDay = user.streak.lastDay;
    }

    const validCardStyle = this._recordPreferredCardStyle(cardStyle, user);
    const resolvedPrivate = isPrivate === undefined ? garden.type !== 'group' : Boolean(isPrivate);

    const essay = {
      id: `essay_${now}_${Math.random().toString(36).slice(2, 6)}`,
      authorUid: uid,
      authorName: user.displayName,
      regionId: targetRegionId,
      dayKey: yesterdayKey,
      content,
      wordCount,
      private: resolvedPrivate,
      cardStyle: validCardStyle,
      reward: null,
      createdAt: now,
      updatedAt: now
    };
    garden.essays.unshift(essay);

    this.notify();
    return {
      essay,
      streak: user.streak,
      yesterdayKey,
      makeUpSummary: { bridgedPreviousStreak, ...rescueImpact }
    };
  }

  // 種下種子或限定植物（data-model.md §6.3）
  plantSeed(speciesId, x, y, isLimited = false) {
    const nx = Number(x);
    const ny = Number(y);
    const uid = this.state.currentUserId;
    const user = this.state.users[uid];
    const garden = this.currentGarden();
    const region = garden.regions[garden.activeRegionId];

    if (region.status !== 'active') throw new Error('封存區域無法種植新植物');
    if (isGroupSoloRestricted(garden)) throw new Error('團體人數需達 2 人以上才開放種植，獲得的種子已為你保留在種子袋中');
    if (nx < 0 || ny < 0 || nx >= region.size || ny >= region.size) throw new Error('超出花園格子範圍');
    if (this.isCellForbidden(region, nx, ny)) throw new Error('此位置禁止擺放物件');
    if (this.isCellOccupied(region, nx, ny)) throw new Error('此位置已經有植物或裝飾，不能重疊擺放');

    const bag = isLimited ? user.limitedSeeds : getActiveSeedBag(user, garden);
    if (!bag[speciesId] || bag[speciesId] <= 0) throw new Error('沒有該品種的種子');

    const sp = this.speciesMap[speciesId];
    bag[speciesId] -= 1;
    if (bag[speciesId] <= 0) delete bag[speciesId];

    const memberCount = garden.memberUids.length;
    const reqDays = isLimited ? 1 : calcRequiredDays(sp.requiredDays, memberCount, this.config);
    const pid = `plant_${this.nowMs()}_${Math.random().toString(36).slice(2, 6)}`;

    region.plants[pid] = {
      id: pid,
      speciesId,
      x: nx,
      y: ny,
      plantedBy: uid,
      plantedDay: this.currentDayKey(garden),
      plantedAt: this.nowMs(),
      requiredDays: reqDays,
      limited: Boolean(isLimited),
      finalStage: isLimited ? 'grown' : null,
      frozen: null
    };

    this.notify();
    return region.plants[pid];
  }

  // 清除枯枝（花 5 能量）
  clearDeadPlant(gardenId, regionId, plantId) {
    const uid = this.state.currentUserId;
    const user = this.state.users[uid];
    const evalData = this.getEvaluatedRegion(gardenId, regionId);
    if (!evalData || evalData.region.status === 'snapshot') throw new Error('唯讀快照無法修改');

    const pState = evalData.plantsWithState.find(p => p.id === plantId);
    if (!pState || pState.evalState.stage !== 'dead') throw new Error('只有已死掉的枯枝可以清除');
    if (user.energy < this.config.clearWitheredCost) {
      throw new Error(`能量不足（需要 ${this.config.clearWitheredCost} 能量）`);
    }

    user.energy -= this.config.clearWitheredCost;
    delete this.state.gardens[gardenId].regions[regionId].plants[plantId];
    this.notify();
  }

  // 購買並直接擺放裝飾（無背包）
  buyAndPlaceDecor(gardenId, regionId, itemId, x, y) {
    const nx = Number(x);
    const ny = Number(y);
    const uid = this.state.currentUserId;
    const user = this.state.users[uid];
    const garden = this.state.gardens[gardenId];
    const region = garden.regions[regionId];
    if (region.status === 'snapshot') throw new Error('唯讀快照無法佈置');
    if (isGroupSoloRestricted(garden)) throw new Error('團體人數需達 2 人以上才開放購買並擺放團體島裝飾');
    if (nx < 0 || ny < 0 || nx >= region.size || ny >= region.size) throw new Error('超出花園格子範圍');

    const item = this.decorMap[itemId];
    if (!item) throw new Error('找不到該裝飾商品');
    const avail = getDecorAvailability(item, region, this.catalog.themes);
    if (!avail.unlocked) throw new Error(avail.reason);
    if (user.energy < item.cost) throw new Error(`能量不足（需要 ${item.cost} 能量）`);
    if (this.isCellForbidden(region, nx, ny)) throw new Error('此位置禁止擺放物件');
    if (this.isCellOccupied(region, nx, ny)) throw new Error('此位置已經有植物或裝飾，不能重疊擺放');

    user.energy -= item.cost;
    const did = `decor_${this.nowMs()}_${Math.random().toString(36).slice(2, 6)}`;
    region.decor[did] = { id: did, itemId, x: nx, y: ny, placedBy: uid };
    this.notify();
    return region.decor[did];
  }

  // 拆除自己的裝飾（不退能量）
  removeDecor(gardenId, regionId, decorId) {
    const uid = this.state.currentUserId;
    const region = this.state.gardens[gardenId]?.regions[regionId];
    if (!region || region.status === 'snapshot') throw new Error('無法修改此區域');
    const dec = region.decor[decorId];
    if (!dec) throw new Error('找不到該裝飾');
    if (dec.placedBy !== uid) throw new Error('只能拆除自己擺放的裝飾');
    delete region.decor[decorId];
    this.notify();
  }

  // 將已完全長成的本人植物收回背包（保留所屬月份與原島嶼 ID）
  storePlant(gardenId, regionId, plantId) {
    const uid = this.state.currentUserId;
    const user = this.state.users[uid];
    const evalData = this.getEvaluatedRegion(gardenId, regionId);
    const region = evalData?.region;
    if (!region || region.status === 'snapshot') throw new Error('唯讀快照無法修改');
    const pState = evalData.plantsWithState.find(p => p.id === plantId);
    if (!pState) throw new Error('找不到該株植物');
    if (pState.plantedBy !== uid) throw new Error('只能收回自己種植的植物');
    if (!canStorePlant(pState, pState.evalState, region, uid)) {
      throw new Error('只有已完全長成的植物可以收回背包');
    }

    user.backpack = normalizeBackpack(user.backpack);
    const raw = region.plants[plantId];
    user.backpack.plants[plantId] = {
      id: raw.id,
      speciesId: raw.speciesId,
      plantedBy: raw.plantedBy,
      plantedDay: raw.plantedDay,
      plantedAt: raw.plantedAt,
      requiredDays: raw.requiredDays,
      limited: Boolean(raw.limited),
      finalStage: 'grown',
      hadWilt: Boolean(pState.evalState.hadWilt),
      finalLevel: 5,
      flipped: Boolean(raw.flipped),
      frozen: null,
      month: region.month,
      originGardenId: region.id
    };
    delete region.plants[plantId];
    this.notify();
    return user.backpack.plants[plantId];
  }

  // 從背包擺放植物回原本所屬月份的同一座島嶼
  placeStoredPlant(gardenId, regionId, storedPlantId, x, y) {
    const nx = Number(x);
    const ny = Number(y);
    const uid = this.state.currentUserId;
    const user = this.state.users[uid];
    const garden = this.state.gardens[gardenId];
    const region = garden?.regions[regionId];
    if (!region || region.status === 'snapshot') throw new Error('唯讀快照無法佈置');
    if (isGroupSoloRestricted(garden)) throw new Error('團體人數需達 2 人以上才開放擺放植物到團體島');
    user.backpack = normalizeBackpack(user.backpack);
    const stored = user.backpack.plants[storedPlantId];
    if (!stored) throw new Error('背包中找不到該株植物');
    if (!canPlaceStoredPlant(stored, region)) {
      throw new Error('此植物僅限擺放回原本所屬月份的同一座島嶼');
    }
    if (nx < 0 || ny < 0 || nx >= region.size || ny >= region.size) throw new Error('超出花園格子範圍');
    if (this.isCellForbidden(region, nx, ny)) throw new Error('此位置禁止擺放物件');
    if (this.isCellOccupied(region, nx, ny)) throw new Error('此位置已經有植物或裝飾，不能重疊擺放');

    const placed = {
      id: stored.id,
      speciesId: stored.speciesId,
      x: nx,
      y: ny,
      plantedBy: uid,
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
    delete user.backpack.plants[storedPlantId];
    region.plants[placed.id] = placed;
    this.notify();
    return placed;
  }

  // 將當月活動島嶼上的本人裝飾收回背包
  storeDecor(gardenId, regionId, decorId) {
    const uid = this.state.currentUserId;
    const user = this.state.users[uid];
    const garden = this.state.gardens[gardenId];
    const region = garden?.regions[regionId];
    if (!region) throw new Error('找不到該區域');
    const dec = region.decor[decorId];
    if (!dec) throw new Error('找不到該裝飾');
    if (dec.placedBy !== uid) throw new Error('只能收回自己擺放的裝飾');
    const currentMonth = this.currentDayKey(garden).slice(0, 7);
    if (!canStoreDecor(dec, region, currentMonth, uid)) {
      throw new Error('只有當月經營中島嶼上的裝飾品可以收回背包');
    }

    user.backpack = normalizeBackpack(user.backpack);
    user.backpack.decor[dec.itemId] = (user.backpack.decor[dec.itemId] || 0) + 1;
    delete region.decor[decorId];
    this.notify();
    return dec.itemId;
  }

  // 從背包免費擺放裝飾至任意非快照島嶼（擺放至非當月島嶼後不可收回）
  placeStoredDecor(gardenId, regionId, itemId, x, y) {
    const nx = Number(x);
    const ny = Number(y);
    const uid = this.state.currentUserId;
    const user = this.state.users[uid];
    const garden = this.state.gardens[gardenId];
    const region = garden?.regions[regionId];
    if (!region || region.status === 'snapshot') throw new Error('唯讀快照無法佈置');
    if (isGroupSoloRestricted(garden)) throw new Error('團體人數需達 2 人以上才開放擺放裝飾到團體島');
    user.backpack = normalizeBackpack(user.backpack);
    if (!user.backpack.decor[itemId] || user.backpack.decor[itemId] <= 0) {
      throw new Error('背包中沒有該裝飾品');
    }
    const item = this.decorMap[itemId];
    if (!item) throw new Error('找不到該裝飾商品');
    const avail = getDecorAvailability(item, region, this.catalog.themes);
    if (!avail.unlocked) throw new Error(avail.reason);
    if (nx < 0 || ny < 0 || nx >= region.size || ny >= region.size) throw new Error('超出花園格子範圍');
    if (this.isCellForbidden(region, nx, ny)) throw new Error('此位置禁止擺放物件');
    if (this.isCellOccupied(region, nx, ny)) throw new Error('此位置已經有植物或裝飾，不能重疊擺放');

    user.backpack.decor[itemId] -= 1;
    if (user.backpack.decor[itemId] <= 0) delete user.backpack.decor[itemId];
    const did = `decor_${this.nowMs()}_${Math.random().toString(36).slice(2, 6)}`;
    region.decor[did] = { id: did, itemId, x: nx, y: ny, placedBy: uid };
    this.notify();
    return region.decor[did];
  }

  // 移動植物或裝飾（僅種植／擺放者本人可移動）
  moveGridItem(gardenId, regionId, kind, itemId, newX, newY) {
    const nx = Number(newX);
    const ny = Number(newY);
    const uid = this.state.currentUserId;
    const region = this.state.gardens[gardenId]?.regions[regionId];
    if (!region || region.status === 'snapshot') throw new Error('唯讀快照無法移動');
    if (nx < 0 || ny < 0 || nx >= region.size || ny >= region.size) throw new Error('超出邊界');
    if (this.isCellForbidden(region, nx, ny)) throw new Error('目標位置禁止擺放物件');
    if (this.isCellOccupied(region, nx, ny, itemId)) throw new Error('目標位置已經有植物或裝飾，不能重疊擺放');

    if (kind === 'plant') {
      const p = region.plants[itemId];
      if (!p || p.plantedBy !== uid) throw new Error('只能移動自己種植的植物');
      p.x = nx;
      p.y = ny;
    } else {
      const d = region.decor[itemId];
      if (!d || d.placedBy !== uid) throw new Error('只能移動自己擺放的裝飾');
      d.x = nx;
      d.y = ny;
    }
    this.notify();
  }

  // 水平翻轉植物或裝飾（僅種植／擺放者本人可調整方向）
  flipGridItem(gardenId, regionId, kind, itemId) {
    const uid = this.state.currentUserId;
    const region = this.state.gardens[gardenId]?.regions[regionId];
    if (!region || region.status === 'snapshot') throw new Error('唯讀快照無法修改');
    const bucket = kind === 'plant' ? region.plants : region.decor;
    const obj = bucket?.[itemId];
    const ownerField = kind === 'plant' ? 'plantedBy' : 'placedBy';
    if (!obj || obj[ownerField] !== uid) {
      throw new Error(kind === 'plant' ? '只能調整自己種植的植物方向' : '只能調整自己擺放的裝飾方向');
    }
    obj.flipped = !obj.flipped;
    this.notify();
    return obj.flipped;
  }

  // 手動分解種子換取能量（依目前花園自動或指定對應種子袋）
  decomposeSeed(speciesId, count = 1, pool = null) {
    const user = this.state.users[this.state.currentUserId];
    const resolvedPool = pool || (this.currentGarden()?.type === 'group' ? 'group' : 'personal');
    const bag = getActiveSeedBag(user, resolvedPool);
    const owned = bag[speciesId] || 0;
    if (owned < count) throw new Error('種子數量不足');
    const sp = this.speciesMap[speciesId];
    const gain = (this.config.decomposeEnergy[sp.rarity] || 2) * count;
    bag[speciesId] -= count;
    if (bag[speciesId] <= 0) delete bag[speciesId];
    user.energy += gain;
    this.notify();
    return gain;
  }

  // 擴充當月區域（個人 5->9、團體 6->9 依歷史最高人數計費；並自動收回/移位落入新禁區的物件）
  expandActiveRegion() {
    const uid = this.state.currentUserId;
    const user = this.state.users[uid];
    const garden = this.currentGarden();
    const region = garden.regions[garden.activeRegionId];
    if (region.status !== 'active') throw new Error('只有當月活動區域可以擴地');
    if (isGroupSoloRestricted(garden)) throw new Error('團體人數需達 2 人以上才開放擴地');

    const cost = this.getExpansionCost(garden, region);
    if (region.size >= 9 || cost === null) {
      throw new Error('已達最大土地尺寸（9×9）');
    }
    if (user.energy < cost) throw new Error(`能量不足（需要 ${cost} 能量）`);

    const nextSize = region.size + 1;
    const evalMap = new Map(
      (this.getEvaluatedRegion(garden.id, region.id)?.plantsWithState || []).map(p => [p.id, p.evalState])
    );
    const recallSummary = applyForbiddenExpansionRecall({
      region,
      nextSize,
      usersByUid: this.state.users,
      config: this.config,
      nowMs: this.nowMs(),
      resolvePlantEvalState: (pl) => evalMap.get(pl.id) || null
    });

    user.energy -= cost;
    region.expansions += 1;
    region.size = nextSize;
    this.notify();
    return { region, size: region.size, expansions: region.expansions, recallSummary };
  }

  // 商店花費能量購買解鎖背景（若無指定 cost 則自動自 catalog SSOT 查詢）
  buyBgTheme(themeId, cost) {
    const user = this.currentUser();
    const unlocked = this.getUnlockedBgThemes();
    if (unlocked.includes(themeId)) {
      return { success: true, alreadyOwned: true };
    }
    const theme = this.bgThemeMap ? this.bgThemeMap[themeId] : null;
    const actualCost = cost !== undefined ? Number(cost) : (theme ? theme.cost : 0);
    if (user.energy < actualCost) {
      return { success: false, reason: `能量不足（需要 ${actualCost} 能量，目前持有 ${user.energy} 能量）` };
    }
    user.energy -= actualCost;
    user.unlockedBgThemes.push(themeId);
    writeActiveBgTheme(this.storage, user.uid, themeId);
    user.activeBgTheme = themeId;
    this.notify();
    return { success: true, alreadyOwned: false };
  }

  // 開團：封存個人區域，建立 6x6 團體共用花園與邀請碼（data-model.md §6.5）
  createGroupGarden(groupName, theme) {
    const uid = this.state.currentUserId;
    const user = this.state.users[uid];
    const personalGarden = this.state.gardens[user.personalGardenId];
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const todayKey = getGameDayKey(this.nowMs(), tz, this.config.dayBoundaryHour);
    if (!canCreateGroupToday(user, todayKey)) {
      throw new Error(`今日已退出過團體，請於明日（凌晨 ${this.config.dayBoundaryHour}:00 後）再建立新團體`);
    }

    // 1. 封存目前個人區域
    if (personalGarden.activeRegionId && personalGarden.regions[personalGarden.activeRegionId]) {
      personalGarden.regions[personalGarden.activeRegionId].status = 'archived';
      personalGarden.activeRegionId = null;
    }

    // 2. 建立團體花園（附上 1 位示範小圈子好友方便立即體驗多人功能，亦可讓其他人用邀請碼加入）
    const gid = `garden_group_${Math.random().toString(36).slice(2, 7)}`;
    const monthKey = todayKey.slice(0, 7);
    const rid = `reg_${monthKey}_g1`;
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();

    const friendUid = 'user_friend_1';
    if (!this.state.users[friendUid]) {
      this.state.users[friendUid] = {
        uid: friendUid,
        displayName: '小沐(圈友)',
        personalGardenId: 'garden_personal_f1',
        activeGardenId: gid,
        energy: 80,
        seeds: {},
        limitedSeeds: {},
        backpack: { plants: {}, decor: {} },
        pity: 0,
        streak: { count: 5, lastDay: addDays(todayKey, -1), prevCount: 4, prevLastDay: null },
        milestones: [],
        dex: {},
        days: {}
      };
    }

    this.state.gardens[gid] = {
      id: gid,
      type: 'group',
      name: groupName || '晨光共筆花園',
      inviteCode: code,
      memberUids: [uid, friendUid],
      peakMemberCount: 2,
      members: {
        [uid]: { displayName: user.displayName, streakCount: user.streak.count, lastDay: user.streak.lastDay },
        [friendUid]: { displayName: '小沐(圈友)', streakCount: 5, lastDay: addDays(todayKey, -1) }
      },
      timezone: tz,
      activeRegionId: rid,
      themeVote: null,
      days: {},
      regions: {
        [rid]: {
          id: rid,
          theme: theme || 'forest',
          month: monthKey,
          status: 'active',
          size: this.config.regionSize.group,
          expansions: 0,
          createdAt: this.nowMs(),
          plants: {},
          decor: {}
        }
      },
      essays: []
    };

    this.state.invites[code] = { gardenId: gid, createdBy: uid };
    user.activeGardenId = gid;
    user.groupSeeds = {};
    this.notify();
    return { gardenId: gid, inviteCode: code };
  }

  // 透過邀請碼加入團體
  joinGroupByCode(rawCode) {
    const code = (rawCode || '').trim().toUpperCase();
    const inv = this.state.invites[code];
    if (!inv) throw new Error('找不到此邀請碼（請先建立團體或確認代碼）');

    const uid = this.state.currentUserId;
    const user = this.state.users[uid];
    const groupGarden = this.state.gardens[inv.gardenId];
    if (!groupGarden) throw new Error('團體花園不存在');
    if (groupGarden.memberUids.length >= this.config.maxGroupMembers && !groupGarden.memberUids.includes(uid)) {
      throw new Error('該團體人數已滿（上限 5 人）');
    }

    const personalGarden = this.state.gardens[user.personalGardenId];
    if (personalGarden.activeRegionId && personalGarden.regions[personalGarden.activeRegionId]) {
      personalGarden.regions[personalGarden.activeRegionId].status = 'archived';
      personalGarden.activeRegionId = null;
    }

    if (!groupGarden.memberUids.includes(uid)) {
      groupGarden.memberUids.push(uid);
    }
    groupGarden.peakMemberCount = Math.max(groupGarden.peakMemberCount || 1, groupGarden.memberUids.length);
    groupGarden.members[uid] = {
      displayName: user.displayName,
      streakCount: user.streak.count,
      lastDay: user.streak.lastDay
    };
    user.activeGardenId = groupGarden.id;
    user.groupSeeds = {};
    this.notify();
    return groupGarden;
  }

  // 退出團體：保留當下共用區域唯讀快照（snapshot）到個人相簿、銷毀團體種子袋並開新個人主題區域（data-model.md §6.5）
  leaveGroupGarden(newPersonalTheme) {
    const resolvedTheme = newPersonalTheme || Object.keys(this.catalog.themes)[0] || 'flowerbed';
    const uid = this.state.currentUserId;
    const user = this.state.users[uid];
    const groupGarden = this.currentGarden();
    if (!groupGarden || groupGarden.type !== 'group') throw new Error('目前不在團體花園中');

    const personalGarden = this.state.gardens[user.personalGardenId];
    const evalActive = this.getEvaluatedRegion(groupGarden.id, groupGarden.activeRegionId);

    if (evalActive) {
      const snapId = `snap_${evalActive.region.month}_${Math.random().toString(36).slice(2, 6)}`;
      const frozenPlants = {};
      for (const p of evalActive.plantsWithState) {
        frozenPlants[p.id] = {
          ...p,
          frozen: {
            stage: p.evalState.stage,
            progress: p.evalState.progress,
            level: p.evalState.level,
            hadWilt: Boolean(p.evalState.hadWilt),
            isPerfect: Boolean(p.evalState.isPerfect)
          }
        };
        delete frozenPlants[p.id].evalState;
      }
      personalGarden.regions[snapId] = {
        ...JSON.parse(JSON.stringify(evalActive.region)),
        id: snapId,
        name: `${groupGarden.name}（快照）`,
        status: 'snapshot',
        plants: frozenPlants
      };
    }

    groupGarden.memberUids = groupGarden.memberUids.filter(id => id !== uid);
    delete groupGarden.members[uid];

    user.activeGardenId = personalGarden.id;
    user.groupSeeds = {};
    purgeGroupBackpackPlants(user.backpack, new Set(Object.keys(groupGarden.regions || {})));
    user.lastLeftGroupDay = this.currentDayKey(personalGarden);
    const monthKey = this.currentDayKey(personalGarden).slice(0, 7);
    this.startNewMonthRegion(resolvedTheme, monthKey, personalGarden);
    this.notify();
  }

  // 模擬圈友寫一篇公開隨筆（方便測試多人共用每日 3 顆種子上限、多人成長天數 +1 與輪播混排）
  simulateTeammateWrite() {
    const garden = this.currentGarden();
    if (!garden || garden.type !== 'group') throw new Error('請先在「團體」頁面建立或加入多人花園');
    const friendUid = garden.memberUids.find(id => id !== this.state.currentUserId) || 'user_friend_1';
    const samples = [
      '今天在回家的路上看到晚霞把整片天空染成橘粉色，心情也跟著亮了起來，決定記下這一刻。',
      '讀完了一本擱置很久的小說，裡面的結局讓人很有共鳴，我們都在慢慢長成自己喜歡的模樣。',
      '早晨沖了一杯手沖咖啡，聽著窗外的鳥鳴寫下今天的隨筆，希望我們的小島快快長出新花朵！'
    ];
    const text = samples[Math.floor(Math.random() * samples.length)];
    return this.submitEssay(text, false, friendUid);
  }
}
