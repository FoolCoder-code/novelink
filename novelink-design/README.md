# Novelink — Design package

先讀 `HANDOFF.md`（最後的「增補 v3」優先於 v2）。

- `tokens.css` / `bundle.css`：實作用樣式（淺色預設＋深色）；`fonts/` 內為 Departure Mono。
- `pages/*.dc.html`：22 個頁面的參考實作（1440×900，行內樣式＋token）。可直接用瀏覽器開啟（`pages/ds/novelink/` 已含 tokens.css 與 Departure Mono）。`<script src="./support.js">` 是設計畫布的執行檔，頁面渲染不需要它，缺少時瀏覽器會忽略。
- `fonts/noto-sans-tc/`、`fonts/noto-serif-tc/`：Noto Sans / Serif TC 可變字型（woff2，依 unicode-range 分片，SIL OFL 1.1，來自 fontsource）。`wght.css` 的 family 名稱為 `Noto Sans TC Variable` / `Noto Serif TC Variable`，請在實作時把 `--font-sans`、`--font-serif` 指向這兩個名稱。
- `screenshots/*.png`：各頁渲染結果（淺色）。
- `design-system/`：元件 README 與 preview、tokens.json。

已知限制：圖示為暫代（Lucide 風格）；`--scrim` 僅存在於 tokens.css；未驗證 WebKitGTK `text-wrap`；深色主題未逐頁檢查。
