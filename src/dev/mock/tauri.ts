import type { Handler, MockIpcError } from './handlers'
import type { SampleWorld } from './fixtures'

export type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>

/** Results for the plugin commands the app and @tauri-apps/api send. Anything else resolves to undefined. */
const PLUGIN_RESULTS: Record<string, unknown> = {
  'plugin:event|listen': 1,
  'plugin:dialog|open': null,
}

/** Routes each command to its fixture handler. Unknown commands reject with a message naming them. */
export function createInvoke(
  handlers: Record<string, Handler>,
  world: SampleWorld,
  unsupported: Record<string, string>,
): Invoke {
  return async (command, args = {}) => {
    if (command.startsWith('plugin:')) return PLUGIN_RESULTS[command]
    if (Object.hasOwn(unsupported, command)) {
      const error: MockIpcError = { code: 'invalid', message: `${command}: ${unsupported[command]}` }
      throw error
    }
    if (!Object.hasOwn(handlers, command)) {
      const error: MockIpcError = { code: 'invalid', message: `mock: no fixture handler for ${command}` }
      throw error
    }
    return handlers[command]!(args, world)
  }
}

/** The globals @tauri-apps/api reads: invoke, callbacks, the window label and the event plugin. */
export function installTauriInternals(target: Record<string, unknown>, invoke: Invoke, label = 'main'): void {
  let nextCallbackId = 1
  target.__TAURI_INTERNALS__ = {
    invoke,
    transformCallback: (callback?: (value: unknown) => void) => {
      const id = nextCallbackId++
      target[`_${id}`] = callback
      return id
    },
    metadata: { currentWindow: { label }, currentWebview: { windowLabel: label, label } },
    convertFileSrc: (path: string) => path,
  }
  target.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined }
}
