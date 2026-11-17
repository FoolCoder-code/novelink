import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import UiIconButton from './UiIconButton.vue'

describe('UiIconButton', () => {
  it('is a button with the icon inside and the label as its name', () => {
    const wrapper = mount(UiIconButton, { props: { icon: 'plus', label: '新增事件' } })
    expect(wrapper.element.tagName).toBe('BUTTON')
    expect(wrapper.attributes('type')).toBe('button')
    expect(wrapper.attributes('aria-label')).toBe('新增事件')
    expect(wrapper.find('[data-ui="icon"]').exists()).toBe(true)
    expect(wrapper.attributes('data-ui')).toBe('icon-button')
  })

  it('shows no text of its own, so its name is the label', () => {
    expect(mount(UiIconButton, { props: { icon: 'plus', label: '新增事件' } }).text()).toBe('')
  })

  it('reacts to a click', async () => {
    const onClick = vi.fn()
    await mount(UiIconButton, { props: { icon: 'close', label: '關閉' }, attrs: { onClick } }).trigger('click')
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('does nothing when disabled', async () => {
    const onClick = vi.fn()
    const wrapper = mount(UiIconButton, { props: { icon: 'close', label: '關閉', disabled: true }, attrs: { onClick } })
    await wrapper.trigger('click')
    expect(wrapper.attributes('disabled')).toBeDefined()
    expect(onClick).not.toHaveBeenCalled()
  })

  it('keeps a state class that comes from outside', () => {
    expect(mount(UiIconButton, { props: { icon: 'close', label: '關閉' }, attrs: { class: 'is-hover' } }).classes()).toContain('is-hover')
  })
})
