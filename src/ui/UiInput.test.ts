import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import UiInput from './UiInput.vue'

describe('UiInput', () => {
  it('is a text input that marks its kind for the runner', () => {
    const wrapper = mount(UiInput)
    expect(wrapper.element.tagName).toBe('INPUT')
    expect(wrapper.attributes('type')).toBe('text')
    expect(wrapper.attributes('data-ui')).toBe('input')
  })

  it('shows the model value', () => {
    expect((mount(UiInput, { props: { modelValue: '林默' } }).element as HTMLInputElement).value).toBe('林默')
  })

  it('emits what is typed', async () => {
    const wrapper = mount(UiInput)
    await wrapper.get('input').setValue('蘇晴')
    expect(wrapper.emitted('update:modelValue')).toEqual([['蘇晴']])
  })

  it('takes another input type', () => {
    expect(mount(UiInput, { props: { type: 'search' } }).attributes('type')).toBe('search')
  })

  it('passes id, placeholder and aria attributes on to the input', () => {
    const wrapper = mount(UiInput, { attrs: { id: 'name', placeholder: '姓名', 'aria-describedby': 'hint' } })
    expect(wrapper.attributes('id')).toBe('name')
    expect(wrapper.attributes('placeholder')).toBe('姓名')
    expect(wrapper.attributes('aria-describedby')).toBe('hint')
  })

  it('is labelled by a label that points at its id', () => {
    const wrapper = mount(
      { components: { UiInput }, template: '<div><label for="name">姓名</label><UiInput id="name" /></div>' },
      { attachTo: document.body },
    )
    const label = wrapper.get('label').element as HTMLLabelElement
    expect(label.control).toBe(wrapper.get('input').element)
    wrapper.unmount()
  })

  it('can be disabled', () => {
    expect(mount(UiInput, { props: { disabled: true } }).attributes('disabled')).toBeDefined()
  })

  it('marks an invalid value for assistive tech and for styling', () => {
    const wrapper = mount(UiInput, { props: { invalid: true } })
    expect(wrapper.attributes('aria-invalid')).toBe('true')
    expect(wrapper.classes()).toContain('is-invalid')
  })

  it('is not marked invalid by default', () => {
    expect(mount(UiInput).attributes('aria-invalid')).toBeUndefined()
  })

  it('keeps a state class that comes from outside', () => {
    expect(mount(UiInput, { attrs: { class: 'is-hover' } }).classes()).toContain('is-hover')
  })

  it('renders no error text of its own: errors go to the status bar', () => {
    expect(mount(UiInput, { props: { invalid: true } }).element.parentElement?.children).toHaveLength(1)
  })
})
