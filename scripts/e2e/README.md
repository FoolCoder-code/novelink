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
