<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { onBeforeRouteUpdate, RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import EntryHeader from '@/components/db/entry/EntryHeader.vue'
import type { EntryTab } from '@/components/db/entry/EntryHeader.vue'
import { provideEntryContext } from '@/components/db/entry/entryContext'
import { useEntryDraft } from '@/components/db/entry/useEntryDraft'
import { isIpcError } from '@/api/ipc'
import { saveEntry } from '@/api/save'
import { getEntry, listEntryAliases, listEntryValues, type EffectiveAlias, type EffectiveEntry } from '@/api/world'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useLabel } from '@/i18n/label'
import { systemTypeTitle } from '@/db/typeTitle'
import type { ListOptions, TableOptions, Value } from '@/db/slots'
import { convertValue } from '@/mention/convert'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useDirtyStore } from '@/stores/dirty'
import { useEventLinksStore } from '@/stores/eventLinks'
import { useToastStore } from '@/stores/toast'
import { deleteNote } from '@/stores/undo'

const route = useRoute()
const router = useRouter()
const db = useDbStore()
const dirty = useDirtyStore()
const confirm = useConfirmStore()
const toast = useToastStore()
const label = useLabel()

const prefix = computed(() => (route.path.startsWith('/group') ? '/group/db' : '/db'))
const typeId = computed(() => String(route.params.typeId))
const entryId = computed(() => String(route.params.entryId))
const profilePath = computed(() => `${prefix.value}/${typeId.value}/${entryId.value}`)
const tab = computed<EntryTab>(() => (route.meta.entryTab as EntryTab | undefined) ?? 'profile')
const entryType = computed(() => db.typeById(typeId.value)?.entryType)
const summary = computed(() => db.summaries.find((s) => s.id === entryId.value))

const loading = ref(true)
const draftLoading = ref(true)
const saving = ref(false)
const notFound = ref(false)
const rootEl = ref<HTMLElement | null>(null)
const entry = ref<EffectiveEntry | null>(null)
const aliases = ref<EffectiveAlias[]>([])
// The entry name leads; the primary alias is only the fallback while the name is empty.
const primaryName = computed(
  () => entry.value?.name || (aliases.value.find((a) => a.isPrimary)?.text ?? ''),
)
const handleConflict = computed(() => summary.value?.handleConflict ?? false)
const current = computed(() => entry.value as EffectiveEntry)

const draft = useEntryDraft(() => db.slots[typeId.value] ?? [])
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

const guard = useUnsavedGuard(`entry:${entryId.value}`, {
  save: async () => {
    if (!(await persist())) throw new Error('save blocked')
  },
  discard: () => draft.discard(),
})

watch(
  () => draft.dirty.value,
  (isDirty) => (isDirty ? guard.markDirty() : guard.markClean()),
)

provideEntryContext({
  entry: current,
  primaryName,
  handleConflict,
  setEntry: (next) => {
    entry.value = next
  },
  draft,
  draftLoading,
  saving,
  shownErrors,
  edit,
  markTouched,
})

// Tab switches keep the draft here, so only a change of entry or type asks first.
onBeforeRouteUpdate((to, from) => {
  if (to.params.typeId === from.params.typeId && to.params.entryId === from.params.entryId) return true
  return dirty.confirmDiscard()
})

let seq = 0

async function load() {
  const token = ++seq
  loading.value = true
  draftLoading.value = true
  notFound.value = false
  entry.value = null
  aliases.value = []
  attempted.value = false
  touched.value = {}
  try {
    const [found, list] = await Promise.all([getEntry(entryId.value), listEntryAliases(entryId.value)])
    if (token !== seq) return
    entry.value = found
    aliases.value = list
  } catch (e) {
    if (token !== seq) return
    if (isIpcError(e) && e.code === 'notFound') notFound.value = true
    else toast.pushError(e)
    return
  } finally {
    if (token === seq) loading.value = false
  }
  await loadDraft(token)
}

async function loadDraft(token: number) {
  const tid = typeId.value
  const id = entryId.value
  try {
    if (!db.slots[tid]) await db.loadSlots(tid)
    if (token !== seq || !db.slots[tid]) return
    const values = await listEntryValues(id)
    if (token !== seq) return
    draft.reset({ source: current.value.source, values })
    const ids = relationIds()
    if (ids.length > 0) await db.cacheNames(ids)
  } catch (e) {
    if (token !== seq) return
    toast.pushError(e)
  } finally {
    if (token === seq) draftLoading.value = false
  }
}

function focusField(slotId: string) {
  const selector = ['input', 'textarea', 'select', 'button']
    .map((tag) => `[data-slot="${slotId}"] .nl-slot__field ${tag}`)
    .join(', ')
  rootEl.value?.querySelector<HTMLElement>(selector)?.focus()
}

// Save from another tab sends the user back to Profile to show the invalid field.
async function revealField(slotId: string) {
  if (tab.value !== 'profile') await router.push(profilePath.value)
  await nextTick()
  focusField(slotId)
}

// Returns false when the save was blocked or failed; the page keeps the draft.
async function persist(): Promise<boolean> {
  attempted.value = true
  const errs = draft.errors()
  const invalid = draft.fieldList.value.find((f) => errs[f.slot.id])
  if (invalid) {
    toast.push(label(`此欄位為必填：${invalid.slot.name}`, `Required: ${invalid.slot.name}`))
    void revealField(invalid.slot.id)
    return false
  }
  const changes = draft.toChanges()
  if (changes.values.length === 0) return true
  saving.value = true
  try {
    for (const change of changes.values) {
      const field = draft.fieldList.value.find((f) => f.slot.id === change.slotId)
      if (field && change.valueJson !== null) change.valueJson = await convertValue(field.slot.kind, change.valueJson)
    }
    const saved = await saveEntry(entryId.value, changes)
    // A new time can move the events linked to this one, as on the timeline.
    useEventLinksStore().reportShift(saved)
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
  const name = primaryName.value || current.value.handle || label('條目', 'entry')
  const ok = await confirm.ask({
    title: label('刪除條目', 'Delete entry'),
    text: label(`刪除「${name}」？關係、事件與出現紀錄也會一併移除，未儲存的變更會遺失。${deleteNote().zh}`, `Delete "${name}"? ${deleteNote().en}`),
    confirmLabel: label('刪除', 'Delete'),
    danger: true,
  })
  if (!ok) return
  if (!(await db.removeEntry(entryId.value))) return
  draft.discard()
  guard.markClean()
  await router.push(`${prefix.value}/${typeId.value}`)
  toast.push(label(`已刪除條目：${name}`, `Deleted entry: ${name}`), 'success')
}

// The same component serves /db and /group/db, so a version switch keeps this instance; the prefix must reload it.
watch(() => `${prefix.value}|${typeId.value}|${entryId.value}`, load, { immediate: true })

// A version switch resets the store's summaries; reload this type's list so the page sees the new source.
watch(prefix, () => {
  if (db.summaries.length === 0) void db.selectType(typeId.value)
})

// A move or override changes the source while the page stays open. Reload only when it differs from what is shown,
// so a save that already set the new source keeps the draft.
watch(
  () => summary.value?.source,
  (next) => {
    if (next && entry.value && next !== entry.value.source) void load()
  },
)
</script>

<template>
  <section ref="rootEl" class="del">
    <p v-if="loading" class="del__status">{{ label('載入中…', 'Loading…') }}</p>
    <div v-else-if="notFound" class="del__status">
      <p>{{ label('找不到此條目。', 'Entry not found.') }}</p>
      <RouterLink :to="`${prefix}/${typeId}`">{{ label('返回類型', 'Back to type') }}</RouterLink>
    </div>
    <template v-else-if="entry">
      <EntryHeader
        :type-id="typeId"
        :entry-id="entryId"
        :entry-name="primaryName"
        :type-name="entryType ? systemTypeTitle(entryType, label) : ''"
        :type-shape="entryType?.shape ?? 'circle'"
        :type-color="entryType?.color ?? ''"
        :source="entry.source"
        :tab="tab"
        :handle="entry.handle"
        :handle-conflict="handleConflict"
        :can-save="draft.dirty.value"
        :saving="saving"
        :deletable="entry.source === 'own'"
        @save="persist"
        @delete="remove"
      />
      <div class="del__body">
        <RouterView />
      </div>
    </template>
  </section>
</template>

<style scoped>
.del {
  display: flex;
  flex-direction: column;
  min-height: 100%;
}
.del__status {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 48px 16px;
  color: var(--ink-muted);
  font-size: 13px;
}
.del__status a {
  color: var(--accent-text);
}
/* Shared by every entry tab; the header keeps its own 24px inset. */
.del__body {
  flex: 1 1 auto;
  padding: var(--space-4) var(--space-6) var(--space-6);
}
</style>
