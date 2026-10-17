<script setup lang="ts">
import { computed } from 'vue'
import { colorVar, isHexColor, isShape, type Shape } from '@/db/entityVisual'

const props = withDefaults(defineProps<{ shape: string; color: string; size?: number; label?: string }>(), {
  size: 12,
})

const resolvedShape = computed<Shape>(() => (isShape(props.shape) ? props.shape : 'circle'))

// A custom fill gets an --ink outline so it stays visible on any surface.
const rootStyle = computed(() => ({
  fill: colorVar(props.color),
  stroke: isHexColor(props.color) ? 'var(--ink)' : undefined,
  strokeWidth: isHexColor(props.color) ? '1' : undefined,
  width: `${props.size}px`,
  height: `${props.size}px`,
  flex: 'none',
}))
</script>

<template>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 12 12"
    focusable="false"
    :style="rootStyle"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
  >
    <circle v-if="resolvedShape === 'circle'" cx="6" cy="6" r="5.5" />
    <polygon v-else-if="resolvedShape === 'diamond'" points="6,0.25 11.75,6 6,11.75 0.25,6" />
    <polygon v-else-if="resolvedShape === 'triangle'" points="6,0.25 10.98,8.88 1.02,8.88" />
    <polygon
      v-else-if="resolvedShape === 'hexagon'"
      points="11.5,6 8.75,10.76 3.25,10.76 0.5,6 3.25,1.24 8.75,1.24"
    />
    <rect v-else x="1" y="1" width="10" height="10" rx="2.5" />
  </svg>
</template>
