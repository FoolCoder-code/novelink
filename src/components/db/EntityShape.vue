<script setup lang="ts">
import { computed, ref } from 'vue'
import { colorVar, isShape, needsContrastOutline, type Shape } from '@/db/entityVisual'

const props = withDefaults(defineProps<{ shape: string; color: string; size?: number; label?: string }>(), {
  size: 12,
})

const SURFACE_VARS = ['--surface-0', '--surface-1', '--surface-2', '--surface-3']

// One observer for all markers: bumps when the theme attribute flips.
const themeVersion = ref(0)
if (typeof MutationObserver === 'function') {
  new MutationObserver(() => themeVersion.value++).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })
}

function surfaceColors(): string[] {
  const style = getComputedStyle(document.documentElement)
  return SURFACE_VARS.map((name) => style.getPropertyValue(name).trim())
}

const resolvedShape = computed<Shape>(() => (isShape(props.shape) ? props.shape : 'circle'))

// Outline only a custom fill that misses 3:1 on the current theme's surfaces.
const outlined = computed(() => {
  void themeVersion.value
  return needsContrastOutline(props.color, surfaceColors())
})

const rootStyle = computed(() => ({
  fill: colorVar(props.color),
  stroke: outlined.value ? 'var(--ink)' : undefined,
  strokeWidth: outlined.value ? '1' : undefined,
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
