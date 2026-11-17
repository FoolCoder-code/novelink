<script setup lang="ts">
import type { AxisView } from './timelineMath'
import type { AxisTick, LaneDef } from './timelineTypes'
import UiAxis from './UiAxis.vue'
import UiLane from './UiLane.vue'

withDefaults(defineProps<{ ticks: AxisTick[]; lanes: LaneDef[]; view: AxisView; width: number; pulse?: boolean }>(), { pulse: false })
</script>

<template>
  <div class="ui-timeline" data-timeline>
    <!-- data-timeline: one scope for the runner, which matches markers to the ticks of this timeline only. -->
    <UiAxis class="ui-timeline__axis" :ticks="ticks" :view="view" :width="width" />
    <UiLane
      v-for="lane in lanes"
      :key="lane.id"
      :name="lane.name"
      :color="lane.color"
      :shape="lane.shape"
      :events="lane.events"
      :view="view"
      :width="width"
      :pulse="pulse"
    />
  </div>
</template>

<style scoped>
.ui-timeline {
  --ui-lane-head: 110px;
}

.ui-timeline__axis {
  margin-left: var(--ui-lane-head);
}
</style>
