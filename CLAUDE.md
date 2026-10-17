# Novelink

Tauri 2 + Vue 3 (TypeScript, Pinia, Vue Router) desktop app for novelists. Targets Windows and Linux (WebKitGTK).

## Sources of truth

- Design: `novelink-design/HANDOFF.md`. Section "增補 v3" **overrides** v2.
- Tokens and `nl-` component styles: `src/styles/`. Copied from `novelink-design/`. Keep them in sync.
- Pages in `novelink-design/pages/*.dc.html` are references. Rewrite them as Vue SFCs. Do not copy the markup.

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
- Wrap every collection in a ViewBar.
- Use semantic elements. Give every icon button an `aria-label`.
- Keep the 2px focus ring. Honor `prefers-reduced-motion`.
- Use only 11px and 22px for mono text.
- Never rely on `text-wrap`.
- Interface labels show two languages, for example "專案 Projects". Do not add an i18n framework or string-resource format until the author decides.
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

- Run every git operation as the repo's configured identity (`FoolCoder <flywing951226@gmail.com>`). Never override author or committer.
- Keep `docs/` internal. Never commit or push it.
- Never push. Never force-push. Sub-agents never merge: the lead merges audited `agent/*` branches into `main` locally, with the author's approval.

## Workflow

- The lead agent splits each goal into small tasks. Each task touches its own files.
- The lead agent gives every task to a Haiku sub-agent. The lead writes **no** feature code. The lead audits and fixes sub-agent output.
- Ask the advisor (Opus) before a plan and before you declare done. Ask it again when stuck.

## Sub-agents

- Give each sub-agent **one** task.
- Each sub-agent works in its own worktree on its own branch `agent/<task-slug>` and commits there only.
- Commit often: after each small component or step, not once per feature. Each commit builds and passes tests.
- A sub-agent reports the branch name and the verification result.

## Open decisions

Ask the author before you implement: timeline calendar and eras, graph layout at scale.

## Done when

- `pnpm typecheck` and `pnpm test` pass.
- `cargo check` passes if you touched `src-tauri/`.
- Report any rule you could not satisfy.
