import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EffectiveRuleset } from '@/api/calendar'
import type { DateValue } from '@/db/slots'
import { useCalendarStore } from '@/stores/calendar'
import { useToastStore } from '@/stores/toast'
import type { FieldProps } from '../types'
import DateField from './DateField.vue'

const gregorian: EffectiveRuleset = { offsetHours: 0, yearHours: 0,
  id: 'gregorian',
  name: '公曆 Gregorian',
  hoursPerDay: 24,
  minutesPerHour: 60,
  leap: 'gregorian',
  origin: 'builtin',
  months: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].map((days, i) => ({ name: `${i + 1}月`, days })),
}

const fantasy: EffectiveRuleset = { offsetHours: 0, yearHours: 0,
  id: 'fantasy',
  name: 'Fantasy',
  hoursPerDay: 20,
  minutesPerHour: 50,
  leap: 'none',
  origin: 'project',
  months: Array.from({ length: 13 }, (_, i) => ({ name: `M${i + 1}`, days: 28 })),
}

beforeEach(() => {
  setActivePinia(createPinia())
  useCalendarStore().rulesets = [gregorian, fantasy]
})

function mountField(props: Partial<FieldProps> = {}) {
  return mount(DateField, { props: { modelValue: null, options: {}, inputId: 'd-1', ...props } })
}

const OFF = '不合曆法 Off calendar'
const MISSING = '曆法遺失 Calendar missing'

function mountWith(rulesetId: string, modelValue: DateValue) {
  return mountField({ options: { rulesetId }, modelValue })
}

function tagTexts(wrapper: ReturnType<typeof mountField>): string[] {
  return wrapper.findAll('.nl-date__tags .nl-tag').map((tag) => tag.text())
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

  it('tags an out-of-range month and still emits it', async () => {
    const wrapper = mountField()
    const { year, month } = inputs(wrapper)
    await year.setValue('2020')
    await month.setValue('13')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([{ year: 2020, month: 13, day: null }])
    expect(month.attributes('aria-invalid')).toBe('true')
    expect(tagTexts(wrapper)).toEqual([OFF])
  })

  it('tags an out-of-range day as invalid and still emits it', async () => {
    const wrapper = mountField()
    const { year, month, day } = inputs(wrapper)
    await year.setValue('2020')
    await month.setValue('2')
    await day.setValue('32')
    expect(day.attributes('aria-invalid')).toBe('true')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([{ year: 2020, month: 2, day: 32 }])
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

describe('DateField ruleset limits', () => {
  it('accepts Gregorian leap day only in leap years', () => {
    expect(tagTexts(mountWith('gregorian', { year: 2024, month: 2, day: 29 }))).toEqual([])
    expect(tagTexts(mountWith('gregorian', { year: 2000, month: 2, day: 29 }))).toEqual([])
    expect(tagTexts(mountWith('gregorian', { year: 2023, month: 2, day: 29 }))).toEqual([OFF])
    expect(tagTexts(mountWith('gregorian', { year: 1900, month: 2, day: 29 }))).toEqual([OFF])
  })

  it('accepts 13 months and 28 days on a fantasy calendar', () => {
    expect(tagTexts(mountWith('fantasy', { year: 1, month: 13, day: 28 }))).toEqual([])
    expect(tagTexts(mountWith('fantasy', { year: 1, month: 13, day: 29 }))).toEqual([OFF])
    expect(tagTexts(mountWith('fantasy', { year: 1, month: 14, day: 1 }))).toEqual([OFF])
  })

  it('offers the ruleset month names and the day limit for the chosen month', () => {
    const wrapper = mountWith('fantasy', { year: 1, month: 13, day: 1 })
    const names = wrapper.findAll('datalist option').map((option) => option.text())
    expect(names).toHaveLength(13)
    expect(names[12]).toBe('M13')
    expect(wrapper.find('#d-1-day').attributes('aria-description')).toBe('最多 28 日 Up to 28 days')
  })

  it('uses the leap-aware day limit for February', () => {
    const wrapper = mountWith('gregorian', { year: 2024, month: 2, day: 1 })
    expect(wrapper.find('#d-1-day').attributes('aria-description')).toBe('最多 29 日 Up to 29 days')
  })

  it('tags a value on load, not only after an input', () => {
    const wrapper = mountWith('fantasy', { year: 1, month: 14, day: 1 })
    expect(wrapper.find('#d-1-month').attributes('aria-invalid')).toBe('true')
  })

  it('checks the value on every change', async () => {
    const wrapper = mountWith('fantasy', { year: 1, month: 13, day: 28 })
    await wrapper.find('#d-1-day').setValue('29')
    expect(tagTexts(wrapper)).toEqual([OFF])
    await wrapper.find('#d-1-day').setValue('28')
    expect(tagTexts(wrapper)).toEqual([])
  })

  it('puts the violation details in the tag title and aria-description', async () => {
    const wrapper = mountWith('fantasy', { year: 1, month: 13, day: 29 })
    const tag = wrapper.find('.nl-date__tag--off')
    expect(tag.attributes('title')).toBe('日超出此月天數 Day beyond this month')
    expect(tag.attributes('aria-description')).toBe('日超出此月天數 Day beyond this month')
    expect(wrapper.find('#d-1-day').attributes('aria-invalid')).toBe('true')
  })

  it('does not add an inline error element for a violation', () => {
    const wrapper = mountWith('fantasy', { year: 1, month: 14, day: 1 })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.find('.nl-field__error, .nl-help--error').exists()).toBe(false)
  })

  it('falls back to Gregorian and tags a missing ruleset', () => {
    const wrapper = mountWith('deleted-group-ruleset', { year: 2023, month: 2, day: 29 })
    expect(tagTexts(wrapper)).toEqual([MISSING])
    expect(wrapper.find('.nl-date__tag--missing').exists()).toBe(true)
    expect(wrapper.find('#d-1-day').attributes('aria-invalid')).toBe('true')
  })

  it('treats an absent ruleset id as Gregorian without a tag', () => {
    expect(tagTexts(mountWith('gregorian', { year: 2024, month: 2, day: 29 }))).toEqual([])
    expect(tagTexts(mountField({ modelValue: { year: 2024, month: 2, day: 29 } }))).toEqual([])
  })

  it('shows no tag or validation before the rulesets have loaded', () => {
    useCalendarStore().rulesets = []
    const wrapper = mountWith('fantasy', { year: 1, month: 14, day: 1 })
    expect(tagTexts(wrapper)).toEqual([])
  })

  it('reports a failed ruleset load through the toast store', async () => {
    useCalendarStore().rulesets = []
    vi.spyOn(useCalendarStore(), 'load').mockRejectedValue(new Error('offline'))
    mountField()
    await Promise.resolve()
    await Promise.resolve()
    expect(useToastStore().current?.kind).toBe('error')
  })
})
