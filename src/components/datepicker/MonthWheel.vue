<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useLabel } from '@/i18n/label'
import {
  FISH_MAX,
  fisheyeGrowth,
  labelOpacity,
  pointerOffset,
  type MonthSpec,
  sliceCount,
  sliceOffset,
  stepsBetween,
  wrapIndex,
} from './logic'

const props = defineProps<{
  months: MonthSpec[]
  /** Zero-based month index. Empty shows the first month, dimmed. */
  modelValue: number | null
  disabled?: boolean
  locked?: boolean
  /** Element whose right edge the half disc docks to. Without it the wheel is drawn in place, whole. */
  dockTo?: HTMLElement | null
  /** Docked: the element whose visible middle the disc centres on. Unset docks it at the target's bottom. */
  dockRow?: HTMLElement | null
  /** The wheel's name, when two wheels show at once. */
  name?: string
}>()

const emit = defineEmits<{ 'update:modelValue': [value: number] }>()
const label = useLabel()

const CENTRE = 110
const R_INNER = 50
const R_OUTER = 90
const R_HIT = R_OUTER + FISH_MAX
/** Wheel events closer together than this are one step. */
const WHEEL_COOLDOWN_MS = 60

const dial = ref<SVGSVGElement>()
const count = computed(() => props.months.length)
const slices = computed(() => sliceCount(count.value))
const off = computed(() => Boolean(props.disabled || props.locked))
/** Months turned through, unbounded. The selected month is this modulo the month count. */
const pos = ref(0)
const month = computed(() => wrapIndex(pos.value, count.value))
const turn = computed(() => (pos.value * 360) / slices.value)
let lastStep = Number.NEGATIVE_INFINITY

watch(
  () => props.modelValue,
  (value) => {
    const next = value ?? 0
    if (next !== month.value) pos.value += stepsBetween(month.value, next, count.value)
  },
  { immediate: true },
)

const sectors = computed(() =>
  Array.from({ length: slices.value }, (_, k) => {
    const offset = sliceOffset(count.value, pos.value, k)
    const dist = Math.abs(offset)
    const step = (2 * Math.PI) / slices.value
    const centre = Math.PI - k * step
    const outer = R_OUTER + fisheyeGrowth(dist)
    const name = props.months[wrapIndex(pos.value + offset, count.value)].name
    return { k, name, dist, opacity: labelOpacity(dist), ...sectorGeometry(centre - step / 2, centre + step / 2, outer) }
  })
    // The selected sector is drawn last so its outline is complete.
    .sort((a, b) => b.dist - a.dist),
)

/** Annular wedge from angle a0 to a1, with the label point at its middle. */
function sectorGeometry(a0: number, a1: number, outer: number) {
  const P = (r: number, t: number) => `${(CENTRE + r * Math.cos(t)).toFixed(2)} ${(CENTRE + r * Math.sin(t)).toFixed(2)}`
  const mid = (a0 + a1) / 2
  const rl = (R_INNER + outer) / 2
  return {
    d: `M${P(outer, a0)}A${outer} ${outer} 0 0 1 ${P(outer, a1)}L${P(R_INNER, a1)}A${R_INNER} ${R_INNER} 0 0 0 ${P(R_INNER, a0)}Z`,
    x: (CENTRE + rl * Math.cos(mid)).toFixed(2),
    y: (CENTRE + rl * Math.sin(mid)).toFixed(2),
  }
}


/** The disc turns clockwise as the month advances, so the labels turn back to stay upright. */
const ringStyle = computed(() => ({ transform: `rotate(${turn.value}deg)`, transformOrigin: `${CENTRE}px ${CENTRE}px` }))
const labelStyle = (s: { x: string; y: string }) => ({ transform: `rotate(${-turn.value}deg)`, transformOrigin: `${s.x}px ${s.y}px` })

function select(delta: number) {
  if (off.value || delta === 0) return
  pos.value += delta
  emit('update:modelValue', month.value)
}

/** Click selects the slice under the pointer and turns it to the 9 o'clock position. */
function onClick(e: MouseEvent) {
  const r = dial.value!.getBoundingClientRect()
  select(pointerOffset(count.value, Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2)))
}

/** Wheel down is the next month, wheel up the previous one. The page behind the disc does not scroll. */
function onWheel(e: WheelEvent) {
  e.preventDefault()
  if (e.deltaY === 0 || Date.now() - lastStep < WHEEL_COOLDOWN_MS) return
  lastStep = Date.now()
  select(Math.sign(e.deltaY))
}

const anchor = ref<DOMRect | null>(null)
const row = ref<DOMRect | null>(null)
/** The box the row scrolls in, which may cut it off above the target's own edges. */
const box = ref<DOMRect | null>(null)
let observer: ResizeObserver | undefined

function scroller(el: HTMLElement): HTMLElement | null {
  for (let up = el.parentElement; up; up = up.parentElement) {
    const overflow = getComputedStyle(up).overflowY
    if (overflow === 'auto' || overflow === 'scroll') return up
  }
  return null
}

function measure() {
  anchor.value = props.dockTo?.getBoundingClientRect() ?? null
  row.value = props.dockRow?.getBoundingClientRect() ?? null
  box.value = (props.dockRow && scroller(props.dockRow)?.getBoundingClientRect()) || null
}

/**
 * Docked, the disc's centre sits on the target's left edge. Only the left half shows. With a row, the centre is the
 * middle of the part of the row inside the target, and the disc hides while the row is scrolled out of it.
 */
const dockStyle = computed(() => {
  const dock = anchor.value
  if (!props.dockTo || !dock) return undefined
  const left = `${dock.left - CENTRE}px`
  const r = row.value
  if (!props.dockRow || !r) return { left, top: `${dock.bottom - 2 * CENTRE}px` }
  const top = Math.max(r.top, dock.top, box.value?.top ?? -Infinity)
  const bottom = Math.min(r.bottom, dock.bottom, box.value?.bottom ?? Infinity)
  if (bottom <= top) return { left, top: `${r.top}px`, visibility: 'hidden' as const }
  return { left, top: `${(top + bottom) / 2 - CENTRE}px` }
})

watch(
  () => [props.dockTo, props.dockRow] as const,
  (els) => {
    observer?.disconnect()
    measure()
    if (typeof ResizeObserver === 'undefined') return
    for (const el of els) {
      if (!el) continue
      observer ??= new ResizeObserver(measure)
      observer.observe(el)
    }
  },
  { immediate: true },
)

onMounted(() => {
  dial.value!.addEventListener('wheel', onWheel, { passive: false })
  window.addEventListener('resize', measure)
  window.addEventListener('scroll', measure, true)
  // The row settles once the panel around it has laid out.
  requestAnimationFrame(measure)
})

onBeforeUnmount(() => {
  dial.value!.removeEventListener('wheel', onWheel)
  window.removeEventListener('resize', measure)
  window.removeEventListener('scroll', measure, true)
  observer?.disconnect()
})
</script>

<template>
  <Teleport to="body" :disabled="!dockTo">
    <svg
      ref="dial"
      class="mw"
      :class="{ 'is-off': off, 'is-docked': dockTo }"
      :style="dockStyle"
      viewBox="0 0 220 220"
      role="radiogroup"
      :aria-label="name ?? label('月', 'Month')"
      :aria-disabled="off"
      @click="onClick"
    >
      <circle class="mw__disc" :cx="CENTRE" :cy="CENTRE" :r="R_HIT" />
      <circle v-if="dockTo" class="mw__back" :cx="CENTRE" :cy="CENTRE" :r="R_HIT" />
      <g class="mw__ring" :style="ringStyle">
        <g
          v-for="s in sectors"
          :key="s.k"
          class="mw__sector"
          role="radio"
          :aria-checked="s.dist === 0"
          :aria-label="s.name"
          :data-slot="s.k"
          :class="{ 'is-on': s.dist === 0, 'is-dim': s.dist === 0 && modelValue === null }"
        >
          <path :d="s.d" />
          <text :x="s.x" :y="s.y" :font-size="s.dist === 0 ? 13 : 11" :opacity="s.opacity" :style="labelStyle(s)">{{ s.name }}</text>
        </g>
      </g>
    </svg>
  </Teleport>
</template>

<style scoped>
.mw { width: 220px; height: 220px; flex: none; pointer-events: none; user-select: none; }
.mw.is-docked { position: fixed; z-index: 20; clip-path: inset(0 50% 0 0); }
.mw__back { fill: var(--surface-2); stroke: var(--border); stroke-width: 1; pointer-events: none; }
.mw__disc { fill: transparent; pointer-events: all; cursor: pointer; }
.mw.is-off .mw__disc { cursor: default; }
.mw__ring, .mw__sector text { transition: transform 160ms ease-out; }
.mw__sector path { fill: var(--surface-0); stroke: var(--surface-2); stroke-width: 3; stroke-linejoin: round; transition: fill var(--dur-snap) var(--ease-out); }
.mw__sector text { font-family: var(--font-sans); fill: var(--ink); text-anchor: middle; dominant-baseline: central; pointer-events: none; }
.mw__sector.is-on path { fill: var(--accent-tint); stroke: var(--accent); stroke-width: 2; }
.mw__sector.is-on text { font-weight: 600; }
.mw__sector.is-dim text { fill: var(--ink-disabled); }
.mw.is-off text { fill: var(--ink-disabled); }
.mw.is-off .mw__sector.is-on path { fill: var(--surface-3); stroke: var(--ink-disabled); }
@media (prefers-reduced-motion: reduce) {
  .mw__ring, .mw__sector text { transition: none; }
}
</style>
