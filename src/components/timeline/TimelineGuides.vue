<script setup lang="ts">
import { computed } from 'vue'
import { formatDate } from '@/timeline/date'
import type { PlacedEvent } from '@/timeline/layout'

/** Dashed start and end lines for one event, full height of the track they sit in. Times show on the event's own lane. */
const props = defineProps<{ item: PlacedEvent; markerPx: number; times: boolean }>()

const event = computed(() => props.item.event.event)
const startX = computed(() => props.item.x + (event.value.end ? 0 : props.markerPx / 2))
const text = (edge: 'start' | 'end') => (event.value[edge] ? formatDate(event.value[edge]!, event.value.precision) : '')
</script>

<template>
  <span class="tlg" :style="{ left: `${startX}px` }">
    <span v-if="times" class="tlg__time tlg__time--start">{{ text('start') }}</span>
  </span>
  <span v-if="event.end" class="tlg" :style="{ left: `${item.x + item.width}px` }">
    <span v-if="times" class="tlg__time">{{ text('end') }}</span>
  </span>
</template>

<style scoped>
.tlg { position: absolute; top: 0; bottom: 0; z-index: 0; width: 0; border-left: 1px dashed var(--ink-muted); pointer-events: none; }
.tlg__time { position: absolute; bottom: 2px; left: 4px; color: var(--ink); font-family: var(--font-mono); font-size: 11px; line-height: 16px; white-space: nowrap; }
.tlg__time--start { left: auto; right: 4px; }
</style>
