import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { ICON_STROKE, ICONS, type IconName } from './icons'
import UiIcon from './UiIcon.vue'

const names = Object.keys(ICONS) as IconName[]

describe('icon set', () => {
  it('has the icons the design uses', () => {
    for (const name of ['check', 'close', 'plus', 'minus', 'search', 'chevron-left', 'chevron-right', 'chevron-down', 'loader']) {
      expect(names).toContain(name)
    }
  })

  it('draws every icon with one stroke weight', () => {
    expect(ICON_STROKE).toBeGreaterThan(0)
    for (const name of names) {
      const svg = mount(UiIcon, { props: { name } }).element
      expect(svg.getAttribute('stroke-width'), name).toBe(String(ICON_STROKE))
    }
  })
})

describe('UiIcon', () => {
  it('is an svg that marks its kind and size for the runner', () => {
    const wrapper = mount(UiIcon, { props: { name: 'check' } })
    expect(wrapper.element.tagName.toLowerCase()).toBe('svg')
    expect(wrapper.attributes('data-ui')).toBe('icon')
    expect(wrapper.attributes('data-ui-size')).toBe('16')
  })

  it('takes a size', () => {
    const wrapper = mount(UiIcon, { props: { name: 'check', size: 20 } })
    expect(wrapper.attributes('width')).toBe('20')
    expect(wrapper.attributes('height')).toBe('20')
    expect(wrapper.attributes('data-ui-size')).toBe('20')
  })

  it('is hidden from assistive tech when it has no label', () => {
    const wrapper = mount(UiIcon, { props: { name: 'check' } })
    expect(wrapper.attributes('aria-hidden')).toBe('true')
    expect(wrapper.attributes('role')).toBeUndefined()
  })

  it('is an image with a name when it has a label', () => {
    const wrapper = mount(UiIcon, { props: { name: 'check', label: '已完成' } })
    expect(wrapper.attributes('role')).toBe('img')
    expect(wrapper.attributes('aria-label')).toBe('已完成')
    expect(wrapper.attributes('aria-hidden')).toBeUndefined()
  })

  it('uses the colour of its text', () => {
    expect(mount(UiIcon, { props: { name: 'check' } }).attributes('stroke')).toBe('currentColor')
  })
})
