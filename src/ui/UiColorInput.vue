<script setup lang="ts">
defineOptions({ inheritAttrs: false })

// The platform colour picker, framed like the other inputs. It always holds a `#rrggbb` value.
defineProps<{ modelValue: string; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
</script>

<template>
  <input
    v-bind="$attrs"
    class="ui-color-input"
    type="color"
    :value="modelValue"
    :disabled="disabled"
    data-ui="color-input"
    @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
  />
</template>

<style scoped>
.ui-color-input {
  box-sizing: border-box;
  width: 56px;
  height: var(--cat-control-h);
  padding: 2px;
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  cursor: pointer;
}
.ui-color-input:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 2px; }
.ui-color-input:disabled { border-color: var(--cat-line); cursor: not-allowed; }
</style>
