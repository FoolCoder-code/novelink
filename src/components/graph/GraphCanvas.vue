<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { GRAPH_SETTINGS_DEFAULTS, type GraphDisplay, type GraphForces } from '@/api/graph'
import { buildDrawPlan, nodeRadius, paint, type PlanEdge, type PlanNode } from '@/graph/drawPlan'
import type { Point } from '@/graph/layout'
import { SIM_MAX_FRAMES, Simulation, type MovedPoint } from '@/graph/physics'
import { DEFAULT_VIEWPORT, fitView, hitTest, toWorld, zoomAt, type Viewport } from '@/graph/viewport'

const props = defineProps<{
  nodes: PlanNode[]
  edges: PlanEdge[]
  selectedId: string | null
  display: GraphDisplay
  forces?: GraphForces
}>()

const emit = defineEmits<{
  select: [id: string | null]
  drag: [id: string, x: number, y: number]
  /** `pinned` is false when the released node was isolated and rejoins the forces. */
  dragEnd: [id: string, pinned: boolean]
  /** Unpinned nodes that the dragged node pulled along. Sent each frame while they move. */
  follow: [moves: MovedPoint[]]
  /** Final positions of the followers that moved, once the system rests. Persist these. */
  followEnd: [moves: MovedPoint[]]
}>()

const WHEEL_STEP = 1.1
const DRAG_THRESHOLD = 3
const REFERENCE_FRAME_MS = 1000 / 60
/** Steps per pointer move under reduced motion. They land at once with no animation. */
const REDUCED_STEPS = 30
const MOVE_EPSILON = 0.01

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

/** Positions the physics has moved. Drawn in place of the parent's positions until they catch up. */
const live = new Map<string, Point>()
let sim: Simulation | null = null
let startPositions = new Map<string, Point>()
let frameId: number | null = null
let lastFrame = 0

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

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

function placedNodes(): PlanNode[] {
  if (live.size === 0) return props.nodes
  return props.nodes.map((node) => {
    const at = live.get(node.id)
    return at ? { ...node, x: at.x, y: at.y } : node
  })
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
    { nodes: placedNodes(), edges: props.edges, selectedId: props.selectedId, display: props.display },
    view.value,
    size.value,
  )
  paint(ctx, plan, size.value, resolveColor)
}

function targets() {
  const r = radius.value
  return placedNodes().map((node) => ({ id: node.id, x: node.x, y: node.y, radius: r }))
}

function startSimulation(): Simulation {
  const nodes = placedNodes()
  startPositions = new Map(nodes.map((node) => [node.id, { x: node.x, y: node.y }]))
  lastFrame = 0
  return new Simulation(
    nodes.map((node) => ({ id: node.id, x: node.x, y: node.y, pinned: !!node.pinned })),
    props.edges.map((edge) => ({ source: edge.sourceId, target: edge.targetId })),
    props.forces ?? GRAPH_SETTINGS_DEFAULTS.forces,
  )
}

function dragNode(id: string, world: Point) {
  sim ??= startSimulation()
  sim.drag(id, world.x, world.y)
  live.set(id, { x: world.x, y: world.y })
  emit('drag', id, world.x, world.y)
  if (prefersReducedMotion()) {
    sim.advance(REDUCED_STEPS)
    publish()
  } else {
    requestTick()
  }
}

/** Returns whether the released node stays pinned. */
function releaseSimulation(id: string | null): boolean {
  if (!sim) return true
  sim.release()
  const pinned = id === null || sim.isPinned(id)
  if (prefersReducedMotion()) {
    sim.advance(SIM_MAX_FRAMES)
    publish()
    finishSimulation()
  } else {
    requestTick()
  }
  return pinned
}

function requestTick() {
  if (frameId === null) frameId = requestAnimationFrame(tick)
}

function tick(now: number) {
  frameId = null
  if (!sim) return
  const dt = lastFrame ? (now - lastFrame) / REFERENCE_FRAME_MS : 1
  lastFrame = now
  const active = sim.step(dt)
  publish()
  if (active) requestTick()
  else finishSimulation()
}

function publish() {
  if (!sim) return
  const moves = sim.movedPoints()
  for (const move of moves) live.set(move.id, { x: move.x, y: move.y })
  draw()
  emit('follow', moves)
}

function finishSimulation() {
  if (!sim) return
  const moves = sim.movedPoints().filter((move) => {
    const from = startPositions.get(move.id)
    return !from || Math.hypot(move.x - from.x, move.y - from.y) > MOVE_EPSILON
  })
  sim = null
  startPositions = new Map()
  emit('followEnd', moves)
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
      dragNode(gesture.id, toWorld(point, view.value))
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
  if (id !== null && moved) emit('dragEnd', id, releaseSimulation(id))
  else if (id !== null) emit('select', id)
  else if (!moved) emit('select', null)
}

function onPointerCancel() {
  const { id = null, moved = false } = gesture ?? {}
  gesture = null
  if (id !== null && moved) emit('dragEnd', id, releaseSimulation(id))
  else releaseSimulation(null)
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
    placedNodes().map((node) => ({ x: node.x, y: node.y })),
    size.value.width,
    size.value.height,
  )
}

/** Pans so the node sits at the centre of the canvas. The zoom stays as it is. */
function centerOn(id: string) {
  const node = placedNodes().find((item) => item.id === id)
  if (!node) return
  const { width, height } = size.value
  view.value = { ...view.value, panX: width / 2 - node.x * view.value.zoom, panY: height / 2 - node.y * view.value.zoom }
}

defineExpose({ zoomBy, fit, centerOn })

watch(
  () => [props.nodes, props.edges, props.selectedId, props.display, view.value, size.value],
  () => draw(),
  { deep: true, flush: 'post' },
)

/** Parent positions that arrive after a drag supersede the live overlay. Mid-drag updates keep it. */
watch(
  () => props.nodes,
  () => {
    if (!sim) live.clear()
  },
  { flush: 'sync' },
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
  if (frameId !== null) cancelAnimationFrame(frameId)
  frameId = null
  sim = null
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
      @pointercancel="onPointerCancel"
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
