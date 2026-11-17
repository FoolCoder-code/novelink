import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { call } from '@/api/ipc'
import { GROUP_SETTINGS_EMPTY, type GroupMember, type GroupSettings } from '@/api/groupSettings'
import GroupMembersSettingsView from './GroupMembersSettingsView.vue'

vi.mock('@/api/ipc', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/ipc')>()),
  call: vi.fn(),
}))

const ann: GroupMember = { projectId: 'p-ann', path: '/w/ann', name: 'Ann Book', status: 'found' }
const gone: GroupMember = { projectId: 'p-gone', path: '/w/gone', name: null, status: 'missing' }
const stuck: GroupMember = { projectId: 'p-stuck', path: '/w/stuck', name: null, status: 'unreadable' }
const zed: GroupMember = { projectId: 'p-zed', path: '/a/zed', name: 'Zed', status: 'found' }

function settingsWith(members: GroupMember[]): GroupSettings {
  return { ...GROUP_SETTINGS_EMPTY, name: '灰港宇宙', members }
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

async function mountWith(members: GroupMember[]) {
  vi.mocked(call).mockResolvedValue(settingsWith(members))
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/group/settings/members', component: GroupMembersSettingsView }],
  })
  await router.push('/group/settings/members')
  const wrapper = mount(GroupMembersSettingsView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

function rows(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAll('.nl-members__row')
}

describe('GroupMembersSettingsView', () => {
  it('reads the settings and shows the group sub-nav with members selected', async () => {
    const wrapper = await mountWith([ann])
    expect(call).toHaveBeenCalledWith('group_settings_get')
    expect(wrapper.find('h1').text()).toBe('群組設定 · 成員專案 Group settings · Members')
    expect(wrapper.findAll('[data-ui="side-frame-nav"] > [data-ui="side-links"] a').map((link) => link.text())).toEqual([
      '曆法 Calendar',
      '一般 General',
      '成員專案 Members',
    ])
    expect(wrapper.find('a[href="/group/settings/members"]').attributes('aria-current')).toBe('page')
  })

  it('lists each member with its name and path', async () => {
    const wrapper = await mountWith([ann])
    expect(rows(wrapper)).toHaveLength(1)
    expect(rows(wrapper)[0]!.find('.nl-members__name').text()).toBe('Ann Book')
    expect(rows(wrapper)[0]!.find('.nl-members__path').text()).toBe('/w/ann')
    expect(rows(wrapper)[0]!.find('.nl-members__missing').exists()).toBe(false)
  })

  it('marks a member whose file is missing with a text label', async () => {
    const wrapper = await mountWith([ann, gone])
    const missing = rows(wrapper).find((row) => row.text().includes('/w/gone'))!
    expect(missing.find('.nl-members__missing').text()).toBe('找不到檔案 File missing')
    expect(missing.find('.nl-members__name').text()).toBe('未命名專案 Untitled project')
  })

  it('shows a neutral name state, not missing, when the member name cannot be read', async () => {
    const wrapper = await mountWith([stuck])
    const row = rows(wrapper)[0]!
    expect(row.find('.nl-members__missing').exists()).toBe(false)
    expect(row.find('.nl-members__name').text()).toBe('名稱無法讀取 Name unavailable')
    expect(row.find('.nl-members__path').text()).toBe('/w/stuck')
  })

  it('shows a plain empty state when no project is a member', async () => {
    const wrapper = await mountWith([])
    expect(rows(wrapper)).toHaveLength(0)
    expect(wrapper.find('.nl-members__empty').text()).toContain('No member projects yet')
  })

  it('offers no add, remove or save actions', async () => {
    const wrapper = await mountWith([ann])
    expect(wrapper.findAll('button').filter((button) => /Save|Revert|Add|Remove|移出|加入/.test(button.text()))).toEqual([])
    expect(wrapper.find('[data-ui="side-frame-actions"]').findAll('button')).toEqual([])
  })

  it('sorts by name with unnamed members last, then by path when the sort select changes', async () => {
    const wrapper = await mountWith([gone, ann, zed])
    expect(rows(wrapper).map((row) => row.find('.nl-members__path').text())).toEqual([
      '/w/ann',
      '/a/zed',
      '/w/gone',
    ])
    await wrapper.get('select[aria-label="排序 Sort"]').setValue('path')
    await flushPromises()
    expect(rows(wrapper).map((row) => row.find('.nl-members__path').text())).toEqual([
      '/a/zed',
      '/w/ann',
      '/w/gone',
    ])
  })
})
