import { createPinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import WordBar from './WordBar.vue'

const counts = {
  scene: { words: 4860, all: 5230 },
  chapter: { words: 12480, all: 13410 },
  saved: true,
}

describe('WordBar', () => {
  it('shows the without-punctuation figure first and the with-punctuation figure after it, for each level', () => {
    const wrapper = mount(WordBar, { props: counts, global: { plugins: [createPinia()] } })
    const text = wrapper.text()
    expect(text).toContain('4,860')
    expect(text).toContain('5,230')
    expect(text).toContain('12,480')
    expect(text).toContain('13,410')
    expect(text.indexOf('4,860')).toBeLessThan(text.indexOf('5,230'))
    expect(text.indexOf('5,230')).toBeLessThan(text.indexOf('12,480'))
  })

  it('puts the unit after every figure, and gives the accent to the scene figure alone', () => {
    const wrapper = mount(WordBar, { props: counts, global: { plugins: [createPinia()] } })
    const parts = wrapper.findAll('.nl-wordbar__count > span, .nl-wordbar__all > span').map((n) => n.text())
    expect(parts.filter((t) => /^[\d,]+$/.test(t))).toEqual(['4,860', '5,230', '12,480', '13,410'])
    parts.forEach((t, i) => { if (/^[\d,]+$/.test(t)) expect(parts[i + 1]).toMatch(/^字/) })
    expect(wrapper.findAll('.nl-wordbar__num--scene').map((n) => n.text())).toEqual(['4,860'])
  })

  it('tells whether the text is saved, and asks for focus mode and the history', async () => {
    const wrapper = mount(WordBar, { props: counts, global: { plugins: [createPinia()] } })
    expect(wrapper.text()).toContain('已儲存')
    await wrapper.setProps({ saved: false })
    expect(wrapper.text()).toContain('未儲存')
    for (const button of wrapper.findAll('button')) await button.trigger('click')
    expect([wrapper.emitted('focus'), wrapper.emitted('history')]).toEqual([[[]], [[]]])
  })

  it('has no target, progress, today or reading-time figures', () => {
    const wrapper = mount(WordBar, {
      props: { scene: { words: 0, all: 0 }, chapter: { words: 0, all: 0 }, saved: true },
      global: { plugins: [createPinia()] },
    })
    expect(wrapper.text()).not.toMatch(/今日|目標|進度|約|分鐘|已選|Today|Goal|progress|min/)
    expect(wrapper.findAll('progress, [role="progressbar"]')).toHaveLength(0)
  })
})
