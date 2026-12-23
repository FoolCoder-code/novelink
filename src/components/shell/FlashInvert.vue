<script setup lang="ts">
import { ref, watch } from 'vue'
import { useSettingsStore } from '@/stores/settings'

/**
 * Shows its one child inverted each time `stamp` (epoch ms) changes: `color` behind, the status bar's own colour in front.
 * The copy on top is hidden from screen readers, so live regions in the child stay as they are.
 */
const props = defineProps<{ stamp: number | null | undefined; color: string }>()

/** A child that mounts for the same event, as 已儲存 replacing 未儲存, flashes when its stamp is this fresh. */
const FRESH_MS = 1500

const settings = useSettingsStore()
/** Counts the flashes; each one mounts the copy anew, so its animation starts over. */
const flash = ref(0)
const shown = ref(false)

watch(
  () => props.stamp,
  (stamp, before) => {
    if (stamp == null || stamp === before) return
    if (before === undefined && Date.now() - stamp > FRESH_MS) return
    flash.value++
    shown.value = true
  },
  { immediate: true },
)
</script>

<template>
  <span class="nl-flash">
    <slot />
    <span
      v-if="shown"
      :key="flash"
      class="nl-flash__over"
      :class="settings.flashGradual ? 'is-gradual' : 'is-instant'"
      :style="{ '--flash': color }"
      aria-hidden="true"
      @animationend="shown = false"
    >
      <slot />
    </span>
  </span>
</template>

<style scoped>
.nl-flash {
  position: relative;
  display: inline-flex;
  min-width: 0;
  max-width: 100%;
}
.nl-flash > :deep(*) { min-width: 0; }

.nl-flash__over {
  position: absolute;
  inset: -2px -6px;
  display: flex;
  align-items: center;
  padding: 0 6px;
  overflow: hidden;
  border-radius: var(--radius-sm);
  background: var(--flash);
  color: var(--surface-0);
  pointer-events: none;
}
/* The child colours its label and time by its own scoped rules; on the inverted copy one text colour must win. */
.nl-flash__over :deep(*) { color: inherit !important; }
.nl-flash__over :deep(.nl-status__dot) { background: currentColor; }

/* Inverted at once, then wiped back from the left, so the text never fades to the colour behind it. */
.nl-flash__over.is-gradual { animation: nl-flash-wipe 700ms 120ms var(--ease-out, ease-out) both; }
.nl-flash__over.is-instant { animation: nl-flash-hold 450ms step-end both; }

@keyframes nl-flash-wipe {
  from { clip-path: inset(0 0 0 0); }
  to { clip-path: inset(0 0 0 100%); }
}
@keyframes nl-flash-hold {
  from { visibility: visible; }
  to { visibility: hidden; }
}

@media (prefers-reduced-motion: reduce) {
  .nl-flash__over.is-gradual { animation: nl-flash-hold 450ms step-end both; }
}
</style>
