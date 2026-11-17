<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import type { SelectOptions, Value } from '@/db/slots'
import type { FieldProps } from '../types'
import UiSelect from '@/ui/UiSelect.vue'

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()
const bilingual = useLabel()

const choices = computed(() => (props.options as SelectOptions).choices)
const selected = computed(() => (typeof props.modelValue === 'string' ? props.modelValue : ''))
const orphan = computed(
  () => selected.value !== '' && !choices.value.some((choice) => choice.id === selected.value),
)

function onChange(event: Event) {
  const el = event.target as HTMLSelectElement
  if (props.disabled) {
    el.value = selected.value
    return
  }
  emit('update:modelValue', el.value === '' ? null : el.value)
}
</script>

<template>
  <UiSelect
    :id="inputId"
    :aria-label="ariaLabel"
    :model-value="selected"
    :aria-disabled="disabled ? 'true' : undefined"
    :invalid="invalid"
    @change="onChange"
  >
    <option value="">—</option>
    <option v-for="choice in choices" :key="choice.id" :value="choice.id">{{ choice.label }}</option>
    <option v-if="orphan" :value="selected" disabled>{{ bilingual('（已刪除的選項）', '(Deleted option)') }}</option>
  </UiSelect>
</template>
