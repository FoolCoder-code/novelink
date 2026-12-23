import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import EntryDefaultsSettings from './EntryDefaultsSettings.vue'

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

describe('EntryDefaultsSettings', () => {
  it('is on by default, as entries are created', () => {
    const w = mount(EntryDefaultsSettings)
    expect(toggle(w, 'handle-sync-default').attributes('aria-checked')).toBe('true')
    expect(w.get('label[for="handle-sync-default"]').text()).toContain('新條目的 @handle 跟隨名稱')
  })

  it('persists the switch under handleSyncByDefault', async () => {
    const w = mount(EntryDefaultsSettings)
    await toggle(w, 'handle-sync-default').trigger('click')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('handleSyncByDefault', 'false')
    expect(toggle(w, 'handle-sync-default').attributes('aria-checked')).toBe('false')
  })

  it('shows the saved value', () => {
    useSettingsStore().handleSyncByDefault = false
    const w = mount(EntryDefaultsSettings)
    expect(toggle(w, 'handle-sync-default').attributes('aria-checked')).toBe('false')
  })

  it('toasts and keeps the old value when saving fails', async () => {
    vi.mocked(setSetting).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    const w = mount(EntryDefaultsSettings)
    await toggle(w, 'handle-sync-default').trigger('click')
    await flushPromises()
    expect(toggle(w, 'handle-sync-default').attributes('aria-checked')).toBe('true')
    expect(useToastStore().current?.text).toBe('寫入失敗')
    useToastStore().clear()
  })

})
