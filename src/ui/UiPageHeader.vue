<script setup lang="ts">
defineProps<{ title: string; caption?: string }>()
</script>

<template>
  <header class="ui-page-header" data-ui="page-header">
    <div class="ui-page-header__text">
      <h1 class="ui-page-header__title">{{ title }}</h1>
      <p v-if="caption" class="ui-page-header__caption">{{ caption }}</p>
    </div>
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

.ui-page-header__text { min-width: 0; padding: var(--cat-space-2) 0; }

.ui-page-header__caption { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); }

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
