<script setup lang="ts">
import type { ProjectStatus } from '@/utils/projectInfo'

/** The status mark of the legend: green in use, grey not open, red missing. Always paired with text elsewhere. */
defineProps<{ status: ProjectStatus }>()
</script>

<template>
  <span class="nl-dot" :class="`nl-dot--${status}`" aria-hidden="true" />
</template>

<style scoped>
.nl-dot {
  display: inline-block;
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: var(--radius-full);
  background: var(--ink-muted);
}

.nl-dot--open { background: var(--success); }
.nl-dot--missing { background: var(--danger); }
</style>
