import { createPinia, setActivePinia } from 'pinia'
import { computed, effectScope, nextTick, ref, type EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EffectiveEvent, EventDate } from '@/api/timeline'
import { emptyDraft, type EventDraft } from './draft'
import { DRAFT_ID } from './ghost'
import { useDragController, type DragDeps } from './useDragController'

const year = (y: number): EventDate => ({ year: y, month: null, day: null, hour: null })

function evt(): EffectiveEvent {
  return {
    event: { rulesetId: null,
      id: 'a',
      title: 'A',
      laneId: 'l1',
      start: year(5),
      end: null,
      precision: 'year',
      locationEntryId: null,
      sceneId: null,
      description: null,
      image: null,
      participants: [],
      createdAt: 0,
      updatedAt: 0,
    },
    source: 'own',
    overriddenFields: [],
  }
}

/** Pointer events carry only what the controller reads: position, button, pointer id, target and modifier flags. */
function pointer(x: number, y: number, target?: HTMLElement) {
  return {
    button: 0,
    clientX: x,
    clientY: y,
    pointerId: 1,
    altKey: false,
    preventDefault: vi.fn(),
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    currentTarget: target ?? { setPointerCapture: vi.fn() },
  } as unknown as PointerEvent
}

/** A draft from 2 to 5 years, a range with year fields. Its span is the start and end years. */
function draftRange(start = 5, end = 8): EventDraft {
  const at = (year: number | null) => ({ year, month: null, day: null, hour: null })
  return { ...emptyDraft('l1'), title: 'Draft', start: at(start), end: at(end) }
}

let scope: EffectScope | null = null

function setup(overrides: Partial<DragDeps> = {}) {
  const deps: DragDeps = {
    events: ref([evt()]),
    lanes: ref([]),
    layout: computed(() => ({ from: 0, pxPerYear: 100 })),
    scale: ref('year'),
    zoom: ref(1),
    viewStart: ref<number | null>(null),
    viewportEl: ref<HTMLElement | null>(null),
    mainEl: ref<HTMLElement | null>(null),
    laneIsGroup: () => false,
    waitIfSaving: () => false,
    formBlocks: () => false,
    saveIssue: () => null,
    commitSpan: vi.fn(async () => true),
    draft: ref<EventDraft | null>(draftRange()),
    commitDraft: vi.fn(),
    ...overrides,
  }
  scope = effectScope()
  const drag = scope.run(() => useDragController(deps))!
  return { deps, drag }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
})

afterEach(() => {
  scope?.stop()
  scope = null
  vi.useRealTimers()
  document.body.classList.remove('tlv-resizing')
})

describe('useDragController', () => {
  it('stays idle until the pointer passes the threshold', () => {
    const { drag } = setup()
    drag.onEventDown(pointer(0, 0), evt(), 'move')
    drag.onDragMove(pointer(2, 0))

    expect(drag.drag.value?.moved).toBe(false)
    expect(drag.dragPreview.value).toBeNull()
    expect(drag.isDragging('a')).toBe(false)
  })

  it('previews the moved span once the pointer passes the threshold', () => {
    const { drag } = setup()
    drag.onEventDown(pointer(0, 0), evt(), 'move')
    drag.onDragMove(pointer(100, 0))

    expect(drag.isDragging('a')).toBe(true)
    expect(drag.dragPreview.value?.result.span.start.year).toBe(6)
    expect(drag.dragPreview.value?.title).toBe('A')
  })

  it('saves the moved span through commitSpan on release', async () => {
    const { deps, drag } = setup()
    drag.onEventDown(pointer(0, 0), evt(), 'move')
    drag.onDragMove(pointer(100, 0))
    await drag.onDragUp(pointer(100, 0))

    expect(deps.commitSpan).toHaveBeenCalledOnce()
    expect(vi.mocked(deps.commitSpan).mock.calls[0][0]).toBe('a')
    expect(vi.mocked(deps.commitSpan).mock.calls[0][1].start.year).toBe(6)
    expect(drag.drag.value).toBeNull()
    expect(drag.dragClickSuppressed.value).toBe(true)
  })

  it('does not save a release that moved nothing', async () => {
    const { deps, drag } = setup()
    drag.onEventDown(pointer(0, 0), evt(), 'move')
    drag.onDragMove(pointer(100, 0))
    drag.onDragMove(pointer(0, 0))
    await drag.onDragUp(pointer(0, 0))

    expect(deps.commitSpan).not.toHaveBeenCalled()
  })

  it('cancels on Escape without writing and keeps the click suppressed', () => {
    const { deps, drag } = setup()
    drag.onEventDown(pointer(0, 0), evt(), 'move')
    drag.onDragMove(pointer(100, 0))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))

    expect(drag.drag.value).toBeNull()
    expect(deps.commitSpan).not.toHaveBeenCalled()
    expect(drag.dragClickSuppressed.value).toBe(true)
  })

  it('ends the drag without writing when the form blocks the event', () => {
    const { deps, drag } = setup({ formBlocks: () => true })
    drag.onEventDown(pointer(0, 0), evt(), 'move')
    drag.onDragMove(pointer(100, 0))

    expect(drag.drag.value).toBeNull()
    expect(drag.dragClickSuppressed.value).toBe(true)
    expect(deps.commitSpan).not.toHaveBeenCalled()
  })

  it('refuses to start while the event has a write in flight', () => {
    const { drag } = setup({ waitIfSaving: () => true })
    drag.onEventDown(pointer(0, 0), evt(), 'move')

    expect(drag.drag.value).toBeNull()
  })

  it('cancels when the scale changes mid-drag', async () => {
    const { deps, drag } = setup()
    drag.onEventDown(pointer(0, 0), evt(), 'move')
    drag.onDragMove(pointer(100, 0))
    deps.scale.value = 'month'
    await nextTick()

    expect(drag.drag.value).toBeNull()
    expect(deps.commitSpan).not.toHaveBeenCalled()
  })

  it('marks the body while an edge is resized', async () => {
    const { drag } = setup()
    drag.onEventDown(pointer(0, 0), evt(), 'end')
    drag.onDragMove(pointer(100, 0))
    await nextTick()

    expect(document.body.classList.contains('tlv-resizing')).toBe(true)
  })

  it('moves the open draft by the pointer and writes its dates on release', async () => {
    const { deps, drag } = setup()
    drag.onGhostDown(pointer(0, 0), 'move')
    drag.onDragMove(pointer(100, 0))
    expect(drag.draftDrag.value?.span.start.year).toBe(6)
    await drag.onDragUp(pointer(100, 0))

    expect(deps.commitDraft).toHaveBeenCalledOnce()
    const span = vi.mocked(deps.commitDraft).mock.calls[0][0]
    expect(span.start.year).toBe(6)
    expect(span.end?.year).toBe(9)
    expect(deps.commitSpan).not.toHaveBeenCalled()
  })

  it('clamps a draft end dragged before its start and marks the body while resized', async () => {
    const { deps, drag } = setup()
    drag.onGhostDown(pointer(0, 0), 'end')
    drag.onDragMove(pointer(-500, 0))
    await nextTick()
    expect(document.body.classList.contains('tlv-resizing')).toBe(true)
    await drag.onDragUp(pointer(-500, 0))

    const span = vi.mocked(deps.commitDraft).mock.calls[0][0]
    expect(span.end).toEqual(span.start)
    expect(document.body.classList.contains('tlv-resizing')).toBe(false)
  })

  it('writes nothing when a draft drag is cancelled or released unmoved', async () => {
    const { deps, drag } = setup()
    drag.onGhostDown(pointer(0, 0), 'start')
    drag.onDragMove(pointer(100, 0))
    drag.onDragCancel()
    await drag.onDragUp(pointer(100, 0))
    drag.onGhostDown(pointer(0, 0), 'move')
    await drag.onDragUp(pointer(0, 0))

    expect(deps.commitDraft).not.toHaveBeenCalled()
  })

  it('does not start a draft drag when no draft is open', () => {
    const { drag } = setup({ draft: ref(null) })
    drag.onGhostDown(pointer(0, 0), 'move')
    expect(drag.drag.value).toBeNull()
  })

  it('keeps a draft drag off the saved events', () => {
    const { deps, drag } = setup()
    drag.onGhostDown(pointer(0, 0), 'move')
    expect(drag.drag.value?.eventId).toBe(DRAFT_ID)
    drag.onDragMove(pointer(100, 0))
    expect(deps.events.value.length).toBe(1)
    expect(drag.dragPreview.value).toBeNull()
  })
})
