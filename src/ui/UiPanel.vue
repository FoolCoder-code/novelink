<script setup lang="ts">
defineProps<{ title?: string; subtitle?: string; headingId?: string }>()
</script>

<template>
  <section class="ui-panel" data-ui="panel" data-ui-flow :aria-labelledby="title ? headingId : undefined">
    <h2 v-if="title" :id="headingId" class="ui-panel__title" data-ui="panel-title">{{ title }}</h2>
    <p v-if="subtitle" class="ui-panel__subtitle" data-ui="panel-subtitle">{{ subtitle }}</p>
    <div class="ui-panel__body"><slot /></div>
    <p v-if="$slots.foot" class="ui-panel__foot" data-ui="panel-foot"><slot name="foot" /></p>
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

.ui-panel__subtitle { margin: 0; padding: var(--cat-space-2) var(--cat-space-4) 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.ui-panel__body { padding: var(--cat-space-4); }
.ui-panel__foot { margin: 0; padding: 0 var(--cat-space-4) var(--cat-space-3); color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); }
</style>
