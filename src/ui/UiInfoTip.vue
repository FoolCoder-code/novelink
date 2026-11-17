<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { Info } from 'lucide-vue-next'
import { useLabel } from '@/i18n/label'

defineProps<{ text?: string; triggerLabel?: string }>()

const label = useLabel()

const GAP = 6
const hovered = ref(false)
const focused = ref(false)
const dismissed = ref(false)
const visible = computed(() => !dismissed.value && (hovered.value || focused.value))
const tipId = `${useId()}-tip`

const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const tip = ref<HTMLElement | null>(null)
const alignEnd = ref(false)
const placeAbove = ref(false)

// Flips the bubble toward the side with room, measured after it is shown.
watch(visible, async (show) => {
  if (!show) return
  await nextTick()
  const anchor = trigger.value?.getBoundingClientRect()
  const bubble = tip.value?.getBoundingClientRect()
  if (!anchor || !bubble) return
  alignEnd.value = anchor.left + bubble.width > window.innerWidth
  placeAbove.value = anchor.bottom + GAP + bubble.height > window.innerHeight
})

// Focus that moves into the tooltip's own link keeps it open.
function leaveFocus(event: FocusEvent) {
  focused.value = root.value?.contains(event.relatedTarget as Node | null) ?? false
}

function onEscape(event: KeyboardEvent) {
  if (!visible.value) return
  event.stopPropagation()
  dismissed.value = true
}
</script>

<template>
  <span
    ref="root"
    class="info-tip"
    @mouseenter="hovered = true; dismissed = false"
    @mouseleave="hovered = false"
    @focusout="leaveFocus"
    @keydown.esc="onEscape"
  >
    <button
      ref="trigger"
      type="button"
      class="info-tip__trigger"
      :aria-label="triggerLabel ?? label('說明', 'Info')"
      :aria-describedby="tipId"
      @focus="focused = true; dismissed = false"
      @blur="leaveFocus"
    >
      <Info :size="14" aria-hidden="true" />
    </button>
    <span
      :id="tipId"
      ref="tip"
      role="tooltip"
      class="info-tip__tip"
      :class="{ 'info-tip__tip--end': alignEnd, 'info-tip__tip--above': placeAbove }"
      v-show="visible"
    >
      <slot>{{ text }}</slot>
    </span>
  </span>
</template>

<style scoped>
.info-tip {
  position: relative;
  display: inline-flex;
  align-items: center;
  vertical-align: middle;
}

.info-tip__trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--ink-muted);
  cursor: help;
}

.info-tip__trigger:hover {
  color: var(--ink);
}

.info-tip__trigger:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.info-tip__tip {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 10;
  box-sizing: border-box;
  width: max-content;
  max-width: min(240px, calc(100vw - 32px));
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-3);
  box-shadow: var(--shadow-popover);
  color: var(--ink);
  font-size: 12px;
  line-height: 16px;
  font-weight: 400;
  animation: info-tip-in var(--dur-fast) var(--ease-out);
}

.info-tip__tip--end {
  left: auto;
  right: 0;
}

.info-tip__tip--above {
  top: auto;
  bottom: calc(100% + 6px);
}

/* Bridges the gap to the trigger, so the pointer can reach the link without leaving the tooltip. */
.info-tip__tip::before {
  content: "";
  position: absolute;
  top: -6px;
  left: 0;
  right: 0;
  height: 6px;
}

.info-tip__tip--above::before {
  top: auto;
  bottom: -6px;
}

@keyframes info-tip-in {
  from {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .info-tip__tip {
    animation: none;
  }
}
</style>
