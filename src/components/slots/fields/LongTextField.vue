<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import type { Value } from '@/db/slots'
import type { FieldProps } from '../types'

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()

const area = ref<HTMLTextAreaElement | null>(null)

/** Fits the height to the content. CSS max-height caps it, then the textarea scrolls. */
function grow() {
  const el = area.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

function onInput(event: Event) {
  emit('update:modelValue', (event.target as HTMLTextAreaElement).value)
  grow()
}

onMounted(grow)
watch(
  () => props.modelValue,
  () => nextTick(grow),
)
</script>

<template>
  <textarea
    :id="inputId"
    :aria-label="ariaLabel"
    ref="area"
    class="nl-input nl-textarea"
    rows="3"
    :value="typeof modelValue === 'string' ? modelValue : ''"
    :readonly="disabled"
    :aria-disabled="disabled ? 'true' : undefined"
    :aria-invalid="invalid ? 'true' : undefined"
    @input="onInput"
  />
</template>

<style scoped>
.nl-input.nl-textarea {
  height: auto;
  min-height: 4.75rem;
  max-height: 20rem;
  padding: 6px 10px;
  line-height: 1.5;
  resize: none;
  overflow-y: auto;
}
.nl-input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.nl-input[aria-invalid='true'] { border-color: var(--danger); }
.nl-input[readonly] { background: var(--surface-0); color: var(--ink-disabled); box-shadow: none; }
</style>
