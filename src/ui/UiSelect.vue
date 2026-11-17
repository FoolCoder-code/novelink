<script setup lang="ts">
defineOptions({ inheritAttrs: false })

withDefaults(defineProps<{ modelValue?: string; invalid?: boolean; disabled?: boolean }>(), {
  modelValue: '',
  invalid: false,
  disabled: false,
})

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
</script>

<template>
  <span class="ui-select">
    <select
      v-bind="$attrs"
      class="ui-select__field"
      :class="{ 'is-invalid': invalid }"
      :value="modelValue"
      :disabled="disabled"
      :aria-invalid="invalid ? 'true' : undefined"
      data-ui="select"
      @change="emit('update:modelValue', ($event.target as HTMLSelectElement).value)"
    >
      <slot />
    </select>
  </span>
</template>

<style scoped>
.ui-select {
  position: relative;
  display: block;
}

/* The arrow is drawn here so the native select keeps its keyboard and popup behaviour. */
.ui-select::after {
  content: '';
  position: absolute;
  top: 50%;
  right: var(--cat-space-4);
  width: 6px;
  height: 6px;
  border-right: 2px solid var(--cat-ink);
  border-bottom: 2px solid var(--cat-ink);
  transform: translateY(-70%) rotate(45deg);
  pointer-events: none;
}

.ui-select:has(:disabled)::after,
.ui-select:has([aria-disabled='true'])::after {
  border-color: var(--cat-sub);
}

.ui-select__field {
  box-sizing: border-box;
  width: 100%;
  min-height: var(--cat-control-h);
  padding: 0 var(--cat-space-6) 0 var(--cat-space-3);
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  color: var(--cat-ink);
  font: 400 var(--cat-text-md) / 1 var(--cat-font-sans);
  appearance: none;
  cursor: pointer;
}

.ui-select__field option {
  background: var(--cat-panel);
  color: var(--cat-ink);
}

.ui-select__field:hover,
.ui-select__field.is-hover {
  background: var(--cat-bg);
}

.ui-select__field:focus-visible,
.ui-select__field.is-focus {
  outline: 2px solid var(--cat-focus);
  outline-offset: 2px;
}

.ui-select__field.is-invalid {
  border-color: var(--cat-danger);
}

.ui-select__field[aria-disabled='true'],
.ui-select__field:disabled {
  border-color: var(--cat-line);
  background: transparent;
  color: var(--cat-sub);
  cursor: not-allowed;
}
</style>
