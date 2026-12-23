<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { EventLink, EventSide } from '@/api/timeline'
import { linkPath, type LinkAnchor } from '@/timeline/linkPath'

/** Draws event links over the timeline's rows. Redraws when chips, ghosts or the viewport change. */
const props = defineProps<{
  links: EventLink[]
  /** The event being dragged. Its links follow the drag ghost, where it will land. */
  draggingId: string | null
}>()

const svgEl = ref<SVGSVGElement | null>(null)
const paths = ref<{ key: string; d: string }[]>([])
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
  const ghost = scroll.querySelector('.tlv__ghost--move')
  const elementOf = (id: string) => (id === props.draggingId && ghost ? ghost : chips.get(id))
  const anchor = (id: string, side: EventSide): LinkAnchor | null => {
    const el = elementOf(id)
    if (!el) return null
    const r = el.getBoundingClientRect()
    // A point's name sits right of its marker, outside the chip: a link from its end starts after the name.
    const right = Math.max(r.right, el.querySelector('.tlv__text')?.getBoundingClientRect().right ?? r.right)
    const x = (side === 'end' ? right : r.left) - bounds.left
    if (x < 0 || x > bounds.width) return null
    return { x, y: (r.top + r.bottom) / 2 - before.top, side }
  }

  paths.value = props.links.flatMap((link) => {
    const from = anchor(link.aEntryId, link.aSide)
    const to = anchor(link.bEntryId, link.bSide)
    return from && to ? [{ key: link.id, d: linkPath(from, to) }] : []
  })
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

watch(() => [props.links, props.draggingId], refresh, { flush: 'post' })
</script>

<template>
  <svg ref="svgEl" class="tll" aria-hidden="true" focusable="false">
    <path v-for="p in paths" :key="p.key" class="tll__link" :d="p.d" />
  </svg>
</template>

<style scoped>
/* Under the lanes, so an event's bar covers a link that reaches it and its name sits on top of the line. */
.tll { position: absolute; top: 0; left: 0; z-index: -1; overflow: hidden; pointer-events: none; }
.tll__link { fill: none; stroke: var(--accent); stroke-width: 1.5px; }
</style>
