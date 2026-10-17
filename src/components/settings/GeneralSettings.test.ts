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

describe('GeneralSettings layout', () => {
  it('shows the right-panel switch with an info tip before its title', () => {
    const w = mount(GeneralSettings)
    expect(w.get('label[for="inspector-persistent"]').text()).toContain('右側面板常駐 Keep the right panel visible')
    expect(w.get('.nl-switch').element.firstElementChild?.classList).toContain('info-tip')
    expect(w.get('[role="tooltip"]').text()).toContain('Shown only when it has content')
    expect(toggle(w, 'inspector-persistent').attributes('aria-checked')).toBe('false')
  })

  it('reflects the stored value and toggles it', async () => {
    useSettingsStore().inspectorPersistent = true
    const w = mount(GeneralSettings)
    expect(toggle(w, 'inspector-persistent').attributes('aria-checked')).toBe('true')
    await toggle(w, 'inspector-persistent').trigger('click')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('inspectorPersistent', 'false')
  })
})

describe('GeneralSettings new entry handle', () => {
  it('is off by default, matching entries created without sync', () => {
    const w = mount(GeneralSettings)
    expect(toggle(w, 'handle-sync-default').attributes('aria-checked')).toBe('false')
    expect(w.get('label[for="handle-sync-default"]').text()).toContain('新條目的 @handle 跟隨名稱')
  })

  it('persists the switch under handleSyncByDefault', async () => {
    const w = mount(GeneralSettings)
    await toggle(w, 'handle-sync-default').trigger('click')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('handleSyncByDefault', 'true')
    expect(toggle(w, 'handle-sync-default').attributes('aria-checked')).toBe('true')
  })

  it('shows the saved value', () => {
    useSettingsStore().handleSyncByDefault = true
    const w = mount(GeneralSettings)
    expect(toggle(w, 'handle-sync-default').attributes('aria-checked')).toBe('true')
  })

  it('toasts and keeps the old value when saving fails', async () => {
    vi.mocked(setSetting).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    const w = mount(GeneralSettings)
    await toggle(w, 'handle-sync-default').trigger('click')
    await flushPromises()
    expect(toggle(w, 'handle-sync-default').attributes('aria-checked')).toBe('false')
    expect(useToastStore().current?.text).toBe('寫入失敗')
    useToastStore().clear()
  })

  it('still renders the default locations section', () => {
    const w = mount(GeneralSettings)
    expect(w.find('#default-project-folder').exists()).toBe(true)
  })
})
