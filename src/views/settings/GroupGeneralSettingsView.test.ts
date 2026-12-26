import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { call } from '@/api/ipc'
import { GROUP_SETTINGS_EMPTY, type GroupSettings } from '@/api/groupSettings'
import { useToastStore } from '@/stores/toast'
import GroupGeneralSettingsView from './GroupGeneralSettingsView.vue'

vi.mock('@/api/ipc', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/ipc')>()),
  call: vi.fn(),
}))

const stored: GroupSettings = {
  ...GROUP_SETTINGS_EMPTY,
  name: '灰港宇宙',
  description: '共用灰港世界觀的系列專案',
  defaultEventScope: 'group',
}

let current: GroupSettings

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  current = { ...stored }
  vi.mocked(call).mockImplementation(async (command: string, args?: unknown) => {
    if (command === 'group_settings_get') return { ...current }
    if (command === 'group_settings_set') {
      current = { ...current, ...(args as { patch: Partial<GroupSettings> }).patch }
      return { ...current }
    }
    if (command === 'backup_state') return { enabled: false, intervalMinutes: 30, backups: [] }
    throw new Error(`unexpected ${command}`)
  })
})

async function mountView() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/group/settings/general', component: GroupGeneralSettingsView }],
  })
  await router.push('/group/settings/general')
  const wrapper = mount(GroupGeneralSettingsView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

function button(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.find('.nl-settings-layout__actions').findAll('button').find((item) => item.text().includes(text))!
}

function input(wrapper: ReturnType<typeof mount>, id: string) {
  return wrapper.find(`#${id}`)
}

describe('GroupGeneralSettingsView', () => {
  it('shows the group header, the group sub-nav and the stored fields', async () => {
    const wrapper = await mountView()
    expect(wrapper.find('h1').text()).toBe('群組設定 · 灰港宇宙 Group settings · 灰港宇宙')
    const links = wrapper.findAll('.nl-settings-layout__nav a')
    expect(links.map((link) => link.text())).toEqual(['一般 General', '成員專案 Members', '曆法 Calendar'])
    expect(links.map((link) => link.attributes('href'))).toEqual([
      '/group/settings/general',
      '/group/settings/members',
      '/group/settings/calendar',
    ])
    expect((input(wrapper, 'group-name').element as HTMLInputElement).value).toBe('灰港宇宙')
    expect((input(wrapper, 'group-description').element as HTMLTextAreaElement).value).toBe('共用灰港世界觀的系列專案')
    expect((input(wrapper, 'group-event-scope').element as HTMLSelectElement).value).toBe('group')
  })

  it('tags the shared rules as not active yet', async () => {
    const wrapper = await mountView()
    expect(wrapper.get('[aria-labelledby="group-sharing-title"] .nl-settings-card__off').text()).toBe('尚未啟用 Not active yet')
  })

  it('keeps Revert and Save disabled until a field changes', async () => {
    const wrapper = await mountView()
    expect(button(wrapper, 'Revert').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'Save').attributes('disabled')).toBeDefined()
    await input(wrapper, 'group-name').setValue('灰港')
    expect(button(wrapper, 'Revert').attributes('disabled')).toBeUndefined()
    expect(button(wrapper, 'Save').attributes('disabled')).toBeUndefined()
  })

  it('restores the stored values on Revert', async () => {
    const wrapper = await mountView()
    await input(wrapper, 'group-name').setValue('改名')
    await input(wrapper, 'group-description').setValue('改簡介')
    await button(wrapper, 'Revert').trigger('click')
    expect((input(wrapper, 'group-name').element as HTMLInputElement).value).toBe('灰港宇宙')
    expect((input(wrapper, 'group-description').element as HTMLTextAreaElement).value).toBe('共用灰港世界觀的系列專案')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeDefined()
  })

  it('saves the trimmed name and the scopes, then clears the dirty state', async () => {
    const wrapper = await mountView()
    await input(wrapper, 'group-name').setValue('  灰港宇宙 II  ')
    await input(wrapper, 'group-entry-scope').setValue('group')
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect(call).toHaveBeenLastCalledWith('group_settings_set', {
      patch: {
        name: '灰港宇宙 II',
        description: '共用灰港世界觀的系列專案',
        defaultEntryScope: 'group',
        defaultEventScope: 'group',
      },
    })
    expect((input(wrapper, 'group-name').element as HTMLInputElement).value).toBe('灰港宇宙 II')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeDefined()
  })

  it('refuses a blank name with a toast and no write', async () => {
    const wrapper = await mountView()
    await input(wrapper, 'group-name').setValue('   ')
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect(call).not.toHaveBeenCalledWith('group_settings_set', expect.anything())
    expect(input(wrapper, 'group-name').attributes('aria-invalid')).toBe('true')
    expect(useToastStore().current?.text).toBe('請先修正標示的欄位 Fix the marked fields first')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeUndefined()
  })

  it('marks an overlong description and refuses the save', async () => {
    const wrapper = await mountView()
    await input(wrapper, 'group-description').setValue('字'.repeat(2001))
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect(input(wrapper, 'group-description').attributes('aria-invalid')).toBe('true')
    expect(input(wrapper, 'group-name').attributes('aria-invalid')).not.toBe('true')
    expect(call).not.toHaveBeenCalledWith('group_settings_set', expect.anything())
  })

  it('keeps the draft and shows the backend error when the save fails', async () => {
    const wrapper = await mountView()
    vi.mocked(call).mockImplementation(async () => {
      throw { code: 'invalid', message: 'invalid: group settings name: is required' }
    })
    await input(wrapper, 'group-name').setValue('新名')
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect((input(wrapper, 'group-name').element as HTMLInputElement).value).toBe('新名')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeUndefined()
    expect(useToastStore().current).not.toBeNull()
  })

  it('has no danger zone or cover control', async () => {
    const wrapper = await mountView()
    expect(wrapper.text()).not.toContain('解散')
    expect(wrapper.text()).not.toContain('Dissolve')
    expect(wrapper.find('input[type="file"]').exists()).toBe(false)
  })

  it('has its own backup card, as a project has', async () => {
    const wrapper = await mountView()
    expect(wrapper.find('#backup-enabled').exists()).toBe(true)
    expect(call).toHaveBeenCalledWith('backup_state')
  })
})
