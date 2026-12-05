// 隨筆花園：2.5D 等距島嶼幾何、圖素渲染與手勢縮放舞台深模組
import {
  calcPlantLevel,
  computeNeighborAdjustedScales,
  isCellForbidden
} from './engine.js?v=20261205p';

const BASE_GRID_N = 5;
const BASE_GRID_HALF_H = 91;
const BASE_GRID_CENTER_Y = -64;
const BASE_ISLAND_TOP_Y = -175;
const CANOPY_HEADROOM = 62.3;

const HOME_VB_X = -215;
const HOME_VB_W = 430;
const HOME_VB_H = 450;
const FULL_VB_X = -300;
const FULL_VB_W = 600;
const FULL_VB_H = 580;

const ISLAND_X_EDGE_PAD_PX = 20;
const ISLAND_BOT_PAD_PX = 84;
const ISLAND_FULL_TOP_PAD_PX = 44; // 最高樹冠（(0,0) 完美神木）距全螢幕上方橫幅留白

const MIN_ZOOM = 0.65;
const MAX_ZOOM = 3.0;
const FULL_DEFAULT_ZOOM = { 8: 0.88, 9: 0.85 };
const HOME_MAX_SCREEN_WIDTH_RATIO = 0.98;

export function getDefaultFullZoom(regionSize) {
  return FULL_DEFAULT_ZOOM[Number(regionSize)] ?? 1;
}

export function computeHomeFitZoom(regionSize, svgRect, screenWidth, dims) {
  const baseScale = computeSvgViewportScale(svgRect, { width: HOME_VB_W, height: HOME_VB_H });
  const sw = Number(screenWidth);
  if (!baseScale || !Number.isFinite(sw) || sw <= 0) return 1;
  const geom = getIslandGeometry(regionSize, dims);
  const renderedW = geom.islW * baseScale;
  if (!(renderedW > 0)) return 1;
  return Math.min(1, (HOME_MAX_SCREEN_WIDTH_RATIO * sw) / renderedW);
}

function parseSizeRule(ruleStr) {
  const s = String(ruleStr || '').trim().toUpperCase();
  const mode = s[0] === 'W' ? 'width' : (s[0] === 'H' ? 'height' : null);
  const size = Number(s.slice(1));
  if (!mode || !Number.isFinite(size) || size <= 0) {
    throw new Error(`Invalid sprite size rule: ${ruleStr}`);
  }
  return { mode, size };
}

function buildSpriteRuleMaps(catalogData, spriteScale) {
  const presets = spriteScale?.plantSizePresets || {};
  const speciesRuleMap = {};
  for (const sp of catalogData?.species || []) {
    const rawRule = presets[sp.size] || sp.size;
    speciesRuleMap[sp.id] = parseSizeRule(rawRule);
  }
  const decorRuleMap = {};
  for (const dc of catalogData?.decor || []) {
    decorRuleMap[dc.id] = parseSizeRule(dc.size);
  }
  return { speciesRuleMap, decorRuleMap };
}

function getSpriteRenderDims(spec, dims, spriteScaleConfig, ruleMaps) {
  const { standardSpriteWidth = 220, tileWidth = 68.8, stageRatios = {} } = spriteScaleConfig || {};
  const uniformScale = tileWidth / standardSpriteWidth;
  const naturalW = dims.w || standardSpriteWidth;
  const naturalH = dims.h || standardSpriteWidth;
  const aspect = naturalW / naturalH;

  let ruleObj;
  let ratio = 1.0;

  if (spec.itemId) {
    ruleObj = ruleMaps.decorRuleMap[spec.itemId];
  } else {
    ruleObj = ruleMaps.speciesRuleMap[spec.speciesId];
    const sk = spec.stageKey || 'Lv5';
    ratio = stageRatios[sk] != null ? Number(stageRatios[sk]) : 1.0;
  }
  if (!ruleObj) throw new Error(`Missing sprite rule for ${spec.itemId || spec.speciesId}`);

  let renderW;
  let renderH;
  if (ruleObj.mode === 'height') {
    renderH = ruleObj.size * ratio * uniformScale;
    renderW = renderH * aspect;
  } else {
    renderW = ruleObj.size * ratio * uniformScale;
    renderH = renderW / aspect;
  }

  return { renderW, renderH };
}

export function getPlantSpriteSpec(sp, pState) {
  const st = pState.evalState || {};
  const stage = st.stage; // 'growing' | 'grown' | 'withering' | 'dead'
  const fileName = sp.file || `${sp.id}_${sp.name}.webp`;

  if (stage === 'grown') {
    const dir = st.isPerfect ? 'perfect' : 'Lv5';
    return { path: `./assets/plants/${dir}/${fileName}`, stageKey: dir, speciesId: sp.id };
  }

  const rawLv = st.level || calcPlantLevel(st.progress || 0, pState.requiredDays || sp.requiredDays);
  const lv = Math.min(4, Math.max(1, rawLv));

  if (stage === 'dead') {
    return { path: `./assets/plants/Lv${lv}_dead/${fileName}`, stageKey: `Lv${lv}_dead`, speciesId: sp.id };
  }
  if (stage === 'withering') {
    return { path: `./assets/plants/Lv${lv}_wilt/${fileName}`, stageKey: `Lv${lv}_wilt`, speciesId: sp.id };
  }
  return { path: `./assets/plants/Lv${lv}/${fileName}`, stageKey: `Lv${lv}`, speciesId: sp.id };
}

export function getDecorSpriteSpec(itemId, decorMap, fallbackDecor = { id: 'dec_bench', name: '暖木小長椅' }) {
  const dc = (decorMap && decorMap[itemId]) || fallbackDecor;
  const fileName = dc.file || `${dc.id}_${dc.name}.webp`;
  return { path: `./assets/decor/${fileName}`, itemId: dc.id, anchorY: dc.anchorY, offsetX: dc.offsetX };
}

function getIslandGeometry(regionSize, dimsTable, tileWidth = 0) {
  if (!dimsTable || !dimsTable[BASE_GRID_N]) {
    throw new Error('Missing config.spriteScale.islandDims');
  }
  const N = Math.min(9, Math.max(BASE_GRID_N, Number(regionSize) || BASE_GRID_N));
  const islandScale = N / BASE_GRID_N;
  const baseDims = dimsTable[BASE_GRID_N];
  const dims = dimsTable[N] || { w: baseDims.w * islandScale, h: baseDims.h * islandScale };
  const islW = dims.w;
  const islH = dims.h;
  const islX = -islW / 2;
  const islY = BASE_ISLAND_TOP_Y * islandScale;
  const cellW = (Number(tileWidth) || 0) / 2;
  const cellH = BASE_GRID_HALF_H / BASE_GRID_N;
  const gridCenterY = BASE_GRID_CENTER_Y * islandScale;
  const gridHalfH = BASE_GRID_HALF_H * islandScale;
  return {
    N,
    islandScale,
    islW,
    islH,
    islX,
    islY,
    landHalfW: islW / 2,
    bottomY: islY + islH,
    fullCenterY: islY + islH / 2,
    homeCenterY: islY + 0.3 * islW,
    cellW,
    cellH,
    gridHalfW: cellW * N,
    gridHalfH,
    gridCenterY,
    islandTop: gridCenterY - gridHalfH - CANOPY_HEADROOM,
    grassBottom: gridCenterY + gridHalfH
  };
}

function gridCellToIslandCoord(x, y, N, tileWidth, dimsTable) {
  const geom = getIslandGeometry(N, dimsTable, tileWidth);
  const u = (x + 0.5) / geom.N;
  const v = (y + 0.5) / geom.N;
  return {
    x: (u - v) * geom.gridHalfW,
    y: geom.gridCenterY + (u + v - 1.0) * geom.gridHalfH,
    cellW: geom.cellW,
    cellH: geom.cellH
  };
}

function getIslandTransform(pan, zoom) {
  const p = pan || { x: 0, y: 0 };
  const z = zoom || 1;
  return `translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)}) scale(${z.toFixed(3)})`;
}

/**
 * Compute uniform SVG preserveAspectRatio="xMidYMid meet" scale from element rect to viewBox.
 * @param {{ width: number, height: number }} rect
 * @param {{ width: number, height: number }} vb
 * @returns {number}
 */
export function computeSvgViewportScale(rect, vb) {
  if (!rect || !vb) return 0;
  const rw = Number(rect.width);
  const rh = Number(rect.height);
  const vw = Number(vb.width);
  const vh = Number(vb.height);
  if (!(rw > 0) || !(rh > 0) || !(vw > 0) || !(vh > 0)) return 0;
  return Math.min(rw / vw, rh / vh);
}

/**
 * Compute aligned SVG viewBox metrics for 'home' or 'full' island mode without DOM access.
 * @param {'home' | 'full'} mode
 * @param {number} regionSize
 * @param {{ svgRect: { top: number, width: number, height: number }, cardRect?: { top: number, width: number, height: number }, zoneTop?: number, zoneBottom?: number, targetScreenY?: number, winH?: number, navTop?: number }} viewport
 * @param {Record<number, { w: number, h: number }>} dims
 * @returns {{ x: number, y: number, width: number, height: number, scale: number, viewBox: string } | null}
 */
export function computeIslandViewBox(mode, regionSize, viewport, dims) {
  if (mode !== 'home' && mode !== 'full') {
    throw new Error(`Invalid island viewBox mode: ${mode}`);
  }
  if (!viewport || !viewport.svgRect) return null;

  const geom = getIslandGeometry(regionSize, dims);
  if (mode === 'home') {
    const sr = viewport.svgRect;
    const cr = viewport.cardRect || sr;
    const scale = computeSvgViewportScale(sr, { width: HOME_VB_W, height: HOME_VB_H });
    if (!scale || !(Number(cr.width) > 0) || !(Number(cr.height) > 0)) return null;
    const targetScreenY = Number.isFinite(viewport.targetScreenY)
      ? Number(viewport.targetScreenY)
      : (Number(viewport.zoneTop) + Number(viewport.zoneBottom)) / 2;
    const svgBaseCenterY = Number(cr.top) + Number(cr.height) / 2;
    if (!Number.isFinite(targetScreenY) || !Number.isFinite(svgBaseCenterY)) return null;
    const hz = Number(viewport.zoom) > 0 ? Number(viewport.zoom) : 1;
    const vbCy = (hz * geom.homeCenterY) - (targetScreenY - svgBaseCenterY) / scale;
    const y = vbCy - HOME_VB_H / 2;
    return {
      x: HOME_VB_X,
      y,
      width: HOME_VB_W,
      height: HOME_VB_H,
      scale,
      viewBox: `${HOME_VB_X} ${y.toFixed(1)} ${HOME_VB_W} ${HOME_VB_H}`
    };
  }

  const sr = viewport.svgRect;
  const scale = computeSvgViewportScale(sr, { width: FULL_VB_W, height: FULL_VB_H });
  const winH = Number(viewport.winH);
  if (!scale || !Number.isFinite(winH)) return null;
  const navTop = Number.isFinite(viewport.navTop) ? Number(viewport.navTop) : winH - 65;
  // 目標中心：對齊至視窗中心下方 50px；底線：泥土尖端絕不插入最下方選單
  const targetScreenY = winH / 2 + 50;
  const svgBaseCenterY = Number(sr.top) + Number(sr.height) / 2;
  if (!Number.isFinite(svgBaseCenterY)) return null;
  const vbCyTarget = geom.fullCenterY - (targetScreenY - svgBaseCenterY) / scale;
  const vbCyMin = geom.bottomY - ((navTop - 12) - svgBaseCenterY) / scale;
  const vbCy = Math.max(vbCyTarget, vbCyMin);
  const y = vbCy - FULL_VB_H / 2;
  return {
    x: FULL_VB_X,
    y,
    width: FULL_VB_W,
    height: FULL_VB_H,
    scale,
    viewBox: `${FULL_VB_X} ${y.toFixed(1)} ${FULL_VB_W} ${FULL_VB_H}`
  };
}

/**
 * Clamp island pan (x, y) within safe viewport bounds for the given zoom and region size.
 * @param {{ containerRect: { width: number, height: number }, svgRect: { width: number, height: number }, viewBox: { x: number, y: number, width: number, height: number }, panX?: number, panY?: number, zoom?: number, regionSize?: number, topPadPx?: number, botPadPx?: number, xEdgePadPx?: number, dims?: Record<number, { w: number, h: number }> }} [params]
 * @returns {{ x: number, y: number }}
 */
export function clampIslandPanMetrics({
  containerRect,
  svgRect,
  viewBox,
  panX = 0,
  panY = 0,
  zoom = 1,
  regionSize = BASE_GRID_N,
  topPadPx = ISLAND_FULL_TOP_PAD_PX,
  botPadPx = ISLAND_BOT_PAD_PX,
  xEdgePadPx = ISLAND_X_EDGE_PAD_PX,
  dims
} = {}) {
  const px = Number(panX) || 0;
  const py = Number(panY) || 0;
  const z = Number(zoom) || 1;
  const scale = computeSvgViewportScale(svgRect, viewBox);
  if (
    !containerRect ||
    !(Number(containerRect.width) > 0) ||
    !(Number(containerRect.height) > 0) ||
    !scale
  ) {
    return { x: px, y: py };
  }

  const vbCx = Number(viewBox.x) + Number(viewBox.width) / 2;
  const vbCy = Number(viewBox.y) + Number(viewBox.height) / 2;
  const halfStageW = (Number(containerRect.width) / 2) / scale;
  const halfStageH = (Number(containerRect.height) / 2) / scale;
  const stageTop = vbCy - halfStageH;
  const stageBottom = vbCy + halfStageH;

  const geom = getIslandGeometry(regionSize, dims);
  const overflowX = z * geom.landHalfW - halfStageW;
  const maxPanX = overflowX <= 0 ? 0 : overflowX + Math.min(xEdgePadPx / scale, overflowX);
  const x = Math.max(vbCx - maxPanX, Math.min(vbCx + maxPanX, px)) || 0;

  const maxPy = 220 * Math.max(1, z);
  const minPyTop = (stageTop + topPadPx / scale) - z * geom.islandTop;
  const minPyBot = (stageBottom - botPadPx / scale) - z * geom.grassBottom;
  const minPy = Math.min(0, Math.min(maxPy, Math.min(minPyTop, minPyBot)));
  const y = Math.max(minPy, Math.min(maxPy, py)) || 0;

  return { x, y };
}

function renderIsometricIsland(evalData, options) {
  const { region, plantsWithState, decorList } = evalData;
  const {
    config,
    catalog,
    ruleMaps,
    getSpeciesMeta,
    getDecorMeta,
    assetVer,
    getSpriteDims
  } = options;
  const theme = region.theme || 'flowerbed';
  const isPlacing = Boolean(options.placingMode);
  const pan = options.pan || { x: 0, y: 0 };
  const zoom = options.zoom || 1;
  const verQuery = assetVer ? `?v=${assetVer}` : '';

  const { standardSpriteWidth, tileWidth, maxAdjacentTiles, islandDims } = config.spriteScale;
  const geom = getIslandGeometry(region.size, islandDims, tileWidth);
  const islandUrl = options.islandUrl || `./assets/islands/${theme}_${geom.N}x${geom.N}.webp${verQuery}`;
  const islandStatus = options.islandStatus || 'loaded';
  const cx = (geom.islX + geom.islW / 2).toFixed(1);
  const cy = (geom.islY + geom.islH * 0.56).toFixed(1);
  const placeholderSvg = islandStatus === 'loaded' ? '' : `
    <g>
      <polygon points="${cx},${(geom.islY + geom.islH * 0.34).toFixed(1)} ${(geom.islX + geom.islW * 0.86).toFixed(1)},${cy} ${cx},${(geom.islY + geom.islH * 0.78).toFixed(1)} ${(geom.islX + geom.islW * 0.14).toFixed(1)},${cy}"
               fill="${islandStatus === 'error' ? '#fdecec' : '#e2f1ea'}" fill-opacity="0.88"
               stroke="${islandStatus === 'error' ? '#d97777' : '#74a895'}" stroke-width="2" stroke-dasharray="6 4"/>
      ${islandStatus === 'error' ? `
        <g data-island-retry="1" class="cursor-pointer">
          <rect x="${Number(cx) - 86}" y="${Number(cy) - 16}" width="172" height="32" rx="16" fill="#fffdf8" stroke="#c96b6b" stroke-width="1.5"/>
          <text x="${cx}" y="${Number(cy) + 4}" text-anchor="middle" fill="#9f2e2e" font-size="12" font-weight="700">島嶼圖載入失敗・點此重試</text>
        </g>
      ` : `
        <text x="${cx}" y="${Number(cy) + 4}" text-anchor="middle" fill="#2b5e4e" font-size="13" font-weight="700">小島載入中…</text>
      `}
    </g>`;
  const svg = `
    ${placeholderSvg}
    <image href="${islandUrl}" x="${geom.islX.toFixed(1)}" y="${geom.islY.toFixed(1)}" width="${geom.islW.toFixed(1)}" height="${geom.islH.toFixed(1)}" preserveAspectRatio="none"${islandStatus === 'error' ? ' opacity="0.15"' : ''}/>`;

  const maxAdjacentWidth = tileWidth * maxAdjacentTiles;
  const byCoord = new Map();
  const scaleInputs = [];
  const registerEntry = (x, y, spec, flipped = false) => {
    const key = `${Number(x)},${Number(y)}`;
    if (byCoord.has(key)) return;
    const dims = getSpriteDims(spec.path, standardSpriteWidth);
    const { renderW, renderH } = getSpriteRenderDims(spec, dims, config.spriteScale, ruleMaps);
    byCoord.set(key, { spec, dims, width: renderW, height: renderH, flipped: Boolean(flipped) });
    scaleInputs.push({ key, x: Number(x), y: Number(y), width: renderW });
  };

  for (const p of plantsWithState) {
    const sp = (getSpeciesMeta && getSpeciesMeta(p.speciesId)) || catalog.species[0];
    registerEntry(p.x, p.y, getPlantSpriteSpec(sp, p), Boolean(p.flipped));
  }
  const fallbackDecor = catalog?.decor?.[0];
  for (const d of decorList) {
    const dc = (getDecorMeta && getDecorMeta(d.itemId)) || fallbackDecor;
    registerEntry(d.x, d.y, getDecorSpriteSpec(d.itemId, dc ? { [d.itemId]: dc } : null, fallbackDecor), Boolean(d.flipped));
  }

  const effectiveWidths = computeNeighborAdjustedScales(scaleInputs, maxAdjacentWidth);

  const coords = [];
  for (let x = 0; x < geom.N; x++) {
    for (let y = 0; y < geom.N; y++) coords.push({ x, y });
  }
  coords.sort((a, b) => (a.x + a.y) - (b.x + b.y) || (a.x - a.y) - (b.x - b.y));

  const overlays = [...(catalog?.islandOverlays?.[`${theme}_${geom.N}x${geom.N}`] || [])].sort((a, b) => a.depth - b.depth);
  let ovIdx = 0;

  let spritesLayer = '';
  let hitAndSlotsLayer = '';
  const appendOverlay = (ov) => {
    const ox = geom.islX + ov.rx * geom.islW;
    const oy = geom.islY + ov.ry * geom.islH;
    const ow = ov.rw * geom.islW;
    const oh = ov.rh * geom.islH;
    spritesLayer += `<image href="./assets/islands/overlays/${ov.file}${verQuery}" x="${ox.toFixed(2)}" y="${oy.toFixed(2)}" width="${ow.toFixed(2)}" height="${oh.toFixed(2)}" preserveAspectRatio="none" data-island-overlay="${ov.file}" style="pointer-events:none;"/>`;
  };

  for (const { x, y } of coords) {
    const cellDepth = x + y;
    while (ovIdx < overlays.length && overlays[ovIdx].depth < cellDepth) {
      appendOverlay(overlays[ovIdx++]);
    }
    const c = gridCellToIslandCoord(x, y, geom.N, tileWidth, islandDims);
    const key = `${x},${y}`;
    const entry = byCoord.get(key);
    const isOccupied = Boolean(entry);
    const isForbidden = isCellForbidden(region, x, y, config);

    if (entry) {
      const w = effectiveWidths.get(key) || entry.width;
      const h = w * (entry.height / entry.width);
      const anchorY = entry.spec.anchorY ?? 0.80;
      const offsetX = entry.spec.offsetX ?? 0;
      const sx = c.x - w / 2 + w * offsetX;
      const sy = c.y - h * anchorY;
      const flipAttr = entry.flipped ? ` transform="translate(${(2 * c.x).toFixed(1)}, 0) scale(-1, 1)"` : '';
      spritesLayer += `<image href="${entry.spec.path}${verQuery}" x="${sx.toFixed(1)}" y="${sy.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"${flipAttr} ${isPlacing ? 'opacity="0.38"' : ''} style="pointer-events:none;"/>`;
    }

    if (isPlacing && !isOccupied && !isForbidden) {
      hitAndSlotsLayer += `
        <ellipse cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" rx="${(c.cellW * 0.58).toFixed(1)}" ry="${(c.cellH * 0.58).toFixed(1)}"
          fill="rgba(255,253,248,0.85)" stroke="#1d4237" stroke-width="1.8" stroke-dasharray="3 2" class="slot-pulse" style="pointer-events:none;"/>`;
    }

    if (options.interactive && (isOccupied || !isForbidden)) {
      const hitScale = isPlacing ? 1.12 : 0.98;
      const pts = [
        `${c.x.toFixed(1)},${(c.y - c.cellH * hitScale).toFixed(1)}`,
        `${(c.x + c.cellW * hitScale).toFixed(1)},${c.y.toFixed(1)}`,
        `${c.x.toFixed(1)},${(c.y + c.cellH * hitScale).toFixed(1)}`,
        `${(c.x - c.cellW * hitScale).toFixed(1)},${c.y.toFixed(1)}`
      ].join(' ');
      hitAndSlotsLayer += `<polygon points="${pts}" fill="transparent" class="cursor-pointer hover:fill-white/30 transition" data-cell-x="${x}" data-cell-y="${y}"/>`;
    }
  }
  while (ovIdx < overlays.length) appendOverlay(overlays[ovIdx++]);

  return `<g class="island-pan-layer" transform="${getIslandTransform(pan, zoom)}">${svg}${spritesLayer}${hitAndSlotsLayer}</g>`;
}

export function createIslandStage({
  config,
  catalog,
  getSpeciesMeta,
  getDecorMeta,
  assetVer = '',
  getScreen,
  isPlacingMode,
  onCellClick
}) {
  const ruleMaps = buildSpriteRuleMaps(catalog, config.spriteScale);
  const islandDims = config.spriteScale.islandDims;
  const verQuery = assetVer ? `?v=${assetVer}` : '';

  let context = null;
  let pan = { x: 0, y: 0 };
  let zoom = null;
  let lastFullKey = null;
  let didDrag = false;
  const spriteSizeCache = new Map();
  let spriteRenderQueued = false;
  let bindController = null;
  const islandLoadStatus = new Map();
  const islandRetryCount = new Map();

  const getIslandAssetState = (region) => {
    const N = Math.min(9, Math.max(BASE_GRID_N, region.size));
    const baseKey = `${region.theme}_${N}x${N}`;
    const nonce = islandRetryCount.get(baseKey) || 0;
    const url = `./assets/islands/${baseKey}.webp${verQuery}${nonce ? `${verQuery ? '&' : '?'}r=${nonce}` : ''}`;
    let status = islandLoadStatus.get(url);
    if (!status) {
      const img = new Image();
      img.onload = () => {
        if (islandLoadStatus.get(url) === 'loaded') return;
        islandLoadStatus.set(url, 'loaded');
        if (context) render(context.viewGarden, context.evalData);
      };
      img.onerror = () => {
        islandLoadStatus.set(url, 'error');
        if (context) render(context.viewGarden, context.evalData);
      };
      img.src = url;
      if (img.complete && img.naturalWidth > 0) {
        status = 'loaded';
        islandLoadStatus.set(url, 'loaded');
      } else {
        status = 'loading';
        islandLoadStatus.set(url, 'loading');
      }
    }
    return { url, status, baseKey };
  };

  const getSpriteDims = (path, fallbackSize) => {
    const cached = spriteSizeCache.get(path);
    if (cached && cached !== 'loading') return cached;
    if (!cached) {
      spriteSizeCache.set(path, 'loading');
      const img = new Image();
      img.onload = () => {
        spriteSizeCache.set(path, {
          w: img.naturalWidth || fallbackSize,
          h: img.naturalHeight || fallbackSize
        });
        if (!spriteRenderQueued) {
          spriteRenderQueued = true;
          requestAnimationFrame(() => {
            spriteRenderQueued = false;
            if (context) render(context.viewGarden, context.evalData);
          });
        }
      };
      img.onerror = () => {
        spriteSizeCache.set(path, { w: fallbackSize, h: fallbackSize });
      };
      img.src = `${path}${verQuery}`;
    }
    return { w: fallbackSize, h: fallbackSize };
  };

  const getHomeZoom = (regionSize) => {
    const homeSvg = document.getElementById('home-island-svg');
    if (!homeSvg) return 1;
    return computeHomeFitZoom(regionSize, homeSvg.getBoundingClientRect(), window.innerWidth, islandDims);
  };

  const alignViewBox = (mode, regionSize, homeZoomOverride = null) => {
    if (mode === 'home') {
      const homeCard = document.getElementById('home-garden-card');
      const homeSvg = document.getElementById('home-island-svg');
      const carousel = document.getElementById('essay-carousel');
      const pill = document.querySelector('#home-floating-info .sky-pill');
      if (!homeCard || !homeSvg || !carousel || !pill) return;
      const padBot = parseFloat(getComputedStyle(carousel).paddingBottom) || 0;
      const res = computeIslandViewBox('home', regionSize, {
        svgRect: homeSvg.getBoundingClientRect(),
        cardRect: homeCard.getBoundingClientRect(),
        zoneTop: carousel.getBoundingClientRect().bottom - padBot,
        zoneBottom: pill.getBoundingClientRect().top,
        zoom: homeZoomOverride ?? context?.homeZoom ?? 1
      }, islandDims);
      if (res) homeSvg.setAttribute('viewBox', res.viewBox);
      return;
    }

    const fullSvg = document.getElementById('full-island-svg');
    if (!fullSvg) return;
    const winH = window.innerHeight;
    const navEl = document.getElementById('garden-bottom-nav');
    const res = computeIslandViewBox('full', regionSize, {
      svgRect: fullSvg.getBoundingClientRect(),
      winH,
      navTop: navEl ? navEl.getBoundingClientRect().top : winH - 65
    }, islandDims);
    if (res) fullSvg.setAttribute('viewBox', res.viewBox);
  };

  const clampPan = (containerEl, svgEl, px, py, z) => clampIslandPanMetrics({
    containerRect: containerEl.getBoundingClientRect(),
    svgRect: svgEl.getBoundingClientRect(),
    viewBox: svgEl.viewBox.baseVal,
    panX: px,
    panY: py,
    zoom: z,
    regionSize: context?.evalData?.region?.size || BASE_GRID_N,
    topPadPx: ISLAND_FULL_TOP_PAD_PX,
    dims: islandDims
  });

  const scheduleViewBoxAlign = (mode) => {
    requestAnimationFrame(() => {
      if (getScreen() === mode && context) {
        alignViewBox(mode, context.evalData.region.size);
      }
    });
  };

  const render = (viewGarden, evalData) => {
    context = { viewGarden, evalData };
    const islandAsset = getIslandAssetState(evalData.region);
    const sharedOpts = {
      config,
      catalog,
      ruleMaps,
      getSpeciesMeta,
      getDecorMeta,
      assetVer,
      getSpriteDims,
      islandUrl: islandAsset.url,
      islandStatus: islandAsset.status
    };

    if (getScreen() === 'home') {
      const homeSvg = document.getElementById('home-island-svg');
      const homeZoom = getHomeZoom(evalData.region.size);
      context.homeZoom = homeZoom;
      alignViewBox('home', evalData.region.size, homeZoom);
      homeSvg.innerHTML = renderIsometricIsland(evalData, {
        ...sharedOpts,
        interactive: false,
        placingMode: false,
        pan: { x: 0, y: 0 },
        zoom: homeZoom
      });
      scheduleViewBoxAlign('home');
      return;
    }

    const fullVp = document.getElementById('full-garden-viewport');
    const fullSvg = document.getElementById('full-island-svg');
    const fullKey = `${evalData.region.id}:${evalData.region.size}`;
    if (zoom === null || lastFullKey !== fullKey) {
      pan = { x: 0, y: 0 };
      zoom = getDefaultFullZoom(evalData.region.size);
      lastFullKey = fullKey;
    }
    alignViewBox('full', evalData.region.size);
    pan = clampPan(fullVp, fullSvg, pan.x, pan.y, zoom);
    fullSvg.innerHTML = renderIsometricIsland(evalData, {
      ...sharedOpts,
      interactive: true,
      placingMode: isPlacingMode(),
      pan,
      zoom
    });
    scheduleViewBoxAlign('garden');
  };

  const alignActiveViewBox = () => {
    if (!context) return;
    const screen = getScreen();
    if (screen === 'home') {
      const homeZoom = getHomeZoom(context.evalData.region.size);
      context.homeZoom = homeZoom;
      const g = document.querySelector('#home-island-svg .island-pan-layer');
      if (g) g.setAttribute('transform', getIslandTransform({ x: 0, y: 0 }, homeZoom));
      alignViewBox('home', context.evalData.region.size, homeZoom);
    } else if (screen === 'garden') alignViewBox('full', context.evalData.region.size);
  };

  const resetView = () => {
    pan = { x: 0, y: 0 };
    zoom = null;
    lastFullKey = null;
  };

  const retryVisibleIsland = () => {
    if (!context) return false;
    const reg = context.evalData.region;
    const baseKey = `${reg.theme}_${Math.min(9, Math.max(BASE_GRID_N, reg.size))}x${Math.min(9, Math.max(BASE_GRID_N, reg.size))}`;
    islandRetryCount.set(baseKey, (islandRetryCount.get(baseKey) || 0) + 1);
    render(context.viewGarden, context.evalData);
    return true;
  };

  const bind = () => {
    if (bindController) bindController.abort();
    const containerEl = document.getElementById('full-garden-viewport');
    const svgEl = document.getElementById('full-island-svg');
    if (!containerEl || !svgEl) return;

    bindController = new AbortController();
    const { signal } = bindController;

    const activePointers = new Map();
    let panStart = null;
    let pinchStart = null;

    const applyTransform = () => {
      const g = svgEl.querySelector('.island-pan-layer');
      if (g) g.setAttribute('transform', getIslandTransform(pan, zoom));
    };

    const applyZoomFrom = (targetZoom, anchorVb, origZoom, origPanX, origPanY, origVb = anchorVb) => {
      const newZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, targetZoom));
      const ratio = newZoom / origZoom;
      zoom = newZoom;
      pan = clampPan(
        containerEl,
        svgEl,
        anchorVb.x - (origVb.x - origPanX) * ratio,
        anchorVb.y - (origVb.y - origPanY) * ratio,
        newZoom
      );
      applyTransform();
    };

    const screenToVb = (clientX, clientY) => {
      const rect = svgEl.getBoundingClientRect();
      const vb = svgEl.viewBox.baseVal;
      const scale = computeSvgViewportScale(rect, vb) || 1;
      return {
        x: vb.x + vb.width / 2 + (clientX - (rect.left + rect.width / 2)) / scale,
        y: vb.y + vb.height / 2 + (clientY - (rect.top + rect.height / 2)) / scale,
        pxToVb: 1 / scale
      };
    };

    const startPinch = () => {
      const [p1, p2] = [...activePointers.values()];
      const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const midVb = screenToVb((p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
      pinchStart = { dist, midVbX: midVb.x, midVbY: midVb.y, zoom, panX: pan.x, panY: pan.y };
      panStart = null;
      didDrag = true;
    };

    containerEl.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      if (e.pointerType === 'mouse') activePointers.clear();
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size === 2) {
        startPinch();
      } else if (activePointers.size === 1) {
        pinchStart = null;
        panStart = { ptrId: e.pointerId, clientX: e.clientX, clientY: e.clientY, panX: pan.x, panY: pan.y };
        didDrag = false;
      }
    }, { signal });

    window.addEventListener('pointermove', (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 2 && pinchStart) {
        const [p1, p2] = [...activePointers.values()];
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const newMidVb = screenToVb((p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
        applyZoomFrom(
          pinchStart.zoom * (dist / pinchStart.dist),
          newMidVb,
          pinchStart.zoom,
          pinchStart.panX,
          pinchStart.panY,
          { x: pinchStart.midVbX, y: pinchStart.midVbY }
        );
        return;
      }

      if (activePointers.size === 1 && panStart && panStart.ptrId === e.pointerId) {
        const dx = e.clientX - panStart.clientX;
        const dy = e.clientY - panStart.clientY;
        if (Math.hypot(dx, dy) > 6) didDrag = true;
        if (didDrag) {
          const { pxToVb } = screenToVb(e.clientX, e.clientY);
          pan = clampPan(containerEl, svgEl, panStart.panX + dx * pxToVb, panStart.panY + dy * pxToVb, zoom);
          applyTransform();
        }
      }
    }, { signal });

    const endPtr = (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.delete(e.pointerId);
      if (activePointers.size === 1) {
        const [remainId, pos] = [...activePointers.entries()][0];
        pinchStart = null;
        panStart = { ptrId: remainId, clientX: pos.x, clientY: pos.y, panX: pan.x, panY: pan.y };
      } else if (activePointers.size === 0) {
        pinchStart = null;
        panStart = null;
        setTimeout(() => { didDrag = false; }, 30);
      }
    };
    window.addEventListener('pointerup', endPtr, { signal });
    window.addEventListener('pointercancel', endPtr, { signal });

    containerEl.addEventListener('wheel', (e) => {
      e.preventDefault();
      const midVb = screenToVb(e.clientX, e.clientY);
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002));
      applyZoomFrom(zoom * factor, midVb, zoom, pan.x, pan.y);
    }, { passive: false, signal });

    svgEl.addEventListener('click', (e) => {
      if (didDrag || !context) return;
      if (e.target.closest('[data-island-retry]')) {
        retryVisibleIsland();
        return;
      }
      const poly = e.target.closest('[data-cell-x]');
      if (!poly) return;
      const x = parseInt(poly.dataset.cellX, 10);
      const y = parseInt(poly.dataset.cellY, 10);
      onCellClick(context.viewGarden.id, context.evalData, x, y);
    }, { signal });
  };

  return { render, alignActiveViewBox, resetView, bind, retryVisibleIsland };
}
