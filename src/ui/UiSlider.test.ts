import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import UiSlider from './UiSlider.vue'

describe('UiSlider', () => {
  it('is a range input that marks its kind for the runner', () => {
    const wrapper = mount(UiSlider)
    expect(wrapper.element.tagName).toBe('INPUT')
    expect(wrapper.attributes('type')).toBe('range')
    expect(wrapper.attributes('data-ui')).toBe('slider')
  })

  it('takes its range from min, max and step', () => {
    const wrapper = mount(UiSlider, { props: { min: 10, max: 40, step: 5 } })
    expect(wrapper.attributes('min')).toBe('10')
    expect(wrapper.attributes('max')).toBe('40')
    expect(wrapper.attributes('step')).toBe('5')
  })

  it('shows the model value', () => {
    expect((mount(UiSlider, { props: { modelValue: 30 } }).element as HTMLInputElement).value).toBe('30')
  })

  it('emits a number, not a string', async () => {
    const wrapper = mount(UiSlider, { props: { min: 0, max: 100 } })
    await wrapper.get('input').setValue('70')
    expect(wrapper.emitted('update:modelValue')).toEqual([[70]])
  })

  it('can be disabled', () => {
    expect(mount(UiSlider, { props: { disabled: true } }).attributes('disabled')).toBeDefined()
  })

  it('passes id and aria attributes on to the input', () => {
    const wrapper = mount(UiSlider, { attrs: { id: 'zoom', 'aria-label': '縮放', 'aria-valuetext': '100%' } })
    expect(wrapper.attributes('id')).toBe('zoom')
    expect(wrapper.attributes('aria-label')).toBe('縮放')
    expect(wrapper.attributes('aria-valuetext')).toBe('100%')
  })

  it('is labelled by a label that points at its id', () => {
    const wrapper = mount(
      { components: { UiSlider }, template: '<div><label for="zoom">縮放</label><UiSlider id="zoom" /></div>' },
      { attachTo: document.body },
    )
    expect((wrapper.get('label').element as HTMLLabelElement).control).toBe(wrapper.get('input').element)
    wrapper.unmount()
  })

  it('keeps a state class that comes from outside', () => {
    expect(mount(UiSlider, { attrs: { class: 'is-hover' } }).classes()).toContain('is-hover')
  })
})
