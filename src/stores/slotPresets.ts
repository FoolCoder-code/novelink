import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getSetting, setSetting } from '@/api/registry'
import { type Choice, type Options, newChoiceId } from '@/db/slots'
import { labelNow } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'

export const SLOT_PRESET_KINDS = ['TEXT', 'LONG_TEXT', 'NUMBER', 'SELECT', 'MULTI_SELECT'] as const

export type SlotPresetKind = (typeof SLOT_PRESET_KINDS)[number]
export type SlotPresetValue = string | number | string[]

/** A slot template. Copying it into a slot makes an independent draft; later edits to the preset do not reach the slot. */
export interface SlotPreset {
  id: string
  name: string
  kind: SlotPresetKind
  options?: string[]
  defaultValue?: SlotPresetValue
}

/** Unsaved input. The id is set when the preset already exists. */
export type PresetInput = Omit<SlotPreset, 'id'> & { id?: string }

export interface PresetProblem {
  field: 'name' | 'options' | 'defaultValue'
  message: string
}

const KEY = 'slotPresets'

function isSelectKind(kind: SlotPresetKind): boolean {
  return kind === 'SELECT' || kind === 'MULTI_SELECT'
}

function isPresetKind(value: unknown): value is SlotPresetKind {
  return (SLOT_PRESET_KINDS as readonly unknown[]).includes(value)
}

export function newPresetId(): string {
  const uuid = globalThis.crypto?.randomUUID?.()
  return uuid ?? `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

/** Trims and drops what is blank, so the stored form is the one that is checked. */
export function normalizePreset(input: PresetInput): SlotPreset {
  const kind = input.kind
  const preset: SlotPreset = { id: input.id ?? newPresetId(), name: input.name.trim(), kind }
  if (isSelectKind(kind)) preset.options = (input.options ?? []).map((text) => text.trim())
  const value = input.defaultValue
  if (value === undefined || value === null) return preset
  if (Array.isArray(value)) {
    const items = value.map((text) => text.trim())
    if (items.length > 0) preset.defaultValue = items
  } else if (typeof value === 'string') {
    if (value.trim() !== '') preset.defaultValue = isSelectKind(kind) ? value.trim() : value
  } else {
    preset.defaultValue = value
  }
  return preset
}

/** The first rule the input breaks, or null. Names are compared trimmed and without case. */
export function presetProblem(input: PresetInput, others: SlotPreset[]): PresetProblem | null {
  const name = input.name.trim()
  if (name === '') return { field: 'name', message: labelNow('名稱必填', 'Name is required') }
  const lower = name.toLowerCase()
  if (others.some((other) => other.id !== input.id && other.name.trim().toLowerCase() === lower)) {
    return { field: 'name', message: labelNow('名稱不可重複', 'Name must be unique') }
  }
  const choices = (input.options ?? []).map((text) => text.trim())
  if (isSelectKind(input.kind)) {
    if (choices.some((text) => text === '')) return { field: 'options', message: labelNow('選項名稱不可空白', 'Option names cannot be empty') }
    if (new Set(choices).size !== choices.length) return { field: 'options', message: labelNow('選項名稱不可重複', 'Option names must be unique') }
  }
  const value = input.defaultValue
  if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) return null
  if (input.kind === 'NUMBER') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return { field: 'defaultValue', message: labelNow('數字預設需為有限數字', 'Number default must be a finite number') }
    return null
  }
  if (input.kind === 'SELECT') {
    if (typeof value !== 'string' || !choices.includes(value.trim())) return { field: 'defaultValue', message: labelNow('預設值需為其中一個選項', 'Default must be one of the options') }
    return null
  }
  if (input.kind === 'MULTI_SELECT') {
    const items = Array.isArray(value) ? value.map((text) => text.trim()) : null
    if (!items || items.some((text) => !choices.includes(text)) || new Set(items).size !== items.length) {
      return { field: 'defaultValue', message: labelNow('預設值需為選項的不重複子集', 'Default must be a set of unique options') }
    }
    return null
  }
  return typeof value === 'string' ? null : { field: 'defaultValue', message: labelNow('預設值需為文字', 'Default must be text') }
}

/** Keeps each well-formed preset; a bad entry is dropped alone. Unreadable JSON reads as no presets. */
export function parseSlotPresets(raw: string | null | undefined): SlotPreset[] {
  let items: unknown
  try {
    items = JSON.parse(raw ?? 'null')
  } catch {
    return []
  }
  if (!Array.isArray(items)) return []
  const kept: SlotPreset[] = []
  for (const item of items) {
    const input = toInput(item)
    if (!input || kept.some((known) => known.id === input.id) || presetProblem(input, kept)) continue
    kept.push(normalizePreset(input))
  }
  return kept
}

function toInput(item: unknown): PresetInput | null {
  if (typeof item !== 'object' || item === null) return null
  const raw = item as Record<string, unknown>
  if (typeof raw.id !== 'string' || raw.id === '' || typeof raw.name !== 'string' || !isPresetKind(raw.kind)) return null
  const options = raw.options
  if (options !== undefined && (!Array.isArray(options) || !options.every((text) => typeof text === 'string'))) return null
  const value = raw.defaultValue
  if (value !== undefined && !isPresetValue(value)) return null
  return { id: raw.id, name: raw.name, kind: raw.kind, options: options as string[] | undefined, defaultValue: value as SlotPresetValue | undefined }
}

function isPresetValue(value: unknown): value is SlotPresetValue {
  if (typeof value === 'string' || typeof value === 'number') return true
  return Array.isArray(value) && value.every((text) => typeof text === 'string')
}

/** Options for a new slot copied from a preset. Only select kinds carry options; each choice gets a fresh id. */
export function presetOptions(preset: SlotPreset): Options | undefined {
  if (!isSelectKind(preset.kind)) return undefined
  const choices: Choice[] = (preset.options ?? []).map((label) => ({ id: newChoiceId(), label }))
  return { choices }
}

/** Presets live in app.db under one key. Writes wait for a good read so saved presets are never overwritten. */
export const useSlotPresetsStore = defineStore('slotPresets', () => {
  const toast = useToastStore()
  const presets = ref<SlotPreset[]>([])
  let readable = false

  /** A successful read is kept; a failed one is retried on the next call. */
  async function load() {
    if (readable) return
    try {
      presets.value = parseSlotPresets(await getSetting(KEY))
      readable = true
    } catch {
      readable = false
    }
  }

  /** The new list shows at once and stays if the write fails; the toast says why it was not saved. */
  async function persist(next: SlotPreset[]): Promise<boolean> {
    if (!readable) {
      toast.push(labelNow('欄位預設尚未載入，未儲存', 'Slot presets are not loaded. Nothing was saved.'))
      return false
    }
    presets.value = next
    try {
      await setSetting(KEY, JSON.stringify(next))
      return true
    } catch (error) {
      toast.pushError(error)
      return false
    }
  }

  /** Adds a preset, or replaces the one with the same id. Returns null when it was not saved. */
  async function save(input: PresetInput): Promise<SlotPreset | null> {
    const problem = presetProblem(input, presets.value)
    if (problem) {
      toast.push(problem.message)
      return null
    }
    const preset = normalizePreset(input)
    const exists = presets.value.some((item) => item.id === preset.id)
    const next = exists ? presets.value.map((item) => (item.id === preset.id ? preset : item)) : [...presets.value, preset]
    return (await persist(next)) ? preset : null
  }

  async function remove(id: string): Promise<boolean> {
    return persist(presets.value.filter((item) => item.id !== id))
  }

  /** Copies a preset right after itself under a free name: `名稱 副本`, then `名稱 副本 2`. The suffix is data, so it does not follow the language. */
  async function duplicate(id: string): Promise<SlotPreset | null> {
    const index = presets.value.findIndex((item) => item.id === id)
    const source = presets.value[index]
    if (!source) return null
    const copy = normalizePreset({ ...source, id: undefined, name: uniqueName(`${source.name} 副本`) })
    const next = [...presets.value]
    next.splice(index + 1, 0, copy)
    return (await persist(next)) ? copy : null
  }

  function uniqueName(base: string): string {
    const taken = new Set(presets.value.map((item) => item.name.toLowerCase()))
    let name = base
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`
    return name
  }

  async function move(id: string, delta: number): Promise<boolean> {
    const from = presets.value.findIndex((item) => item.id === id)
    const to = from + delta
    if (from < 0 || to < 0 || to >= presets.value.length) return false
    const next = [...presets.value]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved!)
    return persist(next)
  }

  return { presets, load, save, remove, duplicate, move }
})
