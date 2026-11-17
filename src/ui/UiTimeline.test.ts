import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import UiTimeline from './UiTimeline.vue'

const view = { start: 0, pxPerUnit: 4 }
const ticks = [
  { at: 0, label: '12 月' },
  { at: 31, label: '1 月' },
]
const lanes = [
  { id: 'main', name: '主線', color: '#e8483a', events: [{ id: 'a', at: 10, name: '甲', date: '12/11' }] },
  { id: 'tide', name: '潮汐', color: '#3f7bf0', events: [{ id: 'b', at: 31, name: '乙', date: '01/01' }] },
]
const mountTimeline = (overrides = {}) => mount(UiTimeline, { props: { ticks, lanes, view, width: 484, ...overrides } })

describe('UiTimeline', () => {
  it('is one scope for the runner, with the axis and one row per lane', () => {
    const wrapper = mountTimeline()
    expect(wrapper.attributes('data-timeline')).toBeDefined()
    expect(wrapper.attributes('data-ui')).toBeUndefined()
    expect(wrapper.findAll('[data-ui="axis"]')).toHaveLength(1)
    expect(wrapper.findAll('[data-lane]')).toHaveLength(2)
  })

  it('shares one view between the axis and every lane', () => {
    const wrapper = mountTimeline()
    const tick = wrapper.get('[data-tick][data-at="31"]').attributes('style')
    const marker = wrapper.get('[data-ui="marker"][data-at="31"]').attributes('style')
    expect(tick).toContain('left: 124px')
    expect(marker).toContain('left: 124px')
  })

  it('passes the pulse switch to every lane', () => {
    expect(mountTimeline().findAll('[data-ui="pulse"]')).toHaveLength(0)
    expect(mountTimeline({ pulse: true }).findAll('[data-ui="pulse"]')).toHaveLength(2)
  })
})
