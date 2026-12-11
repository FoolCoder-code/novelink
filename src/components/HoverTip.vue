<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId } from 'vue'
import { useTipPlacement } from '@/composables/useTipPlacement'

/**
 * A glass tip for rows and tags. `text` is split on "|": the first part is the title, the rest are detail lines.
 * It appears 350ms after hover or focus and closes on Esc. Without `text` it does nothing.
 */
const props = defineProps<{ text?: string }>()

const DELAY_MS = 350
const GAP = 6

const shown = ref(false)
const dismissed = ref(false)
const visible = computed(() => !!props.text && shown.value && !dismissed.value)
const tipId = `${useId()}-tip`
const lines = computed(() => (props.text ?? '').split('|'))

const root = ref<HTMLElement | null>(null)
const tip = ref<HTMLElement | null>(null)
const { alignEnd, placeAbove } = useTipPlacement(visible, root, tip, GAP)

let timer = 0
function open() {
  dismissed.value = false
  window.clearTimeout(timer)
  timer = window.setTimeout(() => (shown.value = true), DELAY_MS)
}
function close() {
  window.clearTimeout(timer)
  shown.value = false
}
function leaveFocus(event: FocusEvent) {
  if (!root.value?.contains(event.relatedTarget as Node | null)) close()
}
function onEscape(event: KeyboardEvent) {
  if (!visible.value) return
  event.stopPropagation()
  dismissed.value = true
}
onBeforeUnmount(() => window.clearTimeout(timer))
</script>

<template>
  <div ref="root" class="nl-hovertip" @mouseenter="open" @mouseleave="close" @focusin="open" @focusout="leaveFocus" @keydown.esc="onEscape">
    <slot :described-by="text ? tipId : undefined" />
    <div
      v-if="text"
      v-show="visible"
      :id="tipId"
      ref="tip"
      role="tooltip"
      class="nl-hovertip__bubble nl-glass nl-glass--tip"
      :class="{ 'nl-hovertip__bubble--end': alignEnd, 'nl-hovertip__bubble--above': placeAbove }"
    >
      <span class="nl-hovertip__title">{{ lines[0] }}</span>
      <span v-for="(line, i) in lines.slice(1)" :key="i" class="nl-hovertip__line">{{ line }}</span>
    </div>
  </div>
</template>

<style scoped>
.nl-hovertip {
  position: relative;
  /* A grid or flex parent must be able to squeeze the host, or long names never clip. */
  min-width: 0;
}

.nl-hovertip__bubble {
  position: absolute;
  top: calc(100% + 4px);
  left: 12px;
  z-index: 5;
  display: grid;
  gap: 2px;
  width: max-content;
  max-width: min(280px, calc(100vw - 32px));
  padding: 10px 12px;
  border-radius: var(--radius-xl);
  color: var(--ink);
  pointer-events: none;
  white-space: normal;
}

.nl-hovertip__bubble--end {
  left: auto;
  right: 12px;
}

.nl-hovertip__bubble--above {
  top: auto;
  bottom: calc(100% + 4px);
}

.nl-hovertip__title {
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
}

.nl-hovertip__line {
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  overflow-wrap: anywhere;
}
</style>
