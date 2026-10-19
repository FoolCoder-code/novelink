<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { useLabel } from '@/i18n/label'
import {
  WINDOW,
  fisheyeGrowth,
  labelOpacity,
  placeMonth,
  type MonthSpec,
  ringFraction,
  slotAt,
  slotDirection,
  slotDistance,
  slotMonth,
  stepSlot,
} from './logic'

const props = defineProps<{
  months: MonthSpec[]
  /** Zero-based month index. Empty shows the first month, dimmed. */
  modelValue: number | null
  disabled?: boolean
  locked?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [value: number] }>()
const label = useLabel()
const id = useId()

const CENTRE = 110
const R_INNER = 50
const R_OUTER = 90
/** Wheel delta that turns the ring by one month, px. */
const WHEEL_STEP = 40
const SLIDE_MS = 160
const KEY_STEP: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }

const count = computed(() => props.months.length)
const off = computed(() => Boolean(props.disabled || props.locked))
/** First month in the window, and the slot the selection sits in. */
const windowStart = ref(0)
const slot = ref(0)
const month = computed(() => slotMonth(count.value, windowStart.value, slot.value))
/** Degrees the ring is turned away from rest; a slide starts displaced and eases back to 0. */
const turn = ref(0)
/** True only while the ring eases back to rest, so the displacement itself is instant. */
const easing = ref(false)
/** Id of the latest slide, so a frame from an earlier slide cannot end a newer one. */
let slide = 0

watch(
  () => props.modelValue,
  (value) => {
    const next = value ?? 0
    if (next === month.value) return
    const place = placeMonth(count.value, windowStart.value, next)
    windowStart.value = place.windowStart
    slot.value = place.slot
  },
  { immediate: true },
)

const sectors = computed(() =>
  Array.from({ length: WINDOW }, (_, k) => {
    const dist = slotDistance(k, slot.value)
    const a0 = -Math.PI / 2 + (k / WINDOW) * 2 * Math.PI
    const a1 = -Math.PI / 2 + ((k + 1) / WINDOW) * 2 * Math.PI
    const outer = R_OUTER + fisheyeGrowth(dist)
    return { k, name: props.months[slotMonth(count.value, windowStart.value, k)].name, dist, opacity: labelOpacity(dist), ...sectorGeometry(a0, a1, outer) }
  })
    // The selected sector is drawn last so its outline is complete.
    .sort((a, b) => b.dist - a.dist),
)

/** Annular wedge from angle a0 to a1, with the label point at its middle. */
function sectorGeometry(a0: number, a1: number, outer: number) {
  const P = (r: number, t: number) => `${(CENTRE + r * Math.cos(t)).toFixed(2)} ${(CENTRE + r * Math.sin(t)).toFixed(2)}`
  const large = a1 - a0 > Math.PI ? 1 : 0
  const mid = (a0 + a1) / 2
  const rl = (R_INNER + outer) / 2
  return {
    d: `M${P(outer, a0)}A${outer} ${outer} 0 ${large} 1 ${P(outer, a1)}L${P(R_INNER, a1)}A${R_INNER} ${R_INNER} 0 ${large} 0 ${P(R_INNER, a0)}Z`,
    x: (CENTRE + rl * Math.cos(mid)).toFixed(2),
    y: (CENTRE + rl * Math.sin(mid)).toFixed(2),
  }
}

const itemId = (k: number) => `${id}-${k}`

const ringStyle = computed(() => ({
  transform: `rotate(${turn.value}deg)`,
  transformOrigin: `${CENTRE}px ${CENTRE}px`,
  transition: easing.value ? `transform ${SLIDE_MS}ms ease-out` : 'none',
}))

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Selects the month in a slot. The slot stays where it is. */
function pick(k: number) {
  slot.value = k
  emit('update:modelValue', month.value)
}

function step(delta: number) {
  if (off.value) return
  const next = stepSlot(count.value, windowStart.value, slot.value, delta)
  const slid = next.windowStart !== windowStart.value
  windowStart.value = next.windowStart
  slot.value = next.slot
  emit('update:modelValue', month.value)
  if (slid && !reducedMotion()) {
    // Two frames: the displaced ring must paint before it eases back to rest.
    const id = ++slide
    easing.value = false
    turn.value = delta * (360 / WINDOW)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (id !== slide) return
        easing.value = true
        turn.value = 0
      }),
    )
  }
}

let dragging = false
let notches = 0
/** Slot the pointer last was over. A drag steps the selection once per move toward it. */
let hit = -1

function slotUnder(e: PointerEvent) {
  const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
  return slotAt(ringFraction(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2))
}

function onDown(e: PointerEvent) {
  if (off.value) return
  dragging = true
  ;(e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId)
  ;(e.currentTarget as SVGSVGElement).focus()
  hit = slotUnder(e)
  pick(hit)
}

function onMove(e: PointerEvent) {
  if (!dragging) return
  const k = slotUnder(e)
  if (k === hit) return
  step(slotDirection(hit, k))
  hit = k
}

function onUp(e: PointerEvent) {
  dragging = false
  ;(e.currentTarget as SVGSVGElement).releasePointerCapture(e.pointerId)
}

function onKey(e: KeyboardEvent) {
  const delta = KEY_STEP[e.key]
  if (!delta || off.value) return
  e.preventDefault()
  step(delta)
}

function onWheel(e: WheelEvent) {
  if (off.value) return
  e.preventDefault()
  notches += e.deltaY
  if (Math.abs(notches) < WHEEL_STEP) return
  const delta = Math.sign(notches)
  notches = 0
  step(delta)
}
</script>

<template>
  <svg
    class="mw"
    :class="{ 'is-off': off }"
    viewBox="0 0 220 220"
    role="radiogroup"
    :aria-label="label('月', 'Month')"
    :aria-disabled="off"
    :aria-activedescendant="itemId(slot)"
    :tabindex="off ? -1 : 0"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @keydown="onKey"
    @wheel="onWheel"
  >
    <g class="mw__ring" :style="ringStyle">
      <g
        v-for="s in sectors"
        :id="itemId(s.k)"
        :key="s.k"
        class="mw__sector"
        role="radio"
        :aria-checked="s.k === slot"
        :aria-label="s.name"
        :data-slot="s.k"
        :class="{ 'is-on': s.k === slot, 'is-dim': s.k === slot && modelValue === null }"
      >
        <path :d="s.d" />
        <text :x="s.x" :y="s.y" :font-size="11 + Math.max(0, 2 - s.dist)" :opacity="s.opacity">{{ s.name }}</text>
      </g>
    </g>
  </svg>
</template>

<style scoped>
.mw { width: 220px; height: 220px; flex: none; cursor: pointer; touch-action: none; user-select: none; }
.mw.is-off { cursor: default; }
.mw:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.mw__sector path { fill: var(--surface-0); stroke: var(--surface-2); stroke-width: 3; stroke-linejoin: round; transition: fill var(--dur-snap) var(--ease-out); }
.mw__sector text { font-family: var(--font-sans); fill: var(--ink); text-anchor: middle; dominant-baseline: central; pointer-events: none; }
.mw__sector.is-on path { fill: var(--accent-tint); stroke: var(--accent); stroke-width: 2; }
.mw__sector.is-on text { font-weight: 600; }
.mw__sector.is-dim text { fill: var(--ink-disabled); }
.mw.is-off text { fill: var(--ink-disabled); }
.mw.is-off .mw__sector.is-on path { fill: var(--surface-3); stroke: var(--ink-disabled); }
</style>
