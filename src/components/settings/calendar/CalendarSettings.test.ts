import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createRuleset,
  deleteRuleset,
  listRulesets,
  reorderRulesets,
  updateRuleset,
  validateDatetime,
  type EffectiveRuleset,
} from '@/api/calendar'
import { useConfirmStore } from '@/stores/confirm'
import { useDirtyStore } from '@/stores/dirty'
import { useToastStore } from '@/stores/toast'
import CalendarSettings from './CalendarSettings.vue'

vi.mock('@/api/calendar')

const gregorian: EffectiveRuleset = { offsetHours: 0, yearHours: 0,
  id: 'gregorian',
  name: 'Gregorian',
  hoursPerDay: 24,
  minutesPerHour: 60,
  months: [{ name: 'Jan', days: 31 }],
  leap: 'gregorian',
  origin: 'builtin',
}
const groupRule: EffectiveRuleset = { ...gregorian, id: 'g1', name: 'Shared', leap: 'none', origin: 'group' }
const tide: EffectiveRuleset = { offsetHours: 0, yearHours: 0,
  id: 'p1',
  name: 'Tide',
  hoursPerDay: 20,
  minutesPerHour: 50,
  months: [{ name: 'Ebb', days: 30 }],
  leap: 'none',
  origin: 'project',
}
const moon: EffectiveRuleset = { ...tide, id: 'p2', name: 'Moon', origin: 'project' }

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(listRulesets).mockResolvedValue([gregorian, groupRule, tide, moon])
})

async function mountSection(own: 'project' | 'group' = 'project') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/settings/project', component: { template: '<div />' } }],
  })
  await router.push('/settings/project')
  const wrapper = mount(CalendarSettings, { props: { own }, global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

function buttonsIn(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.findAll('button').filter((button) => button.text().includes(text))
}

async function openCreate(wrapper: ReturnType<typeof mount>) {
  await buttonsIn(wrapper, 'New ruleset')[0]!.trigger('click')
  await flushPromises()
}

async function fillValid(wrapper: ReturnType<typeof mount>) {
  await wrapper.find('#ruleset-name').setValue('Surge')
  await wrapper.find('#ruleset-hours').setValue('18')
  await wrapper.find('#ruleset-minutes').setValue('40')
  await buttonsIn(wrapper, 'Add month')[0]!.trigger('click')
  await wrapper.find('input[aria-label*="Month 1 name"]').setValue('Tide')
  await wrapper.find('input[aria-label*="Month 1 days"]').setValue('29')
}

describe('CalendarSettings in a project', () => {
  it('tags each ruleset by origin and marks only own rulesets editable', async () => {
    const wrapper = await mountSection('project')
    const tags = wrapper.findAll('[data-ui="tag"]').map((tag) => tag.text())
    expect(tags).toEqual(['內建 Built-in', '群組 Group', '專案 Project', '專案 Project'])
    expect(buttonsIn(wrapper, 'Edit')).toHaveLength(2)
    expect(wrapper.findAll('.nl-help').filter((help) => help.text().includes('Read-only'))).toHaveLength(2)
  })

  it('creates a ruleset from the editor and reloads the list', async () => {
    vi.mocked(createRuleset).mockResolvedValue({ ...tide, id: 'p3', name: 'Surge' })
    const wrapper = await mountSection()
    await openCreate(wrapper)
    expect(wrapper.find('#calendar-editor-title').text()).toBe('新增曆法 New ruleset')
    await fillValid(wrapper)
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save()
    expect(createRuleset).toHaveBeenCalledWith({
      name: 'Surge',
      offsetHours: 0,
      hoursPerDay: 18,
      minutesPerHour: 40,
      months: [{ name: 'Tide', days: 29 }],
    })
    expect(listRulesets).toHaveBeenCalledTimes(2)
    expect(wrapper.find('#calendar-editor-title').exists()).toBe(false)
  })

  it('edits an own ruleset and saves it by id', async () => {
    vi.mocked(updateRuleset).mockResolvedValue(tide)
    const wrapper = await mountSection()
    await buttonsIn(wrapper, 'Edit')[0]!.trigger('click')
    await flushPromises()
    expect((wrapper.find('#ruleset-name').element as HTMLInputElement).value).toBe('Tide')
    await wrapper.find('#ruleset-name').setValue('Neap')
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save()
    expect(updateRuleset).toHaveBeenCalledWith('p1', expect.objectContaining({ name: 'Neap' }))
  })

  it('reverts the draft to the state it was opened with', async () => {
    const wrapper = await mountSection()
    await buttonsIn(wrapper, 'Edit')[0]!.trigger('click')
    await flushPromises()
    await wrapper.find('#ruleset-name').setValue('Neap')
    const vm = wrapper.vm as unknown as { revert: () => void; dirty: boolean }
    expect(vm.dirty).toBe(true)
    vm.revert()
    await flushPromises()
    expect((wrapper.find('#ruleset-name').element as HTMLInputElement).value).toBe('Tide')
    expect(vm.dirty).toBe(false)
  })

  it('marks the draft dirty for the unsaved-changes guard', async () => {
    const wrapper = await mountSection()
    await openCreate(wrapper)
    await wrapper.find('#ruleset-name').setValue('Surge')
    expect(useDirtyStore().dirtyIds).toEqual(['calendar:project'])
  })

  it('blocks an invalid save with aria-invalid and one status message', async () => {
    const wrapper = await mountSection()
    await openCreate(wrapper)
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save()
    expect(createRuleset).not.toHaveBeenCalled()
    expect(wrapper.find('#ruleset-name').attributes('aria-invalid')).toBe('true')
    expect(useToastStore().current?.text).toBe('請先修正標示的欄位 Fix the marked fields first')
    expect(wrapper.find('#calendar-editor-title').exists()).toBe(true)
  })

  it('keeps the draft and shows the backend message for a duplicate name', async () => {
    vi.mocked(createRuleset).mockRejectedValue({ code: 'invalid', message: '曆法名稱已存在 Name taken' })
    const wrapper = await mountSection()
    await openCreate(wrapper)
    await fillValid(wrapper)
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save()
    expect(useToastStore().current?.text).toBe('曆法名稱已存在 Name taken')
    expect(wrapper.find('#ruleset-name').exists()).toBe(true)
  })

  it('deletes an own ruleset after confirmation', async () => {
    vi.mocked(deleteRuleset).mockResolvedValue(undefined)
    const wrapper = await mountSection()
    await buttonsIn(wrapper, 'Delete')[0]!.trigger('click')
    await flushPromises()
    const confirm = useConfirmStore()
    expect(confirm.request?.danger).toBe(true)
    confirm.answer(true)
    await flushPromises()
    expect(deleteRuleset).toHaveBeenCalledWith('p1')
    expect(listRulesets).toHaveBeenCalledTimes(2)
  })

  it('keeps the ruleset when the deletion is cancelled', async () => {
    const wrapper = await mountSection()
    await buttonsIn(wrapper, 'Delete')[0]!.trigger('click')
    await flushPromises()
    useConfirmStore().answer(false)
    await flushPromises()
    expect(deleteRuleset).not.toHaveBeenCalled()
  })

  it('reorders own rulesets by sending every own id in the new order', async () => {
    vi.mocked(reorderRulesets).mockResolvedValue(undefined)
    const wrapper = await mountSection()
    const down = wrapper.findAll('button[aria-label*="Move down"]')
    const up = wrapper.findAll('button[aria-label*="Move up"]')
    expect(up[0]!.attributes('disabled')).toBeDefined()
    await down[0]!.trigger('click')
    await flushPromises()
    expect(reorderRulesets).toHaveBeenCalledWith(['p2', 'p1'])
  })

  it('tests a date against the selected ruleset', async () => {
    vi.mocked(validateDatetime).mockResolvedValue([])
    const wrapper = await mountSection()
    await buttonsIn(wrapper, 'Test a date')[0]!.trigger('click')
    await flushPromises()
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(validateDatetime).toHaveBeenCalledWith('gregorian', { year: null, month: null, day: null, hour: null, minute: null })
    expect(wrapper.find('[role="status"]').text()).toBe('有效 Valid')
  })

  it('shows the backend message when the list fails to load', async () => {
    vi.mocked(listRulesets).mockRejectedValue({ code: 'sqlite', message: '無法讀取曆法' })
    await mountSection()
    expect(useToastStore().current?.text).toBe('無法讀取曆法')
  })
})

describe('CalendarSettings in a group', () => {
  it('makes only the group rulesets editable', async () => {
    vi.mocked(listRulesets).mockResolvedValue([gregorian, groupRule, { ...groupRule, id: 'g2', name: 'Harbor' }])
    const wrapper = await mountSection('group')
    expect(buttonsIn(wrapper, 'Edit')).toHaveLength(2)
    expect(wrapper.find('#calendar-list-title').exists()).toBe(true)
    expect(wrapper.findAll('[data-ui="tag"]').map((tag) => tag.text())).toEqual([
      '內建 Built-in',
      '群組 Group',
      '群組 Group',
    ])
  })

  it('writes group rulesets under the group guard', async () => {
    const wrapper = await mountSection('group')
    await openCreate(wrapper)
    await wrapper.find('#ruleset-name').setValue('Dock')
    expect(useDirtyStore().dirtyIds).toEqual(['calendar:group'])
  })
})
