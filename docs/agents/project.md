# Project

- Visibility: public (GPL-3.0-or-later)
- Base branch: main
- Remote: origin = github.com/FoolCoder-code/novelink
- Release: `v*` tags run `.github/workflows/release.yml`; notes come from `CHANGELOG.md`
- Build: `pnpm build`; `cargo check --manifest-path src-tauri/Cargo.toml`
- Test: `pnpm test`; `cargo test --manifest-path src-tauri/Cargo.toml`
- Typecheck: `pnpm typecheck`
- Done when: `pnpm typecheck` and `pnpm test` pass. `cargo check` passes if `src-tauri/` changed. Report any rule you could not satisfy.

