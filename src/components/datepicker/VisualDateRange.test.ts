import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { mount, type VueWrapper } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Ruleset } from '@/db/calendar'
import type { DateRangeValue } from '@/db/slots'
import { useToastStore } from '@/stores/toast'
import VisualDateRange from './VisualDateRange.vue'

const MONTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].map((days, i) => ({ name: `${i + 1}月`, days }))

const gregorian: Ruleset = {
  id: 'gregorian',
  name: '公曆 Gregorian',
  hoursPerDay: 24,
  minutesPerHour: 60,
  leap: 'gregorian',
  months: MONTHS,
  offsetHours: 0,
}

const EMPTY: DateRangeValue = { start: null, end: null, precision: null }

beforeEach(() => setActivePinia(createPinia()))

type Wrapper = VueWrapper<InstanceType<typeof VisualDateRange>>

function mountRange(modelValue: DateRangeValue = EMPTY, props: Record<string, unknown> = {}, ruleset: Ruleset = gregorian): Wrapper {
  return mount(VisualDateRange, { props: { modelValue, ruleset, ...props } })
}

const start417 = { year: 417, month: 3, day: 2, hour: 0 }
const range = (start: DateRangeValue['start'], end: DateRangeValue['end'] = null): DateRangeValue => ({
  start,
  end,
  precision: 'hour',
})

/** Index of the start side (0) or end side (1) in the DOM. */
function side(wrapper: Wrapper, index: 0 | 1) {
  return wrapper.findAll('.vdr__side')[index]
}

/** The start tab (0) or end tab (1). */
function tab(wrapper: Wrapper, index: 0 | 1) {
  return wrapper.findAll('[role="tab"]')[index]
}

/** The picker that is shown: the one whose tab is selected. */
function visibleSides(wrapper: Wrapper) {
  return wrapper.findAll('.vdr__side').filter((el) => el.isVisible()).map((el) => el.element)
}

function yearInput(wrapper: Wrapper, index: 0 | 1) {
  return side(wrapper, index).get('input')
}

/** The steppers of a year field, in DOM order: back jumps, then forward jumps. */
function jump(wrapper: Wrapper, index: 0 | 1, text: string) {
  return side(wrapper, index).findAll('button').find((b) => b.text() === text)!
}

/** The rulers of a side, day first then hour, found by their accessible names. */
function slider(wrapper: Wrapper, index: 0 | 1, name: '日 Day' | '時 Hour') {
  return side(wrapper, index).get(`[role="slider"][aria-label="${name}"]`)
}

function wheel(wrapper: Wrapper, index: 0 | 1) {
  return side(wrapper, index).get('svg.mw')
}

function emitted(wrapper: Wrapper): DateRangeValue[] {
  return (wrapper.emitted('update:modelValue') ?? []).map((args) => args[0] as DateRangeValue)
}

function status(): string {
  return useToastStore().current?.text ?? ''
}

describe('VisualDateRange', () => {
  it('shows a start and an end side as two tabs, each side with a year, a month wheel, a day ruler and an hour ruler', () => {
    const wrapper = mountRange()
    expect(wrapper.findAll('[role="tab"]').map((t) => t.text())).toEqual(['開始 Start', '結束 End'])
    expect(wrapper.findAll('[role="tabpanel"]')).toHaveLength(2)
    for (const i of [0, 1] as const) {
      expect(side(wrapper, i).findAll('input')).toHaveLength(1)
      expect(side(wrapper, i).findAll('svg.mw')).toHaveLength(1)
      expect(side(wrapper, i).findAll('[role="slider"]')).toHaveLength(2)
    }
  })

  it('selects the start tab by default and shows only its picker', () => {
    const wrapper = mountRange()
    expect(tab(wrapper, 0).attributes('aria-selected')).toBe('true')
    expect(tab(wrapper, 1).attributes('aria-selected')).toBe('false')
    expect(visibleSides(wrapper)).toEqual([side(wrapper, 0).element])
  })

  it('shows the end picker when the end tab is clicked, and hides the start picker', async () => {
    const wrapper = mountRange()
    await tab(wrapper, 1).trigger('click')
    expect(tab(wrapper, 1).attributes('aria-selected')).toBe('true')
    expect(visibleSides(wrapper)).toEqual([side(wrapper, 1).element])
  })

  it('switches tabs with the arrow keys and moves focus to the tab', async () => {
    const wrapper = mount(VisualDateRange, { props: { modelValue: EMPTY, ruleset: gregorian }, attachTo: document.body })
    const first = tab(wrapper, 0).element as HTMLElement
    first.focus()
    await tab(wrapper, 0).trigger('keydown', { key: 'ArrowRight' })
    expect(tab(wrapper, 1).attributes('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(tab(wrapper, 1).element)
    await tab(wrapper, 1).trigger('keydown', { key: 'ArrowLeft' })
    expect(tab(wrapper, 0).attributes('aria-selected')).toBe('true')
    wrapper.unmount()
  })

  it('keeps the state of the hidden picker when the tabs switch', async () => {
    const wrapper = mountRange()
    await yearInput(wrapper, 1).setValue('41')
    await tab(wrapper, 1).trigger('click')
    await tab(wrapper, 0).trigger('click')
    await tab(wrapper, 1).trigger('click')
    expect(yearInput(wrapper, 1).element.value).toBe('41')
  })

  it('marks the end tab and the end picker invalid when the end is before the start', () => {
    const wrapper = mountRange(range(start417, { ...start417, year: 416 }))
    expect(tab(wrapper, 1).attributes('aria-invalid')).toBe('true')
    expect(tab(wrapper, 0).attributes('aria-invalid')).toBeUndefined()
    expect(side(wrapper, 1).classes()).toContain('is-invalid')
    expect(side(wrapper, 0).classes()).not.toContain('is-invalid')
  })

  it('draws no range bar', () => {
    const wrapper = mountRange(range(start417, { ...start417, month: 3, day: 3 }))
    expect(wrapper.find('.range-bar').exists()).toBe(false)
    expect(wrapper.find('[role="img"]').exists()).toBe(false)
  })

  it('lists the months of the ruleset on the wheel', () => {
    const wrapper = mountRange({ start: start417, end: null, precision: 'hour' })
    expect(wrapper.findAll('svg.mw')[0].findAll('[role="radio"]').length).toBe(12)
    const short: Ruleset = { ...gregorian, months: [{ name: 'Moon', days: 30 }, { name: 'Sun', days: 10 }] }
    const wheels = mountRange({ start: start417, end: null, precision: 'hour' }, {}, short).findAll('svg.mw')
    expect(wheels[0].findAll('[role="radio"]')).toHaveLength(2)
  })

  it('sizes the day ruler by the month and the year, and the hour ruler by the ruleset', () => {
    const custom: Ruleset = { ...gregorian, hoursPerDay: 20, months: [{ name: 'Moon', days: 30 }, { name: 'Sun', days: 10 }] }
    const wrapper = mountRange({ start: { year: 417, month: 1, day: 1, hour: 0 }, end: null, precision: 'hour' }, {}, custom)
    expect(slider(wrapper, 0, '日 Day').attributes('aria-valuemax')).toBe('30')
    expect(slider(wrapper, 0, '時 Hour').attributes('aria-valuemax')).toBe('19')
  })

  it('counts a leap day in February only for a Gregorian leap year', () => {
    const wrapper = mountRange({ start: { year: 416, month: 2, day: 1, hour: null }, end: null, precision: 'day' })
    expect(slider(wrapper, 0, '日 Day').attributes('aria-valuemax')).toBe('29')
    const none: Ruleset = { ...gregorian, leap: 'none' }
    const plain = mountRange({ start: { year: 416, month: 2, day: 1, hour: null }, end: null, precision: 'day' }, {}, none)
    expect(slider(plain, 0, '日 Day').attributes('aria-valuemax')).toBe('28')
  })

  it('emits the month as its 1-based number when the wheel moves', async () => {
    const wrapper = mountRange({ start: start417, end: null, precision: 'hour' })
    await wheel(wrapper, 0).trigger('wheel', { deltaY: 1 })
    expect(emitted(wrapper).at(-1)?.start).toMatchObject({ year: 417, month: 4 })
  })

  it('clamps the day to the last day of a shorter month', async () => {
    const wrapper = mountRange({ start: { year: 417, month: 1, day: 31, hour: null }, end: null, precision: 'day' })
    await wheel(wrapper, 0).trigger('wheel', { deltaY: 1 })
    expect(emitted(wrapper).at(-1)?.start).toMatchObject({ month: 2, day: 28 })
  })

  it('clamps the day to February of a non-leap year after a year change', async () => {
    const wrapper = mountRange({ start: { year: 416, month: 2, day: 29, hour: null }, end: null, precision: 'day' })
    await jump(wrapper, 0, '+1').trigger('click')
    expect(emitted(wrapper).at(-1)?.start).toMatchObject({ year: 417, month: 2, day: 28 })
  })

  it('keeps empty parts empty in the value and shows their minimum dimmed', () => {
    const wrapper = mountRange({ start: { year: 417, month: null, day: null, hour: null }, end: null, precision: 'year' })
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(slider(wrapper, 0, '日 Day').find('.ruler__mark').classes()).toContain('is-dim')
    expect(slider(wrapper, 0, '日 Day').attributes('aria-valuenow')).toBe('1')
  })

  it('fills the empty coarser parts with their minimum when a finer part is picked', async () => {
    const wrapper = mountRange({ start: { year: 417, month: null, day: null, hour: null }, end: null, precision: 'year' })
    await slider(wrapper, 0, '日 Day').trigger('keydown', { key: 'ArrowRight' })
    expect(emitted(wrapper).at(-1)?.start).toEqual({ year: 417, month: 1, day: 2, hour: null })
  })

  it('moves the end to the start when the start is set after it', async () => {
    const wrapper = mountRange(range(start417, { year: 417, month: 5, day: 9, hour: null }))
    await jump(wrapper, 0, '+10').trigger('click')
    const next = emitted(wrapper).at(-1)!
    expect(next.start).toEqual({ year: 427, month: 3, day: 2, hour: 0 })
    expect(next.end).toEqual(next.start)
    expect(next.end).not.toBe(next.start)
  })

  it('keeps an end before the start invalid, emits it, and sets one status message', async () => {
    const wrapper = mountRange(range(start417, { ...start417 }))
    await tab(wrapper, 1).trigger('click')
    await yearInput(wrapper, 1).setValue('416')
    await yearInput(wrapper, 1).trigger('keydown', { key: 'Enter' })
    expect(emitted(wrapper).at(-1)?.end).toMatchObject({ year: 416 })
    expect(status()).toBe('結束早於開始 End is before start')
  })

  it('marks the end year and the end tab invalid when the parent says so, and never the start', () => {
    const wrapper = mountRange(range(start417, start417), { invalidEnd: true })
    expect(yearInput(wrapper, 1).attributes('aria-invalid')).toBe('true')
    expect(tab(wrapper, 1).attributes('aria-invalid')).toBe('true')
    expect(yearInput(wrapper, 0).attributes('aria-invalid')).not.toBe('true')
    expect(tab(wrapper, 0).attributes('aria-invalid')).toBeUndefined()
  })

  it('takes the start year id from the caller', () => {
    const wrapper = mountRange(EMPTY, { inputId: 'when' })
    expect(yearInput(wrapper, 0).attributes('id')).toBe('when')
  })

  it('keeps the ruleset id of the stored value', async () => {
    const wrapper = mountRange({ start: start417, end: null, precision: 'hour', rulesetId: 'gregorian' })
    await jump(wrapper, 0, '+1').trigger('click')
    expect(emitted(wrapper).at(-1)).toMatchObject({ rulesetId: 'gregorian' })
  })

  it('keeps the end side inert while the start is unscheduled', () => {
    const wrapper = mountRange(EMPTY)
    expect(jump(wrapper, 1, '+1').attributes('disabled')).toBeDefined()
    expect(slider(wrapper, 0, '日 Day').attributes('aria-disabled')).toBe('true')
  })

  it('takes the steppers and the rulers out of the tab order, leaving the two tabs, the year and the two rulers of the shown picker', () => {
    const wrapper = mountRange(range(start417, start417))
    for (const button of wrapper.findAll('.vdr__side button')) expect(button.attributes('tabindex')).toBe('-1')
    const stops = wrapper.findAll('[role="tab"], input, [tabindex="0"]').filter((el) => el.isVisible())
    expect(stops).toHaveLength(5)
  })

  it('disables every control of a disabled side and of a disabled picker', () => {
    const wrapper = mountRange(range(start417, start417), { disabled: true })
    for (const el of [...wrapper.findAll('.vdr__side input'), ...wrapper.findAll('.vdr__side button')]) {
      expect(el.attributes('disabled')).toBeDefined()
    }
    expect(slider(wrapper, 0, '日 Day').attributes('aria-disabled')).toBe('true')
  })

  it('shows one picker with no tabs, end or hour ruler when single', () => {
    const wrapper = mountRange(EMPTY, { single: true })
    expect(wrapper.findAll('[role="tab"]')).toHaveLength(0)
    expect(wrapper.findAll('.vdr__side')).toHaveLength(1)
    expect(side(wrapper, 0).findAll('[role="slider"]')).toHaveLength(1)
    expect(side(wrapper, 0).attributes('role')).toBe('group')
  })

  it('emits only the start as a range when single', async () => {
    const wrapper = mountRange(EMPTY, { single: true })
    await yearInput(wrapper, 0).setValue('417')
    await yearInput(wrapper, 0).trigger('keydown', { key: 'Enter' })
    expect(emitted(wrapper).at(-1)).toMatchObject({ start: { year: 417 }, end: null })
  })

  it('splits the start and end tabs into two equal columns inside the panel', () => {
    const css = readFileSync(join(process.cwd(), 'src/components/datepicker/VisualDateRange.vue'), 'utf8')
    expect(css).toMatch(/\.vdr__tabs \{[^}]*display: grid/)
    expect(css).toMatch(/\.vdr__tabs \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/)
    expect(css).toMatch(/\.vdr \{[^}]*grid-template-columns: minmax\(0, 1fr\)/)
    expect(css).toMatch(/\.vdr__side \{[^}]*grid-template-columns: minmax\(0, 1fr\)/)
  })
})
