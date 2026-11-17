<script setup lang="ts">
import { computed } from 'vue'
import { assignTiers, estimateNameWidth, pxAt, type AxisView } from './timelineMath'
import type { LaneEvent, MarkerShape } from './timelineTypes'
import UiMarker from './UiMarker.vue'
import UiPulse from './UiPulse.vue'

const props = withDefaults(
  defineProps<{ name: string; color: string; shape?: MarkerShape; events: LaneEvent[]; view: AxisView; width: number; pulse?: boolean }>(),
  { shape: 'square', pulse: false },
)

const MARKER_TOP = 8
const NAME_TOP = 28
const TIER_PITCH = 34
const PULSE_AREA = 64
// shortcut: decorative peak heights cycle through five values; weight them by something real when the data has a weight.
const HEIGHTS = [16, 24, 14, 28, 20]

const tiers = computed(() =>
  assignTiers(
    props.events.map((event) => ({
      at: event.at,
      width: Math.max(estimateNameWidth(event.name, 13), estimateNameWidth(event.date, 11)) + 12,
    })),
    props.view,
  ),
)
const trackHeight = computed(() => NAME_TOP + (Math.max(0, ...tiers.value) + 1) * TIER_PITCH + (props.pulse ? PULSE_AREA : 0))
const peaks = computed(() => props.events.map((event, index) => ({ at: event.at, height: HEIGHTS[index % HEIGHTS.length] })))
</script>

<template>
  <div class="ui-lane" :data-lane="name" :style="{ '--ui-lane-color': color }">
    <div class="ui-lane__head">
      <span class="ui-lane__swatch" aria-hidden="true" />
      {{ name }}
    </div>
    <div class="ui-lane__track" data-pannable :style="{ width: `${width}px`, height: `${trackHeight}px` }">
      <UiPulse v-if="pulse" class="ui-lane__pulse" :peaks="peaks" :view="view" :width="width" :height="PULSE_AREA" :color="color" />
      <template v-for="(event, index) in events" :key="event.id">
        <UiMarker
          class="ui-lane__marker"
          :at="event.at"
          :view="view"
          :label="`${event.name} · ${event.date}`"
          :color="color"
          :shape="shape"
          :selected="event.selected"
          :conflict="event.conflict"
          :style="{ top: `${MARKER_TOP}px` }"
        />
        <span
          class="ui-lane__name"
          :class="{ 'is-selected': event.selected }"
          :data-tier="tiers[index]"
          :style="{ left: `${pxAt(event.at, view)}px`, top: `${NAME_TOP + tiers[index] * TIER_PITCH}px` }"
        >
          <b>{{ event.name }}</b>
          <i>{{ event.date }}</i>
        </span>
      </template>
    </div>
  </div>
</template>

<style scoped>
.ui-lane {
  display: flex;
  border-bottom: 1px solid var(--cat-line);
}

.ui-lane__head {
  display: flex;
  flex: none;
  align-items: flex-start;
  gap: var(--cat-space-2);
  box-sizing: border-box;
  width: var(--ui-lane-head, 110px);
  padding-top: var(--cat-space-2);
  color: var(--cat-ink);
  font: 700 var(--cat-text-md) / 1.3 var(--cat-font-sans);
}

.ui-lane__swatch {
  flex: none;
  width: 10px;
  height: 10px;
  margin-top: 3px;
  background: var(--ui-lane-color);
}

.ui-lane__track {
  position: relative;
  flex: none;
  overflow: hidden;
}

.ui-lane__pulse {
  position: absolute;
  bottom: 0;
  left: 0;
}

.ui-lane__name {
  position: absolute;
  padding-left: var(--cat-space-2);
  border-left: 1px solid var(--cat-line);
  color: var(--cat-ink);
  font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans);
  white-space: nowrap;
}

.ui-lane__name b {
  display: block;
  font-weight: 600;
}

.ui-lane__name i {
  display: block;
  color: var(--cat-sub);
  font: 400 11px / 1.3 var(--cat-font-mono);
  font-style: normal;
}

.ui-lane__name.is-selected {
  border-left-color: var(--cat-sel);
  background: var(--cat-sel);
  color: var(--cat-sel-ink);
}

.ui-lane__name.is-selected i {
  color: var(--cat-sel-ink);
}
</style>
