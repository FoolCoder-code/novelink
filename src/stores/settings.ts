import { defineStore } from 'pinia'
import { computed, ref, type Ref } from 'vue'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'

const INSPECTOR_KEY = 'inspectorPersistent'
const PROJECT_FOLDER_KEY = 'defaultProjectsFolder'
const GROUP_FOLDER_KEY = 'defaultGroupFolder'
const GROUP_FOLLOWS_KEY = 'groupFolderFollowsProject'
const HANDLE_SYNC_KEY = 'handleSyncByDefault'

export type FolderKind = 'project' | 'group'

function parseBoolean(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  try {
    return JSON.parse(raw) === true
  } catch {
    return false
  }
}

function parsePath(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  try {
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === 'string' ? parsed : ''
  } catch {
    return ''
  }
}

async function readOr<T>(key: string, parse: (raw: unknown) => T, fallback: T): Promise<T> {
  try {
    return parse(await getSetting(key))
  } catch {
    return fallback
  }
}

/** App-level settings kept in the registry. */
export const useSettingsStore = defineStore('settings', () => {
  const inspectorPersistent = ref(false)
  const projectFolder = ref('')
  const groupFolder = ref('')
  const groupFollowsProject = ref(false)
  const handleSyncByDefault = ref(false)

  /** The group default in effect: the project folder while synced, otherwise the group's own path. */
  const effectiveGroupFolder = computed(() => (groupFollowsProject.value ? projectFolder.value : groupFolder.value))

  function effectiveFolder(kind: FolderKind): string {
    return kind === 'group' ? effectiveGroupFolder.value : projectFolder.value
  }

  async function loadDefaultPaths() {
    projectFolder.value = await readOr(PROJECT_FOLDER_KEY, parsePath, '')
    groupFolder.value = await readOr(GROUP_FOLDER_KEY, parsePath, '')
    groupFollowsProject.value = await readOr(GROUP_FOLLOWS_KEY, parseBoolean, false)
  }

  async function load() {
    try {
      inspectorPersistent.value = parseBoolean(await getSetting(INSPECTOR_KEY))
    } catch {
      inspectorPersistent.value = false
    }
    handleSyncByDefault.value = await readOr(HANDLE_SYNC_KEY, parseBoolean, false)
    await loadDefaultPaths()
  }

  async function setInspectorPersistent(value: boolean) {
    const previous = inspectorPersistent.value
    inspectorPersistent.value = value
    try {
      await setSetting(INSPECTOR_KEY, JSON.stringify(value))
    } catch (error) {
      inspectorPersistent.value = previous
      useToastStore().pushError(error)
    }
  }

  async function write<T>(target: Ref<T>, key: string, value: T) {
    const previous = target.value
    target.value = value
    try {
      await setSetting(key, JSON.stringify(value))
    } catch (error) {
      target.value = previous
      useToastStore().pushError(error)
    }
  }

  /** Writes only its own key. The stored group path is never touched here. */
  function setProjectFolder(path: string) {
    return write(projectFolder, PROJECT_FOLDER_KEY, path)
  }

  function setGroupFolder(path: string) {
    return write(groupFolder, GROUP_FOLDER_KEY, path)
  }

  function setGroupFollowsProject(value: boolean) {
    return write(groupFollowsProject, GROUP_FOLLOWS_KEY, value)
  }

  /** New entries start with the handle following the name when on. */
  function setHandleSyncByDefault(value: boolean) {
    return write(handleSyncByDefault, HANDLE_SYNC_KEY, value)
  }

  return {
    inspectorPersistent,
    projectFolder,
    groupFolder,
    groupFollowsProject,
    handleSyncByDefault,
    effectiveGroupFolder,
    effectiveFolder,
    load,
    loadDefaultPaths,
    setInspectorPersistent,
    setProjectFolder,
    setGroupFolder,
    setGroupFollowsProject,
    setHandleSyncByDefault,
  }
})
