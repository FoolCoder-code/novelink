import { createPinia, setActivePinia } from 'pinia'
import { mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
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

type Wrapper = VueWrapper<InstanceType<typeof DateField>>

function mountField(props: Partial<FieldProps> = {}): Wrapper {
  return mount(DateField, { props: { modelValue: null, options: {}, inputId: 'd-1', ...props } })
}

/** Expands the collapse, so the picker is in the DOM. */
async function expand(wrapper: Wrapper): Promise<Wrapper> {
  await wrapper.get('.dc__toggle').trigger('click')
  return wrapper
}

const OFF = '不合曆法 Off calendar'
const MISSING = '曆法遺失 Calendar missing'

function mountWith(rulesetId: string, modelValue: DateValue) {
  return mountField({ options: { rulesetId }, modelValue })
}

function tagTexts(wrapper: Wrapper): string[] {
  return wrapper.findAll('.nl-date__tags [data-ui="tag"]').map((tag) => tag.text())
}

function yearInput(wrapper: Wrapper): DOMWrapper<HTMLInputElement> {
  return wrapper.get('input#d-1') as DOMWrapper<HTMLInputElement>
}

function emitted(wrapper: Wrapper): unknown[] {
  return (wrapper.emitted('update:modelValue') ?? []).map((args) => args[0])
}

function summary(wrapper: Wrapper): string {
  return wrapper.get('.dc__summary').text()
}

describe('DateField', () => {
  it('starts collapsed, with the value in the toggle summary', () => {
    const wrapper = mountField({ modelValue: { year: 1999, month: 3, day: 7 } })
    expect(wrapper.get('.dc__toggle').attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('.vdr').exists()).toBe(false)
    expect(summary(wrapper)).toBe('Y1999 · 3月 · 7日 Day 7')
  })

  it('shows 未設定 Not set when the value is null', () => {
    expect(summary(mountField())).toBe('未設定 Not set')
  })

  it('shows one picker with no tabs and no end', async () => {
    const wrapper = await expand(mountField())
    expect(wrapper.findAll('[role="tab"]')).toHaveLength(0)
    expect(wrapper.findAll('.vdr__side')).toHaveLength(1)
  })

  it('shows the stored year in the year input', async () => {
    const wrapper = await expand(mountField({ modelValue: { year: 1999, month: 3, day: 7 } }))
    expect(yearInput(wrapper).element.value).toBe('1999')
  })

  it('shows the minimum year, dimmed, when the value is null', async () => {
    const wrapper = await expand(mountField())
    expect(yearInput(wrapper).element.value).toBe('0')
    expect(yearInput(wrapper).classes()).toContain('is-dim')
  })

  it('emits a full date as the year, month and day, with no hour', async () => {
    const wrapper = await expand(mountField({ modelValue: { year: 2020, month: null, day: null } }))
    await wrapper.get('.vdr__side svg.mw').trigger('wheel', { deltaY: 1 })
    expect(emitted(wrapper).at(-1)).toEqual({ year: 2020, month: 2, day: null })
    await wrapper.setProps({ modelValue: emitted(wrapper).at(-1) as DateValue })
    await wrapper.get('[role="slider"][aria-label="日 Day"]').trigger('keydown', { key: 'ArrowRight' })
    expect(emitted(wrapper).at(-1)).toEqual({ year: 2020, month: 2, day: 2 })
  })

  it('emits a year-only date with null month and day', async () => {
    const wrapper = await expand(mountField())
    await yearInput(wrapper).setValue('1850')
    await yearInput(wrapper).trigger('keydown', { key: 'Enter' })
    expect(emitted(wrapper)).toEqual([{ year: 1850, month: null, day: null }])
  })

  it('shows a value that the parent changes to from outside', async () => {
    const wrapper = mountField({ modelValue: { year: 1999, month: 3, day: 7 } })
    await wrapper.setProps({ modelValue: { year: 2001, month: null, day: null } })
    expect(summary(wrapper)).toBe('Y2001')
    await expand(wrapper)
    expect(yearInput(wrapper).element.value).toBe('2001')
  })

  it('wires the year input to inputId', async () => {
    const wrapper = await expand(mountField())
    expect(yearInput(wrapper).attributes('aria-label')).toBeUndefined()
    expect(yearInput(wrapper).attributes('id')).toBe('d-1')
  })

  it('takes the year input and its wheel out of reach when disabled, and keeps the toggle', async () => {
    const wrapper = await expand(mountField({ disabled: true, modelValue: { year: 1, month: 1, day: 1 } }))
    expect(yearInput(wrapper).attributes('disabled')).toBeDefined()
    expect(wrapper.get('.dc__toggle').attributes('disabled')).toBeUndefined()
  })

  it('marks the year invalid when the parent says so', async () => {
    const wrapper = await expand(mountField({ invalid: true }))
    expect(yearInput(wrapper).attributes('aria-invalid')).toBe('true')
  })

  it('names the field in the toggle from its field name, or its aria label in a cell', () => {
    expect(mountField({ fieldName: '出生 Born' }).get('.dc__name').text()).toBe('出生 Born')
    expect(mountField({ ariaLabel: '出生 Born' }).get('.dc__name').text()).toBe('出生 Born')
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

  it('names the ruleset month in the summary', () => {
    expect(summary(mountWith('fantasy', { year: 1, month: 13, day: 1 }))).toBe('Y1 · M13 · 1日 Day 1')
  })

  it('tags a value on load, not only after a change', async () => {
    const wrapper = await expand(mountWith('fantasy', { year: 1, month: 14, day: 1 }))
    expect(yearInput(wrapper).attributes('aria-invalid')).toBe('true')
  })

  it('checks the value on every change', async () => {
    const wrapper = mountWith('fantasy', { year: 1, month: 13, day: 28 })
    await wrapper.setProps({ modelValue: { year: 1, month: 13, day: 29 } })
    expect(tagTexts(wrapper)).toEqual([OFF])
    await wrapper.setProps({ modelValue: { year: 1, month: 13, day: 28 } })
    expect(tagTexts(wrapper)).toEqual([])
  })

  it('puts the violation details in the tag title and aria-description', async () => {
    const wrapper = await expand(mountWith('fantasy', { year: 1, month: 13, day: 29 }))
    const tag = wrapper.find('.nl-date__tag--off')
    expect(tag.attributes('title')).toBe('日超出此月天數 Day beyond this month')
    expect(tag.attributes('aria-description')).toBe('日超出此月天數 Day beyond this month')
    expect(yearInput(wrapper).attributes('aria-invalid')).toBe('true')
  })

  it('does not add an inline error element for a violation', () => {
    const wrapper = mountWith('fantasy', { year: 1, month: 14, day: 1 })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.find('.nl-field__error, .nl-help--error').exists()).toBe(false)
  })

  it('falls back to Gregorian and tags a missing ruleset', async () => {
    const wrapper = await expand(mountWith('deleted-group-ruleset', { year: 2023, month: 2, day: 29 }))
    expect(tagTexts(wrapper)).toEqual([MISSING])
    expect(wrapper.find('.nl-date__tag--missing').exists()).toBe(true)
    expect(yearInput(wrapper).attributes('aria-invalid')).toBe('true')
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
