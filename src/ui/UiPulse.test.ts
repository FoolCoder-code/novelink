import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { pxAt } from './timelineMath'
import UiPulse from './UiPulse.vue'

const view = { start: 0, pxPerUnit: 4 }
const peaks = [
  { at: 31, height: 20 },
  { at: 62, height: 30 },
  { at: 92, height: 24 },
]
const mountPulse = (overrides = {}) => mount(UiPulse, { props: { peaks, view, width: 484, height: 60, color: '#e8483a', ...overrides } })

describe('UiPulse', () => {
  it('is a decorative svg that marks its kind for the runner', () => {
    const wrapper = mountPulse()
    expect(wrapper.element.tagName.toLowerCase()).toBe('svg')
    expect(wrapper.attributes('aria-hidden')).toBe('true')
    expect(wrapper.attributes('data-ui')).toBe('pulse')
  })

  it('draws one peak per event on the top layer, named by the date it belongs to', () => {
    expect(mountPulse().findAll('[data-peak-at]').map((p) => p.attributes('data-at') ?? p.attributes('data-peak-at'))).toEqual(['31', '62', '92'])
  })

  it('puts the apex of each peak at the place its date maps to', () => {
    const peak = mountPulse().find('[data-peak-at="62"]')
    const apex = peak.attributes('points')!.split(' ')[1].split(',').map(Number)
    expect(apex[0]).toBe(pxAt(62, view))
  })

  it('stacks several layers, each with its own baseline', () => {
    const wrapper = mountPulse({ layers: 3 })
    expect(wrapper.findAll('.ui-pulse__base')).toHaveLength(3)
    expect(wrapper.findAll('.ui-pulse__peak')).toHaveLength(9)
  })

  it('draws four layers unless told otherwise', () => {
    expect(mountPulse().findAll('.ui-pulse__base')).toHaveLength(4)
  })

  it('draws only baselines when there are no events', () => {
    const wrapper = mountPulse({ peaks: [] })
    expect(wrapper.findAll('.ui-pulse__peak')).toHaveLength(0)
    expect(wrapper.findAll('.ui-pulse__base').length).toBeGreaterThan(0)
  })

  it('takes its colour from the lane', () => {
    expect(mountPulse({ color: '#3f7bf0' }).attributes('style')).toContain('--ui-pulse-color: #3f7bf0')
  })
})
