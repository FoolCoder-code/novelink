<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { GraphDisplay } from '@/api/graph'
import { buildDrawPlan, paint, paintFlow, splitPlan, type EdgeCommand, type FlowPhases, type PlanEdge, type PlanNode } from '@/graph/drawPlan'
import type { Point } from '@/graph/layout'
import { nodeRadius, screenSizes } from '@/graph/scale'
import { DEFAULT_VIEWPORT, fitView, hitTest, toWorld, wheelFactor, zoomAt, type Viewport } from '@/graph/viewport'

const props = defineProps<{
  nodes: PlanNode[]
  edges: PlanEdge[]
  selectedId: string | null
  /** Relations per entry in the whole graph, the hidden ones too. They decide the sizes. */
  degrees: Map<string, number>
  display: GraphDisplay
  /** Saves power: the arrows of the hovered or selected node stand still. */
  still?: boolean
}>()

const emit = defineEmits<{
  select: [id: string | null]
  drag: [id: string, at: Point]
  dragEnd: [id: string]
  /** The view changed, by the user or by an animation. Sent each frame while it moves. */
  viewChange: [view: Viewport]
}>()

const DRAG_THRESHOLD = 5
const REFERENCE_FRAME_MS = 1000 / 60
/** Share of the way to the fitting view that the view moves in one frame while the graph grows. */
const TRACK_EASE = 0.12
/** A new graph appears within about a second, but never more nodes than this in one frame. */
const REVEAL_FRAMES = 60
const REVEAL_MAX = 50
const VIEW_ANIM_MS = 260
const WHEEL_ANIM_MS = 140
const FOCUS_ANIM_MS = 140
/** A pan glides on only when the pointer still moved this shortly before it let go. */
const GLIDE_WITHIN_MS = 100
const GLIDE_FRICTION = 0.9
const GLIDE_MIN_SPEED = 0.02

interface Gesture {
  id: string | null
  startX: number
  startY: number
  lastX: number
  lastY: number
  lastTime: number
  /** Pan speed in pixels per millisecond. */
  speedX: number
  speedY: number
  moved: boolean
}

const wrap = ref<HTMLDivElement | null>(null)
/** Three layers: the grid and the relations, the moving arrows, the nodes and all names. */
const surface = ref<HTMLCanvasElement | null>(null)
const flowLayer = ref<HTMLCanvasElement | null>(null)
const front = ref<HTMLCanvasElement | null>(null)
const size = ref({ width: 0, height: 0 })
const view = ref<Viewport>({ ...DEFAULT_VIEWPORT })
const hovered = ref<string | null>(null)
let gesture: Gesture | null = null
let observer: ResizeObserver | null = null
let themeObserver: MutationObserver | null = null

/** Positions of a graph that moves. Drawn in place of the parent's until it sends new nodes. */
let live: Map<string, Point> | null = null
/** The dragged node stays under the pointer, and does not wait for the next step. */
let held: { id: string; at: Point } | null = null
/** Nodes of a new graph that have not appeared yet, the next one last. */
let unseen: string[] = []
let unseenIds = new Set<string>()
let revealPerFrame = 0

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
  if (!live && !held) return props.nodes
  return props.nodes.map((node) => {
    const at = held?.id === node.id ? held.at : live?.get(node.id)
    return at ? { ...node, x: at.x, y: at.y } : node
  })
}

function seenNodes(): PlanNode[] {
  const nodes = placedNodes()
  return unseen.length > 0 ? nodes.filter((node) => !unseenIds.has(node.id)) : nodes
}

let frame: number | null = null

/** Draws once in the next frame, however many things ask for it. */
function requestDraw() {
  frame ??= requestAnimationFrame(() => {
    frame = null
    if (unseen.length > 0) {
      for (const id of unseen.splice(-revealPerFrame)) unseenIds.delete(id)
      requestDraw()
    }
    if (tracking) follow()
    draw()
  })
}

/** The context of one layer, at the size of the view. */
function layer(canvas: HTMLCanvasElement | null): CanvasRenderingContext2D | null {
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return null
  const dpr = window.devicePixelRatio || 1
  const [w, h] = [Math.round(size.value.width * dpr), Math.round(size.value.height * dpr)]
  // Setting the size throws the canvas away, even when it is the same.
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  return ctx
}

function draw() {
  const back = layer(surface.value)
  const top = layer(front.value)
  if (!back || !top) return
  const plan = splitPlan(
    buildDrawPlan(
      {
        nodes: seenNodes(),
        edges: props.edges,
        selectedId: props.selectedId,
        hoveredId: hovered.value,
        focusId: focusId.value,
        focusStrength: focusStrength.value,
        flow: !props.still && !prefersReducedMotion(),
        degrees: props.degrees,
        display: props.display,
      },
      view.value,
      size.value,
    ),
  )
  paint(back, plan.back, size.value, resolveColor)
  paint(top, plan.front, size.value, resolveColor)
  flowing = plan.back.filter((command): command is EdgeCommand => command.op === 'edge' && command.flows)
  if (flowing.length > 0) flowFrame ??= requestAnimationFrame(flow)
  else layer(flowLayer.value)?.clearRect(0, 0, size.value.width, size.value.height)
}

/** The relations that arrows travel on, as they were drawn last. */
let flowing: EdgeCommand[] = []
let flowFrame: number | null = null
/** Each arrow's place along its relation, carried from frame to frame. */
const phases: FlowPhases = new Map()
let lastFlow: number | null = null

/** Moves only the arrows. The rest of the graph is not drawn again for them. */
function flow(now: number) {
  flowFrame = null
  if (flowing.length === 0) {
    lastFlow = null
    return
  }
  // A long gap, as after the tab was hidden, moves the arrows by one frame only, not by the whole gap.
  const dt = lastFlow === null ? 0 : Math.min(0.1, (now - lastFlow) / 1000)
  lastFlow = now
  const ctx = layer(flowLayer.value)
  if (!ctx) return
  paintFlow(ctx, flowing, now / 1000, size.value, resolveColor, phases, dt)
  flowFrame = requestAnimationFrame(flow)
}

/** The neighborhood that stays bright. It lags the pointer on the way out, so the rest fades back in. */
const focusId = ref<string | null>(props.selectedId)
const focusStrength = ref(props.selectedId ? 1 : 0)
let focusAnim: number | null = null

/** Fades the rest of the graph out when something gets the focus, and back in when it loses it. */
function moveFocus(next: string | null) {
  if (focusAnim !== null) cancelAnimationFrame(focusAnim)
  focusAnim = null
  if (next !== null) focusId.value = next
  const goal = next === null ? 0 : 1
  const from = focusStrength.value
  const land = () => {
    focusStrength.value = goal
    if (next === null) focusId.value = null
  }
  if (from === goal || prefersReducedMotion()) return land()
  const start = performance.now()
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / FOCUS_ANIM_MS))
    focusStrength.value = from + (goal - from) * t
    focusAnim = t < 1 ? requestAnimationFrame(step) : null
    if (t === 1) land()
  }
  focusAnim = requestAnimationFrame(step)
}

watch(() => hovered.value ?? props.selectedId, moveFocus)

function targets() {
  const r = screenSizes(view.value.zoom, props.display).radius
  return seenNodes().map((node) => ({ id: node.id, x: node.x, y: node.y, radius: nodeRadius(r, props.degrees.get(node.id) ?? 0) }))
}

function onPointerDown(event: PointerEvent) {
  tracking = false
  centred = null
  stopViewAnim()
  const point = localPoint(event)
  const id = hitTest(targets(), point, view.value)
  if (id !== null) stopSlide()
  gesture = { id, startX: point.x, startY: point.y, lastX: point.x, lastY: point.y, lastTime: event.timeStamp, speedX: 0, speedY: 0, moved: false }
  surface.value?.setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  if (!gesture) {
    hovered.value = hitTest(targets(), localPoint(event), view.value)
    return
  }
  const point = localPoint(event)
  if (!gesture.moved && Math.hypot(point.x - gesture.startX, point.y - gesture.startY) > DRAG_THRESHOLD) {
    gesture.moved = true
  }
  if (!gesture.moved) return
  if (gesture.id !== null) {
    held = { id: gesture.id, at: toWorld(point, view.value) }
    emit('drag', gesture.id, held.at)
    requestDraw()
  } else {
    const [dx, dy] = [point.x - gesture.lastX, point.y - gesture.lastY]
    const ms = Math.max(1, event.timeStamp - gesture.lastTime)
    gesture.speedX += (dx / ms - gesture.speedX) * 0.5
    gesture.speedY += (dy / ms - gesture.speedY) * 0.5
    view.value = { ...view.value, panX: view.value.panX + dx, panY: view.value.panY + dy }
  }
  gesture.lastX = point.x
  gesture.lastY = point.y
  gesture.lastTime = event.timeStamp
}

function onPointerUp(event: PointerEvent) {
  if (!gesture) return
  const { id, moved, lastTime, speedX, speedY } = gesture
  gesture = null
  if (id !== null && moved) endDrag(id)
  else if (!moved) emit('select', id)
  else if (event.timeStamp - lastTime < GLIDE_WITHIN_MS) glide(speedX, speedY)
}

function onPointerCancel() {
  const { id = null, moved = false } = gesture ?? {}
  gesture = null
  if (id !== null && moved) endDrag(id)
}

function endDrag(id: string) {
  held = null
  emit('dragEnd', id)
}

/** Where the running view animation is heading. Wheel steps and button clicks stack onto it. */
let viewTarget: Viewport | null = null
let viewAnim: number | null = null

function stopViewAnim() {
  if (viewAnim !== null) cancelAnimationFrame(viewAnim)
  viewAnim = null
  viewTarget = null
}

/** Quick off the mark, so a wheel that keeps turning does not stutter. */
const easeOut = (t: number) => 1 - (1 - t) ** 3

/** Eases the view to `target`. Reduced motion lands it at once. */
function animateTo(target: Viewport, ms = VIEW_ANIM_MS) {
  const from = view.value
  stopViewAnim()
  if (prefersReducedMotion()) {
    view.value = target
    return
  }
  viewTarget = target
  const start = performance.now()
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / ms))
    const k = easeOut(t)
    view.value = {
      zoom: from.zoom + (target.zoom - from.zoom) * k,
      panX: from.panX + (target.panX - from.panX) * k,
      panY: from.panY + (target.panY - from.panY) * k,
    }
    if (t < 1) viewAnim = requestAnimationFrame(step)
    else stopViewAnim()
  }
  viewAnim = requestAnimationFrame(step)
}

/** Lets a pan run out after the pointer let go. Speeds are in pixels per millisecond. */
function glide(speedX: number, speedY: number) {
  if (prefersReducedMotion()) return
  let last = performance.now()
  const step = (now: number) => {
    const ms = Math.max(0, now - last)
    last = now
    view.value = { ...view.value, panX: view.value.panX + speedX * ms, panY: view.value.panY + speedY * ms }
    const keep = GLIDE_FRICTION ** (ms / REFERENCE_FRAME_MS)
    speedX *= keep
    speedY *= keep
    viewAnim = Math.hypot(speedX, speedY) > GLIDE_MIN_SPEED ? requestAnimationFrame(step) : null
  }
  viewAnim = requestAnimationFrame(step)
}

const middle = () => ({ x: size.value.width / 2, y: size.value.height / 2 })

/** Zooms in on the pointer and out from the middle, which keeps the graph in view. */
function onWheel(event: WheelEvent) {
  event.preventDefault()
  tracking = false
  const factor = wheelFactor(event)
  animateTo(zoomAt(viewTarget ?? view.value, factor, factor > 1 ? localPoint(event) : middle()), WHEEL_ANIM_MS)
}

function zoomBy(factor: number) {
  tracking = false
  animateTo(zoomAt(viewTarget ?? view.value, factor, middle()))
}

/** Keeps the whole graph in view while it grows, until the user moves the view. */
let tracking = false
let startsGrowing = false

const fitting = () => fitView(slide === null ? placedNodes() : props.nodes, size.value.width, size.value.height)

function follow() {
  const from = view.value
  const to = fitting()
  const ease = (a: number, b: number) => a + (b - a) * TRACK_EASE
  view.value = { zoom: ease(from.zoom, to.zoom), panX: ease(from.panX, to.panX), panY: ease(from.panY, to.panY) }
}

/** The next nodes are a new graph: they appear one after another, from the middle, and stay in view. */
function grow() {
  startsGrowing = true
}

/** The new graph is at rest. */
function grown() {
  if (tracking) fit()
}

/** Set while the nodes ease to new places. */
let slide: number | null = null
let slidesNext: { from: Map<string, Point>; fit: boolean } | null = null

/** The next nodes ease from where they are drawn now to their new places. `fit` brings them all into view. */
function slideNext(fit: boolean) {
  slidesNext = { from: new Map(placedNodes().map(({ id, x, y }) => [id, { x, y }])), fit }
}

function stopSlide() {
  if (slide !== null) cancelAnimationFrame(slide)
  slide = null
  live = null
}

/** Takes as long as the view, so both arrive together. A node that was not there appears in its place. */
function slideFrom(from: Map<string, Point>) {
  if (prefersReducedMotion()) return
  const start = performance.now()
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / VIEW_ANIM_MS))
    if (t === 1) {
      stopSlide()
      return requestDraw()
    }
    const k = easeOut(t)
    live = new Map(props.nodes.flatMap(({ id, x, y }) => {
      const at = from.get(id)
      return at ? [[id, { x: at.x + (x - at.x) * k, y: at.y + (y - at.y) * k }] as const] : []
    }))
    slide = requestAnimationFrame(step)
    requestDraw()
  }
  step(start)
}

/** Draws a graph that moves. `at` may be changed in place until the next call. */
function move(at: Map<string, Point>) {
  stopSlide()
  live = at
  requestDraw()
}

function fit(animate = true) {
  tracking = false
  if (animate) return animateTo(fitting())
  stopViewAnim()
  view.value = fitting()
}

/** The node that was centred last. The panel that opens for it narrows the canvas a moment later. */
let centred: { id: string; at: number } | null = null
const CENTRE_AGAIN_MS = 400

/** Pans so the node sits at the centre of the canvas. The zoom stays as it is. */
function centerOn(id: string) {
  const node = placedNodes().find((item) => item.id === id)
  if (!node) return
  tracking = false
  centred = { id, at: performance.now() }
  const { x, y } = middle()
  animateTo({ ...view.value, panX: x - node.x * view.value.zoom, panY: y - node.y * view.value.zoom })
}

const zoom = computed(() => view.value.zoom)
/** Puts the view where it was left. No animation. */
function setView(next: Viewport) {
  stopViewAnim()
  view.value = next
}

watch(view, (next) => emit('viewChange', next))

defineExpose({ zoomBy, fit, centerOn, zoom, setView, grow, grown, move, slideNext })

watch(
  () => props.nodes,
  (nodes) => {
    stopSlide()
    if (slidesNext) {
      const { from, fit: fits } = slidesNext
      slidesNext = null
      if (fits) fit()
      slideFrom(from)
    }
    if (!startsGrowing || nodes.length === 0) return
    startsGrowing = false
    unseen = prefersReducedMotion() ? [] : [...nodes].sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y)).map((node) => node.id)
    unseenIds = new Set(unseen)
    revealPerFrame = Math.min(REVEAL_MAX, Math.ceil(nodes.length / REVEAL_FRAMES))
    fit(false)
    tracking = true
  },
  { flush: 'sync' },
)

watch(() => [props.nodes, props.edges, props.selectedId, hovered.value, focusId.value, focusStrength.value, props.display, props.still, view.value], requestDraw)
// Now and not in the next frame: a canvas with a new size is empty.
watch(
  size,
  () => {
    draw()
    if (centred && performance.now() - centred.at < CENTRE_AGAIN_MS) centerOn(centred.id)
  },
  { flush: 'post' },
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
    themeObserver = new MutationObserver(requestDraw)
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  }
  draw()
})

onBeforeUnmount(() => {
  surface.value?.removeEventListener('wheel', onWheel)
  observer?.disconnect()
  themeObserver?.disconnect()
  if (frame !== null) cancelAnimationFrame(frame)
  if (flowFrame !== null) cancelAnimationFrame(flowFrame)
  if (slide !== null) cancelAnimationFrame(slide)
  stopViewAnim()
  if (focusAnim !== null) cancelAnimationFrame(focusAnim)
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
      @pointerleave="hovered = null"
    />
    <canvas ref="flowLayer" aria-hidden="true" class="graph-canvas__layer" :style="{ width: `${size.width}px`, height: `${size.height}px` }" />
    <canvas ref="front" aria-hidden="true" class="graph-canvas__layer" :style="{ width: `${size.width}px`, height: `${size.height}px` }" />
  </div>
</template>

<style scoped>
.graph-canvas {
  position: absolute;
  inset: 0;
  overflow: hidden;
}

.graph-canvas__surface {
  display: block;
  touch-action: none;
  cursor: grab;
}

.graph-canvas__layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.graph-canvas__surface:active {
  cursor: grabbing;
}
</style>
