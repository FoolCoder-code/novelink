import { PRIMARY_KEY, SECONDARY_KEY } from '@/i18n/language'
import { buildSampleWorld, type WorldScope } from './fixtures'
import { HANDLERS, UNSUPPORTED } from './handlers'
import { createInvoke, installTauriInternals } from './tauri'

export interface MockParams {
  scope: WorldScope
  empty: boolean
  theme: 'light' | 'dark'
  lang: 'zh' | 'zh+en' | 'en'
  fontBase: string | null
  key: string | null
  clickText: string | null
}

/** Reads the harness switches. Returns null unless `?mock` is present. */
export function parseMockParams(search: string): MockParams | null {
  const params = new URLSearchParams(search)
  if (!params.has('mock')) return null
  const lang = params.get('lang')
  return {
    scope: params.get('kind') === 'group' ? 'group' : 'project',
    empty: params.get('empty') === '1',
    theme: params.get('theme') === 'dark' ? 'dark' : 'light',
    lang: lang === 'en' || lang === 'zh+en' ? lang : 'zh',
    fontBase: params.get('fontBase'),
    key: params.get('key'),
    clickText: params.get('clickText'),
  }
}

function setStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage can be blocked: the page then uses its defaults */
  }
}

function applyLanguage(lang: MockParams['lang']): void {
  setStored(PRIMARY_KEY, lang === 'en' ? 'en' : 'zh-Hant')
  setStored(SECONDARY_KEY, lang === 'zh+en' ? 'en' : 'off')
}

async function loadFonts(fontBase: string): Promise<void> {
  const base = fontBase.replace(/\/$/, '')
  const style = document.createElement('style')
  style.textContent = `@font-face { font-family: "Departure Mono"; src: url("${base}/DepartureMono-Regular.woff2") format("woff2"); font-weight: 400; font-display: block; }`
  document.head.append(style)
  try {
    const response = await fetch(`${base}/noto-sans-tc/wght.css`)
    const css = (await response.text())
      .replaceAll("'Noto Sans TC Variable'", "'Noto Sans TC'")
      .replaceAll('url(./files/', `url(${base}/noto-sans-tc/files/`)
    const sans = document.createElement('style')
    sans.textContent = css
    document.head.append(sans)
  } catch {
    /* fonts missing: the page falls back to system fonts */
  }
}

/** Runs one key combo or clicks one button after the page has rendered. */
function scheduleActions(params: MockParams): void {
  const waitFor = (ready: () => HTMLElement | null, then: (el: HTMLElement) => void) => {
    let tries = 0
    const timer = setInterval(() => {
      const el = ready()
      tries++
      if (el || tries > 100) {
        clearInterval(timer)
        if (el) setTimeout(() => then(el), 400)
      }
    }, 100)
  }
  if (params.clickText) {
    const text = params.clickText
    waitFor(
      () => [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.includes(text)) ?? null,
      (el) => el.click(),
    )
  }
  if (params.key) {
    const key = params.key.split('+').pop() ?? ''
    const ctrlKey = params.key.includes('mod')
    waitFor(
      () => document.querySelector('#app > *'),
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true })),
    )
  }
}

/**
 * Installs the sample-world IPC when the page was opened with `?mock` in a Vite dev server.
 * Returns false and changes nothing otherwise, including inside the Tauri app.
 */
export function installDevMock(search: string, target: Window = window): boolean {
  if (!import.meta.env.DEV) return false
  if ('__TAURI_INTERNALS__' in target) return false
  const params = parseMockParams(search)
  if (!params) return false
  applyLanguage(params.lang)
  setStored('novelink.theme', params.theme)
  const world = buildSampleWorld(params.scope, params.empty ? 'empty' : 'full')
  installTauriInternals(target as unknown as Record<string, unknown>, createInvoke(HANDLERS, world, UNSUPPORTED))
  if (params.fontBase) void loadFonts(params.fontBase)
  scheduleActions(params)
  return true
}
