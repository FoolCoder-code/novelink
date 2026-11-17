<script setup lang="ts">
// Always drawn with a 1px ink outline, so any fill the author chose stays visible on either ground.
import { computed } from 'vue'
import { isShape } from '@/db/entityVisual'

const props = withDefaults(defineProps<{ shape: string; color: string; label?: string; size?: number }>(), { size: 12 })
const shape = computed(() => (isShape(props.shape) ? props.shape : 'circle'))
</script>

<template>
  <svg
    class="ui-shape"
    viewBox="0 0 12 12"
    focusable="false"
    :width="size"
    :height="size"
    :style="{ fill: color }"
    :data-shape="shape"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
    data-ui="shape"
  >
    <circle v-if="shape === 'circle'" cx="6" cy="6" r="5.25" />
    <polygon v-else-if="shape === 'diamond'" points="6,0.75 11.25,6 6,11.25 0.75,6" />
    <polygon v-else-if="shape === 'triangle'" points="6,0.75 11.1,9.5 0.9,9.5" />
    <polygon v-else-if="shape === 'hexagon'" points="11.25,6 8.6,10.6 3.4,10.6 0.75,6 3.4,1.4 8.6,1.4" />
    <rect v-else x="1" y="1" width="10" height="10" rx="2.5" />
  </svg>
</template>

<style scoped>
.ui-shape {
  flex: none;
  stroke: var(--cat-ink);
  stroke-width: 1;
  stroke-linejoin: round;
}
</style>
