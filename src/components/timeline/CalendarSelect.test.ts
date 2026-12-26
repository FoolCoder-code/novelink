import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import type { EffectiveRuleset } from '@/api/calendar'
import { useCalendarStore } from '@/stores/calendar'
import CalendarSelect from './CalendarSelect.vue'

const RULESETS = [
  { id: 'gregorian', name: '格里曆', origin: 'builtin' },
  { id: 'rs-harbor', name: '灰港曆', origin: 'project' },
] as EffectiveRuleset[]

beforeEach(() => {
  setActivePinia(createPinia())
  useCalendarStore().rulesets = RULESETS
})

describe('CalendarSelect', () => {
  it('lists every calendar the project can see by name', () => {
    const wrapper = mount(CalendarSelect, { props: { modelValue: 'gregorian' } })
    const options = wrapper.findAll('option').map((option) => option.text())
    // The built-in calendar is named in the interface languages (both, in tests), not by the name the backend sends.
    expect(options).toEqual(['公曆 Gregorian', '灰港曆'])
    expect((wrapper.element as HTMLSelectElement).value).toBe('gregorian')
  })

  it('emits the chosen calendar id', async () => {
    const wrapper = mount(CalendarSelect, { props: { modelValue: 'gregorian' } })
    await wrapper.find('select').setValue('rs-harbor')
    expect(wrapper.emitted('update:modelValue')).toEqual([['rs-harbor']])
  })

  it('can be disabled to show a fixed calendar', () => {
    const wrapper = mount(CalendarSelect, { props: { modelValue: 'rs-harbor', disabled: true } })
    expect(wrapper.find('select').attributes('disabled')).toBeDefined()
  })
})
