import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { useSettingsStore } from './settings'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('settings store load', () => {
  it('defaults to false when the setting is absent', async () => {
    vi.mocked(getSetting).mockResolvedValue(null)
    const settings = useSettingsStore()
    await settings.load()
    expect(getSetting).toHaveBeenCalledWith('inspectorPersistent')
    expect(settings.inspectorPersistent).toBe(false)
  })

  it('reads a stored true', async () => {
    vi.mocked(getSetting).mockResolvedValue('true')
    const settings = useSettingsStore()
    await settings.load()
    expect(settings.inspectorPersistent).toBe(true)
  })

  it('reads a stored false', async () => {
    vi.mocked(getSetting).mockResolvedValue('false')
    const settings = useSettingsStore()
    settings.inspectorPersistent = true
    await settings.load()
    expect(settings.inspectorPersistent).toBe(false)
  })

  it('treats bad JSON as false', async () => {
    vi.mocked(getSetting).mockResolvedValue('{not json')
    const settings = useSettingsStore()
    settings.inspectorPersistent = true
    await settings.load()
    expect(settings.inspectorPersistent).toBe(false)
  })

  it('treats a non-boolean JSON value as false', async () => {
    vi.mocked(getSetting).mockResolvedValue('"yes"')
    const settings = useSettingsStore()
    await settings.load()
    expect(settings.inspectorPersistent).toBe(false)
  })

  it('does not throw when the read fails', async () => {
    vi.mocked(getSetting).mockRejectedValue({ code: 'sqlite', message: 'db busy' })
    const settings = useSettingsStore()
    await expect(settings.load()).resolves.toBeUndefined()
    expect(settings.inspectorPersistent).toBe(false)
  })
})

describe('settings store set', () => {
  it('writes the JSON boolean and updates state', async () => {
    vi.mocked(setSetting).mockResolvedValue(undefined)
    const settings = useSettingsStore()
    await settings.setInspectorPersistent(true)
    expect(setSetting).toHaveBeenCalledWith('inspectorPersistent', 'true')
    expect(settings.inspectorPersistent).toBe(true)
  })

  it('rolls back and shows a toast when the write fails', async () => {
    vi.mocked(setSetting).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    const settings = useSettingsStore()
    await settings.setInspectorPersistent(true)
    expect(settings.inspectorPersistent).toBe(false)
    expect(useToastStore().current).toMatchObject({ text: '寫入失敗', kind: 'error' })
    useToastStore().clear()
  })
})
