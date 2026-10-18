<script setup lang="ts">
import type { TimelineOrigin as Origin } from '@/timeline/origin'
import TimelineOrigin from './TimelineOrigin.vue'
import { useLabel } from '@/i18n/label'

defineProps<{ origins: Origin[] }>()

const label = useLabel()
</script>

<template>
  <ul v-if="origins.length" class="tll" :aria-label="label('事件圖示圖例', 'Event icon legend')">
    <li v-for="origin in origins" :key="origin" class="tll__item">
      <TimelineOrigin :origin="origin" with-text />
    </li>
  </ul>
</template>

<style scoped>
.tll {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
}
.tll__item { display: inline-flex; align-items: center; white-space: nowrap; }
</style>
