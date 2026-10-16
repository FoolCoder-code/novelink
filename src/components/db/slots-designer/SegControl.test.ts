import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import SegControl from './SegControl.vue'

const items = [
  { value: 'a', label: 'A Alpha' },
  { value: 'b', label: 'B Beta' },
  { value: 'c', label: 'C Gamma' },
]

function radios(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAll('[role="radio"]')
}

describe('SegControl', () => {
  it('renders a named radiogroup with checked state and a single tab stop', () => {
    const wrapper = mount(SegControl, { props: { label: '數量 Count', items, modelValue: 'b' } })
    expect(wrapper.find('[role="radiogroup"]').attributes('aria-label')).toBe('數量 Count')
    expect(radios(wrapper).map((r) => r.attributes('aria-checked'))).toEqual(['false', 'true', 'false'])
    expect(radios(wrapper).map((r) => r.attributes('tabindex'))).toEqual(['-1', '0', '-1'])
  })

  it('uses the first radio as tab stop when the value is unknown', () => {
    const wrapper = mount(SegControl, { props: { label: 'x', items, modelValue: 'zzz' } })
    expect(radios(wrapper).map((r) => r.attributes('tabindex'))).toEqual(['0', '-1', '-1'])
  })

  it('emits the new value on click without mutating props', async () => {
    const wrapper = mount(SegControl, { props: { label: 'x', items, modelValue: 'a' } })
    await radios(wrapper)[2].trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['c']])
    expect(items[0]).toEqual({ value: 'a', label: 'A Alpha' })
  })

  it('moves with arrow keys and wraps at the ends', async () => {
    const wrapper = mount(SegControl, {
      props: { label: 'x', items, modelValue: 'a' },
      attachTo: document.body,
    })
    const r = radios(wrapper)
    await r[0].trigger('keydown', { key: 'ArrowLeft' })
    await r[0].trigger('keydown', { key: 'ArrowRight' })
    await r[1].trigger('keydown', { key: 'End' })
    expect(wrapper.emitted('update:modelValue')).toEqual([['c'], ['b'], ['c']])
    wrapper.unmount()
  })

  it('emits nothing when disabled', async () => {
    const wrapper = mount(SegControl, { props: { label: 'x', items, modelValue: 'a', disabled: true } })
    await radios(wrapper)[1].trigger('click')
    await radios(wrapper)[1].trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(radios(wrapper).every((r) => r.attributes('disabled') !== undefined)).toBe(true)
  })
})
