<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import type { SlotKind } from '@/api/world'
import { autoWidth, defaultOptions, GRID_EIGHTHS, SLOT_KIND_LABELS, USER_SLOT_KINDS } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import InfoTip from '@/components/InfoTip.vue'
import SlotOptionsEditor from '@/components/db/slots-designer/SlotOptionsEditor.vue'
import { isTimelineRow, lockedRelationFields, type DraftPatch, type DraftRow } from './useSlotsDraft'

const props = defineProps<{
  row: DraftRow | null
  error?: string
  typeChoices: { id: string; name: string }[]
  disabled?: boolean
  /** Project window on a group type: shows the override and revert actions. */
  canOverride?: boolean
}>()

const emit = defineEmits<{
  update: [patch: DraftPatch]
  delete: []
  override: []
  revert: []
}>()

const label = useLabel()
const toast = useToastStore()

const uid = useId()
const nameId = `${uid}-name`
const kindId = `${uid}-kind`
const deleteReasonId = `${uid}-delete-reason`
const requiredId = `${uid}-required`
const listId = `${uid}-list`
const widthId = `${uid}-width`
const widthChoices = computed(() => Array.from({ length: GRID_EIGHTHS }, (_, i) => i + 1))

/** The designer's kinds, plus the slot's own kind when it is a system kind such as DATE_RANGE. */
const kinds = computed<SlotKind[]>(() => {
  const kind = props.row?.kind
  return kind && !USER_SLOT_KINDS.includes(kind) ? [...USER_SLOT_KINDS, kind] : USER_SLOT_KINDS
})
const confirming = ref(false)

const timeLocked = computed(() => props.row !== null && isTimelineRow(props.row))
const locked = computed(() => props.disabled || timeLocked.value)
const kindLocked = computed(() => props.row?.id != null || props.row?.system === true)
const relationLocks = computed(() => lockedRelationFields(props.row?.systemKey ?? null))

watch(
  () => props.row?.key,
  () => {
    confirming.value = false
  },
)

// Sent once per change, so a name that stays invalid does not repeat the toast.
watch(
  () => [props.row?.key, props.error] as const,
  ([, message]) => {
    if (message) toast.push(message, 'error')
  },
)

function onName(event: Event) {
  emit('update', { name: (event.target as HTMLInputElement).value })
}

function onWidth(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  emit('update', { width: value === 'auto' ? null : Number(value) })
}

function onKind(event: Event) {
  const kind = (event.target as HTMLSelectElement).value as SlotKind
  if (kind === props.row?.kind) return
  emit('update', { kind, options: defaultOptions(kind) })
}
</script>

<template>
  <aside
    class="si"
    :class="{ 'nl-locked': timeLocked }"
    :aria-label="label('欄位屬性', 'Inspector')"
    :aria-disabled="timeLocked ? 'true' : undefined"
    :inert="timeLocked || undefined"
  >
    <p v-if="!row" class="nl-help si__hint">{{ label('選擇左側欄位以編輯', 'Select a field on the left to edit') }}</p>

    <template v-else>
      <h2 class="si__title">
        <span>{{ row.name }}</span>
        <span class="si__kind">{{ SLOT_KIND_LABELS[row.kind] }}</span>
      </h2>

      <div v-if="canOverride && row.origin === 'group' && !timeLocked">
        <button type="button" class="nl-btn nl-btn--secondary" @click="emit('override')">{{ label('覆寫', 'Override') }}</button>
      </div>
      <div v-else-if="canOverride && row.origin === 'overridden'" class="si__revert">
        <p class="nl-help">{{ label('覆寫會取代整個欄位定義(種類除外)', 'Overriding replaces the whole slot definition (except its kind)') }}</p>
        <div>
          <button type="button" class="nl-btn nl-btn--ghost" @click="emit('revert')">{{ label('還原為群組', 'Revert to group') }}</button>
        </div>
      </div>

      <div class="nl-field si__field" :class="{ 'nl-field--error': error }">
        <label class="nl-label" :for="nameId">{{ label('名稱', 'Name') }}</label>
        <input
          :id="nameId"
          class="nl-input"
          type="text"
          required
          :value="row.name"
          :disabled="locked"
          :aria-invalid="error ? 'true' : undefined"
          @input="onName"
        />
      </div>

      <div class="nl-field si__field">
        <div class="si__label">
          <InfoTip v-if="kindLocked" :text="label('類型建立後無法更改', 'Kind cannot change')" />
          <label class="nl-label" :for="kindId">{{ label('類型', 'Type') }}</label>
        </div>
        <select
          :id="kindId"
          class="nl-input"
          :value="row.kind"
          :disabled="locked || kindLocked"
          @change="onKind"
        >
          <option v-for="kind in kinds" :key="kind" :value="kind">{{ SLOT_KIND_LABELS[kind] }}</option>
        </select>
      </div>

      <div class="nl-field si__field">
        <label class="nl-label" :for="widthId">{{ label('寬度', 'Width') }}</label>
        <select :id="widthId" class="nl-input" :value="row.width === null ? 'auto' : String(row.width)" :disabled="locked" @change="onWidth">
          <option value="auto">{{ label(`自動（${autoWidth(row.kind)}/8）`, `Auto (${autoWidth(row.kind)}/8)`) }}</option>
          <option v-for="n in widthChoices" :key="n" :value="String(n)">{{ n }}/8</option>
        </select>
      </div>

      <SlotOptionsEditor
        :kind="row.kind"
        :options="row.options"
        :type-choices="typeChoices"
        :disabled="locked"
        :locked-fields="relationLocks"
        @update:options="(options) => emit('update', { options })"
      />

      <div class="si__switches">
        <div class="nl-switch">
          <button
            :id="requiredId"
            type="button"
            role="switch"
            class="nl-switch__track si__switch"
            :aria-checked="row.required ? 'true' : 'false'"
            :aria-labelledby="`${requiredId}-label`"
            :disabled="locked"
            @click="emit('update', { required: !row.required })"
          />
          <span :id="`${requiredId}-label`">{{ label('必填', 'Required') }}</span>
        </div>
        <div class="nl-switch">
          <button
            :id="listId"
            type="button"
            role="switch"
            class="nl-switch__track si__switch"
            :aria-checked="row.showInList ? 'true' : 'false'"
            :aria-labelledby="`${listId}-label`"
            :disabled="locked"
            @click="emit('update', { showInList: !row.showInList })"
          />
          <span :id="`${listId}-label`">{{ label('顯示於條目列表', 'Show in list') }}</span>
        </div>
      </div>

      <div v-if="row.origin !== 'overridden'" class="si__delete">
        <template v-if="row.system">
          <button type="button" class="nl-btn nl-btn--secondary si__danger" disabled :aria-describedby="deleteReasonId">
            {{ label('刪除欄位', 'Delete field') }}
          </button>
          <p :id="deleteReasonId" class="nl-help">{{ label('系統欄位不可刪除', 'System fields cannot be deleted') }}</p>
        </template>
        <button
          v-else-if="!confirming"
          type="button"
          class="nl-btn nl-btn--secondary si__danger"
          :disabled="locked"
          @click="confirming = true"
        >
          {{ label('刪除欄位', 'Delete field') }}
        </button>
        <template v-else>
          <p class="nl-help">{{ label('確定刪除？會一併刪除所有條目在此欄位的值。', 'Delete? This also removes all entry values in this field.') }}</p>
          <div class="nl-row">
            <button type="button" class="nl-btn nl-btn--secondary si__danger" @click="emit('delete')">{{ label('確定', 'Confirm') }}</button>
            <button type="button" class="nl-btn nl-btn--ghost" @click="confirming = false">{{ label('取消', 'Cancel') }}</button>
          </div>
        </template>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.si {
  display: grid;
  align-content: start;
  gap: 14px;
  min-height: 0;
}
.si__hint {
  margin: 0;
}
.si__revert {
  display: grid;
  gap: var(--space-2);
  justify-items: start;
}
.si__revert p {
  margin: 0;
}
.si__title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 22px;
}
.si__kind {
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 400;
  line-height: 16px;
  letter-spacing: 0.04em;
}
.si__field {
  width: 100%;
}
.si__label {
  display: flex;
  align-items: center;
  gap: 4px;
}
.si__switches {
  display: grid;
  gap: var(--space-2);
}
.si__switch:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.si__delete {
  display: grid;
  gap: var(--space-2);
  justify-items: start;
  margin-top: var(--space-4);
}
.si__delete p {
  margin: 0;
}
.si__danger {
  color: var(--danger);
  border-color: var(--danger);
}
</style>
