import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseAppearance, useAppearanceStore } from '@/stores/appearance'
import GraphPerformanceSetting from './GraphPerformanceSetting.vue'
import { tipText } from '@/bodyPopups'

describe('GraphPerformanceSetting', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('is off by default, states the trade-off, and toggles the saved preference', async () => {
    const wrapper = mount(GraphPerformanceSetting)
    const toggle = wrapper.get('[role="switch"]')
    expect(toggle.attributes('aria-checked')).toBe('false')
    expect(wrapper.text() + tipText(wrapper)).toMatch(/省電/)
    expect(wrapper.text() + tipText(wrapper)).toMatch(/排得更開/)
    expect(tipText(toggle)).toMatch(/省電/)
    await toggle.trigger('click')
    expect(toggle.attributes('aria-checked')).toBe('true')
    expect(useAppearanceStore().state.graphPerformance).toBe(true)
    expect(JSON.parse(localStorage.getItem('novelink.appearance')!).graphPerformance).toBe(true)
  })

  it('ignores a saved value that is not a boolean', () => {
    expect(parseAppearance('{"graphPerformance":"yes"}').graphPerformance).toBe(false)
    expect(parseAppearance('{"graphPerformance":true}').graphPerformance).toBe(true)
  })
})
