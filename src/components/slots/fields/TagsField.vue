<script setup lang="ts">
import { computed, ref } from 'vue'
import { X } from 'lucide-vue-next'
import { useLabel } from '@/i18n/label'
import type { Value } from '@/db/slots'
import type { FieldProps } from '../types'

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
  <div
    class="nl-slot__box nl-tags"
    :class="{ 'nl-tags--disabled': disabled, 'nl-tags--invalid': invalid }"
  >
    <span v-for="tag in tags" :key="tag" class="nl-pill">
      <span>#{{ tag }}</span>
      <button
        v-if="!disabled"
        type="button"
        class="nl-pill__x"
        :aria-label="`${bilingual('移除', 'Remove')} #${tag}`"
        @click="removeTag(tag)"
      >
        <X aria-hidden="true" />
      </button>
    </span>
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
  </div>
</template>

<style scoped>
.nl-tags {
  min-width: 0;
  max-width: 100%;
}
.nl-tags .nl-pill {
  max-width: 100%;
  height: auto;
  min-height: 24px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.nl-tags--disabled {
  background: var(--surface-0);
  box-shadow: none;
}
.nl-tags--invalid {
  border-color: var(--danger);
}
.nl-tags__input {
  flex: 1 1 96px;
  min-width: 0;
  max-width: 100%;
  height: 24px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 13px;
}
.nl-tags__input::placeholder {
  color: var(--ink-muted);
}
.nl-tags__input:focus-visible,
.nl-pill__x:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.nl-tags__input:read-only {
  color: var(--ink-disabled);
}
</style>
