<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import type { EventLink, EventSide } from '@/api/timeline'
import { linkPath, type LinkAnchor } from '@/timeline/linkPath'
import { DOT_OUT_PX, TURN_PX } from '@/timeline/linkGeometry'

/** Draws event links over the timeline's rows. Redraws when chips, ghosts or the viewport change. */
const props = withDefaults(defineProps<{
  links: EventLink[]
  /** The event being dragged. Its links follow the drag ghost, where it will land. */
  draggingId: string | null
  /** The selected event, when it has links: its links are drawn over the events and the others fade. */
  focusId?: string | null
  /** How far each event's link dots have slid out: a link at that event ends on its dot. */
  slides?: Record<string, number>
  /** A link at an end with a name beside it turns before the name; otherwise it runs under it. */
  turnAtName?: boolean
  /** A link left out for now: a drag is showing that releasing removes it. */
  hideId?: string | null
  /** A link not made yet, previewed in the Links tab: drawn as a ghost. */
  ghost?: Omit<EventLink, 'id'> | null
}>(), { focusId: null, slides: () => ({}), turnAtName: true, hideId: null, ghost: null })

const svgEl = ref<SVGSVGElement | null>(null)
const paths = ref<{ key: string; d: string; focus: boolean; ghost?: boolean }[]>([])
/** Names a raised link must not cross when links run under names: cut out of the lines. */
const names = ref<{ x: number; y: number; w: number; h: number }[]>([])
const maskId = `tll-names-${useId()}`
let observer: MutationObserver | null = null
let sizer: ResizeObserver | null = null

/** Draws each link between its two sides. A link with an end outside the viewport or no chip is hidden. */
function refresh() {
  const svg = svgEl.value
  const scroll = svg?.parentElement
  const view = scroll?.querySelector<HTMLElement>('.tlv__viewport')
  if (!svg || !scroll || !view) {
    paths.value = []
    return
  }
  const before = svg.getBoundingClientRect()
  const bounds = view.getBoundingClientRect()
  svg.style.left = `${(parseFloat(svg.style.left) || 0) + bounds.left - before.left}px`
  svg.style.width = `${bounds.width}px`
  svg.style.height = `${scroll.offsetHeight}px`

  const chips = new Map<string, Element>()
  for (const el of scroll.querySelectorAll<HTMLElement>('[data-event-id]')) chips.set(el.dataset.eventId ?? '', el)
  // A merged event's link joins its group.
  for (const el of scroll.querySelectorAll<HTMLElement>('[data-event-ids]')) for (const id of (el.dataset.eventIds ?? '').split(' ')) chips.set(id, el)
  const ghost = scroll.querySelector('.tlv__ghost--move')
  const elementOf = (id: string) => (id === props.draggingId && ghost ? ghost : chips.get(id))
  const anchor = (id: string, side: EventSide, ghost = false): LinkAnchor | null => {
    const el = elementOf(id)
    if (!el) return null
    // Links join the middle of the event's sides: its core, a card (not the rail along its bottom), or a group's beam.
    const r = (el.querySelector('.tlv__beam') ?? el).getBoundingClientRect()
    const out = DOT_OUT_PX * (props.slides?.[id] ?? 0)
    // A side outside the view still anchors: the line runs off the edge, where the layer cuts it, so a link (or a
    // preview) to an event partly or wholly out of sight still shows which way it goes.
    const x = (side === 'end' ? r.right + out : r.left - out) - bounds.left
    const top = r.top - before.top
    const bottom = r.bottom - before.top
    // A name beside the end: the link turns in the room left before it. A ghost has no room made for it unless a real
    // link already ends there, so it runs under the name.
    const roomy = !ghost || linkedEnds.has(id)
    const turn = props.turnAtName && roomy && side === 'end' && el.querySelector('.tlv__tag') ? TURN_PX : undefined
    return { x, y: (top + bottom) / 2, top, bottom, side, turn }
  }

  // Raised over the events, a link that runs under names would cross them: cut the names out of it.
  names.value = props.focusId && !props.turnAtName
    ? [...scroll.querySelectorAll('.tlv__tag')].map((tag) => {
      const r = tag.getBoundingClientRect()
      return { x: r.left - before.left, y: r.top - before.top, w: r.width, h: r.height }
    })
    : []
  const preview = props.ghost ? [{ ...props.ghost, id: '' }] : []
  const linkedEnds = new Set(props.links.flatMap((l) => [l.aSide === 'end' ? l.aEntryId : '', l.bSide === 'end' ? l.bEntryId : '']))
  paths.value = [...props.links, ...preview].flatMap((link) => {
    if (link.id && link.id === props.hideId) return []
    // Two events merged into one group: the link would join the group to itself.
    if (elementOf(link.aEntryId) === elementOf(link.bEntryId)) return []
    const isGhost = link.id === ''
    const from = anchor(link.aEntryId, link.aSide, isGhost)
    const to = anchor(link.bEntryId, link.bSide, isGhost)
    const focus = props.focusId != null && (link.aEntryId === props.focusId || link.bEntryId === props.focusId)
    return from && to ? [{ key: link.id || 'ghost', d: linkPath(from, to), focus, ghost: isGhost }] : []
  })
  // The focused links last, so they are drawn over the faded ones.
  paths.value.sort((a, b) => Number(a.focus) - Number(b.focus))
}

onMounted(() => {
  refresh()
  const host = svgEl.value?.parentElement
  if (!host) return
  observer = new MutationObserver((records) => {
    if (records.some((r) => !svgEl.value?.contains(r.target))) refresh()
  })
  observer.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] })
  if (typeof ResizeObserver !== 'undefined') {
    sizer = new ResizeObserver(refresh)
    sizer.observe(host)
  }
  window.addEventListener('resize', refresh)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  sizer?.disconnect()
  window.removeEventListener('resize', refresh)
})

watch(() => [props.links, props.draggingId, props.focusId, props.slides, props.turnAtName, props.hideId, props.ghost], refresh, { flush: 'post' })
</script>

<template>
  <svg ref="svgEl" class="tll" :class="{ 'tll--focus': focusId }" aria-hidden="true" focusable="false">
    <mask v-if="names.length" :id="maskId" maskUnits="userSpaceOnUse">
      <rect class="tll__mask-keep" x="0" y="0" width="100%" height="100%" />
      <rect v-for="(n, i) in names" :key="i" class="tll__mask-cut" :x="n.x" :y="n.y" :width="n.w" :height="n.h" rx="6" />
    </mask>
    <g :mask="names.length ? `url(#${maskId})` : undefined">
      <path v-for="p in paths" :key="p.key" class="tll__link" :class="{ 'tll__link--focus': p.focus, 'tll__link--ghost': p.ghost }" :d="p.d" />
    </g>
  </svg>
</template>

<style scoped>
/* Under the lanes, so an event's bar covers a link that reaches it and its name sits on top of the line. */
.tll { position: absolute; top: 0; left: 0; z-index: -1; overflow: hidden; pointer-events: none; }
.tll__link { fill: none; stroke: var(--accent); stroke-width: 1.5px; }
/* With a linked event selected, its links go over the events, under the axis, and the other links fade. */
.tll--focus { z-index: 2; }
.tll--focus .tll__link:not(.tll__link--focus) { opacity: 0.25; }
.tll__link--focus { stroke-width: 2px; }
/* A link only being considered: a faint dash, so it reads as not made yet. */
.tll__link.tll__link--ghost { stroke-dasharray: 5 4; opacity: 0.7; }
/* Mask luminance: white keeps the line, black cuts it. */
.tll__mask-keep { fill: white; }
.tll__mask-cut { fill: black; }
</style>
