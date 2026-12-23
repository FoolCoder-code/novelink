# Novelink

Desktop writing workbench for long-form novelists. Write, organize a world database, plan a timeline and explore relationships in one place. Windows and Linux; Traditional Chinese and English.

## Download

Get the latest version from [Releases](https://github.com/FoolCoder-code/novelink/releases):

- Windows: the `x64-setup.exe` installer
- Linux: the `.AppImage`

Novelink checks for updates after it starts and installs a new version when you choose to restart. See [CHANGELOG.md](CHANGELOG.md) for what changed and [SECURITY.md](SECURITY.md) to report a vulnerability.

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
| Release | Set the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, add a `## vX.Y.Z` section to `CHANGELOG.md`, then push the tag `vX.Y.Z` |

## Layout

- `src/` Vue app (components, router, stores, views)
- `src-tauri/` Rust shell
- `.github/workflows/release.yml` builds, signs and drafts a release for each version tag

## License

Novelink is free software under the [GNU General Public License v3.0 or later](LICENSE). You may use, change and share it, and anything you share that is built from it must stay under the same license. The bundled fonts keep their own licenses (SIL Open Font License), next to them in `src/assets/fonts/`.
