<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { useEntryDraft } from '@/components/db/entry/useEntryDraft'
import { useEntryContext } from '@/components/db/entry/entryContext'
import type { DraftField } from '@/components/db/entry/useEntryDraft'
import HandleField from '@/components/db/entry/HandleField.vue'
import NameField from '@/components/db/entry/NameField.vue'
import SlotField from '@/components/slots/SlotField.vue'
import { saveEntry } from '@/api/save'
import { listEntryValues, type EffectiveEntry } from '@/api/world'
import { useLabel } from '@/i18n/label'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import type { ListOptions, RelationOptions, TableOptions, Value } from '@/db/slots'

const route = useRoute()
const db = useDbStore()
const session = useSessionStore()
const toast = useToastStore()
const ctx = useEntryContext()
const label = useLabel()
const typeId = computed(() => String(route.params.typeId))
const entryId = computed(() => String(route.params.entryId))
const entry = computed(() => ctx.entry.value)
const identityReadonly = computed(() => entry.value.source !== 'own')
const prefix = computed(() => (route.path.startsWith('/group') ? '/group/db' : '/db'))
const noSlots = computed(() => db.slots[typeId.value]?.length === 0)
const slotsReady = computed(() => db.slots[typeId.value] !== undefined)
const slotsInGroup = computed(() => db.isGroupType(typeId.value) && session.kind === 'project')
const emptyText = computed(() =>
  slotsInGroup.value
    ? label('這個類型的欄位在群組中設計，專案內無法修改', 'Fields are designed in the group')
    : label('欄位定義條目的資料，新增後才能填寫', 'Fields define what each entry holds'),
)

const draft = useEntryDraft(() => db.slots[typeId.value] ?? [])
// Required errors show only after a Save attempt or after the field is touched.
const attempted = ref(false)
const touched = ref<Record<string, boolean>>({})
const shownErrors = computed(() => {
  const out: Record<string, string> = {}
  for (const [id, message] of Object.entries(draft.errors())) {
    if (attempted.value || touched.value[id]) out[id] = message
  }
  return out
})

function markTouched(slotId: string) {
  touched.value = { ...touched.value, [slotId]: true }
}

function edit(slotId: string, value: Value) {
  markTouched(slotId)
  draft.setValue(slotId, value)
}

const loading = ref(true)
const saving = ref(false)
const gridEl = ref<HTMLElement | null>(null)

// Report the draft to the layout, which owns the header Save button and the guard.
const profile = ctx.profile
watch(
  () => draft.dirty.value,
  (dirty) => (profile.dirty = dirty),
)
watch(saving, (value) => (profile.saving = value))
profile.save = () => persist()
profile.discard = () => draft.discard()
onUnmounted(() => {
  profile.dirty = false
  profile.save = null
  profile.discard = null
})

// Name and handle save on their own; the layout keeps the header and @mention in step.
function onIdentityChanged(next: EffectiveEntry) {
  ctx.setEntry(next)
  void db.refresh().catch(() => undefined)
}

const handleWarnTick = ref(0)

function onNameChanged(next: EffectiveEntry, warning: string | null) {
  onIdentityChanged(next)
  if (warning) handleWarnTick.value += 1
}

let seq = 0

function idsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

// Covers top-level RELATION slots and RELATION columns or items inside LIST and TABLE.
function relationIds(): string[] {
  return draft.fieldList.value.flatMap((f) => {
    if (f.slot.kind === 'RELATION') return idsOf(f.value)
    if (f.slot.kind !== 'LIST' && f.slot.kind !== 'TABLE') return []
    const subs = f.slot.kind === 'LIST' ? (f.options as ListOptions).itemFields : (f.options as TableOptions).columns
    const rows = Array.isArray(f.value) ? (f.value as Record<string, unknown>[]) : []
    return subs
      .filter((sub) => sub.kind === 'RELATION')
      .flatMap((sub) => rows.flatMap((row) => idsOf(row[sub.id])))
  })
}

async function load() {
  const token = ++seq
  const tid = typeId.value
  const id = entryId.value
  loading.value = true
  attempted.value = false
  touched.value = {}
  try {
    if (!db.slots[tid]) await db.loadSlots(tid)
    if (!db.slots[tid]) return
    const values = await listEntryValues(id)
    if (token !== seq) return
    draft.reset({ source: ctx.entry.value.source, values })
    const ids = relationIds()
    if (ids.length > 0) await db.cacheNames(ids)
  } catch (e) {
    if (token !== seq) return
    toast.pushError(e)
  } finally {
    if (token === seq) loading.value = false
  }
}

function targetName(f: DraftField): string | undefined {
  const target = (f.options as RelationOptions).targetTypeId
  return target ? db.typeById(target)?.entryType.name : undefined
}

function focusField(slotId: string) {
  const selector = ['input', 'textarea', 'select', 'button']
    .map((tag) => `[data-slot="${slotId}"] .nl-slot__field ${tag}`)
    .join(', ')
  gridEl.value?.querySelector<HTMLElement>(selector)?.focus()
}

// Returns false when the save was blocked or failed; the page keeps the draft.
async function persist(): Promise<boolean> {
  attempted.value = true
  const errs = draft.errors()
  const invalid = draft.fieldList.value.find((f) => errs[f.slot.id])
  if (invalid) {
    toast.push(label(`此欄位為必填：${invalid.slot.name}`, `Required: ${invalid.slot.name}`))
    focusField(invalid.slot.id)
    return false
  }
  const changes = draft.toChanges()
  if (changes.values.length === 0) {
    profile.dirty = false
    return true
  }
  saving.value = true
  try {
    const saved = await saveEntry(entryId.value, changes)
    ctx.setEntry(saved.entry)
    draft.reset({ source: saved.entry.source, values: saved.values })
    try {
      await db.refresh()
    } catch {
      /* the list refreshes on the next visit */
    }
    return true
  } catch (e) {
    toast.pushError(e)
    return false
  } finally {
    saving.value = false
  }
}

watch(() => [typeId.value, entryId.value], load, { immediate: true })
</script>

<template>
  <div class="dbe-entry">
    <div class="dbe-entry__identity">
      <NameField
        :key="`name-${entryId}`"
        :entry-id="entryId"
        :name="entry.name"
        :readonly="identityReadonly"
        @changed="onNameChanged"
      />
      <HandleField
        :key="`handle-${entryId}`"
        :entry-id="entryId"
        :handle="entry.handle"
        :handle-sync="entry.handleSync"
        :handle-conflict="ctx.handleConflict.value"
        :readonly="identityReadonly"
        :warn-tick="handleWarnTick"
        @changed="onIdentityChanged"
      />
    </div>
    <p v-if="loading" class="dbe-entry__status">{{ label('載入中…', 'Loading…') }}</p>
    <template v-else-if="slotsReady">
      <p v-if="draft.isGroup.value" class="dbe-entry__hint">{{ label('這是群組條目。覆寫的欄位只影響這個專案。', 'This is a group entry. Overrides affect only this project.') }}</p>
      <div v-if="noSlots" class="dbe-entry__empty">
        <h2 class="dbe-entry__empty-title">{{ label('這個類型還沒有欄位', 'This type has no fields yet') }}</h2>
        <p class="dbe-entry__empty-text">{{ emptyText }}</p>
        <RouterLink
          v-if="!slotsInGroup"
          :to="`${prefix}/${typeId}/slots`"
          class="nl-btn nl-btn--secondary dbe-entry__empty-link"
        >{{ label('前往欄位設計', 'Slot designer') }}</RouterLink>
        <p v-else class="nl-help">{{ label('請在群組中設計欄位', 'Design the fields in the group') }}</p>
      </div>
      <div v-else ref="gridEl" class="dbe-entry__grid">
        <div
          v-for="f in draft.fieldList.value"
          :key="f.slot.id"
          :data-slot="f.slot.id"
          class="dbe-entry__cell"
          :class="{ 'dbe-entry__cell--wide': f.slot.kind === 'LONG_TEXT' }"
          @focusout="markTouched(f.slot.id)"
        >
          <SlotField
            :label="f.slot.name"
            :kind="f.slot.kind"
            :options="f.options"
            :model-value="f.value"
            :state="f.mode"
            :required="f.slot.required"
            :lookup="db.lookup"
            :relation-target-name="f.slot.kind === 'RELATION' ? targetName(f) : undefined"
            :error="shownErrors[f.slot.id] ?? null"
            @update:model-value="edit(f.slot.id, $event)"
            @override="draft.override(f.slot.id)"
            @revert="draft.revert(f.slot.id)"
          />
          <p v-if="draft.isReverted(f.slot.id)" class="nl-help dbe-entry__revert">{{ label('儲存後套用群組值', 'Applies on save') }}</p>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.dbe-entry {
  display: flex;
  flex-direction: column;
  gap: 16px;
  container-type: inline-size;
}
.dbe-entry__identity {
  display: grid;
  gap: 16px;
  max-width: 880px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border);
}
.dbe-entry__status {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 48px 16px;
  color: var(--ink-muted);
  font-size: 13px;
}
.dbe-entry__hint {
  margin: 0;
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-muted);
}
.dbe-entry__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px 20px;
}
.dbe-entry__empty {
  display: grid;
  justify-items: start;
  gap: 8px;
  padding: 24px;
  border: 1px dashed var(--border);
  border-radius: var(--radius-lg);
}
.dbe-entry__empty-title { margin: 0; color: var(--ink); font-size: 15px; font-weight: 600; }
.dbe-entry__empty-text { margin: 0; color: var(--ink-muted); font-size: 13px; }
.dbe-entry__empty-link { margin-top: 4px; text-decoration: none; }
.dbe-entry__revert { margin: 4px 0 0; }
.dbe-entry__cell { min-width: 0; }
.dbe-entry__cell--wide { grid-column: 1 / -1; }
/* Two columns hold at the design's ~850px detail width, so collapse only below 640px. */
@container (max-width: 640px) {
  .dbe-entry__grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
