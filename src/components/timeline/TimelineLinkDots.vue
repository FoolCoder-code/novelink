<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { EffectiveEvent, EventSide } from '@/api/timeline'
import { useLabel } from '@/i18n/label'
import { useEventLinksStore } from '@/stores/eventLinks'
import { DOT_OUT_PX } from '@/timeline/linkGeometry'

/**
 * A pair of link dots that slide out from behind the hovered event's core, one past its start and one past its end.
 * Dragging a dot onto another event links that side to the target's nearer side. The keyboard way to link stays in
 * the Links tab.
 */
const props = defineProps<{
  events: EffectiveEvent[]
  hoverId: string | null
  /** While an event is being created, moved or stretched, no dots show. */
  disabled: boolean
  /** How far each event's dots have slid out, 0 to 1. */
  slides: Record<string, number>
}>()
const emit = defineEmits<{
  /** The events whose dots should be out. */
  out: [ids: string[]]
}>()

const label = useLabel()
const store = useEventLinksStore()
const rootEl = ref<HTMLElement | null>(null)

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
  const id = props.hoverId ?? lingering.value
  return id && linkable(id) ? id : null
})

const outIds = computed(() => [shownId.value, drag.value?.target?.id ?? null].filter((id): id is string => id !== null))
watch(outIds, (ids, before) => ids.join() !== before?.join() && emit('out', ids), { immediate: true })

function chipOf(id: string): HTMLElement | null {
  const host = rootEl.value?.parentElement
  return host?.querySelector<HTMLElement>(`[data-event-id="${CSS.escape(id)}"]`) ?? null
}

/**
 * Where an event's two dots are, relative to this layer: at the middle of its core's sides, slid out by `slide`.
 * Null when its core is outside the viewport.
 */
function anchorsOf(id: string, slide = props.slides[id] ?? 0): Record<EventSide, Anchor> | null {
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
  const y = (r.top + r.bottom) / 2 - base.top
  const centre = (r.left + r.right) / 2 - base.left
  const out = DOT_OUT_PX * slide
  return { start: { x: r.left - out - base.left, y, centre }, end: { x: r.right + out - base.left, y, centre } }
}

/** Every pair that is out or on its way, faded in as it slides. */
const dots = computed(() =>
  Object.entries(props.slides).flatMap(([id, slide]) => {
    const a = anchorsOf(id, slide)
    if (!a) return []
    return (['start', 'end'] as const).map((side) => ({
      key: `${id}:${side}`,
      id,
      side,
      ...a[side],
      opacity: Math.min(1, slide * 1.5),
      own: id === shownId.value,
      active: drag.value?.fromId === id && drag.value.fromSide === side,
    }))
  }),
)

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

/** The line from the dragged dot to the pointer, or to the target's side once over one. It leaves its side outward. */
const line = computed(() => {
  const d = drag.value
  const from = d && anchorsOf(d.fromId)?.[d.fromSide]
  if (!d || !from) return ''
  const base = rootEl.value?.getBoundingClientRect()
  const to = target.value ?? { x: d.x - (base?.left ?? 0), y: d.y - (base?.top ?? 0) }
  const reach = Math.max(20, Math.abs(to.x - from.x) / 2)
  const dir = d.fromSide === 'start' ? -1 : 1
  return `M ${from.x} ${from.y} C ${from.x + dir * reach} ${from.y}, ${to.x} ${to.y}, ${to.x} ${to.y}`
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

function onDotDown(event: PointerEvent, id: string, side: EventSide) {
  if (event.button !== 0 || id !== shownId.value) return
  drag.value = { fromId: id, fromSide: side, x: event.clientX, y: event.clientY, target: null }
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
      :key="dot.key"
      class="tld__dot"
      :class="[`tld__dot--${dot.side}`, { 'tld__dot--active': dot.active, 'tld__dot--own': dot.own }]"
      :style="{ left: `${dot.x}px`, top: `${dot.y}px`, opacity: dot.opacity }"
      :data-side="dot.side"
      :data-event="dot.id"
      :title="dot.side === 'start' ? label('拖曳以連結開始', 'Drag to link the start') : label('拖曳以連結結束', 'Drag to link the end')"
      @pointerenter="onDotEnter"
      @pointerleave="onDotLeave"
      @pointerdown.stop.prevent="onDotDown($event, dot.id, dot.side)"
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
.tld__dot { position: absolute; box-sizing: border-box; width: 8px; height: 8px; margin: -4px 0 0 -4px; border: 1.5px solid var(--accent); border-radius: 50%; background: var(--surface-1); cursor: crosshair; }
.tld__dot--own { pointer-events: auto; }
/* A bigger hit area than the dot it draws, kept off the core's 8px resize handle. */
.tld__dot::before { content: ''; position: absolute; inset: -6px; border-radius: 50%; }
.tld__dot:hover, .tld__dot--active, .tld__dot--target { background: var(--accent); }
.tld__dot--target { pointer-events: none; }
.tld__drop { position: absolute; transform: translateX(-50%); padding: 0 6px; border: 1px solid var(--accent); border-radius: 6px; background: var(--surface-3); box-shadow: var(--shadow-sm); color: var(--ink); font-size: 12px; line-height: 20px; white-space: nowrap; }
</style>
