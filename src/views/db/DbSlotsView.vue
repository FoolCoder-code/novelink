<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { onBeforeRouteUpdate, RouterLink, useRoute } from 'vue-router'
import { isIpcError } from '@/api/ipc'
import { saveSlots } from '@/api/save'
import type { Slot } from '@/api/world'
import EntityShape from '@/components/db/EntityShape.vue'
import SlotInspector from '@/components/db/slots-designer/SlotInspector.vue'
import SlotTable from '@/components/db/slots-designer/SlotTable.vue'
import { useSlotsDraft, type DraftPatch } from '@/components/db/slots-designer/useSlotsDraft'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useDbStore } from '@/stores/db'
import { useDirtyStore } from '@/stores/dirty'
import { useSessionStore } from '@/stores/session'

const GENERIC_ERROR = '操作失敗，請再試一次。'
const BLOCKED_MESSAGE = '請先修正標示的欄位'

const route = useRoute()
const db = useDbStore()
const session = useSessionStore()
const dirtyStore = useDirtyStore()
const draft = useSlotsDraft()
const rows = computed(() => draft.rows.value)
const issues = computed(() => draft.errors())

const typeId = computed(() => String(route.params.typeId))
const prefix = computed(() => (route.path.startsWith('/group/db') ? '/group/db' : '/db'))
const type = computed(() => db.typeById(typeId.value))
const readOnly = computed(() => db.isGroupType(typeId.value) && session.kind === 'project')
const typeNames = computed(() => Object.fromEntries(db.types.map((t) => [t.entryType.id, t.entryType.name])))
const typeChoices = computed(() => db.types.map((t) => ({ id: t.entryType.id, name: t.entryType.name })))
const canSave = computed(
  () => !readOnly.value && draft.dirty.value && Object.keys(issues.value).length === 0 && !saving.value,
)

const loaded = ref(false)
const saving = ref(false)
const alertText = ref<string | null>(null)
const selectedKey = ref<string | null>(null)
const table = ref<InstanceType<typeof SlotTable> | null>(null)
const selectedRow = computed(() => rows.value.find((row) => row.key === selectedKey.value) ?? null)
const selectedError = computed(() => (selectedKey.value ? issues.value[selectedKey.value] : undefined))

const guard = useUnsavedGuard(`slots:${typeId.value}`, {
  save: commit,
  discard: () => draft.discard(),
})

watch(
  () => draft.dirty.value,
  (isDirty) => (isDirty ? guard.markDirty() : guard.markClean()),
)

async function load(id: string) {
  loaded.value = false
  if (db.types.length === 0) await db.loadTypes()
  await db.loadSlots(id)
  draft.reset(db.slots[id] ?? [])
  selectedKey.value = null
  alertText.value = db.error
  loaded.value = true
}

watch(typeId, (id) => load(id), { immediate: true })

// Same component, new type: confirm before the draft is replaced.
onBeforeRouteUpdate((to, from) => {
  if (to.params.typeId === from.params.typeId) return true
  return dirtyStore.confirmDiscard()
})

function rebase(saved: Slot[]) {
  const previousKey = selectedKey.value
  const previousIndex = rows.value.findIndex((row) => row.key === previousKey)
  draft.reset(saved)
  if (previousKey !== null && saved.some((slot) => slot.id === previousKey)) {
    selectedKey.value = previousKey
  } else {
    selectedKey.value = saved[Math.min(previousIndex, saved.length - 1)]?.id ?? null
  }
  guard.markClean()
}

// Throws when nothing was saved, so the unsaved-changes flow keeps the draft.
async function commit(): Promise<void> {
  alertText.value = null
  const first = rows.value.find((row) => issues.value[row.key])
  if (first) {
    selectedKey.value = first.key
    alertText.value = BLOCKED_MESSAGE
    await nextTick()
    table.value?.focusRow(first.key)
    throw new Error(BLOCKED_MESSAGE)
  }
  saving.value = true
  try {
    rebase(await saveSlots(typeId.value, draft.toDrafts()))
  } catch (e) {
    alertText.value = isIpcError(e) ? e.message : GENERIC_ERROR
    throw e
  } finally {
    saving.value = false
  }
  try {
    await db.loadSlots(typeId.value)
    await db.refresh()
  } catch {
    /* the draft is already rebased on the saved slots */
  }
}

async function onSave() {
  try {
    await commit()
  } catch {
    /* the alert already explains the failure */
  }
}

function addSlot() {
  alertText.value = null
  selectedKey.value = draft.add()
}

function updateSelected(patch: DraftPatch) {
  if (selectedKey.value) draft.update(selectedKey.value, patch)
}

function deleteSelected() {
  if (!selectedKey.value) return
  draft.remove(selectedKey.value)
  selectedKey.value = null
}
</script>

<template>
  <section class="dsv">
    <p v-if="!loaded" class="nl-help" role="status">載入中…</p>

    <div v-else-if="!type" class="dsv__missing">
      <p>找不到此類型</p>
      <RouterLink :to="prefix" class="nl-btn nl-btn--secondary">返回設定庫 Back to DB</RouterLink>
    </div>

    <template v-else>
      <header class="dsv__head">
        <div class="dsv__titles">
          <nav aria-label="麵包屑 Breadcrumb">
            <p class="nl-help">設定庫 / {{ type.entryType.name }}</p>
          </nav>
          <div class="dsv__title-row">
            <h1 class="dsv__h1">欄位設計 Slots</h1>
            <span class="dsv__chip">
              <EntityShape :shape="type.entryType.shape" :color="type.entryType.color" />
              {{ type.entryType.name }}
            </span>
          </div>
        </div>
        <div class="dsv__actions">
          <button type="button" class="nl-btn nl-btn--secondary" :disabled="readOnly" @click="addSlot">新增欄位</button>
          <button type="button" class="nl-btn nl-btn--primary" :disabled="!canSave" @click="onSave">
            {{ saving ? '儲存中…' : '儲存 Save' }}
          </button>
        </div>
      </header>

      <p v-if="readOnly" role="note" class="dsv__note">這是群組的類型，請在群組中修改 This type belongs to the group</p>
      <p v-if="alertText" role="alert" class="nl-help nl-help--error">{{ alertText }}</p>

      <div class="dsv__body">
        <SlotTable
          ref="table"
          :rows="rows"
          :selected-key="selectedKey"
          :errors="issues"
          :type-names="typeNames"
          :disabled="readOnly"
          @select="(key) => (selectedKey = key)"
          @move="(key, delta) => draft.move(key, delta)"
        />
        <SlotInspector
          class="dsv__inspector"
          :row="selectedRow"
          :error="selectedError"
          :type-choices="typeChoices"
          :disabled="readOnly"
          @update="updateSelected"
          @delete="deleteSelected"
        />
      </div>
    </template>
  </section>
</template>

<style scoped>
.dsv {
  display: grid;
  align-content: start;
  gap: var(--space-4);
  min-height: 100%;
  padding: var(--space-6);
}
.dsv__missing {
  display: grid;
  justify-items: start;
  gap: var(--space-3);
}
.dsv__missing p {
  margin: 0;
}
.dsv__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-3);
}
.dsv__titles {
  display: grid;
  gap: var(--space-1);
}
.dsv__titles p {
  margin: 0;
}
.dsv__title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}
.dsv__h1 {
  margin: 0;
  font-size: 22px;
  font-weight: 600;
  line-height: 30px;
}
.dsv__chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  height: 24px;
  padding: 0 var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  background: var(--surface-0);
  color: var(--ink);
  font-size: 13px;
}
.dsv__actions {
  display: flex;
  gap: var(--space-2);
}
.dsv__note {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-0);
  color: var(--ink-muted);
  font-size: 13px;
}
.dsv__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  align-items: start;
  gap: var(--space-6);
}
.dsv__inspector {
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-2);
}
@media (max-width: 899px) {
  .dsv__body {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
