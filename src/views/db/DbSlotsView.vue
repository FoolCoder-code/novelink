<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { onBeforeRouteUpdate, useRoute } from 'vue-router'
import { saveSlots } from '@/api/save'
import { clearProjectSlotOverride, type Slot } from '@/api/world'
import { colorVar } from '@/db/entityVisual'
import SlotInspector from '@/components/db/slots-designer/SlotInspector.vue'
import SlotPresetMenu from '@/components/db/slots-designer/SlotPresetMenu.vue'
import SlotTable from '@/components/db/slots-designer/SlotTable.vue'
import { saveProjectSlots } from '@/components/db/slots-designer/saveProjectSlots'
import { useSlotsDraft, type DraftPatch } from '@/components/db/slots-designer/useSlotsDraft'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useDirtyStore } from '@/stores/dirty'
import { useSessionStore } from '@/stores/session'
import { presetOptions, type SlotPreset } from '@/stores/slotPresets'
import { useToastStore } from '@/stores/toast'
import UiButton from '@/ui/UiButton.vue'
import UiShapeMark from '@/ui/UiShapeMark.vue'
import UiTag from '@/ui/UiTag.vue'

const label = useLabel()

const route = useRoute()
const db = useDbStore()
const session = useSessionStore()
const toast = useToastStore()
const confirm = useConfirmStore()
const dirtyStore = useDirtyStore()
const draft = useSlotsDraft()
const rows = computed(() => draft.rows.value)
const issues = computed(() => draft.errors())

const typeId = computed(() => String(route.params.typeId))
const prefix = computed(() => (route.path.startsWith('/group/db') ? '/group/db' : '/db'))
const type = computed(() => db.typeById(typeId.value))
// A group type seen from a project: its group rows are read-only, project rows are editable.
const projectSlotMode = computed(() => db.isGroupType(typeId.value) && session.kind === 'project')
const typeNames = computed(() => Object.fromEntries(db.types.map((t) => [t.entryType.id, t.entryType.name])))
const typeChoices = computed(() => db.types.map((t) => ({ id: t.entryType.id, name: t.entryType.name })))
const canSave = computed(() => draft.dirty.value && Object.keys(issues.value).length === 0 && !saving.value)

const loaded = ref(false)
const saving = ref(false)
const selectedKey = ref<string | null>(null)
const table = ref<InstanceType<typeof SlotTable> | null>(null)
const selectedRow = computed(() => rows.value.find((row) => row.key === selectedKey.value) ?? null)
const selectedError = computed(() => (selectedKey.value ? issues.value[selectedKey.value] : undefined))
const selectedGroupRow = computed(() => selectedRow.value?.origin === 'group')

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
  loaded.value = true
}

watch(typeId, (id) => load(id), { immediate: true })

// Same component, new type: confirm before the draft is replaced.
onBeforeRouteUpdate((to, from) => {
  if (to.params.typeId === from.params.typeId) return true
  return dirtyStore.confirmDiscard()
})

async function reloadSaved(): Promise<Slot[]> {
  await db.loadSlots(typeId.value)
  return db.slots[typeId.value] ?? []
}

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

function blockedMessage(): string {
  return label('請先修正標示的欄位', 'Fix the marked fields first')
}

// Throws when nothing was saved, so the unsaved-changes flow keeps the draft.
async function commit(): Promise<void> {
  const first = rows.value.find((row) => issues.value[row.key])
  if (first) {
    selectedKey.value = first.key
    toast.push(blockedMessage(), 'error')
    await nextTick()
    table.value?.focusRow(first.key)
    throw new Error(blockedMessage())
  }
  saving.value = true
  try {
    if (projectSlotMode.value) await saveProjectSlots(typeId.value, draft.projectPlan())
    else rebase(await saveSlots(typeId.value, draft.toDrafts()))
  } catch (e) {
    toast.pushError(e)
    // Project saves are not atomic, so the draft is replaced by what the backend holds.
    if (projectSlotMode.value) await reloadAfterFailure()
    throw e
  } finally {
    saving.value = false
  }
  try {
    await db.loadSlots(typeId.value)
    if (projectSlotMode.value) rebase(db.slots[typeId.value] ?? [])
    await db.refresh()
  } catch {
    /* a failed reload keeps the draft as it is */
  }
}

async function reloadAfterFailure() {
  try {
    rebase(await reloadSaved())
  } catch {
    /* the toast already explains the failure */
  }
}

function overrideRow(key: string) {
  draft.override(key)
  selectedKey.value = key
}

// A revert is a direct write that returns the group definition, so it needs a clean draft.
async function revertOverride(key: string) {
  const row = rows.value.find((current) => current.key === key)
  if (!row || row.origin !== 'overridden' || row.id === null) return
  if (draft.dirty.value) {
    toast.push(label('請先儲存或放棄變更，再還原覆寫', 'Save or discard changes before reverting'), 'error')
    return
  }
  const ok = await confirm.ask({
    title: label('還原為群組', 'Revert to group'),
    text: label('還原後會套用群組的欄位定義。條目已填的值會保留。', 'The group definition applies again. Entry values are kept.'),
    confirmLabel: label('還原', 'Revert'),
    danger: false,
  })
  if (!ok) return
  try {
    await clearProjectSlotOverride(row.id)
  } catch (e) {
    toast.pushError(e)
    await reloadAfterFailure()
    return
  }
  await reloadAfterFailure()
  try {
    await db.refresh()
  } catch {
    /* the saved slots are already shown */
  }
}

async function onSave() {
  try {
    await commit()
  } catch {
    /* the toast already explains the failure */
  }
}

function addSlot() {
  selectedKey.value = draft.add('TEXT', projectSlotMode.value ? 'project' : 'own')
}

/** Copies the preset's kind, name and choices into a new draft. Later edits on either side do not reach the other. */
function addFromPreset(preset: SlotPreset) {
  const key = draft.add(preset.kind, projectSlotMode.value ? 'project' : 'own')
  draft.update(key, { name: preset.name, options: presetOptions(preset) })
  selectedKey.value = key
}

function overrideSelected() {
  if (selectedKey.value) overrideRow(selectedKey.value)
}

function revertSelected() {
  if (selectedKey.value) revertOverride(selectedKey.value)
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
  <section class="cat-root dsv">
    <p v-if="!loaded" class="dsv__help" role="status">{{ label('載入中…', 'Loading…') }}</p>

    <div v-else-if="!type" class="dsv__missing">
      <p>{{ label('找不到此類型', 'Type not found') }}</p>
      <UiButton :to="prefix">{{ label('返回設定庫', 'Back to DB') }}</UiButton>
    </div>

    <template v-else>
      <header class="dsv__head">
        <div class="dsv__titles">
          <nav :aria-label="label('麵包屑', 'Breadcrumb')">
            <p class="dsv__help">{{ label('設定庫', 'DB') }} / {{ type.entryType.name }}</p>
          </nav>
          <div class="dsv__title-row">
            <h1 class="dsv__h1">{{ label('欄位設計', 'Slots') }}</h1>
            <UiTag class="dsv__chip">
              <UiShapeMark :shape="type.entryType.shape" :color="colorVar(type.entryType.color)" />
              {{ type.entryType.name }}
            </UiTag>
          </div>
        </div>
        <div class="dsv__actions">
          <UiButton @click="addSlot">{{ label('新增欄位', 'Add field') }}</UiButton>
          <SlotPresetMenu @pick="addFromPreset" />
          <UiButton variant="primary" :disabled="!canSave" @click="onSave">
            {{ saving ? label('儲存中…', 'Saving…') : label('儲存', 'Save') }}
          </UiButton>
        </div>
      </header>

      <div class="dsv__body">
        <SlotTable
          ref="table"
          :rows="rows"
          :selected-key="selectedKey"
          :errors="issues"
          :type-names="typeNames"
          :can-override="projectSlotMode"
          @select="(key) => (selectedKey = key)"
          @move="(key, delta) => draft.move(key, delta)"
          @override="overrideRow"
          @revert="revertOverride"
        />
        <SlotInspector
          class="dsv__inspector"
          :row="selectedRow"
          :error="selectedError"
          :type-choices="typeChoices"
          :disabled="selectedGroupRow"
          :can-override="projectSlotMode"
          @update="updateSelected"
          @delete="deleteSelected"
          @override="overrideSelected"
          @revert="revertSelected"
        />
      </div>
    </template>
  </section>
</template>

<style scoped>
.dsv { display: grid; align-content: start; gap: var(--cat-space-4); min-height: 100%; padding: var(--cat-space-5) var(--cat-space-6); }
.dsv__help { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.dsv__missing { display: grid; justify-items: start; gap: var(--cat-space-3); }
.dsv__missing p { margin: 0; }
.dsv__head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: var(--cat-space-3); }
.dsv__titles { display: grid; gap: var(--cat-space-1); }
.dsv__title-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cat-space-3); }
.dsv__h1 { margin: 0; font: 700 22px / 1.3 var(--cat-font-sans); }
.dsv__actions { display: flex; flex-wrap: wrap; gap: var(--cat-space-2); }
.dsv__body { display: grid; grid-template-columns: minmax(0, 1fr) 320px; align-items: start; gap: var(--cat-space-5); }
.dsv__inspector { padding: var(--cat-space-4); border: 1px solid var(--cat-ink); background: var(--cat-panel); }
@media (max-width: 899px) { .dsv__body { grid-template-columns: minmax(0, 1fr); } }
</style>
