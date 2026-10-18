<script setup lang="ts">
import { computed, useId } from 'vue'
import type { RelationOptions } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import SegControl from './SegControl.vue'

const props = withDefaults(
  defineProps<{
    options: RelationOptions
    typeChoices?: { id: string; name: string }[]
    disabled?: boolean
    /** Settings a system field fixes. */
    lockedFields?: (keyof RelationOptions)[]
  }>(),
  { typeChoices: () => [], disabled: false, lockedFields: () => [] },
)

const emit = defineEmits<{ 'update:options': [options: RelationOptions] }>()

const selectId = `${useId()}-target`

const missing = computed(
  () =>
    props.options.targetTypeId != null &&
    !props.typeChoices.some((type) => type.id === props.options.targetTypeId),
)

const label = useLabel()

const lockedTarget = computed(() => props.lockedFields.includes('targetTypeId'))
const lockedMode = computed(() => props.lockedFields.includes('multiple'))

const modeItems = computed(() => [
  { value: 'single', label: label('單選', 'Single') },
  { value: 'multiple', label: label('多選', 'Multiple') },
])

function setTarget(value: string) {
  if (props.disabled || lockedTarget.value) return
  emit('update:options', { ...props.options, targetTypeId: value === '' ? null : value })
}

function setMode(mode: string) {
  if (props.disabled || lockedMode.value) return
  emit('update:options', { ...props.options, multiple: mode === 'multiple' })
}
</script>

<template>
  <div class="relation">
    <div class="nl-field">
      <label class="nl-label" :for="selectId">{{ label('目標類型', 'Target type') }}</label>
      <select
        :id="selectId"
        class="nl-input"
        :value="options.targetTypeId ?? ''"
        :disabled="disabled || lockedTarget"
        @change="setTarget(($event.target as HTMLSelectElement).value)"
      >
        <option value="">{{ label('—（請選擇）', '— (select)') }}</option>
        <option v-for="type in typeChoices" :key="type.id" :value="type.id">{{ type.name }}</option>
        <option v-if="missing" :value="options.targetTypeId ?? ''" disabled>{{ label('（找不到的類型）', '(type not found)') }}</option>
      </select>
    </div>
    <SegControl
      :label="label('數量', 'Count')"
      :items="modeItems"
      :model-value="options.multiple ? 'multiple' : 'single'"
      :disabled="disabled || lockedMode"
      @update:model-value="setMode"
    />
    <p v-if="lockedFields.length" class="nl-help">{{ label('系統欄位已固定此設定', 'This setting is fixed for a system field') }}</p>
  </div>
</template>

<style scoped>
.relation {
  display: grid;
  gap: 12px;
  justify-items: start;
}

.relation .nl-field {
  width: 100%;
}
</style>
