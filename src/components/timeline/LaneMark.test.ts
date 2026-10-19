import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import LaneMark from './LaneMark.vue'

describe('LaneMark', () => {
  it('draws the lane shape in the lane color', () => {
    const wrapper = mount(LaneMark, { props: { lane: { origin: 'own', shape: 'hexagon', color: '#a1b2c3' } } })
    expect(wrapper.find('polygon').exists()).toBe(true)
    expect(wrapper.find('svg').attributes('style')).toContain('rgb(161, 178, 195)')
  })

  it('keeps the neutral circle for an own lane with no color', () => {
    const wrapper = mount(LaneMark, { props: { lane: { origin: 'own', shape: 'circle', color: null } } })
    expect(wrapper.find('circle').exists()).toBe(true)
    expect(wrapper.find('svg').attributes('style')).toContain('var(--ink-muted)')
  })

  it('keeps the folder outline for a group lane with no color', () => {
    const wrapper = mount(LaneMark, { props: { lane: { origin: 'group', shape: 'circle', color: null } } })
    expect(wrapper.find('.lane-mark').exists()).toBe(true)
    expect(wrapper.find('svg').exists()).toBe(false)
  })
})
