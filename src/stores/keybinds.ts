import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { getSetting, setSetting } from '@/api/registry'
import { labelNow } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'

const STORAGE_KEY = 'keybinds.linkPicker'
const MODIFIER_NAMES = ['ctrl', 'alt', 'shift', 'meta'] as const
const MODIFIER_KEYS = new Set(['Control', 'Alt', 'AltGraph', 'Shift', 'Meta', 'OS'])
const UNBINDABLE_KEYS = new Set(['Escape', 'Dead', 'Unidentified', 'Process'])
const KEY_NAMES: Record<string, string> = { ArrowDown: '↓', ArrowUp: '↑', ArrowLeft: '←', ArrowRight: '→', ' ': 'Space' }

/** A normalized key plus modifiers. Letters are stored lowercase; Shift is a flag. */
export interface Descriptor {
  key: string
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
}

export type KeybindAction = 'linkPickerDown' | 'linkPickerUp' | 'linkPickerConfirm'

/** The primary binding is shown and rebound. Secondary bindings always work and are not rebound. */
export interface KeybindSet {
  primary: Descriptor
  secondary: Descriptor[]
}

export type KeybindMap = Record<KeybindAction, KeybindSet>

/** Shape read by the mention picker: each list holds the primary binding first. */
export interface LinkPickerKeyMap {
  down: Descriptor[]
  up: Descriptor[]
  confirm: Descriptor[]
}

export const KEYBIND_ACTIONS: KeybindAction[] = ['linkPickerDown', 'linkPickerUp', 'linkPickerConfirm']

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

/** Defaults: arrows move, Enter confirms, and Tab stays as the confirm secondary. */
export function defaultKeybinds(): KeybindMap {
  return {
    linkPickerDown: { primary: plain('ArrowDown'), secondary: [] },
    linkPickerUp: { primary: plain('ArrowUp'), secondary: [] },
    linkPickerConfirm: { primary: plain('Enter'), secondary: [plain('Tab')] },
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

function isConsistent(map: KeybindMap): boolean {
  return KEYBIND_ACTIONS.every(
    (action) => !isReservedKeybind(map[action].primary) && findOwner(map, action, map[action].primary) === null,
  )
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
  const map: KeybindMap = {
    linkPickerDown: readSet(parsed.linkPickerDown) ?? fallback.linkPickerDown,
    linkPickerUp: readSet(parsed.linkPickerUp) ?? fallback.linkPickerUp,
    linkPickerConfirm: readSet(parsed.linkPickerConfirm) ?? fallback.linkPickerConfirm,
  }
  return isConsistent(map) ? map : fallback
}

function actionName(action: KeybindAction): string {
  if (action === 'linkPickerDown') return labelNow('向下移動', 'Move down')
  if (action === 'linkPickerUp') return labelNow('向上移動', 'Move up')
  return labelNow('確認', 'Confirm')
}

/**
 * Link picker keybinds, persisted in the registry settings like the other global settings.
 * Read the picker map with linkPickerKeyMap(); watch useKeybindsStore().keyMap to follow changes.
 */
export const useKeybindsStore = defineStore('keybinds', () => {
  const bindings = ref<KeybindMap>(defaultKeybinds())
  /** The action whose last change was refused. Its control shows aria-invalid. */
  const invalid = ref<KeybindAction | null>(null)

  const keyMap = computed<LinkPickerKeyMap>(() => {
    const list = (action: KeybindAction) => [bindings.value[action].primary, ...bindings.value[action].secondary].map((d) => ({ ...d }))
    return { down: list('linkPickerDown'), up: list('linkPickerUp'), confirm: list('linkPickerConfirm') }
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
    const owner = findOwner(bindings.value, action, next.primary)
    if (owner) {
      const ownerName = actionName(owner)
      return refuse(action, labelNow(`「${shown}」已用於「${ownerName}」。`, `"${shown}" is already used by "${ownerName}".`))
    }
    return commit({ ...bindings.value, [action]: next })
  }

  /** Loads the saved bindings. Missing, corrupt or conflicting data falls back to defaults. */
  async function load() {
    try {
      bindings.value = parseKeybinds(await getSetting(STORAGE_KEY))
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
