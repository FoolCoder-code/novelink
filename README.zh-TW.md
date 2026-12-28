# Novelink

[English](README.md) | 繁體中文

## 關於

Novelink 是給長篇小說作者的桌面寫作工具。寫場景、整理人物與地點等設定資料、用自訂曆法規劃時間軸上的事件，再看看這一切怎麼連在一起，全都在同一個地方。

- **寫作**：分卷、章、場景。用 `{{提及}}` 把文字連到設定庫的條目，人物改名時，文中各處跟著改。
- **設定庫**：自訂條目類型與欄位、條目之間的關係，以及每個條目的別名。
- **時間軸**：用自訂曆法排列多條軌道上的事件，相連的事件會一起移動。
- **關係圖**：把條目與關係畫成可以操作的圖。
- **檔案在你手上**：每個專案是你電腦裡的一個資料夾；群組讓多個專案共用同一套世界設定，專案可以加入、退出或更換群組。

支援 Windows 與 Linux，介面有繁體中文與英文。

## 截圖

![寫作頁與提及](.github/screenshots/zh-TW/writing.webp)

![設定庫的條目](.github/screenshots/zh-TW/database.webp)

![自訂曆法上的事件](.github/screenshots/zh-TW/timeline.webp)

![關係圖](.github/screenshots/zh-TW/graph.webp)

## 下載

到 [Releases](https://github.com/FoolCoder-code/novelink/releases) 下載最新版：

- Windows：`x64-setup.exe` 安裝檔
- Linux：`.AppImage`

Novelink 啟動後會檢查更新，你選擇重新啟動時才安裝新版。各版本的改動見 [CHANGELOG.md](CHANGELOG.md)（英文）。

## 開發

使用 Tauri 2、Vue 3、TypeScript、Pinia、Vue Router 與 SQLite。

### 需求

- Node.js 與 pnpm
- Rust（stable）
- 僅 Linux：[Tauri 系統相依套件](https://v2.tauri.app/start/prerequisites/)（WebKitGTK 4.1）

### 快速開始

```sh
pnpm install
pnpm tauri dev
```

### 指令

| 工作 | 指令 |
|---|---|
| 執行 app | `pnpm tauri dev` |
| 型別檢查 | `pnpm typecheck` |
| 前端測試 | `pnpm test` |
| Rust 測試 | `cargo test --manifest-path src-tauri/Cargo.toml` |
| 建置前端 | `pnpm build` |
| 打包 app | `pnpm tauri build` |
| 發行 | 在 `package.json`、`src-tauri/Cargo.toml` 與 `src-tauri/tauri.conf.json` 設定版本號，把 `CHANGELOG.md` 的 `## Unreleased` 改成 `## vX.Y.Z`，再推送標籤 `vX.Y.Z` |

### 目錄

- `src/`：Vue app（元件、路由、store、頁面）
- `src-tauri/`：Rust 外殼
- `.github/workflows/release.yml`：每個版本標籤會建置、簽名並建立發行草稿

## 安全性

回報漏洞的方式見 [SECURITY.md](SECURITY.md)（英文）。

## 授權

Novelink 是自由軟體，採用 [GNU 通用公共授權條款第 3 版或更新版本](LICENSE)（GPL-3.0-or-later）。你可以使用、修改與分享它；以它為基礎再分享出去的作品，也必須採用同樣的授權。內附的字型各自適用 SIL Open Font License，授權檔放在 `src/assets/fonts/` 裡。
