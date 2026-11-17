<script setup lang="ts">
import { ref } from 'vue'

// A dashed chip that adds something. `focus()` is exposed so an owner can return focus to it.
const el = ref<HTMLButtonElement | null>(null)
defineExpose({ focus: () => el.value?.focus() })
</script>

<template>
  <button ref="el" class="ui-chip-button" type="button" data-ui="chip-button">
    <slot />
  </button>
</template>

<style scoped>
.ui-chip-button {
  display: inline-flex;
  align-items: center;
  gap: var(--cat-space-1);
  box-sizing: border-box;
  height: 24px;
  padding: 0 var(--cat-space-2);
  border: 1px dashed var(--cat-ink);
  border-radius: var(--cat-radius);
  background: transparent;
  color: var(--cat-ink);
  font: 500 var(--cat-text-sm) / 1 var(--cat-font-sans);
  white-space: nowrap;
  cursor: pointer;
}

.ui-chip-button:hover { background: var(--cat-line-soft); }
.ui-chip-button:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 2px; }
.ui-chip-button[aria-disabled='true'],
.ui-chip-button:disabled { border-color: var(--cat-line); color: var(--cat-sub); cursor: not-allowed; }
</style>
