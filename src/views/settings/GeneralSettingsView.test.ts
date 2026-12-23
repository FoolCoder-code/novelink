import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PROJECT_GENERAL_EMPTY, getProjectGeneral, setProjectGeneral, type ProjectGeneral } from '@/api/projectGeneral'
import { useToastStore } from '@/stores/toast'
import GeneralSettingsView from './GeneralSettingsView.vue'

vi.mock('@/api/projectGeneral', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/projectGeneral')>()),
  getProjectGeneral: vi.fn(),
  setProjectGeneral: vi.fn(),
}))

const stored: ProjectGeneral = {
  ...PROJECT_GENERAL_EMPTY,
  name: '灰港之夜',
  notes: '北方潮汐的夜班信差',
  backupEnabled: true,
  backupIntervalMinutes: 30,
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getProjectGeneral).mockResolvedValue(structuredClone(stored))
  vi.mocked(setProjectGeneral).mockImplementation(async (patch) => ({ ...stored, ...patch }) as ProjectGeneral)
})

async function mountView() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/settings/project', component: { template: '<div />' } },
      { path: '/settings/project/general', component: GeneralSettingsView },
    ],
  })
  await router.push('/settings/project/general')
  const wrapper = mount(GeneralSettingsView, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

function button(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.findAll('.nl-settings-layout__actions button').find((item) => item.text().includes(text))!
}

function field(wrapper: ReturnType<typeof mount>, selector: string) {
  return wrapper.find<HTMLInputElement>(selector)
}

describe('GeneralSettingsView', () => {
  it('shows the project shell with all three sub-nav items and the general header', async () => {
    const wrapper = await mountView()
    expect(wrapper.find('h1').text()).toBe('專案設定 · 一般 Project settings · General')
    expect(wrapper.find('.nl-settings-layout__nav-title').text()).toBe('專案設定 Project')
    const links = wrapper.findAll('.nl-settings-layout__nav a')
    expect(links.map((link) => link.text())).toEqual(['一般 General', '中繼資料 Metadata', '曆法 Calendar'])
    expect(links.map((link) => link.attributes('href'))).toEqual([
      '/settings/project/general',
      '/settings/project/metadata',
      '/settings/project/calendar',
    ])
  })

  it('loads the stored name, notes and backup settings', async () => {
    const wrapper = await mountView()
    expect(field(wrapper, '#general-name').element.value).toBe('灰港之夜')
    expect(field(wrapper, '#general-notes').element.value).toBe('北方潮汐的夜班信差')
    expect(wrapper.get('#general-backup-enabled').attributes('aria-checked')).toBe('true')
    expect(field(wrapper, '#general-backup-interval').element.value).toBe('30')
  })

  it('tags the backup as not active yet', async () => {
    const wrapper = await mountView()
    expect(wrapper.get('[aria-labelledby="general-backup-title"] .nl-settings-card__off').text()).toBe('尚未啟用 Not active yet')
  })

  it('keeps Revert and Save disabled while clean', async () => {
    const wrapper = await mountView()
    expect(button(wrapper, 'Revert').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'Save').attributes('disabled')).toBeDefined()
  })

  it('enables Save on a name change and Revert puts the stored name back', async () => {
    const wrapper = await mountView()
    await field(wrapper, '#general-name').setValue('新名稱')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeUndefined()
    expect(button(wrapper, 'Revert').attributes('disabled')).toBeUndefined()
    await button(wrapper, 'Revert').trigger('click')
    expect(field(wrapper, '#general-name').element.value).toBe('灰港之夜')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeDefined()
  })

  it('toggles the backup switch and marks the draft dirty', async () => {
    const wrapper = await mountView()
    await wrapper.get('#general-backup-enabled').trigger('click')
    expect(wrapper.get('#general-backup-enabled').attributes('aria-checked')).toBe('false')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeUndefined()
  })

  it('turns the scene level off for the project', async () => {
    const wrapper = await mountView()
    await wrapper.get('#general-use-scenes').trigger('click')
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect(setProjectGeneral).toHaveBeenCalledWith(expect.objectContaining({ useScenes: false }))
  })

  it('saves the whole draft, including the chosen backup interval, and returns to clean', async () => {
    const wrapper = await mountView()
    await field(wrapper, '#general-notes').setValue('新備註')
    await field(wrapper, '#general-backup-interval').setValue('60')
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect(setProjectGeneral).toHaveBeenCalledWith({
      name: '灰港之夜',
      notes: '新備註',
      useScenes: true,
      backupEnabled: true,
      backupIntervalMinutes: 60,
    })
    expect(button(wrapper, 'Save').attributes('disabled')).toBeDefined()
  })

  it('marks an empty name invalid, shows one toast, and does not save', async () => {
    const wrapper = await mountView()
    await field(wrapper, '#general-name').setValue('   ')
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect(setProjectGeneral).not.toHaveBeenCalled()
    expect(field(wrapper, '#general-name').attributes('aria-invalid')).toBe('true')
    expect(field(wrapper, '#general-notes').attributes('aria-invalid')).toBe('false')
    expect(useToastStore().current?.text).toBe('請先修正標示的欄位 Fix the marked fields first')
    expect(useToastStore().current?.kind).toBe('error')
  })

  it('marks overlong notes invalid and does not save', async () => {
    const wrapper = await mountView()
    await field(wrapper, '#general-notes').setValue('字'.repeat(5001))
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect(setProjectGeneral).not.toHaveBeenCalled()
    expect(field(wrapper, '#general-notes').attributes('aria-invalid')).toBe('true')
  })

  it('reports a failed save through the toast and keeps the draft dirty', async () => {
    const wrapper = await mountView()
    vi.mocked(setProjectGeneral).mockRejectedValueOnce(new Error('disk full'))
    await field(wrapper, '#general-name').setValue('灰港')
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect(useToastStore().current?.kind).toBe('error')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeUndefined()
  })
})
