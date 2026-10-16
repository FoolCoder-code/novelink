import { computed, ref } from 'vue'
import type { SlotDraft } from '@/api/save'
import type { Slot, SlotKind } from '@/api/world'
import { defaultOptions, parseOptions, serializeOptions, validateSlotName, type Options } from '@/db/slots'

export interface DraftRow {
  key: string
  id: string | null
  name: string
  kind: SlotKind
  required: boolean
  showInList: boolean
  options: Options
}

export type DraftPatch = Partial<Pick<DraftRow, 'name' | 'kind' | 'required' | 'showInList' | 'options'>>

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
  }))
}

function cloneRows(rows: DraftRow[]): DraftRow[] {
  return rows.map((row) => ({ ...row }))
}

function snapshot(rows: DraftRow[]): string {
  return JSON.stringify(
    rows.map((row) => [
      row.id,
      row.name,
      row.kind,
      row.required,
      row.showInList,
      serializeOptions(row.kind, row.options),
    ]),
  )
}

export function useSlotsDraft(slots: Slot[] = []) {
  let baseline = toRows(slots)
  const rows = ref<DraftRow[]>(cloneRows(baseline))
  const dirty = computed(() => snapshot(rows.value) !== snapshot(baseline))

  function indexOf(key: string): number {
    return rows.value.findIndex((row) => row.key === key)
  }

  function add(kind: SlotKind = 'TEXT'): string {
    const key = newKey()
    rows.value.push({
      key,
      id: null,
      name: '新欄位',
      kind,
      required: false,
      showInList: false,
      options: defaultOptions(kind),
    })
    return key
  }

  function update(key: string, patch: DraftPatch) {
    const row = rows.value[indexOf(key)]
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
    if (options !== undefined) row.options = options
  }

  function move(key: string, delta: number) {
    const from = indexOf(key)
    if (from === -1) return
    const to = Math.min(Math.max(from + delta, 0), rows.value.length - 1)
    if (to === from) return
    const [row] = rows.value.splice(from, 1)
    rows.value.splice(to, 0, row)
  }

  function remove(key: string) {
    const index = indexOf(key)
    if (index !== -1) rows.value.splice(index, 1)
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
    for (const row of rows.value) {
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
      optionsJson: serializeOptions(row.kind, row.options),
    }))
  }

  return { rows, dirty, add, update, move, remove, reset, discard, errors, toDrafts }
}
