<script setup lang="ts">
defineOptions({ inheritAttrs: false })

withDefaults(defineProps<{ modelValue?: number; min?: number; max?: number; step?: number; disabled?: boolean }>(), {
  modelValue: 0,
  min: 0,
  max: 100,
  step: 1,
  disabled: false,
})

const emit = defineEmits<{ 'update:modelValue': [value: number] }>()
</script>

<template>
  <input
    v-bind="$attrs"
    class="ui-slider"
    type="range"
    :min="min"
    :max="max"
    :step="step"
    :value="modelValue"
    :disabled="disabled"
    data-ui="slider"
    @input="emit('update:modelValue', Number(($event.target as HTMLInputElement).value))"
  />
</template>

<style scoped>
.ui-slider {
  box-sizing: border-box;
  width: 100%;
  min-height: var(--cat-control-h);
  margin: 0;
  padding: 0;
  background: transparent;
  appearance: none;
  cursor: pointer;
}

.ui-slider::-webkit-slider-runnable-track {
  height: 2px;
  background: var(--cat-ink);
}

.ui-slider::-webkit-slider-thumb {
  width: 14px;
  height: 14px;
  margin-top: -6px;
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  appearance: none;
}

.ui-slider:hover::-webkit-slider-thumb,
.ui-slider.is-hover::-webkit-slider-thumb {
  background: var(--cat-line-soft);
}

.ui-slider:focus-visible,
.ui-slider.is-focus {
  outline: 2px solid var(--cat-focus);
  outline-offset: 2px;
}

.ui-slider:disabled {
  cursor: not-allowed;
}

.ui-slider:disabled::-webkit-slider-runnable-track {
  background: var(--cat-line);
}

.ui-slider:disabled::-webkit-slider-thumb {
  border-color: var(--cat-line);
  background: transparent;
}
</style>
