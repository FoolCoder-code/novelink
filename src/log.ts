import { invoke } from '@tauri-apps/api/core'

type Level = 'info' | 'warn' | 'error'

// Numeric values of the log plugin's LogLevel enum.
const LEVEL_CODE: Record<Level, number> = { info: 3, warn: 4, error: 5 }

/** Sends the line to the app log file. Falls back to the console when the backend is absent. */
function forward(level: Level, message: string): void {
  const fallback = () => console[level](message)
  try {
    invoke('plugin:log|log', { level: LEVEL_CODE[level], message }).catch(fallback)
  } catch {
    fallback()
  }
}

export const logInfo = (message: string): void => forward('info', message)
export const logWarn = (message: string): void => forward('warn', message)
export const logError = (message: string): void => forward('error', message)
