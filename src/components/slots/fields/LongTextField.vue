<script setup lang="ts">
import { computed } from 'vue'
import MentionChips from '@/components/MentionChips.vue'
import MentionTextarea from '@/components/MentionTextarea.vue'
import type { Value } from '@/db/slots'
import type { FieldProps } from '../types'

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()

const text = computed(() => (typeof props.modelValue === 'string' ? props.modelValue : ''))
</script>

<template>
  <div>
    <MentionTextarea
      :model-value="text"
      :input-id="inputId"
      :aria-label="ariaLabel"
      :disabled="disabled"
      :invalid="invalid"
      :lookup="lookup"
      @update:model-value="emit('update:modelValue', $event)"
    />
    <MentionChips v-if="disabled" :text="text" />
  </div>
</template>
