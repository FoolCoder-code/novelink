<script setup lang="ts">
defineOptions({ inheritAttrs: false })

withDefaults(defineProps<{ modelValue?: string; invalid?: boolean; disabled?: boolean }>(), { modelValue: '', invalid: false, disabled: false })
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
</script>

<template>
  <textarea
    v-bind="$attrs"
    class="ui-textarea"
    :class="{ 'is-invalid': invalid }"
    :value="modelValue"
    :disabled="disabled"
    :aria-invalid="invalid ? 'true' : undefined"
    data-ui="textarea"
    data-ui-flow
    @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
  />
</template>

<style scoped>
.ui-textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 96px;
  padding: var(--cat-space-2) var(--cat-space-3);
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  color: var(--cat-ink);
  font: 400 var(--cat-text-md) / 1.5 var(--cat-font-sans);
  resize: vertical;
}

.ui-textarea::placeholder { color: var(--cat-sub); opacity: 1; }
.ui-textarea:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 2px; }
.ui-textarea.is-invalid { border-color: var(--cat-danger); border-style: dashed; }
.ui-textarea:disabled { border-color: var(--cat-line); color: var(--cat-sub); cursor: not-allowed; }
</style>
