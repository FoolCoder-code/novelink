<script setup lang="ts">
import { computed } from 'vue'
import type { Value } from '@/db/slots'
import type { FieldProps } from '../types'
import UiInput from '@/ui/UiInput.vue'

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()

const text = computed(() => (typeof props.modelValue === 'string' ? props.modelValue : ''))

function onInput(event: Event) {
  emit('update:modelValue', (event.target as HTMLInputElement).value)
}
</script>

<template>
  <UiInput
    :id="inputId"
    :aria-label="ariaLabel"
    type="text"
    :model-value="text"
    :readonly="disabled"
    :aria-disabled="disabled ? 'true' : undefined"
    :invalid="invalid"
    @input="onInput"
  />
</template>
