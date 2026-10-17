<script setup lang="ts">
import { computed } from 'vue'
import type { Value } from '@/db/slots'
import type { FieldProps } from '../types'

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()

const text = computed(() => (typeof props.modelValue === 'string' ? props.modelValue : ''))

function onInput(event: Event) {
  emit('update:modelValue', (event.target as HTMLInputElement).value)
}
</script>

<template>
  <input
    :id="inputId"
    :aria-label="ariaLabel"
    type="text"
    class="nl-input"
    :value="text"
    :readonly="disabled"
    :aria-disabled="disabled ? 'true' : undefined"
    :aria-invalid="invalid ? 'true' : undefined"
    @input="onInput"
  />
</template>

<style scoped>
.nl-input { width: 100%; }
.nl-input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.nl-input[aria-invalid='true'] { border-color: var(--danger); }
.nl-input[readonly] { background: var(--surface-0); color: var(--ink-disabled); box-shadow: none; }
</style>
