import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { FieldProps } from '../types'
import TextField from './TextField.vue'

function mountField(props: Partial<FieldProps> = {}) {
  return mount(TextField, { props: { modelValue: '', options: {}, inputId: 'f-1', ...props } })
}

describe('TextField', () => {
  it('renders the string value in a text input', () => {
    const wrapper = mountField({ modelValue: '林默' })
    const input = wrapper.find('input')
    expect(input.attributes('type')).toBe('text')
    expect(input.attributes('data-ui')).toBe('input')
    expect(input.element.value).toBe('林默')
  })

  it('renders empty for a non-string value', () => {
    expect(mountField({ modelValue: null }).find('input').element.value).toBe('')
  })

  it('emits the typed string', async () => {
    const wrapper = mountField()
    await wrapper.find('input').setValue('船夫')
    expect(wrapper.emitted('update:modelValue')).toEqual([['船夫']])
  })

  it('uses inputId as the control id', () => {
    expect(mountField().find('input').attributes('id')).toBe('f-1')
  })

  it('is readonly and aria-disabled when disabled', () => {
    const input = mountField({ disabled: true }).find('input')
    expect(input.element.readOnly).toBe(true)
    expect(input.attributes('aria-disabled')).toBe('true')
  })

  it('sets aria-invalid when invalid', () => {
    const input = mountField({ invalid: true }).find('input')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(mountField().find('input').attributes('aria-invalid')).toBeUndefined()
  })

  it('applies ariaLabel as aria-label only when provided', () => {
    expect(mountField({ ariaLabel: '姓名 Name' }).find('input').attributes('aria-label')).toBe('姓名 Name')
    expect(mountField().find('input').attributes('aria-label')).toBeUndefined()
  })
})
