import { createPinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import WordBar from './WordBar.vue'

const counts = {
  scene: { words: 4860, all: 5230 },
  chapter: { words: 12480, all: 13410 },
  book: { words: 38210, all: 41050 },
}

describe('WordBar', () => {
  it('shows the without-punctuation figure first and the with-punctuation figure after it, for each level', () => {
    const wrapper = mount(WordBar, { props: counts, global: { plugins: [createPinia()] } })
    const text = wrapper.text()
    expect(text).toContain('4,860')
    expect(text).toContain('5,230')
    expect(text).toContain('12,480')
    expect(text).toContain('13,410')
    expect(text).toContain('38,210')
    expect(text).toContain('41,050')
    expect(text.indexOf('4,860')).toBeLessThan(text.indexOf('5,230'))
    expect(text.indexOf('5,230')).toBeLessThan(text.indexOf('12,480'))
    expect(text.indexOf('12,480')).toBeLessThan(text.indexOf('38,210'))
  })

  it('has no target, progress, today or reading-time figures', () => {
    const wrapper = mount(WordBar, {
      props: { scene: { words: 0, all: 0 }, chapter: { words: 0, all: 0 }, book: { words: 0, all: 0 } },
      global: { plugins: [createPinia()] },
    })
    expect(wrapper.text()).not.toMatch(/今日|目標|進度|約|分鐘|已選|Today|Goal|progress|min/)
    expect(wrapper.findAll('progress, [role="progressbar"]')).toHaveLength(0)
  })
})
