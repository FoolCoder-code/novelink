# Project

- Visibility: private
- Base branch: main
- Remote: origin = github.com/FoolCoder-code/novelink (private)
- Build: `pnpm build`; `cargo check --manifest-path src-tauri/Cargo.toml`
- Test: `pnpm test`; `cargo test --manifest-path src-tauri/Cargo.toml`
- Typecheck: `pnpm typecheck`
- Done when: `pnpm typecheck` and `pnpm test` pass. `cargo check` passes if `src-tauri/` changed. Report any rule you could not satisfy.

