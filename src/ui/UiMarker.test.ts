import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { pxAt } from './timelineMath'
import UiMarker from './UiMarker.vue'

const view = { start: 0, pxPerUnit: 4 }
const props = { at: 31, view, label: '受雇商會 · 12/01' }

describe('UiMarker', () => {
  it('is a button named by its label that marks its kind and date for the runner', () => {
    const wrapper = mount(UiMarker, { props })
    expect(wrapper.element.tagName).toBe('BUTTON')
    expect(wrapper.attributes('type')).toBe('button')
    expect(wrapper.attributes('aria-label')).toBe('受雇商會 · 12/01')
    expect(wrapper.attributes('data-ui')).toBe('marker')
    expect(wrapper.attributes('data-at')).toBe('31')
  })

  it('sits where its date maps to', () => {
    expect(mount(UiMarker, { props }).attributes('style')).toContain(`left: ${pxAt(31, view)}px`)
  })

  it('has no number or text inside', () => {
    expect(mount(UiMarker, { props }).text()).toBe('')
  })

  it('is a square unless its lane says otherwise', () => {
    expect(mount(UiMarker, { props }).attributes('data-shape')).toBe('square')
  })

  it.each(['square', 'circle', 'diamond', 'triangle', 'hexagon'] as const)('takes the lane shape %s', (shape) => {
    expect(mount(UiMarker, { props: { ...props, shape } }).attributes('data-shape')).toBe(shape)
  })

  it('takes its colour from the lane', () => {
    expect(mount(UiMarker, { props: { ...props, color: '#3f7bf0' } }).attributes('style')).toContain('--ui-marker-color: #3f7bf0')
  })

  it('shows it is selected to assistive tech and to styling', () => {
    const wrapper = mount(UiMarker, { props: { ...props, selected: true } })
    expect(wrapper.attributes('aria-current')).toBe('true')
    expect(wrapper.classes()).toContain('is-selected')
    expect(mount(UiMarker, { props }).attributes('aria-current')).toBeUndefined()
  })

  it('shows a conflict as a small mark on the marker, declared as layering', () => {
    const mark = mount(UiMarker, { props: { ...props, conflict: true } }).find('.ui-marker__mark')
    expect(mark.exists()).toBe(true)
    expect(mark.attributes('data-layered')).toBeDefined()
    expect(mark.attributes('aria-hidden')).toBe('true')
    expect(mount(UiMarker, { props }).find('.ui-marker__mark').exists()).toBe(false)
  })

  it('reacts to a click', async () => {
    const onClick = vi.fn()
    await mount(UiMarker, { props, attrs: { onClick } }).trigger('click')
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('keeps a state class that comes from outside', () => {
    expect(mount(UiMarker, { props, attrs: { class: 'is-hover' } }).classes()).toContain('is-hover')
  })
})
