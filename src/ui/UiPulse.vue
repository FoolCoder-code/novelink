<script setup lang="ts">
import { pulsePoints, type AxisView, type Peak } from './timelineMath'

const props = withDefaults(
  defineProps<{ peaks: Peak[]; view: AxisView; width: number; height: number; color: string; layers?: number }>(),
  { layers: 4 },
)

const SPACING = 7
const base = (layer: number) => props.height - 4 - layer * SPACING
const points = (peak: Peak, layer: number) =>
  pulsePoints({ at: peak.at, height: peak.height * (1 - layer * 0.12) }, props.view, base(layer))
    .map(([x, y]) => `${x},${y}`)
    .join(' ')
/** Back layers fade, so the front line reads first. */
const fade = (layer: number) => 1 - layer * 0.18
// Drawn from the back, so each front layer hides the lines behind its peaks.
const order = (): number[] => Array.from({ length: props.layers }, (_, i) => props.layers - 1 - i)
</script>

<template>
  <svg
    class="ui-pulse"
    aria-hidden="true"
    data-ui="pulse"
    :width="width"
    :height="height"
    :viewBox="`0 0 ${width} ${height}`"
    :style="{ '--ui-pulse-color': color }"
  >
    <template v-for="layer in order()" :key="layer">
      <line class="ui-pulse__base" x1="0" :x2="width" :y1="base(layer)" :y2="base(layer)" :opacity="fade(layer)" />
      <polyline
        v-for="peak in peaks"
        :key="`${layer}-${peak.at}`"
        class="ui-pulse__peak"
        :points="points(peak, layer)"
        :data-peak-at="layer === 0 ? peak.at : undefined"
        :opacity="fade(layer)"
      />
    </template>
  </svg>
</template>

<style scoped>
.ui-pulse {
  display: block;
  overflow: visible;
}

.ui-pulse__base {
  stroke: var(--ui-pulse-color);
  stroke-width: 1;
}

.ui-pulse__peak {
  fill: var(--cat-bg);
  stroke: var(--ui-pulse-color);
  stroke-width: 1;
}
</style>
