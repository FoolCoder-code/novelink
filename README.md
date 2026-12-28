# Novelink

English | [繁體中文](README.zh-TW.md)

## About

Novelink is a desktop writing workbench for long-form novelists. Write your scenes, keep a database of characters, places and things, plan events on timelines with your own calendars, and see how everything connects, all in one place.

- **Writing.** Volumes, chapters and scenes. `{{mentions}}` link the text to database entries, so a renamed character is renamed everywhere, and `{{entry.field}}` shows the value of one of the entry's fields.
- **Database.** Your own entry types and fields, relations between entries, and the names each one goes by.
- **Timeline.** Lanes of events on custom calendars, with links that move related events together.
- **Graph.** Entries and relations as an interactive map.
- **Your files.** Projects are folders on your computer. Groups share a world between several projects, and a project can join, leave or change its group.

Windows and Linux. Traditional Chinese and English.

## Screenshots

![Writing a scene with mentions](.github/screenshots/en/writing.webp)

![An entry in the database](.github/screenshots/en/database.webp)

![Events on a custom calendar](.github/screenshots/en/timeline.webp)

![The relationship graph](.github/screenshots/en/graph.webp)

## Download

Get the latest version from [Releases](https://github.com/FoolCoder-code/novelink/releases):

- Windows: the `x64-setup.exe` installer
- Linux: the `.AppImage`

Novelink checks for updates after it starts and installs a new version when you choose to restart. See [CHANGELOG.md](CHANGELOG.md) for what changed.

## Development

Built with Tauri 2, Vue 3, TypeScript, Pinia, Vue Router and SQLite.

### Requirements

- Node.js and pnpm
- Rust (stable)
- Linux only: the [Tauri system dependencies](https://v2.tauri.app/start/prerequisites/) (WebKitGTK 4.1)

### Quick start

```sh
pnpm install
pnpm tauri dev
```

### Commands

| Task | Command |
|---|---|
| Run the app | `pnpm tauri dev` |
| Typecheck | `pnpm typecheck` |
| Test frontend | `pnpm test` |
| Test Rust | `cargo test --manifest-path src-tauri/Cargo.toml` |
| Build frontend | `pnpm build` |
| Package the app | `pnpm tauri build` |
| Release | Set the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, rename `## Unreleased` in `CHANGELOG.md` to `## vX.Y.Z`, then push the tag `vX.Y.Z` |

### Layout

- `src/` Vue app (components, router, stores, views)
- `src-tauri/` Rust shell
- `.github/workflows/release.yml` builds, signs and drafts a release for each version tag

## Security

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## License

Novelink is free software under the [GNU General Public License v3.0 or later](LICENSE). You may use, change and share it, and anything you share that is built from it must stay under the same license. The bundled fonts keep their own licenses (SIL Open Font License), next to them in `src/assets/fonts/`.
