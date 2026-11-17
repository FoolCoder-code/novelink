import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { pxAt } from './timelineMath'
import UiAxis from './UiAxis.vue'

const view = { start: 0, pxPerUnit: 4 }
const ticks = [
  { at: 0, label: '12 月', sub: '416' },
  { at: 31, label: '1 月', sub: '417' },
  { at: 62, label: '2 月' },
  { at: 90, label: '3 月' },
]

describe('UiAxis', () => {
  it('is a panning viewport that marks its kind for the runner', () => {
    const wrapper = mount(UiAxis, { props: { ticks, view, width: 484 } })
    expect(wrapper.attributes('data-ui')).toBe('axis')
    expect(wrapper.attributes('data-pannable')).toBeDefined()
    expect(wrapper.attributes('style')).toContain('width: 484px')
  })

  it('draws one tick line per tick at the place its date maps to', () => {
    const lines = mount(UiAxis, { props: { ticks, view, width: 484 } }).findAll('[data-tick]')
    expect(lines).toHaveLength(4)
    expect(lines.map((l) => l.attributes('data-at'))).toEqual(['0', '31', '62', '90'])
    expect(lines.map((l) => l.attributes('style'))).toEqual(ticks.map((t) => expect.stringContaining(`left: ${pxAt(t.at, view)}px`)))
  })

  it('writes the label of each tick and its second line when it has one', () => {
    const wrapper = mount(UiAxis, { props: { ticks, view, width: 484 } })
    expect(wrapper.text()).toContain('12 月')
    expect(wrapper.text()).toContain('416')
    expect(wrapper.text()).toContain('3 月')
  })

  it('moves every tick when the view moves', () => {
    const lines = mount(UiAxis, { props: { ticks, view: { start: 31, pxPerUnit: 4 }, width: 484 } }).findAll('[data-tick]')
    expect(lines[1].attributes('style')).toContain('left: 0px')
    expect(lines[0].attributes('style')).toContain('left: -124px')
  })
})
