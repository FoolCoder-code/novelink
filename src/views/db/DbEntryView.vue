<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import EntryHeader from '@/components/db/entry/EntryHeader.vue'
import { useEntryDraft } from '@/components/db/entry/useEntryDraft'
import SlotField from '@/components/slots/SlotField.vue'
import { isIpcError } from '@/api/ipc'
import { getEntry, listEntryAliases, listEntryValues, type EffectiveEntry } from '@/api/world'
import { useDbStore } from '@/stores/db'
import type { RelationOptions, Value } from '@/db/slots'
import type { DraftField } from '@/components/db/entry/useEntryDraft'

const GENERIC_ERROR = '操作失敗，請再試一次。'

const route = useRoute()
const db = useDbStore()
const typeId = computed(() => String(route.params.typeId))
const entryId = computed(() => String(route.params.entryId))
const prefix = computed(() => (route.path.startsWith('/group') ? '/group/db' : '/db'))
const type = computed(() => db.typeById(typeId.value)?.entryType)

const draft = useEntryDraft(() => db.slots[typeId.value] ?? [])
const errors = computed(() => draft.errors())

const loading = ref(true)
const notFound = ref(false)
const loadError = ref<string | null>(null)
const entry = ref<EffectiveEntry | null>(null)
const entryName = ref('')

let seq = 0

function relationIds(): string[] {
  return draft.fieldList.value.flatMap((f) => {
    if (f.slot.kind !== 'RELATION') return []
    const v: Value = f.value
    if (typeof v === 'string') return [v]
    return Array.isArray(v) ? (v as string[]) : []
  })
}

async function load() {
  const token = ++seq
  const tid = typeId.value
  const id = entryId.value
  loading.value = true
  notFound.value = false
  loadError.value = null
  try {
    if (!db.slots[tid]) await db.loadSlots(tid)
    if (!db.slots[tid]) throw new Error(db.error ?? GENERIC_ERROR)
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
    else loadError.value = isIpcError(e) ? e.message : GENERIC_ERROR
  } finally {
    if (token === seq) loading.value = false
  }
}

function targetName(f: DraftField): string | undefined {
  const target = (f.options as RelationOptions).targetTypeId
  return target ? db.typeById(target)?.entryType.name : undefined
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
    <p v-else-if="loadError" class="nl-help nl-help--error" role="alert">{{ loadError }}</p>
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
      />
      <p v-if="draft.isGroup.value" class="dbe-entry__hint">這是群組條目。覆寫的欄位只影響這個專案。</p>
      <div class="dbe-entry__grid">
        <div
          v-for="f in draft.fieldList.value"
          :key="f.slot.id"
          class="dbe-entry__cell"
          :class="{ 'dbe-entry__cell--wide': f.slot.kind === 'LONG_TEXT' }"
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
            :error="errors[f.slot.id] ?? null"
            @update:model-value="draft.setValue(f.slot.id, $event)"
          />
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
.dbe-entry__cell { min-width: 0; }
.dbe-entry__cell--wide { grid-column: 1 / -1; }
@container (max-width: 900px) {
  .dbe-entry__grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
