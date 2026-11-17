import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import RulesetEditor from './RulesetEditor.vue'
import { validateDraft, type RulesetDraft } from './rulesetDraft'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
})

function draft(): RulesetDraft {
  return { offsetHours: 0,
    name: 'Tide',
    hoursPerDay: 20,
    minutesPerHour: 50,
    months: [
      { name: 'Ebb', days: 30 },
      { name: 'Flow', days: 31 },
    ],
  }
}

function mountEditor(value: RulesetDraft, errors = validateDraft(value)) {
  return mount(RulesetEditor, {
    props: { modelValue: value, errors, 'onUpdate:modelValue': () => {} },
  })
}

function rows(wrapper: ReturnType<typeof mountEditor>) {
  return wrapper.findAll('.nl-ruleset-editor__row')
}

describe('RulesetEditor', () => {
  it('shows the leap-year note next to the month list', () => {
    const wrapper = mountEditor(draft())
    expect(wrapper.find('.nl-help').text()).toContain('Fixed day counts cannot express leap years')
  })

  it('renders one row per month with its name and days', () => {
    const wrapper = mountEditor(draft())
    const names = rows(wrapper).map((row) => (row.find('input').element as HTMLInputElement).value)
    expect(names).toEqual(['Ebb', 'Flow'])
  })

  it('edits the name in place', async () => {
    const value = draft()
    const wrapper = mountEditor(value)
    await wrapper.find('#ruleset-name').setValue('Surge')
    expect(value.name).toBe('Surge')
  })

  it('reads a count field and gives null when it is cleared', async () => {
    const value = draft()
    const wrapper = mountEditor(value)
    await wrapper.find('#ruleset-hours').setValue('18')
    expect(value.hoursPerDay).toBe(18)
    await wrapper.find('#ruleset-hours').setValue('')
    expect(value.hoursPerDay).toBeNull()
  })

  it('reads the offset in hours and shows the derived hours per year', async () => {
    const value = draft()
    const wrapper = mountEditor(value)
    await wrapper.find('#ruleset-offset').setValue('-40')
    expect(value.offsetHours).toBe(-40)
    expect(wrapper.find('output').text()).toBe('—')
    expect(wrapper.find('#ruleset-offset').attributes('aria-invalid')).not.toBe('true')
  })

  it('shows the saved hours per year from the response', () => {
    const wrapper = mount(RulesetEditor, {
      props: { modelValue: draft(), errors: new Set<string>(), yearHours: 9600, 'onUpdate:modelValue': () => {} },
    })
    expect(wrapper.find('output').text()).toBe('9600')
    expect(wrapper.text()).toContain('Hours per year')
  })

  it('adds an empty month at the end', async () => {
    const value = draft()
    const wrapper = mountEditor(value)
    await wrapper.findAll('button').find((button) => button.text().includes('Add month'))!.trigger('click')
    expect(value.months).toHaveLength(3)
    expect(value.months[2]).toEqual({ name: '', days: null })
  })

  it('removes a month by its row', async () => {
    const value = draft()
    const wrapper = mountEditor(value)
    await wrapper.findAll('button[aria-label*="Remove month 1"]')[0]!.trigger('click')
    expect(value.months.map((month) => month.name)).toEqual(['Flow'])
  })

  it('moves a month up and down, and disables the edge moves', async () => {
    const value = draft()
    const wrapper = mountEditor(value)
    const first = rows(wrapper)[0]!
    expect(first.find('button[aria-label*="Move up"]').attributes('disabled')).toBeDefined()
    await rows(wrapper)[0]!.find('button[aria-label*="Move down"]').trigger('click')
    expect(value.months.map((month) => month.name)).toEqual(['Flow', 'Ebb'])
    await rows(wrapper)[1]!.find('button[aria-label*="Move up"]').trigger('click')
    expect(value.months.map((month) => month.name)).toEqual(['Ebb', 'Flow'])
  })

  it('marks invalid fields with aria-invalid and the month list with a border class', () => {
    const value = { ...draft(), name: '', months: [{ name: '', days: null }] }
    const wrapper = mountEditor(value)
    expect(wrapper.find('#ruleset-name').attributes('aria-invalid')).toBe('true')
    expect(wrapper.find('#ruleset-hours').attributes('aria-invalid')).not.toBe('true')
    expect(wrapper.find('input[aria-label*="Month 1 name"]').attributes('aria-invalid')).toBe('true')
    expect(wrapper.find('input[aria-label*="Month 1 days"]').attributes('aria-invalid')).toBe('true')
  })

  it('marks an empty month list', () => {
    const value = { ...draft(), months: [] }
    const wrapper = mountEditor(value)
    expect(wrapper.find('.nl-ruleset-editor__list').classes()).toContain('nl-ruleset-editor__list--error')
  })
})
