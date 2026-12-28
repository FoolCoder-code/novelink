import { call } from './ipc'

/** Turns the web view's spell checking on or off, in a language tag such as `en-US`. Needed on Linux only. */
export function setSpellChecking(enabled: boolean, language: string | null): Promise<void> {
  return call<void>('editor_spellcheck_set', { enabled, language })
}
