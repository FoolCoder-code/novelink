# Novelink — 設計交接文件（Design handoff for Claude Code）

給實作者（Claude Code）：本文件說明已完成的設計、對應到 Vue 3 + Tauri 的實作方式、資料模型，以及尚未決定的事項。設計稿為靜態 HTML 畫板，**不是**可直接複製的程式碼；請依下列規則重新以 Vue 單檔元件實作。

## 0. 結論（先讀這段）

- 目標：Windows 與 Linux 的 Tauri 桌面應用，Vue 3，語言為繁體中文與英文。預設淺色主題，同時提供深色。
- 視覺：暖灰四層表面 + 陶土色（Clay）強調色；稿件用襯線字，資料與標籤用 Departure Mono（無 CJK，中文落到 Noto Sans TC）。
- 14 個頁面已設計；樣式 token 與元件 class 已定義（`tokens.css`、`bundle.css`，隨本文件附上）。
- 實作順序建議見第 9 節。未決事項見第 10 節；其中 **i18n 方案作者尚在思考**，不要自行定案。

## 1. 來源與檔案

| 項目 | 位置 |
|---|---|
| 設計系統（tokens、元件規格、README） | https://claude.ai/artifact/GhcnkNJcAtGUzXwPWeGcGw |
| 頁面畫布（14 個 1440×900 畫板） | https://claude.ai/artifact/7tKsRUu85naMtmrhyborwS |
| 本包附檔 | `tokens.css`（變數，含淺／深色）、`bundle.css`（`nl-` 元件樣式）、`HANDOFF.md` |
| 字型 | Departure Mono 1.500（SIL OFL）`DepartureMono-Regular.woff2` + 授權全文，需隨安裝包內建 |

兩個連結目前只有作者本人能開啟；若實作環境無法讀取，請向作者索取匯出檔。

## 2. Token → CSS 變數

- 變數名稱即 token 名稱：`--surface-0..3`、`--ink`、`--ink-muted`、`--ink-disabled`、`--border`、`--border-strong`、`--accent`、`--accent-hover`、`--accent-tint`、`--accent-text`、`--on-accent`、`--focus-ring`、`--success/--warning/--danger`、`--entity-character/location/item/faction/event`、`--shadow-sm/md/popover`、`--space-1..12`、`--radius-xs..full`、`--control-xs..lg`、`--titlebar-height`、`--navrail-width`、`--statusbar-height`、`--font-sans/serif/mono`。
- 主題切換：`:root, [data-theme="light"]` 與 `[data-theme="dark"]`；元件只用變數，不寫色碼。
- `tokens.css` 比設計系統多一個 `--scrim`（對話框與指令面板背板），請一併加入 token 來源。
- 強調色可自訂（全域設定）：只覆寫 `--accent`、`--accent-hover`、`--accent-tint`、`--accent-text`、`--focus-ring`，且必須重新驗證對比（見第 7 節）。全域設定畫板中除 Clay 之外的色票僅為示意。

## 3. 字型

- sans：Noto Sans TC → PingFang TC → Microsoft JhengHei → system-ui。serif（稿件）：Noto Serif TC → Source Han Serif TC → PMingLiU → Georgia。mono：Departure Mono → JetBrains Mono → Noto Sans TC → ui-monospace。
- Noto 字型在設計稿中走 Google Fonts；桌面版必須改為本地打包。
- **mono 字級只用 11px 與 22px**（Departure Mono 的整數倍）。數字加 `font-variant-numeric: tabular-nums`。
- 稿件字級 17/30（`prose`）；專注模式 19/34。`text-wrap: pretty|balance` 在 WebKitGTK 上需實測，版面不得依賴。

## 4. 應用外殼（Shell）

由上而下、由左而右：標題列 36px → 導覽列 48px → 側欄 220–264px → 主區域 → 檢視面板 320px → 狀態列 24px。最小視窗 960×600。

- Tauri 關閉系統裝飾（`decorations: false`），自訂標題列；拖曳區 `data-tauri-drag-region`；視窗按鈕 46px 寬，Windows 與 Linux 相同。
- 導覽列順序：概覽、寫作、設定庫、時間軸、關係圖 ／（底部）專案、專案設定、全域設定。目前頁面以 `aria-current="page"` 標示。
- 專注模式隱藏整個外殼。

## 5. 頁面清單

| 畫板 | 路由建議 | 重點 |
|---|---|---|
| 概覽 Overview | `/overview` | 統計磚、近 14 日字數長條圖、條目分佈、章節進度、最近編輯、待處理 |
| 寫作 Writing | `/write/:sceneId` | 章節樹、襯線編輯區、引用（@）與別名選擇、底部字數列、右側條目預覽（含「本場景出現」ViewBar） |
| 設定庫 · 資料欄位 | `/db/:type/:entryId` | 類型側欄、條目列表（ViewBar）、各種欄位類型、LIST／TABLE 欄位 |
| 設定庫 · 關係與別名 | `/db/:type/:entryId/relations` | 條目別名、關係表格（含關係別名）、引用預覽、圖片庫 |
| 設定庫 · 欄位設計 | `/db/:type/slots` | 欄位清單與屬性、表格欄位定義 |
| 時間軸 Timeline | `/timeline` | 軌道（lanes）、點事件與區間事件、稿件對應、未排程事件、事件詳情 |
| 關係圖 Graph | `/graph` | 點陣畫布、節點與邊標籤、篩選卡、檢視器；選取節點時鄰居全亮、其餘 0.4 |
| 專案 Projects | `/projects` | 卡片／清單、封存區 |
| 新增專案 | 專案頁上的對話框 | 名稱、位置、範本 |
| 指令面板 | 全域，Ctrl K | 搜尋條目（含別名）、稿件、動作 |
| 專案設定 | `/settings/project` | 一般、中繼資料、字數、別名與匯出、位置與備份、危險區 |
| 全域設定 | `/settings/global` | 外觀、語言、編輯器預設、快捷鍵、檔案與更新、關於 |
| 空狀態 | — | 新專案的寫作頁 |
| 專注模式 | `Esc` 離開 | 只有稿件，當前段落全亮，其餘 `ink-muted` |

畫板中的所有內容為範例資料。

## 6. 元件對照（`bundle.css`，前綴 `nl-`）

Button、TextField、SegmentedControl、EntityTag、NavRail、TitleBar、ChapterTree、TimelineEvent、GraphNode、CommandPalette、StatusBar，以及新增的 **ViewBar**（`nl-vb`）、**SlotField**（`nl-slot`、`nl-pill`）、**Switch**（`nl-switch`）、**ImagePlaceholder**（`nl-img`）、**AliasPicker**（`nl-alias`）。各元件的使用規則見設計系統內 `components/<Name>/README.md`。

畫板中以 inline style 寫成、尚未有對應 class 的元件：表格（TH/TD 樣式）、Tabs（底線式）、對話框（Modal，`radius-2xl`、`--shadow-popover`、`--scrim`）、進度條（4px）、統計磚、卡片列。實作時請先抽成共用元件，再回寫設計系統。

## 7. 規則（不可違反）

1. **實體類型 = 形狀 + 文字 + 顏色**。角色圓、地點菱形、物品三角、勢力六邊形、事件圓角方形；標籤文字永遠用 `--ink`，顏色只用於標記。
2. **Primary 按鈕文字用 `--on-accent`（深色）**，不是白色（白字對 Clay 只有約 3.1:1）。Clay 當文字用 `--accent-text`。每個畫面最多一個 primary。
3. 對比：文字 ≥ 4.5:1，控制項邊框、焦點環、實體標記 ≥ 3:1（兩個主題都要驗）。`--ink-disabled` 與 `--border` 不得承載必要資訊。
4. 焦點環 2px `--focus-ring`，外移 2px，任何元件不得移除。
5. 使用真正的語意元素：`<button>`、`<a>`、`<label for>`、`role="switch"`、`role="radiogroup"`、`role="tab"`、`role="tree"`。圖示按鈕一定要有 `aria-label`。
6. 狀態不只靠顏色（「已儲存 Saved」「未儲存 Unsaved」）。
7. 尊重 `prefers-reduced-motion`（時長全降為 0）。
8. **每個集合都包 ViewBar**（分組、排序、檢視方式）：列表、表格、關係、LIST／TABLE 欄位、「本場景出現」、專案列表、時間軸。
9. 介面文字繁中為主，英文專有名詞保留；中英之間一個半形空格；英文用 sentence case；按鈕與標籤不加句號。

## 8. 資料模型（由設計推導，供建表參考）

- **Project**：id、name（僅 App 內使用）、notes、cover、folder、目標（全書／每日／場景預設）、字數計算方式（字元／不含標點／英文詞）、備份設定、匯出設定（是否替換別名、預設別名策略、格式）、**Metadata**（title、author、language、publisher、series、identifier、rights、subjects）。專案名稱與書名是兩個欄位；專案不帶多語名稱。
- **EntryType**：id、name、顏色與形狀（五個內建類型；使用者可新增類型，形狀來源待決，見第 10 節）、slots[]（有序）。
- **Slot**：id、name、type ∈ {TEXT, LONG TEXT, NUMBER, DATE, SELECT, MULTI-SELECT, TAGS, RELATION, LIST, TABLE, IMAGE}、required、showInList、options（SELECT 選項；RELATION 的目標類型與單／多選；LIST 的項目結構；TABLE 的 columns[]，每欄本身是一種 Slot 類型；預設檢視）。
- **Entry**：id、typeId、slotValues{}、aliases[]（含一個 primary）、images[]。
- **Relation**：id、sourceEntryId、targetEntryId、kind（出身、隸屬、持有、同伴…）、**aliases[]（此關係下的別名；通常是來源條目在此關係中的稱呼）**。關係圖的邊、條目頁的關係表格、檢視器的關係清單都讀同一份資料。
- **Mention（稿件中的引用）**：存「entryId + aliasId」，不存顯示文字。aliasId 為空代表主要別名。編輯器顯示所選別名；**匯出時逐處替換**。AliasPicker 的選項 = 該條目別名 + 該條目各關係下的別名。
- **Event**：id、title、起訖日（點事件起訖相同）、laneId、participants[]（entryId）、locationEntryId、sceneId?（對應稿件）、description、image。未排程 = 沒有日期。
- **Manuscript**：Volume → Chapter → Scene；每個節點有字數；「本場景出現」由場景內的 Mention 彙總（次數 = 該場景引用次數）。
- 字數：場景字數即時計算；章、卷、全書為彙總；「今日」為當天累積。

## 9. 建議實作順序

1. Tauri + Vue 3 骨架、自訂標題列、`tokens.css`、字型打包、主題切換（含 `prefers-color-scheme`）。
2. 外殼元件：NavRail、StatusBar、可調整寬度的側欄與檢視面板。
3. 資料層（本機檔案 / SQLite 由作者決定）：Project、Entry、Slot、Relation、Mention。
4. 設定庫：類型側欄、條目列表、SlotField 全類型、欄位設計頁。
5. 寫作：章節樹、編輯器（引用 @、AliasPicker）、字數列、匯出時替換別名。
6. 關係圖、時間軸、概覽、指令面板。
7. 專案管理、專案設定、全域設定、空狀態、專注模式。
8. 在 Windows 與 Linux（WebKitGTK）實測：`text-wrap`、字型回退、拖曳區、視窗按鈕。

## 10. 未決與待實測

- **i18n 方案**（作者尚在思考）：目前只確定介面語言屬於全域設定、專案內容不帶多語名稱、寫作語言屬於專案中繼資料。字串資源格式與切換機制請先詢問作者再實作。
- 使用者自訂類型的形狀與顏色來源（目前五個內建類型為固定形狀）。
- 圖示集：畫板使用示意線稿，實作請換成 Lucide（語意相近者）；圖示名稱以當時版本為準。
- 本機儲存格式、同步與衝突處理（設計稿只有「已儲存／未儲存」）。
- 時間軸的「紀元」與日期格式（畫板用 Y412 這種示意格式）。
- 圖譜在大量節點下的版面與效能（畫板為 9 個節點）。
- WebKitGTK 實測：`text-wrap`、字型渲染、`backdrop` 效果（設計未使用 `backdrop-filter`）。
- 設計稿尚未涵蓋：事件獨立詳情頁、類型新增流程、匯出對話框、衝突解決、深色主題的逐頁人工檢視（token 已備齊）。

---

## 增補 v2：群組、設定繼承、時間軸尺度

### 1. 群組 Group 與設定繼承
- 資料模型：`Group { id, name, description, cover, entries[], events[], settings(partial) }`；`Project.groupId?`。群組擁有自己的設定庫 (DB)、時間軸與設定。
- 繼承鏈：**全域 → 群組 → 專案**，離專案最近的值優先；專案內的修改一律最先生效。
- 設定值以「稀疏覆寫 (sparse override)」儲存：只存有被覆寫的欄位；讀取時由專案往上找第一個有值的層級。
- UI：每個欄位右上角顯示狀態——`↓ {來源}`（繼承，唯讀，可按「覆寫」）、`● 已覆寫`（可按「還原」）。群組頁則顯示「群組預設 · N 覆寫」，N 為覆寫該欄位的專案數。
- 不繼承的欄位：專案名稱、備註、識別碼、專案位置。
- 導覽：進入群組時 navrail 為 概覽 / 設定庫 / 時間軸 / 專案 / 群組設定 / 全域設定；標題列以 GROUP 標籤標示群組範圍。
- 群組設定庫的條目可被群組內所有專案引用；刪除前須列出引用位置。**未決**：專案是否可對群組條目做「局部覆寫」。
- 頁面：Group、GroupDB、GroupTimeline、GroupSettings、Projects（分組顯示）、NewProject（群組選單）。

### 2. 時間軸
- 尺度：時 / 日 / 週 / 月 / 季 / 年（`seg_scale`）。事件需有「精度 precision」（年／月／日／時），顯示於檢視器。
- 新增事件四種方式：在軌道上拖曳區間（幽靈區間＋把手＋時長提示）、點擊建立時間點、在稿件選取文字後建立事件、右側表單。Enter 儲存、Esc 取消。
- 未排程事件放在底部「未排程匣」，拖到軌道即可排程。
- 頁面：Timeline（年尺度）、TimelineCreate（時尺度＋新增表單）。

### 3. 設定頁調整
- 專案資料夾欄位預設鎖定（唯讀）。解鎖需確認：「變更位置不會搬移既有檔案」。「瀏覽」按鈕於解鎖前為停用。
- 拼字檢查移至「編輯器」：全域 → 編輯器預設；專案 → 專案設定 · 編輯器（開關、檢查語言跟隨寫作語言、條目與別名自動加入詞典、專案詞典）。
- 專案設定拆為：一般 / 寫作與匯出（字數、別名與匯出、中繼資料）/ 編輯器。

---

## 增補 v3（更正，以此節為準；與 v2 衝突處以本節為準）

1. **繼承範圍只限世界設定**：設定庫 (DB) 條目與時間軸事件。**設定 (Settings) 完全不繼承、不覆寫**——專案設定、群組設定、全域設定彼此獨立。v2 中所有「設定繼承」的描述作廢。
2. **全域不是繼承層級**。繼承鏈只有 群組 → 專案；專案內的修改優先。
3. 繼承粒度：群組條目／事件在專案內可「逐欄覆寫」。UI 標記：`↓ {群組}`（繼承，唯讀，可按「覆寫」）、`● 已覆寫`（可按「還原」）；條目列表以「↓ 群組」「● 覆寫」標示來源；別名也分「群組」與「本專案」。時間軸上群組事件以 `↓`、已覆寫以 `●` 標示。頁面：EntryInherited、Timeline。群組設定頁只含名稱／簡介／封面、成員專案、共用規則（新增條目與事件的預設範圍）、解散群組。
4. **字數僅統計，不設目標**：移除全書／每日／場景目標、進度條與目標線；設定僅保留計算方式與顯示開關。
5. **介面語言 (i18n)**：全域設定可選「主要語言」與「次要語言」，介面標籤同時顯示兩者（如「專案 Projects」）。只影響介面文字，不影響稿件、條目或任何設定；稿件的寫作語言屬專案中繼資料，與此無關。
6. **圖片佔位 (Image placeholder)**：未設定圖片時自動收合為 12px 圓點，滑鼠移入或取得鍵盤焦點時展開為原尺寸（疊加於上層，不推擠版面，200ms ease-out；`prefers-reduced-motion` 時無動畫）。已設定圖片時正常顯示。CSS 類別：`.nl-img` / `.nl-img-b` / `.nl-img-in`（見 canvas 頁面的 helmet 樣式）。

---

## 增補 v4（實作期間的決定，以此節為準；與前面衝突處以本節為準）

實作到「設定庫」為止時作者確認的決定。詳細的修正清單見 `PLAN-fixes-round2.md`。

1. **儲存單位是資料夾**：每個專案與每個群組都是一個資料夾，內含 `novelink.db` 與 `assets/`。應用層的 `app.db`（App 設定目錄）只是快取（已知專案、群組、全域設定），以檔案內部的 `meta.id` 為鍵，不是資料來源。資料夾搬移後以 id 找回，不會產生重複。
2. **代號 Handle 與別名**：每個條目有一個**全域唯一的代號**（`@Test`），專案與其群組之間也不可重複；別名是這個條目的「名稱」，可帶一個選用的「鍵」（條目內唯一）。稿件以代號引用，主要別名是預設名稱，帶鍵的別名可另外選用（`@代號.鍵` 為暫定語法，最終語法在「寫作」里程碑決定）。改名稱不改代號。群組事後新增與專案條目相同的代號時，不報錯，專案條目顯示「代號衝突」。
3. **別名自動儲存**：別名每個動作立即生效，沒有草稿與「儲存」；標題列的「儲存」只屬於「資料」分頁。
4. **關係可為雙向**：雙向關係同時出現在兩個條目；A↔B 與 B↔A 視為同一筆；關係別名分「本端」與「對方」兩側。群組的關係在專案裡唯讀，以「↓ 群組」標示。
5. **錯誤與通知只顯示在狀態列最右側**：單行、數秒後自動消失（錯誤較久）、可點擊清除；不新增頁面元素、不使用彈出視窗。欄位保留 `aria-invalid` 與邊框；表單在按下送出時才回報第一個問題。
6. **建立專案或群組不會自動開啟**，只更新清單；「搜尋子目錄」會掃描整個資料夾樹並登記找到的專案與群組（不開啟、不更新最近開啟時間）。
7. **右側面板平常隱藏**，只有有內容或在全域設定開啟「常駐」時才顯示。
8. **專案與群組版本切換**：在同一視窗換檔；有對應條目就跳到同一個條目，沒有就回整個設定庫。群組視窗切回專案時，成員專案多於一個會顯示選單。
9. **內建類型附帶少量預設欄位**（所有類型有「簡介」，角色另有「全名」「年齡」），只影響新建的檔案；沒有欄位時資料欄位頁顯示引導。
10. **數量顯示**：分組標題與類型側欄顯示總數與繼承數（箭頭與繼承數放在同一個小元素內）。群組類型以文字標籤「群組 Group」標示。
11. **關係表格與出現章節頁只有一種檢視**，不放檢視切換（分組與排序保留）。
12. **多實例**：同一專案可被多個視窗或行程同時開啟（SQLite WAL、立即交易、遷移在交易內重新讀版本號）。所有 Tauri 指令不阻塞主執行緒。

仍未決：時間軸曆法與紀元、關係圖在大量節點下的版面、稿件內 `@` 引用的最終語法、圖片匯入。
