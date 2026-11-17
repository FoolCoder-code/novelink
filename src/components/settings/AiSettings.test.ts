import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import AiSettings from './AiSettings.vue'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
})

describe('AiSettings', () => {
  it('opens on Advisor and moves to MCP with the arrow keys', async () => {
    const wrapper = mount(AiSettings, { attachTo: document.body })
    expect(wrapper.get('#settings-ai-panel-advisor').isVisible()).toBe(true)
    expect(wrapper.get('#settings-ai-panel-mcp').isVisible()).toBe(false)
    await wrapper.get('#settings-ai-tab-advisor').trigger('keydown', { key: 'ArrowRight' })
    await flushPromises()
    expect(wrapper.get('#settings-ai-tab-mcp').attributes('aria-selected')).toBe('true')
    expect(wrapper.get('#settings-ai-panel-mcp').isVisible()).toBe(true)
    expect(document.activeElement).toBe(wrapper.get('#settings-ai-tab-mcp').element)
  })

  it('is a tablist of the shared tabs', () => {
    const wrapper = mount(AiSettings)
    expect(wrapper.get('[role="tablist"]').attributes('data-ui')).toBe('tabs')
  })

  it('shows a not-active note in each sub-tab and no input fields', () => {
    const wrapper = mount(AiSettings)
    expect(wrapper.text().match(/尚未啟用 Not active yet/g)).toHaveLength(2)
    expect(wrapper.findAll('input, select, textarea')).toHaveLength(0)
  })
})
