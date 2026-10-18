import { createPinia, setActivePinia } from 'pinia'
import { mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import type { EffectiveRuleset } from '@/api/calendar'
import type { DateRangeValue } from '@/db/slots'
import { useCalendarStore } from '@/stores/calendar'
import { useToastStore } from '@/stores/toast'
import type { FieldProps } from '../types'
import DateRangeField from './DateRangeField.vue'

const gregorian: EffectiveRuleset = {
  id: 'gregorian',
  name: '公曆 Gregorian',
  hoursPerDay: 24,
  minutesPerHour: 60,
  leap: 'gregorian',
  origin: 'builtin',
  months: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].map((days, i) => ({ name: `${i + 1}月`, days })),
}

beforeEach(() => {
  setActivePinia(createPinia())
  useCalendarStore().rulesets = [gregorian]
})

type Wrapper = VueWrapper<InstanceType<typeof DateRangeField>>

function mountField(modelValue: DateRangeValue | null = null, props: Partial<FieldProps> = {}): Wrapper {
  return mount(DateRangeField, { props: { modelValue, options: {}, inputId: 'when', ...props } })
}

const PARTS = { year: 0, month: 1, day: 2, hour: 3 } as const

/** A date part input. Start parts come first in the DOM, then end parts. */
function part(wrapper: Wrapper, side: 'start' | 'end', name: keyof typeof PARTS): DOMWrapper<HTMLInputElement> {
  return wrapper.findAll('input.tef__num')[(side === 'start' ? 0 : 4) + PARTS[name]] as DOMWrapper<HTMLInputElement>
}

async function type(wrapper: Wrapper, side: 'start' | 'end', name: keyof typeof PARTS, text: string) {
  await part(wrapper, side, name).setValue(text)
}

function emitted(wrapper: Wrapper): unknown[] {
  return (wrapper.emitted('update:modelValue') ?? []).map((args) => args[0])
}

function status(): string {
  return useToastStore().current?.text ?? ''
}

describe('DateRangeField', () => {
  it('edits both ends and the precision as inputs', () => {
    const wrapper = mountField()
    expect(wrapper.findAll('input.tef__num')).toHaveLength(8)
    expect(wrapper.find('select').exists()).toBe(true)
    expect(wrapper.get('input#when').element.tagName).toBe('INPUT')
  })

  it('shows a stored range in its parts and precision', () => {
    const wrapper = mountField({
      start: { year: 417, month: 3, day: 2, hour: null },
      end: { year: 418, month: null, day: null, hour: null },
      precision: 'day',
    })
    expect(part(wrapper, 'start', 'year').element.value).toBe('417')
    expect(part(wrapper, 'start', 'day').element.value).toBe('2')
    expect(part(wrapper, 'end', 'year').element.value).toBe('418')
    expect(part(wrapper, 'end', 'month').element.value).toBe('')
    expect((wrapper.get('select').element as HTMLSelectElement).value).toBe('day')
  })

  it('emits the range with the finest precision when precision follows the fields', async () => {
    const wrapper = mountField()
    await type(wrapper, 'start', 'year', '417')
    await type(wrapper, 'start', 'month', '3')
    await type(wrapper, 'start', 'day', '2')
    expect(emitted(wrapper).at(-1)).toEqual({
      start: { year: 417, month: 3, day: 2, hour: null },
      end: null,
      precision: 'day',
    })
  })

  it('emits the precision the user picked', async () => {
    const wrapper = mountField()
    await type(wrapper, 'start', 'year', '417')
    await wrapper.get('select').setValue('year')
    expect(emitted(wrapper).at(-1)).toMatchObject({ precision: 'year' })
  })

  it('keeps the stored ruleset id when the range is edited', async () => {
    const wrapper = mountField({
      start: { year: 417, month: null, day: null, hour: null },
      end: null,
      precision: 'year',
      rulesetId: 'gregorian',
    })
    await type(wrapper, 'start', 'year', '418')
    expect(emitted(wrapper).at(-1)).toMatchObject({ rulesetId: 'gregorian', start: { year: 418 } })
  })

  it('emits an empty range when the start is cleared', async () => {
    const wrapper = mountField({
      start: { year: 417, month: null, day: null, hour: null },
      end: null,
      precision: 'year',
    })
    await type(wrapper, 'start', 'year', '')
    expect(emitted(wrapper).at(-1)).toEqual({ start: null, end: null, precision: null })
  })

  it('flags an end before the start, shows the message in the status bar, and emits nothing', async () => {
    const wrapper = mountField({
      start: { year: 417, month: 3, day: 2, hour: null },
      end: null,
      precision: 'day',
    })
    const before = emitted(wrapper).length
    await type(wrapper, 'end', 'year', '416')
    expect(part(wrapper, 'end', 'year').attributes('aria-invalid')).toBe('true')
    expect(emitted(wrapper)).toHaveLength(before)
    expect(status()).toContain('結束不能早於開始')
  })

  it('flags a precision finer than the filled fields', async () => {
    const wrapper = mountField({ start: { year: 417, month: null, day: null, hour: null }, end: null, precision: 'year' })
    await wrapper.get('select').setValue('day')
    expect(wrapper.get('select').attributes('aria-invalid')).toBe('true')
    expect(status()).toContain('精度不能細於已填的日期欄位')
  })

  it('flags a day beyond the calendar month and emits nothing', async () => {
    const wrapper = mountField({ start: { year: 417, month: null, day: null, hour: null }, end: null, precision: 'year' })
    await type(wrapper, 'start', 'month', '2')
    const before = emitted(wrapper).length
    await type(wrapper, 'start', 'day', '30')
    expect(part(wrapper, 'start', 'day').attributes('aria-invalid')).toBe('true')
    expect(emitted(wrapper)).toHaveLength(before)
    expect(status()).toContain('日超出此月天數')
  })

  it('clears the flag and emits again once the value is valid', async () => {
    const wrapper = mountField({ start: { year: 417, month: null, day: null, hour: null }, end: null, precision: 'year' })
    await type(wrapper, 'start', 'month', '2')
    await type(wrapper, 'start', 'day', '30')
    await type(wrapper, 'start', 'day', '28')
    expect(part(wrapper, 'start', 'day').attributes('aria-invalid')).not.toBe('true')
    expect(emitted(wrapper).at(-1)).toMatchObject({ start: { year: 417, month: 2, day: 28 } })
  })

  it('shows a range that the value changes to from outside', async () => {
    const wrapper = mountField()
    await wrapper.setProps({ modelValue: { start: { year: 500, month: null, day: null, hour: null }, end: null, precision: 'year' } })
    expect(part(wrapper, 'start', 'year').element.value).toBe('500')
  })

  it('disables every input and the precision for an inherited range', () => {
    const wrapper = mountField(
      { start: { year: 417, month: null, day: null, hour: null }, end: null, precision: 'year' },
      { disabled: true },
    )
    for (const input of wrapper.findAll('input')) expect(input.attributes('disabled')).toBeDefined()
    expect(wrapper.get('select').attributes('disabled')).toBeDefined()
  })

  it('shows empty parts when the range is not set', () => {
    const wrapper = mountField(null)
    for (const input of wrapper.findAll<HTMLInputElement>('input.tef__num')) expect(input.element.value).toBe('')
  })
})
