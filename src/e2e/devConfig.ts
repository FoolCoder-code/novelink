export interface TauriDevConfig {
  build?: { devUrl?: string }
  app?: { security?: { devCsp?: string } }
}

/** The part of a Tauri config that has to change to point the dev app at another dev-server port. */
export function devConfigPatch(_config: TauriDevConfig, _port: number): TauriDevConfig {
  return {}
}
