<script setup lang="ts">
import { computed } from 'vue'
import { pxAt, type AxisView } from './timelineMath'
import type { MarkerShape } from './timelineTypes'

const props = withDefaults(
  defineProps<{
    at: number
    view: AxisView
    /** The accessible name: the event and its date. The marker shows no text. */
    label: string
    color?: string
    shape?: MarkerShape
    selected?: boolean
    conflict?: boolean
  }>(),
  { shape: 'square', selected: false, conflict: false },
)

const style = computed(() => ({
  left: `${pxAt(props.at, props.view)}px`,
  ...(props.color ? { '--ui-marker-color': props.color } : {}),
}))
</script>

<template>
  <button
    class="ui-marker"
    :class="{ 'is-selected': selected }"
    type="button"
    :aria-label="label"
    :aria-current="selected ? 'true' : undefined"
    :style="style"
    :data-at="at"
    :data-shape="shape"
    data-ui="marker"
  >
    <span class="ui-marker__shape" aria-hidden="true" />
    <!-- A conflict is a small mark on the marker, declared as layering. -->
    <span v-if="conflict" class="ui-marker__mark" data-layered aria-hidden="true" />
  </button>
</template>

<style scoped>
.ui-marker {
  position: absolute;
  box-sizing: border-box;
  width: 12px;
  height: 12px;
  margin: 0 0 0 -6px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.ui-marker__shape {
  display: block;
  width: 100%;
  height: 100%;
  background: var(--ui-marker-color, var(--cat-ink));
}

/* The shape is clipped on an inner element so the selection ring on the button is not clipped with it. */
.ui-marker[data-shape='circle'] .ui-marker__shape {
  border-radius: 50%;
}

.ui-marker[data-shape='diamond'] .ui-marker__shape {
  clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
}

.ui-marker[data-shape='triangle'] .ui-marker__shape {
  clip-path: polygon(50% 0, 100% 100%, 0 100%);
}

.ui-marker[data-shape='hexagon'] .ui-marker__shape {
  clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%);
}

.ui-marker.is-selected,
.ui-marker:focus-visible {
  outline: 2px solid var(--cat-focus);
  outline-offset: 2px;
}

.ui-marker:hover .ui-marker__shape {
  filter: brightness(1.2);
}

.ui-marker__mark {
  position: absolute;
  top: -5px;
  right: -5px;
  width: 8px;
  height: 8px;
  border: 1px solid var(--cat-bg);
  border-radius: 50%;
  background: var(--cat-danger);
}
</style>
