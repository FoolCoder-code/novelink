# Visual harness

Renders the real Vue pages with a sample world and compares them with the design boards in `novelink-design/screenshots/` (1440x900).

## Run

```sh
node scripts/visual/shots.mjs                 # starts vite on :1431, captures all routes
node scripts/visual/shots.mjs --url http://127.0.0.1:1420   # reuse a running dev server
node scripts/visual/shots.mjs --only overview,timeline-create --lang zh
node scripts/visual/compare.mjs               # side-by-side, heat map, out/report.md
```

Flags: `--theme light|dark`, `--lang zh|zh+en|en` (default `zh+en`, because the boards show both languages), `--budget <ms>`.
Environment: `CHROME_HEADLESS_SHELL` (binary path), `NOVELINK_DESIGN_DIR` (boards folder; by default found in the main checkout).

Output goes to `scripts/visual/out/` (git-ignored): `<route>.png`, `manifest.json` (URLs and console errors), `compare/<route>.side.png` (design | actual), `compare/<route>.diff.png` (heat map), `report.md` (worst first).

## Fixtures

- `src/dev/mock/fixtures.ts` builds the sample world 「灰港之夜」 in 「灰港宇宙」. Types, slots, entries, relations, manuscript, events, calendar, graph and registry are typed against `src/api/*`.
- `src/dev/mock/handlers.ts` answers every command in `src-tauri/src/lib.rs`. Writes succeed without changing the sample. Unknown commands reject with `mock: no fixture handler for <cmd>`.
- The mock loads only when the page URL has `?mock`, inside the Vite dev server (`import.meta.env.DEV`), and only when `window.__TAURI_INTERNALS__` is absent.
- Switches: `kind=group`, `theme=dark`, `lang=zh|zh+en|en`, `empty=1`, `key=mod+k` (press a key after mount), `clickText=...` (click the first button containing the text), `fontBase=...` (design fonts).

## Limits

- Chromium headless shell, not WebKitGTK. Text metrics and anti-aliasing differ from the Tauri app.
- Fonts: the app loads Noto Sans TC from Google Fonts, which is not reachable offline. The harness serves the design fonts from `novelink-design/fonts` instead. Departure Mono has no `@font-face` in the app's styles, so the mock adds one.
- The design boards are static images with their own sample numbers (for example 38,210 words). The fixture text is shorter, so counts differ.
- Designs with no route yet: Focus, SettingsEditor, SettingsWriting. Routes with `design: null` are captured but not compared.
- Tests: `pnpm test` covers the codec, diff, route table, report, fixtures, handler coverage against the Rust list, and the mock guard.
