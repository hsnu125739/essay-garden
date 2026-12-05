// 隨筆花園：核心規則與惰性結算引擎（無外部依賴，瀏覽器與 Node 皆可直接 import）

// 1. 遊戲日計算（凌晨 dayBoundaryHour 點換日，回傳 YYYY-MM-DD）
export function getGameDayKey(dateOrMs = Date.now(), timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone, boundaryHour = 4) {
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

export function addDays(dayKey, delta) {
  const [y, m, d] = dayKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export function isLastDayOfMonth(dayKey) {
  const nextDay = addDays(dayKey, 1);
  return nextDay.slice(0, 7) !== dayKey.slice(0, 7);
}

// 團體主題投票視窗：每月最後 3 天開放（含最後一天）
export function isThemeVoteWindowOpen(dayKey) {
  return addDays(dayKey, 3).slice(0, 7) !== dayKey.slice(0, 7);
}

// 2. 字數計算：不算空白與標點；CJK 字元 1 字算 1，英文／數字連續單字算 1
export function countEssayWords(text) {
  if (!text) return 0;
  const cjkMatches = text.match(/[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]/g) || [];
  const nonCjk = text.replace(/[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]/g, ' ');
  const wordMatches = nonCjk.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || [];
  return cjkMatches.length + wordMatches.length;
}

// 3. 稀有度機率公式（以 rarityFormula.cap 正規化，確保於 offset + cap 平滑收斂且總和恆為 100%）
export function getRarityProbabilities(wordCount, config) {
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
export function rollSeed(wordCount, currentPity, theme, catalogSpecies, config, rng = Math.random) {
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
export function getStreakMultiplier(streakCount, config) {
  let mult = 1;
  for (const [days, m] of config.streakMultipliers) {
    if (streakCount >= days) mult = m;
  }
  return mult;
}

// 更新連續天數（當天第一篇寫作時呼叫）
export function advanceStreakOnWrite(streak, todayKey) {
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
export function repairStreakOnMakeUp(streak, todayKey) {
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
export function calcRequiredDays(baseDays, memberCount, config) {
  const maxMembers = Number(config?.maxGroupMembers || 5);
  const mult = config.groupGrowthMultiplier[String(Math.min(maxMembers, Math.max(1, memberCount)))] || 1;
  return Math.ceil(baseDays * mult);
}

// 依進度計算植物外觀等級：n = requiredDays + 1 天成熟的第 i = progress + 1 天為 floor(4/(n-1)*(i-1)) + 1
export function calcPlantLevel(progress, requiredDays) {
  const req = Math.max(1, Number(requiredDays) || 1);
  const prog = Math.max(0, Number(progress) || 0);
  if (prog >= req) return 5;
  return Math.min(4, Math.floor((4 * prog) / req) + 1);
}

// 6. 惰性結算單株植物狀態（Lv1 剛種下 -> 每日撰寫推進進度至 requiredDays 滿級 Lv5；缺寫 day_1 -> day_2 wilt -> day_3 dead；枯萎當天寫作可恢復原級，但無緣 perfect）
// daysMap: { [dayKey]: { essays, lastEssayAt, writers: { [uid]: ts }, madeUp } }
// gardenType: 'personal' | 'group'
// 回傳 { stage: 'growing'|'grown'|'withering'|'dead', progress, level, miss, hadWilt, isPerfect, finalStage }
export function evaluatePlantState(plant, daysMap, todayKey, gardenType = 'personal') {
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
export function getDecorAvailability(item, region, themes) {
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
export function computeNeighborAdjustedScales(items, maxTotalWidth) {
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
export function resolveGroupThemeVote(gardenId, monthKey, votesMap = {}, allThemes = ['flowerbed', 'forest', 'oasis']) {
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
export function evaluateRegionState(region, daysMap, todayKey, gardenType = 'personal') {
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
export function canMakeUpYesterday(user, todayKey, config) {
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
export function hasStreakBrokenYesterday(streak, todayKey) {
  if (!streak) return false;
  const dayBefore = addDays(todayKey, -2);
  if (streak.lastDay === todayKey) {
    return streak.prevLastDay === dayBefore && (streak.prevCount || 0) > 0;
  }
  return streak.lastDay === dayBefore && (streak.count || 0) > 0;
}

// 13. 模擬將昨天標記為已補寫後，判斷單株植物是否可脫離死亡狀態
export function canRescuePlantByMakeUp(plant, baseDays, todayKey, gardenType = 'personal') {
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
export function countMakeUpRescueImpact(region, baseDays, todayKey, gardenType = 'personal') {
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
export function isCellOccupied(itemsOrRegion, x, y, ignoreItemId = null) {
  if (!itemsOrRegion) return false;
  const src = itemsOrRegion.items || itemsOrRegion;
  const nx = Number(x);
  const ny = Number(y);
  const matches = item => item && item.id !== ignoreItemId && Number(item.x) === nx && Number(item.y) === ny;
  return Object.values(src.plants || {}).some(matches) || Object.values(src.decor || {}).some(matches);
}

// 15. 檢查格子 (x, y) 是否在禁止擺放設定中（依島嶼主題與尺寸判定）
export function isCellForbidden(region, x, y, config) {
  const list = config?.forbiddenCells?.[region?.theme]?.[String(region?.size)];
  if (!Array.isArray(list) || list.length === 0) return false;
  const nx = Number(x);
  const ny = Number(y);
  return list.some(pair => pair[0] === nx && pair[1] === ny);
}

// 16. 正規化背包資料結構（{ plants: {}, decor: {} }）
export function normalizeBackpack(raw) {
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
export function canStorePlant(plant, evalState, region, uid) {
  if (!plant || !evalState || !region || !uid) return false;
  if (region.status === 'snapshot') return false;
  if (plant.plantedBy !== uid) return false;
  return evalState.stage === 'grown';
}

// 18. 判定背包內植物是否可擺放至目標島嶼（非快照、限同月份且同一座原島嶼，不可跨島）
export function canPlaceStoredPlant(storedPlant, region) {
  if (!storedPlant || !region) return false;
  if (region.status === 'snapshot') return false;
  const regionId = region.id || region.gardenId;
  return Boolean(regionId && storedPlant.originGardenId === regionId && storedPlant.month === region.month);
}

// 19. 判定島上裝飾是否可收回背包（僅當月經營中島嶼且為擺放者本人）
export function canStoreDecor(decor, region, currentMonth, uid) {
  if (!decor || !region || !uid) return false;
  if (region.status !== 'active' || region.month !== currentMonth) return false;
  return decor.placedBy === uid;
}

// 15. 計算頂部優先提示條（順序：團體換月投票 -> 枯萎搶救 -> 昨天斷簽／剛死植物補寫 -> 月底裝飾收回提醒）
export function computePriorityBanner({ garden, user, evalActive, todayKey, config } = {}) {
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
export function selectCarouselEssays(gardens, uid, activeGardenId) {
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
export function orderEvaluatedRegions(regionsWithEval, activeRegionId) {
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
export function findResumablePersonalRegion(personalRegions, monthKey) {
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
export function calcOverflowEnergy(wordCount, config) {
  const raw = Math.floor((Number(wordCount) || 0) / config.overflowWordsPerEnergy);
  const cap = Number(config.maxOverflowEnergyPerEssay);
  return Number.isFinite(cap) && cap > 0 ? Math.min(cap, raw) : raw;
}

// 19. 判定團體島是否處於「僅 1 人」限制狀態（僅開放寫隨筆抽種子進袋，不開放擴地、買／擺物品、種植）
export function isGroupSoloRestricted(gardenOrGroup) {
  if (!gardenOrGroup) return false;
  const isGroup = gardenOrGroup.type === 'group' || gardenOrGroup.ownerType === 'group' || Array.isArray(gardenOrGroup.memberUids) && !gardenOrGroup.personalGardenId && gardenOrGroup.type !== 'personal';
  if (!isGroup) return false;
  return (gardenOrGroup.memberUids || []).length < 2;
}

// 20. 依區域類型與團體歷史最高人數取得下一次擴地能量需求（已達 9x9 回傳 null）
export function getExpansionCost(ownerType, expansions, peakMembers, config) {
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
export function getActiveSeedBag(user, gardenOrType) {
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

export function getUserGroupSeedsUsedToday(user, dayKey) {
  if (!user || !dayKey) return 0;
  return user.groupSeedDay === dayKey ? Number(user.groupSeedsToday || 0) : 0;
}

export function canCreateGroupToday(user, todayKey) {
  if (!user || !todayKey) return true;
  return !user.lastLeftGroupDay || user.lastLeftGroupDay !== todayKey;
}

// 21b. 計算每日種子池上限：個人固定 config.dailySeedCap (3)；團體 1~3 人為 3、4 人為 4、5 人為 5
export function getDailySeedCap(gardenOrGroup, config) {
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
export function listGroupBackpackPlants(backpack, groupRegionIds) {
  const plants = backpack?.plants;
  if (!plants || !groupRegionIds) return [];
  const hasId = groupRegionIds instanceof Set
    ? (id) => groupRegionIds.has(id)
    : (id) => Boolean(groupRegionIds[id]);
  return Object.values(plants).filter((p) => p && hasId(p.originGardenId));
}

export function purgeGroupBackpackPlants(backpack, groupRegionIds) {
  const list = listGroupBackpackPlants(backpack, groupRegionIds);
  for (const p of list) {
    delete backpack.plants[p.id];
  }
  return list.length;
}

// 22. 預覽擴建後因新景觀禁區而受影響的物件數量（供確認提示）
export function previewForbiddenExpansionRecall(region, nextSize, config) {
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

export function findNearestFreeCell(region, size, fromX, fromY, ignorePlantId, config) {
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
export function applyForbiddenExpansionRecall({ region, nextSize, usersByUid, config, nowMs, resolvePlantEvalState }) {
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
export function settleEssayWrite({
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
