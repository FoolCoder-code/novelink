import { defineStore } from 'pinia'
import { computed, ref, type Ref } from 'vue'
import { documentDir, homeDir } from '@tauri-apps/api/path'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'

const INSPECTOR_KEY = 'inspectorPersistent'
const WRITE_ASIDE_HIDDEN_KEY = 'writeAsideHidden'
const PROJECT_FOLDER_KEY = 'defaultProjectsFolder'
const GROUP_FOLDER_KEY = 'defaultGroupFolder'
const GROUP_FOLLOWS_KEY = 'groupFolderFollowsProject'
const HANDLE_SYNC_KEY = 'handleSyncByDefault'
const AUTOSAVE_KEY = 'editorAutosaveSeconds'
const INTERFACE_LEVEL_KEY = 'interfaceLevel'
const EDITOR_WIDTH_KEY = 'editorWidth'
const COUNT_LETTERS_KEY = 'countLettersWithPunctuation'
const FLASH_GRADUAL_KEY = 'statusFlashGradual'
const TIMELINE_MOTION_KEY = 'timelineMotion'
const FOCUS_STATUS_KEY = 'focusStatusBar'

/** The width of the box a scene is written in, in px. Its height follows the text. */
export const EDITOR_WIDTH = { min: 360, max: 1600, initial: 640 }

/**
 * When the scene being written is stored: never by itself, as soon as the typing pauses, or at most this many
 * seconds after a change.
 */
export const AUTOSAVE = ['off', 'pause', 5, 15, 30, 60] as const
export type Autosave = (typeof AUTOSAVE)[number]

/** How much of the app shows. Each level hides more than the one before it. It changes no data and no other setting. */
export const INTERFACE_LEVELS = ['full', 'tidy', 'simple', 'minimal'] as const
export type InterfaceLevel = (typeof INTERFACE_LEVELS)[number]

/** When focus mode shows the status bar: always, only while it has a message, or never. */
export const FOCUS_STATUS_BAR = ['always', 'message', 'never'] as const
export type FocusStatusBar = (typeof FOCUS_STATUS_BAR)[number]

export type FolderKind = 'project' | 'group'

function parseBoolean(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  try {
    return JSON.parse(raw) === true
  } catch {
    return false
  }
}

function parseAutosave(raw: unknown): Autosave {
  try {
    const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : null
    return AUTOSAVE.find((value) => value === parsed) ?? 'pause'
  } catch {
    return 'pause'
  }
}

function parseLevel(raw: unknown): InterfaceLevel {
  return INTERFACE_LEVELS.find((level) => raw === JSON.stringify(level)) ?? 'full'
}

function parseFocusStatus(raw: unknown): FocusStatusBar {
  return FOCUS_STATUS_BAR.find((choice) => raw === JSON.stringify(choice)) ?? 'message'
}

function parseWidth(raw: unknown): number {
  const { min, max, initial } = EDITOR_WIDTH
  const value = typeof raw === 'string' ? Number(raw) : NaN
  return value >= min && value <= max ? value : initial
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

/** The user's documents folder, wherever the system keeps it. A Linux system may have none; then the home folder. */
function documents(): Promise<string> {
  return documentDir().catch(homeDir).catch(() => '')
}

/** App-level settings kept in the registry. */
export const useSettingsStore = defineStore('settings', () => {
  const inspectorPersistent = ref(false)
  /** The writing page never shows its right panel. The timeline and the graph need theirs for details. */
  const writeAsideHidden = ref(false)
  const projectFolder = ref('')
  const groupFolder = ref('')
  const groupFollowsProject = ref(false)
  const handleSyncByDefault = ref(true)
  /** The count with punctuation takes a Latin word per letter, not as one. */
  const countLetters = ref(false)
  const autosave = ref<Autosave>('pause')
  const interfaceLevel = ref<InterfaceLevel>('full')
  const editorWidth = ref(EDITOR_WIDTH.initial)
  /** A save or a message turns its status-bar text inverted; this makes it turn back gradually, not at once. */
  const flashGradual = ref(true)
  /** The timeline folds, unfolds and slides with motion, so it shows where things go. The system's reduced motion still wins. */
  const timelineMotion = ref(true)
  const focusStatusBar = ref<FocusStatusBar>('message')

  /** The group default in effect: the project folder while synced, otherwise the group's own path. */
  const effectiveGroupFolder = computed(() => (groupFollowsProject.value ? projectFolder.value : groupFolder.value))

  function effectiveFolder(kind: FolderKind): string {
    return kind === 'group' ? effectiveGroupFolder.value : projectFolder.value
  }

  async function loadDefaultPaths() {
    const fallback = await documents()
    projectFolder.value = (await readOr(PROJECT_FOLDER_KEY, parsePath, '')) || fallback
    groupFolder.value = (await readOr(GROUP_FOLDER_KEY, parsePath, '')) || fallback
    groupFollowsProject.value = await readOr(GROUP_FOLLOWS_KEY, parseBoolean, false)
  }

  async function load() {
    try {
      inspectorPersistent.value = parseBoolean(await getSetting(INSPECTOR_KEY))
    } catch {
      inspectorPersistent.value = false
    }
    writeAsideHidden.value = await readOr(WRITE_ASIDE_HIDDEN_KEY, parseBoolean, false)
    handleSyncByDefault.value = await readOr(HANDLE_SYNC_KEY, (raw) => raw == null || parseBoolean(raw), true)
    autosave.value = await readOr(AUTOSAVE_KEY, parseAutosave, 'pause')
    interfaceLevel.value = await readOr(INTERFACE_LEVEL_KEY, parseLevel, 'full')
    editorWidth.value = await readOr(EDITOR_WIDTH_KEY, parseWidth, EDITOR_WIDTH.initial)
    flashGradual.value = await readOr(FLASH_GRADUAL_KEY, (raw) => raw == null || parseBoolean(raw), true)
    timelineMotion.value = await readOr(TIMELINE_MOTION_KEY, (raw) => raw == null || parseBoolean(raw), true)
    countLetters.value = await readOr(COUNT_LETTERS_KEY, parseBoolean, false)
    focusStatusBar.value = await readOr(FOCUS_STATUS_KEY, parseFocusStatus, 'message')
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

  function setWriteAsideHidden(value: boolean) {
    return write(writeAsideHidden, WRITE_ASIDE_HIDDEN_KEY, value)
  }

  function setCountLetters(value: boolean) {
    return write(countLetters, COUNT_LETTERS_KEY, value)
  }

  function setInterfaceLevel(value: InterfaceLevel) {
    return write(interfaceLevel, INTERFACE_LEVEL_KEY, value)
  }

  function setEditorWidth(value: number) {
    return write(editorWidth, EDITOR_WIDTH_KEY, value)
  }

  function setFlashGradual(value: boolean) {
    return write(flashGradual, FLASH_GRADUAL_KEY, value)
  }

  function setTimelineMotion(value: boolean) {
    return write(timelineMotion, TIMELINE_MOTION_KEY, value)
  }

  function setFocusStatusBar(value: FocusStatusBar) {
    return write(focusStatusBar, FOCUS_STATUS_KEY, value)
  }

  function setAutosave(value: Autosave) {
    return write(autosave, AUTOSAVE_KEY, value)
  }

  return {
    inspectorPersistent,
    writeAsideHidden,
    projectFolder,
    groupFolder,
    groupFollowsProject,
    handleSyncByDefault,
    countLetters,
    autosave,
    interfaceLevel,
    editorWidth,
    effectiveGroupFolder,
    effectiveFolder,
    load,
    loadDefaultPaths,
    setInspectorPersistent,
    setWriteAsideHidden,
    setProjectFolder,
    setGroupFolder,
    setGroupFollowsProject,
    setHandleSyncByDefault,
    setCountLetters,
    setAutosave,
    setEditorWidth,
    flashGradual,
    timelineMotion,
    setTimelineMotion,
    focusStatusBar,
    setFocusStatusBar,
    setFlashGradual,
    setInterfaceLevel,
  }
})
