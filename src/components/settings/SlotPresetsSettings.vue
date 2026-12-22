<script setup lang="ts">
import { compareNames } from '@/utils/names'
import { computed, onMounted, ref } from 'vue'
import { ChevronDown, ChevronUp } from 'lucide-vue-next'
import ViewBar from '@/components/db/ViewBar.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import SlotPresetForm from '@/components/settings/SlotPresetForm.vue'
import { SLOT_KIND_LABELS } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { SLOT_PRESET_KINDS, useSlotPresetsStore, type SlotPreset } from '@/stores/slotPresets'

const label = useLabel()
const store = useSlotPresetsStore()
const confirm = useConfirmStore()

const sort = ref('order')
const editingId = ref<string | null>(null)
// Bumped on every open so the form starts from the chosen preset, or empty.
const formKey = ref(0)

const editing = computed(() => store.presets.find((preset) => preset.id === editingId.value) ?? null)
const manual = computed(() => sort.value === 'order')
const sortOptions = computed(() => [
  { value: 'order', label: label('排列順序', 'Order') },
  { value: 'name', label: label('名稱', 'Name') },
  { value: 'kind', label: label('種類', 'Kind') },
])

const rows = computed(() => {
  const list = [...store.presets]
  if (sort.value === 'name') return list.sort((a, b) => compareNames(a.name, b.name))
  if (sort.value === 'kind') return list.sort((a, b) => SLOT_PRESET_KINDS.indexOf(a.kind) - SLOT_PRESET_KINDS.indexOf(b.kind))
  return list
})

const formTitle = computed(() => (editing.value ? label('編輯欄位預設', 'Edit slot preset') : label('新增欄位預設', 'New slot preset')))

onMounted(() => store.load())

function openNew() {
  editingId.value = null
  formKey.value += 1
}

function openEdit(id: string) {
  editingId.value = id
  formKey.value += 1
}

// The saved preset becomes the one being edited, so a second save replaces it rather than adding a copy.
function onSaved(preset: SlotPreset) {
  editingId.value = preset.id
}

function defaultText(preset: SlotPreset): string {
  const value = preset.defaultValue
  if (value === undefined) return label('無預設值', 'No default')
  const text = Array.isArray(value) ? value.join('、') : String(value)
  return label(`預設 ${text}`, `Default ${text}`)
}

function summary(preset: SlotPreset): string {
  if (!preset.options) return defaultText(preset)
  const count = preset.options.length
  const options = label(`${count} 個選項`, `${count} options`)
  return `${options} · ${defaultText(preset)}`
}

async function onDelete(preset: SlotPreset) {
  const ok = await confirm.ask({
    title: label('刪除欄位預設', 'Delete slot preset'),
    text: label(`刪除「${preset.name}」。已由它建立的欄位不會受影響。`, `Delete "${preset.name}". Slots made from it are not affected.`),
    confirmLabel: label('刪除', 'Delete'),
    danger: true,
  })
  if (!ok) return
  if (editingId.value === preset.id) openNew()
  await store.remove(preset.id)
}

async function onDuplicate(preset: SlotPreset) {
  await store.duplicate(preset.id)
}

function move(preset: SlotPreset, delta: number) {
  void store.move(preset.id, delta)
}

function canMove(index: number, delta: number): boolean {
  return index + delta >= 0 && index + delta < store.presets.length
}
</script>

<template>
  <div class="sp">
    <SettingsCard heading-id="slot-presets-list" :title="label('欄位預設', 'Slot presets')" :subtitle="label('預先填好的欄位。套用時複製一份，之後與預設各自獨立', 'Pre-filled slots. Applying copies the preset; the copy and the preset then stay independent')">
      <div class="sp__bar">
        <ViewBar :sort-options="sortOptions" :sort="sort" @update:sort="sort = $event" />
        <button type="button" class="nl-btn nl-btn--secondary" @click="openNew">{{ label('新增欄位預設', 'New slot preset') }}</button>
      </div>

      <p v-if="store.presets.length === 0" class="nl-help">{{ label('尚無欄位預設', 'No slot presets yet') }}</p>
      <ul v-else class="sp__list" :aria-label="label('欄位預設清單', 'Slot presets')">
        <li v-for="(preset, index) in rows" :key="preset.id" class="sp__row" :aria-current="preset.id === editingId ? 'true' : undefined">
          <div class="sp__main">
            <span class="sp__name">{{ preset.name }}</span>
            <span class="nl-tag sp__kind">{{ SLOT_KIND_LABELS[preset.kind] }}</span>
            <span class="sp__summary">{{ summary(preset) }}</span>
          </div>
          <div class="sp__actions">
            <template v-if="manual">
              <button
                type="button"
                class="nl-btn nl-btn--ghost nl-btn--xs sp__icon"
                :aria-label="label(`上移 ${preset.name}`, `Move up ${preset.name}`)"
                :disabled="!canMove(index, -1)"
                @click="move(preset, -1)"
              >
                <ChevronUp aria-hidden="true" />
              </button>
              <button
                type="button"
                class="nl-btn nl-btn--ghost nl-btn--xs sp__icon"
                :aria-label="label(`下移 ${preset.name}`, `Move down ${preset.name}`)"
                :disabled="!canMove(index, 1)"
                @click="move(preset, 1)"
              >
                <ChevronDown aria-hidden="true" />
              </button>
            </template>
            <button type="button" class="nl-btn nl-btn--secondary nl-btn--xs" @click="openEdit(preset.id)">{{ label('編輯', 'Edit') }}</button>
            <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" @click="onDuplicate(preset)">{{ label('複製', 'Copy') }}</button>
            <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" @click="onDelete(preset)">{{ label('刪除', 'Delete') }}</button>
          </div>
        </li>
      </ul>
    </SettingsCard>

    <SettingsCard heading-id="slot-presets-form" :title="formTitle">
      <SlotPresetForm :key="formKey" :preset="editing" @saved="onSaved" />
    </SettingsCard>
  </div>
</template>

<style scoped>
.sp {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.sp__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.sp__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.sp__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 8px 10px;
  border-radius: var(--radius-md);
  background: var(--surface-1);
}

.sp__row[aria-current='true'] {
  background: var(--accent-tint);
}

.sp__main {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 8px;
  min-width: 0;
}

.sp__name {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}

.sp__summary {
  font-size: 12px;
  color: var(--ink-muted);
}

.sp__actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
}

.sp__icon {
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
}
</style>
