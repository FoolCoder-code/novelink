import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createRuleset, listRulesets, type EffectiveRuleset } from '@/api/calendar'
import CalendarSettingsView from './CalendarSettingsView.vue'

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

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(listRulesets).mockResolvedValue([gregorian])
})

async function mountView(own: 'project' | 'group') {
  const path = own === 'project' ? '/settings/project/calendar' : '/group/settings/calendar'
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/settings/project/calendar', component: CalendarSettingsView, props: { own: 'project' } },
      { path: '/group/settings/calendar', component: CalendarSettingsView, props: { own: 'group' } },
    ],
  })
  await router.push(path)
  const wrapper = mount(CalendarSettingsView, { props: { own }, global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

function header(wrapper: ReturnType<typeof mount>) {
  return wrapper.find('.nl-settings-layout__actions')
}

function save(wrapper: ReturnType<typeof mount>) {
  return header(wrapper).findAll('button').find((button) => button.text().includes('Save'))!
}

function newRuleset(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAll('button').find((button) => button.text().includes('New ruleset'))!
}

function revert(wrapper: ReturnType<typeof mount>) {
  return header(wrapper).findAll('button').find((button) => button.text().includes('Revert'))!
}

describe('CalendarSettingsView', () => {
  it('shows the project shell with the calendar section and the project header', async () => {
    const wrapper = await mountView('project')
    expect(wrapper.find('h1').text()).toBe('專案設定 · 曆法 Project settings · Calendar')
    expect(wrapper.find('.nl-settings-layout__nav-title').text()).toBe('專案設定 Project')
    const links = wrapper.findAll('.nl-settings-layout__nav a')
    expect(links.map((link) => link.text())).toEqual(['一般 General', '中繼資料 Metadata', '曆法 Calendar', '群組與位置 Group and location', '別名與匯出 Aliases and export', '危險區 Danger zone'])
    expect(links.map((link) => link.attributes('href'))).toEqual([
      '/settings/project/general',
      '/settings/project/metadata',
      '/settings/project/calendar',
      '/settings/project/location',
      '/settings/project/export',
      '/settings/project/danger',
    ])
    expect(wrapper.find('#calendar-list-title').exists()).toBe(true)
  })

  it('shows the group shell with the group header and link', async () => {
    const wrapper = await mountView('group')
    expect(wrapper.find('h1').text()).toBe('群組設定 · 曆法 Group settings · Calendar')
    expect(wrapper.find('.nl-settings-layout__nav-title').text()).toBe('群組設定 Group')
    const links = wrapper.findAll('.nl-settings-layout__nav a')
    expect(links.map((link) => link.text())).toEqual(['一般 General', '成員專案 Members', '曆法 Calendar'])
    expect(links.map((link) => link.attributes('href'))).toEqual([
      '/group/settings/general',
      '/group/settings/members',
      '/group/settings/calendar',
    ])
  })

  it('disables Revert and Save until the draft changes', async () => {
    const wrapper = await mountView('project')
    expect(revert(wrapper).attributes('disabled')).toBeDefined()
    expect(save(wrapper).attributes('disabled')).toBeDefined()
    await newRuleset(wrapper).trigger('click')
    await flushPromises()
    await wrapper.find('#ruleset-name').setValue('Surge')
    expect(save(wrapper).attributes('disabled')).toBeUndefined()
    expect(revert(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('saves the draft from the primary button', async () => {
    vi.mocked(createRuleset).mockResolvedValue({ ...gregorian, id: 'p1', name: 'Surge' })
    const wrapper = await mountView('project')
    await newRuleset(wrapper).trigger('click')
    await flushPromises()
    await wrapper.find('#ruleset-name').setValue('Surge')
    await wrapper.find('#ruleset-hours').setValue('18')
    await wrapper.find('#ruleset-minutes').setValue('40')
    await wrapper.findAll('button').find((button) => button.text().includes('Add month'))!.trigger('click')
    await wrapper.find('input[aria-label*="Month 1 name"]').setValue('Tide')
    await wrapper.find('input[aria-label*="Month 1 days"]').setValue('29')
    await save(wrapper).trigger('click')
    await flushPromises()
    expect(createRuleset).toHaveBeenCalledWith({
      name: 'Surge',
      offsetHours: 0,
      hoursPerDay: 18,
      minutesPerHour: 40,
      months: [{ name: 'Tide', days: 29 }],
    })
  })

  it('keeps exactly one primary button in the header', async () => {
    const wrapper = await mountView('group')
    expect(header(wrapper).findAll('.nl-btn--primary')).toHaveLength(1)
  })
})
