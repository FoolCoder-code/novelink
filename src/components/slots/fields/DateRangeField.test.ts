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
  offsetHours: 0,
  yearHours: 0,
  id: 'gregorian',
  name: '公曆 Gregorian',
  hoursPerDay: 24,
  minutesPerHour: 60,
  leap: 'gregorian',
  origin: 'builtin',
  months: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].map((days, i) => ({ name: `${i + 1}月`, days })),
}

const moon: EffectiveRuleset = {
  ...gregorian,
  id: 'moon',
  name: '月曆 Moon',
  leap: 'none',
  origin: 'project',
  months: [{ name: 'Moon', days: 30 }, { name: 'Sun', days: 10 }],
}

beforeEach(() => {
  setActivePinia(createPinia())
  useCalendarStore().rulesets = [gregorian, moon]
})

type Wrapper = VueWrapper<InstanceType<typeof DateRangeField>>

/** Mounts the field and expands its collapse, so the picker is in the DOM. */
async function mountField(modelValue: DateRangeValue | null = null, props: Partial<FieldProps> = {}): Promise<Wrapper> {
  const wrapper = mount(DateRangeField, { props: { modelValue, options: {}, inputId: 'when', ...props } })
  await wrapper.get('.dc__toggle').trigger('click')
  return wrapper
}

/** The year input of a side: start first, then end. */
function yearInput(wrapper: Wrapper, side: 'start' | 'end'): DOMWrapper<HTMLInputElement> {
  return wrapper.findAll('.vdr__side input')[side === 'start' ? 0 : 1] as DOMWrapper<HTMLInputElement>
}

/** The month wheel of a side: start first, then end. */
function wheel(wrapper: Wrapper, side: 'start' | 'end'): DOMWrapper<SVGElement> {
  return wrapper.findAll('svg.mw')[side === 'start' ? 0 : 1] as DOMWrapper<SVGElement>
}

async function typeYear(wrapper: Wrapper, side: 'start' | 'end', text: string) {
  await yearInput(wrapper, side).setValue(text)
  await yearInput(wrapper, side).trigger('keydown', { key: 'Enter' })
}

function emitted(wrapper: Wrapper): unknown[] {
  return (wrapper.emitted('update:modelValue') ?? []).map((args) => args[0])
}

function status(): string {
  return useToastStore().current?.text ?? ''
}

describe('DateRangeField', () => {
  it('edits both ends with the composed picker, with no precision control', async () => {
    const wrapper = await mountField()
    expect(wrapper.findAll('.vdr__side')).toHaveLength(2)
    expect(wrapper.find('select').exists()).toBe(false)
    expect(wrapper.get('input#when').element.tagName).toBe('INPUT')
  })

  it('shows a stored range in its parts', async () => {
    const wrapper = await mountField({
      start: { year: 417, month: 3, day: 2, hour: null },
      end: { year: 418, month: null, day: null, hour: null },
      precision: 'day',
    })
    expect(yearInput(wrapper, 'start').element.value).toBe('417')
    expect(yearInput(wrapper, 'end').element.value).toBe('418')
  })

  it('emits the range with the finest precision as the fields fill', async () => {
    const wrapper = await mountField()
    await typeYear(wrapper, 'start', '417')
    expect(emitted(wrapper).at(-1)).toEqual({ start: { year: 417, month: null, day: null, hour: null }, end: null, precision: 'year' })
    await wheel(wrapper, 'start').trigger('wheel', { deltaY: 1 })
    expect(emitted(wrapper).at(-1)).toMatchObject({ start: { year: 417, month: 2 }, precision: 'month' })
  })

  it('keeps the stored ruleset id when the range is edited', async () => {
    const wrapper = await mountField({ start: { year: 417, month: null, day: null, hour: null }, end: null, precision: 'year', rulesetId: 'gregorian' })
    await typeYear(wrapper, 'start', '418')
    expect(emitted(wrapper).at(-1)).toMatchObject({ rulesetId: 'gregorian', start: { year: 418 } })
  })

  it('draws the months of the stored calendar', async () => {
    const wrapper = await mountField({ start: { year: 417, month: 1, day: null, hour: null }, end: null, precision: 'month', rulesetId: 'moon' })
    expect(wheel(wrapper, 'start').findAll('[role="radio"]')).toHaveLength(2)
  })

  it('clamps the day to a shorter month and emits the clamped range', async () => {
    const wrapper = await mountField({ start: { year: 417, month: 1, day: 31, hour: null }, end: null, precision: 'day' })
    await wheel(wrapper, 'start').trigger('wheel', { deltaY: 1 })
    expect(emitted(wrapper).at(-1)).toMatchObject({ start: { month: 2, day: 28 } })
  })

  it('keeps an end before the start on screen, emits nothing, and sets one status message', async () => {
    const wrapper = await mountField({ start: { year: 417, month: 3, day: 2, hour: null }, end: null, precision: 'day' })
    const before = emitted(wrapper).length
    await typeYear(wrapper, 'end', '416')
    expect(yearInput(wrapper, 'end').attributes('aria-invalid')).toBe('true')
    expect(yearInput(wrapper, 'end').element.value).toBe('416')
    expect(emitted(wrapper)).toHaveLength(before)
    expect(status()).toBe('結束早於開始 End is before start')
  })

  it('stores the range again once the end is no longer before the start', async () => {
    const wrapper = await mountField({ start: { year: 417, month: 3, day: 2, hour: null }, end: null, precision: 'day' })
    await typeYear(wrapper, 'end', '416')
    await typeYear(wrapper, 'end', '418')
    expect(yearInput(wrapper, 'end').attributes('aria-invalid')).not.toBe('true')
    expect(emitted(wrapper).at(-1)).toMatchObject({ end: { year: 418 } })
  })

  it('shows a range that the value changes to from outside', async () => {
    const wrapper = await mountField()
    await wrapper.setProps({ modelValue: { start: { year: 500, month: null, day: null, hour: null }, end: null, precision: 'year' } })
    expect(yearInput(wrapper, 'start').element.value).toBe('500')
  })

  it('disables every control for an inherited range', async () => {
    const wrapper = await mountField({ start: { year: 417, month: null, day: null, hour: null }, end: null, precision: 'year' }, { disabled: true })
    for (const input of wrapper.findAll('input')) expect(input.attributes('disabled')).toBeDefined()
    for (const button of wrapper.findAll('.vdr__side button')) expect(button.attributes('disabled')).toBeDefined()
  })

  it('shows the minimum year, dimmed, when the range is not set', async () => {
    const wrapper = await mountField(null)
    expect(yearInput(wrapper, 'start').element.value).toBe('0')
    expect(yearInput(wrapper, 'start').classes()).toContain('is-dim')
  })

  it('starts collapsed, showing the years of the range in the toggle', () => {
    const wrapper = mount(DateRangeField, {
      props: { modelValue: { start: { year: 417, month: 3, day: 2, hour: null }, end: { year: 418, month: null, day: null, hour: null }, precision: 'day' }, options: {}, inputId: 'when' },
    })
    expect(wrapper.get('.dc__toggle').attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('.vdr').exists()).toBe(false)
    expect(wrapper.get('.dc__summary').text()).toBe('Y417–Y418')
  })

  it('shows Not set in the toggle when the range is empty', () => {
    const wrapper = mount(DateRangeField, { props: { modelValue: null, options: {}, inputId: 'when' } })
    expect(wrapper.get('.dc__summary').text()).toBe('未設定 Not set')
  })

  it('keeps the tabs working on a locked range, with every picker control inert', async () => {
    const wrapper = await mountField({ start: { year: 417, month: 3, day: 2, hour: null }, end: { year: 418, month: 1, day: 1, hour: null }, precision: 'day' }, { locked: true })
    await wrapper.findAll('[role="tab"]')[1].trigger('click')
    expect(wrapper.findAll('[role="tab"]')[1].attributes('aria-selected')).toBe('true')
    expect(yearInput(wrapper, 'end').attributes('disabled')).toBeDefined()
    await wheel(wrapper, 'end').trigger('wheel', { deltaY: 1 })
    expect(emitted(wrapper)).toEqual([])
  })
})
