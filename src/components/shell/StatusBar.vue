<script setup lang="ts">
import { computed } from 'vue'
import FlashInvert from '@/components/shell/FlashInvert.vue'
import { useLabel } from '@/i18n/label'
import { lastSavedAt } from '@/stores/saveStamp'
import { formatClock } from '@/utils/formatClock'

export interface StatusItem {
  id: string
  label: string
  value: string
}

withDefaults(defineProps<{ saved: boolean; items?: StatusItem[] }>(), {
  items: () => [],
})

const label = useLabel()
const savedClock = computed(() => (lastSavedAt.value === null ? null : formatClock(lastSavedAt.value)))
</script>

<template>
  <footer class="nl-status">
    <FlashInvert v-if="saved" :stamp="lastSavedAt" color="var(--success)">
      <span class="nl-status__ok" role="status">
        <span class="nl-status__dot" aria-hidden="true" />
        {{ label('已儲存', 'Saved') }} <time v-if="savedClock">{{ savedClock }}</time>
      </span>
    </FlashInvert>
    <span v-else class="nl-status__warn" role="status">
      <span class="nl-status__tri" aria-hidden="true" />
      {{ label('未儲存', 'Unsaved') }}
    </span>
    <span v-for="item in items" :key="item.id" class="nl-status__item">
      {{ item.label }} <span class="nl-status__num">{{ item.value }}</span>
    </span>
    <span class="nl-status__sp">
      <slot name="end" />
    </span>
  </footer>
</template>

<style scoped>
.nl-status__warn { display: inline-flex; align-items: center; gap: 6px; color: var(--warning); }
.nl-status__tri { width: 6px; height: 6px; background: var(--warning); clip-path: polygon(50% 0, 100% 100%, 0 100%); }
.nl-status { min-width: 0; overflow: hidden; }
.nl-status__item { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nl-status__num { color: var(--ink); }
</style>
