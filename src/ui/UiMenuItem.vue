<script setup lang="ts">
withDefaults(defineProps<{ disabled?: boolean }>(), { disabled: false })
</script>

<template>
  <button class="ui-menu-item" type="button" role="menuitem" :disabled="disabled" data-ui="menu-item">
    <slot />
  </button>
</template>

<style scoped>
.ui-menu-item {
  box-sizing: border-box;
  min-height: var(--cat-control-h);
  padding: var(--cat-space-1) var(--cat-space-3);
  border: 0;
  background: transparent;
  color: var(--cat-ink);
  font: 400 var(--cat-text-md) / 1.3 var(--cat-font-sans);
  text-align: start;
  cursor: pointer;
}

.ui-menu-item + .ui-menu-item { border-top: 1px solid var(--cat-line-soft); }
.ui-menu-item:hover { background: var(--cat-line-soft); }
.ui-menu-item:active { background: var(--cat-sel); color: var(--cat-sel-ink); }
.ui-menu-item:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: -2px; }
.ui-menu-item:disabled { color: var(--cat-sub); cursor: not-allowed; background: transparent; }
</style>
