<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import type { SelectOptions, Value } from '@/db/slots'
import type { FieldProps } from '../types'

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
  <select
    :id="inputId"
    :aria-label="ariaLabel"
    class="nl-input nl-select"
    :value="selected"
    :aria-disabled="disabled ? 'true' : undefined"
    :aria-invalid="invalid ? 'true' : undefined"
    @change="onChange"
  >
    <option value="">—</option>
    <option v-for="choice in choices" :key="choice.id" :value="choice.id">{{ choice.label }}</option>
    <option v-if="orphan" :value="selected" disabled>{{ bilingual('（已刪除的選項）', '(Deleted option)') }}</option>
  </select>
</template>

<style scoped>
.nl-select { width: 100%; }
.nl-input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.nl-input[aria-invalid='true'] { border-color: var(--danger); }
.nl-select[aria-disabled='true'] { background: var(--surface-0); color: var(--ink-disabled); box-shadow: none; }
</style>
