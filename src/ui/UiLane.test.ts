import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import UiLane from './UiLane.vue'

const view = { start: 0, pxPerUnit: 4 }
const events = [
  { id: 'a', at: 31, name: '圍城開始', date: '01/05' },
  { id: 'b', at: 89, name: '關稅調整', date: '02/28' },
  { id: 'c', at: 92, name: '與海關署衝突', date: '03/02', selected: true, conflict: true },
  { id: 'd', at: 104, name: '倉庫之夜', date: '03/14' },
]
const mountLane = (overrides = {}) =>
  mount(UiLane, { props: { name: '主線', color: '#e8483a', events, view, width: 484, ...overrides } })

describe('UiLane', () => {
  it('is a row that names its lane for the runner, and is not a component compared by size', () => {
    const wrapper = mountLane()
    expect(wrapper.attributes('data-lane')).toBe('主線')
    expect(wrapper.attributes('data-ui')).toBeUndefined()
    expect(wrapper.text()).toContain('主線')
  })

  it('draws one marker per event, at its date, in the lane colour and shape', () => {
    const markers = mountLane({ shape: 'circle' }).findAll('[data-ui="marker"]')
    expect(markers.map((m) => m.attributes('data-at'))).toEqual(['31', '89', '92', '104'])
    for (const marker of markers) {
      expect(marker.attributes('data-shape')).toBe('circle')
      expect(marker.attributes('style')).toContain('#e8483a')
    }
  })

  it('names each marker with its event and date for assistive tech', () => {
    const labels = mountLane().findAll('[data-ui="marker"]').map((m) => m.attributes('aria-label'))
    expect(labels[0]).toContain('圍城開始')
    expect(labels[0]).toContain('01/05')
  })

  it('writes each event name and date under its marker', () => {
    const text = mountLane().text()
    expect(text).toContain('與海關署衝突')
    expect(text).toContain('03/14')
  })

  it('gives events that are close together different tiers, so their names do not collide', () => {
    const tiers = mountLane().findAll('[data-tier]').map((n) => Number(n.attributes('data-tier')))
    expect(tiers[0]).toBe(0)
    expect(tiers[1]).toBe(0)
    expect(tiers[2]).toBeGreaterThan(tiers[1])
    expect(new Set(tiers).size).toBeGreaterThan(1)
  })

  it('shows the selection and a conflict on the marker', () => {
    const marker = mountLane().findAll('[data-ui="marker"]')[2]
    expect(marker.attributes('aria-current')).toBe('true')
    expect(marker.find('.ui-marker__mark').exists()).toBe(true)
  })

  it('has no pulse unless asked', () => {
    expect(mountLane().find('[data-ui="pulse"]').exists()).toBe(false)
  })

  it('draws the pulse under the markers when asked', () => {
    const wrapper = mountLane({ pulse: true })
    expect(wrapper.find('[data-ui="pulse"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-peak-at]')).toHaveLength(4)
  })

  it('is a panning viewport', () => {
    expect(mountLane().find('[data-pannable]').exists()).toBe(true)
  })
})
