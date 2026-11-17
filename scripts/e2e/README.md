# E2E smoke harness (Linux)

Runs the debug build of Novelink under WebKitGTK through `tauri-driver`, inside a private Xvfb display. It checks that the app starts, lists the fixture project, loads entries, fonts, the timeline, a scene, and the settings tabs, then takes a screenshot of each main page.

## Requirements

- `pnpm`, `cargo`, Node.js 22.18 or later (the runner imports `.ts` helpers directly)
- `tar` with zstd support (`tar --zstd`)
- Network access to `archlinux.org` and `geo.mirror.pkgbuild.com`
- No `sudo`. Nothing is installed system-wide.

## Run

```sh
pnpm e2e                 # setup, debug build, fixture, smoke checks
pnpm e2e -- --skip-build # reuse the last debug binary
```

- Setup is idempotent. It skips anything already in `.e2e-tools/`.
- Exit code 0 means every check passed. The summary prints one line per check.
- Output: `scripts/e2e/out/report.json`, `scripts/e2e/out/screenshots/*.png`, `driver.log`, `fixture.log`.
- `CARGO_TARGET_DIR` is honored for the build and for finding the binary.

## What setup downloads

| Package | Provides | Source |
|---|---|---|
| `webkitgtk-6.0` | `WebKitWebDriver` | `geo.mirror.pkgbuild.com/extra/os/x86_64/` |
| `xorg-server-xvfb` | `Xvfb`, `xvfb-run` | same |
| `tauri-driver` 2.1.0 | `tauri-driver` | `cargo install --locked` into `.e2e-tools/cargo` |

Each archive is verified against the `%SHA256SUM%` in the repository database `extra.db`, fetched from the same mirror. The archlinux.org JSON API gives the file name but does not carry a sha256. The archive is kept only after it matches. The database is not signature-checked.

## Scenario runner

`pnpm e2e:ui` drives the real window with the dev binary and this checkout's Vite, so a frontend edit shows without a rebuild.

```sh
pnpm e2e:ui                      # build the dev binary, run every scenario
pnpm e2e:ui -- --skip-build      # reuse the last dev binary
pnpm e2e:ui -- --only pages      # one scenario
```

- The dev binary builds into `<target>/ui`, so it never overwrites the `pnpm e2e` binary. The first build compiles everything.
- Vite runs on port 1421 (`E2E_VITE_PORT` changes it) and the dev binary is built to load it, so the runner and `pnpm tauri dev` (port 1420) can run at the same time. After a `--skip-build` the runner checks the window really loaded its own port.
- A scenario is `scenarios/<name>.mjs` with `name` and `run(ctx)`. `ctx` has `go`, `click(text)`, `type`, `press`, `resize`, `shot`, `measure` and `check(label)`. Find controls by text, role or aria-label, never by a styling class.
- `check` measures every text and control element and fails on content cut by the edge of its box, a page that scrolls sideways, and a single-line control whose text wraps. Elements fully outside their box count as hidden. A box the user moves, such as a timeline axis, carries `data-pannable`; content cut by it is reachable, like content in a scroll box. There is no allow list.
- Shared components carry `data-ui="<kind>[:variant]"` (and `data-ui-size` when a kind has sizes). The runner compares height, padding, font size and radius among components of one kind and size.
- An overlap is a fault only when it looks wrong: two elements' text boxes collide, or a control is covered at its centre by something that draws (a fill, border, shadow, image or text). Content nobody sees does not count: a closed `<details>`, a transparent ancestor, an invisible hit area. An intentional overlap (a badge on a corner, a selection ring, a tooltip) is declared in the markup with `data-layered`; there is no list of selectors.
- `scenarios/gallery.mjs` opens the development gallery (`#/dev/ui`, dev server only), checks the bundled fonts load, and runs the layout checks in both themes at several widths.
- `scenarios/selftest.mjs` injects faults first. If the checks miss them, the real scenarios do not run.
- Output: `out/ui/report.json`, `out/ui/screenshots/`, `out/ui/facts/<label>.json`. Exit code 0 only when every step and check passed.
- `resize` fails when the window did not change. Below the window's `minWidth` the width stays at the minimum and the report marks it.

## Known limits

- WebKit cannot attach listeners before the first load. The CSP check starts after load and only sees violations from later navigation.
- `document.fonts.check` returns true for a family with no `@font-face`, so the serif check only proves no font load is pending. `Noto Serif TC` is not bundled.
- Drag is not tested. WebDriver pointer drag is unreliable in WebKit.
- The titlebar buttons are only clicked. Window-manager behavior is not asserted.
- Run under Wayland, the window can land on your real desktop. The runner removes `WAYLAND_DISPLAY` and forces X11 for the test stack.
- Under heavy load, WebDriver calls can time out. A check then fails and the run continues.
- Cleanup stops the process group it started, then stops any process still carrying this run's environment marker. It never matches processes by name. A run that leaves a process behind exits non-zero.

## Restore

Delete `.e2e-tools/` and `scripts/e2e/out/`. Nothing else on the machine changes.
