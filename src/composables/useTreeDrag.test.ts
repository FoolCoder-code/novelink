import { effectScope, type EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ManuscriptNode } from '@/api/manuscript'
import { DRAG_THRESHOLD, EXPAND_DELAY, useTreeDrag, type DragRowHit } from './useTreeDrag'

function node(id: string, kind: ManuscriptNode['kind'], parentId: string | null, sort: number): ManuscriptNode {
  return { id, parentId, kind, title: id, bodyJson: null, wordCount: 0, wordCountAll: 0, sort }
}

const nodes = [node('v1', 'volume', null, 0), node('c1', 'chapter', 'v1', 0), node('c2', 'chapter', null, 1)]

// Rows stacked 40px high: v1 at 0, c1 at 40, c2 at 80.
const ROWS: DragRowHit[] = [
  { id: 'v1', top: 0, height: 40 },
  { id: 'c1', top: 40, height: 40 },
  { id: 'c2', top: 80, height: 40 },
]
const hitTest = (_x: number, y: number) => ROWS.find((row) => y >= row.top && y < row.top + row.height) ?? null

let scope: EffectScope | null = null

function setup(container: () => HTMLElement | null = () => null) {
  const onDrop = vi.fn()
  const onExpand = vi.fn()
  scope = effectScope()
  const drag = scope.run(() => useTreeDrag({ nodes: () => nodes, hitTest, container, onExpand, onDrop }))!
  return { drag, onDrop, onExpand }
}

function pointerMove(x: number, y: number) {
  window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }))
}

function pointerUp() {
  window.dispatchEvent(new MouseEvent('pointerup'))
}

function escape() {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
}

/** Presses on `id` at (10, 10) and drags down past the threshold to `(x, y)`. */
function dragTo(drag: ReturnType<typeof setup>['drag'], id: string, x: number, y: number) {
  drag.onPress(id, 10, 10)
  pointerMove(10 + DRAG_THRESHOLD, 10)
  pointerMove(x, y)
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  scope?.stop()
  scope = null
  vi.useRealTimers()
})

describe('useTreeDrag press and threshold', () => {
  it('stays inactive for a click that moves less than the threshold', () => {
    const { drag, onDrop } = setup()
    drag.onPress('c2', 10, 10)
    pointerMove(10 + DRAG_THRESHOLD - 1, 10)
    expect(drag.active.value).toBe(false)
    pointerUp()
    expect(onDrop).not.toHaveBeenCalled()
    expect(drag.consumeClick()).toBe(false)
  })

  it('activates once the pointer passes the threshold', () => {
    const { drag } = setup()
    drag.onPress('c2', 10, 10)
    pointerMove(10, 10 + DRAG_THRESHOLD)
    expect(drag.active.value).toBe(true)
    expect(drag.draggedId.value).toBe('c2')
    expect(drag.pointer.value).toEqual({ x: 10, y: 10 + DRAG_THRESHOLD })
  })

  it('lets the click that follows a drag be consumed exactly once', () => {
    const { drag } = setup()
    dragTo(drag, 'c2', 20, 20)
    pointerUp()
    expect(drag.consumeClick()).toBe(true)
    expect(drag.consumeClick()).toBe(false)
  })

  it('resets the click guard on the next press', () => {
    const { drag } = setup()
    dragTo(drag, 'c2', 20, 20)
    pointerUp()
    drag.onPress('c1', 0, 0)
    expect(drag.consumeClick()).toBe(false)
  })
})

describe('useTreeDrag drop', () => {
  it('drops before the row in the top quarter with the row parent and index', () => {
    const { drag, onDrop } = setup()
    dragTo(drag, 'c2', 10, 42)
    expect(drag.target.value).toEqual({ parentId: 'v1', index: 0, indicator: 'before', rowId: 'c1' })
    pointerUp()
    expect(onDrop).toHaveBeenCalledWith('c2', { parentId: 'v1', index: 0, indicator: 'before', rowId: 'c1' })
    expect(drag.active.value).toBe(false)
  })

  it('drops inside a volume in its middle', () => {
    const { drag, onDrop } = setup()
    dragTo(drag, 'c2', 10, 20)
    pointerUp()
    expect(onDrop).toHaveBeenCalledWith('c2', { parentId: 'v1', index: 1, indicator: 'inside', rowId: 'v1' })
  })

  it('drops nothing when the target is invalid', () => {
    const { drag, onDrop } = setup()
    dragTo(drag, 'v1', 10, 95)
    expect(drag.target.value).toBeNull()
    pointerUp()
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('drops nothing outside every row', () => {
    const { drag, onDrop } = setup()
    dragTo(drag, 'c2', 10, 500)
    pointerUp()
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('cancels on Escape and drops nothing', () => {
    const { drag, onDrop } = setup()
    dragTo(drag, 'c2', 10, 20)
    escape()
    expect(drag.active.value).toBe(false)
    pointerUp()
    expect(onDrop).not.toHaveBeenCalled()
    expect(drag.consumeClick()).toBe(true)
  })

  it('ignores Escape when no drag is active', () => {
    const { drag, onDrop } = setup()
    drag.onPress('c2', 10, 10)
    escape()
    pointerMove(10, 10 + DRAG_THRESHOLD)
    expect(drag.active.value).toBe(true)
    pointerUp()
    expect(onDrop).toHaveBeenCalledTimes(1)
  })

  it('cancels on pointercancel', () => {
    const { drag, onDrop } = setup()
    dragTo(drag, 'c2', 10, 20)
    window.dispatchEvent(new Event('pointercancel'))
    expect(drag.active.value).toBe(false)
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('stops listening to window events after the drop', () => {
    const { drag, onDrop } = setup()
    dragTo(drag, 'c2', 10, 20)
    pointerUp()
    pointerUp()
    expect(onDrop).toHaveBeenCalledTimes(1)
    expect(drag.target.value).toBeNull()
  })
})

describe('useTreeDrag auto-expand', () => {
  it('expands a collapsed container after hovering it for the delay', () => {
    const { drag, onExpand } = setup()
    dragTo(drag, 'c2', 10, 20)
    vi.advanceTimersByTime(EXPAND_DELAY - 1)
    expect(onExpand).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onExpand).toHaveBeenCalledWith('v1')
  })

  it('does not expand when the pointer leaves before the delay', () => {
    const { drag, onExpand } = setup()
    dragTo(drag, 'c2', 10, 20)
    pointerMove(10, 500)
    vi.advanceTimersByTime(EXPAND_DELAY)
    expect(onExpand).not.toHaveBeenCalled()
  })

  it('does not schedule an expand for before or after targets', () => {
    const { drag, onExpand } = setup()
    dragTo(drag, 'c2', 10, 42)
    vi.advanceTimersByTime(EXPAND_DELAY)
    expect(onExpand).not.toHaveBeenCalled()
  })

  it('restarts the delay when the hovered row changes', () => {
    const { drag, onExpand } = setup()
    dragTo(drag, 'c2', 10, 20)
    vi.advanceTimersByTime(EXPAND_DELAY - 100)
    pointerMove(10, 90)
    pointerMove(10, 20)
    vi.advanceTimersByTime(EXPAND_DELAY - 1)
    expect(onExpand).not.toHaveBeenCalled()
  })
})

describe('useTreeDrag auto-scroll', () => {
  it('scrolls the container while the pointer rests near its bottom edge', () => {
    const container = { scrollTop: 0, getBoundingClientRect: () => ({ top: 0, bottom: 100 }) } as unknown as HTMLElement
    const { drag } = setup(() => container)
    dragTo(drag, 'c2', 10, 90)
    vi.advanceTimersByTime(16)
    expect(container.scrollTop).toBe(8)
    pointerUp()
    vi.advanceTimersByTime(100)
    expect(container.scrollTop).toBe(8)
  })

  it('does not scroll away from the edges', () => {
    const container = { scrollTop: 0, getBoundingClientRect: () => ({ top: 0, bottom: 100 }) } as unknown as HTMLElement
    const { drag } = setup(() => container)
    dragTo(drag, 'c2', 10, 50)
    vi.advanceTimersByTime(100)
    expect(container.scrollTop).toBe(0)
  })
})
