# Contributing

Thanks for helping with Novelink. This page says how to report a problem and how to send a change.

## Issues

- **A bug:** open an issue with the steps to reproduce it, what you expected, what happened, your system (Windows or Linux) and your Novelink version.
- **A feature or a larger change:** open an issue first, so we can agree on it before you write code.
- **A vulnerability:** do not open a public issue. See [SECURITY.md](SECURITY.md).

## Changes

1. Fork the repository and create a branch from `main`, named `type/short-description`, such as `fix/timeline-scroll`.
2. Match the code around your change. In particular:
   - Colors come from the CSS variables in `src/styles/tokens.css`, never hard-coded.
   - Interface text goes through `label(zh, en)`, with both languages inline.
   - Errors and notices show as one message in the status bar (`useToastStore`), never inline or in a popup.
   - Every Tauri command is `#[tauri::command(async)]`; a test checks it.
3. Add or update tests for what you change.
4. Add a line for your change under `## Unreleased` in [CHANGELOG.md](CHANGELOG.md), in English, under Added, Changed or Fixed.
5. Write commit messages as `type(scope): summary`, such as `fix(timeline): keep the axis aligned`. Types: `feat`, `fix`, `refactor`, `perf`, `docs`, `test`, `build`, `ci`, `chore`, `revert`.

A change to the project file format only appends a new `Step` in `src-tauri/src/db/schema.rs`. Never edit an earlier step.

## Checks

Run these before you open a pull request:

```sh
pnpm typecheck
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml
```

A pull request runs them on Linux too. The Rust tests are needed only when `src-tauri/` changed. See [README.md](README.md#development) for the setup.

## Pull requests

- Open the pull request against `main`.
- Describe what changed, why, and how you tested it. Add a screenshot for anything you can see.
- Keep one change per pull request.

## License

By contributing, you agree that your contribution is licensed under the [GNU General Public License v3.0 or later](LICENSE), the same as Novelink.
