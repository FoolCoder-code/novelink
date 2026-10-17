<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onBeforeRouteUpdate, RouterLink, useRoute, useRouter } from 'vue-router'
import EntryHeader from '@/components/db/entry/EntryHeader.vue'
import { useEntryDraft } from '@/components/db/entry/useEntryDraft'
import SlotField from '@/components/slots/SlotField.vue'
import { isIpcError } from '@/api/ipc'
import { saveEntry } from '@/api/save'
import { getEntry, listEntryAliases, listEntryValues, type EffectiveEntry } from '@/api/world'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useDirtyStore } from '@/stores/dirty'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import type { ListOptions, RelationOptions, TableOptions, Value } from '@/db/slots'
import type { DraftField } from '@/components/db/entry/useEntryDraft'

const route = useRoute()
const router = useRouter()
const db = useDbStore()
const confirm = useConfirmStore()
const session = useSessionStore()
const toast = useToastStore()
const typeId = computed(() => String(route.params.typeId))
const entryId = computed(() => String(route.params.entryId))
const prefix = computed(() => (route.path.startsWith('/group') ? '/group/db' : '/db'))
const type = computed(() => db.typeById(typeId.value)?.entryType)
const noSlots = computed(() => db.slots[typeId.value]?.length === 0)
const slotsInGroup = computed(() => db.isGroupType(typeId.value) && session.kind === 'project')
const summary = computed(() => db.summaries.find((s) => s.id === entryId.value))
const emptyText = computed(() =>
  slotsInGroup.value
    ? '這個類型的欄位在群組中設計，專案內無法修改 Fields are designed in the group'
    : '欄位定義條目的資料，新增後才能填寫 Fields define what each entry holds',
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
const notFound = ref(false)
const entry = ref<EffectiveEntry | null>(null)
const entryName = ref('')
const saving = ref(false)
const gridEl = ref<HTMLElement | null>(null)

const dirtyStore = useDirtyStore()
const guard = useUnsavedGuard(`entry:${entryId.value}`, {
  save: async () => {
    if (!(await persist())) throw new Error('save blocked')
  },
  discard: () => draft.discard(),
})

watch(
  () => draft.dirty.value,
  (dirty) => (dirty ? guard.markDirty() : guard.markClean()),
)

// Leaving for another entry or type asks first; the reload runs after the switch.
onBeforeRouteUpdate(async (to, from) => {
  if (to.params.typeId === from.params.typeId && to.params.entryId === from.params.entryId) return true
  return dirtyStore.confirmDiscard()
})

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
  notFound.value = false
  attempted.value = false
  touched.value = {}
  try {
    if (!db.slots[tid]) await db.loadSlots(tid)
    if (!db.slots[tid]) {
      if (token === seq) entry.value = null
      return
    }
    const [found, values, aliases] = await Promise.all([
      getEntry(id),
      listEntryValues(id),
      listEntryAliases(id),
    ])
    if (token !== seq) return
    entry.value = found
    entryName.value = aliases.find((a) => a.isPrimary)?.text ?? ''
    draft.reset({ source: found.source, values })
    const ids = relationIds()
    if (ids.length > 0) await db.cacheNames(ids)
  } catch (e) {
    if (token !== seq) return
    entry.value = null
    if (isIpcError(e) && e.code === 'notFound') notFound.value = true
    else toast.pushError(e)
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
    toast.push(`此欄位為必填：${invalid.slot.name} Required`)
    focusField(invalid.slot.id)
    return false
  }
  const changes = draft.toChanges()
  if (changes.values.length === 0) {
    guard.markClean()
    return true
  }
  saving.value = true
  try {
    const saved = await saveEntry(entryId.value, changes)
    entry.value = saved.entry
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

// Only entries this file owns; the backend refuses group entries.
async function remove() {
  const name = entryName.value || entry.value?.handle || '條目'
  const ok = await confirm.ask({
    title: '刪除條目 Delete entry',
    text: `刪除「${name}」後無法復原，關係、事件與出現紀錄也會一併移除，未儲存的變更會遺失。Deleting cannot be undone.`,
    confirmLabel: '刪除 Delete',
    danger: true,
  })
  if (!ok) return
  if (!(await db.removeEntry(entryId.value))) return
  draft.discard()
  guard.markClean()
  await router.push(`${prefix.value}/${typeId.value}`)
  toast.push(`已刪除條目：${name} Deleted`, 'success')
}

watch(() => [typeId.value, entryId.value], load, { immediate: true })
</script>

<template>
  <section class="dbe-entry">
    <p v-if="loading" class="dbe-entry__status">載入中… Loading</p>
    <div v-else-if="notFound" class="dbe-entry__status">
      <p>找不到此條目。Entry not found.</p>
      <RouterLink :to="`${prefix}/${typeId}`">返回類型 Back to type</RouterLink>
    </div>
    <template v-else-if="entry">
      <EntryHeader
        :type-id="typeId"
        :entry-id="entryId"
        :entry-name="entryName"
        :type-name="type?.name ?? ''"
        :type-shape="type?.shape ?? ''"
        :type-color="type?.color ?? ''"
        :source="entry.source"
        tab="profile"
        :handle="entry.handle"
        :handle-conflict="summary?.handleConflict ?? false"
        show-save
        :can-save="draft.dirty.value"
        :saving="saving"
        :deletable="entry.source === 'own'"
        @save="persist"
        @delete="remove"
      />
      <p v-if="draft.isGroup.value" class="dbe-entry__hint">這是群組條目。覆寫的欄位只影響這個專案。</p>
      <div v-if="noSlots" class="dbe-entry__empty">
        <h2 class="dbe-entry__empty-title">這個類型還沒有欄位 This type has no fields yet</h2>
        <p class="dbe-entry__empty-text">{{ emptyText }}</p>
        <RouterLink
          v-if="!slotsInGroup"
          :to="`${prefix}/${typeId}/slots`"
          class="nl-btn nl-btn--secondary dbe-entry__empty-link"
        >前往欄位設計 Slot designer</RouterLink>
        <p v-else class="nl-help">請在群組中設計欄位 Design the fields in the group</p>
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
          <p v-if="draft.isReverted(f.slot.id)" class="nl-help dbe-entry__revert">儲存後套用群組值 Applies on save</p>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.dbe-entry {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-bottom: 24px;
  container-type: inline-size;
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
  padding: 0 24px;
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-muted);
}
.dbe-entry__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px 20px;
  padding: 0 24px;
}
.dbe-entry__empty {
  display: grid;
  justify-items: start;
  gap: 8px;
  margin: 0 24px;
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
