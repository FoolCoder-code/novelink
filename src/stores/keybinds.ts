import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { getSetting, setSetting } from '@/api/registry'
import { labelNow } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'

const STORAGE_KEY = 'keybinds'
/** Key used before timeline bindings joined. Read once to migrate, never written again. */
const LEGACY_STORAGE_KEY = 'keybinds.linkPicker'
const MODIFIER_NAMES = ['ctrl', 'alt', 'shift', 'meta'] as const
const MODIFIER_KEYS = new Set(['Control', 'Alt', 'AltGraph', 'Shift', 'Meta', 'OS'])
const UNBINDABLE_KEYS = new Set(['Escape', 'Dead', 'Unidentified', 'Process'])
const KEY_NAMES: Record<string, string> = { ArrowDown: '↓', ArrowUp: '↑', ArrowLeft: '←', ArrowRight: '→', ' ': 'Space', Control: 'Ctrl' }
/** Modifier keys that can be bound alone, and the event flag each one sets. */
const MODIFIER_FLAGS = { Control: 'ctrlKey', Alt: 'altKey', Shift: 'shiftKey', Meta: 'metaKey' } as const
type ModifierFlag = (typeof MODIFIER_FLAGS)[keyof typeof MODIFIER_FLAGS]
/** The modifier flags a keyboard or pointer event carries. */
export type ModifierState = Pick<KeyboardEvent, ModifierFlag>

/** A normalized key plus modifiers. Letters are stored lowercase; Shift is a flag. */
export interface Descriptor {
  key: string
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
}

/** Ctrl+1 to Ctrl+5 switch to the page at that position in the nav rail. */
export const PAGE_SWITCH_ACTIONS = ['pageSwitch.1', 'pageSwitch.2', 'pageSwitch.3', 'pageSwitch.4', 'pageSwitch.5'] as const
export type PageSwitchAction = (typeof PAGE_SWITCH_ACTIONS)[number]

/** Undo and redo of project data. A focused text field keeps its own. */
export const UNDO_ACTIONS = ['undo', 'redo'] as const
export type UndoAction = (typeof UNDO_ACTIONS)[number]

export type KeybindAction =
  | 'linkPickerDown'
  | 'linkPickerUp'
  | 'linkPickerConfirm'
  | 'mentionInsert'
  | 'timeline.dragKeepFine'
  | 'timeline.createKeepScale'
  | UndoAction
  | PageSwitchAction

/** Held during a pointer drag, it keeps the finer units of the dragged date. */
export const TIMELINE_KEEP_FINE = 'timeline.dragKeepFine' as const
/** Held while creating an event by dragging, it snaps to the view's own unit instead of one finer. */
export const TIMELINE_CREATE_KEEP_SCALE = 'timeline.createKeepScale' as const
/** Actions bound to a modifier key pressed alone. */
const MODIFIER_ONLY_ACTIONS = new Set<KeybindAction>([TIMELINE_KEEP_FINE, TIMELINE_CREATE_KEEP_SCALE])

/** The primary binding is shown and rebound. Secondary bindings always work and are not rebound. */
export interface KeybindSet {
  primary: Descriptor
  secondary: Descriptor[]
}

export type KeybindMap = Record<KeybindAction, KeybindSet>

/** Shape read by the mention picker: each list holds the primary binding first. `insert` works with the picker closed. */
export interface LinkPickerKeyMap {
  down: Descriptor[]
  up: Descriptor[]
  confirm: Descriptor[]
  insert: Descriptor[]
}

export const KEYBIND_ACTIONS: KeybindAction[] = [
  'linkPickerDown',
  'linkPickerUp',
  'linkPickerConfirm',
  'mentionInsert',
  TIMELINE_KEEP_FINE,
  TIMELINE_CREATE_KEEP_SCALE,
  ...UNDO_ACTIONS,
  ...PAGE_SWITCH_ACTIONS,
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isDescriptor(value: unknown): value is Descriptor {
  if (!isRecord(value) || typeof value.key !== 'string' || value.key === '') return false
  return MODIFIER_NAMES.every((name) => typeof value[name] === 'boolean')
}

function sameDescriptor(a: Descriptor, b: Descriptor): boolean {
  return a.key === b.key && a.ctrl === b.ctrl && a.alt === b.alt && a.shift === b.shift && a.meta === b.meta
}

function plain(key: string): Descriptor {
  return { key, ctrl: false, alt: false, shift: false, meta: false }
}

function hasModifier(descriptor: Descriptor): boolean {
  return descriptor.ctrl || descriptor.alt || descriptor.shift || descriptor.meta
}

function modifierFlagOf(key: string): ModifierFlag | null {
  return Object.keys(MODIFIER_FLAGS).includes(key) ? MODIFIER_FLAGS[key as keyof typeof MODIFIER_FLAGS] : null
}

/** A modifier key bound on its own: the key name, with no other modifier flags. */
function isModifierOnly(descriptor: Descriptor): boolean {
  return modifierFlagOf(descriptor.key) !== null && !hasModifier(descriptor)
}

/** Defaults: arrows move, Enter confirms, Tab stays as the confirm secondary, Alt keeps finer units, and Shift keeps the view's unit when creating. */
export function defaultKeybinds(): KeybindMap {
  return {
    linkPickerDown: { primary: plain('ArrowDown'), secondary: [] },
    linkPickerUp: { primary: plain('ArrowUp'), secondary: [] },
    linkPickerConfirm: { primary: plain('Enter'), secondary: [plain('Tab')] },
    mentionInsert: { primary: { ...plain('j'), ctrl: true }, secondary: [] },
    [TIMELINE_KEEP_FINE]: { primary: plain('Alt'), secondary: [] },
    [TIMELINE_CREATE_KEEP_SCALE]: { primary: plain('Shift'), secondary: [] },
    undo: { primary: { ...plain('z'), ctrl: true }, secondary: [] },
    redo: { primary: { ...plain('z'), ctrl: true, shift: true }, secondary: [] },
    'pageSwitch.1': { primary: { ...plain('1'), ctrl: true }, secondary: [] },
    'pageSwitch.2': { primary: { ...plain('2'), ctrl: true }, secondary: [] },
    'pageSwitch.3': { primary: { ...plain('3'), ctrl: true }, secondary: [] },
    'pageSwitch.4': { primary: { ...plain('4'), ctrl: true }, secondary: [] },
    'pageSwitch.5': { primary: { ...plain('5'), ctrl: true }, secondary: [] },
  }
}

/** Escape and bare Tab can never be a primary binding. IME-only keys are never bindable. */
export function isReservedKeybind(descriptor: Descriptor): boolean {
  if (UNBINDABLE_KEYS.has(descriptor.key)) return true
  return descriptor.key === 'Tab' && !hasModifier(descriptor)
}

/** Turns a keydown into a descriptor. Returns null for modifier-only keys and IME composition. */
export function describeKeyEvent(event: KeyboardEvent): Descriptor | null {
  if (event.isComposing || event.keyCode === 229 || MODIFIER_KEYS.has(event.key)) return null
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  return { key, ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey }
}

/** Turns a keydown of Ctrl, Alt, Shift or Meta alone into a descriptor. Returns null for any other key. */
export function describeModifierKey(event: KeyboardEvent): Descriptor | null {
  if (event.isComposing || event.keyCode === 229 || modifierFlagOf(event.key) === null) return null
  return plain(event.key)
}

/** The descriptor a capture produces. Modifier-only actions take a modifier key alone, the rest take any key. */
export function describeCaptureKey(event: KeyboardEvent, action: KeybindAction): Descriptor | null {
  return (MODIFIER_ONLY_ACTIONS.has(action) ? describeModifierKey(event) : null) ?? describeKeyEvent(event)
}

/** Whether a modifier-only binding is held in these flags. Keys that are not modifiers are never held. */
export function isKeybindHeld(descriptor: Descriptor, state: ModifierState): boolean {
  const flag = modifierFlagOf(descriptor.key)
  return flag !== null && state[flag]
}

/** True only when the event is exactly the descriptor: same key and same modifiers. */
export function matchesKeybind(event: KeyboardEvent, descriptor: Descriptor): boolean {
  const actual = describeKeyEvent(event)
  return actual !== null && sameDescriptor(actual, descriptor)
}

/** Display form for the UI, for example "↓" or "Ctrl + J". */
export function formatKeybind(descriptor: Descriptor): string {
  const modifiers = [
    descriptor.ctrl && 'Ctrl',
    descriptor.alt && 'Alt',
    descriptor.shift && 'Shift',
    descriptor.meta && 'Meta',
  ].filter((name): name is string => Boolean(name))
  const key = KEY_NAMES[descriptor.key] ?? (descriptor.key.length === 1 ? descriptor.key.toUpperCase() : descriptor.key)
  return [...modifiers, key].join(' + ')
}

function findOwner(map: KeybindMap, action: KeybindAction, descriptor: Descriptor): KeybindAction | null {
  return (
    KEYBIND_ACTIONS.find(
      (other) =>
        other !== action &&
        [map[other].primary, ...map[other].secondary].some((bound) => sameDescriptor(bound, descriptor)),
    ) ?? null
  )
}

function readSet(value: unknown): KeybindSet | undefined {
  if (!isRecord(value) || !isDescriptor(value.primary)) return undefined
  const secondary = Array.isArray(value.secondary) ? value.secondary.filter(isDescriptor) : []
  return { primary: value.primary, secondary }
}

function isBindable(map: KeybindMap, action: KeybindAction): boolean {
  const primary = map[action].primary
  return (
    !isReservedKeybind(primary) &&
    (!MODIFIER_ONLY_ACTIONS.has(action) || isModifierOnly(primary)) &&
    findOwner(map, action, primary) === null
  )
}

/** Resets only the actions whose primary is reserved, misplaced or shared. Repeats, since a reset can meet another saved key. */
function repairKeybinds(map: KeybindMap): KeybindMap {
  const defaults = defaultKeybinds()
  let repaired = map
  let broken = KEYBIND_ACTIONS.filter((action) => !isBindable(repaired, action))
  while (broken.length > 0) {
    repaired = { ...repaired }
    for (const action of broken) repaired[action] = defaults[action]
    broken = KEYBIND_ACTIONS.filter((action) => !isBindable(repaired, action))
  }
  return repaired
}

function parseKeybinds(raw: unknown): KeybindMap {
  const fallback = defaultKeybinds()
  if (typeof raw !== 'string') return fallback
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return fallback
  }
  if (!isRecord(parsed)) return fallback
  const map = Object.fromEntries(
    KEYBIND_ACTIONS.map((action) => [action, readSet(parsed[action]) ?? fallback[action]]),
  ) as KeybindMap
  return repairKeybinds(map)
}

function actionName(action: KeybindAction): string {
  if (action === 'linkPickerDown') return labelNow('向下移動', 'Move down')
  if (action === 'linkPickerUp') return labelNow('向上移動', 'Move up')
  if (action === 'mentionInsert') return labelNow('插入提及', 'Insert mention')
  if (action === TIMELINE_KEEP_FINE) return labelNow('時間軸拖曳:保留較細單位', 'Timeline drag: keep finer units')
  if (action === TIMELINE_CREATE_KEEP_SCALE) return labelNow('時間軸建立:保留目前單位', 'Timeline create: keep current scale')
  if (action === 'undo') return labelNow('復原', 'Undo')
  if (action === 'redo') return labelNow('重做', 'Redo')
  if (PAGE_SWITCH_ACTIONS.includes(action as PageSwitchAction)) {
    const position = PAGE_SWITCH_ACTIONS.indexOf(action as PageSwitchAction) + 1
    return labelNow(`切換到第 ${position} 頁`, `Switch to page ${position}`)
  }
  return labelNow('確認', 'Confirm')
}

/**
 * Keybinds for the link picker and the timeline, persisted in one registry setting.
 * Read the picker map with linkPickerKeyMap(); watch useKeybindsStore().keyMap to follow changes.
 */
export const useKeybindsStore = defineStore('keybinds', () => {
  const bindings = ref<KeybindMap>(defaultKeybinds())
  /** The action whose last change was refused. Its control shows aria-invalid. */
  const invalid = ref<KeybindAction | null>(null)

  const keyMap = computed<LinkPickerKeyMap>(() => {
    const list = (action: KeybindAction) => [bindings.value[action].primary, ...bindings.value[action].secondary].map((d) => ({ ...d }))
    return { down: list('linkPickerDown'), up: list('linkPickerUp'), confirm: list('linkPickerConfirm'), insert: list('mentionInsert') }
  })

  async function commit(next: KeybindMap): Promise<boolean> {
    const previous = bindings.value
    bindings.value = next
    invalid.value = null
    try {
      await setSetting(STORAGE_KEY, JSON.stringify(next))
      return true
    } catch (error) {
      bindings.value = previous
      useToastStore().pushError(error)
      return false
    }
  }

  function refuse(action: KeybindAction, message: string): false {
    invalid.value = action
    useToastStore().push(message, 'error')
    return false
  }

  async function assign(action: KeybindAction, next: KeybindSet): Promise<boolean> {
    const shown = formatKeybind(next.primary)
    if (isReservedKeybind(next.primary)) {
      return refuse(action, labelNow(`「${shown}」不能用作快捷鍵。`, `"${shown}" cannot be used as a keybind.`))
    }
    if (MODIFIER_ONLY_ACTIONS.has(action) && !isModifierOnly(next.primary)) {
      return refuse(action, labelNow('請只使用 Ctrl、Alt、Shift 或 Meta 其中一個。', 'Use Ctrl, Alt, Shift or Meta alone.'))
    }
    const owner = findOwner(bindings.value, action, next.primary)
    if (owner) {
      const ownerName = actionName(owner)
      return refuse(action, labelNow(`「${shown}」已用於「${ownerName}」。`, `"${shown}" is already used by "${ownerName}".`))
    }
    return commit({ ...bindings.value, [action]: next })
  }

  /** Reads the current key. When it is missing, migrates the legacy key once and copies its validated value over. */
  async function readSaved(): Promise<KeybindMap> {
    const saved = await getSetting(STORAGE_KEY)
    if (saved !== null) return parseKeybinds(saved)
    const legacy = await getSetting(LEGACY_STORAGE_KEY)
    if (legacy === null) return defaultKeybinds()
    const migrated = parseKeybinds(legacy)
    try {
      await setSetting(STORAGE_KEY, JSON.stringify(migrated))
    } catch {
      // The legacy key stays, so the next launch migrates again.
    }
    return migrated
  }

  /** Loads the saved bindings. Missing, corrupt or conflicting data falls back to defaults. */
  async function load() {
    try {
      bindings.value = await readSaved()
    } catch {
      bindings.value = defaultKeybinds()
    }
    invalid.value = null
  }

  /** Rebinds the primary key of one action. Returns false when refused or when the write fails. */
  function setPrimary(action: KeybindAction, primary: Descriptor): Promise<boolean> {
    const secondary = bindings.value[action].secondary.filter((d) => !sameDescriptor(d, primary))
    return assign(action, { primary, secondary })
  }

  /** Restores one action's primary and secondary bindings to their defaults. */
  function resetKeybind(action: KeybindAction): Promise<boolean> {
    return assign(action, defaultKeybinds()[action])
  }

  function resetAll(): Promise<boolean> {
    return commit(defaultKeybinds())
  }

  return { bindings, invalid, keyMap, load, setPrimary, resetKeybind, resetAll }
})

/** Current link-picker bindings for setPickerKeyMap(). Reads the active pinia store. */
export function linkPickerKeyMap(): LinkPickerKeyMap {
  return useKeybindsStore().keyMap
}
