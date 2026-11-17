import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import type { EffectiveRuleset } from '@/api/calendar'
import RulesetCard from './RulesetCard.vue'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
})

const ruleset: EffectiveRuleset = { offsetHours: 0, yearHours: 0,
  id: 'r1',
  name: 'Tide',
  hoursPerDay: 20,
  minutesPerHour: 50,
  months: [
    { name: 'Ebb', days: 30 },
    { name: 'Flow', days: 31 },
  ],
  leap: 'none',
  origin: 'project',
}

function mountCard(props: Partial<InstanceType<typeof RulesetCard>['$props']> = {}) {
  return mount(RulesetCard, {
    props: { ruleset, editable: true, canMoveUp: true, canMoveDown: true, selected: false, ...props },
  })
}

function button(wrapper: ReturnType<typeof mountCard>, name: string) {
  const found = wrapper.findAll('button').find((item) => (item.attributes('aria-label') ?? '').includes(name) || item.text().includes(name))
  if (!found) throw new Error(`no button ${name}`)
  return found
}

describe('RulesetCard', () => {
  it('shows the name, the origin tag and a summary of the units', () => {
    const wrapper = mountCard()
    expect(wrapper.find('h3').text()).toBe('Tide')
    expect(wrapper.find('[data-ui="tag"]').text()).toBe('專案 Project')
    expect(wrapper.find('.nl-ruleset-card__meta').text()).toBe('2 個月 months · 20 時/日 h/day · 50 分/時 min/h · 0 時/年 h/year')
  })

  it('shows the hours per year of a built-in ruleset too', () => {
    const wrapper = mountCard({ ruleset: { ...ruleset, origin: 'builtin', yearHours: 8760 }, editable: false })
    expect(wrapper.find('.nl-ruleset-card__meta').text()).toContain('8760 時/年 h/year')
  })

  it('tags a built-in ruleset as read-only with no edit controls', () => {
    const wrapper = mountCard({ ruleset: { ...ruleset, origin: 'builtin', leap: 'gregorian' }, editable: false })
    expect(wrapper.find('[data-ui="tag"]').text()).toBe('內建 Built-in')
    expect(wrapper.text()).toContain('Read-only')
    expect(wrapper.findAll('button').map((item) => item.text())).toEqual(['測試日期 Test a date'])
  })

  it('tags a group ruleset seen in a project as read-only', () => {
    const wrapper = mountCard({ ruleset: { ...ruleset, origin: 'group' }, editable: false })
    expect(wrapper.find('[data-ui="tag"]').text()).toBe('群組 Group')
    expect(wrapper.findAll('button')).toHaveLength(1)
  })

  it('emits edit and delete for an own ruleset', async () => {
    const wrapper = mountCard()
    await button(wrapper, 'Edit').trigger('click')
    await button(wrapper, 'Delete').trigger('click')
    expect(wrapper.emitted('edit')).toHaveLength(1)
    expect(wrapper.emitted('delete')).toHaveLength(1)
  })

  it('emits move with the direction and disables the blocked direction', async () => {
    const wrapper = mountCard({ canMoveUp: false })
    expect(button(wrapper, 'Move up').attributes('disabled')).toBeDefined()
    await button(wrapper, 'Move down').trigger('click')
    expect(wrapper.emitted('move')).toEqual([[1]])
  })

  it('emits test and marks the selected card', async () => {
    const wrapper = mountCard({ selected: true })
    expect(wrapper.classes()).toContain('nl-ruleset-card--selected')
    expect(button(wrapper, 'Test a date').attributes('aria-pressed')).toBe('true')
    await button(wrapper, 'Test a date').trigger('click')
    expect(wrapper.emitted('test')).toHaveLength(1)
  })

  it('is built from shared parts: a tag and buttons of the shared kinds, and a test button that shows when it is pressed', () => {
    const wrapper = mountCard({ selected: true })
    expect(wrapper.find('[data-ui="tag"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-ui^="button"], [data-ui="icon-button"]').length).toBeGreaterThanOrEqual(5)
    expect(wrapper.findAll('svg').length).toBeGreaterThanOrEqual(4)
  })
})
