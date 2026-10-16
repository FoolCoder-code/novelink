import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { FieldProps } from '../types'
import LongTextField from './LongTextField.vue'

function mountField(props: Partial<FieldProps> = {}) {
  return mount(LongTextField, { props: { modelValue: '', options: {}, inputId: 'l-1', ...props } })
}

describe('LongTextField', () => {
  it('renders a textarea with at least three rows', () => {
    const wrapper = mountField({ modelValue: '第一行\n第二行' })
    const area = wrapper.find('textarea')
    expect(area.classes()).toContain('nl-input')
    expect(Number(area.attributes('rows'))).toBeGreaterThanOrEqual(3)
    expect(area.element.value).toBe('第一行\n第二行')
  })

  it('emits the typed string', async () => {
    const wrapper = mountField()
    await wrapper.find('textarea').setValue('段落')
    expect(wrapper.emitted('update:modelValue')).toEqual([['段落']])
  })

  it('grows to the content height on input', async () => {
    const wrapper = mountField({ modelValue: 'a' })
    const area = wrapper.find('textarea')
    Object.defineProperty(area.element, 'scrollHeight', { configurable: true, value: 120 })
    await area.setValue('a\nb\nc\nd\ne')
    expect(area.element.style.height).toBe('120px')
  })

  it('uses inputId, readonly when disabled, and aria-invalid when invalid', () => {
    const area = mountField({ disabled: true, invalid: true }).find('textarea')
    expect(area.attributes('id')).toBe('l-1')
    expect(area.element.readOnly).toBe(true)
    expect(area.attributes('aria-disabled')).toBe('true')
    expect(area.attributes('aria-invalid')).toBe('true')
  })

  it('applies ariaLabel as aria-label only when provided', () => {
    expect(mountField({ ariaLabel: '摘要 Summary' }).find('textarea').attributes('aria-label')).toBe('摘要 Summary')
    expect(mountField().find('textarea').attributes('aria-label')).toBeUndefined()
  })
})
