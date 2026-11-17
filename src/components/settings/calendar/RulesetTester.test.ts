import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { validateDatetime, type EffectiveRuleset } from '@/api/calendar'
import { useToastStore } from '@/stores/toast'
import RulesetTester from './RulesetTester.vue'

vi.mock('@/api/calendar')

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

const ruleset: EffectiveRuleset = { offsetHours: 0, yearHours: 0,
  id: 'r1',
  name: 'Tide',
  hoursPerDay: 20,
  minutesPerHour: 50,
  months: [{ name: 'Ebb', days: 30 }],
  leap: 'none',
  origin: 'project',
}

function mountTester(value: EffectiveRuleset | null = ruleset) {
  return mount(RulesetTester, { props: { ruleset: value } })
}

async function fill(wrapper: ReturnType<typeof mountTester>, values: Record<string, string>) {
  for (const [key, text] of Object.entries(values)) await wrapper.find(`#tester-${key}`).setValue(text)
}

async function check(wrapper: ReturnType<typeof mountTester>) {
  await wrapper.find('form').trigger('submit')
  await flushPromises()
}

describe('RulesetTester', () => {
  it('asks for a ruleset when none is selected', () => {
    const wrapper = mountTester(null)
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.text()).toContain('Select a ruleset')
  })

  it('shows Valid when the backend reports no violations', async () => {
    vi.mocked(validateDatetime).mockResolvedValue([])
    const wrapper = mountTester()
    await fill(wrapper, { year: '-40', month: '1', day: '30' })
    await check(wrapper)
    expect(validateDatetime).toHaveBeenCalledWith('r1', { year: -40, month: 1, day: 30, hour: null, minute: null })
    expect(wrapper.find('[role="status"]').text()).toBe('有效 Valid')
  })

  it('lists each violation with its bilingual text', async () => {
    vi.mocked(validateDatetime).mockResolvedValue([
      { part: 'day', code: 'out_of_range' },
      { part: 'minute', code: 'needs_hour' },
    ])
    const wrapper = mountTester()
    await fill(wrapper, { month: '1', day: '31', minute: '5' })
    await check(wrapper)
    const items = wrapper.findAll('[role="status"] li').map((item) => item.text())
    expect(items).toEqual(['Day is out of range', 'Minute needs an hour first'].map((en) => expect.stringContaining(en)))
    expect(wrapper.text()).toContain('日超出範圍')
  })

  it('sends nothing for empty parts', async () => {
    vi.mocked(validateDatetime).mockResolvedValue([])
    const wrapper = mountTester()
    await check(wrapper)
    expect(validateDatetime).toHaveBeenCalledWith('r1', { year: null, month: null, day: null, hour: null, minute: null })
  })

  it('refuses a non-integer part with aria-invalid and one message', async () => {
    const wrapper = mountTester()
    await fill(wrapper, { month: '1.5' })
    await check(wrapper)
    expect(validateDatetime).not.toHaveBeenCalled()
    expect(wrapper.find('#tester-month').attributes('aria-invalid')).toBe('true')
    expect(wrapper.find('#tester-year').attributes('aria-invalid')).not.toBe('true')
    expect(useToastStore().current?.text).toBe('請輸入整數 Enter whole numbers')
  })

  it('reports a backend failure through the status bar', async () => {
    vi.mocked(validateDatetime).mockRejectedValue({ code: 'invalid', message: 'bad id' })
    const wrapper = mountTester()
    await check(wrapper)
    expect(useToastStore().current?.text).toBe('bad id')
    expect(wrapper.find('[role="status"]').text()).toBe('')
  })

  it('clears the previous result when the ruleset changes', async () => {
    vi.mocked(validateDatetime).mockResolvedValue([])
    const wrapper = mountTester()
    await check(wrapper)
    expect(wrapper.find('[role="status"]').text()).toBe('有效 Valid')
    await wrapper.setProps({ ruleset: { ...ruleset, id: 'r2' } })
    expect(wrapper.find('[role="status"]').text()).toBe('')
  })
})
