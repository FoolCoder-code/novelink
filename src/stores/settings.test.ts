import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { documentDir, homeDir } from '@tauri-apps/api/path'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { useSettingsStore } from './settings'

vi.mock('@tauri-apps/api/path', () => ({ documentDir: vi.fn(async () => ''), homeDir: vi.fn(async () => '') }))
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

describe('settings store default paths', () => {
  function stored(values: Record<string, string | null>) {
    vi.mocked(getSetting).mockImplementation(async (key: string) => values[key] ?? null)
  }

  it('reads the project folder from the existing defaultProjectsFolder key', async () => {
    stored({ defaultProjectsFolder: JSON.stringify('/home/me/Novelink') })
    const settings = useSettingsStore()
    await settings.loadDefaultPaths()
    expect(getSetting).toHaveBeenCalledWith('defaultProjectsFolder')
    expect(settings.projectFolder).toBe('/home/me/Novelink')
  })

  it('ignores malformed path values', async () => {
    stored({ defaultProjectsFolder: '{bad', defaultGroupFolder: '42' })
    const settings = useSettingsStore()
    await settings.loadDefaultPaths()
    expect(settings.projectFolder).toBe('')
    expect(settings.groupFolder).toBe('')
  })

  it('uses the group own path when sync is off', async () => {
    stored({
      defaultProjectsFolder: JSON.stringify('/p'),
      defaultGroupFolder: JSON.stringify('/g'),
      groupFolderFollowsProject: 'false',
    })
    const settings = useSettingsStore()
    await settings.loadDefaultPaths()
    expect(settings.effectiveFolder('group')).toBe('/g')
    expect(settings.effectiveFolder('project')).toBe('/p')
  })

  it('makes the effective group default equal the project path when sync is on', async () => {
    stored({
      defaultProjectsFolder: JSON.stringify('/p'),
      defaultGroupFolder: JSON.stringify('/g'),
      groupFolderFollowsProject: 'true',
    })
    const settings = useSettingsStore()
    await settings.loadDefaultPaths()
    expect(settings.effectiveFolder('group')).toBe('/p')
    expect(settings.effectiveGroupFolder).toBe('/p')
  })

  it('keeps the stored group path unchanged when sync is toggled on then off', async () => {
    vi.mocked(setSetting).mockResolvedValue(undefined)
    stored({ defaultGroupFolder: JSON.stringify('/g') })
    const settings = useSettingsStore()
    await settings.loadDefaultPaths()
    vi.mocked(setSetting).mockClear()

    await settings.setGroupFollowsProject(true)
    await settings.setGroupFollowsProject(false)

    expect(settings.groupFolder).toBe('/g')
    expect(settings.effectiveFolder('group')).toBe('/g')
    const writtenKeys = vi.mocked(setSetting).mock.calls.map(([key]) => key)
    expect(writtenKeys).toEqual(['groupFolderFollowsProject', 'groupFolderFollowsProject'])
    expect(writtenKeys).not.toContain('defaultGroupFolder')
  })

  it('persists the group path and sync flag under their own keys', async () => {
    vi.mocked(setSetting).mockResolvedValue(undefined)
    const settings = useSettingsStore()
    await settings.setGroupFolder('/g2')
    await settings.setGroupFollowsProject(true)
    expect(setSetting).toHaveBeenNthCalledWith(1, 'defaultGroupFolder', '"/g2"')
    expect(setSetting).toHaveBeenNthCalledWith(2, 'groupFolderFollowsProject', 'true')
  })

  it('rolls back the sync flag and toasts when the write fails', async () => {
    vi.mocked(setSetting).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    const settings = useSettingsStore()
    await settings.setGroupFollowsProject(true)
    expect(settings.groupFollowsProject).toBe(false)
    expect(useToastStore().current).toMatchObject({ text: '寫入失敗', kind: 'error' })
    useToastStore().clear()
  })
})

describe('handle sync default', () => {
  it('is on unless it was turned off', async () => {
    vi.mocked(getSetting).mockResolvedValue(null)
    const settings = useSettingsStore()
    await settings.load()
    expect(settings.handleSyncByDefault).toBe(true)
    vi.mocked(getSetting).mockResolvedValue('false')
    await settings.load()
    expect(settings.handleSyncByDefault).toBe(false)
  })

  it('loads a stored true', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'handleSyncByDefault' ? 'true' : null))
    const settings = useSettingsStore()
    await settings.load()
    expect(settings.handleSyncByDefault).toBe(true)
  })

  it('persists under its own key and keeps the new value', async () => {
    vi.mocked(setSetting).mockResolvedValue(undefined)
    const settings = useSettingsStore()
    await settings.setHandleSyncByDefault(true)
    expect(settings.handleSyncByDefault).toBe(true)
    expect(setSetting).toHaveBeenCalledWith('handleSyncByDefault', 'true')
  })

  it('rolls back and toasts when the write fails', async () => {
    vi.mocked(setSetting).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    const settings = useSettingsStore()
    await settings.setHandleSyncByDefault(false)
    expect(settings.handleSyncByDefault).toBe(true)
    expect(useToastStore().current).toMatchObject({ text: '寫入失敗', kind: 'error' })
    useToastStore().clear()
  })
})

describe('autosave', () => {
  it('stores as soon as the typing pauses unless told otherwise, and reads what was chosen', async () => {
    for (const [raw, value] of [[null, 'pause'], ['"off"', 'off'], ['30', 30], ['7', 'pause'], ['{x', 'pause']] as const) {
      setActivePinia(createPinia())
      vi.mocked(getSetting).mockImplementation(async (key) => (key === 'editorAutosaveSeconds' ? raw : null))
      const store = useSettingsStore()
      await store.load()
      expect(store.autosave).toBe(value)
    }
  })
})

describe('default folders', () => {
  it('are the documents folder of the system until the user picks one', async () => {
    vi.mocked(documentDir).mockResolvedValue('/home/a/文件')
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'defaultGroupFolder' ? '"/g"' : null))
    const store = useSettingsStore()
    await store.loadDefaultPaths()
    expect([store.projectFolder, store.groupFolder]).toEqual(['/home/a/文件', '/g'])
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('are the home folder where the system has no such folder', async () => {
    vi.mocked(documentDir).mockRejectedValueOnce(new Error('none'))
    vi.mocked(homeDir).mockResolvedValueOnce('/home/a')
    vi.mocked(getSetting).mockResolvedValue(null)
    const store = useSettingsStore()
    await store.loadDefaultPaths()
    expect(store.projectFolder).toBe('/home/a')
  })
})

describe('focus status bar', () => {
  it('shows only while there is a message unless another choice was stored', async () => {
    vi.mocked(getSetting).mockResolvedValue(null)
    const settings = useSettingsStore()
    await settings.load()
    expect(settings.focusStatusBar).toBe('message')
    vi.mocked(getSetting).mockImplementation(async (key: string) => (key === 'focusStatusBar' ? '"never"' : null))
    await settings.load()
    expect(settings.focusStatusBar).toBe('never')
    vi.mocked(getSetting).mockImplementation(async (key: string) => (key === 'focusStatusBar' ? '"sometimes"' : null))
    await settings.load()
    expect(settings.focusStatusBar).toBe('message')
  })

  it('persists the choice under its own key', async () => {
    vi.mocked(setSetting).mockResolvedValue(undefined)
    const settings = useSettingsStore()
    await settings.setFocusStatusBar('always')
    expect(setSetting).toHaveBeenCalledWith('focusStatusBar', '"always"')
    expect(settings.focusStatusBar).toBe('always')
  })
})
