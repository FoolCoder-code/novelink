import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it } from 'vitest'
import { useLanguageStore } from '@/stores/language'
import { useFontSizeStore } from '@/stores/fontSize'
import FontSizeSwitch from './FontSizeSwitch.vue'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  document.documentElement.style.removeProperty('--ui-scale')
  setActivePinia(createPinia())
  useLanguageStore()
})

const radios = (w: ReturnType<typeof mount>) => w.findAll('[role="radio"]')
const SRC = resolve(process.cwd(), 'src')

function readVueFile(): string {
  return readFileSync(resolve(SRC, 'components/settings/FontSizeSwitch.vue'), 'utf8')
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

/** Font-size values of every CSS rule whose font-family is the mono token. */
function monoSizes(css: string): string[] {
  return css
    .split('}')
    .filter((block) => /font-family:\s*var\(--font-mono\)/.test(block))
    .flatMap((block) => [...block.matchAll(/font-size:\s*([\d.]+px)/g)].map((m) => m[1]!))
}

describe('FontSizeSwitch', () => {
  it('renders five named radios in a labelled radiogroup, with the default checked', () => {
    const w = mount(FontSizeSwitch)
    expect(radios(w).map((r) => r.find('.nl-font-size__name').text())).toEqual([
      '小 Small',
      '預設 Default',
      '中 Medium',
      '大 Large',
      '特大 Extra large',
    ])
    expect(w.get('[role="radiogroup"]').attributes('aria-labelledby')).toBe('settings-font-size')
    expect(w.get('#settings-font-size').text()).toBe('介面縮放 Interface scale')
    expect(w.get('[role="radiogroup"]').attributes('aria-describedby')).toBe('settings-font-size-note')
    expect(w.get('#settings-font-size-note').text()).toBe('縮放整個介面 Scales the whole interface')
    expect(radios(w)[1]!.attributes('aria-checked')).toBe('true')
    expect(radios(w)[0]!.attributes('aria-checked')).toBe('false')
    expect(w.find('.nl-btn--primary').exists()).toBe(false)
  })

  it('shows each step as a percentage', () => {
    const w = mount(FontSizeSwitch)
    expect(w.findAll('.nl-font-size__percent').map((p) => p.text())).toEqual([
      '90%',
      '100%',
      '113%',
      '125%',
      '150%',
    ])
  })

  it('previews each step at its own size without touching the page zoom', () => {
    const w = mount(FontSizeSwitch)
    const sizes = w.findAll('.nl-font-size__sample').map((s) => s.attributes('style'))
    expect(sizes).toEqual([
      'font-size: 13.5px;',
      'font-size: 15px;',
      'font-size: 16.875px;',
      'font-size: 18.75px;',
      'font-size: 22.5px;',
    ])
    expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('1')
  })

  it('selecting an option applies it to <html> immediately', async () => {
    const w = mount(FontSizeSwitch)
    const store = useFontSizeStore()
    await radios(w)[4]!.trigger('click')
    expect(store.choice).toBe('extraLarge')
    expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('1.5')
    expect(radios(w)[4]!.attributes('aria-checked')).toBe('true')
    expect(radios(w)[1]!.attributes('aria-checked')).toBe('false')
  })

  it('arrow keys move the selection and wrap around', async () => {
    const w = mount(FontSizeSwitch)
    const store = useFontSizeStore()
    await radios(w)[1]!.trigger('keydown', { key: 'ArrowRight' })
    expect(store.choice).toBe('medium')
    await radios(w)[2]!.trigger('keydown', { key: 'ArrowDown' })
    expect(store.choice).toBe('large')
    await radios(w)[4]!.trigger('keydown', { key: 'ArrowRight' })
    expect(store.choice).toBe('small')
    await radios(w)[0]!.trigger('keydown', { key: 'ArrowLeft' })
    expect(store.choice).toBe('extraLarge')
    await radios(w)[4]!.trigger('keydown', { key: 'ArrowUp' })
    expect(store.choice).toBe('large')
  })

  it('ignores keys that are not arrows', async () => {
    const w = mount(FontSizeSwitch)
    await radios(w)[1]!.trigger('keydown', { key: 'a' })
    expect(useFontSizeStore().choice).toBe('default')
  })

  it('moves focus to the newly selected radio', async () => {
    const w = mount(FontSizeSwitch, { attachTo: document.body })
    await radios(w)[1]!.trigger('keydown', { key: 'ArrowRight' })
    await nextTick()
    expect(document.activeElement).toBe(radios(w)[2]!.element)
    w.unmount()
  })

  it('keeps the roving tabindex on the checked option', async () => {
    const w = mount(FontSizeSwitch)
    await radios(w)[3]!.trigger('click')
    expect(radios(w).map((r) => r.attributes('tabindex'))).toEqual(['-1', '-1', '-1', '0', '-1'])
  })

  it('shows the focus ring and honours reduced motion', () => {
    const css = readVueFile()
    expect(css).toMatch(/\.nl-font-size__option:focus-visible \{\s*outline:\s*2px solid var\(--focus-ring\)/)
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{[\s\S]*transition:\s*none/)
  })

  it('keeps mono text at 11px or 22px in the styles it touches', () => {
    const files = [
      ...walk(join(SRC, 'styles')).filter((file) => file.endsWith('.css')),
      resolve(SRC, 'components/settings/FontSizeSwitch.vue'),
    ]
    const sizes = files.flatMap((file) => monoSizes(readFileSync(file, 'utf8')))
    expect(sizes.length).toBeGreaterThan(0)
    expect(new Set(sizes)).toEqual(new Set(['11px']))
  })
})
