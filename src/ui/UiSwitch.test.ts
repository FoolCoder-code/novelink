import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import UiSwitch from './UiSwitch.vue'

describe('UiSwitch', () => {
  it('is a checkbox with the switch role that marks its kind for the runner', () => {
    const wrapper = mount(UiSwitch)
    expect(wrapper.element.tagName).toBe('INPUT')
    expect(wrapper.attributes('type')).toBe('checkbox')
    expect(wrapper.attributes('role')).toBe('switch')
    expect(wrapper.attributes('data-ui')).toBe('switch')
  })

  it.each([true, false])('shows the model value %s', (value) => {
    expect((mount(UiSwitch, { props: { modelValue: value } }).element as HTMLInputElement).checked).toBe(value)
  })

  it('emits a boolean when it is turned on and off', async () => {
    const wrapper = mount(UiSwitch, { props: { modelValue: false, 'onUpdate:modelValue': (v: boolean) => void wrapper.setProps({ modelValue: v }) } })
    await wrapper.get('input').setValue(true)
    await wrapper.get('input').setValue(false)
    expect(wrapper.emitted('update:modelValue')).toEqual([[true], [false]])
  })

  it('can be disabled', () => {
    expect(mount(UiSwitch, { props: { disabled: true } }).attributes('disabled')).toBeDefined()
  })

  it('passes id and aria attributes on to the input', () => {
    const wrapper = mount(UiSwitch, { attrs: { id: 'pulse', 'aria-describedby': 'hint' } })
    expect(wrapper.attributes('id')).toBe('pulse')
    expect(wrapper.attributes('aria-describedby')).toBe('hint')
  })

  it('is labelled by a label that points at its id', () => {
    const wrapper = mount(
      { components: { UiSwitch }, template: '<div><label for="pulse">脈衝線</label><UiSwitch id="pulse" /></div>' },
      { attachTo: document.body },
    )
    expect((wrapper.get('label').element as HTMLLabelElement).control).toBe(wrapper.get('input').element)
    wrapper.unmount()
  })

  it('keeps a state class that comes from outside', () => {
    expect(mount(UiSwitch, { attrs: { class: 'is-hover' } }).classes()).toContain('is-hover')
  })

  it('shows off again when the owner does not accept the change', async () => {
    // The owner keeps modelValue false, as a failed save does.
    const wrapper = mount(UiSwitch, { props: { modelValue: false }, attachTo: document.body })
    const input = wrapper.get('input').element as HTMLInputElement
    input.checked = true
    await wrapper.get('input').trigger('change')
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')).toEqual([[true]])
    expect(input.checked).toBe(false)
    wrapper.unmount()
  })
})
