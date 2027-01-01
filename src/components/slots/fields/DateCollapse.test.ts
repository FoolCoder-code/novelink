import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import DateCollapse from './DateCollapse.vue'

function mountCollapse(props: Partial<{ name: string; summary: string; required: boolean }> = {}) {
  return mount(DateCollapse, {
    props: { name: '出生 Born', summary: 'Y3 · 5月 · 12日', ...props },
    slots: { default: '<p class="picker">picker</p>' },
  })
}

describe('DateCollapse', () => {
  it('starts collapsed and renders no picker', () => {
    const wrapper = mountCollapse()
    expect(wrapper.get('button').attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('.picker').exists()).toBe(false)
  })

  it('shows the name and the summary in the toggle', () => {
    const button = mountCollapse({ required: true }).get('button')
    expect(button.text()).toContain('出生 Born')
    expect(button.text()).toContain('Y3 · 5月 · 12日')
    expect(button.find('.dc__req').exists()).toBe(true)
  })

  it('scrolls the opened picker into view, only as far as needed', async () => {
    const scroll = vi.fn()
    HTMLElement.prototype.scrollIntoView = scroll
    const wrapper = mountCollapse()
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(scroll).toHaveBeenCalledOnce()
    expect(scroll.mock.contexts[0]).toBe(wrapper.get('.dc__panel').element)
    expect(scroll.mock.calls[0]![0]).toMatchObject({ block: 'nearest' })
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
  })

  it('expands the picker and points aria-controls at it', async () => {
    const wrapper = mountCollapse()
    await wrapper.get('button').trigger('click')
    const button = wrapper.get('button')
    expect(button.attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('.picker').element.parentElement?.id).toBe(button.attributes('aria-controls'))
  })

  it('collapses again on a second click', async () => {
    const wrapper = mountCollapse()
    await wrapper.get('button').trigger('click')
    await wrapper.get('button').trigger('click')
    expect(wrapper.get('button').attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('.picker').exists()).toBe(false)
  })
})
