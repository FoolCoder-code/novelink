import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import UiSelect from './UiSelect.vue'

const options = '<option value="a">甲</option><option value="b">乙</option><option value="c" disabled>丙</option>'

describe('UiSelect', () => {
  it('is a native select that marks its kind for the runner', () => {
    const wrapper = mount(UiSelect, { slots: { default: options } })
    const select = wrapper.get('select')
    expect(select.attributes('data-ui')).toBe('select')
    expect(select.findAll('option')).toHaveLength(3)
  })

  it('shows the model value as the selected option', () => {
    const wrapper = mount(UiSelect, { props: { modelValue: 'b' }, slots: { default: options } })
    expect((wrapper.get('select').element as HTMLSelectElement).value).toBe('b')
  })

  it('emits the chosen value', async () => {
    const wrapper = mount(UiSelect, { slots: { default: options } })
    await wrapper.get('select').setValue('b')
    expect(wrapper.emitted('update:modelValue')).toEqual([['b']])
  })

  it('keeps a disabled option disabled', () => {
    const wrapper = mount(UiSelect, { slots: { default: options } })
    expect(wrapper.findAll('option')[2].attributes('disabled')).toBeDefined()
  })

  it('passes id and aria attributes on to the select', () => {
    const wrapper = mount(UiSelect, { attrs: { id: 'kind', 'aria-label': '類型' }, slots: { default: options } })
    expect(wrapper.get('select').attributes('id')).toBe('kind')
    expect(wrapper.get('select').attributes('aria-label')).toBe('類型')
  })

  it('is labelled by a label that points at its id', () => {
    const wrapper = mount(
      { components: { UiSelect }, template: `<div><label for="kind">類型</label><UiSelect id="kind">${options}</UiSelect></div>` },
      { attachTo: document.body },
    )
    expect((wrapper.get('label').element as HTMLLabelElement).control).toBe(wrapper.get('select').element)
    wrapper.unmount()
  })

  it('can be disabled', () => {
    expect(mount(UiSelect, { props: { disabled: true }, slots: { default: options } }).get('select').attributes('disabled')).toBeDefined()
  })

  it('marks an invalid choice for assistive tech and for styling', () => {
    const select = mount(UiSelect, { props: { invalid: true }, slots: { default: options } }).get('select')
    expect(select.attributes('aria-invalid')).toBe('true')
    expect(select.classes()).toContain('is-invalid')
  })

  it('keeps a state class that comes from outside on the select', () => {
    expect(mount(UiSelect, { attrs: { class: 'is-focus' }, slots: { default: options } }).get('select').classes()).toContain('is-focus')
  })
})
