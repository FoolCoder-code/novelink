import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it, vi } from 'vitest'
import UiButton from './UiButton.vue'

describe('UiButton', () => {
  it('renders its slot inside a button that is type=button by default', () => {
    const wrapper = mount(UiButton, { slots: { default: '儲存' } })
    expect(wrapper.element.tagName).toBe('BUTTON')
    expect(wrapper.text()).toBe('儲存')
    expect(wrapper.attributes('type')).toBe('button')
  })

  it.each(['primary', 'secondary', 'ghost'] as const)('marks its kind and the %s variant for the runner', (variant) => {
    expect(mount(UiButton, { props: { variant } }).attributes('data-ui')).toBe(`button:${variant}`)
  })

  it('is secondary unless told otherwise', () => {
    expect(mount(UiButton).attributes('data-ui')).toBe('button:secondary')
  })

  it('reacts to a click', async () => {
    const onClick = vi.fn()
    await mount(UiButton, { attrs: { onClick } }).trigger('click')
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('does nothing when disabled', async () => {
    const onClick = vi.fn()
    const wrapper = mount(UiButton, { props: { disabled: true }, attrs: { onClick } })
    await wrapper.trigger('click')
    expect(wrapper.attributes('disabled')).toBeDefined()
    expect(onClick).not.toHaveBeenCalled()
  })

  it('does nothing while loading and tells assistive tech it is busy', async () => {
    const onClick = vi.fn()
    const wrapper = mount(UiButton, { props: { loading: true }, attrs: { onClick } })
    await wrapper.trigger('click')
    expect(wrapper.attributes('aria-busy')).toBe('true')
    expect(wrapper.attributes('disabled')).toBeDefined()
    expect(onClick).not.toHaveBeenCalled()
  })

  it('shows a loader icon while loading and none otherwise', () => {
    expect(mount(UiButton, { props: { loading: true } }).find('[data-ui="icon"]').exists()).toBe(true)
    expect(mount(UiButton).find('[data-ui="icon"]').exists()).toBe(false)
  })

  it('is not marked busy when it is not loading', () => {
    expect(mount(UiButton).attributes('aria-busy')).toBeUndefined()
  })

  it('lets a form submit it', () => {
    expect(mount(UiButton, { props: { type: 'submit' } }).attributes('type')).toBe('submit')
  })

  it('passes extra classes and attributes through', () => {
    const wrapper = mount(UiButton, { attrs: { class: 'is-hover', 'aria-label': '關閉' } })
    expect(wrapper.classes()).toContain('is-hover')
    expect(wrapper.attributes('aria-label')).toBe('關閉')
  })

  it('is a link to a route, looking the same, when it is given one', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/db/a', component: { template: '<i />' } }] })
    const wrapper = mount(UiButton, { props: { to: '/db/a' }, slots: { default: '回去' }, global: { plugins: [router] } })
    expect(wrapper.element.tagName).toBe('A')
    expect(wrapper.attributes('href')).toBe('/db/a')
    expect(wrapper.attributes('data-ui')).toBe('button:secondary')
    expect(wrapper.attributes('type')).toBeUndefined()
  })
})
