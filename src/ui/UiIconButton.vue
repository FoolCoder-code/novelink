<script setup lang="ts">
import UiIcon from './UiIcon.vue'
import type { IconName } from './icons'

withDefaults(defineProps<{ icon: IconName; label: string; disabled?: boolean }>(), { disabled: false })
</script>

<template>
  <button class="ui-icon-btn" type="button" :aria-label="label" :disabled="disabled" data-ui="icon-button">
    <UiIcon :name="icon" />
  </button>
</template>

<style scoped>
.ui-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: var(--cat-control-h);
  height: var(--cat-control-h);
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--cat-radius);
  background: transparent;
  color: var(--cat-ink);
  cursor: pointer;
}

.ui-icon-btn:hover,
.ui-icon-btn.is-hover {
  background: var(--cat-line-soft);
}

.ui-icon-btn:active,
.ui-icon-btn.is-active {
  background: var(--cat-sel);
  color: var(--cat-sel-ink);
}

.ui-icon-btn:focus-visible,
.ui-icon-btn.is-focus {
  outline: 2px solid var(--cat-focus);
  outline-offset: 2px;
}

.ui-icon-btn:disabled {
  background: transparent;
  color: var(--cat-sub);
  cursor: not-allowed;
}
</style>
