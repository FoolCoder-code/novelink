<script setup lang="ts">
import { pxAt, type AxisView } from './timelineMath'
import type { AxisTick } from './timelineTypes'

defineProps<{ ticks: AxisTick[]; view: AxisView; width: number }>()
</script>

<template>
  <div class="ui-axis" data-ui="axis" data-pannable :style="{ width: `${width}px` }">
    <!-- data-pannable: the user moves this window, so a label cut at its edge is not a fault. -->
    <template v-for="tick in ticks" :key="tick.at">
      <span class="ui-axis__line" data-tick :data-at="tick.at" :style="{ left: `${pxAt(tick.at, view)}px` }" />
      <span class="ui-axis__label" :style="{ left: `${pxAt(tick.at, view)}px` }">
        <i v-if="tick.sub" class="ui-axis__sub">{{ tick.sub }}</i>
        {{ tick.label }}
      </span>
    </template>
  </div>
</template>

<style scoped>
.ui-axis {
  position: relative;
  box-sizing: border-box;
  height: 44px;
  overflow: hidden;
  border-bottom: 2px solid var(--cat-ink);
}

.ui-axis__line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--cat-ink);
}

.ui-axis__label {
  position: absolute;
  top: var(--cat-space-1);
  padding-left: var(--cat-space-2);
  color: var(--cat-ink);
  font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono);
  white-space: nowrap;
}

.ui-axis__sub {
  display: block;
  color: var(--cat-sub);
  font-style: normal;
}
</style>
