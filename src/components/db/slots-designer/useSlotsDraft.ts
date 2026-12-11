import { computed, ref } from 'vue'
import type { SlotDraft } from '@/api/save'
import type { Slot, SlotKind, SlotOrigin } from '@/api/world'
import { defaultOptions, parseOptions, serializeOptions, slotWidth, TIME_SYSTEM_KEY, validateSlotName, type Options, type RelationOptions } from '@/db/slots'

export interface DraftRow {
  key: string
  id: string | null
  name: string
  kind: SlotKind
  required: boolean
  showInList: boolean
  options: Options
  /** Share of an entry row in eighths; null is automatic. */
  width: number | null
  /** `group` rows stay above the project rows. `overridden` rows are group rows with a project override. */
  origin: SlotOrigin
  system: boolean
  systemKey: string | null
}

export type DraftPatch = Partial<Pick<DraftRow, 'name' | 'kind' | 'required' | 'showInList' | 'options' | 'width'>>

/** Project-slot and override changes for a group type, applied in the order the fields are listed. */
export interface ProjectSlotPlan {
  creates: { key: string; name: string; kind: SlotKind; required: boolean; showInList: boolean; optionsJson: string | null }[]
  updates: { id: string; name: string; required: boolean; showInList: boolean; optionsJson: string | null }[]
  deletes: string[]
  /** Group slots whose override is new or changed. */
  overrides: { groupSlotId: string; name: string; required: boolean; showInList: boolean; optionsJson: string | null }[]
  /** Keys of the project rows in their final order. A saved row's key is its id. */
  order: string[]
  /** Ids of the project slots as saved before this edit. */
  savedOrder: string[]
}

const LOCKED_RELATION_FIELDS: Record<string, (keyof RelationOptions)[]> = {
  participants: ['targetTypeId', 'multiple'],
  place: ['targetTypeId'],
}

/** Relation settings a system field fixes. Other settings stay editable. */
export function lockedRelationFields(systemKey: string | null): (keyof RelationOptions)[] {
  return (systemKey && LOCKED_RELATION_FIELDS[systemKey]) || []
}

let seq = 0

function newKey(): string {
  seq += 1
  return `new-${seq}`
}

function toRows(slots: Slot[]): DraftRow[] {
  return slots.map((slot) => ({
    key: slot.id,
    id: slot.id,
    name: slot.name,
    kind: slot.kind,
    required: slot.required,
    showInList: slot.showInList,
    options: parseOptions(slot.kind, slot.optionsJson),
    width: slotWidth(slot.optionsJson),
    origin: slot.origin ?? 'own',
    system: slot.system,
    systemKey: slot.systemKey,
  }))
}

// A system field keeps the relation settings its key fixes.
function keepLocked(row: DraftRow, options: Options): Options {
  if (row.kind !== 'RELATION') return options
  const locked = lockedRelationFields(row.systemKey).map((field) => [field, (row.options as RelationOptions)[field]])
  return { ...options, ...Object.fromEntries(locked) }
}

function cloneRows(rows: DraftRow[]): DraftRow[] {
  return rows.map((row) => ({ ...row }))
}

function fields(row: DraftRow): unknown[] {
  return [row.id, row.origin, row.name, row.kind, row.required, row.showInList, serializeOptions(row.kind, row.options, row.width)]
}

function snapshot(rows: DraftRow[]): string {
  return JSON.stringify(rows.map(fields))
}

/** The time slot of the event type: fixed, and always first. */
export function isTimelineRow(row: DraftRow): boolean {
  return row.systemKey === TIME_SYSTEM_KEY
}

/** Group rows, overridden or not, keep their place in the group order. The time slot keeps its place too. */
export function isFixedRow(row: DraftRow): boolean {
  return row.origin === 'group' || row.origin === 'overridden' || isTimelineRow(row)
}

function isSavedProject(row: DraftRow): row is DraftRow & { id: string } {
  return row.origin === 'project' && row.id !== null
}

export function useSlotsDraft(slots: Slot[] = []) {
  let baseline = toRows(slots)
  const rows = ref<DraftRow[]>(cloneRows(baseline))
  const dirty = computed(() => snapshot(rows.value) !== snapshot(baseline))

  function indexOf(key: string): number {
    return rows.value.findIndex((row) => row.key === key)
  }

  function editable(key: string): DraftRow | undefined {
    const row = rows.value[indexOf(key)]
    return row && row.origin !== 'group' && !isTimelineRow(row) ? row : undefined
  }

  // Overriding keeps the group's values, so the row opens editable with them.
  function override(key: string) {
    const row = rows.value[indexOf(key)]
    if (row?.origin === 'group' && !isTimelineRow(row)) row.origin = 'overridden'
  }

  function add(kind: SlotKind = 'TEXT', origin: SlotOrigin = 'own'): string {
    const key = newKey()
    rows.value.push({
      key,
      id: null,
      name: '新欄位',
      kind,
      required: false,
      showInList: false,
      options: defaultOptions(kind),
      width: null,
      origin,
      system: false,
      systemKey: null,
    })
    return key
  }

  function update(key: string, patch: DraftPatch) {
    const row = editable(key)
    if (!row) return
    const { kind, options, ...rest } = patch
    Object.assign(row, rest)
    if (kind !== undefined && kind !== row.kind) {
      // The API forbids changing the kind of a saved slot, so its options are dropped too.
      if (row.id === null) {
        row.kind = kind
        row.options = options ?? defaultOptions(kind)
      }
      return
    }
    if (options !== undefined) row.options = keepLocked(row, options)
  }

  // Moves only among the editable rows; group rows keep their places.
  function move(key: string, delta: number) {
    const row = editable(key)
    if (!row) return
    const order = rows.value.filter((current) => !isFixedRow(current))
    const from = order.indexOf(row)
    const to = Math.min(Math.max(from + delta, 0), order.length - 1)
    if (to === from) return
    const [moved] = order.splice(from, 1)
    order.splice(to, 0, moved)
    let next = 0
    rows.value = rows.value.map((current) => (isFixedRow(current) ? current : order[next++]))
  }

  function remove(key: string) {
    const row = editable(key)
    if (row && !row.system && row.origin !== 'overridden') rows.value.splice(indexOf(key), 1)
  }

  function reset(next: Slot[]) {
    baseline = toRows(next)
    rows.value = cloneRows(baseline)
  }

  function discard() {
    rows.value = cloneRows(baseline)
  }

  function errors(): Record<string, string> {
    const out: Record<string, string> = {}
    // Group rows are read-only here, so a clash is reported on the editable row.
    for (const row of rows.value) {
      if (row.origin === 'group') continue
      const others = rows.value.filter((other) => other !== row).map((other) => other.name)
      const message = validateSlotName(row.name, others)
      if (message) out[row.key] = message
    }
    return out
  }

  function toDrafts(): SlotDraft[] {
    return rows.value.map((row) => ({
      id: row.id,
      name: row.name.trim(),
      kind: row.kind,
      required: row.required,
      showInList: row.showInList,
      optionsJson: serializeOptions(row.kind, row.options, row.width),
    }))
  }

  function projectPlan(): ProjectSlotPlan {
    const savedRows = baseline.filter(isSavedProject)
    const savedById = new Map(savedRows.map((row) => [row.id, row]))
    const baselineById = new Map(baseline.filter((row) => row.id !== null).map((row) => [row.id, row]))
    const projectRows = rows.value.filter((row) => row.origin === 'project')
    const keptIds = new Set(projectRows.map((row) => row.id))
    return {
      overrides: rows.value.flatMap((row) => {
        if (row.origin !== 'overridden' || row.id === null) return []
        const saved = baselineById.get(row.id)
        if (saved && JSON.stringify(fields(row)) === JSON.stringify(fields(saved))) return []
        return [{
          groupSlotId: row.id,
          name: row.name.trim(),
          required: row.required,
          showInList: row.showInList,
          optionsJson: serializeOptions(row.kind, row.options, row.width),
        }]
      }),
      creates: projectRows
        .filter((row) => row.id === null)
        .map((row) => ({
          key: row.key,
          name: row.name.trim(),
          kind: row.kind,
          required: row.required,
          showInList: row.showInList,
          optionsJson: serializeOptions(row.kind, row.options, row.width),
        })),
      updates: projectRows.flatMap((row) => {
        const saved = row.id === null ? undefined : savedById.get(row.id)
        if (!saved || JSON.stringify(fields(row)) === JSON.stringify(fields(saved))) return []
        return [{
          id: saved.id,
          name: row.name.trim(),
          required: row.required,
          showInList: row.showInList,
          optionsJson: serializeOptions(row.kind, row.options, row.width),
        }]
      }),
      deletes: savedRows.filter((row) => !keptIds.has(row.id)).map((row) => row.id),
      order: projectRows.map((row) => row.key),
      savedOrder: savedRows.map((row) => row.id),
    }
  }

  return { rows, dirty, add, update, override, move, remove, reset, discard, errors, toDrafts, projectPlan }
}
