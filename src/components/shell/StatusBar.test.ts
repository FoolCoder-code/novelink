import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLanguageStore } from '@/stores/language'
import { recordSaved, resetSaveStamp } from '@/stores/saveStamp'
import StatusBar from './StatusBar.vue'

const items = [
  { id: 'scene', label: '本場景', value: '4,860 字' },
  { id: 'chapter', label: '本章', value: '12,480' },
]

beforeEach(() => {
  setActivePinia(createPinia())
  resetSaveStamp()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('StatusBar', () => {
  it('shows the saved text when saved', () => {
    const w = mount(StatusBar, { props: { saved: true } })
    expect(w.get('[role="status"]').text()).toBe('已儲存 Saved')
  })

  it('shows only the primary text when the secondary language is off', () => {
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    try {
      const w = mount(StatusBar, { props: { saved: true } })
      expect(w.get('[role="status"]').text()).toBe('Saved')
    } finally {
      language.setPrimary('zh-Hant')
      language.setSecondary('en')
    }
  })

  it('shows the unsaved text when not saved', () => {
    const w = mount(StatusBar, { props: { saved: false } })
    expect(w.get('[role="status"]').text()).toBe('未儲存 Unsaved')
  })

  it('shows no time before the first save of the session', () => {
    const w = mount(StatusBar, { props: { saved: true } })
    expect(w.get('[role="status"]').text()).toBe('已儲存 Saved')
  })

  it('shows the time of the last successful save', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 17, 9, 5))
    await recordSaved(Promise.resolve())
    vi.setSystemTime(new Date(2026, 9, 17, 14, 32))
    await recordSaved(Promise.resolve())
    const w = mount(StatusBar, { props: { saved: true } })
    expect(w.get('[role="status"]').text()).toBe('已儲存 Saved · 14:32')
    expect(w.get('time').text()).toBe('14:32')
  })

  it('keeps the unsaved text with the time while dirty', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 17, 9, 5))
    await recordSaved(Promise.resolve())
    const w = mount(StatusBar, { props: { saved: false } })
    expect(w.get('[role="status"]').text()).toBe('未儲存 Unsaved')
    expect(w.find('time').exists()).toBe(false)
  })

  it('renders each item label and value', () => {
    const w = mount(StatusBar, { props: { saved: true, items } })
    const text = w.text()
    for (const item of items) {
      expect(text).toContain(item.label)
      expect(text).toContain(item.value)
    }
  })

  it('renders the end slot', () => {
    const w = mount(StatusBar, {
      props: { saved: true },
      slots: { end: '<span class="end-probe">UTF-8</span>' },
    })
    expect(w.find('.end-probe').exists()).toBe(true)
    expect(w.find('.end-probe').text()).toBe('UTF-8')
  })

  it('uses a footer as the root element', () => {
    const w = mount(StatusBar, { props: { saved: true } })
    expect(w.element.tagName).toBe('FOOTER')
  })

  it('keeps each status item on one line and lets long bilingual items ellipsize', () => {
    expect(readRule('.nl-status__item')).toMatch(/white-space:\s*nowrap/)
    expect(readRule('.nl-status__item')).toMatch(/text-overflow:\s*ellipsis/)
    expect(readRule('.nl-status__item')).toMatch(/min-width:\s*0/)
    expect(readRule('.nl-status')).toMatch(/min-width:\s*0/)
  })
})

function readRule(selector: string): string {
  const css = readFileSync(resolve(process.cwd(), 'src/components/shell/StatusBar.vue'), 'utf8')
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}
