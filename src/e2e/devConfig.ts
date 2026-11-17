export interface TauriDevConfig {
  build?: { devUrl?: string }
  app?: { security?: { devCsp?: string } }
}

/** The part of a Tauri config that has to change to point the dev app at another dev-server port. */
export function devConfigPatch(config: TauriDevConfig, port: number): TauriDevConfig {
  const swap = (text: string) => text.replace(/localhost:\d+/g, `localhost:${port}`)
  const patch: TauriDevConfig = {}
  if (config.build?.devUrl) patch.build = { devUrl: swap(config.build.devUrl) }
  if (config.app?.security?.devCsp) patch.app = { security: { devCsp: swap(config.app.security.devCsp) } }
  return patch
}
