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
  }>(),
  { typeChoices: () => [], disabled: false },
)

const emit = defineEmits<{ 'update:options': [options: RelationOptions] }>()

const selectId = `${useId()}-target`

const missing = computed(
  () =>
    props.options.targetTypeId != null &&
    !props.typeChoices.some((type) => type.id === props.options.targetTypeId),
)

const label = useLabel()

const modeItems = computed(() => [
  { value: 'single', label: label('單選', 'Single') },
  { value: 'multiple', label: label('多選', 'Multiple') },
])

function setTarget(value: string) {
  if (props.disabled) return
  emit('update:options', { ...props.options, targetTypeId: value === '' ? null : value })
}

function setMode(mode: string) {
  if (props.disabled) return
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
        :disabled="disabled"
        @change="setTarget(($event.target as HTMLSelectElement).value)"
      >
        <!-- No target type takes an entry of any type. -->
        <option value="">{{ label('任意類型', 'Any type') }}</option>
        <option v-for="type in typeChoices" :key="type.id" :value="type.id">{{ type.name }}</option>
        <option v-if="missing" :value="options.targetTypeId ?? ''" disabled>{{ label('（找不到的類型）', '(type not found)') }}</option>
      </select>
    </div>
    <SegControl
      :label="label('數量', 'Count')"
      :items="modeItems"
      :model-value="options.multiple ? 'multiple' : 'single'"
      :disabled="disabled"
      @update:model-value="setMode"
    />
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
