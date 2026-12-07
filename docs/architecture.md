# 隨筆花園（Essay Garden / 交通美地）完整系統架構說明文件

> 本文件為人類開發者與 AI 接手本專案的權威架構導覽，涵蓋系統全貌、完整專案目錄結構、深模組接縫、資料契約、遊戲規則、素材 SSOT 擴充 SOP、自動化測試與發布流程。所有介面名稱、常數與路徑皆核實自現行原始碼。

---

## §1 專案定位、技術選型與文件導覽

### 1.1 產品定位

「隨筆花園（Essay Garden）」是一個結合 **每日隨筆寫作習慣養成** 與 **2.5D 等距浮空島嶼佈置** 的 Web App（亦具 PWA [manifest.json](file:///d:/Antigravity%20workspaces/交通美地/manifest.json)）：

- 玩家每日撰寫隨筆（有效字數達 `minWords: 10`）即可抽取種子並獲得能量、累積連勝倍率與里程碑限定植物。
- 種子種植在當月主題島嶼上，隨寫作天數自然成長（`Lv1`～`Lv5`／`perfect`），缺寫則枯萎（`withering`）或死亡（`dead`）。
- 支援**個人模式**（預設 `5×5` 起，可擴至 `9×9`）與**小圈子多人模式**（最多 5 人，`6×6` 起，每日種子名額依人數 `1～3 人 3 顆／4 人 4 顆／5 人 5 顆`、團內達 2 人以上才開放建設、擴地依歷史最高人數計費、各自每日寫作貢獻推進共用植物成長，並支援**每月最後 3 天**投票決定次月島嶼主題）。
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
        APP["src/app.js (畫面控制器與彈窗)"]
        STAGE["src/island-stage.js (2.5D 島嶼渲染／幾何／縮放)"]
        TRAY["src/reaction-tray.js (反應托盤互動模組)"]
        BGM["src/bg-manager.js (動態背景深模組)"]
        BGT["src/bg-themes.js (程式主題 + 宣告式編譯器)"]
        INTRO["src/intro-screen.js (進場過場畫布與雲霧視差)"]
        STORE["src/store.js (GardenStateBase + GardenStore) / src/cloud-store.js"]
        CLIENT["src/cloud-client.js (POST text/plain + Session)"]
        ENG["src/engine.js (純函式規則核心)"]
        CFG["config/game-config.json 與 config/catalog.json (SSOT)"]
    end

    subgraph Tooling["本地開發與同步工具"]
        SYNC["tools/sync_catalog.py (--check / --bump-ver)"]
    end

    subgraph Cloud["Google Apps Script + Sheets"]
        GAS["gas/Code.gs (28 Actions / LockService / 同源規則)"]
        GS["Google Sheets (users / groups / gardens / essays)"]
    end

    HTML --> APP
    APP --> STAGE --> ENG
    APP --> TRAY
    APP --> BGM --> BGT
    APP --> INTRO
    APP --> STORE
    STORE --> ENG
    STORE --> CLIENT
    CFG --> APP
    CFG --> STAGE
    CFG --> STORE
    CFG -.->|"單向同步 (--check 稽核)"| SYNC -.-> GAS
    CLIENT <-->|"HTTPS POST JSON (text/plain)"| GAS
    GAS <-->|"Sheets API v4 batchGet / batchUpdate (RAW)"| GS
```

### 2.2 雙軌執行模式決策（`createGardenStore` / `resolveRunMode`）

[src/app.js](file:///d:/Antigravity%20workspaces/交通美地/src/app.js) 於 `boot()` 呼叫 [src/cloud-store.js](file:///d:/Antigravity%20workspaces/交通美地/src/cloud-store.js) 匯出的工廠接縫 `createGardenStore()`，由 `resolveRunMode()` 依以下優先序決定掛載本機 `GardenStore` 或雲端 `CloudGardenStore`：

1. **URL Query 顯式指定**：`?mode=local` 強制本機測試版（附時間推進、+200 能量、模擬圈友）；`?mode=cloud` 強制雲端版。
2. **既有本機測試狀態保護**：若 `localStorage` 中完全沒有雲端標記（`essay_garden_session_v1` 與 `essay_garden_cloud_cache_v1` 皆無），但存在 `essay_garden_state_v4`，維持 `local` 模式（確保本地自動化測試不會意外切走）。
3. **環境設定檔**：讀取 [config/cloud-config.json](file:///d:/Antigravity%20workspaces/交通美地/config/cloud-config.json)，若 `mode === 'cloud'` 且 `gasWebAppUrl` 非空，進入 `cloud` 模式（目前檔案預設為 `mode: "local"`）。
4. **預設回退**：`local`。

> [!NOTE]
> 使用者也可在設定彈窗透過「切換為雲端多人版 / 切換為管理者測試版」按鈕切換 URL `?mode=...`。

### 2.3 四大互動一致性模式

| 模式 | 適用場景 | 實作機制 |
| :--- | :--- | :--- |
| **1. 唯讀查詢全同步** | 首頁渲染、島嶼縮放、植物成長推算、相簿／圖鑑、套用背景切換 | `GardenStore` 與 `CloudGardenStore` 提供完全一致的同步查詢介面，直接讀取記憶體狀態、`USER_PREFS_STORAGE_KEY` 與 `src/engine.js` 計算，確保 SVG 渲染零非同步閃爍 |
| **2. Stale-While-Revalidate 秒開** | 雲端模式啟動首屏 | 建構 `CloudGardenStore` 時讀取未逾期（`30 天 TTL`）的 `essay_garden_cloud_cache_v1` 立即渲染（`< 300ms`），同時背景執行 `store.initSession()` 拉取 `bootstrap`；若當下正在 `editor` / `read_essay` / `auth` 彈窗中，僅更新底層畫面而不強制關閉彈窗 |
| **3. Wait-for-Server 強一致 + 防連點** | `submitEssay`、`plantSeed`、`buyAndPlaceDecor`、`expandActiveRegion`、`makeUpYesterday`、`storePlant`/`storeDecor`、`leaveGroup` 等 | `src/app.js` 統一透過 `runLockedAction()` 上全域鎖 `pendingWriteLock`（連點時顯示「雲端同步處理中，請稍候…」Toast）並停用觸發按鈕，且前端附帶 `clientMutationId` 與後端 10 分鐘冪等快取確保不重複寫入 |
| **4. 0ms 樂觀更新與失敗回滾** | 隨筆心情反應 `setEssayReaction`、物件左右轉向 `flipGridItem` | 先於本地記憶體與快取立即套用並重繪（轉向顯示「轉向中...」），再非同步送出 GAS 請求；若伺服器拒絕或網路失敗，自動恢復點擊前快照並顯示 Toast。至於**背景切換 `setBgTheme` 已改為純前端按 `uid` 本機儲存**，可 0ms 獨立切換且團體成員互不影響 |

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
│   ├── app.js                      # UI 控制器、頁面渲染、隨筆輪播與 16 個彈窗流程
│   ├── island-stage.js             # 2.5D 等距島嶼幾何、精靈渲染與指標縮放拖移深模組
│   ├── reaction-tray.js            # 隨筆表情托盤與長按手勢追蹤深模組
│   ├── intro-screen.js             # 進場過場動畫與雲霧視差深模組（無 DOM 狀態機＋SVG 適配器）
│   ├── engine.js                   # 零相依純函式核心規則引擎（與 GAS 同源）
│   ├── store.js                    # 共用基底 GardenStateBase + 本機 GardenStore + createMemoryStorage
│   ├── cloud-store.js              # 雲端 CloudGardenStore（繼承 GardenStateBase）+ createGardenStore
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
│   ├── Code.gs                     # 28 Actions、LockService、Sheets API v4、每日備份
│   └── appsscript.json             # GAS V8 runtime、Sheets v4 進階服務與 Web App 權限
│
├── assets/                         # 線上實際使用之靜態美術資源（90% 有損 WebP＋無損 Alpha）
│   ├── card/                       # 7 款隨筆便條紙底圖（card1.webp～card7.webp）
│   ├── decor/                      # 庭園裝飾物 WebP（30 款）
│   ├── icons/                      # 網站 Favicon（32/48px PNG、192px WebP）、PWA（192/512px WebP）、iOS 圖示（180px PNG）與 UI 葉筆
│   ├── islands/                    # 各主題島嶼底圖（{theme}_{5..9}x{5..9}.webp）
│   │   └── overlays/               # 島嶼前景透明切片（木橋／鹿／耳廓狐／噴泉／駱駝／蘆葦，見 §4.5）
│   └── plants/                     # 植物 14 個實際階段資料夾（*.webp，見 §7.2）
│       ├── Lv1/ ～ Lv5/
│       ├── perfect/
│       ├── Lv1_wilt/ ～ Lv4_wilt/
│       └── Lv1_dead/ ～ Lv4_dead/
│
├── assets_png/                     # [Git 追蹤] 與 assets/ 對應之原始無損 PNG 備份（含高解析圖示原檔供縮放重壓）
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
│   ├── png_to_webp.py              # PNG 轉 WebP／圖標縮放工具（內建尺寸規範、LANCZOS 與 --overwrite 保護）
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
| [src/app.js](file:///d:/Antigravity%20workspaces/交通美地/src/app.js) | UI 控制器 | `ASSET_VER` 定義處、Duotone SVG 圖示庫、隨筆輪播（含尾端左拉進全頁）與動態行數截斷、16 個彈窗渲染與啟動初始化（不直接依賴 `store.state`、`store.isCloud` 或 `cloud-client.js`） |
| [src/island-stage.js](file:///d:/Antigravity%20workspaces/交通美地/src/island-stage.js) | 2.5D 島嶼渲染深模組 | 封裝無 DOM 純幾何計算（`computeSvgViewportScale`、`computeIslandViewBox`、`clampIslandPanMetrics`、`computeHomeFitZoom`、`getDefaultFullZoom`）、畫家演算法排序、`catalog.islandOverlays` 前景交錯與雙指／滑鼠縮放拖移 |
| [src/reaction-tray.js](file:///d:/Antigravity%20workspaces/交通美地/src/reaction-tray.js) | 反應托盤深模組 | 實作 `createReactionTray`：管理隨筆心情按鈕渲染、短按愛心／長按 `320ms` 浮出托盤、離線量測尺寸計算與手指左右滑選 |
| [src/intro-screen.js](file:///d:/Antigravity%20workspaces/交通美地/src/intro-screen.js) | 進場過場深模組 | 實作無 DOM `computeIntroCloudLayout()`（1.5:1 動態雲霧佈局）、`createIntroCycle()` 狀態機與 `createIntroScreen()`（植物生長動畫、慢網重繪與雲霧視差撥開） |
| [src/engine.js](file:///d:/Antigravity%20workspaces/交通美地/src/engine.js) | 核心純函式引擎 | 含 `settleEssayWrite` 等無副作用純函式（換日、投票視窗、字數、抽種機率、溢字能量上限、連勝與補寫救援、植物惰性結算、相鄰防重疊縮放、禁區判斷與擴地自動收回、背包／種子隔離、換月投票、優先提示條等），零外部相依 |
| [src/store.js](file:///d:/Antigravity%20workspaces/交通美地/src/store.js) | 共用狀態基底與本機 Store | 定義共用 `GardenStateBase`、本機 `GardenStore`、示範歡迎隨筆、管理者時間模擬、統一前端偏好存取 (`USER_PREFS_STORAGE_KEY`) 與 `createMemoryStorage()` |
| [src/cloud-store.js](file:///d:/Antigravity%20workspaces/交通美地/src/cloud-store.js) | 雲端狀態深模組與工廠 | 實作 `CloudGardenStore extends GardenStateBase`（非同步雲端寫入、30 天 TTL 秒開快取、月份隨筆按需載入與樂觀回滾），並匯出 `resolveRunMode` 與 `createGardenStore` |
| [src/cloud-client.js](file:///d:/Antigravity%20workspaces/交通美地/src/cloud-client.js) | 雲端傳輸深模組 | 實作 `CloudClient`：單一 `POST text/plain`、25 秒逾時中止、`serverTimeMs` 校準、`AUTH_INVALID` 處理與 `ping()` 預熱 |
| [src/bg-manager.js](file:///d:/Antigravity%20workspaces/交通美地/src/bg-manager.js) | 動態天候與背景深模組 | 實作 `BgManager`、`DOMAdapter`、`VirtualAdapter`、`StageScope`、`scopeSvgIds`，管理圖層、CSS 單次注入、背景省電暫停與雙軌主題合併 |
| [src/bg-themes.js](file:///d:/Antigravity%20workspaces/交通美地/src/bg-themes.js) | 背景主題庫與宣告式編譯器 | 註冊 6 款程式主題（`BG_THEMES`）、提供雲朵／閃爍／飄落／上升共用原語，以及 `compileDeclarativeTheme()` |
| [config/catalog.json](file:///d:/Antigravity%20workspaces/交通美地/config/catalog.json) | **素材唯一事實來源 (SSOT)** | 定義 `themes`（3 島含 `pageBg`）、`species`（46 株含 `size`／選填 `file`）、`decor`（30 款含 `theme`、`minSize`、`cost`、`size`／選填 `anchorY`、`offsetX`、`file`）、`cardStyles`（7 款便條紙）、`reactions`（5 款心情）、`bgThemes`（6 款）與 `islandOverlays`（島嶼前景分離圖層座標與深度表） |
| [config/game-config.json](file:///d:/Antigravity%20workspaces/交通美地/config/game-config.json) | 遊戲全域數值與尺寸級距 | 定義換日時間、字數下限、稀有度公式、保底、連勝倍率、溢字能量上限 (`maxOverflowEnergyPerEssay`)、個人與團體分級擴地費用、`forbiddenCells` 禁區表、`spriteScale.plantSizePresets` 與 `spriteScale.islandDims` |
| [config/cloud-config.json](file:///d:/Antigravity%20workspaces/交通美地/config/cloud-config.json) | 雲端開關與端點設定 | 設定 `mode`（`"local"` \| `"cloud"`）、`gasWebAppUrl` 與 `spreadsheetId`（不含任何密鑰） |
| [gas/Code.gs](file:///d:/Antigravity%20workspaces/交通美地/gas/Code.gs) | 權威雲端後端 | 內含 `// <SYNC:...>` 同步區塊、同源核心規則、表頭名稱索引器（`buildHeaderIndex`）、批次寫回收集器、密碼雜湊與 Session LRU 驗證、28 個 Action 與每日備份 |
| [gas/appsscript.json](file:///d:/Antigravity%20workspaces/交通美地/gas/appsscript.json) | GAS 專案清單 | 啟用 `Sheets v4` 進階服務、V8 runtime、Web App 權限（以部署者身分執行、允許匿名存取） |
| [tools/sync_catalog.py](file:///d:/Antigravity%20workspaces/交通美地/tools/sync_catalog.py) | 同步與版號管理工具 | 將 `config/game-config.json`、`config/catalog.json` 與 `src/engine.js` 單向同步至 `gas/Code.gs`、`--check` 稽核一致性、`--bump-ver` 更新 7 檔 `ASSET_VER` |
| [tools/png_to_webp.py](file:///d:/Antigravity%20workspaces/交通美地/tools/png_to_webp.py) | 美術轉檔與縮放工具 | 基於 Pillow `LANCZOS` 與專案尺寸規範，將 `assets_png/` 原檔轉為 `assets/` WebP/PNG（支援 `--type`、`-w`/`-h` 範圍條件、`--sync` 一對多與 `--overwrite` 防誤蓋） |
| [tools/shadow-tool.html](file:///d:/Antigravity%20workspaces/交通美地/tools/shadow-tool.html) | 輔助調校工具 | 圖片橢圓陰影編輯器，供美術素材後製使用 |
| [tests/test_verification.py](file:///d:/Antigravity%20workspaces/交通美地/tests/test_verification.py) | L0 靜態契約與前端 E2E | 4 階段自動化驗收（契約／資源完整性、瀏覽器模組單測 + Node 無 DOM 單測、Playwright 圖素尺寸驗證、互動回歸） |
| [tests/test_cloud_verification.py](file:///d:/Antigravity%20workspaces/交通美地/tests/test_cloud_verification.py) | L1～L5 雲端驗收套件 | 支援 `--stage m1\|l2\|m2\|l3b\|m3\|all`，涵蓋試算表初始化、Node 雙引擎對拍 `TC-S05`、GAS 實彈 API、併發壓測與 Playwright 雙裝置 E2E |

> [!NOTE]
> `tmp/` 受 [.gitignore](file:///d:/Antigravity%20workspaces/交通美地/.gitignore) 忽略，專用於保存尚未上線的候補裝飾素材、風格參考圖與島嶼物理草圖；線上正式程式與自動化測試不會讀取 `tmp/` 內容。

---

## §4 核心深模組與接縫設計（Deep Modules & Seams）

本專案採用「小介面、深實作（Deep Module）」與明確 **Seam（接縫）** 設計，將平台相依性（DOM、Network、Storage、GAS 全域服務）隔絕於可替換的 Adapter 之後。

### 4.1 `src/engine.js` — 零相依規則引擎（單向同步至 GAS）

匯出無副作用純函式，由 `tools/sync_catalog.py` 自動單向同步至 [gas/Code.gs](file:///d:/Antigravity%20workspaces/交通美地/gas/Code.gs) 的 `// <SYNC:ENGINE:...>` 區塊並通過 `--check` 與 `TC-S05` 驗證：

- **日期與投票視窗**：`getGameDayKey(dateOrMs, timeZone, boundaryHour)`、`addDays(dayKey, delta)`、`isLastDayOfMonth(dayKey)`、`isThemeVoteWindowOpen(dayKey)`（每月最後 3 天）
- **寫作與抽種**：`countEssayWords(text)`、`getRarityProbabilities(wordCount, config)`、`rollSeed(wordCount, currentPity, theme, catalogSpecies, config, rng)`、`calcOverflowEnergy(wordCount, config)`
- **連勝、成長與補寫影響**：`getStreakMultiplier`、`advanceStreakOnWrite`、`repairStreakOnMakeUp`、`calcRequiredDays`、`calcPlantLevel`、`countMakeUpRescueImpact`
- **植物狀態、相鄰防重疊與區域計算**：`evaluatePlantState`、`getDecorAvailability`、`computeNeighborAdjustedScales`、`resolveGroupThemeVote`、`evaluateRegionState`
- **背包、種子隔離與團體規則**：`normalizeBackpack`、`canStorePlant`、`canPlaceStoredPlant`、`canStoreDecor`、`isGroupSoloRestricted`、`getExpansionCost`、`getActiveSeedBag`、`getUserGroupSeedsUsedToday`、`canCreateGroupToday`、`getDailySeedCap`、`listGroupBackpackPlants`、`purgeGroupBackpackPlants`
- **禁區自動收回與 UI 前置判定**：`isCellOccupied`、`isCellForbidden`、`previewForbiddenExpansionRecall`、`findNearestFreeCell`、`applyForbiddenExpansionRecall`、`canMakeUpYesterday`、`hasStreakBrokenYesterday`、`canRescuePlantByMakeUp`、`computePriorityBanner`、`selectCarouselEssays`、`orderEvaluatedRegions`、`findResumablePersonalRegion`

### 4.2 `src/store.js` & `src/cloud-store.js` — 雙軌狀態 Seam（`GardenStateBase`）

兩者共同繼承 [src/store.js](file:///d:/Antigravity%20workspaces/交通美地/src/store.js) 的 `GardenStateBase` 並實作對等的對外介面，經由 `createGardenStore()` 建立實例，使 `src/app.js` 與 `src/bg-manager.js` 不需區分資料來源或直接讀取內部狀態結構：

- **能力與連線接縫**：`getCapabilities()`（宣告 `{ isCloud, hasAccountAuth, supportsLocalDebug, supportsMonthJump }`）、`isAuthenticated()`、`hasMoreEssayHistory()`、`isEssayMonthLoaded()`、`ensureEssayMonthLoaded()`、`initSession()`、`ping()`。
- **同步唯讀介面（繼承自 `GardenStateBase`）**：`subscribe`、`nowMs`、`getCurrentUserId`、`currentUser`、`currentGarden`、`getGarden`、`getRegion`、`getGridItem`、`getSpecies`、`getDecorItem`、`currentDayKey`、`getTodaySeedQuota`、`getTodayWriters`、`getYesterdayRescueNames`、`getMemberDisplayName`、`getCurrentUserMultiplier`、`getGroupGrowthMultiplier`、`getPeakMemberCount`、`isGroupSoloRestricted`、`getActiveSeedBag`、`getExpansionCost`、`getEvaluatedRegion`、`checkMonthTransition`、`getCarouselEssays`、`canMakeUpYesterday`、`canRescuePlantByMakeUp`、`isCellOccupied`、`isCellForbidden`、`getOrderedRegionsList`、`getResumablePersonalRegion`、`getPriorityBanner`、`getPreferredCardStyle`、`getUnlockedBgThemes`、`getActiveBgTheme`。
- **狀態變更介面**（在 `src/app.js` 統一以 `await` 呼叫，同時相容同步與 `Promise`）：`submitEssay`、`updateEssayContent`、`setEssayReaction`、`makeUpYesterday`、`plantSeed`、`clearDeadPlant`、`storePlant`、`placeStoredPlant`、`buyAndPlaceDecor`、`removeDecor`、`storeDecor`、`placeStoredDecor`、`moveGridItem`、`flipGridItem`、`decomposeSeed`、`expandActiveRegion`（直接回傳 `{ region, size, expansions, recallSummary }`）、`setBgTheme`（純前端同步偏好寫入）、`setPreferredCardStyle`（純前端按 `uid` 記憶便條紙樣式）、`buyBgTheme`、`createGroupGarden`、`joinGroupByCode`、`leaveGroupGarden`、`castGroupThemeVote`、`startNewMonthRegion`、`updateDisplayName`。
- **瀏覽器儲存 Key 清單（6 個統一 Key，皆封裝於 Store / Client / BgManager / Preload 層）**：
  1. `essay_garden_state_v4` (`LOCAL_STATE_STORAGE_KEY`)：本機模式完整狀態（[src/store.js](file:///d:/Antigravity%20workspaces/交通美地/src/store.js#L150)）
  2. `essay_garden_cloud_cache_v1` (`CLOUD_STATE_STORAGE_KEY`)：雲端模式秒開快取（具 **30 天過期 TTL `CLOUD_CACHE_TTL_MS`**，`AUTH_INVALID` 與登出自動清空；[src/cloud-store.js](file:///d:/Antigravity%20workspaces/交通美地/src/cloud-store.js#L29-L30)）
  3. `essay_garden_session_v1` (`SESSION_STORAGE_KEY`)：雲端永不過期 `sessionToken`（[src/cloud-client.js](file:///d:/Antigravity%20workspaces/交通美地/src/cloud-client.js#L3)）
  4. `essay_garden_user_prefs_v1` (`USER_PREFS_STORAGE_KEY`)：**按 `uid` 隔離**的前端顯示偏好（`{ [uid]: { activeBgTheme, cardStyle, updatedAt } }`），具 **180 天 `PREF_TTL_MS` 過期自動清理**，避免同一裝置多帳號切換互蓋（[src/store.js](file:///d:/Antigravity%20workspaces/交通美地/src/store.js#L40)）。
  5. `essay_garden_demo_reactions_v1` (`DEMO_REACTIONS_KEY`)：示範歡迎隨筆的獨立反應記錄（[src/store.js](file:///d:/Antigravity%20workspaces/交通美地/src/store.js#L41)），於 `resetAllData()` 重置本機資料時清除。
  6. `essay_garden_intro_sky_v1`：目前啟用天候 ID 速查快取（由 [src/bg-manager.js](file:///d:/Antigravity%20workspaces/交通美地/src/bg-manager.js#L124) 同步寫入），供 [index.html](file:///d:/Antigravity%20workspaces/交通美地/index.html#L819) `#intro-overlay` 同步預載背景漸層、消除首繪閃屏。

> [!NOTE]
> `essay_demo_welcome` 僅於前端動態合成（非測試帳號 `u_test_*` 時顯示，日期為昨天），不寫入 Google Sheets。個人當日種子已領數量統一由 `GardenStateBase.getTodaySeedQuota()` 依當日個人隨筆 `reward.type === 'seed'` 即時計算。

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
| `35` | `#home-floating-info` | 首頁島嶼底部資訊膠囊（脫離小島上下文） |
| `40` | `#modal-overlay` | 通用互動彈窗遮罩 |
| `50` | `#toast-bar`、`#reaction-tray` | 頂部 Toast 與長按表情托盤（`fixed` 定位避免被卡片 `overflow: hidden` 裁切） |
| `60` | `#intro-overlay` | 進場過場畫布容器（`.intro-preload` 首繪防閃屏、植物生長動畫與雲霧視差撥開） |

#### 內部機制重點

- **平台接縫**：`BgManager` 預設使用 `DOMAdapter`，測試環境可注入零 DOM 的 `VirtualAdapter` 進行節點與計時器檢查。
- **生命週期回收 `StageScope`**：每次 `setTheme()` 會先呼叫前一個 `_scope.dispose()`，自動清除所有註冊的 `after()`、`every()`、`on()` 事件與 `onCleanup()`，杜絕記憶體與計時器洩漏。
- **省電暫停**：`DOMAdapter` 監聽 `visibilitychange`，分頁隱藏時於 `#app-container` 設定 `data-bg-paused="true"` 暫停所有動態層 CSS 動畫。
- **SVG ID 作用域隔離**：`scopeSvgIds()` 會重寫 `<svg>` 內部 `id="..."`、`url(#...)` 與 `href="#..."`，確保縮圖同時渲染於商店與頂部切換列時 `<defs>` ID 絕不碰撞。
- **雙軌合併順序契約**：`BgManager` 的 `_syncCatalogThemes()` 會優先保留 `this._baseThemes`（即 [src/bg-themes.js](file:///d:/Antigravity%20workspaces/交通美地/src/bg-themes.js) 的 `BG_THEMES`），僅為未註冊且具備 `sky` 或 `image` 的 `catalog.bgThemes` 條目呼叫 `compileDeclarativeTheme()`；在 `init()` 與 `bindStore()` 皆保證**先合併宣告式主題，再編譯注入 CSS（`injectStyles`）**。

### 4.5 `src/app.js`、`src/island-stage.js`、`src/reaction-tray.js`、`src/intro-screen.js` & `index.html` — UI 與 2.5D 島嶼渲染引擎

- **桌面滿版天空與響應式 RWD**：[index.html](file:///d:/Antigravity%20workspaces/交通美地/index.html) 將 `#app-container` 與前後景動態層延伸為 `100vw × 100vh` 滿版（`morning` 雲朵以 `calc(100vw + 120px)` 橫跨寬螢幕），`#priority-banner` 與三大畫面 `#screen-home` / `#screen-garden` / `#screen-essays` 保持 `w-full max-w-md mx-auto` 置中對齊；`<head>` 補上關鍵 `.hidden` 防 FOUC 規則、`#toast-bar` 隱藏時清空文字、375px 背包／撰寫膠囊／設定頁防斷行溢位與固定兩行相簿卡片。
- **全螢幕背景切換列 (`renderGardenBgSelectorBar`)**：外層 `#garden-bg-selector-bar` 為純水平捲動容器（`w-full py-2 overflow-x-auto`，含防選中環垂直裁切留白、桌面滑鼠滾輪轉水平捲動與重繪位置保留），內層採 `flex items-center justify-center gap-2 px-3 w-max min-w-full`——未溢位時置中、多背景溢位時對齊 `scrollLeft = 0`，避免 Flexbox `justify-center` 負向溢出導致最左側項目（「晴空白雲」）無法捲見。
- **3 大主畫面與和紙膠帶底部選單**：
  - `home`：撰寫欄 + 最多 `homeEssayLimit: 10` 則便條輪播（尾端配置三層波浪疊紙卡片，左拉超過 `TAIL_PULL_THRESHOLD_PX: 52` 觸發進所有隨筆頁）+ 首頁小島預覽與膠囊（整合「佈置」按鈕）。
  - `garden`：頂部 `#garden-header-title` 整合月份與個人／團體花園名稱、全螢幕互動島嶼、背景快速切換列、底部「和紙膠帶手帳便條導覽列（`#garden-bottom-nav`）」（整合區域經營狀態徽章、格數／植物統計與 5 大功能純繪畫導覽鈕，並依 6 種天候主題動態切換配色）。
  - `essays`：按月份與日期群組之所有隨筆水平列，並依 `hasOlderMonths` 精確控制歷史月份載入。
- **彈窗與載入體驗 (`ui.activeModal`)**：共 **16 個**彈窗：`auth`、`editor`（`normal` 與 `makeup` 補寫模式、SVG 即時渲染 7 款便條縮圖）、`reward`、`read_essay`（他人與示範隨筆隱藏款式列）、`plant_detail`、`decor_detail`（非當月島嶼提示不可收回）、`confirm_archived_decor`（擺放裝飾至非當月島嶼二次確認）、`cell_picker`、`bag`、`shop`（含禁區擴地二次確認與 10 字內詩意天候描述）、`dex`（`.img-skeleton` 載入完成自動卸除）、`album`、`group`（救活救援者顯示、退團銷毀確認彈窗）、`group_welcome`（創團／入團歡迎引導彈窗）、`theme_picker`、`settings`。
- **2.5D 等距島嶼渲染深模組（[src/island-stage.js](file:///d:/Antigravity%20workspaces/交通美地/src/island-stage.js)）**：
  - `config.spriteScale.islandDims`（SSOT）對應 `5×5` 至 `9×9` 實體裁切後的 SVG 座標寬高（`{5:420×410, 6:504×462, 7:588×524, 8:672×584, 9:756×645}`）。
  - `computeSvgViewportScale()`、`computeIslandViewBox()`、`clampIslandPanMetrics()`、`computeHomeFitZoom()`（首頁島嶼寬度上限 `HOME_MAX_SCREEN_WIDTH_RATIO: 0.98`）與 `getDefaultFullZoom()`（全螢幕 `8×8` 預設 `0.88`、`9×9` 預設 `0.85`）為匯出的無 DOM 純函式（於 `tests/test_verification.py` 直接在 Node 環境驗證邊界與 `-0` 正規化）。
  - 渲染排序：依畫家演算法 `(a.x + a.y) - (b.x + b.y) || (a.x - a.y) - (b.x - b.y)` 由後往前繪製，並依 `depth` 與格子 `x + y` 交錯插入 `catalog.islandOverlays["${theme}_${N}x${N}"]`（`preserveAspectRatio="none"`、`pointer-events: none`），使高前景物件正確遮擋後方植物且不阻擋格子點擊；同時透過 `computeNeighborAdjustedScales()` 防止相鄰大型植物重疊爆框（`maxAdjacentWidth = tileWidth * maxAdjacentTiles = 137.6`）。
  - 圖片原始比例採 `Image()` 非同步快取 `spriteSizeCache`，載入完成後透過 `requestAnimationFrame` 重繪精準尺寸；全螢幕島嶼並具備失敗重試遮罩。
- **進場過場與雲霧視差（[src/intro-screen.js](file:///d:/Antigravity%20workspaces/交通美地/src/intro-screen.js)）**：`computeIntroCloudLayout()` 依視窗寬高算出嚴格 1.5:1 比例且隨長寬比自動增補的雲霧排列；`createIntroCycle()` 管理 `idle | drawing | parting | done` 狀態機（慢網自動重繪、`reducedMotion` 降時長）；搭配 `index.html` 內嵌 preload script 依 `essay_garden_intro_sky_v1` 首繪背景漸層實現零閃屏進場。
- **卡片與反應互動（[src/reaction-tray.js](file:///d:/Antigravity%20workspaces/交通美地/src/reaction-tray.js)）**：`updateEssayCardLineClamps()` + `ResizeObserver` 依卡片容器高度與行高動態計算 `-webkit-line-clamp`；`createReactionTray()` 實作短按愛心／長按 `320ms` 浮出 5 款表情托盤並支援手指左右滑選。

### 4.6 `gas/Code.gs` — 權威雲端後端

- **環境注入接縫 `ENV`**：封裝 `nowMs`、`rng`、`getUuid`、`sha256Bytes`、`LockService`、`CacheService`、`SpreadsheetApp`、`Sheets`、`ContentService`、`DriveApp`，供 `tests/test_cloud_verification.py` 在 Node 環境以 `__setGasEnv()` 注入記憶體模擬器驗證全 28 個 Action。
- **安全與資料完整機制**：
  - 密碼採隨機鹽 + 400 次迭代 SHA-256（`s256$<salt>$<hex>`）並以常數時間比對（`handleAuth` 驗證密碼通過後才載入 `essays` 索引）。
  - `sessionHashes` 存 `SHA-256(sessionToken)` 陣列（採 LRU 上限保留最近 **10 筆**，支援多裝置同時登入而不致無限膨脹）；所有回傳 DTO 絕不包含 `passwordHash` 與 `sessionHashes`。
  - 寫入 Google Sheets 透過 `writeBatchWithAutoCapacity()` 採樂觀批寫（日常略過無條件 `SpreadsheetApp.openById()` 與 `ensureSheetCapacity()`，僅於遭遇網格超限錯誤時按需擴容、自動補齊缺少標頭並重試）；一律走 `valueInputOption: 'RAW'`，且對 `=` / `+` / `-` / `@` / `\t` / `\r` 開頭字串防公式注入（見 §5.4）。
  - 單格 `essays` 寫入檢查長度上限 `49,000` 字元（`CELL_LIMIT_EXCEEDED`）。
  - `runDailyBackup()`：建立名為 `隨筆花園-自動備份` 的 Drive 資料夾備份，保留最近 14 天每日備份 + 每月 1 號永久快照。

#### 28 個 `ACTION_HANDLERS` 速查表

| Action | 需驗證 (`auth`) | 互斥鎖 (`lock`) | 用途 |
| :--- | :---: | :---: | :--- |
| `ping` | 否 | 否 | 健康檢查、GAS 預熱與回傳 `serverTimeMs` |
| `auth` | 否 | 是 | 帳號密碼驗證（不存在時自動建帳並建立首月個人島與 `essays` 欄；LRU 保留 10 筆 Session Hash） |
| `logout` | 是 | 是 | 僅移除目前裝置之 `tokenHash` |
| `bootstrap` | 是 | 否 | 載入使用者、當前團體、所有個人/團體花園、近期月份隨筆、自動換月開票與植物懶回寫 |
| `getEssaysByMonth` | 是 | 否 | 按 `YYYY-MM` 懶載入歷史月份隨筆（過濾他人私密文）並回傳 `hasOlderMonths` |
| `updateDisplayName` | 是 | 是 | 更新顯示暱稱 |
| `submitEssay` | 是 | 是 | 提交今日隨筆（檢查字數、個人/團體互斥抽種／保底／溢字能量上限、連勝與里程碑發放） |
| `updateEssay` | 是 | 是 | 編輯本人既有隨筆內容、隱私與卡片樣式（不重算獎勵） |
| `setReaction` | 是 | 是 | 設定或取消隨筆表情反應（團體私密文禁止） |
| `makeUpYesterday` | 是 | 是 | 花 30 能量補寫昨日隨筆、修復連勝（回傳 `bridgedPreviousStreak`）並搶救連缺 2 天內之植物 |
| `plantSeed` | 是 | 是 | 於 `active` 區域空格種下一般或限定種子（檢查禁止格與團體>=2人） |
| `clearDeadPlant` | 是 | 是 | 花 5 能量清除已死亡植物 |
| `storePlant` | 是 | 是 | 將本人已完全長成植物收回背包（標記原島嶼與月份） |
| `placeStoredPlant` | 是 | 是 | 將背包內植物擺回原月份同一座非快照島嶼空格 |
| `buyAndPlaceDecor` | 是 | 是 | 扣能量購買並擺放裝飾於非快照空格（團體需>=2人） |
| `removeDecor` | 是 | 是 | 拆除本人擺放的裝飾（不退能量） |
| `storeDecor` | 是 | 是 | 將當月經營中島嶼上本人擺放的裝飾收回背包（可跨島重複擺放） |
| `placeStoredDecor` | 是 | 是 | 將背包內裝飾擺放至符合主題與尺寸的非快照島嶼（團體需>=2人） |
| `moveGridItem` | 是 | 是 | 移動本人種植／擺放的物件至合法空格（支援鄰近避讓與禁止格檢查） |
| `flipGridItem` | 是 | 是 | 切換本人植物或裝飾的水平翻轉朝向 (`flipped`) |
| `decomposeSeed` | 是 | 是 | 手動分解指定背包（`personal` / `group`）種子換取能量 |
| `expandGarden` | 是 | 是 | 扣能量擴建 `active` 區域至最高 `9×9`（團體依歷史最高人數計價並強制>=2人），自動收回落入新禁區之裝飾／成熟植物並移位成長中植物 |
| `createGroup` | 是 | 是 | 封存個人 `active` 區，建立 `6×6` 團體花園與 6 碼邀請碼（同日退團禁止立刻再創） |
| `joinGroup` | 是 | 是 | 透過邀請碼加入團體（上限 5 人，同步更新 `peakMemberCount` 與前成員整理） |
| `leaveGroup` | 是 | 是 | 凍結團體當前唯讀快照到個人相簿、銷毀 `groupSeeds` 及背包內未擺放之該團植物、記錄 `lastLeftGroupDay` 並開立新個人區 |
| `castThemeVote` | 是 | 是 | 團體於每月最後 3 天內投下下個月主題票 |
| `startNewMonthGarden` | 是 | 是 | 個人花園跨月後選定主題開立新月 `active` 區域 |
| `buyBgTheme` | 是 | 是 | 扣能量購買並解鎖新天候背景（記錄於 `unlocked_bg_themes_json`，前端各自決定是否套用） |

---

## §5 雲端資料庫 Schema、API 通訊與安全規格

本節整合 Google Sheets 資料庫結構、衍生統計與 GAS API 契約（專為 **1～100 人熟人／小圈子** 規模最佳化）。

### 5.1 Google Sheets 4 表完整 Schema 與容量安全

Google Sheets 硬限制為：單格上限 **50,000 字元**（本系統設安全上限 `49,000`）、單表 **18,278 欄**、整本試算表 **1,000 萬格**。依 100 位使用者連續 3 年寫作估算，總格數約 **16.7 萬格（僅占上限 1.67%）**。

#### 1. `users`（使用者主檔，23 欄，每人 1 列）

| 順序 | 欄位名稱 | 試算表格式 | 預設 / 說明 |
| :---: | :--- | :--- | :--- |
| 1～7 | `uid`, `username`, `password_hash`, `session_hashes_json`, `display_name`, `timezone`, `active_group_id` | 純文字 `@` | `username` 不分大小寫正規化；密碼 `s256$<salt>$<hex>` 與 `session_hashes_json`（LRU 最近 10 筆）**絕不回傳前端** |
| 8～10 | `energy`, `pity`, `streak_count` | 數值 `0` | 建帳預設 `energy: 65`、`pity: 0`、`streak_count: 0` |
| 11 | `streak_last_day` | 純文字 `@` | `YYYY-MM-DD` |
| 12 | `streak_prev_count` | 數值 `0` | 斷簽前連勝天數（供 `repairStreakOnMakeUp` 修復） |
| 13～18 | `streak_prev_last_day`, `seeds_json`, `limited_seeds_json`, `milestones_json`, `dex_json`, `makeup_days_json` | 純文字 `@` | `seeds_json` 僅存個人島種子；`dex_json` 存已解鎖 ID 陣列（`last_card_style` 已移至前端按 `uid` 儲存，不再占伺服器欄位） |
| 19～20 | `created_at`, `updated_at` | 數值 `0` | Unix 毫秒時間戳 |
| 21 | `unlocked_bg_themes_json` | 純文字 `@` | 預設 `'["morning"]'`（僅存已解鎖背景 ID 陣列；套用中背景由前端偏好各自紀錄） |
| 22 | `backpack_json` | 純文字 `@` | 預設 `'{"plants":{},"decor":{}}'`，保存已收回植物（含 `originGardenId`、`month`）與可重複擺放之裝飾數量 |
| 23 | `group_state_json` | 純文字 `@` | 預設 `'{"seeds":{},"seedDay":"","seedsToday":0,"lastLeftDay":""}'`，保存專屬團體種子袋、單人跨團當日種子計數與最近退團遊戲日 |

#### 2. `groups`（小圈子主檔，14 欄，僅開團才建 1 列）

1. `group_id` (`@`, PK) ｜ 2. `name` (`@`) ｜ 3. `owner_uid` (`@`) ｜ 4. `status` (`@`, `'active' | 'archived'`) ｜ 5. `invite_code` (`@`, 6 碼大寫，全員退團封存後清空) ｜ 6. `member_uids_json` (`@`, 1～5 人) ｜ 7. `former_member_uids_json` (`@`, 保留前成員歷史貢獻) ｜ 8. `timezone` (`@`) ｜ 9. `theme_vote_month` (`@`, `YYYY-MM`) ｜ 10. `theme_votes_json` (`@`) ｜ 11. `makeup_days_json` (`@`) ｜ 12. `created_at` (`0`) ｜ 13. `updated_at` (`0`) ｜ 14. `peak_member_count` (`0`, 團體歷史最高人數，預設 1，上限 5，擴地計價基準)

#### 3. `gardens`（每月島嶼區域與退團快照，12 欄）

1. `garden_id` (`@`, PK) ｜ 2. `owner_type` (`@`, `'personal' | 'group'`) ｜ 3. `owner_id` (`@`, `uid` 或 `group_id`) ｜ 4. `month` (`@`, `YYYY-MM`) ｜ 5. `theme` (`@`) ｜ 6. `status` (`@`, `'active' | 'archived' | 'snapshot'`) ｜ 7. `snapshot_name` (`@`) ｜ 8. `size` (`0`, 個人 5 / 團體 6，上限 9) ｜ 9. `expansions` (`0`, 個人 `0..4` / 團體 `0..3`) ｜ 10. `items_json` (`@`, `'{"plants":{},"decor":{}}'`) ｜ 11. `created_at` (`0`) ｜ 12. `updated_at` (`0`)

- `items_json.plants[pid]` 欄位：`{ id, speciesId, x, y, plantedBy, plantedDay, plantedAt, requiredDays, limited, finalStage, hadWilt, finalLevel, flipped, frozen }`（僅 `status === 'snapshot'` 時填入 `frozen: { stage, progress, level, hadWilt, isPerfect }`）。9×9 滿島 81 株含快照僅約 ~24KB，安全低於 50,000 字元上限。
- `items_json.decor[did]` 欄位：`{ id, itemId, x, y, placedBy, placedAt, flipped }`。

#### 4. `essays`（矩陣式工作表：`A 欄 day_key × 各使用者 uid 直欄`，全表純文字 `@`）

- 第 1 列 `A1 = "day_key"`，右側依序為各使用者 `uid`（新帳號於 `LockService` 鎖內動態追加最右欄）。
- 由於跨時區寫作可能使日期微幅非單調，後端一律讀取 `A2:A` 建立 `dayKey -> rowIndex` 映射，絕不以算術推算列號；日常操作絕不呼叫 `deleteRow()` 避免列號位移。
- 單格儲存該使用者該日隨筆 **JSON 陣列**（限 `<= 49,000` 字元），單篇物件：`{ id, gardenId, groupId, content, wordCount, private, cardStyle, reward, reactions, createdAt, updatedAt }`（個人寫作 `groupId: ""`）。

### 5.2 衍生統計彙算與懶回寫查詢視窗

- **無實體日統計表**：`userDays[dayKey]`（涵蓋該 `uid` 在個人與所有曾待過團體的隨筆）與 `groupDays[dayKey]`（涵蓋 `member_uids ∪ former_member_uids` 中 `e.groupId === group.group_id` 的隨筆，含 `private: true`）皆由 GAS 即時彙算。
- **隱私過濾順序**：GAS **必須先**用完整資料算完 `groupDays` 與獎勵／植物進度，**最後**才過濾掉他人 `private: true` 的隨筆再回傳前端。
- **植物懶回寫（Lazy Materialization）**：
  - `bootstrap` 掃描未定案植物（`finalStage === null`）時，若達 `grown` 立即寫回 `finalStage: 'grown', finalLevel: 5, hadWilt`；若連缺 **≥ 3 天**（`!canRescuePlantByMakeUp`，已過補寫昨天救活視窗）才寫回 `finalStage: 'dead', hadWilt: true, finalLevel`（連缺 2 天剛死亡當日絕不提前寫死）。
  - 因此計算植物與連勝由 `findMinEvalDayKey()` 決定尾端起始日：`min(今日 - 7 天, 最早未定案植物 plantedDay)` 至今日（`bootstrap` 併抓最近 2 個月隨筆並回傳 `hasMoreEssayHistory`，後續由 `getEssaysByMonth` 補回更早月份與 `hasOlderMonths` 繼續精確收斂）。

### 5.3 API 封裝、單一帳密入口與 16 個標準錯誤碼

- **統一請求**：`POST` + `Content-Type: text/plain;charset=utf-8`，Body 為 `{ action, authToken, payload }`。
- **統一回應**：成功 `{ ok: true, serverTimeMs, data }`；失敗 `{ ok: false, serverTimeMs, code, message }`。
- **單一帳密彈窗**：不設獨立註冊頁，帳號經 `trim().toLowerCase()` 比對（`2..24` 字元、禁空白；密碼 `4..128` 字元）：不存在則自動建帳並核發永不過期 `sessionToken`（存 `SHA-256` 進 `session_hashes_json`，支援多裝置同時登入）；已存在且密碼相符則登入；密碼錯誤回傳 `AUTH_INVALID`。
- **`memberDirectory` 契約**：`bootstrap` 與 `joinGroup` 回傳 `{ [uid]: displayName }`，須涵蓋現任團員、前成員與歷史植物／裝飾／隨筆出現的所有 `uid`。

| 錯誤碼 (`code`) | 觸發條件 | 錯誤碼 (`code`) | 觸發條件 |
| :--- | :--- | :--- | :--- |
| `AUTH_INVALID` | Token 無效或帳號密碼錯誤 | `FORBIDDEN` | 越權編輯／移動／拆除他人物件或對團體私密文反應 |
| `LOCK_TIMEOUT` | `LockService` 等待超時或 Sheets 配額忙碌 | `READ_ONLY_GARDEN` | 修改 `snapshot` 區域，或在 `archived` 種植／擴地 |
| `VALIDATION_ERROR` | 參數格式錯誤、字數 `< 10` 或無效枚舉值 | `GROUP_FULL` | 團體現任成員已達上限 5 人 |
| `GROUP_SOLO_RESTRICTED` | 團體僅剩 1 人時禁止建設／擴地（須滿 2 人） | `MONTH_ROLLED_OVER` | 送出隨筆時偵測已跨月，須先同步建立新月花園 |
| `INSUFFICIENT_ENERGY` | 能量不足以擴地、買裝飾、清枯枝或補寫 | `INVITE_NOT_FOUND` | 邀請碼不存在或該團體已封存 |
| `SEED_NOT_FOUND` | 找不到種子品種或背包數量不足 | `CELL_LIMIT_EXCEEDED` | 單人單日 `essays` 格序列化超過 49,000 字元 |
| `CELL_OCCUPIED` | 目標格子 `(x, y)` 已有植物或裝飾 | `NOT_FOUND` | 指定的花園、隨筆、植物、裝飾或背景不存在 |
| `OUT_OF_BOUNDS` | 座標超出 `0..size-1` 範圍 | `INTERNAL_ERROR` | 未預期系統或底層 JSON 格式錯誤（不外洩堆疊） |

### 5.4 併發鎖、Sheets 防呆與隱私隔離矩陣

- **併發控制與冪等保護**：所有寫入 Action 皆須取得 `LockService.getScriptLock().tryLock(10000)` 並在 `finally` 釋放（`auth` 亦保留鎖以保護同帳號併發建帳，並在驗證密碼通過後才載入 `essays` 索引），搭配 `clientMutationId`（`CacheService` 快取 600 秒）避免逾時重試造成重複扣款／抽種。
- **Sheets 樂觀批寫與防呆效能**：禁止迴圈逐格讀寫；讀取採 `Sheets.Spreadsheets.Values.batchGet`，寫入透過 `writeBatchWithAutoCapacity()` 直接批寫並略過日常無條件 `SpreadsheetApp.openById()` 與 `ensureSheetCapacity()`，僅於捕捉到網格超限錯誤時按需擴容、自動補齊第 1 列缺少標頭並重試；全採 `valueInputOption: 'RAW'` + 欄位 `@` 純文字格式，防止日期變序號及 `= / + / - / @` 公式注入。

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
- **機率公式**（`rarityFormula: { offset: 20, cap: 130 }`）：`u = clamp(wordCount - 20, 0, 130) / 130`，`d = 1 + 10u`（`10～20` 字 `u = 0`，`150` 字達上限 `u = 1`）：
  - `common = max(0, 80 - 520u / d)`、`rare = 17 + 380u / d`、`epic = 3 + 100u / d`、`legendary = 40u / d`。
- **10 顆保底 (`pityThreshold: 10`)**：連續 10 顆為 `common`/`rare` 後，第 11 顆必出 `epic` 或 `legendary`（依兩者比例分配；`10～20` 字時 `legendary = 0` 故必出 `epic`），抽中史詩以上 `pity` 歸零。
- **每日種子上限與個人／團體互斥**：
  - 個人花園固定每日 `dailySeedCap: 3` 顆（存於個人 `seeds`），僅能種在個人島。
  - 團體花園依現任團員人數計算上限（`getDailySeedCap`：**1～3 人 3 顆、4 人 4 顆、5 人 5 顆**），抽得之種子進團體專屬 `groupSeeds`，**僅限種於目前所屬團體島**；退團時 `groupSeeds` 全數銷毀，且受個人跨團單日領取上限 (`group_state_json.seedsToday`) 防刷保護。
  - 超出名額後改發 `min(maxOverflowEnergyPerEssay, floor(wordCount / overflowWordsPerEnergy))` 溢字能量（每 10 字 +1 能量，單篇上限 `10`）。
- **種子袋上限 (`seedBagCap: 30`)**：一般種子滿 30 顆時（個人與團體種子袋分開計算），新抽中種子仍寫入 `reward` 並解鎖圖鑑 `dex`，但自動分解為能量（`common: 2`, `rare: 5`, `epic: 10`, `legendary: 20`）。里程碑限定種子存於 `limitedSeeds`，不占 30 顆上限。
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

- **多人成長需求天數**：`ceil(species.requiredDays * groupGrowthMultiplier[memberCount])`，倍率為 `{ 1: 1, 2: 1.5, 3: 2, 4: 2.5, 5: 3 }`；難度倍率鎖定於種下當下，後續團員退團不追溯縮減。
- **等級公式**：`progress >= requiredDays` 時為 `5`；否則 `min(4, floor(4 * progress / requiredDays) + 1)`。

### 6.4 花園狀態權限、擴地禁區與背包規則

- **單格互斥與禁止格不變量**：同一座標 `(x, y)` 在 `plants` 與 `decor` 中至多只能有 1 個物件，且不得落於 `game-config.json` `forbiddenCells[theme][size]` 景觀禁區（如池塘／礁石／樹幹位置）。
- **區域狀態權限**：
  - `active`：全部操作皆允許。
  - `archived`：不可種新植物與擴地；**仍允許**購買並擺放裝飾（擺放至非當月島嶼前須二次確認不可收回）、移動／轉向／移除裝飾、移動／收回（`storePlant`）／原島擺回（`placeStoredPlant`）植物與清除枯枝；**不可使用** `storeDecor` 收回裝飾。
  - `snapshot`（退團凍結快照）：**完全唯讀**（植物固定讀取 `plant.frozen`）。
- **擴地計費、單人團體限制與禁區自動收回**：
  - 個人擴地費用為 `[60, 140, 220, 330]`（`5×5` 擴至 `9×9`）；團體依**歷史最高人數 (`peakMemberCount`)** 採用 `groupExpansionCosts`（2 人 `[200, 400, 550]` 至 5 人 `[500, 900, 1300]`）。
  - 團體內僅剩 **1 人**時僅開放寫隨筆抽種子進袋，禁止種植、擺放、買裝飾與擴地（需滿 2 人解鎖）。
  - 擴地至新尺寸時若原有物件落入 `forbiddenCells`，`applyForbiddenExpansionRecall()` 會將**裝飾與已成熟植物自動收回各自擁有者背包**、清除已死亡植物、將成長中植物移至最近空位（UI 於擴地前先行預覽確認受影響數量）。
- **背包與退團清算規則**：
  - 已完全長成的本人植物可收回背包，但擺回時限放原本所屬月份的同一座非快照島嶼 (`originGardenId` + `month`)。
  - 當月經營中島嶼的本人裝飾可收回背包，並可重複擺放至任何符合主題／尺寸的非快照島嶼。
  - **退團 (`leaveGroup`)**：將當下團體島凍結唯讀快照進個人相簿，立即**銷毀 `groupSeeds` 與背包內尚未擺回的該團體植物**，記錄 `lastLeftGroupDay`（當日內禁止重開新團，至隔日凌晨 04:00 解鎖）。
- **月底換月投票與提醒**：團體換月投票開放窗口為**每月最後 3 天**；最後 3 天期間若當月島上有本人可收回裝飾，頂部優先提示條會顯示收回提醒。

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
- **軌道 B（高度客製動畫劇本）**：在 `config/catalog.json` 加入 `{ id, name, cost, desc }`，並在 [src/bg-themes.js](file:///d:/Antigravity%20workspaces/交通美地/src/bg-themes.js) 的 `BG_THEMES` 新增同 `id` 鍵，實作 `{ sky, css?, thumbSvg, mount(scope) }`（`BG_THEMES` 永遠優先於宣告式設定）。
- 完成後執行 `tools\sync_catalog.py` 與 `tests\test_verification.py`。

### 7.5 新增【島嶼地貌主題 (`themes`)】SOP

1. 準備 5 張島嶼底圖 WebP（90% 有損＋`alpha_quality=100`，需 `> 2000 bytes`）放入 `assets/islands/`：`{id}_5x5.webp`、`{id}_6x6.webp`、`{id}_7x7.webp`、`{id}_8x8.webp`、`{id}_9x9.webp`，並同步於 `assets_png/islands/` 保留原 PNG。若特定尺寸有需要遮擋後方植物之大型前景物件，可額外準備透明切片放入 `assets/islands/overlays/`（原 PNG 存 `assets_png/islands/overlays/`）並在 `config/catalog.json` 的 `islandOverlays["{id}_{N}x{N}"]` 宣告 `{ file, rx, ry, rw, rh, depth }`。
2. 在 [config/catalog.json](file:///d:/Antigravity%20workspaces/交通美地/config/catalog.json) 的 `themes` 新增鍵（含 `id`、`name`、`desc`、`pageBg`），並於 `species` 中為該主題補齊 4 種稀有度（`common` / `rare` / `epic` / `legendary`）的至少各 1 株植物（可含 `common` 通用池，但須確保每個稀有度抽池非空）。
3. 執行 `tools\sync_catalog.py` 與 `tests\test_verification.py`（`src/app.js` 投票鈕、`src/store.js`、頁面底色與 `gas/Code.gs` 的 `VALID_THEMES` 均自動動態讀取，無須額外改程式）。

### 7.6 美術圖片轉檔與尺寸規範工具（[tools/png_to_webp.py](file:///d:/Antigravity%20workspaces/交通美地/tools/png_to_webp.py)）

所有放入 `assets_png/` 的新圖或修圖原檔，建議統一使用 `tools/png_to_webp.py`（Python + Pillow `Image.Resampling.LANCZOS`）轉入 `assets/`，工具內建自動縮放規範與輸出後透明背景溢漏檢查（`bg_leak == 0`）：

- **安全保護（`--overwrite`）**：預設為否，未加 `--overwrite` 時輸出至 `tmp/png_to_webp/`（或原檔同目錄），並禁止 `-o` 寫入 `assets/` 或 `assets_png/`；確認覆蓋正式庫時再補 `--overwrite`。
- **一鍵規範同步（`--sync`）**：自動依 `assets_png/` 子目錄套用對應尺寸、一對多與格式規範（不可與輸入路徑、`-t`、`-w`、`-h`、`-o` 混用）：
  - `icons/`：`favicon.png` 自動一對三輸出 `favicon.webp`（`192×192` WebP `q=92`）+ `favicon-48.png`（`48×48` PNG）+ `favicon-32.png`（`32×32` PNG）；`apple-touch-icon.png` 維持 `180×180` PNG；`icon-192`/`512`/`leaf-pen` 分別輸出 `192×192` / `512×512` / `128×128` WebP（`q=92`）。
  - `islands/`：依 `_5x5`～`_9x9` 自動套用 `island5`（`430×420`）～`island9`（`774×660`；`oasis_9x9` 為 `1548×1320` 2x 高解析時保留 2x）WebP `q=90`；`overlays/` 維持原尺寸。
  - `card/`（上限 `455×575`）、`decor/`（上限 `500×600`）、`plants/`（依階段自動對應 `plant1` `225×210`、`plant2` `255×235`、`plant3` `265×250`、`plant4` `265×265`、`plant5` `240×300`、`plant_perfect` `280×380`，等比縮放 WebP `q=90`）。
- **自訂參數與未分類圖處理**：支援 `--type`（`-t`）強制指定規範（`--list-types` 查看全表），以及 `-w` / `-h` 指定精準尺寸或 `<`（`<=`）／`>`（`>=`）範圍（含 `<` / `>` 請加引號，如 `-w "<160" -h "<100"`）。若圖片不在既有規範內：`assets/` 無同名檔採原尺寸 WebP `q=90`，有同名檔則以同名檔寬度等比縮放後採 `q=90` 轉檔。

---

## §8 測試驗證、版本號與發布流程

### 8.1 7 層驗證分層與量化門檻

| 層級 | 範圍與驗證內容 | 執行方式 |
| :--- | :--- | :--- |
| **L0** | 靜態契約（SSOT 同步、素材完整）、瀏覽器模組單測、Node 無 DOM 幾何單測與本機 E2E | `tests/test_verification.py` |
| **L1** | Google Sheets 4 張表清單、欄位精確順序與純文字 `@` 格式白箱檢查 | `tests/test_cloud_verification.py --stage m1` |
| **L2** | GAS 核心規則與 `src/engine.js` 雙引擎輸出對拍 (`TC-S05`) 及全 28 個 Actions 本地模擬 | `tests/test_cloud_verification.py --stage l2` |
| **L3 / L4** | GAS 實彈 28 Actions／14 Errors + `gsheet_io` 入庫核對、併發壓測與隱私滲透 | `tests/test_cloud_verification.py --stage m2` |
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

# 3. 執行 L2 本地 Node 雙引擎對拍 (src/engine.js ≡ gas/Code.gs + Actions 模擬，不連試算表)
& $PY tests\test_cloud_verification.py --stage l2

# 4. 執行 L3B 前端 cloud-client / cloud-store 契約模擬
& $PY tests\test_cloud_verification.py --stage l3b

# 5. 預覽 / 執行快取版本號遞增（更新全部 7 個 ASSET_VER 參照檔）
& $PY tools\sync_catalog.py --bump-ver auto --dry-run
& $PY tools\sync_catalog.py --bump-ver auto

# 6. 查看美術尺寸規範、預覽 / 一鍵同步 assets_png/ 至 assets/
& $PY tools\png_to_webp.py --list-types
& $PY tools\png_to_webp.py --sync --dry-run
& $PY tools\png_to_webp.py --sync --overwrite
```

### 8.3 雲端驗收測試隔離與時間控制規範

- [tests/test_cloud_verification.py](file:///d:/Antigravity%20workspaces/交通美地/tests/test_cloud_verification.py) 支援 `--stage m1 | l2 | m2 | l3b | m3 | all`（可搭 `--sheet-id` 與 `--gas-url`）。
- **正式資料安全鎖**：測試帳號／團體／花園固定使用前綴 `u_test_*`、`grp_test_*`、`g_test_*`、`snap_test_*`。凡涉及寫入試算表的階段，腳本會先掃描 `users` / `groups` / `gardens` / `essays`，若偵測到任何非測試資料立即中止拒絕寫入（上線後實彈回歸必須指向獨立測試副本），並在 `try / finally` 徹底清理測試列與測試欄。
- **無後門時間測試**：正式 `gas/Code.gs` **嚴禁**保留接受前端假時間的後門參數；L3 時間敏感案例（斷簽／補寫／換月）皆由測試腳本取得伺服器當下日期後，以 `gsheet_io` 白箱寫入測試帳號歷史日期再呼叫真實 GAS API 驗證。

### 8.4 GAS Web App 部署與上線發布流程（對齊 [AGENTS.md](file:///d:/Antigravity%20workspaces/交通美地/AGENTS.md)）

1. 若修改過設定檔或 `src/engine.js`，執行 `tools\sync_catalog.py` 同步至 `gas/Code.gs`。
2. 執行 `tools\sync_catalog.py --bump-ver auto` 同步更新 `index.html`、`src/app.js`、`src/bg-manager.js`、`src/cloud-store.js`、`src/store.js`、`src/island-stage.js`、`tests/test_verification.py` 的 `ASSET_VER`（格式 `YYYYMMDDa`，同日遞增英文字母、跨日重設 `a`）。
3. 執行 `tests\test_verification.py` 與 `tests\test_cloud_verification.py --stage l2` 確認全數通過。
4. 若 [gas/Code.gs](file:///d:/Antigravity%20workspaces/交通美地/gas/Code.gs) 有任何變更，**人工更新並部署 Google Apps Script**（僅推送 GitHub 不會自動更新 GAS）：
   - 開啟試算表「擴充功能 → Apps Script」，貼入最新 `gas/Code.gs`（並確認 `appsscript.json` 啟用 `Google Sheets API v4`）。
   - 點選「部署 → 管理部署作業 → 編輯 → 建立新版本」（執行身分：**我**；誰可以存取：**任何人**），完成後確認 [config/cloud-config.json](file:///d:/Antigravity%20workspaces/交通美地/config/cloud-config.json) 的 `gasWebAppUrl` 一致。
5. 經使用者確認後執行 `git commit` 與 `git push`。

---

## §9 接手必讀地雷清單（Gotchas & Invariants）

1. **GAS 不會隨 Git 自動部署**：修改 [gas/Code.gs](file:///d:/Antigravity%20workspaces/交通美地/gas/Code.gs) 後必須人工到試算表的 Apps Script 貼上並部署新版 Web App，否則雲端與前端會不同步。
2. **規則單向同步契約**：[src/engine.js](file:///d:/Antigravity%20workspaces/交通美地/src/engine.js) 為核心業務規則唯一事實來源，修改後必須執行 `tools\sync_catalog.py` 同步至 [gas/Code.gs](file:///d:/Antigravity%20workspaces/交通美地/gas/Code.gs)（`--check` 與 `tests\test_verification.py` 會強制稽核），並以 `tests\test_cloud_verification.py --stage l2` 驗證。
3. **`ASSET_VER` 必須 7 檔全同步**：切勿只改 `src/app.js` 內的 `ASSET_VER`，否則 ES Module import query 不同會導致瀏覽器載入兩份模組實例或快取錯亂；務必使用 `tools\sync_catalog.py --bump-ver auto`。
4. **`BgManager` 主題合併與 CSS 注入順序**：宣告式背景依賴 `store.catalog.bgThemes`，必須先執行 `_syncCatalogThemes()` 再呼叫 `injectStyles()`，否則 `.bg-theme-<id>` 與動畫 `@keyframes` 會缺失。
5. **死亡植物圖素讀取 `Lv1_dead`～`Lv4_dead`**：死亡植物依死亡前等級顯示對應圖片，舊版不分級的 `assets/plants/dead/` 已於整理專案時移除，新增植物僅需準備 14 個階段圖檔。
6. **無 DOM 環境單測相容性**：幾何純函式集中於 [src/island-stage.js](file:///d:/Antigravity%20workspaces/交通美地/src/island-stage.js)，供 Node 直接匯入測試；新增頂層程式碼至工具／規則／渲染純模組時不可假設 `window`／`document` 一定存在。
7. **反應托盤量測與 Tailwind CDN 時序**：[src/reaction-tray.js](file:///d:/Antigravity%20workspaces/交通美地/src/reaction-tray.js) 的 `createReactionTray()` 對反應按鈕選項設有顯式 inline 尺寸計算，並於 [index.html](file:///d:/Antigravity%20workspaces/交通美地/index.html) `<head>` 放入關鍵 `.hidden` 防閃爍樣式，避免 Tailwind Play CDN 非同步載入前發生畫面跳動或同步量測讀到 `0`。
8. **勿觸碰正式試算表與混淆 `tmp/`**：跑雲端整合測試前務必確認目標試算表無真實使用者資料；`tmp/` 僅供保存未上線的原始素材與參考資料，受 `.gitignore` 忽略。
9. **WebP 線上素材與 `assets_png/` 原檔雙軌維護**：`assets/` 為線上實際讀取之 90% 有損 WebP（無損 Alpha），`assets_png/` 為對應的原始無損 PNG 備份（含高解析原檔）。後續修圖或調整尺寸一律先改 `assets_png/` 對應 PNG 再透過 `tools\png_to_webp.py --sync --overwrite` 依規範重轉覆蓋 `assets/`，切勿對 `.webp` 多次反覆有損重壓。
