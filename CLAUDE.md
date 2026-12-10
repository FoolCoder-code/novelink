# Novelink

Tauri 2 + Vue 3 (TypeScript, Pinia, Vue Router) desktop app for novelists. Targets Windows and Linux (WebKitGTK).

## Sources of truth

- Product: `PRODUCT.md`. Vocabulary: `GLOSSARY.md`.
- Design: `DESIGN.md`, once the UI rebuild writes it. Until then the current look is evidence only.
- `novelink-design/` is the earlier design. Treat it as an anti-reference, not a requirement.
- The bundled fonts stay: Noto Sans TC, Noto Serif TC, Departure Mono (`src/styles/fonts.css`).

## Commands

| Task | Command |
|---|---|
| Dev app | `pnpm tauri dev` |
| Typecheck | `pnpm typecheck` |
| Test | `pnpm test` |
| Build frontend | `pnpm build` |
| Check Rust | `cargo check --manifest-path src-tauri/Cargo.toml` |
| Test Rust | `cargo test --manifest-path src-tauri/Cargo.toml` |
| Debug in VS Code | F5 with "Tauri: debug (dev server + Rust)" (`.vscode/launch.json`) |

## Rules

- Use CSS variables from `tokens.css`. Never hard-code colors.
- Entity type = shape + text + color. Label text always uses `--ink`.
- Primary button text uses `--on-accent`. Allow one primary button per view.
- Build UI from shared components and layouts, from buttons and sliders up to page layouts such as sidebars. Reuse before you design. Give a page its own design only when it needs one.
- Use semantic elements. Give every icon button an `aria-label`.
- Motion is part of the design. A reduce-motion setting turns it down, and every animation obeys it.
- Labels go through `label(zh, en)` (`useLabel()` in components, `labelNow()` in stores) with inline pairs, for example `label('專案', 'Projects')`.
- Primary language defaults to 繁中; secondary defaults to off. No i18n library and no central dictionary.
- Settings never inherit. Only Group → Project inheritance exists, for DB entries and timeline events. Override per field.
- Entity types: shape and color are user-configurable.
- Write minimal comments. Limit each comment to 2-3 lines. Skip comments for trivial code.
- Word count only counts. Add no goals or progress bars.
- Local storage is **SQLite**. Each project and each group is a folder: `novelink.db` plus `assets/`. App-level state (known projects, groups, global settings) lives in `app.db` in the app config dir. It is a cache, keyed by the file's `meta.id`. Never treat it as the source of truth. Run it from the Rust side. Keep schema migrations in `src-tauri/`.
- Reads use the project's override first. If none exists, fall back to the group's value.
- Show every error and notice as ONE message at the right end of the status bar (`useToastStore`). Add no inline error elements and no popups. Fields keep `aria-invalid` and a border.
- An entry has a unique **handle** (`@handle`), unique across a project and its group. Aliases are names with an optional key. Use `db/handle.rs` and `src/db/handle.ts` for the rules.
- Open every write transaction with `db::tx::begin_write` and do validation reads inside it.
- Declare every Tauri command `#[tauri::command(async)]`. A test enforces it.
- Add a migration as a new `Step` in `schema.rs`. Never edit an earlier step.

## Git

- Keep `docs/` internal. Never commit or push it.

## Open decisions

Ask the author before you implement: timeline eras, graph layout at scale. Calendar is decided: rulesets.

## Done when

- `pnpm typecheck` and `pnpm test` pass.
- `cargo check` passes if you touched `src-tauri/`.
- Report any rule you could not satisfy.

## Agent skills

### Issue tracker

GitHub Issues of FoolCoder-code/novelink (`gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
