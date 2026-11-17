<script setup lang="ts">
defineProps<{ title: string }>()
</script>

<template>
  <header class="ui-page-header" data-ui="page-header">
    <h1 class="ui-page-header__title">{{ title }}</h1>
    <div class="ui-page-header__actions"><slot name="actions" /></div>
  </header>
</template>

<style scoped>
.ui-page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--cat-space-3);
  box-sizing: border-box;
  min-height: 48px;
  padding: 0 var(--cat-space-4);
  border-bottom: 1px solid var(--cat-ink);
}

.ui-page-header__title {
  min-width: 0;
  margin: 0;
  overflow: hidden;
  font: 700 var(--cat-text-lg) / 1.3 var(--cat-font-sans);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ui-page-header__actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--cat-space-2);
}
</style>
