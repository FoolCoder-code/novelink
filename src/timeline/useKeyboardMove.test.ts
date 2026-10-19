import { ref, nextTick } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { EffectiveEvent, EventDate, Lane } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { keyboardSpan } from '@/timeline/drag'
import { GREGORIAN } from '@/timeline/rulesetMath'
import type { Scale } from '@/timeline/scale'
import { useKeyboardMove, type KeyboardMoveDeps } from './useKeyboardMove'

const year = (y: number): EventDate => ({ year: y, month: null, day: null, hour: null })

function evt(laneId: string | null): EffectiveEvent {
  return {
    event: { rulesetId: null,
      id: 'a',
      title: 'A',
      laneId,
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

const LANES: Lane[] = [
  { rulesetId: 'gregorian', id: 'l1', name: 'One', sort: 0, shape: 'circle', color: null, origin: 'own' },
  { rulesetId: 'gregorian', id: 'l2', name: 'Two', sort: 1, shape: 'circle', color: null, origin: 'own' },
]

function key(k: string, alt = false, shift = false) {
  return new KeyboardEvent('keydown', { key: k, altKey: alt, shiftKey: shift, cancelable: true })
}

function setup(scale: Scale = 'year', hidden: string[] = []) {
  const deps = {
    lanes: ref(LANES),
    hiddenLanes: ref(hidden),
    mainEl: ref<HTMLElement | null>(null),
    scale: ref<Scale>(scale),
    commitSpan: vi.fn<KeyboardMoveDeps['commitSpan']>(async () => true),
  }
  return { deps, keys: useKeyboardMove(deps) }
}

describe('useKeyboardMove', () => {
  it('steps the scale with the arrow keys and wraps at the ends', () => {
    const { deps, keys } = setup('day')
    keys.onScaleKey(key('ArrowRight'))
    expect(deps.scale.value).toBe('month')

    deps.scale.value = 'hour'
    keys.onScaleKey(key('ArrowLeft'))
    expect(deps.scale.value).toBe('year')
  })

  it('leaves the scale alone for other keys', () => {
    const { deps, keys } = setup('day')
    const event = key('ArrowUp')
    keys.onScaleKey(event)

    expect(deps.scale.value).toBe('day')
    expect(event.defaultPrevented).toBe(false)
  })

  it('steps the span on the calendar the block shows', async () => {
    const LUNAR: Ruleset = {
      id: 'lunar',
      name: 'Lunar',
      hoursPerDay: 24,
      minutesPerHour: 60,
      months: Array.from({ length: 13 }, (_, i) => ({ name: `M${i + 1}`, days: 28 })),
      leap: 'none',
      offsetHours: 0,
    }
    const deps = {
      lanes: ref(LANES),
      hiddenLanes: ref<string[]>([]),
      mainEl: ref<HTMLElement | null>(null),
      scale: ref<Scale>('day'),
      ruleset: ref(LUNAR),
      commitSpan: vi.fn<KeyboardMoveDeps['commitSpan']>(async () => true),
    }
    const keys = useKeyboardMove(deps)
    const start: EventDate = { year: 5, month: 1, day: 28, hour: null }
    const moved = { ...evt('l1') }
    moved.event = { ...moved.event, start, precision: 'day' }
    keys.onEventKey(key('ArrowRight', true), moved)
    await nextTick()

    const [, span] = vi.mocked(deps.commitSpan).mock.calls[0]
    expect(span).toEqual(keyboardSpan('move', { start, end: null }, 1, 'day', LUNAR))
    expect(span).not.toEqual(keyboardSpan('move', { start, end: null }, 1, 'day', GREGORIAN))
  })

  it('moves an event one unit with Alt+ArrowRight through commitSpan', async () => {
    const { deps, keys } = setup('year')
    const event = key('ArrowRight', true)
    keys.onEventKey(event, evt('l1'))
    await nextTick()

    expect(event.defaultPrevented).toBe(true)
    expect(deps.commitSpan).toHaveBeenCalledOnce()
    const [id, span, laneId] = vi.mocked(deps.commitSpan).mock.calls[0]
    expect(id).toBe('a')
    expect(span.start.year).toBe(6)
    expect(laneId).toBe('l1')
  })

  it('moves the event to the next own lane with Alt+ArrowDown', async () => {
    const { deps, keys } = setup('year')
    keys.onEventKey(key('ArrowDown', true), evt('l1'))
    await vi.waitFor(() => expect(deps.commitSpan).toHaveBeenCalledOnce())

    expect(vi.mocked(deps.commitSpan).mock.calls[0][2]).toBe('l2')
  })

  it('skips hidden lanes when changing lane', async () => {
    const { deps, keys } = setup('year', ['l2'])
    keys.onEventKey(key('ArrowDown', true), evt('l1'))
    await nextTick()

    expect(deps.commitSpan).not.toHaveBeenCalled()
  })

  it('ignores keys without Alt', () => {
    const { deps, keys } = setup('year')
    const event = key('ArrowRight')
    keys.onEventKey(event, evt('l1'))

    expect(event.defaultPrevented).toBe(false)
    expect(deps.commitSpan).not.toHaveBeenCalled()
  })

  it('keeps focus on the event after its write re-renders', async () => {
    const { deps, keys } = setup('year')
    const host = document.createElement('div')
    host.innerHTML = '<button data-event-id="a">A</button>'
    document.body.appendChild(host)
    deps.mainEl.value = host
    keys.onEventKey(key('ArrowRight', true), evt('l1'))

    await vi.waitFor(() => expect(document.activeElement).toBe(host.querySelector('button')))
    host.remove()
  })
})
