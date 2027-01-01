<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { Info } from 'lucide-vue-next'
import { useTipPlacement } from '@/composables/useTipPlacement'
import { useLabel } from '@/i18n/label'

/**
 * `id` names the text, for a control that points at it with aria-describedby. The bubble lives on the body, so no
 * scroll box or layer cuts it off; Tab still moves from the trigger into a link inside it and on past the trigger.
 */
const props = defineProps<{ text?: string; triggerLabel?: string; id?: string }>()

const label = useLabel()

const GAP = 6
const hovered = ref(false)
const focused = ref(false)
const dismissed = ref(false)
const visible = computed(() => !dismissed.value && (hovered.value || focused.value))
const tipId = props.id ?? `${useId()}-tip`

const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const tip = ref<HTMLElement | null>(null)
const { left, top, placeAbove } = useTipPlacement(visible, () => trigger.value?.getBoundingClientRect(), tip, GAP, () => {
  dismissed.value = true
})

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
const within = (node: EventTarget | null) => !!node && (root.value?.contains(node as Node) || tip.value?.contains(node as Node)) === true
const tipFocusables = () => Array.from(tip.value?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])

// Focus that moves into the tooltip's own link keeps it open.
function leaveFocus(event: FocusEvent) {
  focused.value = within(event.relatedTarget)
}

function onEscape(event: KeyboardEvent) {
  if (!visible.value) return
  event.stopPropagation()
  // Focus goes back first: the trigger's focus would show the bubble again.
  if (tip.value?.contains(event.target as Node)) trigger.value?.focus()
  dismissed.value = true
}

// The bubble sits at the end of the body, so Tab is steered as if it still followed the trigger.
function onTriggerTab(event: KeyboardEvent) {
  const first = tipFocusables()[0]
  if (event.shiftKey || !visible.value || !first) return
  event.preventDefault()
  first.focus()
}

function onTipTab(event: KeyboardEvent) {
  const inside = tipFocusables()
  const index = inside.indexOf(event.target as HTMLElement)
  if (event.shiftKey ? index !== 0 : index !== inside.length - 1) return
  event.preventDefault()
  if (event.shiftKey) return trigger.value?.focus()
  const page = Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !within(el) || el === trigger.value)
  ;(page[page.indexOf(trigger.value!) + 1] ?? trigger.value)?.focus()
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
      @keydown.tab="onTriggerTab"
    >
      <Info :size="14" aria-hidden="true" />
    </button>
    <Teleport to="body">
      <span
        :id="tipId"
        ref="tip"
        role="tooltip"
        class="info-tip__tip nl-glass nl-glass--tip"
        :class="{ 'info-tip__tip--above': placeAbove }"
        :style="{ left: `${left}px`, top: `${top}px` }"
        v-show="visible"
        @mouseenter="hovered = true"
        @mouseleave="hovered = false"
        @focusout="leaveFocus"
        @keydown.esc="onEscape"
        @keydown.tab="onTipTab"
      >
        <slot>{{ text }}</slot>
      </span>
    </Teleport>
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
  position: fixed;
  z-index: var(--layer-tip);
  box-sizing: border-box;
  width: max-content;
  max-width: min(280px, calc(100vw - 32px));
  padding: 6px 10px;
  border-radius: var(--radius-lg);
  color: var(--ink);
  font-size: 13px;
  line-height: 20px;
  font-weight: 400;
  animation: info-tip-in var(--dur-fast) var(--ease-out);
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
