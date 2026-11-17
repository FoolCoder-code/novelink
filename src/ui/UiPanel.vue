<script setup lang="ts">
defineProps<{ title?: string; headingId?: string }>()
</script>

<template>
  <section class="ui-panel" data-ui="panel" data-ui-flow :aria-labelledby="title ? headingId : undefined">
    <h2 v-if="title" :id="headingId" class="ui-panel__title" data-ui="panel-title">{{ title }}</h2>
    <div class="ui-panel__body"><slot /></div>
  </section>
</template>

<style scoped>
.ui-panel {
  box-sizing: border-box;
  min-width: 0;
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
}

.ui-panel__title {
  margin: 0;
  padding: var(--cat-space-2) var(--cat-space-4);
  border-bottom: 1px solid var(--cat-ink);
  font: 700 var(--cat-text-md) / 1.3 var(--cat-font-sans);
}

.ui-panel__body { padding: var(--cat-space-4); }
</style>
