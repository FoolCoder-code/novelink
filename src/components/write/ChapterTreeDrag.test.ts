import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { moveManuscriptNode, type ManuscriptNode } from '@/api/manuscript'
import { DRAG_THRESHOLD, EXPAND_DELAY } from '@/composables/useTreeDrag'
import ChapterTree from './ChapterTree.vue'

const toast = vi.hoisted(() => ({ push: vi.fn(), pushError: vi.fn() }))

vi.mock('@/stores/toast', () => ({ useToastStore: () => toast }))
vi.mock('@/api/manuscript', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/manuscript')>()),
  moveManuscriptNode: vi.fn(),
}))

function node(id: string, kind: ManuscriptNode['kind'], parentId: string | null, sort: number): ManuscriptNode {
  return { id, parentId, kind, title: id, bodyJson: null, wordCount: 0, wordCountAll: 0, sort }
}

// Visible rows, top to bottom: v1, c1, s1, s2, c2. Each row is 28px tall.
const nodes = [node('v1', 'volume', null, 0), node('c1', 'chapter', 'v1', 0), node('s1', 'scene', 'c1', 0), node('s2', 'scene', 'c1', 1), node('c2', 'chapter', null, 1)]

let wrapper: VueWrapper | null = null

function mountTree(selectedId: string | null = 's1') {
  wrapper = mount(ChapterTree, {
    props: { nodes, counts: {}, total: 0, selectedId, renamingId: null },
    global: { plugins: [createPinia()] },
    attachTo: document.body,
  })
  layout()
  return wrapper
}

function rect(top: number, bottom: number): DOMRect {
  return { top, bottom, height: bottom - top, left: 0, right: 200, x: 0, y: top, width: 200, toJSON: () => ({}) } as DOMRect
}

/** Gives each rendered row a fixed box so pointer tests can aim at it. */
function layout() {
  const tree = wrapper!.find('.nl-chapters__tree').element as HTMLElement
  tree.getBoundingClientRect = () => rect(-1000, 1000)
  wrapper!.findAll('[role="treeitem"]').forEach((row, index) => {
    ;(row.element as HTMLElement).getBoundingClientRect = () => rect(index * 28, index * 28 + 28)
  })
}

function rowById(id: string) {
  return wrapper!.findAll('[role="treeitem"]').find((row) => row.find('.nl-chapters__name').text() === id)!
}

function rowY(index: number): number {
  return index * 28 + 14
}

function pointerDown(element: HTMLElement, x: number, y: number) {
  element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: x, clientY: y }))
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

/** Presses on the row with the given id and drags past the threshold to (20, y). */
function dragFrom(id: string, y: number) {
  const row = rowById(id)
  const start = (row.element as HTMLElement).getBoundingClientRect().top + 14
  pointerDown(row.element as HTMLElement, 10, start)
  pointerMove(10, start + DRAG_THRESHOLD)
  pointerMove(20, y)
}

beforeEach(() => {
  vi.mocked(moveManuscriptNode).mockReset()
  vi.mocked(moveManuscriptNode).mockResolvedValue(undefined)
  toast.push.mockClear()
  toast.pushError.mockClear()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.useRealTimers()
})

describe('ChapterTree pointer drag', () => {
  it('moves a scene inside a chapter on a middle drop and reports moved', async () => {
    mountTree()
    dragFrom('s2', rowY(4))
    pointerUp()
    await flushPromises()
    expect(moveManuscriptNode).toHaveBeenCalledWith('s2', 'c2', 0)
    expect(wrapper!.emitted('moved')).toEqual([['s2']])
  })

  it('reorders a chapter before another chapter on a top-quarter drop', async () => {
    mountTree()
    dragFrom('c2', 28 + 3)
    pointerUp()
    await flushPromises()
    expect(moveManuscriptNode).toHaveBeenCalledWith('c2', 'v1', 0)
  })

  it('shows a before indicator on the row under the pointer and dims the dragged row', async () => {
    mountTree()
    dragFrom('c2', 28 + 3)
    await nextTick()
    expect(rowById('c1').classes()).toContain('is-drop-before')
    expect(rowById('c2').classes()).toContain('is-dragged')
    expect(wrapper!.find('.nl-chapters').classes()).not.toContain('is-invalid')
    pointerUp()
  })

  it('marks the tree invalid and drops nothing for a chapter over a scene', async () => {
    mountTree()
    dragFrom('c2', rowY(2))
    await nextTick()
    expect(wrapper!.find('.nl-chapters').classes()).toContain('is-invalid')
    pointerUp()
    await flushPromises()
    expect(moveManuscriptNode).not.toHaveBeenCalled()
  })

  it('cancels on Escape and drops nothing', async () => {
    mountTree()
    dragFrom('s2', rowY(4))
    escape()
    pointerUp()
    await flushPromises()
    expect(moveManuscriptNode).not.toHaveBeenCalled()
    expect(wrapper!.emitted('moved')).toBeUndefined()
  })

  it('keeps a press without enough movement as a plain click that selects', async () => {
    mountTree()
    const row = rowById('s1')
    pointerDown(row.element as HTMLElement, 10, rowY(2))
    pointerMove(10, rowY(2) + DRAG_THRESHOLD - 1)
    pointerUp()
    await row.trigger('click')
    expect(wrapper!.emitted('select')).toEqual([['s1']])
    expect(moveManuscriptNode).not.toHaveBeenCalled()
  })

  it('does not select the row when the click follows a drag', async () => {
    mountTree()
    dragFrom('s2', rowY(4))
    pointerUp()
    await rowById('s2').trigger('click')
    expect(wrapper!.emitted('select')).toBeUndefined()
  })

  it('auto-expands a collapsed volume after hovering it', async () => {
    vi.useFakeTimers()
    mountTree()
    await rowById('v1').trigger('click')
    expect(wrapper!.findAll('[role="treeitem"]')).toHaveLength(2)
    layout()
    dragFrom('c2', 14)
    vi.advanceTimersByTime(EXPAND_DELAY)
    await nextTick()
    expect(wrapper!.findAll('[role="treeitem"]')).toHaveLength(5)
    pointerUp()
  })

  it('reports a rejected move with one error and no moved event', async () => {
    const failure = new Error('boom')
    vi.mocked(moveManuscriptNode).mockRejectedValueOnce(failure)
    mountTree()
    dragFrom('s2', rowY(4))
    pointerUp()
    await flushPromises()
    expect(toast.pushError).toHaveBeenCalledTimes(1)
    expect(toast.pushError).toHaveBeenCalledWith(failure)
    expect(wrapper!.emitted('moved')).toBeUndefined()
  })
})

describe('ChapterTree keyboard moves', () => {
  it('indents a chapter into the previous volume with Alt+ArrowRight and announces it', async () => {
    mountTree()
    await rowById('c2').trigger('keydown', { key: 'ArrowRight', altKey: true })
    await flushPromises()
    expect(moveManuscriptNode).toHaveBeenCalledWith('c2', 'v1', 1)
    expect(wrapper!.find('.nl-chapters__live').text()).toContain('c2')
    expect(wrapper!.emitted('moved')).toEqual([['c2']])
  })

  it('outdents a chapter to root after its volume with Alt+ArrowLeft', async () => {
    mountTree()
    await rowById('c1').trigger('keydown', { key: 'ArrowLeft', altKey: true })
    await flushPromises()
    expect(moveManuscriptNode).toHaveBeenCalledWith('c1', null, 1)
  })

  it('refuses a scene indent into a scene and a scene outdent', async () => {
    mountTree()
    await rowById('s2').trigger('keydown', { key: 'ArrowRight', altKey: true })
    await rowById('s1').trigger('keydown', { key: 'ArrowLeft', altKey: true })
    await flushPromises()
    expect(moveManuscriptNode).not.toHaveBeenCalled()
    expect(toast.push).toHaveBeenCalledTimes(2)
    expect(toast.push).toHaveBeenCalledWith(expect.any(String), 'error')
  })

  it('reports a rejected keyboard move with one error', async () => {
    const failure = new Error('boom')
    vi.mocked(moveManuscriptNode).mockRejectedValueOnce(failure)
    mountTree()
    await rowById('c1').trigger('keydown', { key: 'ArrowLeft', altKey: true })
    await flushPromises()
    expect(toast.pushError).toHaveBeenCalledTimes(1)
    expect(wrapper!.emitted('moved')).toBeUndefined()
  })

  it('keeps Alt+ArrowDown as a sibling move request and announces it when possible', async () => {
    mountTree()
    await rowById('s1').trigger('keydown', { key: 'ArrowDown', altKey: true })
    expect(wrapper!.emitted('move')).toEqual([['s1', 1]])
    expect(wrapper!.find('.nl-chapters__live').text()).toContain('s1')
  })

  it('does not announce a sibling move that cannot happen', async () => {
    mountTree()
    await rowById('c1').trigger('keydown', { key: 'ArrowDown', altKey: true })
    expect(wrapper!.find('.nl-chapters__live').text()).toBe('')
  })
})
