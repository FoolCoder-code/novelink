<script setup lang="ts">
import { computed, ref } from 'vue'
import { useLabel } from '@/i18n/label'
import type { Value } from '@/db/slots'
import type { FieldProps } from '../types'
import UiFieldBox from '@/ui/UiFieldBox.vue'
import UiTag from '@/ui/UiTag.vue'

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()
const bilingual = useLabel()

const draft = ref('')

const tags = computed(() =>
  (Array.isArray(props.modelValue) ? (props.modelValue as unknown[]) : []).filter(
    (item): item is string => typeof item === 'string',
  ),
)

function normalize(raw: string): string {
  return raw.trim().replace(/^#/, '').trim()
}

function addTags(raws: string[]) {
  const next = [...tags.value]
  for (const raw of raws) {
    const tag = normalize(raw)
    if (tag !== '' && !next.includes(tag)) next.push(tag)
  }
  if (next.length !== tags.value.length) emit('update:modelValue', next)
}

function removeTag(tag: string) {
  emit('update:modelValue', tags.value.filter((item) => item !== tag))
}

function onInput(event: Event) {
  if (props.disabled) return
  const input = event.target as HTMLInputElement
  const parts = input.value.split(/[,，]/)
  const last = parts.pop() ?? ''
  if (parts.length > 0) addTags(parts)
  draft.value = last
  input.value = last
}

function onKeydown(event: KeyboardEvent) {
  if (props.disabled || event.isComposing || event.keyCode === 229) return
  const input = event.target as HTMLInputElement
  if (event.key === 'Enter') {
    event.preventDefault()
    addTags([draft.value])
    draft.value = ''
    input.value = ''
  } else if (event.key === 'Backspace' && draft.value === '' && tags.value.length > 0) {
    removeTag(tags.value[tags.value.length - 1])
  }
}
</script>

<template>
  <UiFieldBox class="nl-tags" :invalid="invalid" :disabled="disabled">
    <UiTag
      v-for="tag in tags"
      :key="tag"
      wrap
      :remove-label="disabled ? undefined : `${bilingual('移除', 'Remove')} #${tag}`"
      @remove="removeTag(tag)"
    >#{{ tag }}</UiTag>
    <input
      :id="inputId"
      class="nl-tags__input"
      :aria-label="ariaLabel"
      type="text"
      :placeholder="bilingual('+ 標籤', '+ Tag')"
      :value="draft"
      :readonly="disabled"
      :aria-invalid="invalid ? 'true' : undefined"
      @input="onInput"
      @keydown="onKeydown"
    />
  </UiFieldBox>
</template>

<style scoped>
.nl-tags__input {
  flex: 1 1 96px;
  min-width: 0;
  max-width: 100%;
  height: 24px;
  padding: 0 var(--cat-space-1);
  border: 0;
  background: transparent;
  color: inherit;
  font: 400 var(--cat-text-md) / 1 var(--cat-font-sans);
}
.nl-tags__input::placeholder { color: var(--cat-sub); }
.nl-tags__input:focus-visible { outline: none; }
</style>
