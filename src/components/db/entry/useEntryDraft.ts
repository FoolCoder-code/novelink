import { computed, ref, shallowRef, toValue, type MaybeRefOrGetter } from 'vue'
import type { EntryChanges, ValueChange } from '@/api/save'
import type { EffectiveValue, EntrySource, Slot } from '@/api/world'
import { isEmptyValue, parseOptions, parseValue, serializeValue, type Options, type Value } from '@/db/slots'
import type { FieldState } from '@/components/slots/types'
import { labelNow } from '@/i18n/label'

export function requiredMessage(): string {
  return labelNow('此欄位為必填', 'Required')
}

export interface EntryBaseline {
  source: EntrySource
  values: EffectiveValue[]
}

export interface DraftField {
  slot: Slot
  options: Options
  value: Value
  mode: FieldState
}

interface Snapshot {
  mode: FieldState
  serialized: string
}

// Group fields first, then project fields; each set keeps its own sort order.
function listOrder(a: Slot, b: Slot): number {
  return Number(a.origin === 'project') - Number(b.origin === 'project') || a.sort - b.sort
}

// Project fields are the project's own values, so they are never inherited or overridden.
function isProjectField(slot: Slot): boolean {
  return slot.origin === 'project'
}

export function useEntryDraft(slots: MaybeRefOrGetter<Slot[]>) {
  const base = shallowRef<EntryBaseline>({ source: 'own', values: [] })
  const group = ref(false)
  const order = ref<string[]>([])
  const fields = ref<Record<string, DraftField>>({})
  const snapshots = shallowRef<Record<string, Snapshot>>({})

  function build(input: EntryBaseline) {
    const sorted = [...toValue(slots)].sort(listOrder)
    const stored = new Map(input.values.map((v) => [v.slotId, v]))
    const nextFields: Record<string, DraftField> = {}
    const nextSnapshots: Record<string, Snapshot> = {}
    group.value = input.source !== 'own'
    for (const slot of sorted) {
      const options = parseOptions(slot.kind, slot.optionsJson)
      const row = stored.get(slot.id)
      const value = parseValue(slot.kind, options, row?.valueJson)
      const mode: FieldState =
        !group.value || isProjectField(slot) ? 'own' : row?.source === 'override' ? 'overridden' : 'inherited'
      nextFields[slot.id] = { slot, options, value, mode }
      nextSnapshots[slot.id] = { mode, serialized: serializeValue(slot.kind, options, value) }
    }
    order.value = sorted.map((s) => s.id)
    fields.value = nextFields
    snapshots.value = nextSnapshots
  }

  function changedValue(field: DraftField, snap: Snapshot): boolean {
    return serializeValue(field.slot.kind, field.options, field.value) !== snap.serialized
  }

  function isSlotDirty(slotId: string): boolean {
    const field = fields.value[slotId]
    const snap = snapshots.value[slotId]
    if (!field || !snap) return false
    return field.mode !== snap.mode || changedValue(field, snap)
  }

  function setValue(slotId: string, value: Value) {
    const field = fields.value[slotId]
    if (!field || field.mode === 'inherited') return
    field.value = value
  }

  function override(slotId: string) {
    const field = fields.value[slotId]
    if (group.value && field?.mode === 'inherited') field.mode = 'overridden'
  }

  function revert(slotId: string) {
    const field = fields.value[slotId]
    if (group.value && field?.mode === 'overridden') field.mode = 'inherited'
  }

  // True after a revert that is not saved yet, so the page can show a hint.
  function isReverted(slotId: string): boolean {
    return fields.value[slotId]?.mode === 'inherited' && snapshots.value[slotId]?.mode === 'overridden'
  }

  function toChanges(): EntryChanges {
    const values: ValueChange[] = []
    for (const id of order.value) {
      const field = fields.value[id]
      const snap = snapshots.value[id]
      if (!field || !snap) continue
      if (!group.value || isProjectField(field.slot)) {
        if (!isSlotDirty(id)) continue
        const empty = isEmptyValue(field.slot.kind, field.value)
        const valueJson = empty ? null : serializeValue(field.slot.kind, field.options, field.value)
        values.push({ slotId: id, valueJson })
      } else if (field.mode === 'overridden') {
        if (!isSlotDirty(id)) continue
        values.push({ slotId: id, valueJson: serializeValue(field.slot.kind, field.options, field.value) })
      } else if (snap.mode === 'overridden') {
        values.push({ slotId: id, valueJson: null })
      }
    }
    return { values, aliases: null }
  }

  function errors(): Record<string, string> {
    const out: Record<string, string> = {}
    for (const id of order.value) {
      const field = fields.value[id]
      if (!field || field.mode === 'inherited' || !field.slot.required) continue
      if (isEmptyValue(field.slot.kind, field.value)) out[id] = requiredMessage()
    }
    return out
  }

  function reset(input: EntryBaseline) {
    base.value = input
    build(input)
  }

  function discard() {
    build(base.value)
  }

  const fieldList = computed(() => order.value.map((id) => fields.value[id]).filter((f) => f !== undefined))
  const isGroup = computed(() => group.value)
  const dirty = computed(() => order.value.some((id) => isSlotDirty(id)))

  return {
    fieldList,
    isGroup,
    dirty,
    isSlotDirty,
    isReverted,
    setValue,
    override,
    revert,
    toChanges,
    errors,
    reset,
    discard,
  }
}
