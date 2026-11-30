# 隨筆花園（Essay Garden / 交通美地）完整系統架構說明文件

> 本文件為人類開發者與 AI 接手本專案的權威架構導覽，涵蓋系統全貌、完整專案目錄結構、深模組接縫、資料契約、遊戲規則、素材 SSOT 擴充 SOP、自動化測試與發布流程。所有介面名稱、常數與路徑皆核實自現行原始碼。

---

## §1 專案定位、技術選型與文件導覽

### 1.1 產品定位

「隨筆花園（Essay Garden）」是一個結合 **每日隨筆寫作習慣養成** 與 **2.5D 等距浮空島嶼佈置** 的 Web App（亦具 PWA [manifest.json](file:///d:/Antigravity%20workspaces/交通美地/manifest.json)）：

- 玩家每日撰寫隨筆（有效字數達 `minWords: 10`）即可抽取種子並獲得能量、累積連勝倍率與里程碑限定植物。
- 種子種植在當月主題島嶼上，隨寫作天數自然成長（`Lv1`～`Lv5`／`perfect`），缺寫則枯萎（`withering`）或死亡（`dead`）。
- 支援**個人模式**（預設 `5×5` 起，可擴至 `9×9`）與**小圈子多人模式**（最多 5 人，`6×6` 起，共用每日 3 顆種子上限、各自每日寫作貢獻推進共用植物成長，並支援每月最後一天投票決定次月島嶼主題）。
- 支援能量解鎖庭園裝飾物與動態天候背景（`morning`、`sunset`、`night`、`rain`、`bubbles`、`snow` 等）。

### 1.2 技術選型與架構設計哲學

| 層級 | 技術選型 | 設計理由 |
| :--- | :--- | :--- |
| **前端執行架構** | Zero-build 原生 ES Modules (`<script type="module">`) + Tailwind Play CDN + 原生 SVG 舞台 | 零打包流程、修改即刷新生效；透過 `?v=ASSET_VER` 控制靜態模組與素材快取失效 |
| **狀態與規則分離** | 純函式引擎 [src/engine.js](file:///d:/Antigravity%20workspaces/交通美地/src/engine.js) + 雙軌 Store ([src/store.js](file:///d:/Antigravity%20workspaces/交通美地/src/store.js) / [src/cloud-store.js](file:///d:/Antigravity%20workspaces/交通美地/src/cloud-store.js)) | 規則純函式無 DOM 相依，可在瀏覽器、Node 與 GAS 後端保持 100% 同源一致 |
| **雲端通訊層** | [src/cloud-client.js](file:///d:/Antigravity%20workspaces/交通美地/src/cloud-client.js) 單一 `POST` + `Content-Type: text/plain;charset=utf-8` | 避開瀏覽器對 GAS Web App 的 CORS `OPTIONS` 預檢請求與跨網域 `iframe`／第三方 Cookie 阻擋問題 |
| **後端與資料庫** | Google Apps Script V8 ([gas/Code.gs](file:///d:/Antigravity%20workspaces/交通美地/gas/Code.gs)) + Google Sheets API v4 (`batchGet` / `batchUpdate` RAW 模式) | 免自建伺服器與付費 DB；透過 `LockService` 互斥鎖與矩陣式 `essays` 工作表解決併發競態與掃表瓶頸 |
| **靜態設定 SSOT** | [config/catalog.json](file:///d:/Antigravity%20workspaces/交通美地/config/catalog.json) + [config/game-config.json](file:///d:/Antigravity%20workspaces/交通美地/config/game-config.json) + [tools/sync_catalog.py](file:///d:/Antigravity%20workspaces/交通美地/tools/sync_catalog.py) | 靜態圖素與商品不入試算表（避免讀表延遲），並以單向腳本同步進 GAS |

### 1.3 專案文件分工導覽

| 文件 | 職責與何時查閱 |
| :--- | :--- |
| [docs/architecture.md](file:///d:/Antigravity%20workspaces/交通美地/docs/architecture.md)（本檔） | 專案唯一權威技術手冊：目錄結構、模組接縫、雲端資料庫 Schema、API 與錯誤碼、遊戲規則、素材擴充 SOP、驗收標準與部署流程 |
| [AGENTS.md](file:///d:/Antigravity%20workspaces/交通美地/AGENTS.md) | 開發團隊作業規範：任務完成後確認提交、`gas/Code.gs` 修改後提醒人工部署、`ASSET_VER` 推送前強制遞增 |

---

## §2 系統全貌、雙軌模式與資料流

### 2.1 系統架構與同步流向

```mermaid
flowchart TB
    subgraph Client["瀏覽器前端 (Zero-build ES Modules)"]
        HTML["index.html (DOM 骨架與圖層)"]
        APP["src/app.js (畫面渲染 / 2.5D SVG / 手勢)"]
        BGM["src/bg-manager.js (動態背景深模組)"]
        BGT["src/bg-themes.js (程式主題 + 宣告式編譯器)"]
        STORE["src/store.js 與 src/cloud-store.js (雙軌狀態 Adapter)"]
        CLIENT["src/cloud-client.js (POST text/plain + Session)"]
        ENG["src/engine.js (純函式規則核心)"]
        CFG["config/game-config.json 與 config/catalog.json (SSOT)"]
    end

    subgraph Tooling["本地開發與同步工具"]
        SYNC["tools/sync_catalog.py (--check / --bump-ver)"]
    end

    subgraph Cloud["Google Apps Script + Sheets"]
        GAS["gas/Code.gs (24 Actions / LockService / 同源規則)"]
        GS["Google Sheets (users / groups / gardens / essays)"]
    end

    HTML --> APP
    APP --> BGM --> BGT
    APP --> STORE
    STORE --> ENG
    STORE --> CLIENT
    CFG --> APP
    CFG --> STORE
    CFG -.->|"單向同步 (--check 稽核)"| SYNC -.-> GAS
    CLIENT <-->|"HTTPS POST JSON (text/plain)"| GAS
    GAS <-->|"Sheets API v4 batchGet / batchUpdate (RAW)"| GS
```

### 2.2 雙軌執行模式決策（`resolveRunMode`）

[src/app.js](file:///d:/Antigravity%20workspaces/交通美地/src/app.js#L3070-L3088) 在 `boot()` 時依以下優先序決定掛載本機 `GardenStore` 或雲端 `CloudGardenStore`：

1. **URL Query 顯式指定**：`?mode=local` 強制本機測試版（附時間推進、+200 能量、模擬圈友）；`?mode=cloud` 強制雲端版。
2. **既有本機測試狀態保護**：若 `localStorage` 中完全沒有雲端標記（`essay_garden_session_v1` 與 `essay_garden_cloud_cache_v1` 皆無），但存在 `essay_garden_state_v4`，維持 `local` 模式（確保本地自動化測試不會意外切走）。
3. **環境設定檔**：讀取 [config/cloud-config.json](file:///d:/Antigravity%20workspaces/交通美地/config/cloud-config.json)，若 `mode === 'cloud'` 且 `gasWebAppUrl` 非空，進入 `cloud` 模式（目前檔案預設為 `mode: "local"`）。
4. **預設回退**：`local`。

> [!NOTE]
> 使用者也可在設定彈窗透過「切換為雲端多人版 / 切換為管理者測試版」按鈕切換 URL `?mode=...`。

### 2.3 四大互動一致性模式

| 模式 | 適用場景 | 實作機制 |
| :--- | :--- | :--- |
| **1. 唯讀查詢全同步** | 首頁渲染、島嶼縮放、植物成長推算、相簿／圖鑑 | `GardenStore` 與 `CloudGardenStore` 提供完全一致的同步查詢介面，直接讀取記憶體狀態與 `src/engine.js` 計算，確保 SVG 渲染零非同步閃爍 |
| **2. Stale-While-Revalidate 秒開** | 雲端模式啟動首屏 | 建構 `CloudGardenStore` 時先讀取 `essay_garden_cloud_cache_v1` 立即渲染（`< 300ms`），同時背景執行 `store.initSession()` 拉取 `bootstrap`；若當下正在 `editor` / `read_essay` / `auth` 彈窗中，僅更新底層畫面而不強制關閉彈窗 |
| **3. Wait-for-Server 強一致 + 防連點** | `submitEssay`、`plantSeed`、`buyAndPlaceDecor`、`expandActiveRegion`、`makeUpYesterday` 等 | `src/app.js` 統一透過 `runLockedAction()` 上全域鎖 `pendingWriteLock` 並停用觸發按鈕，等待 GAS 回傳權威結果後再更新 `state` 與畫面 |
| **4. 0ms 樂觀更新與失敗回滾** | 隨筆心情反應 `setEssayReaction`、背景切換 `setBgTheme` | 先於本地記憶體與快取立即套用並重繪，再非同步送出 GAS 請求；若伺服器拒絕或網路失敗，自動恢復點擊前快照並顯示 Toast |

---

## §3 完整專案目錄結構與檔案職責地圖

### 3.1 專案目錄結構樹

```text
交通美地/
├── index.html                      # SPA 主入口（GitHub Pages 靜態入口）
├── manifest.json                   # PWA 應用程式設定
├── AGENTS.md                       # AI / 開發者標準流程規範（不進 Git）
├── .gitignore                      # Git 忽略規則（含 tmp/ 與 AGENTS.md）
│
├── src/                            # 前端核心 ES Modules 原始碼
│   ├── app.js                      # UI 控制器、2.5D 等距島嶼渲染引擎與手勢縮放
│   ├── engine.js                   # 零相依純函式核心規則引擎（與 GAS 同源）
│   ├── store.js                    # 本機模式狀態管理（GardenStore + createMemoryStorage）
│   ├── cloud-store.js              # 雲端模式狀態管理（CloudGardenStore）
│   ├── cloud-client.js             # 雲端傳輸深模組（POST text/plain、Session、逾時）
│   ├── bg-manager.js               # 動態天候背景深模組（圖層、CSS 注入、StageScope）
│   └── bg-themes.js                # 動態天候主題庫（6 款程式主題 + 宣告式編譯器）
│
├── config/                         # 靜態設定檔（SSOT）
│   ├── catalog.json                # 地貌主題、植物、裝飾物、天候背景唯一定義
│   ├── game-config.json            # 全域數值規則與 plantSizePresets 尺寸級距表
│   └── cloud-config.json           # 執行模式（local/cloud）、GAS URL 與試算表 ID
│
├── gas/                            # Google Apps Script 權威後端
│   ├── Code.gs                     # 24 Actions、LockService、Sheets API v4、每日備份
│   └── appsscript.json             # GAS V8 runtime、Sheets v4 進階服務與 Web App 權限
│
├── assets/                         # 線上實際使用之靜態美術資源（90% 有損 WebP＋無損 Alpha）
│   ├── card/                       # 7 款隨筆便條紙底圖（card1.webp～card7.webp）
│   ├── decor/                      # 庭園裝飾物 WebP（30 款）
│   ├── islands/                    # 各主題島嶼底圖（{theme}_{5..9}x{5..9}.webp）
│   │   └── overlays/               # 島嶼前景透明切片（木橋／鹿／耳廓狐／噴泉／駱駝／蘆葦，見 §4.5）
│   └── plants/                     # 植物 14 個實際階段資料夾（*.webp，見 §7.2）
│       ├── Lv1/ ～ Lv5/
│       ├── perfect/
│       ├── Lv1_wilt/ ～ Lv4_wilt/
│       └── Lv1_dead/ ～ Lv4_dead/
│
├── assets_png/                     # [Git 追蹤] 與 assets/ 完全鏡像之原始無損 PNG 備份（供後續修圖重壓）
│
├── docs/                           # 專案技術文件
│   └── architecture.md             # 完整系統架構、資料庫與驗收手冊（本檔）
│
├── tests/                          # 自動化驗收測試套件
│   ├── test_verification.py        # L0 靜態契約、Node 單測與 Playwright E2E 回歸測試
│   └── test_cloud_verification.py  # L1～L5 雲端驗收、L2 雙引擎對拍與併發壓測
│
├── tools/                          # 開發與維運輔助工具
│   ├── sync_catalog.py             # 設定檔單向同步至 gas/Code.gs 與 ASSET_VER 工具
│   └── shadow-tool.html            # 圖片橢圓陰影編輯輔助頁
│
└── tmp/                            # [Git 忽略] 未直接上線之原始素材與參考資料
    ├── decor-candidates/           # 新增裝飾物候選圖檔與去背原始檔
    ├── style-refs/                 # 早期島嶼與精靈圖風格參考（*.jpg）
    └── island-sketches/            # 花圃、森林、沙漠綠洲物理草圖 SVG
```

### 3.2 核心檔案職責對照表

| 路徑 | 角色 | 說明 |
| :--- | :--- | :--- |
| [index.html](file:///d:/Antigravity%20workspaces/交通美地/index.html) | SPA 宿主頁 | 定義 `#app-container`、前後景動態層、3 大主畫面（`#screen-home` / `#screen-garden` / `#screen-essays`）、反應托盤 `#reaction-tray` 與 `#modal-overlay`；載入 `./src/app.js?v=...` |
| [src/app.js](file:///d:/Antigravity%20workspaces/交通美地/src/app.js) | UI 控制器與 2.5D 渲染引擎 | `ASSET_VER` 定義處、Duotone SVG 圖示庫、隨筆輪播與動態行數截斷、長按反應托盤、2.5D 等距島嶼幾何與手勢縮放拖移、14 個彈窗渲染與啟動初始化 |
| [src/engine.js](file:///d:/Antigravity%20workspaces/交通美地/src/engine.js) | 核心純函式引擎 | 23 個純函式（換日、字數、抽種機率、連勝、植物惰性結算、美觀度、相鄰防重疊縮放、換月投票、優先提示條等），零外部相依 |
| [src/store.js](file:///d:/Antigravity%20workspaces/交通美地/src/store.js) | 本機測試狀態管理 | 實作 `GardenStore`、示範歡迎隨筆、管理者時間模擬，並匯出 `createMemoryStorage()` 供單元測試注入 |
| [src/cloud-store.js](file:///d:/Antigravity%20workspaces/交通美地/src/cloud-store.js) | 雲端狀態深模組 | 實作 `CloudGardenStore`：與 `GardenStore` 對齊之唯讀介面 + 非同步雲端寫入、秒開快取、月份隨筆按需載入與樂觀回滾 |
| [src/cloud-client.js](file:///d:/Antigravity%20workspaces/交通美地/src/cloud-client.js) | 雲端傳輸深模組 | 實作 `CloudClient`：單一 `POST text/plain`、25 秒逾時中止、`serverTimeMs` 校準、`AUTH_INVALID` 處理與 `ping()` 預熱 |
| [src/bg-manager.js](file:///d:/Antigravity%20workspaces/交通美地/src/bg-manager.js) | 動態天候與背景深模組 | 實作 `BgManager`、`DOMAdapter`、`VirtualAdapter`、`StageScope`、`scopeSvgIds`，管理圖層、CSS 單次注入、背景省電暫停與雙軌主題合併 |
| [src/bg-themes.js](file:///d:/Antigravity%20workspaces/交通美地/src/bg-themes.js) | 背景主題庫與宣告式編譯器 | 註冊 6 款程式主題（`BG_THEMES`）、提供雲朵／閃爍／飄落／上升共用原語，以及 `compileDeclarativeTheme()` |
| [config/catalog.json](file:///d:/Antigravity%20workspaces/交通美地/config/catalog.json) | **素材唯一事實來源 (SSOT)** | 定義 `themes`（含 `pageBg`）、`species`（含 `size`／選填 `file`）、`decor`（含 `theme`、`minSize`、`cost`、`size`／選填 `anchorY`、`offsetX`、`file`）、`bgThemes` 與 `islandOverlays`（島嶼前景分離圖層座標與深度表，純前端讀取不同步至 `gas/Code.gs`） |
| [config/game-config.json](file:///d:/Antigravity%20workspaces/交通美地/config/game-config.json) | 遊戲全域數值與尺寸級距 | 定義換日時間、字數下限、稀有度公式、保底、連勝倍率、擴地費用、美觀度權重與 `spriteScale.plantSizePresets` |
| [config/cloud-config.json](file:///d:/Antigravity%20workspaces/交通美地/config/cloud-config.json) | 雲端開關與端點設定 | 設定 `mode`（`"local"` \| `"cloud"`）、`gasWebAppUrl` 與 `spreadsheetId`（不含任何密鑰） |
| [gas/Code.gs](file:///d:/Antigravity%20workspaces/交通美地/gas/Code.gs) | 權威雲端後端 | 內含 `// <SYNC:...>` 同步區塊、同源核心規則、密碼雜湊與 Session 驗證、24 個 Action、Sheets API 批次讀寫與每日備份 |
| [gas/appsscript.json](file:///d:/Antigravity%20workspaces/交通美地/gas/appsscript.json) | GAS 專案清單 | 啟用 `Sheets v4` 進階服務、V8 runtime、Web App 權限（以部署者身分執行、允許匿名存取） |
| [tools/sync_catalog.py](file:///d:/Antigravity%20workspaces/交通美地/tools/sync_catalog.py) | 同步與版號管理工具 | 將 `config/game-config.json` / `config/catalog.json` 單向同步至 `gas/Code.gs`、`--check` 稽核一致性、`--bump-ver` 更新 6 檔 `ASSET_VER` |
| [tools/shadow-tool.html](file:///d:/Antigravity%20workspaces/交通美地/tools/shadow-tool.html) | 輔助調校工具 | 圖片橢圓陰影編輯器，供美術素材後製使用 |
| [tests/test_verification.py](file:///d:/Antigravity%20workspaces/交通美地/tests/test_verification.py) | L0 靜態契約與前端 E2E | 4 階段自動化驗收（契約／資源完整性、瀏覽器模組單測 + Node 無 DOM 單測、Playwright 圖素尺寸驗證、互動回歸） |
| [tests/test_cloud_verification.py](file:///d:/Antigravity%20workspaces/交通美地/tests/test_cloud_verification.py) | L1～L5 雲端驗收套件 | 支援 `--stage m1\|l2\|m2\|l3b\|m3\|all`，涵蓋試算表初始化、Node 雙引擎對拍 `TC-S05`、GAS 實彈 API、併發壓測與 Playwright 雙裝置 E2E |

> [!NOTE]
> `tmp/` 受 [.gitignore](file:///d:/Antigravity%20workspaces/交通美地/.gitignore) 忽略，專用於保存尚未上線的候補裝飾素材、風格參考圖與島嶼物理草圖；線上正式程式與自動化測試不會讀取 `tmp/` 內容。

---

## §4 核心深模組與接縫設計（Deep Modules & Seams）

本專案採用「小介面、深實作（Deep Module）」與明確 **Seam（接縫）** 設計，將平台相依性（DOM、Network、Storage、GAS 全域服務）隔絕於可替換的 Adapter 之後。

### 4.1 `src/engine.js` — 零相依規則引擎

匯出 23 個無副作用純函式，任何修改皆須與 [gas/Code.gs](file:///d:/Antigravity%20workspaces/交通美地/gas/Code.gs) 同步並通過 `tests/test_cloud_verification.py --stage l2` 對拍：

- **日期與時間**：`getGameDayKey(dateOrMs, timeZone, boundaryHour)`、`addDays(dayKey, delta)`、`isLastDayOfMonth(dayKey)`
- **寫作與抽種**：`countEssayWords(text)`、`getRarityProbabilities(wordCount, config)`、`rollSeed(wordCount, currentPity, theme, catalogSpecies, config, rng)`
- **連勝與成長計算**：`getStreakMultiplier`、`advanceStreakOnWrite`、`repairStreakOnMakeUp`、`calcRequiredDays`、`calcPlantLevel`
- **植物狀態與區域計算**：`evaluatePlantState`、`calculateBeauty`、`computeNeighborAdjustedScales`、`resolveGroupThemeVote`、`evaluateRegionState`
- **UI 與動作前置判定**：`canMakeUpYesterday`、`hasStreakBrokenYesterday`、`canRescuePlantByMakeUp`、`isCellOccupied`、`computePriorityBanner`、`selectCarouselEssays`、`orderEvaluatedRegions`

### 4.2 `src/store.js` & `src/cloud-store.js` — 雙軌狀態 Seam

兩者實作對等的對外介面，使 `src/app.js` 與 `src/bg-manager.js` 不需區分資料來源：

- **同步唯讀介面**：`subscribe`、`nowMs`、`currentUser`、`currentGarden`、`currentDayKey`、`getMemberDisplayName`、`getCurrentUserMultiplier`、`getDecorBeautyBonus`、`getGroupGrowthMultiplier`、`getEvaluatedRegion`、`checkMonthTransition`、`getCarouselEssays`、`canMakeUpYesterday`、`canRescuePlantByMakeUp`、`isCellOccupied`、`getOrderedRegionsList`、`getPriorityBanner`、`getPreferredCardStyle`、`getUnlockedBgThemes`、`getActiveBgTheme`。
- **狀態變更介面**（在 `src/app.js` 統一以 `await` 呼叫，同時相容同步與 `Promise`）：`submitEssay`、`updateEssayContent`、`setEssayCardStyle`、`setEssayReaction`、`makeUpYesterday`、`plantSeed`、`clearDeadPlant`、`buyAndPlaceDecor`、`removeDecor`、`moveGridItem`、`decomposeSeed`、`expandActiveRegion`、`setBgTheme`、`buyBgTheme`、`createGroupGarden`、`joinGroupByCode`、`leaveGroupGarden`、`castGroupThemeVote`、`startNewMonthRegion`、`updateDisplayName`。
- **瀏覽器儲存 Key 清單（6 個）**：
  1. `essay_garden_state_v4`：本機模式完整狀態（[src/store.js](file:///d:/Antigravity%20workspaces/交通美地/src/store.js#L99)）
  2. `essay_garden_cloud_cache_v1`：雲端模式秒開快取（[src/cloud-store.js](file:///d:/Antigravity%20workspaces/交通美地/src/cloud-store.js#L28)）
  3. `essay_garden_session_v1`：雲端永不過期 `sessionToken`（[src/cloud-client.js](file:///d:/Antigravity%20workspaces/交通美地/src/cloud-client.js#L3)）
  4. `essay_garden_card_style_v1`：最近偏好的便條紙樣式（跨模式共用）
  5. `essay_garden_demo_card_style_v1`：示範歡迎隨筆（`DEMO_ESSAY_ID = 'essay_demo_welcome'`）專屬便條紙樣式
  6. `essay_garden_demo_reactions_v1`：示範歡迎隨筆本機表情反應

> [!NOTE]
> `essay_demo_welcome` 僅於前端動態合成（非測試帳號 `u_test_*` 時顯示，日期為昨天），不寫入 Google Sheets。另在雲端模式，個人 `userDays` 不回傳 `seedsGiven`，由 [src/cloud-store.js](file:///d:/Antigravity%20workspaces/交通美地/src/cloud-store.js#L541-L558) 的 `_recomputePersonalSeedsGiven()` 依當日個人隨筆 `reward.type === 'seed'` 即時反推。

### 4.3 `src/cloud-client.js` — 傳輸與 Session 深模組

- 所有請求封裝為 `{ action, authToken, payload }` 並以 `POST` + `Content-Type: text/plain;charset=utf-8` 傳送（觸發簡單請求，0 次 `OPTIONS` 預檢）。
- 內建 `AbortController` + `Promise.race` 25 秒逾時（`TIMEOUT_ERROR`）；每次回應自動將 `parsed.serverTimeMs` 回報給 `onServerTime` 校正本機與伺服器時差。
- 當回應 `code === 'AUTH_INVALID'` 且 `action` 不是 `'auth'` 與 `'logout'` 時，自動清除 `essay_garden_session_v1` 並呼叫 `onAuthInvalid` 彈出登入視窗。
- 提供靜默 `ping()` 方法，供使用者點擊撰寫欄開啟編輯器時預熱 GAS 容器，失敗不拋錯。

### 4.4 `src/bg-manager.js` & `src/bg-themes.js` — 動態背景與圖層 Seam

#### 圖層疊放契約（Z-Index Stack）

| z-index | 元素／圖層 | 互動性與目的 |
| :--- | :--- | :--- |
| `0` | `#dynamic-bg-layer` | 後景天空粒子／光束（`pointer-events: none`、`contain: layout style paint`） |
| `10` | `#home-garden-card` / `#full-garden-viewport` / `#screen-essays` | 2.5D 島嶼本體與所有隨筆列表 |
| `20` | `#priority-banner`、月份切換箭頭 (`#home-prev-month` 等) | 頂部通知條與換月箭頭 |
| `25` | `#dynamic-fg-layer` | 前景動態層（近景雲朵、雨絲、雪花可自然掠過島嶼上方，`pointer-events: none`） |
| `30` | `#screen-home` 上半部撰寫欄與輪播、全螢幕頂部/底部導覽列、`#garden-bg-selector-bar` | 確保卡片與控制列永遠不被前景粒子遮擋 |
| `35` | `#home-floating-info`、`#full-floating-info` | 島嶼底部資訊膠囊（脫離小島上下文） |
| `40` | `#modal-overlay` | 通用互動彈窗遮罩 |
| `50` | `#toast-bar`、`#reaction-tray` | 頂部 Toast 與長按表情托盤（`fixed` 定位避免被卡片 `overflow: hidden` 裁切） |

#### 內部機制重點

- **平台接縫**：`BgManager` 預設使用 `DOMAdapter`，測試環境可注入零 DOM 的 `VirtualAdapter` 進行節點與計時器檢查。
- **生命週期回收 `StageScope`**：每次 `setTheme()` 會先呼叫前一個 `_scope.dispose()`，自動清除所有註冊的 `after()`、`every()`、`on()` 事件與 `onCleanup()`，杜絕記憶體與計時器洩漏。
- **省電暫停**：`DOMAdapter` 監聽 `visibilitychange`，分頁隱藏時於 `#app-container` 設定 `data-bg-paused="true"` 暫停所有動態層 CSS 動畫。
- **SVG ID 作用域隔離**：`scopeSvgIds()` 會重寫 `<svg>` 內部 `id="..."`、`url(#...)` 與 `href="#..."`，確保縮圖同時渲染於商店與頂部切換列時 `<defs>` ID 絕不碰撞。
- **雙軌合併順序契約**：`BgManager` 的 `_syncCatalogThemes()` 會優先保留 `this._baseThemes`（即 [src/bg-themes.js](file:///d:/Antigravity%20workspaces/交通美地/src/bg-themes.js) 的 `BG_THEMES`），僅為未註冊且具備 `sky` 或 `image` 的 `catalog.bgThemes` 條目呼叫 `compileDeclarativeTheme()`；在 `init()` 與 `bindStore()` 皆保證**先合併宣告式主題，再編譯注入 CSS（`injectStyles`）**。

### 4.5 `src/app.js` & `index.html` — UI 與 2.5D 島嶼渲染引擎

- **3 大主畫面**：`home`（撰寫欄 + 最多 `homeEssayLimit: 10` 則便條輪播，尾端左拉進全頁 + 首頁小島預覽）、`garden`（全螢幕互動島嶼、背景快速切換列、5 大導覽鈕）、`essays`（按月份與日期群組之所有隨筆水平列）。
- **14 個彈窗 (`ui.activeModal`)**：`auth`、`editor`（支援正常與 `makeup` 補寫模式）、`reward`、`read_essay`（閱讀／編輯）、`plant_detail`、`decor_detail`、`cell_picker`、`bag`、`shop`、`dex`、`album`、`group`、`theme_picker`、`settings`。
- **2.5D 等距島嶼幾何數學**：
  - `ISLAND_DIMS` 對應 `5×5` 至 `9×9` 實體裁切後的 SVG 座標寬高（`{5:420×410, 6:504×462, 7:588×524, 8:672×584, 9:756×645}`）。
  - `computeSvgViewportScale()`、`computeIslandViewBox()`、`clampIslandPanMetrics()` 為已 export 的無 DOM 純函式（內部搭配 `getIslandGeometry()`，於 `tests/test_verification.py` 直接在 Node 環境驗證邊界與 `-0` 正規化）。
  - 渲染排序：依畫家演算法 `(a.x + a.y) - (b.x + b.y) || (a.x - a.y) - (b.x - b.y)` 由後往前繪製，並依 `depth` 與格子 `x + y` 交錯插入 `catalog.islandOverlays["${theme}_${N}x${N}"]`（`preserveAspectRatio="none"`、`pointer-events: none`），使高前景物件正確遮擋後方植物且不阻擋格子點擊；同時透過 `computeNeighborAdjustedScales()` 防止相鄰大型植物重疊爆框（`maxAdjacentWidth = tileWidth * maxAdjacentTiles = 137.6`）。
  - 圖片原始比例採 `Image()` 非同步快取 `spriteSizeCache`，載入完成後透過 `requestAnimationFrame` 重繪精準尺寸。
- **卡片與反應互動**：`updateEssayCardLineClamps()` + `ResizeObserver` 依卡片容器高度與行高動態計算 `-webkit-line-clamp`；`initReactionTrayHandlers()` 實作短按愛心／長按 `320ms` 浮出 5 款表情托盤並支援手指左右滑選。

### 4.6 `gas/Code.gs` — 權威雲端後端

- **環境注入接縫 `ENV`**：封裝 `nowMs`、`rng`、`getUuid`、`sha256Bytes`、`LockService`、`SpreadsheetApp`、`Sheets`、`ContentService`、`DriveApp`，供 `tests/test_cloud_verification.py` 在 Node 環境以 `__setGasEnv()` 注入記憶體模擬器驗證全 24 個 Action。
- **安全與資料完整機制**：
  - 密碼採隨機鹽 + 400 次迭代 SHA-256（`s256$<salt>$<hex>`）並以常數時間比對。
  - `sessionHashes` 存 `SHA-256(sessionToken)` 陣列（永不過期、支援多裝置不互踢）；所有回傳 DTO 絕不包含 `passwordHash` 與 `sessionHashes`。
  - 寫入 Google Sheets 一律走 `valueInputOption: 'RAW'`（防止 `YYYY-MM-DD` 被轉為日期序號），且對 `=` / `+` / `-` / `@` / `\t` / `\r` 開頭字串防公式注入（見 §5.4）。
  - 單格 `essays` 寫入檢查長度上限 `49,000` 字元（`CELL_LIMIT_EXCEEDED`）。
  - `runDailyBackup()`：建立名為 `隨筆花園-自動備份` 的 Drive 資料夾備份，保留最近 14 天每日備份 + 每月 1 號永久快照。

#### 24 個 `ACTION_HANDLERS` 速查表

| Action | 需驗證 (`auth`) | 互斥鎖 (`lock`) | 用途 |
| :--- | :---: | :---: | :--- |
| `ping` | 否 | 否 | 健康檢查、GAS 預熱與回傳 `serverTimeMs` |
| `auth` | 否 | 是 | 帳號密碼驗證（不存在時自動建帳並建立首月個人島與 `essays` 欄） |
| `logout` | 是 | 是 | 僅移除目前裝置之 `tokenHash` |
| `bootstrap` | 是 | 否 | 載入使用者、當前團體、所有個人/團體花園、近期月份隨筆、自動換月開票與植物懶回寫 |
| `getEssaysByMonth` | 是 | 否 | 按 `YYYY-MM` 懶載入歷史月份隨筆（自動過濾他人私密文） |
| `updateDisplayName` | 是 | 是 | 更新顯示暱稱 |
| `submitEssay` | 是 | 是 | 提交今日隨筆（檢查字數、抽種／保底／溢字能量、連勝與里程碑發放） |
| `updateEssay` | 是 | 是 | 編輯本人既有隨筆內容、隱私與卡片樣式（不重算獎勵） |
| `setReaction` | 是 | 是 | 設定或取消隨筆表情反應（團體私密文禁止） |
| `makeUpYesterday` | 是 | 是 | 花 30 能量補寫昨日隨筆、修復連勝並搶救連缺 2 天內之植物 |
| `plantSeed` | 是 | 是 | 於 `active` 區域空格種下一般或限定種子 |
| `clearDeadPlant` | 是 | 是 | 花 5 能量清除已死亡植物 |
| `buyAndPlaceDecor` | 是 | 是 | 扣能量購買並擺放裝飾於 `active`/`archived` 空格 |
| `removeDecor` | 是 | 是 | 拆除本人擺放的裝飾（不退能量） |
| `moveGridItem` | 是 | 是 | 移動本人種植／擺放的物件至空格 |
| `decomposeSeed` | 是 | 是 | 手動分解背包種子換取能量 |
| `expandGarden` | 是 | 是 | 扣能量將當月 `active` 區域從 `5×5`/`6×6` 擴建至最高 `9×9` |
| `createGroup` | 是 | 是 | 封存個人 `active` 區，建立 `6×6` 團體花園與 6 碼邀請碼 |
| `joinGroup` | 是 | 是 | 透過邀請碼加入團體（上限 5 人，支援前成員回鍋清理 `formerMemberUids`） |
| `leaveGroup` | 是 | 是 | 凍結團體當前唯讀快照到個人相簿，開立新個人主題區；全員退團時團體轉 `archived` |
| `castThemeVote` | 是 | 是 | 團體於每月最後一天投下下個月主題票 |
| `startNewMonthGarden` | 是 | 是 | 個人花園跨月後選定主題開立新月 `active` 區域 |
| `buyBgTheme` | 是 | 是 | 扣能量購買並立即套用新天候背景 |
| `setBgTheme` | 是 | 是 | 切換已解鎖之天候背景 |

---

## §5 雲端資料庫 Schema、API 通訊與安全規格

本節整合 Google Sheets 資料庫結構、衍生統計與 GAS API 契約（專為 **1～100 人熟人／小圈子** 規模最佳化）。

### 5.1 Google Sheets 4 表完整 Schema 與容量安全

Google Sheets 硬限制為：單格上限 **50,000 字元**（本系統設安全上限 `49,000`）、單表 **18,278 欄**、整本試算表 **1,000 萬格**。依 100 位使用者連續 3 年寫作估算，總格數約 **16.7 萬格（僅占上限 1.67%）**。

#### 1. `users`（使用者主檔，22 欄，每人 1 列）

| 順序 | 欄位名稱 | 試算表格式 | 預設 / 說明 |
| :---: | :--- | :--- | :--- |
| 1～7 | `uid`, `username`, `password_hash`, `session_hashes_json`, `display_name`, `timezone`, `active_group_id` | 純文字 `@` | `username` 不分大小寫正規化；密碼 `s256$<salt>$<hex>` 與 `session_hashes_json` **絕不回傳前端** |
| 8～10 | `energy`, `pity`, `streak_count` | 數值 `0` | 建帳預設 `energy: 65`、`pity: 0`、`streak_count: 0` |
| 11 | `streak_last_day` | 純文字 `@` | `YYYY-MM-DD` |
| 12 | `streak_prev_count` | 數值 `0` | 斷簽前連勝天數（供 `repairStreakOnMakeUp` 修復） |
| 13～19 | `streak_prev_last_day`, `seeds_json`, `limited_seeds_json`, `milestones_json`, `dex_json`, `last_card_style`, `makeup_days_json` | 純文字 `@` | `dex_json` 存已解鎖 ID 陣列；`last_card_style` 預設 `"card1"` |
| 20～21 | `created_at`, `updated_at` | 數值 `0` | Unix 毫秒時間戳 |
| 22 | `bg_themes_json` | 純文字 `@` | 預設 `'{"unlocked":["morning"],"active":"morning"}'` |

#### 2. `groups`（小圈子主檔，13 欄，僅開團才建 1 列）

1. `group_id` (`@`, PK) ｜ 2. `name` (`@`) ｜ 3. `owner_uid` (`@`) ｜ 4. `status` (`@`, `'active' | 'archived'`) ｜ 5. `invite_code` (`@`, 6 碼大寫，全員退團封存後清空) ｜ 6. `member_uids_json` (`@`, 1～5 人) ｜ 7. `former_member_uids_json` (`@`, 保留前成員歷史貢獻) ｜ 8. `timezone` (`@`) ｜ 9. `theme_vote_month` (`@`, `YYYY-MM`) ｜ 10. `theme_votes_json` (`@`) ｜ 11. `makeup_days_json` (`@`) ｜ 12. `created_at` (`0`) ｜ 13. `updated_at` (`0`)

#### 3. `gardens`（每月島嶼區域與退團快照，12 欄）

1. `garden_id` (`@`, PK) ｜ 2. `owner_type` (`@`, `'personal' | 'group'`) ｜ 3. `owner_id` (`@`, `uid` 或 `group_id`) ｜ 4. `month` (`@`, `YYYY-MM`) ｜ 5. `theme` (`@`) ｜ 6. `status` (`@`, `'active' | 'archived' | 'snapshot'`) ｜ 7. `snapshot_name` (`@`) ｜ 8. `size` (`0`, 個人 5 / 團體 6，上限 9) ｜ 9. `expansions` (`0`, `0..4`) ｜ 10. `items_json` (`@`, `'{"plants":{},"decor":{}}'`) ｜ 11. `created_at` (`0`) ｜ 12. `updated_at` (`0`)

- `items_json.plants[pid]` 欄位：`{ id, speciesId, x, y, plantedBy, plantedDay, plantedAt, requiredDays, limited, finalStage, hadWilt, finalLevel, frozen }`（僅 `status === 'snapshot'` 時填入 `frozen: { stage, progress, level, hadWilt, isPerfect }`）。9×9 滿島 81 株含快照僅約 ~24KB，安全低於 50,000 字元上限。
- `items_json.decor[did]` 欄位：`{ id, itemId, x, y, placedBy, placedAt }`。

#### 4. `essays`（矩陣式工作表：`A 欄 day_key × 各使用者 uid 直欄`，全表純文字 `@`）

- 第 1 列 `A1 = "day_key"`，右側依序為各使用者 `uid`（新帳號於 `LockService` 鎖內動態追加最右欄）。
- 由於跨時區寫作可能使日期微幅非單調，後端一律讀取 `A2:A` 建立 `dayKey -> rowIndex` 映射，絕不以算術推算列號；日常操作絕不呼叫 `deleteRow()` 避免列號位移。
- 單格儲存該使用者該日隨筆 **JSON 陣列**（限 `<= 49,000` 字元），單篇物件：`{ id, gardenId, groupId, content, wordCount, private, cardStyle, reward, reactions, createdAt, updatedAt }`（個人寫作 `groupId: ""`）。

### 5.2 衍生統計彙算與懶回寫查詢視窗

- **無實體日統計表**：`userDays[dayKey]`（涵蓋該 `uid` 在個人與所有曾待過團體的隨筆）與 `groupDays[dayKey]`（涵蓋 `member_uids ∪ former_member_uids` 中 `e.groupId === group.group_id` 的隨筆，含 `private: true`）皆由 GAS 即時彙算。
- **隱私過濾順序**：GAS **必須先**用完整資料算完 `groupDays` 與獎勵／植物進度，**最後**才過濾掉他人 `private: true` 的隨筆再回傳前端。
- **植物懶回寫（Lazy Materialization）**：
  - `bootstrap` 掃描未定案植物（`finalStage === null`）時，若達 `grown` 立即寫回 `finalStage: 'grown', finalLevel: 5, hadWilt`；若連缺 **≥ 3 天**（`!canRescuePlantByMakeUp`，已過補寫昨天救活視窗）才寫回 `finalStage: 'dead', hadWilt: true, finalLevel`（連缺 2 天剛死亡當日絕不提前寫死）。
  - 因此計算植物與連勝由 `findMinEvalDayKey()` 決定尾端起始日：`min(今日 - 7 天, 最早未定案植物 plantedDay)` 至今日（`bootstrap` 另會併抓最近 2 個月隨筆供首頁與列表顯示）。

### 5.3 API 封裝、單一帳密入口與 14 個標準錯誤碼

- **統一請求**：`POST` + `Content-Type: text/plain;charset=utf-8`，Body 為 `{ action, authToken, payload }`。
- **統一回應**：成功 `{ ok: true, serverTimeMs, data }`；失敗 `{ ok: false, serverTimeMs, code, message }`。
- **單一帳密彈窗**：不設獨立註冊頁，帳號經 `trim().toLowerCase()` 比對（`2..24` 字元、禁空白；密碼 `4..128` 字元）：不存在則自動建帳並核發永不過期 `sessionToken`（存 `SHA-256` 進 `session_hashes_json`，支援多裝置同時登入）；已存在且密碼相符則登入；密碼錯誤回傳 `AUTH_INVALID`。
- **`memberDirectory` 契約**：`bootstrap` 與 `joinGroup` 回傳 `{ [uid]: displayName }`，須涵蓋現任團員、前成員與歷史植物／裝飾／隨筆出現的所有 `uid`。

| 錯誤碼 (`code`) | 觸發條件 | 錯誤碼 (`code`) | 觸發條件 |
| :--- | :--- | :--- | :--- |
| `AUTH_INVALID` | Token 無效或帳號密碼錯誤 | `FORBIDDEN` | 越權編輯／移動／拆除他人物件或對團體私密文反應 |
| `LOCK_TIMEOUT` | `LockService` 等待超時或 Sheets 配額忙碌 | `READ_ONLY_GARDEN` | 修改 `snapshot` 區域，或在 `archived` 種植／擴地 |
| `VALIDATION_ERROR` | 參數格式錯誤、字數 `< 10` 或無效枚舉值 | `GROUP_FULL` | 團體現任成員已達上限 5 人 |
| `INSUFFICIENT_ENERGY` | 能量不足以擴地、買裝飾、清枯枝或補寫 | `INVITE_NOT_FOUND` | 邀請碼不存在或該團體已封存 |
| `SEED_NOT_FOUND` | 找不到種子品種或背包數量不足 | `CELL_LIMIT_EXCEEDED` | 單人單日 `essays` 格序列化超過 49,000 字元 |
| `CELL_OCCUPIED` | 目標格子 `(x, y)` 已有植物或裝飾 | `NOT_FOUND` | 指定的花園、隨筆、植物、裝飾或背景不存在 |
| `OUT_OF_BOUNDS` | 座標超出 `0..size-1` 範圍 | `INTERNAL_ERROR` | 未預期系統或底層 JSON 格式錯誤（不外洩堆疊） |

### 5.4 併發鎖、Sheets 防呆與隱私隔離矩陣

- **併發控制**：所有寫入 Action 皆須取得 `LockService.getScriptLock().tryLock(10000)` 並在 `finally` 釋放，保護搶第 3 顆種子、佔同一格、跨月建團體島與同帳號併發建帳。
- **Sheets 防呆與效能**：禁止迴圈逐格讀寫；一律以 `Sheets.Spreadsheets.Values.batchGet` 批次撈取可見欄位，並全採 `valueInputOption: 'RAW'` + 欄位 `@` 純文字格式，防止日期變序號及 `= / + / - / @` 公式注入。

| 資料類別 | 本人 (`currentUid`) | 同團現任成員 | 非同團使用者 |
| :--- | :---: | :---: | :---: |
| `password_hash` / `session_hashes_json` | **禁止回傳** | **禁止回傳** | **禁止回傳** |
| `username` / `energy` / `seeds` / `pity` / `dex` | 可讀 | **禁止回傳** | **禁止回傳** |
| `display_name` / `streak` | 可讀 | 可讀（摘要） | 僅歷史合種快照顯示暱稱 |
| 自己寫的 `essays`（含 `private: true`） | 可讀寫 | 僅 `private: false` 可讀 | **禁止回傳** |
| 團體 `gardens` / `groups`（含投票、邀請碼） | 可讀 | 可讀 | **禁止回傳** |

### 5.5 自動備份與未來 SQL 遷移路線

- **每日備份**：於 GAS 設定每日凌晨 `03:30` 時間觸發器執行 `runDailyBackup()`，複製整本試算表至 Drive「`隨筆花園-自動備份`」資料夾，保留最近 14 份每日備份 + 每月 1 號永久快照。
- **未來遷移至 PostgreSQL / Cloudflare D1（> 100 人時）**：`users`、`groups`、`gardens` 表結構直接對應 SQL（`*_json` 轉 `JSONB`）；`essays` 僅需將各非空儲存格陣列展開為標準資料列並建立 `(author_uid, day_key)` 與 `(group_id, day_key)` 複合索引，前端僅替換 `cloud-client` / `cloud-store` 端點即可無痛遷移。

---

## §6 核心遊戲規則與領域不變量

### 6.1 時間、換日與字數規則

- **遊戲日分界**：每日凌晨 **04:00**（`dayBoundaryHour: 4`）換日；個人模式依 `users.timezone`，團體模式全團統一依 `groups.timezone`。雲端寫入一律使用伺服器時間 `ENV.nowMs()`，禁止前端傳入假時間。
- **字數計算 (`countEssayWords`)**：每個 CJK 字元算 1 字 + 連續英數單字（支援中間連字號／撇號）算 1 字；空白與標點不計。

### 6.2 獎勵、保底與連勝倍率

- **門檻**：`minWords = 10`，未滿 10 字不可送出。
- **機率公式**：`x = clamp(wordCount - 10, 0, 100)`，`d = 100 + 10x`：
  - `common = max(0, 80 - 880x / d)`、`rare = 17 + 400x / d`、`epic = 3 + 280x / d`、`legendary = 200x / d`。
- **10 顆保底 (`pityThreshold: 10`)**：連續 10 顆為 `common`/`rare` 後，第 11 顆必出 `epic` 或 `legendary`（依兩者比例分配；剛好 10 字時 `legendary = 0` 故必出 `epic`），抽中史詩以上 `pity` 歸零。
- **每日種子上限 (`dailySeedCap: 3`)**：個人花園與團體花園的每日 3 顆名額**各自獨立計算**；超出名額後改發 `floor(wordCount / 10)` 溢字能量。
- **種子袋上限 (`seedBagCap: 30`)**：一般種子滿 30 顆時，新抽中種子仍會寫入 `reward.type = 'seed'` 並解鎖圖鑑 `dex`，但自動分解為能量（`common: 2`, `rare: 5`, `epic: 10`, `legendary: 20`）。里程碑限定種子存於 `limitedSeeds`，不占 30 顆上限。
- **每日首篇基礎能量與里程碑**：每日第 1 篇寫作推進連勝 `streak`，發放 `round(10 * mult)` 基礎能量（連勝 1 天 `×1`、7 天 `×1.5`、30 天 `×2`），並依序檢查解鎖 `7 / 30 / 100 / 365` 天里程碑限定植物。

### 6.3 植物成長、枯萎與懶回寫狀態機

```mermaid
stateDiagram-v2
    [*] --> growing_Lv1: "種下當日 (progress=0, level=1)"
    growing_Lv1 --> growing_LvN: "隔日起有寫作貢獻 (+1/+writers)"
    growing_LvN --> grown_perfect: "progress >= requiredDays 且 hadWilt=false (render x1.34)"
    growing_LvN --> grown_Lv5: "progress >= requiredDays 且 hadWilt=true"
    growing_Lv1 --> withering: "缺寫 1 天 (miss=1, hadWilt=true)"
    growing_LvN --> withering: "缺寫 1 天 (miss=1, hadWilt=true)"
    withering --> growing_LvN: "當日寫作或補寫昨天 (miss 歸 0, 保留枯萎前等級)"
    withering --> dead_rescuable: "連缺第 2 天 (miss=2, 仍未懶回寫)"
    dead_rescuable --> growing_LvN: "當天花 30 能量 makeUpYesterday 救活"
    dead_rescuable --> dead_final: "連缺 >= 3 天 (GAS 懶回寫 finalStage='dead', finalLevel)"
    dead_final --> [*]: "花 5 能量 clearDeadPlant 移除"
```

- **多人成長需求天數**：`ceil(species.requiredDays * groupGrowthMultiplier[memberCount])`，倍率為 `{ 1: 1, 2: 1.5, 3: 2, 4: 2.5, 5: 3 }`。
- **等級公式**：`progress >= requiredDays` 時為 `5`；否則 `min(4, floor(4 * progress / requiredDays) + 1)`。

### 6.4 花園狀態權限與美觀度

- **單格互斥不變量**：同一座標 `(x, y)` 在 `plants` 與 `decor` 中至多只能有 1 個物件。
- **區域狀態權限**：
  - `active`：全部操作皆允許。
  - `archived`：不可種新植物與擴地；**仍允許**購買並擺放裝飾、移動／拆除裝飾、移動植物與清除枯枝。
  - `snapshot`（退團凍結快照）：**完全唯讀**（植物固定讀取 `plant.frozen`）。
- **美觀度 (`calculateBeauty`)**：每株已成熟植物 `+ rarityWeight[rarity] * 3`（`common:1, rare:2, epic:4, legendary:8`，限定種視同 `legendary`）、每株死株 `-2`、每個裝飾 `+ floor(cost / 10)`。

---

## §7 素材 SSOT 契約與擴充操作手冊（SOP）

所有靜態素材由 [config/catalog.json](file:///d:/Antigravity%20workspaces/交通美地/config/catalog.json) 統一管理，配合 [config/game-config.json](file:///d:/Antigravity%20workspaces/交通美地/config/game-config.json) 與 [tools/sync_catalog.py](file:///d:/Antigravity%20workspaces/交通美地/tools/sync_catalog.py) 自動同步至 [gas/Code.gs](file:///d:/Antigravity%20workspaces/交通美地/gas/Code.gs)。

### 7.1 總體同步流程

每次新增或修改 [config/catalog.json](file:///d:/Antigravity%20workspaces/交通美地/config/catalog.json)／[config/game-config.json](file:///d:/Antigravity%20workspaces/交通美地/config/game-config.json) 後，執行：

```powershell
$env:PYTHONIOENCODING="utf-8"
C:\Users\wl020\AppData\Local\Python\pythoncore-3.14-64\python.exe tools\sync_catalog.py
```

### 7.2 新增【植物】SOP

1. **準備 14 張 WebP**（預設檔名 `{id}_{name}.webp`，建議以原 PNG 採 90% 有損＋`alpha_quality=100` 無損 Alpha 轉出並需 `> 200 bytes`），放入 `assets/plants/` 下全部 **14 個資料夾**，並同步於 `assets_png/plants/` 對應路徑保留原始 PNG：
   - `Lv1`、`Lv2`、`Lv3`、`Lv4`、`Lv5`、`perfect`
   - `Lv1_wilt`、`Lv2_wilt`、`Lv3_wilt`、`Lv4_wilt`
   - `Lv1_dead`、`Lv2_dead`、`Lv3_dead`、`Lv4_dead`
   - *（若想使用不同檔名，可在 JSON 補 `"file": "custom.webp"`）*
2. 在 [config/catalog.json](file:///d:/Antigravity%20workspaces/交通美地/config/catalog.json) 的 `species` 陣列加入一筆物件：
   ```json
   {
     "id": "fb_c6",
     "name": "粉櫻草",
     "theme": "flowerbed",
     "rarity": "common",
     "requiredDays": 1,
     "size": "upright_flower"
   }
   ```
   - `theme`：`catalog.themes` 的鍵名之一、`"common"`（通用池）或 `"limited"`（需同時補 `"milestone"` 且該天數必須在 `config/game-config.json` `milestones` 中）。
   - `size`：可填 [config/game-config.json](file:///d:/Antigravity%20workspaces/交通美地/config/game-config.json) `spriteScale.plantSizePresets` 鍵名（`mini_ground`: `W150`、`shrub_bush`: `W200`、`upright_flower`: `H190`、`bonsai_sapling`: `H210`、`standard_tree`: `H230`、`giant_sacred`: `H240`），或直接填自訂尺寸規則如 `"H220"`／`"W170"`。
3. 執行 `tools\sync_catalog.py` 並跑 `tests\test_verification.py` 驗證。

### 7.3 新增【裝飾物】SOP

1. 將 1 張透明底 WebP（預設檔名 `{id}_{name}.webp`，由原 PNG 採 90% 有損＋`alpha_quality=100` 轉出，需 `> 200 bytes`）放入 `assets/decor/`，並同步於 `assets_png/decor/` 保留原 PNG（`tmp/decor-candidates/` 另存放尚未處理之候選圖）。
2. 在 [config/catalog.json](file:///d:/Antigravity%20workspaces/交通美地/config/catalog.json) 的 `decor` 陣列加入一筆物件：
   ```json
   {
     "id": "dec_gazebo",
     "name": "木造小涼亭",
     "theme": "flowerbed",
     "minSize": 8,
     "cost": 120,
     "size": "H260",
     "anchorY": 0.72
   }
   ```
   - `theme` 可為 `"common"` 或各島主題 ID、`minSize` 為解鎖島嶼邊長（`5..9`）；支援選填 `"anchorY"`、`"offsetX"` 與 `"file"` 覆寫檔名。
3. 執行 `tools\sync_catalog.py` 並跑 `tests\test_verification.py`。

### 7.4 新增【天候動態背景 (`bgThemes`)】SOP（雙軌）

- **軌道 A（純設定檔，推薦 80% 情境，免改 JS）**：直接在 [config/catalog.json](file:///d:/Antigravity%20workspaces/交通美地/config/catalog.json) 的 `bgThemes` 加入設定：
  ```json
  {
    "id": "sakura_breeze",
    "name": "落櫻微風",
    "cost": 80,
    "desc": "柔和粉霞天幕搭配隨風飄落的櫻花瓣。",
    "sky": "linear-gradient(180deg, #f9d5e5 0%, #fce8ef 55%, #fff7f9 100%)",
    "image": "./assets/bg/sakura_sky.webp",
    "thumb": "./assets/bg/sakura_thumb.webp",
    "effect": {
      "type": "fall",
      "sprite": "./assets/bg/petal.png",
      "count": 16,
      "sizeRange": [12, 22],
      "durRange": [9, 16],
      "swayPx": 18,
      "spin": true,
      "fgRatio": 0.33
    }
  }
  ```
  - `sky` 與 `image` 至少填一項；`thumb` 省略時自動以 `image`／`sky` 產生縮圖。
  - `effect` 選填，支援 4 種內建原語：`fall`（飄落）、`rise`（上升，支援 `risePx`）、`twinkle`（閃爍，支援 `colors` / `sprite` / `layer` / `count`）、`cloudDrift`（飄雲，支援 `cloudImage` 或 `preset: "morning" | "sunset"`）。
- **軌道 B（高度客製動畫劇本）**：在 `config/catalog.json` 加入 `{ id, name, cost, desc }`，並在 [src/bg-themes.js](file:///d:/Antigravity%20workspaces/交通美地/src/bg-themes.js) 的 `BG_THEMES` 新增同 `id` 鍵，實作 `{ sky, css?, thumbSvg, mount(scope), onScreenChange?(screen, scope) }`（`BG_THEMES` 永遠優先於宣告式設定）。
- 完成後執行 `tools\sync_catalog.py` 與 `tests\test_verification.py`。

### 7.5 新增【島嶼地貌主題 (`themes`)】SOP

1. 準備 5 張島嶼底圖 WebP（90% 有損＋`alpha_quality=100`，需 `> 2000 bytes`）放入 `assets/islands/`：`{id}_5x5.webp`、`{id}_6x6.webp`、`{id}_7x7.webp`、`{id}_8x8.webp`、`{id}_9x9.webp`，並同步於 `assets_png/islands/` 保留原 PNG。若特定尺寸有需要遮擋後方植物之大型前景物件，可額外準備透明切片放入 `assets/islands/overlays/`（原 PNG 存 `assets_png/islands/overlays/`）並在 `config/catalog.json` 的 `islandOverlays["{id}_{N}x{N}"]` 宣告 `{ file, rx, ry, rw, rh, depth }`。
2. 在 [config/catalog.json](file:///d:/Antigravity%20workspaces/交通美地/config/catalog.json) 的 `themes` 新增鍵（含 `id`、`name`、`desc`、`pageBg`），並於 `species` 中為該主題補齊 4 種稀有度（`common` / `rare` / `epic` / `legendary`）的至少各 1 株植物（可含 `common` 通用池，但須確保每個稀有度抽池非空）。
3. 執行 `tools\sync_catalog.py` 與 `tests\test_verification.py`（`src/app.js` 投票鈕、`src/store.js`、頁面底色與 `gas/Code.gs` 的 `VALID_THEMES` 均自動動態讀取，無須額外改程式）。

---

## §8 測試驗證、版本號與發布流程

### 8.1 7 層驗證分層與量化門檻

| 層級 | 範圍與驗證內容 | 執行方式 |
| :--- | :--- | :--- |
| **L0** | 靜態契約（SSOT 同步、素材完整）、瀏覽器模組單測、Node 無 DOM 幾何單測與本機 E2E | `tests/test_verification.py` |
| **L1** | Google Sheets 4 張表清單、欄位精確順序與純文字 `@` 格式白箱檢查 | `tests/test_cloud_verification.py --stage m1` |
| **L2** | GAS 核心規則與 `src/engine.js` 雙引擎輸出對拍 (`TC-S05`) 及 24 Actions 本地模擬 | `tests/test_cloud_verification.py --stage l2` |
| **L3 / L4** | GAS 實彈 24 Actions／14 Errors + `gsheet_io` 入庫核對、併發壓測與隱私滲透 | `tests/test_cloud_verification.py --stage m2` |
| **L5** | Playwright 雙裝置協作同步、秒開（`< 300ms`）、斷網韌性與行動端 WebKit 零 `OPTIONS` / 零 `iframe` | `tests/test_cloud_verification.py --stage m3` |
| **L6** | 純使用者視角黑箱探索驗收（透過 `browser` subagent，要求 `Blocker = 0`, `Major = 0`） | 人工／Agent 派發探索 |

**關鍵量化指標**：有快取時首屏渲染 **< 300 ms**；GAS 溫熱延遲 `ping < 1.0s`、`bootstrap / auth < 2.5s`、一般寫入 `< 2.0s`；全流程 **0 次 CORS `OPTIONS`**、**0 顆跨網域 `iframe`**。

### 8.2 常用指令速查（Windows PowerShell）

```powershell
$env:PYTHONIOENCODING="utf-8"
$PY = "C:\Users\wl020\AppData\Local\Python\pythoncore-3.14-64\python.exe"

# 1. 檢查前後端設定是否 100% 同步
& $PY tools\sync_catalog.py --check

# 2. 執行 L0 靜態契約、資源完整性、Node 單測與 Playwright 真實瀏覽器 E2E
& $PY tests\test_verification.py

# 3. 執行 L2 本地 Node 雙引擎對拍 (src/engine.js ≡ gas/Code.gs + 24 Actions 模擬，不連試算表)
& $PY tests\test_cloud_verification.py --stage l2

# 4. 執行 L3B 前端 cloud-client / cloud-store 契約模擬
& $PY tests\test_cloud_verification.py --stage l3b

# 5. 預覽 / 執行快取版本號遞增（更新全部 6 個 ASSET_VER 參照檔）
& $PY tools\sync_catalog.py --bump-ver auto --dry-run
& $PY tools\sync_catalog.py --bump-ver auto
```

### 8.3 雲端驗收測試隔離與時間控制規範

- [tests/test_cloud_verification.py](file:///d:/Antigravity%20workspaces/交通美地/tests/test_cloud_verification.py) 支援 `--stage m1 | l2 | m2 | l3b | m3 | all`（可搭 `--sheet-id` 與 `--gas-url`）。
- **正式資料安全鎖**：測試帳號／團體／花園固定使用前綴 `u_test_*`、`grp_test_*`、`g_test_*`、`snap_test_*`。凡涉及寫入試算表的階段，腳本會先掃描 `users` / `groups` / `gardens` / `essays`，若偵測到任何非測試資料立即中止拒絕寫入（上線後實彈回歸必須指向獨立測試副本），並在 `try / finally` 徹底清理測試列與測試欄。
- **無後門時間測試**：正式 `gas/Code.gs` **嚴禁**保留接受前端假時間的後門參數；L3 時間敏感案例（斷簽／補寫／換月）皆由測試腳本取得伺服器當下日期後，以 `gsheet_io` 白箱寫入測試帳號歷史日期再呼叫真實 GAS API 驗證。

### 8.4 GAS Web App 部署與上線發布流程（對齊 [AGENTS.md](file:///d:/Antigravity%20workspaces/交通美地/AGENTS.md)）

1. 若修改過設定檔，執行 `tools\sync_catalog.py` 同步至 `gas/Code.gs`。
2. 執行 `tools\sync_catalog.py --bump-ver auto` 同步更新 `index.html`、`src/app.js`、`src/bg-manager.js`、`src/cloud-store.js`、`src/store.js`、`tests/test_verification.py` 的 `ASSET_VER`（格式 `YYYYMMDDa`，同日遞增英文字母、跨日重設 `a`）。
3. 執行 `tests\test_verification.py` 與 `tests\test_cloud_verification.py --stage l2` 確認全數通過。
4. 若 [gas/Code.gs](file:///d:/Antigravity%20workspaces/交通美地/gas/Code.gs) 有任何變更，**人工更新並部署 Google Apps Script**（僅推送 GitHub 不會自動更新 GAS）：
   - 開啟試算表「擴充功能 → Apps Script」，貼入最新 `gas/Code.gs`（並確認 `appsscript.json` 啟用 `Google Sheets API v4`）。
   - 點選「部署 → 管理部署作業 → 編輯 → 建立新版本」（執行身分：**我**；誰可以存取：**任何人**），完成後確認 [config/cloud-config.json](file:///d:/Antigravity%20workspaces/交通美地/config/cloud-config.json) 的 `gasWebAppUrl` 一致。
5. 經使用者確認後執行 `git commit` 與 `git push`。

---

## §9 接手必讀地雷清單（Gotchas & Invariants）

1. **GAS 不會隨 Git 自動部署**：修改 [gas/Code.gs](file:///d:/Antigravity%20workspaces/交通美地/gas/Code.gs) 後必須人工到試算表的 Apps Script 貼上並部署新版 Web App，否則雲端與前端會不同步。
2. **規則雙端同源契約**：[src/engine.js](file:///d:/Antigravity%20workspaces/交通美地/src/engine.js) 與 [gas/Code.gs](file:///d:/Antigravity%20workspaces/交通美地/gas/Code.gs) 共用核心業務規則，任何公式改動必須兩邊同步，並以 `tests\test_cloud_verification.py --stage l2` 跑過 `TC-S05` 對拍。
3. **`ASSET_VER` 必須 6 檔全同步**：切勿只改 `src/app.js` 內的 `ASSET_VER`，否則 ES Module import query 不同會導致瀏覽器載入兩份模組實例或快取錯亂；務必使用 `tools\sync_catalog.py --bump-ver auto`。
4. **`BgManager` 主題合併與 CSS 注入順序**：宣告式背景依賴 `store.catalog.bgThemes`，必須先執行 `_syncCatalogThemes()` 再呼叫 `injectStyles()`，否則 `.bg-theme-<id>` 與動畫 `@keyframes` 會缺失。
5. **死亡植物圖素讀取 `Lv1_dead`～`Lv4_dead`**：死亡植物依死亡前等級顯示對應圖片，舊版不分級的 `assets/plants/dead/` 已於整理專案時移除，新增植物僅需準備 14 個階段圖檔。
6. **無 DOM 環境單測相容性**：[src/app.js](file:///d:/Antigravity%20workspaces/交通美地/src/app.js#L3356-L3358) 底部以 `typeof document !== 'undefined'` 保護 `boot()`，使 Node 可直接匯入測試幾何函式；新增頂層程式碼時不可假設 `window`／`document` 一定存在。
7. **反應托盤量測與 Tailwind CDN 時序**：[src/app.js](file:///d:/Antigravity%20workspaces/交通美地/src/app.js#L448-L468) 對反應按鈕選項設有顯式 inline `width/height`，因為 Tailwind Play CDN 的樣式注入為非同步，首次開啟同步量測 `offsetWidth` 若依賴 utility class 會讀到 `0`。
8. **勿觸碰正式試算表與混淆 `tmp/`**：跑雲端整合測試前務必確認目標試算表無真實使用者資料；`tmp/` 僅供保存未上線的原始素材與參考資料，受 `.gitignore` 忽略。
9. **WebP 線上素材與 `assets_png/` 原檔雙軌維護**：`assets/` 為線上實際讀取之 90% 有損 WebP（無損 Alpha），`assets_png/` 為完整鏡像的原始無損 PNG 備份。後續修圖或調整尺寸一律先改 `assets_png/` 對應 PNG 再重轉為 WebP 覆蓋 `assets/`，切勿對 `.webp` 多次反覆有損重壓。
