<script setup lang="ts">
import { nextTick, ref } from 'vue'

export interface SegItem {
  value: string
  label: string
}

const props = defineProps<{
  label: string
  items: SegItem[]
  modelValue: string
  disabled?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const itemEls = ref<(HTMLButtonElement | undefined)[]>([])

const tabStop = () => {
  const index = props.items.findIndex((item) => item.value === props.modelValue)
  return index === -1 ? 0 : index
}

function select(index: number) {
  if (props.disabled) return
  const item = props.items[index]
  if (!item) return
  emit('update:modelValue', item.value)
  void nextTick(() => itemEls.value[index]?.focus())
}

function onKey(event: KeyboardEvent, index: number) {
  const count = props.items.length
  const keys: Record<string, number> = {
    ArrowRight: (index + 1) % count,
    ArrowDown: (index + 1) % count,
    ArrowLeft: (index - 1 + count) % count,
    ArrowUp: (index - 1 + count) % count,
    Home: 0,
    End: count - 1,
  }
  const next = keys[event.key]
  if (next === undefined) return
  event.preventDefault()
  select(next)
}
</script>

<template>
  <div class="nl-seg" role="radiogroup" :aria-label="label" :aria-disabled="disabled || undefined">
    <button
      v-for="(item, i) in items"
      :key="item.value"
      :ref="(el) => (itemEls[i] = el as HTMLButtonElement | undefined)"
      type="button"
      class="nl-seg__item"
      role="radio"
      :aria-checked="item.value === modelValue"
      :tabindex="i === tabStop() ? 0 : -1"
      :disabled="disabled"
      @click="select(i)"
      @keydown="onKey($event, i)"
    >
      {{ item.label }}
    </button>
  </div>
</template>
