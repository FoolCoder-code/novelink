import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { NumberOptions } from '@/db/slots'
import type { FieldProps } from '../types'
import NumberField from './NumberField.vue'

const plain: NumberOptions = { integer: false, min: null, max: null, unit: null }

function mountField(props: Partial<FieldProps> = {}) {
  return mount(NumberField, { props: { modelValue: null, options: plain, inputId: 'n-1', ...props } })
}

describe('NumberField', () => {
  it('renders a decimal text input with the value', () => {
    const input = mountField({ modelValue: 27.5 }).find('input')
    expect(input.attributes('type')).toBe('text')
    expect(input.attributes('inputmode')).toBe('decimal')
    expect(input.element.value).toBe('27.5')
  })

  it('emits the parsed number', async () => {
    const wrapper = mountField()
    await wrapper.find('input').setValue('27')
    expect(wrapper.emitted('update:modelValue')).toEqual([[27]])
  })

  it('emits null for empty text', async () => {
    const wrapper = mountField({ modelValue: 3 })
    await wrapper.find('input').setValue('')
    expect(wrapper.emitted('update:modelValue')).toEqual([[null]])
  })

  it('keeps partial input and emits nothing for a lone minus sign', async () => {
    const wrapper = mountField()
    const input = wrapper.find('input')
    await input.setValue('-')
    expect(input.element.value).toBe('-')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(input.attributes('aria-invalid')).toBe('true')
  })

  it('keeps "1." and emits 1', async () => {
    const wrapper = mountField()
    const input = wrapper.find('input')
    await input.setValue('1.')
    expect(input.element.value).toBe('1.')
    expect(wrapper.emitted('update:modelValue')).toEqual([[1]])
    expect(input.attributes('aria-invalid')).toBeUndefined()
  })

  it('rejects text that does not parse as a number', async () => {
    const wrapper = mountField()
    await wrapper.find('input').setValue('abc')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.find('input').attributes('aria-invalid')).toBe('true')
  })

  it('uses numeric input mode and rejects decimals when integer', async () => {
    const wrapper = mountField({ options: { ...plain, integer: true } })
    const input = wrapper.find('input')
    expect(input.attributes('inputmode')).toBe('numeric')
    await input.setValue('1.5')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(input.attributes('aria-invalid')).toBe('true')
    await input.setValue('12')
    expect(wrapper.emitted('update:modelValue')).toEqual([[12]])
  })

  it('emits a value outside min or max but marks it invalid without clamping', async () => {
    const wrapper = mountField({ options: { ...plain, min: 0, max: 100 } })
    const input = wrapper.find('input')
    await input.setValue('150')
    expect(wrapper.emitted('update:modelValue')).toEqual([[150]])
    expect(input.element.value).toBe('150')
    expect(input.attributes('aria-invalid')).toBe('true')
    await input.setValue('-5')
    expect(wrapper.emitted('update:modelValue')?.[1]).toEqual([-5])
    expect(input.attributes('aria-invalid')).toBe('true')
  })

  it('shows the unit as a suffix', () => {
    const wrapper = mountField({ options: { ...plain, unit: '歲' } })
    expect(wrapper.find('.nl-num__unit').text()).toBe('歲')
  })

  it('resyncs the text when the model changes from outside', async () => {
    const wrapper = mountField({ modelValue: 1 })
    await wrapper.setProps({ modelValue: 42 })
    expect(wrapper.find('input').element.value).toBe('42')
  })

  it('keeps partial text when the model echoes the same number', async () => {
    const wrapper = mountField({ modelValue: null })
    const input = wrapper.find('input')
    await input.setValue('1.')
    await wrapper.setProps({ modelValue: 1 })
    expect(input.element.value).toBe('1.')
  })

  it('uses inputId, readonly when disabled, and aria-invalid when invalid', () => {
    const input = mountField({ disabled: true, invalid: true }).find('input')
    expect(input.attributes('id')).toBe('n-1')
    expect(input.element.readOnly).toBe(true)
    expect(input.attributes('aria-disabled')).toBe('true')
    expect(input.attributes('aria-invalid')).toBe('true')
  })

  it('applies ariaLabel as aria-label only when provided', () => {
    expect(mountField({ ariaLabel: '年齡 Age' }).find('input').attributes('aria-label')).toBe('年齡 Age')
    expect(mountField().find('input').attributes('aria-label')).toBeUndefined()
  })
})
