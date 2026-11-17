<script setup lang="ts">
defineOptions({ inheritAttrs: false })

withDefaults(
  defineProps<{
    modelValue?: string
    type?: 'text' | 'search' | 'email' | 'password' | 'number'
    invalid?: boolean
    disabled?: boolean
  }>(),
  { modelValue: '', type: 'text', invalid: false, disabled: false },
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
</script>

<template>
  <input
    v-bind="$attrs"
    class="ui-input"
    :class="{ 'is-invalid': invalid }"
    :type="type"
    :value="modelValue"
    :disabled="disabled"
    :aria-invalid="invalid ? 'true' : undefined"
    data-ui="input"
    @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
  />
</template>

<style scoped>
.ui-input {
  box-sizing: border-box;
  width: 100%;
  min-height: var(--cat-control-h);
  padding: 0 var(--cat-space-3);
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  color: var(--cat-ink);
  font: 400 var(--cat-text-md) / 1 var(--cat-font-sans);
}

.ui-input::placeholder {
  color: var(--cat-sub);
  opacity: 1;
}

.ui-input:hover,
.ui-input.is-hover {
  background: var(--cat-bg);
}

.ui-input:focus-visible,
.ui-input.is-focus {
  outline: 2px solid var(--cat-focus);
  outline-offset: 2px;
}

.ui-input.is-invalid {
  border-color: var(--cat-danger);
}

.ui-input[aria-disabled='true'],
.ui-input:disabled,
.ui-input[readonly] {
  border-color: var(--cat-line);
  background: transparent;
  color: var(--cat-sub);
}

.ui-input:disabled { cursor: not-allowed; }
</style>
