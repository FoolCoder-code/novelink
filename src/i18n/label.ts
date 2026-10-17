import { useLanguageStore } from '@/stores/language'
import { composeLabel, readPrimary, readSecondary } from './language'

/** Non-reactive label for stores and toasts. Reads the saved language choice. */
export function labelNow(zh: string, en: string): string {
  return composeLabel(zh, en, readPrimary(), readSecondary())
}

/** Reactive label for components. Call in setup; the returned function tracks the language store. */
export function useLabel() {
  const language = useLanguageStore()
  return (zh: string, en: string) => composeLabel(zh, en, language.primary, language.secondary)
}
