<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { GraphDisplay } from '@/api/graph'
import { buildDrawPlan, nodeRadius, paint, type PlanEdge, type PlanNode } from '@/graph/drawPlan'
import { DEFAULT_VIEWPORT, fitView, hitTest, toWorld, zoomAt, type Viewport } from '@/graph/viewport'

const props = defineProps<{
  nodes: PlanNode[]
  edges: PlanEdge[]
  selectedId: string | null
  display: GraphDisplay
}>()

const emit = defineEmits<{
  select: [id: string | null]
  drag: [id: string, x: number, y: number]
  dragEnd: [id: string]
}>()

const WHEEL_STEP = 1.1
const DRAG_THRESHOLD = 3

interface Gesture {
  id: string | null
  startX: number
  startY: number
  lastX: number
  lastY: number
  moved: boolean
}

const wrap = ref<HTMLDivElement | null>(null)
const surface = ref<HTMLCanvasElement | null>(null)
const size = ref({ width: 0, height: 0 })
const view = ref<Viewport>({ ...DEFAULT_VIEWPORT })
let gesture: Gesture | null = null
let observer: ResizeObserver | null = null
let themeObserver: MutationObserver | null = null

const radius = computed(() => nodeRadius(props.display))

function localPoint(event: { clientX: number; clientY: number }) {
  const box = surface.value!.getBoundingClientRect()
  return { x: event.clientX - box.left, y: event.clientY - box.top }
}

function resolveColor(value: string): string {
  if (!value.startsWith('--')) return value
  const resolved = getComputedStyle(document.documentElement).getPropertyValue(value).trim()
  return resolved || 'CanvasText'
}

function draw() {
  const canvas = surface.value
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return
  const { width, height } = size.value
  const dpr = window.devicePixelRatio || 1
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const plan = buildDrawPlan(
    { nodes: props.nodes, edges: props.edges, selectedId: props.selectedId, display: props.display },
    view.value,
    size.value,
  )
  paint(ctx, plan, size.value, resolveColor)
}

function targets() {
  const r = radius.value
  return props.nodes.map((node) => ({ id: node.id, x: node.x, y: node.y, radius: r }))
}

function onPointerDown(event: PointerEvent) {
  const point = localPoint(event)
  const id = hitTest(targets(), point, view.value)
  gesture = { id, startX: point.x, startY: point.y, lastX: point.x, lastY: point.y, moved: false }
  surface.value?.setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  if (!gesture) return
  const point = localPoint(event)
  if (!gesture.moved && Math.hypot(point.x - gesture.startX, point.y - gesture.startY) > DRAG_THRESHOLD) {
    gesture.moved = true
  }
  if (gesture.moved) {
    if (gesture.id !== null) {
      const world = toWorld(point, view.value)
      emit('drag', gesture.id, world.x, world.y)
    } else {
      view.value = { ...view.value, panX: view.value.panX + point.x - gesture.lastX, panY: view.value.panY + point.y - gesture.lastY }
    }
  }
  gesture.lastX = point.x
  gesture.lastY = point.y
}

function onPointerUp() {
  if (!gesture) return
  const { id, moved } = gesture
  gesture = null
  if (id !== null && moved) emit('dragEnd', id)
  else if (id !== null) emit('select', id)
  else if (!moved) emit('select', null)
}

function onWheel(event: WheelEvent) {
  event.preventDefault()
  const factor = event.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP
  view.value = zoomAt(view.value, factor, localPoint(event))
}

function zoomBy(factor: number) {
  const { width, height } = size.value
  view.value = zoomAt(view.value, factor, { x: width / 2, y: height / 2 })
}

function fit() {
  view.value = fitView(
    props.nodes.map((node) => ({ x: node.x, y: node.y })),
    size.value.width,
    size.value.height,
  )
}

defineExpose({ zoomBy, fit })

watch(
  () => [props.nodes, props.edges, props.selectedId, props.display, view.value, size.value],
  () => draw(),
  { deep: true, flush: 'post' },
)

onMounted(() => {
  const el = wrap.value!
  size.value = { width: el.clientWidth, height: el.clientHeight }
  surface.value?.addEventListener('wheel', onWheel, { passive: false })
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => {
      size.value = { width: el.clientWidth, height: el.clientHeight }
    })
    observer.observe(el)
  }
  if (typeof MutationObserver !== 'undefined') {
    themeObserver = new MutationObserver(() => draw())
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  }
  draw()
})

onBeforeUnmount(() => {
  surface.value?.removeEventListener('wheel', onWheel)
  observer?.disconnect()
  themeObserver?.disconnect()
})
</script>

<template>
  <div ref="wrap" class="graph-canvas">
    <canvas
      ref="surface"
      aria-hidden="true"
      class="graph-canvas__surface"
      :style="{ width: `${size.width}px`, height: `${size.height}px` }"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="gesture = null"
    />
  </div>
</template>

<style scoped>
.graph-canvas {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--surface-1);
}

.graph-canvas__surface {
  display: block;
  touch-action: none;
  cursor: grab;
}

.graph-canvas__surface:active {
  cursor: grabbing;
}
</style>
