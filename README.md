# Novelink

## Troubleshooting

**Crash on Linux (Wayland + NVIDIA):** the app exits about one second after launch with
`Gdk-Message: Error 71 (Protocol error) dispatching to Wayland display` (WebKit bug 280210).

**Automatic behavior:** when the session is Wayland and `/proc/driver/nvidia` exists, Novelink
sets `__NV_DISABLE_EXPLICIT_SYNC=1` before WebKitGTK starts. If you already set any `WEBKIT_*`
or `__NV_*` variable, Novelink changes nothing.

**Escape hatch:** choose the renderer yourself with `NOVELINK_WEBKIT_RENDERER`:

- `native`: no workaround
- `nvsync`: `__NV_DISABLE_EXPLICIT_SYNC=1`
- `shm`: `WEBKIT_DMABUF_RENDERER_FORCE_SHM=1`
- `legacy`: `WEBKIT_DISABLE_DMABUF_RENDERER=1` (uses more CPU for repaints)

Unknown values are ignored and the automatic behavior applies.

```sh
NOVELINK_WEBKIT_RENDERER=shm pnpm tauri dev
```
