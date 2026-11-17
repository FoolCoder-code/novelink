<script setup lang="ts">
import { nextTick, ref } from 'vue'

export interface ChoiceOption {
  value: string
  label: string
  desc?: string
  /** The id of the element inside a custom body that names the option. */
  nameId?: string
}

const props = defineProps<{ options: ChoiceOption[]; modelValue: string; label?: string; labelledby?: string; describedby?: string; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const root = ref<HTMLElement | null>(null)
const cards = props.options.some((option) => option.desc || option.nameId)

/** Arrow keys move the choice and wrap at the ends, as a radio group does. */
function onKeydown(event: KeyboardEvent, from: number) {
  if (props.disabled) return
  const step = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0
  if (!step) return
  event.preventDefault()
  const values = props.options.map((option) => option.value)
  emit('update:modelValue', values[(from + step + values.length) % values.length])
  void nextTick(() => root.value?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus())
}
</script>

<template>
  <div ref="root" class="ui-choice" role="radiogroup" :aria-label="label" :aria-labelledby="labelledby" :aria-describedby="describedby" :aria-disabled="disabled ? 'true' : undefined" data-ui="choice" data-ui-flow>
    <button
      v-for="(option, index) in options"
      :key="option.value"
      class="ui-choice__option"
      type="button"
      role="radio"
      :aria-checked="modelValue === option.value ? 'true' : 'false'"
      :aria-label="option.desc ? `${option.label} ${option.desc}` : undefined"
      :aria-labelledby="option.nameId"
      :tabindex="modelValue === option.value ? 0 : -1"
      :disabled="disabled"
      :data-ui-size="cards ? 'card' : undefined"
      :data-wraps="$slots.option ? '' : undefined"
      :data-ui-flow="$slots.option ? '' : undefined"
      data-ui="choice-option"
      @click="emit('update:modelValue', option.value)"
      @keydown="onKeydown($event, index)"
    >
      <slot name="option" :option="option" :checked="modelValue === option.value">
        <span class="ui-choice__name" data-ui="choice-name">{{ option.label }}</span>
        <span v-if="option.desc" class="ui-choice__desc" data-ui="choice-desc">{{ option.desc }}</span>
      </slot>
    </button>
  </div>
</template>

<style scoped>
.ui-choice { display: flex; flex-wrap: wrap; gap: var(--cat-space-2); }

.ui-choice__option {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--cat-space-1);
  box-sizing: border-box;
  min-width: 0;
  min-height: var(--cat-control-h);
  padding: var(--cat-space-2) var(--cat-space-3);
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  color: var(--cat-ink);
  font: 500 var(--cat-text-md) / 1.3 var(--cat-font-sans);
  text-align: start;
  cursor: pointer;
}

.ui-choice__option:not([data-ui-size='card']) { flex: 1 1 auto; white-space: nowrap; }
.ui-choice__option:hover { background: var(--cat-line-soft); }
.ui-choice__option[aria-checked='true'] { background: var(--cat-sel); color: var(--cat-sel-ink); box-shadow: inset 0 -2px 0 var(--cat-sel-ink); }
.ui-choice__option:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 2px; }
.ui-choice__option:disabled { border-color: var(--cat-line); color: var(--cat-sub); cursor: not-allowed; }
.ui-choice__option:disabled[aria-checked='true'] { background: var(--cat-line-soft); color: var(--cat-sub); box-shadow: none; }
.ui-choice__desc { font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); opacity: 0.8; overflow-wrap: anywhere; }
</style>
