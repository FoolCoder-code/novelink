import type { SlotKind } from '@/api/world'

export type SimpleKind = 'TEXT' | 'NUMBER' | 'DATE' | 'SELECT' | 'RELATION'

export const SIMPLE_KINDS: SimpleKind[] = ['TEXT', 'NUMBER', 'DATE', 'SELECT', 'RELATION']

export interface Choice {
  id: string
  label: string
}

export interface NumberOptions {
  integer: boolean
  min: number | null
  max: number | null
  unit: string | null
}

export interface SelectOptions {
  choices: Choice[]
}

export interface RelationOptions {
  targetTypeId: string | null
  multiple: boolean
}

export type SubField = {
  [K in SimpleKind]: { id: string; name: string; kind: K; options: OptionsOf<K> }
}[SimpleKind]

export interface ListOptions {
  itemFields: SubField[]
}

export interface TableOptions {
  columns: SubField[]
  defaultView: 'table' | 'list' | 'cards'
}

export interface ImageOptions {
  multiple: boolean
}

export type EmptyOptions = Record<string, never>

export interface OptionsMap {
  TEXT: EmptyOptions
  LONG_TEXT: EmptyOptions
  NUMBER: NumberOptions
  DATE: EmptyOptions
  SELECT: SelectOptions
  MULTI_SELECT: SelectOptions
  TAGS: EmptyOptions
  RELATION: RelationOptions
  LIST: ListOptions
  TABLE: TableOptions
  IMAGE: ImageOptions
}

export type OptionsOf<K extends SlotKind> = OptionsMap[K]

export type Options = OptionsMap[SlotKind]

// Kinds whose options are always `{}`, so they store nothing.
const EMPTY_OPTION_KINDS: SlotKind[] = ['TEXT', 'LONG_TEXT', 'TAGS', 'DATE']

let choiceCounter = 0

export function newChoiceId(): string {
  const uuid = globalThis.crypto?.randomUUID?.()
  if (uuid) return uuid
  choiceCounter += 1
  return `choice-${Date.now().toString(36)}-${choiceCounter.toString(36)}`
}

export function defaultOptions<K extends SlotKind>(kind: K): OptionsOf<K> {
  return makeDefaultOptions(kind) as OptionsOf<K>
}

function makeDefaultOptions(kind: SlotKind): Options {
  switch (kind) {
    case 'NUMBER':
      return { integer: false, min: null, max: null, unit: null }
    case 'SELECT':
    case 'MULTI_SELECT':
      return { choices: [] }
    case 'RELATION':
      return { targetTypeId: null, multiple: false }
    case 'LIST':
      return {
        itemFields: [
          { id: 'date', name: '日期', kind: 'DATE', options: {} },
          { id: 'text', name: '文字', kind: 'TEXT', options: {} },
        ],
      }
    case 'TABLE':
      return { columns: [], defaultView: 'table' }
    case 'IMAGE':
      return { multiple: false }
    default:
      return {}
  }
}

export function parseOptions<K extends SlotKind>(kind: K, optionsJson: string | null): OptionsOf<K> {
  return cleanOptions(kind, parseJson(optionsJson)) as OptionsOf<K>
}

export function serializeOptions<K extends SlotKind>(kind: K, options: OptionsOf<K>): string | null {
  if (EMPTY_OPTION_KINDS.includes(kind)) return null
  return JSON.stringify(cleanOptions(kind, options))
}

export function parseJson(text: string | null | undefined): unknown {
  if (text == null) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isSimpleKind(value: unknown): value is SimpleKind {
  return typeof value === 'string' && (SIMPLE_KINDS as string[]).includes(value)
}

function cleanOptions(kind: SlotKind, raw: unknown): Options {
  const base = isRecord(raw) ? raw : {}
  switch (kind) {
    case 'NUMBER': {
      const unit = typeof base.unit === 'string' ? base.unit.trim() : ''
      return {
        integer: base.integer === true,
        min: finiteOrNull(base.min),
        max: finiteOrNull(base.max),
        unit: unit === '' ? null : unit,
      }
    }
    case 'SELECT':
    case 'MULTI_SELECT':
      return { choices: cleanChoices(base.choices) }
    case 'RELATION':
      return {
        targetTypeId: nonEmptyStringOrNull(base.targetTypeId),
        multiple: base.multiple === true,
      }
    case 'LIST':
      return {
        itemFields: Array.isArray(base.itemFields)
          ? cleanSubFields(base.itemFields)
          : defaultOptions('LIST').itemFields,
      }
    case 'TABLE': {
      const view = base.defaultView
      return {
        columns: cleanSubFields(base.columns),
        defaultView: view === 'list' || view === 'cards' ? view : 'table',
      }
    }
    case 'IMAGE':
      return { multiple: base.multiple === true }
    default:
      return {}
  }
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function nonEmptyStringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

function cleanChoices(raw: unknown): Choice[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: Choice[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const id = item.id
    if (typeof id !== 'string' || id.trim() === '' || seen.has(id)) continue
    seen.add(id)
    out.push({ id, label: typeof item.label === 'string' ? item.label : '' })
  }
  return out
}

function cleanSubFields(raw: unknown): SubField[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: SubField[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const { id, name, kind } = item
    if (typeof id !== 'string' || id.trim() === '' || seen.has(id)) continue
    if (!isSimpleKind(kind)) continue
    seen.add(id)
    const options = cleanOptions(kind, item.options)
    out.push({ id, name: typeof name === 'string' ? name : '', kind, options } as SubField)
  }
  return out
}
