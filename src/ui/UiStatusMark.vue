<script setup lang="ts">
// The state is told by its form, not by a hue: filled = in use, hollow = not open, crossed = missing.
defineProps<{ state: 'open' | 'closed' | 'missing'; label: string }>()
</script>

<template>
  <svg class="ui-status" viewBox="0 0 12 12" width="12" height="12" role="img" :aria-label="label" :data-state="state" data-ui="status">
    <circle v-if="state === 'open'" class="ui-status__filled" cx="6" cy="6" r="5" />
    <circle v-else-if="state === 'closed'" class="ui-status__hollow" cx="6" cy="6" r="4.5" />
    <path v-else class="ui-status__crossed" d="M2 2l8 8M10 2l-8 8" />
  </svg>
</template>

<style scoped>
.ui-status { flex: none; font-size: var(--cat-text-md); }
.ui-status__filled { fill: var(--cat-ink); }
.ui-status__hollow { fill: none; stroke: var(--cat-ink); stroke-width: 1.5; }
.ui-status__crossed { fill: none; stroke: var(--cat-danger); stroke-width: 2; stroke-linecap: square; }
</style>
