# Novelink

Desktop writing workbench for long-form novelists. Write, organize a world database, plan a timeline and explore relationships in one place. Windows and Linux; Traditional Chinese and English.

## Stack

Tauri 2, Vue 3, TypeScript, Pinia, Vue Router, SQLite.

## Requirements

- Node.js and pnpm
- Rust (stable)
- Linux only: the [Tauri system dependencies](https://v2.tauri.app/start/prerequisites/) (WebKitGTK 4.1)

## Quick start

```sh
pnpm install
pnpm tauri dev
```

## Commands

| Task | Command |
|---|---|
| Run the app | `pnpm tauri dev` |
| Typecheck | `pnpm typecheck` |
| Test frontend | `pnpm test` |
| Test Rust | `cargo test --manifest-path src-tauri/Cargo.toml` |
| Build frontend | `pnpm build` |
| Package the app | `pnpm tauri build` |

## Layout

- `src/` Vue app (components, router, stores, views)
- `src-tauri/` Rust shell
- `novelink-design/` design reference and tokens
