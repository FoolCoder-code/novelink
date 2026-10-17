import { createPinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import WordBar from './WordBar.vue'

describe('WordBar', () => {
  it('shows scene, chapter and book counts with thousands separators', () => {
    const wrapper = mount(WordBar, {
      props: { scene: 4860, chapter: 12480, book: 38210 },
      global: { plugins: [createPinia()] },
    })
    const text = wrapper.text()
    expect(text).toContain('4,860')
    expect(text).toContain('12,480')
    expect(text).toContain('38,210')
    expect(text.indexOf('4,860')).toBeLessThan(text.indexOf('12,480'))
    expect(text.indexOf('12,480')).toBeLessThan(text.indexOf('38,210'))
  })

  it('has no target, progress or today figures', () => {
    const wrapper = mount(WordBar, {
      props: { scene: 0, chapter: 0, book: 0 },
      global: { plugins: [createPinia()] },
    })
    expect(wrapper.text()).not.toMatch(/今日|目標|進度|Today|Goal|progress/)
    expect(wrapper.findAll('progress, [role="progressbar"]')).toHaveLength(0)
  })
})
