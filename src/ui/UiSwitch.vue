<script setup lang="ts">
defineOptions({ inheritAttrs: false })

withDefaults(defineProps<{ modelValue?: boolean; disabled?: boolean }>(), { modelValue: false, disabled: false })

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
</script>

<template>
  <input
    v-bind="$attrs"
    class="ui-switch"
    type="checkbox"
    role="switch"
    :checked="modelValue"
    :disabled="disabled"
    data-ui="switch"
    @change="emit('update:modelValue', ($event.target as HTMLInputElement).checked)"
  />
</template>

<style scoped>
.ui-switch {
  position: relative;
  box-sizing: border-box;
  flex: none;
  width: 40px;
  height: 24px;
  margin: 0;
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  appearance: none;
  cursor: pointer;
}

/* The thumb is a square that sits left when off and right when on. */
.ui-switch::before {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 16px;
  height: 16px;
  background: var(--cat-ink);
}

.ui-switch:checked {
  background: var(--cat-ink);
}

.ui-switch:checked::before {
  left: 19px;
  background: var(--cat-bg);
}

.ui-switch:hover:not(:checked),
.ui-switch.is-hover:not(:checked) {
  background: var(--cat-bg);
}

.ui-switch:focus-visible,
.ui-switch.is-focus {
  outline: 2px solid var(--cat-focus);
  outline-offset: 2px;
}

.ui-switch:disabled {
  border-color: var(--cat-line);
  background: transparent;
  cursor: not-allowed;
}

.ui-switch:disabled::before {
  background: var(--cat-line);
}

.ui-switch:disabled:checked {
  background: var(--cat-line);
}

.ui-switch:disabled:checked::before {
  background: var(--cat-bg);
}
</style>
