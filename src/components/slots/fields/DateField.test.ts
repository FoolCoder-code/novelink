import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import type { DateValue } from '@/db/slots'
import type { FieldProps } from '../types'
import DateField from './DateField.vue'

beforeEach(() => {
  setActivePinia(createPinia())
})

function mountField(props: Partial<FieldProps> = {}) {
  return mount(DateField, { props: { modelValue: null, options: {}, inputId: 'd-1', ...props } })
}

function inputs(wrapper: ReturnType<typeof mountField>) {
  const [year, month, day] = wrapper.findAll('input')
  return { year, month, day }
}

describe('DateField', () => {
  it('renders year, month and day from the value', () => {
    const value: DateValue = { year: 1999, month: 3, day: 7 }
    const { year, month, day } = inputs(mountField({ modelValue: value }))
    expect(year.element.value).toBe('1999')
    expect(month.element.value).toBe('3')
    expect(day.element.value).toBe('7')
  })

  it('shows empty parts for a null value and the placeholders', () => {
    const { year, month, day } = inputs(mountField())
    expect(year.element.value).toBe('')
    expect(year.attributes('placeholder')).toBe('年 Y')
    expect(month.attributes('placeholder')).toBe('月 M')
    expect(day.attributes('placeholder')).toBe('日 D')
  })

  it('emits a full date', async () => {
    const wrapper = mountField()
    const { year, month, day } = inputs(wrapper)
    await year.setValue('2020')
    await month.setValue('5')
    await day.setValue('1')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([{ year: 2020, month: 5, day: 1 }])
  })

  it('emits a year-only date with null month and day', async () => {
    const wrapper = mountField()
    await inputs(wrapper).year.setValue('1850')
    expect(wrapper.emitted('update:modelValue')).toEqual([[{ year: 1850, month: null, day: null }]])
  })

  it('emits null when the year is cleared', async () => {
    const wrapper = mountField({ modelValue: { year: 2000, month: null, day: null } })
    await inputs(wrapper).year.setValue('')
    expect(wrapper.emitted('update:modelValue')).toEqual([[null]])
  })

  it('marks a day without a month as invalid and emits nothing', async () => {
    const wrapper = mountField()
    const { year, day } = inputs(wrapper)
    await year.setValue('2020')
    await day.setValue('4')
    expect(wrapper.emitted('update:modelValue')).toEqual([[{ year: 2020, month: null, day: null }]])
    expect(day.attributes('aria-invalid')).toBe('true')
  })

  it('marks an out-of-range month as invalid and emits nothing', async () => {
    const wrapper = mountField()
    const { year, month } = inputs(wrapper)
    await year.setValue('2020')
    await month.setValue('13')
    expect(wrapper.emitted('update:modelValue')).toHaveLength(1)
    expect(month.attributes('aria-invalid')).toBe('true')
  })

  it('marks an out-of-range day as invalid', async () => {
    const wrapper = mountField()
    const { year, month, day } = inputs(wrapper)
    await year.setValue('2020')
    await month.setValue('2')
    await day.setValue('32')
    expect(day.attributes('aria-invalid')).toBe('true')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([{ year: 2020, month: 2, day: null }])
  })

  it('marks the year invalid when a month is entered without a year', async () => {
    const wrapper = mountField()
    const { year, month } = inputs(wrapper)
    await month.setValue('5')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(year.attributes('aria-invalid')).toBe('true')
  })

  it('marks a non-numeric year invalid and emits nothing', async () => {
    const wrapper = mountField()
    const year = inputs(wrapper).year
    await year.setValue('二零')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(year.attributes('aria-invalid')).toBe('true')
  })

  it('resyncs the parts when the model changes from outside', async () => {
    const wrapper = mountField({ modelValue: { year: 1999, month: 3, day: 7 } })
    await wrapper.setProps({ modelValue: { year: 2001, month: null, day: null } })
    const { year, month, day } = inputs(wrapper)
    expect(year.element.value).toBe('2001')
    expect(month.element.value).toBe('')
    expect(day.element.value).toBe('')
  })

  it('wires the year to inputId and the others to suffixed ids with labels', () => {
    const { year, month, day } = inputs(mountField())
    expect(year.attributes('id')).toBe('d-1')
    expect(month.attributes('id')).toBe('d-1-month')
    expect(day.attributes('id')).toBe('d-1-day')
    expect(year.attributes('aria-label')).toBe('年 Year')
    expect(month.attributes('aria-label')).toBe('月 Month')
    expect(day.attributes('aria-label')).toBe('日 Day')
  })

  it('is readonly when disabled and marks all parts when invalid', () => {
    const { year, month, day } = inputs(mountField({ disabled: true, invalid: true }))
    for (const part of [year, month, day]) {
      expect(part.element.readOnly).toBe(true)
      expect(part.attributes('aria-disabled')).toBe('true')
      expect(part.attributes('aria-invalid')).toBe('true')
    }
  })

  it('derives the part labels from ariaLabel when provided', () => {
    const { year, month, day } = inputs(mountField({ ariaLabel: '出生 Born' }))
    expect(year.attributes('aria-label')).toBe('出生 Born 年 Year')
    expect(month.attributes('aria-label')).toBe('出生 Born 月 Month')
    expect(day.attributes('aria-label')).toBe('出生 Born 日 Day')
  })
})
