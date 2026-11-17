export interface TauriDevConfig {
  build?: { devUrl?: string }
  app?: { security?: { devCsp?: string }; windows?: Array<Record<string, unknown>> }
}

/** The part of a Tauri config that has to change to point the dev app at another dev-server port. */
export function devConfigPatch(config: TauriDevConfig, port: number, minWidth?: number): TauriDevConfig {
  const swap = (text: string) => text.replace(/localhost:\d+/g, `localhost:${port}`)
  const patch: TauriDevConfig = {}
  if (config.build?.devUrl) patch.build = { devUrl: swap(config.build.devUrl) }
  if (config.app?.security?.devCsp) patch.app = { security: { devCsp: swap(config.app.security.devCsp) } }
  // Only a test run lowers the window minimum, so narrow layouts can be driven. The product's own minimum is not touched.
  if (minWidth !== undefined && config.app?.windows?.length) {
    patch.app = { ...patch.app, windows: config.app.windows.map((w) => ({ ...w, minWidth })) }
  }
  return patch
}
