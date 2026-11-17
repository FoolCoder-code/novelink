<script setup lang="ts">
// Panels in one column with one gap. `narrow` keeps a form-like column to a readable width.
defineProps<{ narrow?: boolean }>()
</script>

<template>
  <div class="ui-stack" :class="{ 'ui-stack--narrow': narrow }" data-ui="stack" data-ui-flow><slot /></div>
</template>

<style scoped>
.ui-stack { display: flex; flex-direction: column; gap: var(--cat-space-4); min-width: 0; }
.ui-stack--narrow { max-width: 640px; }
</style>
