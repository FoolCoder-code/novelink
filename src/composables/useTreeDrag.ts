import { onScopeDispose, ref, shallowRef } from 'vue'
import type { ManuscriptNode } from '@/api/manuscript'
import { dropTargetAt, type DropTarget } from '@/write/treeDrag'

export const DRAG_THRESHOLD = 4
export const EXPAND_DELAY = 600
const SCROLL_EDGE = 24
const SCROLL_STEP = 8
const SCROLL_INTERVAL = 16

export interface DragRowHit {
  id: string
  top: number
  height: number
}

export interface TreeDragOptions {
  nodes: () => ManuscriptNode[]
  hitTest: (x: number, y: number) => DragRowHit | null
  container: () => HTMLElement | null
  onExpand: (id: string) => void
  onDrop: (id: string, target: DropTarget) => void | Promise<void>
}

interface Press {
  id: string
  x: number
  y: number
}

/** Pointer-driven drag for the chapter tree. A press becomes a drag only after DRAG_THRESHOLD pixels. */
export function useTreeDrag(options: TreeDragOptions) {
  const draggedId = ref<string | null>(null)
  const active = ref(false)
  const pointer = ref({ x: 0, y: 0 })
  const target = shallowRef<DropTarget | null>(null)

  let press: Press | null = null
  let justDragged = false
  let expandTimer: ReturnType<typeof setTimeout> | null = null
  let expandId: string | null = null
  let scrollTimer: ReturnType<typeof setInterval> | null = null
  let scrollStep = 0

  function blockSelect(event: Event) {
    event.preventDefault()
  }

  function listen() {
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', onKey)
    document.addEventListener('selectstart', blockSelect)
  }

  function unlisten() {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', onKey)
    document.removeEventListener('selectstart', blockSelect)
  }

  function clearExpand() {
    if (expandTimer !== null) clearTimeout(expandTimer)
    expandTimer = null
    expandId = null
  }

  function stopScroll() {
    if (scrollTimer !== null) clearInterval(scrollTimer)
    scrollTimer = null
    scrollStep = 0
  }

  function reset() {
    unlisten()
    clearExpand()
    stopScroll()
    press = null
    draggedId.value = null
    active.value = false
    target.value = null
  }

  function edgeStep(y: number): number {
    const rect = options.container()?.getBoundingClientRect()
    if (!rect) return 0
    if (y < rect.top + SCROLL_EDGE) return -SCROLL_STEP
    if (y > rect.bottom - SCROLL_EDGE) return SCROLL_STEP
    return 0
  }

  function updateScroll() {
    const step = edgeStep(pointer.value.y)
    if (step === 0) return stopScroll()
    scrollStep = step
    if (scrollTimer !== null) return
    scrollTimer = setInterval(() => {
      const container = options.container()
      if (!container) return stopScroll()
      container.scrollTop += scrollStep
      updateTarget()
    }, SCROLL_INTERVAL)
  }

  function updateTarget() {
    const id = draggedId.value
    const hit = id ? options.hitTest(pointer.value.x, pointer.value.y) : null
    const next = id && hit
      ? dropTargetAt({
          nodes: options.nodes(),
          draggedId: id,
          rowId: hit.id,
          offsetY: pointer.value.y - hit.top,
          rowHeight: hit.height,
        })
      : null
    target.value = next
    scheduleExpand(next)
  }

  function scheduleExpand(next: DropTarget | null) {
    if (next?.indicator !== 'inside') return clearExpand()
    if (expandId === next.rowId) return
    clearExpand()
    expandId = next.rowId
    const id = next.rowId
    expandTimer = setTimeout(() => {
      expandTimer = null
      expandId = null
      options.onExpand(id)
    }, EXPAND_DELAY)
  }

  function begin(from: Press) {
    draggedId.value = from.id
    active.value = true
  }

  function onMove(event: PointerEvent | MouseEvent) {
    if (!press && !active.value) return
    pointer.value = { x: event.clientX, y: event.clientY }
    if (!active.value && press) {
      const distance = Math.hypot(event.clientX - press.x, event.clientY - press.y)
      if (distance < DRAG_THRESHOLD) return
      begin(press)
      press = null
    }
    updateTarget()
    updateScroll()
  }

  function onUp() {
    if (!active.value) return reset()
    const id = draggedId.value
    const drop = target.value
    justDragged = true
    reset()
    if (id && drop) return options.onDrop(id, drop)
  }

  function cancel() {
    if (active.value) justDragged = true
    reset()
  }

  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !active.value) return
    event.preventDefault()
    cancel()
  }

  /** Records a primary press on a row. Nothing moves until the threshold is crossed. */
  function onPress(id: string, x: number, y: number) {
    reset()
    justDragged = false
    press = { id, x, y }
    listen()
  }

  /** True once after a drag, so the click that ends it does not select the row. */
  function consumeClick(): boolean {
    const was = justDragged
    justDragged = false
    return was
  }

  onScopeDispose(reset)

  return { draggedId, active, pointer, target, onPress, consumeClick, cancel }
}
