import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import GeneralSettings from './GeneralSettings.vue'

vi.mock('@/api/registry')

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

const toggle = (w: ReturnType<typeof mount>, id: string) => w.get(`#${id}`)
const flip = (w: ReturnType<typeof mount>, id: string) => toggle(w, id).setValue(!isOn(w, id))
const isOn = (w: ReturnType<typeof mount>, id: string) => (w.get(`#${id}`).element as HTMLInputElement).checked

describe('GeneralSettings layout', () => {
  it('shows the right-panel switch with an info tip before its title', () => {
    const w = mount(GeneralSettings)
    expect(w.get('label[for="inspector-persistent"]').text()).toContain('右側面板常駐 Keep the right panel visible')
    expect(w.get('[data-ui="switch-row"]').element.firstElementChild?.getAttribute('data-ui')).toBe('info-tip')
    expect(w.get('[role="tooltip"]').text()).toContain('Shown only when it has content')
    expect(isOn(w, 'inspector-persistent')).toBe(false)
  })

  it('reflects the stored value and toggles it', async () => {
    useSettingsStore().inspectorPersistent = true
    const w = mount(GeneralSettings)
    expect(isOn(w, 'inspector-persistent')).toBe(true)
    await flip(w, 'inspector-persistent')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('inspectorPersistent', 'false')
  })
})

describe('GeneralSettings new entry handle', () => {
  it('is off by default, matching entries created without sync', () => {
    const w = mount(GeneralSettings)
    expect(isOn(w, 'handle-sync-default')).toBe(false)
    expect(w.get('label[for="handle-sync-default"]').text()).toContain('新條目的 @handle 跟隨名稱')
  })

  it('persists the switch under handleSyncByDefault', async () => {
    const w = mount(GeneralSettings)
    await flip(w, 'handle-sync-default')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('handleSyncByDefault', 'true')
    expect(isOn(w, 'handle-sync-default')).toBe(true)
  })

  it('shows the saved value', () => {
    useSettingsStore().handleSyncByDefault = true
    const w = mount(GeneralSettings)
    expect(isOn(w, 'handle-sync-default')).toBe(true)
  })

  it('toasts and keeps the old value when saving fails', async () => {
    vi.mocked(setSetting).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    const w = mount(GeneralSettings)
    await flip(w, 'handle-sync-default')
    await flushPromises()
    expect(isOn(w, 'handle-sync-default')).toBe(false)
    expect(useToastStore().current?.text).toBe('寫入失敗')
    useToastStore().clear()
  })

  it('still renders the default locations section', () => {
    const w = mount(GeneralSettings)
    expect(w.find('#default-project-folder').exists()).toBe(true)
  })
})
