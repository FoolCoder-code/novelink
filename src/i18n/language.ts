export const PRIMARY_LANGUAGES = ['zh-Hant', 'en'] as const

export type PrimaryLanguage = (typeof PRIMARY_LANGUAGES)[number]
export type SecondaryLanguage = 'off' | PrimaryLanguage

export const DEFAULT_PRIMARY: PrimaryLanguage = 'zh-Hant'
export const DEFAULT_SECONDARY: SecondaryLanguage = 'off'

export const PRIMARY_KEY = 'novelink.primaryLanguage'
export const SECONDARY_KEY = 'novelink.secondaryLanguage'

/** A secondary equal to the primary counts as off. */
export function effectiveSecondary(primary: PrimaryLanguage, secondary: SecondaryLanguage): SecondaryLanguage {
  return secondary === primary ? 'off' : secondary
}

function pick(lang: PrimaryLanguage, zh: string, en: string): string {
  return lang === 'zh-Hant' ? zh : en
}

/** Primary text alone, or "primary secondary" when a secondary is active. */
export function composeLabel(zh: string, en: string, primary: PrimaryLanguage, secondary: SecondaryLanguage): string {
  const second = effectiveSecondary(primary, secondary)
  if (second === 'off') return pick(primary, zh, en)
  return `${pick(primary, zh, en)} ${pick(second, zh, en)}`
}

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function readPrimary(): PrimaryLanguage {
  const raw = readStored(PRIMARY_KEY)
  return (PRIMARY_LANGUAGES as readonly string[]).includes(raw ?? '') ? (raw as PrimaryLanguage) : DEFAULT_PRIMARY
}

export function readSecondary(): SecondaryLanguage {
  const raw = readStored(SECONDARY_KEY)
  if (raw === 'off' || (PRIMARY_LANGUAGES as readonly string[]).includes(raw ?? '')) return raw as SecondaryLanguage
  return DEFAULT_SECONDARY
}
