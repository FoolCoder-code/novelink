<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { useLabel } from '@/i18n/label'
import {
  WINDOW,
  fisheyeGrowth,
  labelOpacity,
  moveSlot,
  type MonthSpec,
  ringFraction,
  sectorSpans,
  slotAt,
  slotDistance,
  stepMonth,
  wheelWindow,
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
const selected = ref(props.modelValue ?? 0)
const slot = ref(WINDOW / 2)
/** Degrees the ring is turned away from rest; a slide starts displaced and eases back to 0. */
const turn = ref(0)
/** True only while the ring eases back to rest, so the displacement itself is instant. */
const easing = ref(false)
/** Id of the latest slide, so a frame from an earlier slide cannot end a newer one. */
let slide = 0

watch(
  () => props.modelValue,
  (value) => {
    selected.value = value ?? 0
  },
)

const ring = computed(() => wheelWindow(count.value, selected.value, slot.value))
const selectedSlot = computed(() => ring.value.indexOf(selected.value))
const spans = computed(() => sectorSpans(ring.value.map((i) => props.months[i].days)))

const sectors = computed(() =>
  ring.value
    .map((month, k) => {
      const dist = slotDistance(count.value, k, selectedSlot.value)
      const { from, to } = spans.value[k]
      const a0 = -Math.PI / 2 + from * 2 * Math.PI
      const a1 = -Math.PI / 2 + to * 2 * Math.PI
      const outer = R_OUTER + fisheyeGrowth(dist)
      return { k, month, dist, opacity: labelOpacity(dist), ...sectorGeometry(a0, a1, outer) }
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

const itemId = (month: number) => `${id}-${month}`

const ringStyle = computed(() => ({
  transform: `rotate(${turn.value}deg)`,
  transformOrigin: `${CENTRE}px ${CENTRE}px`,
  transition: easing.value ? `transform ${SLIDE_MS}ms ease-out` : 'none',
}))

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function choose(month: number) {
  selected.value = month
  emit('update:modelValue', month)
}

/** Selects the month in a visible slot. The slot stays where it is. */
function pick(k: number) {
  const month = ring.value[k]
  slot.value = k
  choose(month)
}

function step(delta: number) {
  if (off.value) return
  const n = count.value
  const edge = n > WINDOW && (slot.value + delta < 0 || slot.value + delta >= WINDOW)
  slot.value = moveSlot(n, selectedSlot.value, delta)
  choose(stepMonth(selected.value, delta, n))
  if (edge && !reducedMotion()) {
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
/** Slot the pointer last was over. A drag across the seam slides the window instead of picking. */
let hit = -1

function slotUnder(e: PointerEvent) {
  const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
  return slotAt(spans.value, ringFraction(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2))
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
  const seam = count.value > WINDOW
  if (seam && hit === WINDOW - 1 && k === 0) step(1)
  else if (seam && hit === 0 && k === WINDOW - 1) step(-1)
  else pick(k)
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
    :aria-activedescendant="itemId(selected)"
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
        :id="itemId(s.month)"
        :key="s.k"
        class="mw__sector"
        role="radio"
        :aria-checked="s.month === selected"
        :aria-label="months[s.month].name"
        :data-slot="s.k"
        :class="{ 'is-on': s.k === selectedSlot, 'is-dim': s.k === selectedSlot && modelValue === null }"
      >
        <path :d="s.d" />
        <text :x="s.x" :y="s.y" :font-size="11 + Math.max(0, 2 - s.dist)" :opacity="s.opacity">{{ months[s.month].name }}</text>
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
