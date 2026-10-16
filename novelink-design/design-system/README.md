Novelink 是給長篇小說作者使用的桌面寫作工作台，涵蓋寫作（Writing）、設定庫（DB）、時間軸（Timeline）、關係圖（Node Graph）與專案管理（Project）。介面以 Windows 與 Linux 的 Tauri 桌面視窗為目標，語言為繁體中文與英文並行。

## 內容原則（Content fundamentals）

- 語氣平靜、像工具而非助理：用動詞開頭的短語，不使用驚嘆號與表情符號。
- 介面文字繁體中文為主，英文專有名詞與功能名保留原文。中英文之間保留一個半形空格：「新增 Entity」、「匯出 Markdown」。
- 英文介面用 sentence case（`New entry`），不用 Title Case。繁體中文不加句號於按鈕與標籤。
- 模組固定名稱：寫作 Writing、設定庫 DB、時間軸 Timeline、關係圖 Graph、專案 Projects。設定庫裡的單筆資料一律稱「條目」（entry），類別稱「類型」（type）。
- 狀態一律用文字說明，不只靠顏色：「已儲存 Saved」、「未儲存 Unsaved」、「衝突 Conflict」。
- 範例文案：`搜尋或輸入指令`、`新增條目`、`第 3 章 · 12,480 字`、`尚無事件。按 N 新增第一個事件。`

## 視覺基礎（Visual foundations）

**表面（Surfaces）。** 用四層暖灰明度階梯建立深度，而不是硬框線：`surface-0` 是側欄、導覽列、標題列與狀態列的底層；`surface-1` 是編輯器與畫布；`surface-2` 是卡片與面板；`surface-3` 是輸入框、彈出層與命令面板。層與層之間用 `shadow-sm`、`shadow-md`、`shadow-popover` 與 `border` 分隔。預設為淺色主題（`light`），同時提供深色主題（`dark`），兩者共用同一組 token 名稱。

**色彩。** 陶土色 Clay（`accent`）是品牌色，只用在主要按鈕、品牌標記與選取狀態的底色（`accent-tint`）。需要把 Clay 當文字或圖示時用 `accent-text`，因為 `accent` 本身在淺色表面上對比不足。主要按鈕上的文字一律用 `on-accent`（深色），不使用白字：白字對 Clay 只有約 3.1:1。懸停色 `accent-hover` 比 `accent` 更亮，原因同上。

**實體色（Entity colors）。** `entity-character`、`entity-location`、`entity-item`、`entity-faction`、`entity-event` 只做標記顏色（圖示、節點邊框、提及的底線），標籤文字永遠用 `ink`。每個類型必須同時帶有固定形狀與文字，不能只靠色相區分：角色＝圓、地點＝菱形、物品＝三角形、勢力＝六邊形、事件＝圓角方形。

**文字與字型（Type）。** 三種角色，不互換：
- `sans`（Noto Sans TC 優先）：介面文字，樣式 `ui-*`。
- `serif`（Noto Serif TC 優先）：編輯器內的稿件，樣式 `prose-*`。稿件不使用像素字型，長時間閱讀的可讀性優先。
- `mono`（Departure Mono 優先，後備 JetBrains Mono）：標籤、數字、時間軸刻度、狀態列、關係圖邊標籤，樣式 `mono-*`。數字一律加 `font-variant-numeric: tabular-nums`。
中文行高不低於 1.7（稿件 17px / 30px）。標題可加 `text-wrap: balance`、內文加 `text-wrap: pretty`，但這兩項依賴 WebView 版本，Linux 的 WebKitGTK 需實測；未支援時版面不得依賴它們。深色主題下，若使用可變字重字型，字重比淺色主題減輕約 40 單位（例如 500 → 460），補償亮字的視覺膨脹。

**間距與尺寸。** 4px 基準：`space-1`（4）到 `space-12`（48）。控制項高度只用 `control-xs`（24）、`control-sm`（28）、`control-md`（32，預設）、`control-lg`（40）。同一列的控制項必須取同一級高度。

**圓角。** 輸入框、按鈕、列表列用 `radius-md`；卡片、畫布、大按鈕用 `radius-lg`；命令面板與對話框用 `radius-xl`；膠囊型元件（分段控制、實體標籤、節點圓盤）用 `radius-full`。

**狀態。** 懸停：底色加深一層（`surface-0` 或 `accent-hover`）。選取：`accent-tint` 底色加 `accent-text` 文字，不使用側邊色條。焦點：2px 實線 `focus-ring`，外移 2px，任何元件都不得移除。停用：`ink-disabled` 文字與 `surface-0` 底色。按下：縮放至 0.98。

**動效（Motion）。** 時長 `--dur-fast` 60ms（圖示變色、按下）、`--dur-snap` 120ms（分段切換）、`--dur-base` 200ms（選單、折疊）、`--dur-sheet` 300ms（側欄、面板滑入）、`--dur-slow` 450ms（大面積轉場）。曲線 `--ease-out`、`--ease-snap`、`--ease-overshoot`（只用於節點懸停這類小幅彈性）。尊重 `prefers-reduced-motion`：將所有時長降為 0。

**可及性。** 所有文字顏色對其所在表面在兩個主題下都達 4.5:1 以上；控制項邊框、焦點環與實體標記達 3:1 以上。`ink-disabled` 與 `border` 為豁免項目，不得承載必要資訊。成功、警告、危險狀態一律搭配文字或圖示。

## 圖示（Iconography）

線條圖示，16px 或 18px 方格，描邊 1.5px，圓端點與圓角，顏色取 `currentColor`。圖示集建議使用 Lucide（ISC 授權）作為實作來源，本系統未內建圖示檔；元件預覽中的導覽圖示為示意用的簡化線稿，實作時以 Lucide 中語意相近的圖示替換（筆、資料庫、時間軸、分享節點、資料夾），圖示名稱以實作當下的 Lucide 版本為準。實體類型的形狀圖示（圓、菱形、三角形、六邊形、圓角方形）是本系統自有，12px 實心。

## 版面與外殼（Layout and shell）

應用程式外殼由上而下、由左而右：標題列 `titlebar-height`（36px）→ 導覽列 `navrail-width`（48px）→ 側欄（240 至 280px，可調整）→ 主區域 → 檢視面板（Inspector，320px）→ 狀態列 `statusbar-height`（24px）。最小視窗 960 × 600。Windows 與 Linux 使用自訂標題列（Tauri 關閉系統裝飾），拖曳區以 `data-tauri-drag-region` 標示，視窗按鈕固定 46px 寬；不使用 macOS 的紅黃綠按鈕與 46px 高的標題列。

## 資料與互動規則（Data and interaction rules）

- **導覽列順序。** 上半：概覽 Overview、寫作 Writing、設定庫 DB、時間軸 Timeline、關係圖 Graph；下半：專案 Projects、專案設定 Project settings、全域設定 Global settings。專案設定只管單一專案（名稱、中繼資料、字數、別名與匯出、備份）；介面語言、主題、強調色、快捷鍵屬於全域設定。
- **集合一律包 ViewBar。** 任何列表、表格、關係或欄位集合（LIST、TABLE、RELATION、「本場景出現」、專案列表、時間軸）都有分組、排序與檢視方式。
- **欄位類型（Slots）。** TEXT、LONG TEXT、NUMBER、DATE、SELECT、MULTI-SELECT、TAGS、RELATION、LIST、TABLE、IMAGE；類型徽章用 mono 11px 全大寫。RELATION 只能指向某個類型群組（例如「勢力」）。
- **別名（Alias）。** 條目有別名清單與一個主要別名；每條關係可另有「此關係下的別名」。稿件中的引用存為「條目 ＋ 所選別名」，由 AliasPicker 逐處指定，匯出時逐處替換，未指定則用主要別名。
- **圖片欄位。** 專案封面、條目肖像、事件與圖譜檢視器、圖片庫都使用 ImagePlaceholder；圖譜節點預設顯示類型字形，可在篩選面板開啟圖片。
- **字數。** 編輯區底部顯示本場景（含目標進度）、本章、全書、今日；側欄與概覽顯示全書目標進度。計算方式為專案設定。
- **中繼資料。** 書名、作者、寫作語言、出版者、系列、識別碼、版權、主題寫入匯出檔（如 EPUB），與專案名稱分開。

## 字型與實作（Implementation）

- Departure Mono 1.500 採 SIL OFL 授權，`fonts/DepartureMono-Regular.woff2` 已內建，`type.fonts` 已登記，授權全文在 `assets/Fonts/`。實作時把同一個 woff2 放入應用程式資源並以 `@font-face` 載入。它涵蓋拉丁、西里爾與希臘字母，不含中文；中文字元會落到 `mono` 字型堆疊中的 Noto Sans TC。字型來源建議的字級為 11px 的整數倍，所以 mono 樣式只用 11px 與 22px，不要使用 12、13、14px 等非整數倍。
- Noto Sans TC 與 Noto Serif TC 在預覽中經 Google Fonts 載入；桌面應用程式應改為隨安裝包內建，離線也能顯示。
- 將 `tokens.json` 轉成 CSS 自訂屬性：`:root, [data-theme="light"]` 與 `[data-theme="dark"]` 各一組，變數名稱即 token 名稱（例如 `--surface-1`、`--accent-text`、`--space-4`）。Vue 元件只引用變數，不寫死色碼。
- 元件的類別命名以 `nl-` 為前綴，對應 `components/bundle.css`；Vue 單檔元件可直接沿用這些樣式。
