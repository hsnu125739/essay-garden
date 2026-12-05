import functools
import http.server
import json
import mimetypes
import os
import re
import subprocess
import threading
from playwright._impl._driver import compute_driver_executable
from playwright.sync_api import sync_playwright

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSET_VER = "20261205q"


def load_text(name):
    with open(os.path.join(ROOT_DIR, name), encoding="utf-8") as f:
        return f.read()


cfg = json.loads(load_text(os.path.join("config", "game-config.json")))
cat = json.loads(load_text(os.path.join("config", "catalog.json")))
app_js = load_text(os.path.join("src", "app.js"))
island_stage_js = load_text(os.path.join("src", "island-stage.js"))
reaction_tray_js = load_text(os.path.join("src", "reaction-tray.js"))
store_js = load_text(os.path.join("src", "store.js"))
cloud_store_js = load_text(os.path.join("src", "cloud-store.js"))
engine_js = load_text(os.path.join("src", "engine.js"))
bg_manager_js = load_text(os.path.join("src", "bg-manager.js"))
bg_themes_js = load_text(os.path.join("src", "bg-themes.js"))
intro_screen_js = load_text(os.path.join("src", "intro-screen.js"))
gas_code_gs = load_text(os.path.join("gas", "Code.gs"))
index_html = load_text("index.html")


# ============================================================================
# 1. 靜態資料契約、架構封裝、版本同步與美術素材完整性驗證（不寫死數量）
# ============================================================================
species = cat["species"]
assert len(species) > 0, "catalog.json species must not be empty"
for s in species:
    assert "scaleFactor" not in s, f"Unexpected legacy scaleFactor on {s['id']}"
for d in cat["decor"]:
    assert "scaleFactor" not in d, f"Unexpected legacy scaleFactor on {d['id']}"

assert "scaleFactor" not in app_js and "defaultScaleBySize" not in app_js, "app.js must not reference legacy scaleFactor/defaultScaleBySize"
assert "scaleFactor" not in island_stage_js and "defaultScaleBySize" not in island_stage_js, "island-stage.js must not reference legacy scaleFactor/defaultScaleBySize"
assert "STANDARD_SPRITE_W" not in app_js and "STANDARD_SPRITE_W" not in island_stage_js and "config.spriteScale" in island_stage_js, "island-stage.js must read spriteScale from game-config.json"
assert "typeof document" not in app_js, "app.js must not need typeof document guard after pure geometry extraction"
assert isinstance(cfg["homeEssayLimit"], int) and cfg["homeEssayLimit"] > 0, "game-config.json must define positive homeEssayLimit"
assert "HOME_ESSAY_LIMIT" not in app_js and "config.homeEssayLimit" in app_js, "app.js must read homeEssayLimit from config"
assert "|| 100" not in engine_js and "200 /" not in engine_js, "engine.js must use dynamic maxTotalWidth without hardcoded 100/200"

# 版本號一致性檢查
assert f"./src/app.js?v={ASSET_VER}" in index_html, f"index.html must reference ./src/app.js?v={ASSET_VER}"
assert f"const ASSET_VER = '{ASSET_VER}';" in app_js, f"app.js ASSET_VER must be {ASSET_VER}"
for mod in ("engine.js", "store.js", "cloud-store.js", "bg-manager.js", "island-stage.js", "reaction-tray.js", "intro-screen.js"):
    assert f"./{mod}?v={ASSET_VER}" in app_js, f"app.js must import {mod}?v={ASSET_VER}"
assert 'id="intro-overlay"' in index_html, "index.html must define #intro-overlay"
assert "hasLocalData()" in store_js and "hasLocalData()" in cloud_store_js, "Store classes must expose hasLocalData() seam"
assert "cloud-client.js" not in app_js, "app.js must not import cloud-client.js directly"
assert f"./engine.js?v={ASSET_VER}" in island_stage_js, f"island-stage.js must import engine.js?v={ASSET_VER}"
assert f"./engine.js?v={ASSET_VER}" in store_js, f"store.js import must use ?v={ASSET_VER}"
for mod in ("engine.js", "store.js", "cloud-client.js"):
    assert f"./{mod}?v={ASSET_VER}" in cloud_store_js, f"cloud-store.js must import {mod}?v={ASSET_VER}"
assert f"./bg-themes.js?v={ASSET_VER}" in bg_manager_js, f"bg-manager.js must import bg-themes.js?v={ASSET_VER}"

# 前後端設定 SSOT 自動同步檢查（config/game-config.json & config/catalog.json ≡ gas/Code.gs）
sync_proc = subprocess.run(
    [os.sys.executable if hasattr(os, "sys") else __import__("sys").executable, os.path.join(ROOT_DIR, "tools", "sync_catalog.py"), "--check"],
    capture_output=True,
    text=True,
    encoding="utf-8",
    check=False,
)
assert sync_proc.returncode == 0, f"sync_catalog.py --check failed:\n{sync_proc.stdout}\n{sync_proc.stderr}"

# 動態背景深模組契約與圖層檢查
assert 'id="dynamic-bg-layer"' in index_html, "index.html must define #dynamic-bg-layer"
assert 'id="dynamic-fg-layer"' in index_html, "index.html must define #dynamic-fg-layer"
assert 'id="garden-bg-selector-bar"' in index_html, "index.html must define #garden-bg-selector-bar"
assert "bgManager.init" in app_js and "store.setBgTheme" in app_js, "app.js must bind bgManager.init and route theme switches via store.setBgTheme"
assert "bgManager.setTheme" not in app_js, "app.js must not call dead bgManager.setTheme fallback"
assert "onScreenChange" not in bg_manager_js and "onScreenChange" not in bg_themes_js, "Dead onScreenChange seam must be removed"
assert "translate3d(450px" not in bg_themes_js, "Stale 450px cloudFloatLeftToRight keyframe must be unified"

# 架構封裝契約（Seam & Locality）與清理規則檢查
assert "store.notify()" not in app_js, "app.js must not call store.notify() directly"
assert "beauty" not in cfg and "decorDivisor" not in cfg, "game-config.json must not retain removed beauty config"
assert "calculateBeauty" not in engine_js and "getDecorBeautyBonus" not in store_js and "getDecorBeautyBonus" not in cloud_store_js, "Legacy beauty functions must be removed"
assert "美觀度" not in app_js, "app.js must not display removed beauty metric"
assert "streak.count >= 30" not in app_js, "app.js must not hardcode streak multiplier thresholds"
assert "export function createMemoryStorage" in store_js, "store.js must export injectable memory storage adapter"
assert "export class GardenStateBase" in store_js and "export class GardenStore extends GardenStateBase" in store_js, "store.js must define GardenStateBase extended by GardenStore"
assert "export class CloudGardenStore extends GardenStateBase" in cloud_store_js, "CloudGardenStore must extend GardenStateBase"
assert "export function createGardenStore" in cloud_store_js, "cloud-store.js must export createGardenStore factory seam"
assert "_recomputePersonalSeedsGiven" not in cloud_store_js, "CloudGardenStore must not retain _recomputePersonalSeedsGiven"
assert "store.isCloud" not in app_js and "store.state" not in app_js, "app.js must consume Store interface instead of store.isCloud / store.state"
assert "lastExpansionRecall" not in app_js and "lastExpansionRecall" not in store_js and "lastExpansionRecall" not in cloud_store_js, "lastExpansionRecall side-channel must be removed"
assert "resolveRunMode" not in app_js and "CLOUD_STATE_STORAGE_KEY" not in app_js and "SESSION_STORAGE_KEY" not in app_js and "essay_garden_state_v4" not in app_js, "app.js must delegate mode/storage keys to createGardenStore"
assert "// <SYNC:ENGINE:START>" in gas_code_gs and "// <SYNC:ENGINE:END>" in gas_code_gs, "gas/Code.gs must sync pure rules from src/engine.js"
assert "setEssayCardStyle" not in store_js and "setEssayCardStyle" not in cloud_store_js and "writeDemoEssayCardStyle" not in store_js, "Dead setEssayCardStyle/writeDemoEssayCardStyle surface must be removed"

# SSOT、無效 Tailwind v4 class 與殘留死碼／系統 Emoji 檢查
for dead_cfg in ["upgradeBase", "maxLevel", "voteOpensDaysBefore"]:
    assert dead_cfg not in cfg, f"Dead config key remains in game-config.json: {dead_cfg}"
assert "plantCategories" not in cfg["spriteScale"], "Legacy plantCategories must be removed from game-config.json"
assert "decorSizes" not in cfg["spriteScale"], "Legacy decorSizes must be removed from game-config.json"
presets = cfg["spriteScale"].get("plantSizePresets")
assert isinstance(presets, dict) and len(presets) > 0, "game-config.json must define non-empty plantSizePresets"

for legacy_field in ["cliffColors", "sizeClass", "archetype", "colors", "kind", "critter", "bgClass"]:
    assert f'"{legacy_field}"' not in json.dumps(cat, ensure_ascii=False), f"Legacy SVG field in catalog.json: {legacy_field}"
for bad_tw in ["blur-xs", "shadow-xs", "backdrop-blur-xs"]:
    assert bad_tw not in index_html and bad_tw not in app_js and bad_tw not in island_stage_js and bad_tw not in reaction_tray_js and bad_tw not in intro_screen_js, f"Invalid Tailwind v4 class: {bad_tw}"
for sym in ["🗳", "🥀", "⏳", "⚡", "🌿", "🦊"]:
    assert sym not in store_js and sym not in app_js and sym not in island_stage_js and sym not in reaction_tray_js and sym not in intro_screen_js, f"Unexpected system emoji in code: {sym}"
for dead_fn in ["getAlbumRegions", "needsInitialTheme", "photoURL"]:
    assert dead_fn not in store_js, f"Dead code remains in store.js: {dead_fn}"

sprite_cfg = cfg["spriteScale"]
assert sprite_cfg["standardSpriteWidth"] > 0 and sprite_cfg["tileWidth"] > 0 and sprite_cfg["maxAdjacentTiles"] > 0


def parse_rule_py(rule_str):
    assert isinstance(rule_str, str), f"Expected rule string, got {type(rule_str)}"
    s = rule_str.strip().upper()
    assert len(s) >= 2 and s[0] in ("W", "H"), f"Invalid rule prefix: {rule_str}"
    val = float(s[1:])
    assert val > 0, f"Rule size must be positive: {rule_str}"
    return ("width" if s[0] == "W" else "height"), val


for preset_name, preset_rule in presets.items():
    parse_rule_py(preset_rule)

themes = cat["themes"]
assert isinstance(themes, dict) and len(themes) > 0, "catalog.json must define non-empty themes"
for tid, tinfo in themes.items():
    assert tinfo.get("id") == tid and tinfo.get("name") and tinfo.get("desc"), f"Invalid theme entry: {tid}"
    assert isinstance(tinfo.get("pageBg"), str) and tinfo["pageBg"].strip(), f"Missing pageBg on theme: {tid}"

valid_plant_themes = set(themes.keys()) | {"common", "limited"}
valid_rarities = {"common", "rare", "epic", "legendary"}
seen_species_ids = set()
SIZE_RULE = {}
for sp in species:
    sid = sp["id"]
    assert sid not in seen_species_ids, f"Duplicate species id: {sid}"
    seen_species_ids.add(sid)
    assert sp.get("name"), f"Missing species name on {sid}"
    assert sp.get("theme") in valid_plant_themes, f"Invalid theme on {sid}: {sp.get('theme')}"
    assert sp.get("rarity") in valid_rarities, f"Invalid rarity on {sid}: {sp.get('rarity')}"
    assert isinstance(sp.get("requiredDays"), int) and sp["requiredDays"] >= 1, f"Invalid requiredDays on {sid}"
    if sp["theme"] == "limited":
        assert sp.get("milestone") in cfg["milestones"], f"Limited plant {sid} milestone missing in config"
    raw_size = presets.get(sp.get("size"), sp.get("size"))
    SIZE_RULE[sid] = parse_rule_py(raw_size)

# 每個地貌主題 × 4 稀有度抽池皆須非空，確保 rollSeed 不會抽空
for th in themes:
    for rar in valid_rarities:
        pool = [s for s in species if s["theme"] in (th, "common") and s["rarity"] == rar]
        assert len(pool) > 0, f"Empty rollSeed pool for theme={th}, rarity={rar}"

assets_root = os.path.join(ROOT_DIR, "assets")
species_files = {sp.get("file") or f"{sp['id']}_{sp['name']}.webp" for sp in species}
for lv in ["Lv1", "Lv2", "Lv3", "Lv4", "Lv5", "perfect", "Lv1_wilt", "Lv2_wilt", "Lv3_wilt", "Lv4_wilt", "Lv1_dead", "Lv2_dead", "Lv3_dead", "Lv4_dead"]:
    s_dir = os.path.join(assets_root, "plants", lv)
    s_files = {f for f in os.listdir(s_dir) if f.endswith(".webp")}
    missing = species_files - s_files
    assert not missing, f"Missing plant assets in plants/{lv}: {sorted(missing)}"
    for fname in species_files:
        assert os.path.getsize(os.path.join(s_dir, fname)) > 200, f"Corrupted plant asset: {lv}/{fname}"

seen_decor_ids = set()
assert len(cat["decor"]) == 30, f"Expected 30 decor items, got {len(cat['decor'])}"
decor_counts = {"common": 0, "flowerbed": 0, "forest": 0, "oasis": 0}
for dc in cat["decor"]:
    did = dc["id"]
    assert did not in seen_decor_ids, f"Duplicate decor id: {did}"
    seen_decor_ids.add(did)
    assert dc.get("name") and isinstance(dc.get("cost"), (int, float)) and dc["cost"] > 0, f"Invalid decor entry: {did}"
    assert dc.get("theme") in decor_counts, f"Invalid decor theme on {did}: {dc.get('theme')}"
    assert dc.get("minSize") in (5, 6, 7, 8, 9), f"Invalid decor minSize on {did}: {dc.get('minSize')}"
    decor_counts[dc["theme"]] += 1
    parse_rule_py(dc.get("size"))
    d_file = os.path.join(assets_root, "decor", dc.get("file") or f"{did}_{dc['name']}.webp")
    assert os.path.isfile(d_file) and os.path.getsize(d_file) > 200, f"Missing decor asset: {d_file}"
assert decor_counts == {"common": 6, "flowerbed": 8, "forest": 8, "oasis": 8}, f"Unexpected decor theme counts: {decor_counts}"

for th in themes:
    for sz in [5, 6, 7, 8, 9]:
        i_file = os.path.join(assets_root, "islands", f"{th}_{sz}x{sz}.webp")
        assert os.path.isfile(i_file) and os.path.getsize(i_file) > 2000, f"Missing island asset: {i_file}"

island_overlays = cat.get("islandOverlays", {})
assert isinstance(island_overlays, dict) and len(island_overlays) > 0, "catalog.json must define islandOverlays"
for ov_key, ov_items in island_overlays.items():
    m_ov = re.match(r"^([a-z]+)_(\d+)x\2$", ov_key)
    assert m_ov and m_ov.group(1) in themes and int(m_ov.group(2)) in (5, 6, 7, 8, 9), f"Invalid islandOverlays key: {ov_key}"
    assert isinstance(ov_items, list) and len(ov_items) > 0, f"Empty islandOverlays list for {ov_key}"
    for ov in ov_items:
        ov_path = os.path.join(assets_root, "islands", "overlays", ov["file"])
        assert os.path.isfile(ov_path) and os.path.getsize(ov_path) > 200, f"Missing island overlay asset: {ov_path}"
        assert 0.0 <= ov["rx"] <= 1.0 and 0.0 <= ov["ry"] <= 1.0, f"Invalid overlay origin on {ov_key}/{ov['file']}"
        assert 0.0 < ov["rw"] <= 1.0 and 0.0 < ov["rh"] <= 1.0, f"Invalid overlay size on {ov_key}/{ov['file']}"
        assert isinstance(ov["depth"], (int, float)) and ov["depth"] > 0, f"Invalid overlay depth on {ov_key}/{ov['file']}"

bg_list = cat.get("bgThemes", [])
assert len(bg_list) > 0, "catalog.json bgThemes must not be empty"
seen_bg_ids = set()
for bg in bg_list:
    bid = bg["id"]
    assert bid not in seen_bg_ids, f"Duplicate bgTheme id: {bid}"
    seen_bg_ids.add(bid)
    assert bg.get("name") and isinstance(bg.get("cost"), (int, float)) and bg["cost"] >= 0, f"Invalid bgTheme entry: {bid}"
    for key_path in [bg.get("image"), bg.get("thumb"), (bg.get("effect") or {}).get("sprite"), (bg.get("effect") or {}).get("cloudImage")]:
        if isinstance(key_path, str) and key_path and not key_path.startswith(("data:", "http://", "https://")):
            rel = key_path.lstrip("./").replace("/", os.sep)
            full_p = os.path.join(ROOT_DIR, rel)
            assert os.path.isfile(full_p) and os.path.getsize(full_p) > 0, f"Missing bg asset {key_path} for {bid}"
assert any(b["id"] == "morning" and b["cost"] == 0 for b in bg_list), "bgThemes must contain free 'morning' theme"

# 便條樣式、反應選項與島嶼尺寸 SSOT 檢查
card_styles = cat.get("cardStyles", [])
assert len(card_styles) >= 1 and len({c["id"] for c in card_styles}) == len(card_styles), "catalog.json cardStyles must be non-empty and unique"
assert any(c["id"] == "card1" for c in card_styles), "catalog.json cardStyles must include card1"
reactions_list = cat.get("reactions", [])
assert len(reactions_list) >= 1 and len({r["id"] for r in reactions_list}) == len(reactions_list), "catalog.json reactions must be non-empty and unique"
assert any(r["id"] == "love" for r in reactions_list), "catalog.json reactions must include love"
island_dims = sprite_cfg.get("islandDims", {})
for sz_k in ("5", "6", "7", "8", "9"):
    d_entry = island_dims.get(sz_k)
    assert isinstance(d_entry, dict) and d_entry.get("w", 0) > 0 and d_entry.get("h", 0) > 0, f"Missing islandDims[{sz_k}]"
assert "const ISLAND_DIMS =" not in app_js and "DEFAULT_TILE_WIDTH" not in app_js, "app.js must read islandDims/tileWidth from config"
assert "const CARD_STYLES = [" not in app_js and "const REACTIONS = [" not in app_js, "app.js must read cardStyles/reactions from catalog"

print("[1/4] STATIC_AND_ASSET_CONTRACTS_PASSED")


# ============================================================================
# 2. 啟動臨時本地靜態伺服器，在真實 Chromium 執行 engine.js / store.js / app.js
# ============================================================================
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("image/webp", ".webp")


class NoCacheStaticHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        super().end_headers()

    def log_message(self, format, *args):
        pass


handler = functools.partial(NoCacheStaticHandler, directory=ROOT_DIR)
httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
port = httpd.server_address[1]
base_url = f"http://127.0.0.1:{port}"
srv_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
srv_thread.start()

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        # --------------------------------------------------------------------
        # 2A. 真實 engine.js & store.js 模組單元測試
        # --------------------------------------------------------------------
        unit_page = browser.new_page()
        unit_errors = []
        unit_console_errors = []
        unit_page.on("pageerror", lambda err: unit_errors.append(str(err)))
        unit_page.on("console", lambda msg: unit_console_errors.append(msg.text) if msg.type == "error" else None)

        unit_page.goto(f"{base_url}/index.html", wait_until="domcontentloaded")
        unit_res = unit_page.evaluate("""async (ver) => {
          const eng = await import(`/src/engine.js?v=${ver}`);
          const { GardenStore, createMemoryStorage, DEMO_ESSAY_ID, USER_PREFS_STORAGE_KEY } = await import(`/src/store.js?v=${ver}`);
          const { CloudClient } = await import(`/src/cloud-client.js?v=${ver}`);
          const cfg = await (await fetch(`/config/game-config.json?v=${ver}`)).json();
          const cat = await (await fetch(`/config/catalog.json?v=${ver}`)).json();

          const assertEq = (a, b, msg) => {
            if (JSON.stringify(a) !== JSON.stringify(b)) {
              throw new Error(`${msg}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
            }
          };

          // (1) engine.js: countEssayWords
          assertEq(eng.countEssayWords(''), 0, 'empty word count');
          assertEq(eng.countEssayWords('今天寫了 Hello world! 2026，好嗎？'), 9, 'mixed CJK/EN word count');

          // (2) engine.js: 機率公式與多人需求進位
          const p10 = eng.getRarityProbabilities(10, cfg);
          assertEq([+p10.common.toFixed(1), +p10.rare.toFixed(1), +p10.epic.toFixed(1), +p10.legendary.toFixed(1)], [80.0, 17.0, 3.0, 0.0], 'probs 10');
          const p20 = eng.getRarityProbabilities(20, cfg);
          assertEq([+p20.common.toFixed(1), +p20.rare.toFixed(1), +p20.epic.toFixed(1), +p20.legendary.toFixed(1)], [80.0, 17.0, 3.0, 0.0], 'probs 20');
          const p150 = eng.getRarityProbabilities(150, cfg);
          assertEq([+p150.common.toFixed(1), +p150.rare.toFixed(1), +p150.epic.toFixed(1), +p150.legendary.toFixed(1)], [32.7, 51.5, 12.1, 3.6], 'probs 150');
          assertEq(eng.calcRequiredDays(3, 2, cfg), 5, 'group 3*1.5=5');
          assertEq(eng.calcRequiredDays(2, 4, cfg), 5, 'group 2*2.5=5');
          assertEq(eng.calcRequiredDays(5, 5, cfg), 15, 'group 5*3=15');

          // (3) engine.js: calcPlantLevel 全階段對照
          assertEq([0, 1].map(i => eng.calcPlantLevel(i, 1)), [1, 5], 'req=1 levels (2天)');
          assertEq([0, 1, 2].map(i => eng.calcPlantLevel(i, 2)), [1, 3, 5], 'req=2 levels (3天)');
          assertEq([0, 1, 2, 3].map(i => eng.calcPlantLevel(i, 3)), [1, 2, 3, 5], 'req=3 levels (4天)');
          assertEq([0, 1, 2, 3, 4].map(i => eng.calcPlantLevel(i, 4)), [1, 2, 3, 4, 5], 'req=4 levels (5天)');
          assertEq([0, 1, 2, 3, 4, 5].map(i => eng.calcPlantLevel(i, 5)), [1, 1, 2, 3, 4, 5], 'req=5 levels (6天)');
          assertEq(eng.calcPlantLevel(14, 15), 4, 'req=15 pre-mature cap 4');
          assertEq(eng.calcPlantLevel(15, 15), 5, 'req=15 mature level 5');

          // (4) engine.js: evaluatePlantState 成長、枯萎、復活、死亡與補寫救活
          const p2 = { plantedDay: '2026-11-01', requiredDays: 2 };
          assertEq(eng.evaluatePlantState(p2, { '2026-11-01': { essays: 1 } }, '2026-11-01').level, 1, 'planted day Lv1');
          const sDay2 = eng.evaluatePlantState(p2, { '2026-11-02': { essays: 1 } }, '2026-11-02');
          assertEq([sDay2.stage, sDay2.progress, sDay2.level], ['growing', 1, 3], 'req=2 prog=1 -> Lv3');
          const sGrown = eng.evaluatePlantState(p2, { '2026-11-02': { essays: 1 }, '2026-11-03': { essays: 1 } }, '2026-11-03');
          assertEq([sGrown.stage, sGrown.level, sGrown.isPerfect], ['grown', 5, true], 'req=2 grown Lv5 perfect');

          // 連缺 2 天跨入 dead 當天（11-05：11-03 缺、11-04 缺）補寫 11-04 救活；且死亡等級反映死亡前最後進度
          const daysMiss2 = { '2026-11-02': { essays: 1 } };
          assertEq(eng.evaluatePlantState(p2, daysMiss2, '2026-11-04').stage, 'withering', 'day_2 withering');
          const sDeadProg1 = eng.evaluatePlantState(p2, daysMiss2, '2026-11-05');
          assertEq([sDeadProg1.stage, sDeadProg1.level], ['dead', 3], 'day_3 just dead keeps level 3');
          const sDeadProg0 = eng.evaluatePlantState(p2, {}, '2026-11-04');
          assertEq([sDeadProg0.stage, sDeadProg0.level], ['dead', 1], 'prog 0 dead keeps level 1');
          const daysRescued = { '2026-11-02': { essays: 1 }, '2026-11-04': { madeUp: true } };
          const sRescued = eng.evaluatePlantState(p2, daysRescued, '2026-11-05');
          assertEq([sRescued.stage, sRescued.level, sRescued.hadWilt, sRescued.isPerfect], ['growing', 3, true, false], 'rescued from just-dead');
          // 超過期限（11-06 才補寫 11-05，11-03/11-04 已連缺2天）不可救
          const daysTooLate = { '2026-11-02': { essays: 1 }, '2026-11-05': { madeUp: true } };
          assertEq(eng.evaluatePlantState(p2, daysTooLate, '2026-11-06').stage, 'dead', 'cannot rescue past 2 misses');
          assertEq(eng.evaluatePlantState({ finalStage: 'dead', finalLevel: 3 }, {}, '2026-11-06').level, 3, 'finalStage dead preserves finalLevel');
          assertEq(eng.evaluatePlantState({ finalStage: 'dead' }, {}, '2026-11-06').level, 1, 'finalStage dead defaults level to 1');

          // (5) engine.js: computeNeighborAdjustedScales & resolveGroupThemeVote
          const stdW = cfg.spriteScale.standardSpriteWidth;
          const tileW = cfg.spriteScale.tileWidth;
          const uScale = tileW / stdW;
          const maxAdj = tileW * cfg.spriteScale.maxAdjacentTiles;
          const adjRes = eng.computeNeighborAdjustedScales(
            [{ key: '1,1', x: 1, y: 1, width: 376 * uScale }, { key: '1,2', x: 1, y: 2, width: stdW * uScale }],
            maxAdj
          );
          if (Math.abs(adjRes.get('1,1') + adjRes.get('1,2') - maxAdj) > 1e-4) throw new Error('neighbor sum mismatch');
          assertEq(eng.resolveGroupThemeVote('g1', '2026-12', { u1: 'forest', u2: 'forest', u3: 'oasis' }), 'forest', 'vote winner');

          // (6) store.js: 損壞與結構無效 JSON 容錯 + 備份
          const badMem = createMemoryStorage();
          badMem.setItem('essay_garden_state_v4', '{broken_json');
          const sCorrupt = new GardenStore(cfg, cat, badMem);
          if (!sCorrupt.state.users[sCorrupt.state.currentUserId]) throw new Error('corrupt recovery failed');
          assertEq(badMem.getItem('essay_garden_state_v4_corrupted_backup'), '{broken_json', 'corrupt backup preserved');

          const badSchemaMem = createMemoryStorage();
          badSchemaMem.setItem('essay_garden_state_v4', '{}');
          new GardenStore(cfg, cat, badSchemaMem);
          assertEq(badSchemaMem.getItem('essay_garden_state_v4_corrupted_backup'), '{}', 'invalid schema backup preserved');

          // (7) store.js: 優先提示條（連寫1天斷簽）與「先查花園仍可補寫救活剛死亡植物」
          const mem = createMemoryStorage();
          const store = new GardenStore(cfg, cat, mem);
          const g = store.currentGarden();
          const reg = g.regions[g.activeRegionId];
          reg.plants = {}; // 清空花園測純連勝斷簽提示
          store.advanceSimulationDays(1); // 昨天沒寫，前天有寫(count=1)
          const bannerStreak = store.getPriorityBanner();
          if (!bannerStreak || bannerStreak.type !== 'makeup') {
            throw new Error('Expected makeup banner after 1-day streak broken');
          }

          // 重建乾淨 store 測試植物連缺 2 天剛死 -> 先讀 getEvaluatedRegion 再補寫救活
          const mem2 = createMemoryStorage();
          const store2 = new GardenStore(cfg, cat, mem2);
          const u2 = store2.currentUser();
          u2.seeds.fb_r1 = 1;
          u2.energy = 100;
          const planted = store2.plantSeed('fb_r1', 0, 0, false);
          store2.advanceSimulationDays(1); // Day+1 寫一篇推進至 progress=1
          store2.submitEssay('今天努力寫作推進植物成長進度滿十字了喔');
          store2.advanceSimulationDays(3); // 跳過 Day+2、Day+3，來到 Day+4（連缺2天剛死）

          const evDead = store2.getEvaluatedRegion(u2.activeGardenId, store2.currentGarden().activeRegionId);
          const pDead = evDead.plantsWithState.find(p => p.id === planted.id);
          assertEq(pDead.evalState.stage, 'dead', 'expected just-dead after 2 misses');
          if (store2.currentGarden().regions[store2.currentGarden().activeRegionId].plants[planted.id].finalStage) {
            throw new Error('getEvaluatedRegion must not mutate finalStage');
          }
          if (!store2.canRescuePlantByMakeUp(u2.activeGardenId, pDead)) {
            throw new Error('canRescuePlantByMakeUp should be true on day of 2nd miss');
          }
          const deadBanner = store2.getPriorityBanner();
          if (!deadBanner || deadBanner.type !== 'makeup' || !deadBanner.text.includes('救活')) {
            throw new Error('Expected rescue makeup banner for just-dead plant');
          }

          // 驗證補寫字數不足與能量不足攔截，以及補寫無種子、無獎勵能量且寫入昨日隨筆
          let shortErr = false;
          try { store2.makeUpYesterday('太短了'); } catch (_e) { shortErr = true; }
          assertEq(shortErr, true, 'makeUpYesterday rejects < 10 words');
          u2.energy = 29;
          let lowEnergyErr = false;
          try { store2.makeUpYesterday('補寫昨天的隨筆內容超過十個字測試'); } catch (_e) { lowEnergyErr = true; }
          assertEq(lowEnergyErr, true, 'makeUpYesterday rejects insufficient energy');

          u2.energy = 100;
          const seedsBeforeMk = JSON.stringify(u2.seeds);
          const mkOut = store2.makeUpYesterday('補寫昨天的隨筆內容超過十個字救活植物');
          assertEq(u2.energy, 70, 'makeUpYesterday deducts exact 30 energy with zero reward energy');
          assertEq(JSON.stringify(u2.seeds), seedsBeforeMk, 'makeUpYesterday grants zero seeds');
          assertEq(mkOut.essay.reward, null, 'makeup essay reward must be null');
          assertEq(mkOut.essay.dayKey, mkOut.yesterdayKey, 'makeup essay dayKey is yesterday');
          const evAlive = store2.getEvaluatedRegion(u2.activeGardenId, store2.currentGarden().activeRegionId);
          const pAlive = evAlive.plantsWithState.find(p => p.id === planted.id);
          assertEq([pAlive.evalState.stage, pAlive.evalState.level, pAlive.evalState.hadWilt, pAlive.evalState.isPerfect], ['growing', 3, true, false], 'plant alive after makeUpYesterday');

          // 驗證前天未枯萎植物補寫昨天後：保住無枯萎 Perfect 資格且昨天成長進度 +1
          const memPerf = createMemoryStorage();
          const storePerf = new GardenStore(cfg, cat, memPerf);
          const uPerf = storePerf.currentUser();
          uPerf.seeds.fb_r1 = 1;
          uPerf.energy = 80;
          const pPerf = storePerf.plantSeed('fb_r1', 0, 0, false); // requiredDays = 2
          storePerf.advanceSimulationDays(2); // 跳過昨天 -> 今天枯萎中
          assertEq(storePerf.getEvaluatedRegion(uPerf.activeGardenId, storePerf.currentGarden().activeRegionId).plantsWithState.find(p => p.id === pPerf.id).evalState.stage, 'withering', 'withering before makeup');
          storePerf.makeUpYesterday('昨天忘記寫隨筆現在補寫滿十字推進植物進度');
          const evPerf = storePerf.getEvaluatedRegion(uPerf.activeGardenId, storePerf.currentGarden().activeRegionId).plantsWithState.find(p => p.id === pPerf.id).evalState;
          assertEq([evPerf.stage, evPerf.progress, evPerf.hadWilt], ['growing', 1, false], 'makeup yesterday advances progress +1 and keeps hadWilt=false');

          // 模擬拖太久（連缺 3 天以上）應不可救
          const mem3 = createMemoryStorage();
          const store3 = new GardenStore(cfg, cat, mem3);
          const u3 = store3.currentUser();
          u3.seeds.fb_r1 = 1;
          u3.energy = 100;
          const planted3 = store3.plantSeed('fb_r1', 0, 0, false);
          store3.advanceSimulationDays(1);
          store3.submitEssay('寫一篇超過十個字的測試文章用來推動等級');
          store3.advanceSimulationDays(4); // 連缺 3 天
          const evTooLate = store3.getEvaluatedRegion(u3.activeGardenId, store3.currentGarden().activeRegionId);
          const pTooLate = evTooLate.plantsWithState.find(p => p.id === planted3.id);
          assertEq(store3.canRescuePlantByMakeUp(u3.activeGardenId, pTooLate), false, 'cannot rescue after 3 misses');
          store3.makeUpYesterday('雖然超過三天無法救活死掉植物但仍可補寫昨天');
          const evStillDead = store3.getEvaluatedRegion(u3.activeGardenId, store3.currentGarden().activeRegionId);
          assertEq(evStillDead.plantsWithState.find(p => p.id === planted3.id).evalState.stage, 'dead', 'still dead after late makeup');

          // (7b) 驗證裝飾品主題分類與擴島尺寸解鎖規則（5×5 基礎 50 能量 / 6×6:80 / 他島禁止 / 美觀度已移除）
          assertEq('beauty' in evStillDead, false, 'evaluateRegionState must not emit beauty');
          u3.energy = 500;
          const r3 = store3.currentGarden().regions[store3.currentGarden().activeRegionId];
          assertEq(r3.theme, 'flowerbed', 'default personal region theme is flowerbed');
          assertEq(r3.size, 5, 'default personal region size is 5');
          store3.buyAndPlaceDecor(u3.activeGardenId, r3.id, 'dec_tea_table', 4, 0); // common 50
          assertEq(u3.energy, 450, 'common decor dec_tea_table costs 50');
          store3.buyAndPlaceDecor(u3.activeGardenId, r3.id, 'dec_pond', 4, 1); // flowerbed 5x5 50
          assertEq(u3.energy, 400, 'flowerbed base decor dec_pond costs 50');
          let crossThemeErr = false;
          try { store3.buyAndPlaceDecor(u3.activeGardenId, r3.id, 'dec_lantern', 4, 2); } catch (_e) { crossThemeErr = true; }
          assertEq(crossThemeErr, true, 'reject forest decor on flowerbed island');
          let lockedSizeErr = false;
          try { store3.buyAndPlaceDecor(u3.activeGardenId, r3.id, 'dec_arch', 4, 2); } catch (_e) { lockedSizeErr = true; }
          assertEq(lockedSizeErr, true, 'reject 6x6 decor dec_arch on 5x5 island');
          store3.expandActiveRegion(); // expand to 6x6 (-60 => 340)
          const placedArch = store3.buyAndPlaceDecor(u3.activeGardenId, r3.id, 'dec_arch', 5, 0); // 6x6 80 => 260
          assertEq(u3.energy, 260, '6x6 unlocked dec_arch costs 80');
          // 測試禁止擺放與自動收回／移位（8x8 時 (1,2) 新擺裝飾、(2,2) 新種已長成植物，原有 (1,3) d_demo1 裝飾與 (2,3) p_demo2 成長中植物一併納入 9x9 自動處置）
          u3.energy += 2000;
          store3.expandActiveRegion();
          store3.expandActiveRegion(); // 8x8
          const fbRecDec = store3.buyAndPlaceDecor(u3.activeGardenId, r3.id, 'dec_bench', 1, 2);
          u3.seeds.fb_c1 = (u3.seeds.fb_c1 || 0) + 1;
          u3.limitedSeeds.lim_7 = (u3.limitedSeeds.lim_7 || 0) + 1;
          const fbGrown = store3.plantSeed('lim_7', 2, 2, true);
          store3.expandActiveRegion(); // 9x9 -> triggers auto recall & relocate
          assertEq(Boolean(r3.decor[fbRecDec.id]), false, 'decor on (1,2) auto-recalled');
          assertEq(Boolean(r3.decor.d_demo1), false, 'decor d_demo1 on (1,3) auto-recalled');
          assertEq(u3.backpack.decor.dec_bench, 1, 'auto-recalled decor returned to owner backpack');
          assertEq(Boolean(r3.plants[fbGrown.id]), false, 'grown plant on (2,2) auto-recalled');
          assertEq(Boolean(u3.backpack.plants[fbGrown.id]), true, 'auto-recalled grown plant returned to owner backpack');
          assertEq(Boolean(r3.plants.p_demo2), true, 'growing plant p_demo2 relocated instead of deleted');
          assertEq(r3.plants.p_demo2.x !== 2 || r3.plants.p_demo2.y !== 3, true, 'growing plant p_demo2 moved off newly forbidden (2,3)');
          let forbidPlantErr = false;
          try { store3.plantSeed('fb_c1', 1, 2, false); } catch (_e) { forbidPlantErr = true; }
          assertEq(forbidPlantErr, true, 'forbidden cell blocks plantSeed on flowerbed 9x9 bridge');
          let forbidDecorErr = false;
          try { store3.buyAndPlaceDecor(u3.activeGardenId, r3.id, 'dec_bench', 2, 3); } catch (_e) { forbidDecorErr = true; }
          assertEq(forbidDecorErr, true, 'forbidden cell blocks buyAndPlaceDecor on flowerbed 9x9 bridge');
          let forbidMoveErr = false;
          try { store3.moveGridItem(u3.activeGardenId, r3.id, 'decor', placedArch.id, 1, 3); } catch (_e) { forbidMoveErr = true; }
          assertEq(forbidMoveErr, true, 'forbidden cell blocks moveGridItem onto flowerbed 9x9 bridge');
          assertEq(store3.flipGridItem(u3.activeGardenId, r3.id, 'decor', placedArch.id), true, 'flipGridItem decor -> true');
          assertEq(store3.flipGridItem(u3.activeGardenId, r3.id, 'decor', placedArch.id), false, 'flipGridItem decor -> false');
          assertEq(store3.flipGridItem(u3.activeGardenId, r3.id, 'plant', planted3.id), true, 'flipGridItem plant -> true');
          const snapGid = u3.activeGardenId;
          const prevSnapStatus = r3.status;
          r3.status = 'snapshot';
          let snapFlipErr = false;
          try { store3.flipGridItem(snapGid, r3.id, 'decor', placedArch.id); } catch (_e) { snapFlipErr = true; }
          assertEq(snapFlipErr, true, 'flipGridItem rejects snapshot region');
          r3.status = prevSnapStatus;

          // (7b) 背包功能（植物收回限完全長成且限回原島同月、裝飾僅當月可收回且可擺放至封存島）
          const memBp = createMemoryStorage();
          const storeBp = new GardenStore(cfg, cat, memBp);
          const uBp = storeBp.currentUser();
          const rBp = storeBp.currentGarden().regions[storeBp.currentGarden().activeRegionId];
          uBp.energy = 2000;
          uBp.seeds.fb_r1 = 1;
          uBp.limitedSeeds.lim_7 = 1;
          const growingBp = storeBp.plantSeed('fb_r1', 0, 0, false);
          let storeGrowingErr = false;
          try { storeBp.storePlant(uBp.activeGardenId, rBp.id, growingBp.id); } catch (_e) { storeGrowingErr = true; }
          assertEq(storeGrowingErr, true, 'storePlant rejects growing plant');
          const limP = storeBp.plantSeed('lim_7', 0, 1, true);
          const storedP = storeBp.storePlant(uBp.activeGardenId, rBp.id, limP.id);
          assertEq(storedP.month, rBp.month, 'stored plant records month');
          assertEq(storedP.originGardenId, rBp.id, 'stored plant records originGardenId');
          const prevRidBp = Object.keys(storeBp.currentGarden().regions).find(id => id !== rBp.id);
          let crossRegionErr = false;
          try { storeBp.placeStoredPlant(uBp.activeGardenId, prevRidBp, limP.id, 0, 0); } catch (_e) { crossRegionErr = true; }
          assertEq(crossRegionErr, true, 'placeStoredPlant rejects different region/month');
          storeBp.placeStoredPlant(uBp.activeGardenId, rBp.id, limP.id, 0, 2);
          assertEq(rBp.plants[limP.id].x, 0, 'placeStoredPlant restores to original island');

          storeBp.expandActiveRegion(); // 6x6 以便買 dec_arch
          const placedArchBp = storeBp.buyAndPlaceDecor(uBp.activeGardenId, rBp.id, 'dec_arch', 5, 0);
          storeBp.storeDecor(uBp.activeGardenId, rBp.id, placedArchBp.id);
          assertEq(uBp.backpack.decor.dec_arch, 1, 'storeDecor adds item to backpack on active month');
          // 切換至過往封存月份擺放背包通用裝飾 -> 不可再收回，僅能移除
          const benchOnActive = storeBp.buyAndPlaceDecor(uBp.activeGardenId, rBp.id, 'dec_bench', 3, 0);
          storeBp.storeDecor(uBp.activeGardenId, rBp.id, benchOnActive.id);
          const prevDecorPlaced = storeBp.placeStoredDecor(uBp.activeGardenId, prevRidBp, 'dec_bench', 0, 0);
          let storeArchivedDecorErr = false;
          try { storeBp.storeDecor(uBp.activeGardenId, prevRidBp, prevDecorPlaced.id); } catch (_e) { storeArchivedDecorErr = true; }
          assertEq(storeArchivedDecorErr, true, 'storeDecor rejects archived island decor');
          storeBp.removeDecor(uBp.activeGardenId, prevRidBp, prevDecorPlaced.id);
          assertEq(Boolean(storeBp.currentGarden().regions[prevRidBp].decor[prevDecorPlaced.id]), false, 'removeDecor removes archived decor');

          // (8) bg-manager.js & store.js 深模組與 VirtualAdapter 接縫測試
          const { BgManager, VirtualAdapter, sampleBoxMullerNormal, nextPrng } = await import(`/src/bg-manager.js?v=${ver}`);
          const { BG_THEMES } = await import(`/src/bg-themes.js?v=${ver}`);
          assertEq(Array.isArray(cat.bgThemes) && cat.bgThemes.length > 0, true, 'catalog.json must define non-empty bgThemes array');
          for (const b of cat.bgThemes) {
            const hasCode = Boolean(BG_THEMES[b.id]);
            const hasDecl = Boolean(b.sky || b.image);
            assertEq(hasCode || hasDecl, true, `bgTheme ${b.id} must have BG_THEMES implementation or declarative sky/image`);
          }

          const mem4 = createMemoryStorage();
          const store4 = new GardenStore(cfg, cat, mem4);
          const u4 = store4.currentUser();
          u4.energy = 150;

          // 測試 Store 查表定價與扣能（不需 caller 外洩傳遞 cost）
          assertEq(store4.getUnlockedBgThemes(), ['morning'], 'default morning unlocked');
          const buyRes = store4.buyBgTheme('sunset'); // 50 能量
          assertEq(buyRes.success, true, 'buy sunset success');
          assertEq(u4.energy, 100, 'energy deducted from 150 to 100 by catalog SSOT');
          assertEq(store4.getActiveBgTheme(), 'sunset', 'activeBgTheme updated to sunset');

          // 測試 VirtualAdapter 與 BgManager 狀態訂閱自動連動
          const vAdapter = new VirtualAdapter();
          const bgTest = new BgManager({ adapter: vAdapter });
          bgTest.init({ store: store4 });

          assertEq(bgTest.getCurrentTheme(), 'sunset', 'bgManager synced with store initial activeBgTheme');
          assertEq(vAdapter.currentStageClass, 'bg-theme-sunset', 'VirtualAdapter stage class updated to sunset');

          // 測試 Store 狀態變更單向驅動 bgManager
          store4.setBgTheme('morning');
          assertEq(bgTest.getCurrentTheme(), 'morning', 'bgManager automatically updated on store setBgTheme');
          assertEq(vAdapter.currentStageClass, 'bg-theme-morning', 'VirtualAdapter stage class updated to morning');

          // 測試切換至 night 主題並生命週期清理
          store4.buyBgTheme('night'); // 60 能量
          assertEq(u4.energy, 40, 'energy deducted from 100 to 40');
          assertEq(bgTest.getCurrentTheme(), 'night', 'bgManager updated to night');
          assertEq(vAdapter.currentStageClass, 'bg-theme-night', 'VirtualAdapter stage class updated to night');

          // 測試數學分佈函數邊界
          for (let i = 0; i < 50; i++) {
            const r = nextPrng();
            if (r < 0 || r > 1) throw new Error('PRNG out of bounds [0, 1]');
            const norm = sampleBoxMullerNormal(38.0, 9.5);
            if (isNaN(norm)) throw new Error('Box-Muller produced NaN');
          }

          bgTest.setScreen('home');
          assertEq(vAdapter.currentScreen, 'home', 'VirtualAdapter currentScreen home');
          bgTest.setScreen('full_island');
          assertEq(vAdapter.currentScreen, 'full_island', 'VirtualAdapter currentScreen full_island');

          // 驗證縮圖 SVG <defs> ID 作用域隔離（同時渲染商店與切換列絕不碰撞）
          const extractSvgIds = (list) => {
            const ids = [];
            for (const item of list) {
              for (const m of item.thumbSvg.matchAll(/\\bid="([^"]+)"/g)) ids.push(m[1]);
            }
            return ids;
          };
          const ids1 = extractSvgIds(bgTest.getThemeCatalog());
          const ids2 = new Set(extractSvgIds(bgTest.getThemeCatalog()));
          assertEq(ids1.length > 0, true, 'thumbnails must contain scoped defs ids');
          assertEq(ids1.some(id => ids2.has(id)), false, 'consecutive getThemeCatalog() calls must not collide SVG defs ids');

          // 驗證 night 主題長駐動畫迴圈無 timer 洩漏（timeouts.size <= 14，destroy 後歸零）
          vAdapter.flushTimeouts();
          for (let round = 0; round < 3; round++) {
            const stars = vAdapter.backNodes.filter(n => n.className === 'dynamic-star-node');
            for (const s of stars) s.emit('animationend');
            if (vAdapter.timeouts.size > 14) throw new Error(`night timeouts leaked: ${vAdapter.timeouts.size}`);
            vAdapter.flushTimeouts();
          }

          bgTest.destroy();
          assertEq(vAdapter.intervals.size, 0, 'VirtualAdapter intervals cleared after destroy');
          assertEq(vAdapter.timeouts.size, 0, 'VirtualAdapter timeouts cleared after destroy');

          // 驗證零侵入擴充新主題：注入第 6 主題無須改動 BgManager 核心
          const vExt = new VirtualAdapter();
          let extCleanupCalled = false;
          const extBg = new BgManager({
            adapter: vExt,
            themes: {
              ...BG_THEMES,
              aurora: {
                sky: 'linear-gradient(180deg, #061326 0%, #193e4c 100%)',
                css: '.anim-aurora-test { opacity: 0.9; }',
                thumbSvg: '<svg viewBox="0 0 40 40"><defs><linearGradient id="ag"/></defs><rect fill="url(#ag)"/></svg>',
                mount(scope) {
                  scope.setBackHtml('<div class="anim-aurora-test"></div>');
                  scope.every(1000, () => {});
                  scope.onCleanup(() => { extCleanupCalled = true; });
                }
              }
            }
          });
          extBg.init({ defaultTheme: 'aurora' });
          assertEq(extBg.getCurrentTheme(), 'aurora', 'custom theme mounted');
          assertEq(vExt.currentStageClass, 'bg-theme-aurora', 'custom theme stage class applied');
          assertEq(vExt.injectedCss.includes('.bg-theme-aurora'), true, 'custom theme sky CSS compiled');
          assertEq(vExt.intervals.size, 1, 'custom theme interval tracked');
          extBg.destroy();
          assertEq(vExt.intervals.size, 0, 'custom theme interval cleared on destroy');
          assertEq(extCleanupCalled, true, 'custom theme onCleanup called on destroy');

          // 驗證純 JSON 宣告式背景雙軌支援（無須修改 bg-themes.js / bg-manager.js）
          const sampleSpriteUri = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#fbcfe8"/></svg>');
          const declCat = {
            ...cat,
            bgThemes: [
              ...cat.bgThemes,
              {
                id: 'sakura_decl',
                name: '落櫻測試',
                cost: 40,
                desc: '宣告式飄落測試',
                sky: 'linear-gradient(180deg, #f9d5e5 0%, #fff7f9 100%)',
                effect: { type: 'fall', sprite: sampleSpriteUri, count: 6, spin: true, fgRatio: 0.5 }
              },
              {
                id: 'lantern_decl',
                name: '天燈測試',
                cost: 40,
                desc: '宣告式上升測試',
                image: sampleSpriteUri,
                effect: { type: 'rise', sprite: sampleSpriteUri, count: 4, fgRatio: 0.5 }
              }
            ]
          };
          const declStore = new GardenStore(cfg, declCat, createMemoryStorage());
          declStore.currentUser().energy = 200;
          const vDecl = new VirtualAdapter();
          const declBg = new BgManager({ adapter: vDecl });
          declBg.init({ store: declStore, assetVer: ver });
          assertEq(vDecl.injectedCss.includes('.bg-theme-sakura_decl'), true, 'declarative sky CSS compiled on init');
          assertEq(vDecl.injectedCss.includes('.bg-theme-lantern_decl'), true, 'declarative image CSS compiled on init');
          assertEq(vDecl.injectedCss.includes('bgDeclFallDrift'), true, 'declarative fall keyframes injected');
          assertEq(vDecl.injectedCss.includes('bgDeclRiseUp'), true, 'declarative rise keyframes injected');
          const declCatalogItems = declBg.getThemeCatalog();
          const sakuraMeta = declCatalogItems.find(x => x.id === 'sakura_decl');
          assertEq(Boolean(sakuraMeta && sakuraMeta.thumbSvg.includes('linear-gradient')), true, 'declarative fallback thumb rendered');
          declStore.buyBgTheme('sakura_decl');
          assertEq(declBg.getCurrentTheme(), 'sakura_decl', 'switched to declarative fall theme');
          assertEq(vDecl.backNodes.length + vDecl.foreNodes.length > 0, true, 'declarative fall particles mounted');
          declStore.buyBgTheme('lantern_decl');
          assertEq(declBg.getCurrentTheme(), 'lantern_decl', 'switched to declarative rise theme');
          assertEq(vDecl.backNodes.length + vDecl.foreNodes.length > 0, true, 'declarative rise particles mounted');
          declBg.destroy();
          assertEq(vDecl.intervals.size, 0, 'declarative theme intervals cleared');
          assertEq(vDecl.timeouts.size, 0, 'declarative theme timeouts cleared');

          // 驗證動態 4 主題投票決議
          assertEq(
            eng.resolveGroupThemeVote('g1', '2026-12', { u1: 'sakura_isle', u2: 'sakura_isle' }, ['flowerbed', 'forest', 'oasis', 'sakura_isle']),
            'sakura_isle',
            'resolveGroupThemeVote supports dynamic 4+ island themes'
          );

          // (9) store.js: GardenStore 介面（示範反應增刪、成員顯示名稱、卡片樣式與重設、編輯保留隱私）
          const sMem = createMemoryStorage();
          const sStore = new GardenStore(cfg, cat, sMem);
          assertEq(sStore.setEssayReaction(DEMO_ESSAY_ID, 'love'), 'love', 'demo react add');
          assertEq(sStore.getCarouselEssays().find(e => e.id === DEMO_ESSAY_ID).reactions, { user_me: 'love' }, 'demo react persisted');
          assertEq(sStore.setEssayReaction(DEMO_ESSAY_ID, 'love'), null, 'demo react toggle off');
          assertEq('user_me' in sStore.getCarouselEssays().find(e => e.id === DEMO_ESSAY_ID).reactions, false, 'demo react toggle deletes key');
          sStore.setEssayReaction(DEMO_ESSAY_ID, 'sparkle');
          assertEq(sStore.setEssayReaction(DEMO_ESSAY_ID, null), null, 'demo react explicit null');
          assertEq('user_me' in sStore.getCarouselEssays().find(e => e.id === DEMO_ESSAY_ID).reactions, false, 'demo react null deletes without leaving null');

          const { essay: privEssay } = sStore.submitEssay('一篇超過十字用來測試隱私與紙張樣式的隨筆', true, undefined, 'card3');
          assertEq(sStore.getPreferredCardStyle(), 'card3', 'preferred style synced on submit');
          const editedEssay = sStore.updateEssayContent(privEssay.id, '更新後仍超過十字且不可誤清私密標記', undefined, 'card5');
          assertEq(sStore.getPreferredCardStyle(), 'card5', 'updateEssayContent updates preferred style');
          assertEq(editedEssay.cardStyle, 'card5', 'updateEssayContent updates essay cardStyle');
          assertEq(editedEssay.private, true, 'updateEssayContent(..., undefined) preserves private');

          assertEq(sStore.getMemberDisplayName('user_me'), '旅人作家', 'member displayName self');
          assertEq(sStore.getMemberDisplayName('missing_uid'), '旅人', 'member displayName fallback');
          sStore.createGroupGarden('共筆驗證團', 'forest');
          assertEq(sStore.getMemberDisplayName('user_friend_1'), '小沐(圈友)', 'member displayName teammate');

          // (9b) 個人／團體種子隔離、單人團體限制、團體歷史最高人數擴地計費與溢出能量上限
          assertEq(eng.calcOverflowEnergy(5000, cfg), 10, 'calcOverflowEnergy caps overflow energy at maxOverflowEnergyPerEssay=10');
          const grpObj = sStore.currentGarden();
          sStore.submitEssay('測試團體種子寫入團體袋而非個人種子袋十二字', false);
          assertEq(Object.values(sStore.currentUser().groupSeeds).reduce((a, b) => a + b, 0) > 0, true, 'group essay grants seed into groupSeeds');
          // 團體擴地依歷史最高人數計價（建立時 2 人 -> 加入第 3 人 -> 退回只剩 1 人前測試 3 人計價，再退至 1 人測單人限制）
          sStore.currentUser().energy = 2000;
          grpObj.memberUids.push('user_friend_2');
          grpObj.peakMemberCount = 3;
          grpObj.memberUids = ['user_me', 'user_friend_1']; // 現有 2 人但 peak=3 -> 第一階應扣 300
          const preGrpE = sStore.currentUser().energy;
          sStore.expandActiveRegion();
          assertEq(preGrpE - sStore.currentUser().energy, 300, 'group expansion uses peakMemberCount=3 cost 300');
          grpObj.memberUids = ['user_me']; // 團內僅剩 1 人
          assertEq(sStore.isGroupSoloRestricted(grpObj), true, '1-member group is solo restricted');
          let soloExpandErr = false;
          try { sStore.expandActiveRegion(); } catch (_e) { soloExpandErr = true; }
          assertEq(soloExpandErr, true, '1-member group rejects expandActiveRegion');
          let soloDecorErr = false;
          try { sStore.buyAndPlaceDecor(grpObj.id, grpObj.activeRegionId, 'dec_bench', 0, 0); } catch (_e) { soloDecorErr = true; }
          assertEq(soloDecorErr, true, '1-member group rejects buyAndPlaceDecor');
          sStore.leaveGroupGarden('flowerbed');
          assertEq(Object.keys(sStore.currentUser().groupSeeds).length, 0, 'leaveGroupGarden clears groupSeeds');
          let sameDayReCreateErr = false;
          try { sStore.createGroupGarden('同日禁建團', 'oasis'); } catch (_e) { sameDayReCreateErr = true; }
          assertEq(sameDayReCreateErr, true, 'cannot createGroup on same day after leaving');

          // (9c) P1/P2 新規則驗證：4~5 人種子池、最後 3 天投票、退團清除團體背包植物、月底收回提示與補寫摘要
          assertEq(eng.getDailySeedCap({ type: 'personal' }, cfg), 3, 'personal seed cap=3');
          assertEq(eng.getDailySeedCap({ type: 'group', memberUids: ['a', 'b', 'c'] }, cfg), 3, '3-member group seed cap=3');
          assertEq(eng.getDailySeedCap({ type: 'group', memberUids: ['a', 'b', 'c', 'd'] }, cfg), 4, '4-member group seed cap=4');
          assertEq(eng.getDailySeedCap({ type: 'group', memberUids: ['a', 'b', 'c', 'd', 'e'] }, cfg), 5, '5-member group seed cap=5');
          assertEq(eng.isThemeVoteWindowOpen('2026-11-27'), false, '11-27 outside last 3 days');
          assertEq(eng.isThemeVoteWindowOpen('2026-11-28'), true, '11-28 inside last 3 days');
          assertEq(eng.isThemeVoteWindowOpen('2026-11-30'), true, '11-30 inside last 3 days');

          const pStore = new GardenStore(cfg, cat, createMemoryStorage());
          pStore.advanceSimulationDays(1);
          pStore.createGroupGarden('四人以上共筆團', 'flowerbed');
          const g4 = pStore.currentGarden();
          g4.memberUids = [pStore.currentUser().uid, 'user_friend_1', 'u3', 'u4'];
          g4.peakMemberCount = 4;
          const g4RegId = g4.activeRegionId;
          const pSeedKeepId = Object.keys(pStore.state.gardens[pStore.currentUser().personalGardenId].regions)[0];
          pStore.currentUser().backpack = {
            plants: {
              bp_keep: { id: 'bp_keep', speciesId: 'fb_c1', month: g4.regions[g4RegId].month, originGardenId: pSeedKeepId },
              bp_drop: { id: 'bp_drop', speciesId: 'fb_c1', month: g4.regions[g4RegId].month, originGardenId: g4RegId }
            },
            decor: { dec_bench: 1 }
          };
          for (let k = 0; k < 4; k++) {
            const sr = pStore.submitEssay(`四人團體今天寫第 ${k + 1} 篇隨筆滿十個中文字測試`);
            assertEq(sr.result.rewardType, 'seed', `4-member group grants seed #${k + 1}`);
          }
          const sr5 = pStore.submitEssay('四人團體今天第 5 篇應改發能量測試滿十個中文字');
          assertEq(sr5.result.rewardType, 'energy', '4-member group caps at 4 seeds');
          pStore.leaveGroupGarden('oasis');
          assertEq(Boolean(pStore.currentUser().backpack.plants.bp_keep), true, 'personal backpack plant kept after leave');
          assertEq(Boolean(pStore.currentUser().backpack.plants.bp_drop), false, 'group backpack plant purged after leave');
          assertEq(pStore.currentUser().backpack.decor.dec_bench, 1, 'decor preserved after leave');

          // (9d) 同月進退團應切回原個人島（保留擴地、未長成植物與可擺回背包植物），跨月退團才建新月島
          const rStore = new GardenStore(cfg, cat, createMemoryStorage());
          rStore.currentUser().energy = 1000;
          rStore.currentUser().seeds.fb_c1 = 2;
          rStore.currentUser().limitedSeeds.lim_7 = 1;
          const rPersG = rStore.currentGarden();
          const origRegId = rPersG.activeRegionId;
          const origTheme = rPersG.regions[origRegId].theme;
          const curMKey = rStore.currentDayKey(rPersG).slice(0, 7);
          const sameMonthCountBefore = Object.values(rPersG.regions).filter(r => r.status !== 'snapshot' && r.month === curMKey).length;
          assertEq(sameMonthCountBefore, 1, 'exactly 1 personal region for current month before group');
          rStore.expandActiveRegion(); // 5x5 -> 6x6
          const immaturePers = rStore.plantSeed('fb_c1', 0, 5);
          // 放一株已長成並收回背包的原島植物
          const grownPers = rStore.plantSeed('lim_7', 0, 4, true);
          rStore.storePlant(rPersG.id, origRegId, grownPers.id);
          rStore.createGroupGarden('同月進出團驗證', 'oasis');
          assertEq(rPersG.regions[origRegId].status, 'archived', 'original region archived upon creating group');
          assertEq(rStore.getResumablePersonalRegion()?.id, origRegId, 'getResumablePersonalRegion detects original same-month island');
          const leaveSame = rStore.leaveGroupGarden('rain');
          assertEq(leaveSame.resumed, true, 'same-month leave resumes original personal island');
          assertEq(rStore.currentGarden().id, rPersG.id, 'returned to personal garden');
          assertEq(rPersG.activeRegionId, origRegId, 'activeRegionId points back to original region');
          assertEq(rPersG.regions[origRegId].status, 'active', 'original region restored to active');
          assertEq(rPersG.regions[origRegId].theme, origTheme, 'original region theme preserved instead of overwritten');
          assertEq(rPersG.regions[origRegId].size, 6, 'original 6x6 expansion preserved');
          assertEq(Boolean(rPersG.regions[origRegId].plants[immaturePers.id]), true, 'immature plant preserved on resumed island');
          const sameMonthCountAfter = Object.values(rPersG.regions).filter(r => r.status !== 'snapshot' && r.month === curMKey).length;
          assertEq(sameMonthCountAfter, 1, 'no duplicate same-month personal region created');
          rStore.placeStoredPlant(rPersG.id, origRegId, grownPers.id, 0, 4);
          assertEq(Boolean(rPersG.regions[origRegId].plants[grownPers.id]), true, 'personal backpack plant can be placed back onto resumed island');

          // 同月再次開團退團：依然回到同一座原島（不重複產生）
          rStore.currentUser().lastLeftGroupDay = '';
          rStore.createGroupGarden('同月第二次入團', 'forest');
          const leaveSame2 = rStore.leaveGroupGarden('oasis');
          assertEq(leaveSame2.resumed, true, 'second same-month leave resumes same original region');
          assertEq(rPersG.activeRegionId, origRegId, 'second leave keeps identical original regionId');

          // 跨月後退團：找不到當月個人島，建立新月份個人島
          rStore.currentUser().lastLeftGroupDay = '';
          rStore.createGroupGarden('跨月入團驗證', 'forest');
          rStore.advanceSimulationDays(35);
          const nextMKey = rStore.currentDayKey(rPersG).slice(0, 7);
          assertEq(rStore.getResumablePersonalRegion(), null, 'no resumable personal island across month boundary');
          const leaveCross = rStore.leaveGroupGarden('oasis');
          assertEq(leaveCross.resumed, false, 'cross-month leave creates new personal region');
          assertEq(rPersG.regions[rPersG.activeRegionId].month, nextMKey, 'new cross-month region has new month');
          assertEq(rPersG.regions[rPersG.activeRegionId].theme, 'oasis', 'cross-month leave applies chosen theme');

          // 月底最後 3 天且有可收回裝飾時顯示收回提醒
          pStore.advanceToMonthEnd();
          const curPersReg = pStore.currentGarden().regions[pStore.currentGarden().activeRegionId];
          curPersReg.decor.d_me = { id: 'd_me', itemId: 'dec_bench', x: 0, y: 0, placedBy: pStore.currentUser().uid };
          const recallBanner = pStore.getPriorityBanner();
          assertEq(recallBanner?.type, 'month_end_recall', 'month-end recall banner shown when storable decor exists');

          // makeUpYesterday 區分「銜接舊連簽」與「未銜接自昨重算」
          const mkNoBridgeStore = new GardenStore(cfg, cat, createMemoryStorage());
          mkNoBridgeStore.currentUser().energy = 100;
          mkNoBridgeStore.advanceSimulationDays(3);
          const mkResetOut = mkNoBridgeStore.makeUpYesterday('前天也斷簽所以昨天起算第一天滿十字測試');
          assertEq(mkResetOut.makeUpSummary.bridgedPreviousStreak, false, '3-day gap makeUp does not bridge previous streak');
          const mkBridgeStore = new GardenStore(cfg, cat, createMemoryStorage());
          mkBridgeStore.currentUser().energy = 100;
          mkBridgeStore.advanceSimulationDays(1); // 示範資料原已寫過初始昨天，推進 1 天後即成「前天有寫、僅缺昨天」
          const mkBridgeOut = mkBridgeStore.makeUpYesterday('前天有寫只漏昨天應銜接舊連簽滿十字測試');
          assertEq(mkBridgeOut.makeUpSummary.bridgedPreviousStreak, true, '2-day gap makeUp bridges previous streak');

          sStore.resetAllData();
          assertEq(sStore.getPreferredCardStyle(), 'card1', 'resetAllData resets preferred style');
          assertEq(sMem.getItem(USER_PREFS_STORAGE_KEY), null, 'resetAllData clears user prefs key');
          assertEq(sStore.getCarouselEssays().find(e => e.id === DEMO_ESSAY_ID).cardStyle, 'card2', 'resetAllData clears demo cardStyle');
          assertEq(sStore.getCarouselEssays().find(e => e.id === DEMO_ESSAY_ID).reactions, {}, 'resetAllData clears demo reactions');

          // (10) cloud-client.js: AbortController 逾時錯誤碼與 logout 收到 AUTH_INVALID 不觸發 onAuthInvalid
          let seenSignal = null;
          const ccTimeout = new CloudClient({
            gasWebAppUrl: 'https://example.invalid/gas',
            storage: createMemoryStorage(),
            fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
              seenSignal = init.signal;
              init.signal.addEventListener('abort', () => {
                const e = new Error('aborted');
                e.name = 'AbortError';
                reject(e);
              }, { once: true });
            })
          });
          let timeoutErr = null;
          try { await ccTimeout.request('ping', {}, { timeoutMs: 15 }); } catch (err) { timeoutErr = err; }
          assertEq(Boolean(seenSignal && seenSignal.aborted), true, 'AbortController aborted on timeoutMs');
          assertEq(timeoutErr?.code, 'TIMEOUT_ERROR', 'CloudClient timeout throws TIMEOUT_ERROR');

          let authInvalidCalls = 0;
          const ccAuth = new CloudClient({
            gasWebAppUrl: 'https://example.invalid/gas',
            storage: createMemoryStorage(),
            onAuthInvalid: () => { authInvalidCalls += 1; },
            fetchImpl: async () => ({
              ok: true,
              text: async () => JSON.stringify({ ok: false, code: 'AUTH_INVALID', message: 'expired' })
            })
          });
          ccAuth.setSessionToken('tok_keep');
          let logoutErr = null;
          try { await ccAuth.request('logout', {}); } catch (err) { logoutErr = err; }
          assertEq(logoutErr?.code, 'AUTH_INVALID', 'logout surfaces AUTH_INVALID');
          assertEq(authInvalidCalls, 0, 'logout AUTH_INVALID must not trigger onAuthInvalid');
          try { await ccAuth.request('bootstrap', {}); } catch (_err) {}
          assertEq(authInvalidCalls, 1, 'bootstrap AUTH_INVALID triggers onAuthInvalid');

          return 'UNIT_OK';
        }""", ASSET_VER)
        assert unit_res == "UNIT_OK"
        assert not unit_errors, f"Unexpected unit test pageerror: {unit_errors}"
        unexpected_console_errs = [e for e in unit_console_errors if "[GardenStore] Stored state" not in e]
        assert not unexpected_console_errs, f"Unexpected unit console errors: {unexpected_console_errs}"
        unit_page.close()

        # 無 DOM 環境匯入 island-stage.js 驗證島嶼幾何計算／零寬高防守／-0 正規化
        node_exe, _ = compute_driver_executable()
        node_app_proc = subprocess.run(
            [node_exe, "--input-type=module", "-"],
            input="""
import assert from 'node:assert/strict';
import fs from 'node:fs';
assert.equal(typeof document, 'undefined', 'expected no-DOM environment');
const fileCfg = JSON.parse(fs.readFileSync('./config/game-config.json', 'utf8'));
const islandDims = fileCfg.spriteScale.islandDims;
const { computeSvgViewportScale, computeIslandViewBox, clampIslandPanMetrics, getDefaultFullZoom, computeHomeFitZoom } = await import('./src/island-stage.js');

assert.equal(getDefaultFullZoom(5), 1);
assert.equal(getDefaultFullZoom(7), 1);
assert.equal(getDefaultFullZoom(8), 0.88);
assert.equal(getDefaultFullZoom(9), 0.85);
assert.equal(computeHomeFitZoom(5, { width: 390, height: 320 }, 390, islandDims), 1);
assert.ok(computeHomeFitZoom(9, { width: 390, height: 320 }, 390, islandDims) < 0.75);
assert.equal(computeHomeFitZoom(9, { width: 1200, height: 320 }, 1200, islandDims), 1);

assert.equal(computeSvgViewportScale(null, { width: 430, height: 450 }), 0);
assert.equal(computeSvgViewportScale({ width: 0, height: 400 }, { width: 430, height: 450 }), 0);
assert.equal(computeSvgViewportScale({ width: 400, height: -5 }, { width: 430, height: 450 }), 0);
assert.equal(computeSvgViewportScale({ width: 400, height: 400 }, { width: 430, height: 0 }), 0);
assert.equal(computeSvgViewportScale({ width: 215, height: 450 }, { width: 430, height: 450 }), 0.5);

assert.equal(computeIslandViewBox('home', 5, null, islandDims), null);
assert.equal(computeIslandViewBox('home', 5, { svgRect: { top: 0, width: 0, height: 300 }, zoneTop: 0, zoneBottom: 300 }, islandDims), null);
assert.equal(computeIslandViewBox('full', 5, { svgRect: { top: 0, width: 400, height: 0 }, winH: 844 }, islandDims), null);
assert.throws(() => computeIslandViewBox('bad', 5, { svgRect: { top: 0, width: 400, height: 400 } }, islandDims));

let prevHomeY = Infinity;
for (const sz of [5, 6, 7, 8, 9]) {
  const hv = computeIslandViewBox('home', sz, { svgRect: { top: 40, width: 380, height: 420 }, zoneTop: 60, zoneBottom: 380 }, islandDims);
  assert.equal(hv.x, -215);
  assert.equal(hv.width, 430);
  assert.equal(hv.height, 450);
  assert.ok(hv.scale > 0 && Number.isFinite(hv.y) && hv.y < prevHomeY, `home viewBox monotonic at ${sz}`);
  prevHomeY = hv.y;

  const fv = computeIslandViewBox('full', sz, { svgRect: { top: 0, width: 412, height: 780 }, winH: 844, navTop: 779 }, islandDims);
  assert.equal(fv.x, -300);
  assert.equal(fv.width, 600);
  assert.equal(fv.height, 580);
  assert.ok(fv.scale > 0 && Number.isFinite(fv.y), `full viewBox finite at ${sz}`);

  const zeroPan = clampIslandPanMetrics({
    containerRect: { width: 412, height: 700 }, svgRect: { width: 412, height: 700 },
    viewBox: fv, panX: -0, panY: -0, zoom: 1, regionSize: sz, dims: islandDims
  });
  assert.equal(Object.is(zeroPan.x, 0), true, `normalize -0 panX at ${sz}`);
  assert.equal(Object.is(zeroPan.y, 0), true, `normalize -0 panY at ${sz}`);

  const clamped = clampIslandPanMetrics({
    containerRect: { width: 412, height: 700 }, svgRect: { width: 412, height: 700 },
    viewBox: fv, panX: -9999, panY: 9999, zoom: 2.5, regionSize: sz, dims: islandDims
  });
  assert.ok(Math.abs(clamped.x) < 9999 && Math.abs(clamped.y) < 9999, `clamped pan at ${sz}`);
}

const zeroDef = clampIslandPanMetrics({
  containerRect: { width: 0, height: 700 }, svgRect: { width: 412, height: 700 },
  viewBox: { x: -300, y: -290, width: 600, height: 580 }, panX: 12, panY: -8
});
assert.deepEqual(zeroDef, { x: 12, y: -8 });

// 無 DOM 環境匯入 intro-screen.js 驗證 createIntroCycle 狀態機與雲霧動態等比排版幾何
const { createIntroCycle, computeIntroCloudLayout } = await import('./src/intro-screen.js');

{
  const small = computeIntroCloudLayout(340, 420);
  const mobile = computeIntroCloudLayout(375, 812);
  const tall = computeIntroCloudLayout(412, 915);
  const desk = computeIntroCloudLayout(1280, 800);
  const wide = computeIntroCloudLayout(1920, 1080);

  for (const [label, w, h, res] of [
    ['small', 340, 420, small],
    ['mobile', 375, 812, mobile],
    ['tall', 412, 915, tall],
    ['desk', 1280, 800, desk],
    ['wide', 1920, 1080, wide]
  ]) {
    const tiers = new Set();
    let maxBottom = 0;
    for (const c of res.clouds) {
      assert.ok(Math.abs(c.widthPx / c.heightPx - 1.5) < 0.01, `${label} cloud ratio distorted: ${c.widthPx}/${c.heightPx}`);
      tiers.add(c.tier);
      maxBottom = Math.max(maxBottom, c.topPx + c.heightPx);
    }
    assert.deepEqual([...tiers].sort(), ['far', 'mid', 'near'], `${label} missing parallax tier`);
    assert.ok(maxBottom >= h, `${label} bottom edge uncovered: ${maxBottom} < ${h}`);
  }
  assert.ok(tall.rows >= 5 && tall.rows > small.rows, `tall phone rows should exceed small stage (${tall.rows} vs ${small.rows})`);
  assert.ok(desk.colsPerSide >= 2, `desktop should render >= 2 columns per side, got ${desk.colsPerSide}`);
}
function makeFakeTimers() {
  let now = 0;
  let seq = 1;
  const tasks = new Map();
  return {
    now: () => now,
    timers: {
      setTimeout: (fn, ms) => {
        const id = seq++;
        tasks.set(id, { at: now + ms, fn });
        return id;
      },
      clearTimeout: (id) => { tasks.delete(id); }
    },
    advance(ms) {
      const target = now + ms;
      while (true) {
        let nextId = null;
        let nextAt = Infinity;
        for (const [id, t] of tasks.entries()) {
          if (t.at <= target && t.at < nextAt) {
            nextAt = t.at;
            nextId = id;
          }
        }
        if (nextId === null) break;
        const entry = tasks.get(nextId);
        tasks.delete(nextId);
        now = entry.at;
        entry.fn();
      }
      now = target;
    }
  };
}

// Case 1: 正常快速就緒（2500ms 撥雲、+1520ms 完成、redrawCount === 0）
{
  const ft = makeFakeTimers();
  let redraws = 0, partings = 0, completes = 0;
  const c = createIntroCycle({
    timers: ft.timers,
    onRedraw: () => { redraws++; },
    onPartingStart: () => { partings++; },
    onComplete: () => { completes++; }
  });
  c.start();
  c.setReady();
  ft.advance(2499);
  assert.equal(c.getState().phase, 'drawing');
  ft.advance(1);
  assert.equal(c.getState().phase, 'parting');
  assert.equal(partings, 1);
  ft.advance(1519);
  assert.equal(completes, 0);
  ft.advance(1);
  assert.equal(c.getState().phase, 'done');
  assert.equal(completes, 1);
  assert.equal(redraws, 0);
  assert.equal(c.getState().redrawCount, 0);
}

// Case 2: 慢網重繪與不中途打斷當前繪製輪次
{
  const ft = makeFakeTimers();
  let redraws = 0, partings = 0, completes = 0;
  const c = createIntroCycle({
    timers: ft.timers,
    onRedraw: () => { redraws++; },
    onPartingStart: () => { partings++; },
    onComplete: () => { completes++; }
  });
  c.start();
  ft.advance(2500);
  assert.equal(redraws, 1);
  assert.equal(c.getState().redrawCount, 1);
  assert.equal(c.getState().phase, 'drawing');
  ft.advance(1100); // t=3600ms
  c.setReady();
  assert.equal(c.getState().phase, 'drawing');
  assert.equal(partings, 0);
  ft.advance(1399); // t=4999ms
  assert.equal(c.getState().phase, 'drawing');
  ft.advance(1);    // t=5000ms
  assert.equal(c.getState().phase, 'parting');
  assert.equal(partings, 1);
  ft.advance(1520); // t=6520ms
  assert.equal(c.getState().phase, 'done');
  assert.equal(completes, 1);
}

// Case 3: 未就緒 skip() 無效；就緒後 skip() 立即撥雲
{
  const ft = makeFakeTimers();
  let partings = 0, completes = 0;
  const c = createIntroCycle({
    timers: ft.timers,
    onPartingStart: () => { partings++; },
    onComplete: () => { completes++; }
  });
  c.start();
  c.skip();
  assert.equal(c.getState().phase, 'drawing');
  assert.equal(partings, 0);
  c.setReady();
  c.skip();
  assert.equal(c.getState().phase, 'parting');
  assert.equal(partings, 1);
  ft.advance(1520);
  assert.equal(c.getState().phase, 'done');
  assert.equal(completes, 1);
}

// Case 4: reduced motion (180ms + 220ms)
{
  const ft = makeFakeTimers();
  let completes = 0;
  const c = createIntroCycle({
    isReducedMotion: true,
    timers: ft.timers,
    onComplete: () => { completes++; }
  });
  c.start();
  c.setReady();
  ft.advance(180);
  assert.equal(c.getState().phase, 'parting');
  ft.advance(220);
  assert.equal(c.getState().phase, 'done');
  assert.equal(completes, 1);
}
""",
            text=True,
            encoding="utf-8",
            cwd=ROOT_DIR,
            capture_output=True,
            check=False,
        )
        assert node_app_proc.returncode == 0, f"Node app.js check failed:\n{node_app_proc.stderr}\n{node_app_proc.stdout}"
        print("[2/4] REAL_JS_ENGINE_AND_STORE_UNIT_TESTS_PASSED")

        # --------------------------------------------------------------------
        # 2B. 真實 index.html + app.js 端到端整合測試（Bug #1 圖片/高度 + 雙指縮放 + 返回首頁歸位 + 商店阻擋）
        # --------------------------------------------------------------------
        e2e_page = browser.new_page(viewport={"width": 412, "height": 844}, has_touch=True, is_mobile=True)
        e2e_errors = []
        e2e_failed_reqs = []
        e2e_page.on("pageerror", lambda err: e2e_errors.append(str(err)))
        e2e_page.on("console", lambda msg: e2e_errors.append(msg.text) if msg.type == "error" else None)
        e2e_page.on("requestfailed", lambda req: e2e_failed_reqs.append(f"{req.url} ({req.failure})") if req.failure != "net::ERR_ABORTED" else None)
        e2e_page.on("response", lambda res: e2e_failed_reqs.append(f"{res.status} {res.url}") if res.status >= 400 else None)

        def skip_intro(page):
            page.wait_for_function("() => window.__introScreen && window.__introScreen.getState().isReady === true", timeout=5000)
            if page.locator("#intro-overlay").is_visible():
                page.click("#intro-overlay")
            page.wait_for_function("() => { const el = document.getElementById('intro-overlay'); return !el || el.classList.contains('is-parting') || el.classList.contains('is-hidden'); }", timeout=5000)

        # 用同源真實 engine.js 與 config 先計算 todayKey 並構造含非 Perfect 成熟與進度跳級的測試狀態
        e2e_page.goto(f"{base_url}/index.html", wait_until="networkidle")
        e2e_page.evaluate("""async (ver) => {
          const eng = await import(`/src/engine.js?v=${ver}`);
          const { GardenStore, createMemoryStorage } = await import(`/src/store.js?v=${ver}`);
          const cfg = await (await fetch(`/config/game-config.json?v=${ver}`)).json();
          const cat = await (await fetch(`/config/catalog.json?v=${ver}`)).json();

          const tmpStore = new GardenStore(cfg, cat, createMemoryStorage());
          const todayKey = tmpStore.currentDayKey();
          const d1 = eng.addDays(todayKey, -1);
          const d2 = eng.addDays(todayKey, -2);
          const d3 = eng.addDays(todayKey, -3);
          const d4 = eng.addDays(todayKey, -4);
          const d5 = eng.addDays(todayKey, -5);

          const u = tmpStore.currentUser();
          const g = tmpStore.currentGarden();
          const reg = g.regions[g.activeRegionId];
          u.energy = 65;
          u.days = {
            [d4]: { essays: 1, words: 40, lastEssayAt: Date.now() - 4 * 86400000, madeUp: false },
            [d1]: { essays: 1, words: 40, lastEssayAt: Date.now() - 86400000, madeUp: false }
          };
          reg.decor = {
            d_e2e_bench: { id: 'd_e2e_bench', itemId: 'dec_bench', x: 4, y: 0, placedBy: u.uid }
          };
          reg.plants = {
            p_c1_grown_np: {
              id: 'p_c1_grown_np', speciesId: 'fb_c1', x: 0, y: 0, plantedBy: u.uid,
              plantedDay: d3, plantedAt: Date.now() - 3 * 86400000,
              requiredDays: 1, limited: false, finalStage: 'grown', hadWilt: true, frozen: null
            },
            p_r1_lv3: {
              id: 'p_r1_lv3', speciesId: 'fb_r1', x: 2, y: 2, plantedBy: u.uid,
              plantedDay: d2, plantedAt: Date.now() - 2 * 86400000,
              requiredDays: 2, limited: false, finalStage: null, frozen: null
            },
            p_r2_lv2: {
              id: 'p_r2_lv2', speciesId: 'fo_r2', x: 4, y: 4, plantedBy: u.uid,
              plantedDay: d2, plantedAt: Date.now() - 2 * 86400000,
              requiredDays: 3, limited: false, finalStage: null, frozen: null
            },
            p_fo_c3_dead_lv3: {
              id: 'p_fo_c3_dead_lv3', speciesId: 'fo_c3', x: 0, y: 4, plantedBy: u.uid,
              plantedDay: d5, plantedAt: Date.now() - 5 * 86400000,
              requiredDays: 2, limited: false, finalStage: null, frozen: null
            }
          };
          localStorage.setItem('essay_garden_state_v4', JSON.stringify(tmpStore.state));
        }""", ASSET_VER)

        e2e_page.reload(wait_until="networkidle")
        skip_intro(e2e_page)
        e2e_page.click("#btn-enter-fullscreen-garden")
        e2e_page.wait_for_selector("#full-island-svg .island-pan-layer")

        u_scale = sprite_cfg["tileWidth"] / sprite_cfg["standardSpriteWidth"]
        expected_fb_c1_h = 190 * u_scale
        expected_fo_c3_dead_h = 230 * 0.7 * u_scale
        # 等待圖片載完觸發 rAF 重繪成真實天然比例尺寸
        e2e_page.wait_for_function("""({ expC1, expC3 }) => {
          const imgs = [...document.querySelectorAll('#full-island-svg image')];
          const fbC1 = imgs.find(el => (el.getAttribute('href') || '').includes('fb_c1'));
          const foC3 = imgs.find(el => (el.getAttribute('href') || '').includes('fo_c3'));
          const fbR1 = imgs.find(el => (el.getAttribute('href') || '').includes('fb_r1'));
          const foR2 = imgs.find(el => (el.getAttribute('href') || '').includes('fo_r2'));
          if (!fbC1 || !foC3 || !fbR1 || !foR2) return false;
          return Math.abs(parseFloat(fbC1.getAttribute('height') || '0') - expC1) < 0.4
              && Math.abs(parseFloat(foC3.getAttribute('height') || '0') - expC3) < 0.4;
        }""", arg={"expC1": expected_fb_c1_h, "expC3": expected_fo_c3_dead_h}, timeout=5000)
        e2e_page.wait_for_load_state("networkidle")

        hrefs = e2e_page.evaluate("""() => {
          const imgs = [...document.querySelectorAll('#full-island-svg image')];
          return imgs.map(el => ({
            href: el.getAttribute('href'),
            w: parseFloat(el.getAttribute('width')),
            h: parseFloat(el.getAttribute('height'))
          }));
        }""")
        by_id = {}
        for item in hrefs:
            for pid in ["fb_c1", "fb_r1", "fo_r2", "fo_c3"]:
                if pid in item["href"]:
                    by_id[pid] = item

        assert "/Lv5/fb_c1_" in by_id["fb_c1"]["href"], f"Expected non-perfect grown fb_c1 to render Lv5, got {by_id['fb_c1']}"
        assert abs(by_id["fb_c1"]["h"] - expected_fb_c1_h) < 0.4, f"Expected fb_c1 height ~{expected_fb_c1_h:.1f}, got {by_id['fb_c1']}"
        assert "/Lv3/fb_r1_" in by_id["fb_r1"]["href"], f"Expected 2-day prog=1 fb_r1 to render Lv3, got {by_id['fb_r1']}"
        assert "/Lv2/fo_r2_" in by_id["fo_r2"]["href"], f"Expected 3-day prog=1 fo_r2 to render Lv2, got {by_id['fo_r2']}"
        assert "/Lv3_dead/fo_c3_" in by_id["fo_c3"]["href"], f"Expected dead level-3 fo_c3 to render Lv3_dead, got {by_id['fo_c3']}"
        assert abs(by_id["fo_c3"]["h"] - expected_fo_c3_dead_h) < 0.4, f"Expected fo_c3 dead height ~{expected_fo_c3_dead_h:.1f}, got {by_id['fo_c3']}"

        print("[3/4] E2E_SPRITE_LEVEL_AND_NON_PERFECT_LV5_PASSED")

        # 驗證單一事件委派點擊格子打開詳情卡、改變方向翻轉與 Escape 關閉彈窗（島嶼有 CSS 飄浮動畫，取當前中心點做真實鼠標命中測試）
        cell_box = e2e_page.locator('#full-island-svg [data-cell-x="0"][data-cell-y="0"]').bounding_box()
        assert cell_box, "Expected grid cell (0,0) bounding box"
        e2e_page.mouse.click(cell_box["x"] + cell_box["width"] / 2, cell_box["y"] + cell_box["height"] / 2)
        assert e2e_page.locator("#modal-overlay").is_visible()
        assert "紫薰衣草" in e2e_page.locator("#modal-box").inner_text()

        e2e_page.click("#btn-plant-flip")
        assert "scaleX(-1)" in (e2e_page.locator("#modal-box [data-detail-preview]").get_attribute("style") or "")
        fb_tf_1 = e2e_page.evaluate("""() => {
          const el = [...document.querySelectorAll('#full-island-svg image')].find(x => (x.getAttribute('href') || '').includes('fb_c1'));
          return el ? (el.getAttribute('transform') || '') : '';
        }""")
        assert "scale(-1, 1)" in fb_tf_1, f"Expected flipped SVG transform on fb_c1, got {fb_tf_1!r}"
        e2e_page.click("#btn-plant-flip")
        assert "scaleX(-1)" not in (e2e_page.locator("#modal-box [data-detail-preview]").get_attribute("style") or "")
        fb_tf_2 = e2e_page.evaluate("""() => {
          const el = [...document.querySelectorAll('#full-island-svg image')].find(x => (x.getAttribute('href') || '').includes('fb_c1'));
          return el ? (el.getAttribute('transform') || '') : '';
        }""")
        assert fb_tf_2 == "", f"Expected unflipped fb_c1 transform, got {fb_tf_2!r}"

        e2e_page.keyboard.press("Escape")
        assert not e2e_page.locator("#modal-overlay").is_visible()

        decor_box = e2e_page.locator('#full-island-svg [data-cell-x="4"][data-cell-y="0"]').bounding_box()
        assert decor_box, "Expected grid cell (4,0) bounding box"
        e2e_page.mouse.click(decor_box["x"] + decor_box["width"] / 2, decor_box["y"] + decor_box["height"] / 2)
        assert e2e_page.locator("#modal-overlay").is_visible()
        assert "暖木小長椅" in e2e_page.locator("#modal-box").inner_text()
        e2e_page.click("#btn-decor-flip")
        assert "scaleX(-1)" in (e2e_page.locator("#modal-box [data-detail-preview]").get_attribute("style") or "")
        bench_tf_1 = e2e_page.evaluate("""() => {
          const el = [...document.querySelectorAll('#full-island-svg image')].find(x => (x.getAttribute('href') || '').includes('dec_bench'));
          return el ? (el.getAttribute('transform') || '') : '';
        }""")
        assert "scale(-1, 1)" in bench_tf_1, f"Expected flipped SVG transform on dec_bench, got {bench_tf_1!r}"
        e2e_page.click("#btn-decor-flip")
        assert "scaleX(-1)" not in (e2e_page.locator("#modal-box [data-detail-preview]").get_attribute("style") or "")
        e2e_page.keyboard.press("Escape")
        assert not e2e_page.locator("#modal-overlay").is_visible()

        # 回歸驗證：雙指放大 + 返回首頁歸位 + 商店能量不足阻擋
        header_before = e2e_page.locator("#screen-garden header").bounding_box()
        nav_before = e2e_page.locator("#garden-bottom-nav").bounding_box()
        vp = e2e_page.locator("#full-garden-viewport").bounding_box()
        cx, cy = vp["x"] + vp["width"] / 2, vp["y"] + vp["height"] / 2

        e2e_page.evaluate("""({ cx, cy }) => {
          const target = document.getElementById('full-garden-viewport');
          const fire = (type, id, x, y) => {
            const el = type === 'pointerdown' ? target : window;
            el.dispatchEvent(new PointerEvent(type, {
              bubbles: true, cancelable: true, pointerId: id, pointerType: 'touch',
              clientX: x, clientY: y, isPrimary: id === 101
            }));
          };
          fire('pointerdown', 101, cx - 30, cy);
          fire('pointerdown', 102, cx + 30, cy);
          fire('pointermove', 101, cx - 70, cy);
          fire('pointermove', 102, cx + 70, cy);
          window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 102, pointerType: 'touch', clientX: cx + 70, clientY: cy }));
          window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 101, pointerType: 'touch', clientX: cx - 70, pointerY: cy }));
        }""", {"cx": cx, "cy": cy})

        tf_pinch = e2e_page.locator("#full-island-svg .island-pan-layer").get_attribute("transform")
        m = re.match(r"translate\(([-\d.]+),\s*([-\d.]+)\)\s*scale\(([-\d.]+)\)", tf_pinch or "")
        assert m and float(m.group(3)) > 2.0, f"Expected zoom > 2.0, got {tf_pinch}"
        assert e2e_page.locator("#screen-garden header").bounding_box() == header_before
        assert e2e_page.locator("#garden-bottom-nav").bounding_box() == nav_before

        e2e_page.click("#btn-back-home")
        tf_home = e2e_page.locator("#home-island-svg .island-pan-layer").get_attribute("transform")
        assert tf_home == "translate(0.0, 0.0) scale(1.000)", f"Expected home reset, got {tf_home}"

        # 驗證首頁隨筆卡（right）與閱讀彈窗（left）長按反應托盤對齊且不重疊錯位
        def assert_long_press_tray(btn_selector, expected_align):
            btn = e2e_page.locator(btn_selector).first
            assert btn.get_attribute("data-tray-align") == expected_align, f"Expected data-tray-align={expected_align} on {btn_selector}"
            box = btn.bounding_box()
            assert box, f"Expected bounding box for {btn_selector}"
            e2e_page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
            e2e_page.mouse.down()
            e2e_page.wait_for_selector("#reaction-tray:not(.hidden)", timeout=2000)
            e2e_page.wait_for_timeout(200)
            geom = e2e_page.evaluate("""(sel) => {
              const tray = document.getElementById('reaction-tray');
              const btn = document.querySelector(sel);
              const iconRect = (btn.querySelector('svg') || btn).getBoundingClientRect();
              const tr = tray.getBoundingClientRect();
              const opts = [...tray.querySelectorAll('[data-reaction-opt]')].map(o => {
                const r = o.getBoundingClientRect();
                return { id: o.dataset.reactionOpt, left: r.left, right: r.right, cx: r.left + r.width / 2 };
              });
              return {
                align: tray.dataset.trayAlign,
                tray: { left: tr.left, right: tr.right, bottom: tr.bottom },
                btnTop: btn.getBoundingClientRect().top,
                iconCx: iconRect.left + iconRect.width / 2,
                opts,
                winW: window.innerWidth
              };
            }""", btn_selector)
            e2e_page.mouse.up()
            opts = geom["opts"]
            assert geom["align"] == expected_align and len(opts) == 5, f"Unexpected tray geom: {geom}"
            assert (opts[-1]["id"] if expected_align == "right" else opts[0]["id"]) == "love", f"Unexpected love order: {opts}"
            for a, b in zip(opts, opts[1:]):
                assert a["right"] <= b["left"] + 1, f"Reaction tray options overlapped: {a} vs {b}"
            assert geom["tray"]["left"] >= 8 and geom["tray"]["right"] <= geom["winW"] - 8, f"Tray outside viewport: {geom['tray']}"
            assert geom["tray"]["bottom"] <= geom["btnTop"], f"Tray overlapped trigger button: {geom}"
            love_opt = opts[-1] if expected_align == "right" else opts[0]
            if geom["tray"]["left"] > 8.5 and geom["tray"]["right"] < geom["winW"] - 8.5:
                assert abs(love_opt["cx"] - geom["iconCx"]) <= 4, f"Love icon misaligned: {love_opt['cx']} vs {geom['iconCx']}"

        assert_long_press_tray('#essay-carousel [data-react-btn="essay_demo_welcome"]', "right")
        card_box = e2e_page.locator('#essay-carousel .essay-card[data-essay-id="essay_demo_welcome"] .essay-text-wrap').first.bounding_box()
        assert card_box, "Expected demo essay card bounding box"
        e2e_page.mouse.click(card_box["x"] + card_box["width"] / 2, card_box["y"] + card_box["height"] / 2)
        e2e_page.wait_for_selector('#modal-box [data-react-btn="essay_demo_welcome"]', state="visible", timeout=2000)
        assert_long_press_tray('#modal-box [data-react-btn="essay_demo_welcome"]', "left")
        e2e_page.keyboard.press("Escape")
        assert not e2e_page.locator("#modal-overlay").is_visible()

        e2e_page.click("#btn-enter-fullscreen-garden")

        # 驗證需求 4：若僅擁有預設背景（unlockedBgThemes <= 1），全螢幕頂部背景切換列必須為隱藏狀態
        assert not e2e_page.locator("#garden-bg-selector-bar").is_visible(), "Selector bar must be hidden when only default theme is owned"

        # 驗證需求 3：在商店購買天候背景（能量足夠解鎖 sunset，50 能量）
        e2e_page.click("#nav-btn-shop")
        assert e2e_page.locator("#modal-overlay").is_visible()
        assert e2e_page.locator('[data-buy-bg="sunset"]').is_visible()
        e2e_page.click('[data-buy-bg="sunset"]')
        assert e2e_page.locator("#toast-bar").is_visible() and "購買成功" in e2e_page.locator("#toast-bar").inner_text()
        
        # 驗證單一進入點生效，背景樣式更新為 bg-theme-sunset
        app_cls = e2e_page.locator("#app-container").get_attribute("class") or ""
        assert "bg-theme-sunset" in app_cls, f"Expected bg-theme-sunset, got {app_cls}"

        # 關閉商店後，全螢幕頂部背景切換列自動顯現（因已擁有 >= 2 款背景）
        e2e_page.keyboard.press("Escape")
        assert e2e_page.locator("#garden-bg-selector-bar").is_visible(), "Selector bar must become visible after unlocking 2nd theme"
        assert e2e_page.locator('[data-switch-bg="morning"]').is_visible()
        assert e2e_page.locator('[data-switch-bg="sunset"]').is_visible()

        # 點擊頂部切換框切換回 morning
        e2e_page.click('[data-switch-bg="morning"]')
        app_cls_morning = e2e_page.locator("#app-container").get_attribute("class") or ""
        assert "bg-theme-morning" in app_cls_morning, f"Expected bg-theme-morning after switch, got {app_cls_morning}"

        e2e_page.click("#nav-btn-shop")
        assert e2e_page.locator('[data-shop-decor="dec_tea_table"]').is_visible(), "Expected common decor dec_tea_table in shop"
        assert e2e_page.locator('[data-shop-decor="dec_pond"]').is_visible(), "Expected flowerbed 5x5 decor dec_pond in shop"
        assert e2e_page.locator('[data-shop-decor="dec_lantern"]').count() == 0, "Forest decor dec_lantern must be filtered out on flowerbed shop"
        assert e2e_page.locator('[data-shop-decor="dec_tent"]').count() == 0, "Oasis decor dec_tent must be filtered out on flowerbed shop"
        assert e2e_page.locator('[data-shop-decor="dec_arch"]').count() == 0 and "6×6 解鎖" in e2e_page.locator("#modal-box").inner_text(), "6x6 decor dec_arch must appear locked on 5x5 shop"
        assert "美觀度" not in e2e_page.locator("#app-container").inner_text() and "美觀度" not in e2e_page.locator("#modal-box").inner_text(), "Beauty text must not appear in UI"
        e2e_page.click('[data-shop-decor="dec_pond"]')
        assert e2e_page.locator("#toast-bar").is_visible() and "能量不足" in e2e_page.locator("#toast-bar").inner_text()
        assert e2e_page.locator("#modal-overlay").is_visible()
        assert not e2e_page.locator("#placing-banner").is_visible()
        e2e_page.keyboard.press("Escape")

        # 驗證補寫 UI 流程：能量不足攔截 -> 能量足夠跳橘色補寫視窗 -> 完成補寫(-30能量) 無種子無獎勵
        e2e_page.evaluate("""() => {
          const raw = JSON.parse(localStorage.getItem('essay_garden_state_v4'));
          const u = raw.users[raw.currentUserId];
          const g = raw.gardens[u.activeGardenId];
          u.days = {};
          g.days = {};
          u.energy = 20;
          u.seeds = {};
          localStorage.setItem('essay_garden_state_v4', JSON.stringify(raw));
        }""")
        e2e_page.reload(wait_until="networkidle")
        skip_intro(e2e_page)
        e2e_page.click("#btn-write-composer")
        e2e_page.wait_for_selector("#btn-editor-makeup", state="visible", timeout=2000)
        e2e_page.click("#btn-editor-makeup")
        assert e2e_page.locator("#toast-bar").is_visible() and "能量不足" in e2e_page.locator("#toast-bar").inner_text()
        assert "撰寫今日隨筆" in e2e_page.locator("#modal-box").inner_text()

        e2e_page.evaluate("""() => {
          const raw = JSON.parse(localStorage.getItem('essay_garden_state_v4'));
          raw.users[raw.currentUserId].energy = 50;
          localStorage.setItem('essay_garden_state_v4', JSON.stringify(raw));
        }""")
        e2e_page.reload(wait_until="networkidle")
        skip_intro(e2e_page)
        e2e_page.click("#btn-write-composer")
        e2e_page.click("#btn-editor-makeup")
        assert "補寫昨日隨筆" in e2e_page.locator("#modal-box").inner_text()
        submit_btn = e2e_page.locator("#btn-submit-essay")
        assert submit_btn.inner_text().strip() == "完成補寫(-30能量)"
        assert "bg-[#df8a2b]" in (submit_btn.get_attribute("class") or "")
        e2e_page.fill("#essay-input", "實際補寫昨天的隨筆內容超過十個字驗證扣款")
        submit_btn.click()
        assert not e2e_page.locator("#modal-overlay").is_visible()
        post_mk = e2e_page.evaluate("""() => {
          const raw = JSON.parse(localStorage.getItem('essay_garden_state_v4'));
          const u = raw.users[raw.currentUserId];
          const g = raw.gardens[u.activeGardenId];
          return { energy: u.energy, seedKeys: Object.keys(u.seeds), essayCount: g.essays.length, topEssay: g.essays[0] };
        }""")
        assert post_mk["energy"] == 20, f"Expected energy 50 - 30 = 20, got {post_mk['energy']}"
        assert post_mk["seedKeys"] == [], f"Expected zero seeds from makeup, got {post_mk['seedKeys']}"
        assert post_mk["essayCount"] == 1 and post_mk["topEssay"]["reward"] is None, f"Unexpected makeup essay: {post_mk}"

        # 驗證島嶼前景分離 z-index（DOM painter's order）：oasis 9×9 (6 層) 與 8×8 (4 層) 皆正確交錯且零 404
        e2e_page.evaluate("""() => {
          const raw = JSON.parse(localStorage.getItem('essay_garden_state_v4'));
          const u = raw.users[raw.currentUserId];
          const g = raw.gardens[u.activeGardenId];
          const reg = g.regions[g.activeRegionId];
          reg.theme = 'oasis';
          reg.size = 9;
          reg.decor = {};
          reg.plants = {
            p_ov_back: { id: 'p_ov_back', speciesId: 'oa_e1', x: 5, y: 3, plantedBy: u.uid, plantedDay: '2026-11-01', plantedAt: 1, requiredDays: 3, finalStage: 'grown' },
            p_ov_front: { id: 'p_ov_front', speciesId: 'oa_c1', x: 5, y: 6, plantedBy: u.uid, plantedDay: '2026-11-01', plantedAt: 2, requiredDays: 1, finalStage: 'grown' }
          };
          localStorage.setItem('essay_garden_state_v4', JSON.stringify(raw));
        }""")
        e2e_page.reload(wait_until="networkidle")
        skip_intro(e2e_page)
        e2e_page.wait_for_selector('#home-island-svg [data-island-overlay="oasis_fountain.webp"]', timeout=3000)
        ov9_check = e2e_page.evaluate("""async () => {
          const imgs = [...document.querySelectorAll('#home-island-svg image')];
          const hrefs = imgs.map(el => el.getAttribute('href') || '');
          const ovImgs = imgs.filter(el => el.hasAttribute('data-island-overlay'));
          const okAll = await Promise.all(ovImgs.map(async el => {
            const res = await fetch(el.getAttribute('href'));
            await res.arrayBuffer();
            return res.ok;
          }));
          return {
            ovCount: ovImgs.length,
            okAll: okAll.every(Boolean),
            idxBack: hrefs.findIndex(h => h.includes('/oa_e1_')),
            idxFountain: hrefs.findIndex(h => h.includes('oasis_fountain.webp')),
            idxFront: hrefs.findIndex(h => h.includes('/oa_c1_'))
          };
        }""")
        assert ov9_check["ovCount"] == 6, f"Expected 6 overlays on oasis 9x9, got {ov9_check}"
        assert ov9_check["okAll"], f"Overlay HTTP check failed on oasis 9x9: {ov9_check}"
        assert 0 < ov9_check["idxBack"] < ov9_check["idxFountain"] < ov9_check["idxFront"], f"Invalid z-index DOM order on oasis 9x9: {ov9_check}"

        e2e_page.evaluate("""() => {
          const raw = JSON.parse(localStorage.getItem('essay_garden_state_v4'));
          const u = raw.users[raw.currentUserId];
          const g = raw.gardens[u.activeGardenId];
          g.regions[g.activeRegionId].size = 8;
          localStorage.setItem('essay_garden_state_v4', JSON.stringify(raw));
        }""")
        e2e_page.reload(wait_until="networkidle")
        skip_intro(e2e_page)
        e2e_page.wait_for_selector('#home-island-svg [data-island-overlay="oasis_fountain.webp"]', timeout=3000)
        ov8_check = e2e_page.evaluate("""async () => {
          const ovImgs = [...document.querySelectorAll('#home-island-svg [data-island-overlay]')];
          const okAll = await Promise.all(ovImgs.map(async el => {
            const res = await fetch(el.getAttribute('href'));
            await res.arrayBuffer();
            return res.ok;
          }));
          return { ovCount: ovImgs.length, okAll: okAll.every(Boolean) };
        }""")
        assert ov8_check["ovCount"] == 4 and ov8_check["okAll"], f"Expected 4 valid overlays on oasis 8x8, got {ov8_check}"

        # 驗證 P1/P2 UI 契約：他人的示範隨筆隱藏樣式列、桌面 1280px 滿版背景 + 置中舞台、375px 背包無水平溢位
        e2e_page.locator('#essay-carousel .essay-card[data-essay-id="essay_demo_welcome"] .essay-text-wrap').first.click()
        e2e_page.wait_for_selector("#modal-box", state="visible", timeout=2000)
        assert e2e_page.locator("#modal-box [data-pick-card]").count() == 0, "Guide/other essay read modal must hide card style picker"
        e2e_page.click("#modal-close")

        e2e_page.set_viewport_size({"width": 375, "height": 812})
        e2e_page.click("#btn-enter-fullscreen-garden")
        e2e_page.click("#nav-btn-bag")
        e2e_page.wait_for_selector("#modal-box", state="visible", timeout=2000)
        bag_overflow = e2e_page.evaluate("""() => {
          const box = document.getElementById('modal-box');
          return box.scrollWidth > box.clientWidth + 1;
        }""")
        assert not bag_overflow, "Bag modal must not overflow horizontally at 375px"
        e2e_page.click("#modal-close")

        e2e_page.set_viewport_size({"width": 1280, "height": 800})
        e2e_page.wait_for_timeout(100)
        desktop_metrics = e2e_page.evaluate("""() => {
          const app = document.getElementById('app-container').getBoundingClientRect();
          const sg = document.getElementById('screen-garden').getBoundingClientRect();
          return { appW: app.width, sgW: sg.width };
        }""")
        assert desktop_metrics["appW"] >= 1279 and desktop_metrics["sgW"] <= 460, f"Desktop full-bleed sky + centered column check failed: {desktop_metrics}"

        # 驗證桌面 1280px 解鎖 6 款背景溢位捲動時，scrollLeft=0 與最右側按鈕皆無負向溢出裁切
        e2e_page.evaluate("""() => {
          const raw = JSON.parse(localStorage.getItem('essay_garden_state_v4'));
          raw.users[raw.currentUserId].unlockedBgThemes = ['morning', 'rain', 'sunset', 'night', 'bubbles', 'snow'];
          localStorage.setItem('essay_garden_state_v4', JSON.stringify(raw));
        }""")
        e2e_page.reload(wait_until="domcontentloaded")
        skip_intro(e2e_page)
        e2e_page.wait_for_selector("#btn-enter-fullscreen-garden", state="visible", timeout=5000)
        e2e_page.click("#btn-enter-fullscreen-garden")
        e2e_page.wait_for_selector('[data-switch-bg="snow"]', state="attached", timeout=3000)
        clip_check = e2e_page.evaluate("""() => {
          const bar = document.getElementById('garden-bg-selector-bar');
          bar.scrollLeft = 0;
          const bRect = bar.getBoundingClientRect();
          const firstRect = bar.querySelector('[data-switch-bg="morning"]').getBoundingClientRect();
          bar.scrollLeft = bar.scrollWidth - bar.clientWidth;
          const lastRect = bar.querySelector('[data-switch-bg="snow"]').getBoundingClientRect();
          return {
            overflow: bar.scrollWidth > bar.clientWidth,
            clippedLeft: Math.max(0, bRect.left - firstRect.left),
            clippedRight: Math.max(0, lastRect.right - bRect.right)
          };
        }""")
        assert clip_check["overflow"] and clip_check["clippedLeft"] == 0 and clip_check["clippedRight"] == 0, f"Bg selector bar clipped on desktop scroll: {clip_check}"

        # 驗證開團後跳出團體迎新差異說明彈窗，且在 375px 下無水平溢位
        e2e_page.set_viewport_size({"width": 375, "height": 812})
        e2e_page.click("#nav-btn-group")
        e2e_page.wait_for_selector("#btn-create-group", state="visible", timeout=3000)
        e2e_page.click("#btn-create-group")
        e2e_page.wait_for_selector("#btn-group-welcome-enter", state="visible", timeout=3000)
        welcome_check = e2e_page.evaluate("""() => {
          const box = document.getElementById('modal-box');
          const txt = box.innerText;
          return {
            hasInvite: txt.includes('邀請碼：'),
            hasGrowthPts: txt.includes('成長點'),
            hasInfoBtn: Boolean(document.getElementById('btn-group-welcome-info')),
            overflow: box.scrollWidth > box.clientWidth + 1
          };
        }""")
        assert welcome_check["hasInvite"] and welcome_check["hasGrowthPts"] and welcome_check["hasInfoBtn"] and not welcome_check["overflow"], f"Group welcome modal check failed: {welcome_check}"
        e2e_page.click("#btn-group-welcome-info")
        e2e_page.wait_for_selector("#btn-leave-group", state="visible", timeout=2000)
        assert e2e_page.locator("#sel-leave-theme").count() == 0, "Theme picker should be hidden when same-month original island is resumable"
        assert "切回原個人島" in e2e_page.locator("#modal-box").inner_text(), "Expected resume personal island hint in group leave section"
        e2e_page.click("#btn-leave-group")
        e2e_page.wait_for_selector("#btn-leave-confirm", state="visible", timeout=2000)
        assert "切回原本的" in e2e_page.locator("#modal-box").inner_text()
        e2e_page.click("#btn-leave-confirm")
        e2e_page.wait_for_selector("#modal-overlay", state="hidden", timeout=3000)
        resumed_e2e = e2e_page.evaluate("""() => {
          const g = window.__store.currentGarden();
          const reg = g.regions[g.activeRegionId];
          return { type: g.type, theme: reg.theme, size: reg.size, status: reg.status };
        }""")
        assert resumed_e2e["type"] == "personal" and resumed_e2e["theme"] == "oasis" and resumed_e2e["size"] == 8 and resumed_e2e["status"] == "active", f"Expected resumed oasis 8x8 island, got: {resumed_e2e}"

        # 驗證遊戲進場過場整合：forest + night 顯示、慢網延遲重繪、點擊略過與手機/桌面版畫面截圖
        intro_page = browser.new_page(viewport={"width": 375, "height": 812}, has_touch=True, is_mobile=True)
        intro_page.on("pageerror", lambda err: e2e_errors.append(str(err)))
        intro_page.on("console", lambda msg: e2e_errors.append(msg.text) if msg.type == "error" else None)
        intro_page.on("requestfailed", lambda req: e2e_failed_reqs.append(f"{req.url} ({req.failure})") if req.failure != "net::ERR_ABORTED" else None)
        intro_page.on("response", lambda res: e2e_failed_reqs.append(f"{res.status} {res.url}") if res.status >= 400 else None)
        intro_page.add_init_script("""(() => {
          document.addEventListener('DOMContentLoaded', () => {
            const el = document.getElementById('intro-overlay');
            window.__preloadSnap = el ? {
              sky: el.dataset.sky || '',
              hasPreload: el.classList.contains('intro-preload'),
              bg: getComputedStyle(el).backgroundImage,
              introStarted: Boolean(window.__introScreen)
            } : null;
          });
          if (localStorage.getItem('__test_delay_island_webp') !== '1') return;
          const OrigImage = window.Image;
          window.Image = function(...args) {
            const img = new OrigImage(...args);
            const origOnloadDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'onload') || null;
            let userOnload = null;
            let srcVal = '';
            Object.defineProperty(img, 'onload', {
              configurable: true,
              get: () => userOnload,
              set: (fn) => { userOnload = fn; }
            });
            Object.defineProperty(img, 'src', {
              configurable: true,
              get: () => srcVal,
              set: (v) => {
                srcVal = String(v);
                if (srcVal.includes('forest_5x5.webp')) {
                  img.addEventListener('load', () => {
                    setTimeout(() => { if (typeof userOnload === 'function') userOnload(); }, 3200);
                  }, { once: true });
                }
                const srcDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
                srcDesc.set.call(img, v);
              }
            });
            return img;
          };
        })();""")

        intro_page.goto(f"{base_url}/index.html", wait_until="networkidle")
        intro_page.evaluate("""() => {
          const uObj = window.__store.currentUser();
          if (!uObj.unlockedBgThemes.includes('night')) uObj.unlockedBgThemes.push('night');
          window.__store.setBgTheme('night');
          const gObj = window.__store.currentGarden();
          gObj.regions[gObj.activeRegionId].theme = 'forest';
          gObj.regions[gObj.activeRegionId].size = 5;
          window.__store.saveState();
          localStorage.setItem('__test_delay_island_webp', '1');
        }""")
        assert intro_page.evaluate("() => localStorage.getItem('essay_garden_intro_sky_v1')") == "night", "setBgTheme must update essay_garden_intro_sky_v1"

        intro_page.reload(wait_until="domcontentloaded")
        preload_snap = intro_page.evaluate("() => window.__preloadSnap")
        assert preload_snap and preload_snap["hasPreload"] and not preload_snap["introStarted"], f"Expected preload snapshot before boot(): {preload_snap}"
        assert preload_snap["sky"] == "night" and "rgb(28, 41, 71)" in preload_snap["bg"], f"Expected night preload gradient before boot(), got: {preload_snap}"

        intro_page.wait_for_selector("#intro-overlay[data-island='forest']", timeout=3000)
        assert intro_page.evaluate("() => localStorage.getItem('essay_garden_intro_sky_v1')") == "night", "bgManager must persist essay_garden_intro_sky_v1"
        intro_meta = intro_page.evaluate("""() => ({
          island: document.getElementById('intro-overlay').dataset.island,
          sky: document.getElementById('intro-overlay').dataset.sky,
          label: document.getElementById('intro-issue-label').textContent.trim()
        })""")
        assert intro_meta["island"] == "forest" and intro_meta["sky"] == "night" and "迷霧森林" in intro_meta["label"], f"Unexpected intro meta: {intro_meta}"

        intro_page.wait_for_timeout(1500)
        mob_clouds = intro_page.evaluate("""() => [...document.querySelectorAll('#intro-overlay .intro-mist-cloud')].map(el => {
          const r = el.getBoundingClientRect();
          return { ratio: r.width / r.height, tier: el.dataset.tier };
        })""")
        assert len(mob_clouds) >= 10, f"Expected >= 10 clouds at 375x812, got {len(mob_clouds)}"
        assert all(abs(c["ratio"] - 1.5) < 0.02 for c in mob_clouds), f"Mobile clouds stretched: {mob_clouds}"
        intro_page.screenshot(path=r"C:\Users\wl020\.gemini\antigravity\brain\acad0bbe-0c13-477a-8601-74b5f99f62f8\verify_game_intro_mobile.png")

        intro_page.wait_for_timeout(1150)  # t ~ 2650ms (round 2 redraw started while 3.2s delay pending)
        intro_redraw = intro_page.evaluate("""() => ({
          st: window.__introScreen.getState(),
          wave3Opacity: getComputedStyle(document.querySelector('#intro-overlay [data-illo="forest"] .intro-t-wave-3')).opacity
        })""")
        assert intro_redraw["st"]["redrawCount"] == 1 and intro_redraw["st"]["phase"] == "drawing", f"Expected redrawCount=1 in drawing phase: {intro_redraw}"
        assert intro_redraw["wave3Opacity"] == "0", f"Expected wave3 reset to opacity 0 on redraw: {intro_redraw}"

        intro_page.wait_for_function("() => window.__introScreen.getState().phase === 'done'", timeout=7000)
        assert intro_page.locator("#intro-overlay").is_hidden()

        # 桌面版過場截圖與點擊略過驗證（同時驗證首次升級無 essay_garden_intro_sky_v1 時回退讀取 user_prefs）
        intro_page.evaluate("""() => {
          localStorage.removeItem('__test_delay_island_webp');
          localStorage.removeItem('essay_garden_intro_sky_v1');
        }""")
        intro_page.set_viewport_size({"width": 1280, "height": 800})
        intro_page.reload(wait_until="domcontentloaded")
        fallback_snap = intro_page.evaluate("() => window.__preloadSnap")
        assert fallback_snap and fallback_snap["hasPreload"] and not fallback_snap["introStarted"], f"Expected fallback preload snapshot before boot(): {fallback_snap}"
        assert fallback_snap["sky"] == "night" and "rgb(28, 41, 71)" in fallback_snap["bg"], f"Expected fallback night preload gradient, got: {fallback_snap}"
        intro_page.wait_for_selector("#intro-overlay[data-island='forest']", timeout=3000)
        intro_page.wait_for_timeout(1500)
        desk_clouds = intro_page.evaluate("""() => [...document.querySelectorAll('#intro-overlay .intro-mist-cloud')].map(el => {
          const r = el.getBoundingClientRect();
          return { ratio: r.width / r.height, tier: el.dataset.tier };
        })""")
        assert len(desk_clouds) >= 12, f"Expected >= 12 clouds at 1280x800, got {len(desk_clouds)}"
        assert all(abs(c["ratio"] - 1.5) < 0.02 for c in desk_clouds), f"Desktop clouds stretched: {desk_clouds}"
        intro_page.screenshot(path=r"C:\Users\wl020\.gemini\antigravity\brain\acad0bbe-0c13-477a-8601-74b5f99f62f8\verify_game_intro_desktop.png")
        intro_page.wait_for_function("() => window.__introScreen.getState().isReady === true", timeout=3000)
        intro_page.click("#intro-overlay")
        intro_page.wait_for_function("() => window.__introScreen.getState().phase === 'done'", timeout=3000)
        assert intro_page.locator("#intro-overlay").is_hidden()

        # 超長手機 (412x915 晴空+春櫻花圃) 實機比例截圖驗證
        intro_page.evaluate("""() => {
          window.__store.setBgTheme('morning');
          const gObj = window.__store.currentGarden();
          gObj.regions[gObj.activeRegionId].theme = 'flowerbed';
          window.__store.saveState();
        }""")
        intro_page.set_viewport_size({"width": 412, "height": 915})
        intro_page.reload(wait_until="domcontentloaded")
        intro_page.wait_for_selector("#intro-overlay[data-island='flowerbed']", timeout=3000)
        intro_page.wait_for_timeout(1500)
        tall_clouds = intro_page.evaluate("""() => [...document.querySelectorAll('#intro-overlay .intro-mist-cloud')].map(el => {
          const r = el.getBoundingClientRect();
          return { ratio: r.width / r.height, tier: el.dataset.tier };
        })""")
        assert len(tall_clouds) >= 10, f"Expected >= 10 clouds at 412x915, got {len(tall_clouds)}"
        assert all(abs(c["ratio"] - 1.5) < 0.02 for c in tall_clouds), f"Tall phone clouds stretched: {tall_clouds}"
        intro_page.screenshot(path=r"C:\Users\wl020\.gemini\antigravity\brain\acad0bbe-0c13-477a-8601-74b5f99f62f8\verify_game_intro_tall_phone.png")
        intro_page.close()

        assert not e2e_errors, f"Unexpected E2E console/page errors: {e2e_errors}"
        assert not e2e_failed_reqs, f"Failed network requests: {e2e_failed_reqs}"
        browser.close()

    print("[4/4] E2E_INTERACTION_REGRESSION_PASSED")
    print("ALL_ENGINE_AND_ARCHITECTURE_CONTRACTS_PASSED")
finally:
    httpd.shutdown()
    httpd.server_close()
