import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { useLanguageStore } from '@/stores/language'
import StatusBar from './StatusBar.vue'

const items = [
  { id: 'scene', label: '本場景', value: '4,860 字' },
  { id: 'chapter', label: '本章', value: '12,480' },
]

beforeEach(() => {
  setActivePinia(createPinia())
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
})
