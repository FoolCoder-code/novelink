<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import type { SlotKind } from '@/api/world'
import { defaultOptions, SLOT_KIND_LABELS, USER_SLOT_KINDS } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import InfoTip from '@/ui/UiInfoTip.vue'
import SlotOptionsEditor from '@/components/db/slots-designer/SlotOptionsEditor.vue'
import { isTimelineRow, lockedRelationFields, type DraftPatch, type DraftRow } from './useSlotsDraft'
import UiButton from '@/ui/UiButton.vue'
import UiField from '@/ui/UiField.vue'
import UiInput from '@/ui/UiInput.vue'
import UiSelect from '@/ui/UiSelect.vue'
import UiSwitch from '@/ui/UiSwitch.vue'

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

function onKind(event: Event) {
  const kind = (event.target as HTMLSelectElement).value as SlotKind
  if (kind === props.row?.kind) return
  emit('update', { kind, options: defaultOptions(kind) })
}
</script>

<template>
  <aside
    class="cat-root si"
    :class="{ 'nl-locked': timeLocked }"
    :aria-label="label('欄位屬性', 'Inspector')"
    :aria-disabled="timeLocked ? 'true' : undefined"
    :inert="timeLocked || undefined"
  >
    <p v-if="!row" class="si__help si__hint">{{ label('選擇左側欄位以編輯', 'Select a field on the left to edit') }}</p>

    <template v-else>
      <h2 class="si__title">
        <span>{{ row.name }}</span>
        <span class="si__kind">{{ SLOT_KIND_LABELS[row.kind] }}</span>
      </h2>

      <div v-if="canOverride && row.origin === 'group' && !timeLocked">
        <UiButton @click="emit('override')">{{ label('覆寫', 'Override') }}</UiButton>
      </div>
      <div v-else-if="canOverride && row.origin === 'overridden'" class="si__revert">
        <p class="si__help">{{ label('覆寫會取代整個欄位定義(種類除外)', 'Overriding replaces the whole slot definition (except its kind)') }}</p>
        <div>
          <UiButton variant="ghost" @click="emit('revert')">{{ label('還原為群組', 'Revert to group') }}</UiButton>
        </div>
      </div>

      <UiField :label="label('名稱', 'Name')" :for="nameId" :invalid="!!error">
        <UiInput :id="nameId" type="text" required :model-value="row.name" :disabled="locked" :invalid="!!error" @input="onName" />
      </UiField>

      <div class="si__kindfield">
        <div class="si__label">
          <InfoTip v-if="kindLocked" :text="label('類型建立後無法更改', 'Kind cannot change')" />
          <label class="si__labeltext" :for="kindId">{{ label('類型', 'Type') }}</label>
        </div>
        <UiSelect :id="kindId" :model-value="row.kind" :disabled="locked || kindLocked" @change="onKind">
          <option v-for="kind in kinds" :key="kind" :value="kind">{{ SLOT_KIND_LABELS[kind] }}</option>
        </UiSelect>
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
        <div class="si__switchrow">
          <UiSwitch
            :id="requiredId"
            :model-value="!!row.required"
            :aria-labelledby="`${requiredId}-label`"
            :disabled="locked"
            @update:model-value="emit('update', { required: !row.required })"
          />
          <span :id="`${requiredId}-label`">{{ label('必填', 'Required') }}</span>
        </div>
        <div class="si__switchrow">
          <UiSwitch
            :id="listId"
            :model-value="!!row.showInList"
            :aria-labelledby="`${listId}-label`"
            :disabled="locked"
            @update:model-value="emit('update', { showInList: !row.showInList })"
          />
          <span :id="`${listId}-label`">{{ label('顯示於條目列表', 'Show in list') }}</span>
        </div>
      </div>

      <div v-if="row.origin !== 'overridden'" class="si__delete">
        <template v-if="row.system">
          <UiButton class="si__danger" disabled :aria-describedby="deleteReasonId">{{ label('刪除欄位', 'Delete field') }}</UiButton>
          <p :id="deleteReasonId" class="si__help">{{ label('系統欄位不可刪除', 'System fields cannot be deleted') }}</p>
        </template>
        <UiButton v-else-if="!confirming" class="si__danger" :disabled="locked" @click="confirming = true">
          {{ label('刪除欄位', 'Delete field') }}
        </UiButton>
        <template v-else>
          <p class="si__help">{{ label('確定刪除？會一併刪除所有條目在此欄位的值。', 'Delete? This also removes all entry values in this field.') }}</p>
          <div class="si__row">
            <UiButton class="si__danger" @click="emit('delete')">{{ label('確定', 'Confirm') }}</UiButton>
            <UiButton variant="ghost" @click="confirming = false">{{ label('取消', 'Cancel') }}</UiButton>
          </div>
        </template>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.si { display: grid; align-content: start; gap: var(--cat-space-3); min-height: 0; }
.si__help { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.si__revert { display: grid; gap: var(--cat-space-2); }
.si__title { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--cat-space-2); margin: 0; font: 700 var(--cat-text-md) / 1.3 var(--cat-font-sans); }
.si__kind { color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); letter-spacing: 0.04em; }
.si__kindfield { display: flex; flex-direction: column; gap: var(--cat-space-1); }
.si__label { display: flex; align-items: center; gap: var(--cat-space-1); }
.si__labeltext { color: var(--cat-sub); font: 500 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.si__switches { display: grid; gap: var(--cat-space-2); }
.si__switchrow { display: flex; align-items: center; gap: var(--cat-space-2); }
.si__delete { display: grid; gap: var(--cat-space-2); justify-items: start; }
.si__row { display: flex; gap: var(--cat-space-2); }
.si__danger { color: var(--cat-danger); }
</style>
