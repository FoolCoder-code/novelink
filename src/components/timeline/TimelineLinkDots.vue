<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { EffectiveEvent, EventSide } from '@/api/timeline'
import { useLabel } from '@/i18n/label'
import { useEventLinksStore } from '@/stores/eventLinks'

/**
 * Two link dots under the hovered or selected event's core, at its start and end. Dragging a dot onto another
 * event links that side to the target's nearer side. The keyboard way to link stays in the Links tab.
 */
const props = defineProps<{
  events: EffectiveEvent[]
  hoverId: string | null
  selectedId: string | null
  /** While an event is being created, moved or stretched, no dots show. */
  disabled: boolean
}>()

const label = useLabel()
const store = useEventLinksStore()
const rootEl = ref<HTMLElement | null>(null)

/** Diameter of a dot. It sits in the gap under a core, which is 10px between rows. */
const DOT_PX = 8
/** Dots of a short core never come closer than this, centre to centre, so they never overlap. */
const MIN_APART_PX = DOT_PX + 4
/** The dots stay this long after the pointer leaves the event, so it can reach them. */
const LINGER_MS = 300

interface Anchor {
  x: number
  y: number
  centre: number
}
interface Drag {
  fromId: string
  fromSide: EventSide
  x: number
  y: number
  target: { id: string; side: EventSide } | null
}

const lingering = ref<string | null>(null)
const drag = ref<Drag | null>(null)
const geometry = ref(0)
let overDot = false
let timer: ReturnType<typeof setTimeout> | undefined
let observer: MutationObserver | null = null

const linkable = (id: string) => {
  const item = props.events.find((e) => e.event.id === id)
  return !!item && item.source === 'own' && item.event.start !== null
}

watch(
  () => props.hoverId,
  (now, before) => {
    clearTimeout(timer)
    if (now === null && before) {
      lingering.value = before
      timer = setTimeout(() => !overDot && (lingering.value = null), LINGER_MS)
    } else lingering.value = null
  },
)

const shownId = computed(() => {
  if (drag.value) return drag.value.fromId
  if (props.disabled) return null
  const id = props.hoverId ?? lingering.value ?? props.selectedId
  return id && linkable(id) ? id : null
})

function chipOf(id: string): HTMLElement | null {
  const host = rootEl.value?.parentElement
  return host?.querySelector<HTMLElement>(`[data-event-id="${CSS.escape(id)}"]`) ?? null
}

/** Where an event's two dots go, relative to this layer, or null when its core is outside the viewport. */
function anchorsOf(id: string): Record<EventSide, Anchor> | null {
  void geometry.value
  const root = rootEl.value
  const chip = chipOf(id)
  const view = root?.parentElement?.querySelector<HTMLElement>('.tlv__viewport')
  if (!root || !chip || !view) return null
  const base = root.getBoundingClientRect()
  const bounds = view.getBoundingClientRect()
  // The core holds the event's time: the chip itself, or a card's rail.
  const r = (chip.querySelector('.tlv__rail') ?? chip).getBoundingClientRect()
  if (r.right < bounds.left || r.left > bounds.right) return null
  const centre = (r.left + r.right) / 2
  const y = r.bottom + 1 + DOT_PX / 2 - base.top
  const start = Math.min(r.left, centre - MIN_APART_PX / 2) - base.left
  const end = Math.max(r.right, centre + MIN_APART_PX / 2) - base.left
  return { start: { x: start, y, centre: centre - base.left }, end: { x: end, y, centre: centre - base.left } }
}

const dots = computed(() => {
  const id = shownId.value
  const a = id ? anchorsOf(id) : null
  if (!id || !a) return []
  return (['start', 'end'] as const).map((side) => ({ side, ...a[side], active: drag.value?.fromSide === side }))
})

const target = computed(() => {
  const t = drag.value?.target
  const a = t ? anchorsOf(t.id) : null
  return t && a ? { ...a[t.side], side: t.side } : null
})

const SIDE_WORDS = { start: ['開始', 'start'], end: ['結束', 'end'] } as const
const dropText = computed(() => {
  const d = drag.value
  if (!d?.target) return ''
  const [a, b] = [SIDE_WORDS[d.fromSide], SIDE_WORDS[d.target.side]]
  return label(`連結：${a[0]} → ${b[0]}`, `Link: ${a[1]} → ${b[1]}`)
})

/** The line from the dragged dot to the pointer, or to the target's side once over one. */
const line = computed(() => {
  const d = drag.value
  const from = dots.value.find((dot) => dot.side === d?.fromSide)
  if (!d || !from) return ''
  const base = rootEl.value?.getBoundingClientRect()
  const to = target.value ?? { x: d.x - (base?.left ?? 0), y: d.y - (base?.top ?? 0) }
  const dip = Math.max(from.y, to.y) + 16
  return `M ${from.x} ${from.y} C ${from.x} ${dip}, ${to.x} ${dip}, ${to.x} ${to.y}`
})

function onDotEnter() {
  overDot = true
  clearTimeout(timer)
}
function onDotLeave() {
  overDot = false
  if (drag.value) return
  timer = setTimeout(() => (lingering.value = null), LINGER_MS)
}

function onDotDown(event: PointerEvent, side: EventSide) {
  if (event.button !== 0 || !shownId.value) return
  drag.value = { fromId: shownId.value, fromSide: side, x: event.clientX, y: event.clientY, target: null }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', stop)
  window.addEventListener('keydown', onKey)
}

/** The event under the pointer, and its side nearer the pointer. */
function targetAt(x: number, y: number): Drag['target'] {
  const hit = document.elementFromPoint?.(x, y)?.closest<HTMLElement>('[data-event-id]')
  const id = hit?.dataset.eventId
  if (!hit || !id || id === drag.value?.fromId || !linkable(id) || !rootEl.value?.parentElement?.contains(hit)) return null
  const a = anchorsOf(id)
  const base = rootEl.value.getBoundingClientRect()
  return { id, side: a && x - base.left > a.start.centre ? 'end' : 'start' }
}

function onMove(event: PointerEvent) {
  const d = drag.value
  if (!d) return
  d.x = event.clientX
  d.y = event.clientY
  d.target = targetAt(event.clientX, event.clientY)
}

async function onUp(event: PointerEvent) {
  const d = drag.value
  if (d) d.target = targetAt(event.clientX, event.clientY)
  const t = d?.target
  stop()
  if (d && t) await store.create(d.fromId, d.fromSide, t.id, t.side)
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') stop()
}

function stop() {
  drag.value = null
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerup', onUp)
  window.removeEventListener('pointercancel', stop)
  window.removeEventListener('keydown', onKey)
}

onMounted(() => {
  const host = rootEl.value?.parentElement
  if (!host) return
  // Panning and zooming move the chips: place the dots again.
  observer = new MutationObserver((records) => {
    if (records.some((r) => !rootEl.value?.contains(r.target))) geometry.value++
  })
  observer.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] })
})

onBeforeUnmount(() => {
  observer?.disconnect()
  clearTimeout(timer)
  stop()
})
</script>

<template>
  <div ref="rootEl" class="tld" :class="{ 'tld--dragging': drag }" aria-hidden="true">
    <svg v-if="drag" class="tld__svg"><path class="tld__line" :d="line" /></svg>
    <span
      v-for="dot in dots"
      :key="dot.side"
      class="tld__dot"
      :class="[`tld__dot--${dot.side}`, { 'tld__dot--active': dot.active }]"
      :style="{ left: `${dot.x}px`, top: `${dot.y}px` }"
      :data-side="dot.side"
      :title="dot.side === 'start' ? label('拖曳以連結開始', 'Drag to link the start') : label('拖曳以連結結束', 'Drag to link the end')"
      @pointerenter="onDotEnter"
      @pointerleave="onDotLeave"
      @pointerdown.stop.prevent="onDotDown($event, dot.side)"
    />
    <template v-if="target">
      <span class="tld__dot tld__dot--target" :style="{ left: `${target.x}px`, top: `${target.y}px` }" />
      <span class="tld__drop" :style="{ left: `${target.x}px`, top: `${target.y + 8}px` }">{{ dropText }}</span>
    </template>
  </div>
</template>

<style scoped>
/* Over the events, under the axis. Only the dots take the pointer. */
.tld { position: absolute; inset: 0; z-index: 2; overflow: hidden; pointer-events: none; }
.tld--dragging { cursor: crosshair; }
.tld__svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.tld__line { fill: none; stroke: var(--accent); stroke-width: 1.5px; stroke-dasharray: 4 3; }
.tld__dot { position: absolute; box-sizing: border-box; width: 8px; height: 8px; margin: -4px 0 0 -4px; border: 1.5px solid var(--accent); border-radius: 50%; background: var(--surface-1); pointer-events: auto; cursor: crosshair; }
/* A bigger hit area than the dot it draws. */
.tld__dot::before { content: ''; position: absolute; inset: -5px; border-radius: 50%; }
.tld__dot:hover, .tld__dot--active, .tld__dot--target { background: var(--accent); }
.tld__dot--target { pointer-events: none; }
.tld__drop { position: absolute; transform: translateX(-50%); padding: 0 6px; border: 1px solid var(--accent); border-radius: 6px; background: var(--surface-3); box-shadow: var(--shadow-sm); color: var(--ink); font-size: 12px; line-height: 20px; white-space: nowrap; }
</style>
