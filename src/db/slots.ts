import type { SlotKind } from '@/api/world'
import type { EventDate, Precision } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { labelNow } from '@/i18n/label'
import { formatDate } from '@/timeline/date'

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

export interface DateOptions {
  rulesetId: string
}

/** The built-in Gregorian ruleset. Its id is stored as null, so existing DATE slots stay unchanged. */
export const DEFAULT_RULESET_ID = 'gregorian'

export type EmptyOptions = Record<string, never>

export interface OptionsMap {
  TEXT: EmptyOptions
  LONG_TEXT: EmptyOptions
  NUMBER: NumberOptions
  DATE: DateOptions
  SELECT: SelectOptions
  MULTI_SELECT: SelectOptions
  TAGS: EmptyOptions
  RELATION: RelationOptions
  LIST: ListOptions
  TABLE: TableOptions
  IMAGE: ImageOptions
  DATE_RANGE: EmptyOptions
}

export type OptionsOf<K extends SlotKind> = OptionsMap[K]

export type Options = OptionsMap[SlotKind]

// Kinds whose options are always `{}`, so they store nothing.
const EMPTY_OPTION_KINDS: SlotKind[] = ['TEXT', 'LONG_TEXT', 'TAGS', 'DATE_RANGE']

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
          { id: 'date', name: '日期', kind: 'DATE', options: { rulesetId: DEFAULT_RULESET_ID } },
          { id: 'text', name: '文字', kind: 'TEXT', options: {} },
        ],
      }
    case 'TABLE':
      return { columns: [], defaultView: 'table' }
    case 'IMAGE':
      return { multiple: false }
    case 'DATE':
      return { rulesetId: DEFAULT_RULESET_ID }
    default:
      return {}
  }
}

export function parseOptions<K extends SlotKind>(kind: K, optionsJson: string | null): OptionsOf<K> {
  return cleanOptions(kind, parseJson(optionsJson)) as OptionsOf<K>
}

/** System key of the event type's time slot. Its definition is fixed and it always comes first. */
export const TIME_SYSTEM_KEY = 'when'

/**
 * `width` is the field's share of an entry row, in eighths (1 to 8). It rides in the options JSON next to
 * the kind's own options, so the schema stays as it is. Null means automatic: see `autoWidth`.
 */
export function serializeOptions<K extends SlotKind>(kind: K, options: OptionsOf<K>, width: number | null = null): string | null {
  const cleaned = cleanOptions(kind, options)
  const own = EMPTY_OPTION_KINDS.includes(kind) || (kind === 'DATE' && dateRulesetId(cleaned) === DEFAULT_RULESET_ID) ? null : cleaned
  const w = cleanWidth(width)
  if (w === null) return own === null ? null : JSON.stringify(own)
  return JSON.stringify({ ...(own ?? {}), width: w })
}

export const GRID_EIGHTHS = 8

function cleanWidth(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= GRID_EIGHTHS ? value : null
}

/** The width a slot stores, or null for automatic. */
export function slotWidth(optionsJson: string | null): number | null {
  const parsed = parseJson(optionsJson)
  return isRecord(parsed) ? cleanWidth(parsed.width) : null
}

/** The options JSON of a slot with its width replaced. Null width is automatic. */
export function withWidth(kind: SlotKind, optionsJson: string | null, width: number | null): string | null {
  return serializeOptions(kind, parseOptions(kind, optionsJson), width)
}

const WHOLE_ROW_KINDS: SlotKind[] = ['LONG_TEXT', 'LIST', 'TABLE', 'IMAGE']

/** What automatic means: numbers a quarter, multi-line kinds the whole row, the rest half. */
export function autoWidth(kind: SlotKind): number {
  if (WHOLE_ROW_KINDS.includes(kind)) return GRID_EIGHTHS
  return kind === 'NUMBER' ? 2 : 4
}

/** The ruleset a DATE slot uses. Missing or empty values fall back to Gregorian. */
export function dateRulesetId(options: unknown): string {
  const id = isRecord(options) ? nonEmptyStringOrNull(options.rulesetId) : null
  return id ?? DEFAULT_RULESET_ID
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
    case 'DATE':
      return { rulesetId: dateRulesetId(base) }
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

/** Month and day are 1-based. Their upper limits come from the slot's ruleset, not from this type. */
export interface DateValue {
  year: number
  month: number | null
  day: number | null
}

/** A DATE_RANGE value. Each end is shown to `precision`. `start` is null when the range is not set. */
export interface DateRangeValue {
  start: EventDate | null
  end: EventDate | null
  precision: Precision | null
  rulesetId?: string
}

export type Value = string | number | DateValue | DateRangeValue | string[] | Record<string, unknown>[] | null

export type ValueOf<K extends SlotKind, O = OptionsOf<K>> = K extends 'TEXT' | 'LONG_TEXT'
  ? string
  : K extends 'NUMBER'
    ? number | null
    : K extends 'DATE'
      ? DateValue | null
      : K extends 'DATE_RANGE'
        ? DateRangeValue | null
      : K extends 'SELECT'
        ? string | null
        : K extends 'MULTI_SELECT' | 'TAGS'
          ? string[]
          : K extends 'RELATION' | 'IMAGE'
            ? O extends { multiple: true } ? string[] : string | null
            : K extends 'LIST' | 'TABLE'
              ? Record<string, unknown>[]
              : never

export function defaultValue(kind: SlotKind, options: Options): Value {
  return cleanValue(kind, options, undefined)
}

export function parseValue(kind: SlotKind, options: Options, valueJson: string | null | undefined): Value {
  return cleanValue(kind, options, parseJson(valueJson))
}

export function serializeValue(kind: SlotKind, options: Options, value: Value): string {
  return JSON.stringify(cleanValue(kind, options, value))
}

export function isEmptyValue(_kind: SlotKind, value: Value | undefined): boolean {
  if (value == null) return true
  if (typeof value === 'string') return value.trim() === ''
  if (Array.isArray(value)) return value.length === 0
  return false
}

function cleanValue(kind: SlotKind, options: Options, raw: unknown): Value {
  switch (kind) {
    case 'TEXT':
    case 'LONG_TEXT':
      return typeof raw === 'string' ? raw : ''
    case 'NUMBER':
      if (!isFiniteNumber(raw)) return null
      return (options as NumberOptions).integer ? Math.trunc(raw) || 0 : raw
    case 'DATE':
      return cleanDate(raw)
    case 'DATE_RANGE':
      return cleanDateRange(raw)
    case 'SELECT':
      return typeof raw === 'string' && hasChoice(options, raw) ? raw : null
    case 'MULTI_SELECT':
      return dedupe(stringList(raw)).filter((id) => hasChoice(options, id))
    case 'TAGS':
      return dedupe(stringList(raw).map((tag) => tag.trim()).filter((tag) => tag !== ''))
    case 'RELATION':
      return (options as RelationOptions).multiple ? idList(raw) : singleId(raw)
    case 'IMAGE':
      return (options as ImageOptions).multiple ? idList(raw) : singleId(raw)
    case 'LIST':
      return cleanRows((options as ListOptions).itemFields, raw)
    case 'TABLE':
      return cleanRows((options as TableOptions).columns, raw)
    default:
      return null
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function stringList(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : []
}

function dedupe(list: string[]): string[] {
  return [...new Set(list)]
}

function hasChoice(options: Options, id: string): boolean {
  return (options as SelectOptions).choices.some((choice) => choice.id === id)
}

function idList(raw: unknown): string[] {
  const list = typeof raw === 'string' ? [raw] : stringList(raw)
  return dedupe(list.filter((id) => id.trim() !== ''))
}

function singleId(raw: unknown): string | null {
  const list = typeof raw === 'string' ? [raw] : stringList(raw)
  return list.find((id) => id.trim() !== '') ?? null
}

function cleanDate(raw: unknown): DateValue | null {
  if (!isRecord(raw)) return null
  const { year } = raw
  if (typeof year !== 'number' || !Number.isInteger(year)) return null
  const month = positiveInteger(raw.month)
  const day = month === null ? null : positiveInteger(raw.day)
  return { year, month, day }
}

function cleanEventDate(raw: unknown): EventDate | null {
  if (!isRecord(raw)) return null
  const { year } = raw
  if (typeof year !== 'number' || !Number.isInteger(year)) return null
  const month = positiveInteger(raw.month)
  const day = month === null ? null : positiveInteger(raw.day)
  const hour = day !== null && Number.isInteger(raw.hour) && (raw.hour as number) >= 0 && (raw.hour as number) <= 23 ? (raw.hour as number) : null
  return { year, month, day, hour }
}

function cleanDateRange(raw: unknown): DateRangeValue {
  const record = isRecord(raw) ? raw : {}
  const start = cleanEventDate(record.start)
  const precisions: unknown[] = ['year', 'month', 'day', 'hour']
  const precision = start && precisions.includes(record.precision) ? (record.precision as Precision) : null
  const value: DateRangeValue = { start, end: start ? cleanEventDate(record.end) : null, precision }
  if (typeof record.rulesetId === 'string') value.rulesetId = record.rulesetId
  return value
}

/** A DATE value as its field shows it: the year, the month named by the ruleset, and the day. */
export function dateSummary(value: DateValue, ruleset: Ruleset | undefined, label: (zh: string, en: string) => string = labelNow): string {
  const parts = [`Y${value.year}`]
  if (value.month !== null) parts.push(ruleset?.months[value.month - 1]?.name ?? String(value.month))
  if (value.day !== null) parts.push(label(`${value.day}日`, `Day ${value.day}`))
  return parts.join(' · ')
}

/** `start – end`, each end shown to the precision. Empty when there is no start. */
export function formatDateRange(value: DateRangeValue | null | undefined): string {
  if (!value?.start) return ''
  const start = formatDate(value.start, value.precision)
  return value.end ? `${start} – ${formatDate(value.end, value.precision)}` : start
}

function positiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : null
}

function cleanRows(fields: SubField[], raw: unknown): Record<string, unknown>[] {
  if (!Array.isArray(raw)) return []
  return raw.filter(isRecord).map((row) => {
    const out: Record<string, unknown> = {}
    for (const field of fields) out[field.id] = cleanValue(field.kind, field.options, row[field.id])
    return out
  })
}

export const SLOT_KIND_LABELS: Record<SlotKind, string> = {
  TEXT: 'TEXT',
  LONG_TEXT: 'LONG TEXT',
  NUMBER: 'NUMBER',
  DATE: 'DATE',
  SELECT: 'SELECT',
  MULTI_SELECT: 'MULTI-SELECT',
  TAGS: 'TAGS',
  RELATION: 'RELATION',
  LIST: 'LIST',
  TABLE: 'TABLE',
  IMAGE: 'IMAGE',
  DATE_RANGE: 'DATE RANGE',
}

/** Kinds a user can pick in the slot designer. DATE_RANGE comes only with the event type. */
export const USER_SLOT_KINDS: SlotKind[] = (Object.keys(SLOT_KIND_LABELS) as SlotKind[]).filter((kind) => kind !== 'DATE_RANGE')

export interface SummaryContext {
  entryNames?: Record<string, string>
}

export function summarizeValue(kind: SlotKind, options: Options, value: Value, ctx: SummaryContext): string {
  if (isEmptyValue(kind, value)) return ''
  switch (kind) {
    case 'TEXT':
    case 'LONG_TEXT': {
      const lines = (value as string).split('\n').map((line) => line.trim())
      return lines.find((line) => line !== '') ?? ''
    }
    case 'NUMBER': {
      const unit = (options as NumberOptions).unit
      return unit ? `${value} ${unit}` : `${value}`
    }
    case 'DATE_RANGE':
      return formatDateRange(value as DateRangeValue)
    case 'DATE': {
      const date = value as DateValue
      const month = date.month != null ? `-${date.month}` : ''
      const day = date.day != null ? `-${date.day}` : ''
      return `Y${date.year}${month}${day}`
    }
    case 'SELECT':
    case 'MULTI_SELECT': {
      const ids = Array.isArray(value) ? (value as string[]) : [value as string]
      return ids
        .map((id) => choiceLabel(options, id))
        .filter((label): label is string => label !== undefined)
        .join('、')
    }
    case 'TAGS':
      return (value as string[]).map((tag) => `#${tag}`).join(' ')
    case 'RELATION': {
      const ids = Array.isArray(value) ? (value as string[]) : [value as string]
      return ids.map((id) => ctx.entryNames?.[id] ?? '?').join('、')
    }
    case 'LIST':
      return labelNow(`${(value as unknown[]).length} 項`, `${(value as unknown[]).length} items`)
    case 'TABLE':
      return labelNow(`${(value as unknown[]).length} 列`, `${(value as unknown[]).length} rows`)
    case 'IMAGE':
      return Array.isArray(value)
        ? labelNow(`${value.length} 張`, `${value.length} images`)
        : labelNow('圖片', 'Image')
    default:
      return ''
  }
}

function choiceLabel(options: Options, id: string): string | undefined {
  return (options as SelectOptions).choices.find((choice) => choice.id === id)?.label
}

export function validateSlotName(name: string, others: string[]): string | null {
  const trimmed = name.trim()
  if (trimmed === '') return labelNow('請輸入欄位名稱', 'Enter a field name')
  if (others.some((other) => other.trim() === trimmed)) return labelNow('欄位名稱重複', 'Field name already in use')
  return null
}
