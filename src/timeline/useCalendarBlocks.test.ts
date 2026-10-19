import { computed, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import type { EffectiveEvent, Lane } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { GREGORIAN, yearHours } from './rulesetMath'
import { pxPerYear as pxPerYearAt, syncPosition } from './syncAxis'
import { pxPerYear as scalePxPerYear, TICK_PX, ticksPerYearOn } from './scale'
import { calendarBlocks, sharedPxPerHour, syncedStart, syncedZoom, useCalendarBlocks } from './useCalendarBlocks'

function calendar(id: string, name: string, offsetHours = 0): Ruleset {
  return {
    id,
    name,
    hoursPerDay: 24,
    minutesPerHour: 60,
    months: Array.from({ length: 13 }, (_, i) => ({ name: `M${i + 1}`, days: 28 })),
    leap: 'none',
    offsetHours,
  }
}

const LUNAR = calendar('lunar', '月曆 Lunar')
const ALPHA = calendar('alpha', 'Alpha')
const SHIFTED = calendar('shifted', 'Shifted', 24 * 90)

function lane(id: string, rulesetId: string): Lane {
  return { id, name: id, sort: 0, shape: 'circle', color: null, origin: 'own', rulesetId }
}

function item(id: string, rulesetId: string | null, laneId: string | null = null): EffectiveEvent {
  return {
    event: {
      id,
      title: id,
      laneId,
      rulesetId,
      start: { year: 2000, month: 1, day: 1, hour: null },
      end: null,
      precision: 'day',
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

describe('calendarBlocks', () => {
  it('shows only Gregorian when no lane or event uses another calendar', () => {
    const blocks = calendarBlocks([lane('g1', 'gregorian')], [item('a', null, 'g1')], [GREGORIAN, LUNAR])
    expect(blocks.map((b) => b.id)).toEqual(['gregorian'])
  })

  it('adds a block for a calendar a lane uses', () => {
    const blocks = calendarBlocks([lane('l1', 'lunar')], [], [GREGORIAN, LUNAR])
    expect(blocks.map((b) => b.id)).toEqual(['gregorian', 'lunar'])
    expect(blocks[1]!.name).toBe('月曆 Lunar')
  })

  it('adds a block for a calendar an event uses, and reads a null calendar as Gregorian', () => {
    expect(calendarBlocks([], [item('a', 'lunar'), item('b', null)], [GREGORIAN, LUNAR]).map((b) => b.id)).toEqual(['gregorian', 'lunar'])
  })

  it('shows Gregorian first and the other calendars by name, each once', () => {
    const blocks = calendarBlocks(
      [lane('l1', 'lunar'), lane('l2', 'lunar'), lane('l3', 'alpha')],
      [item('a', 'lunar')],
      [GREGORIAN, LUNAR, ALPHA],
    )
    expect(blocks.map((b) => b.id)).toEqual(['gregorian', 'alpha', 'lunar'])
  })

  it('keeps the Gregorian block even when nothing is on it', () => {
    expect(calendarBlocks([lane('l1', 'lunar')], [], [LUNAR])[0]!.ruleset).toEqual(GREGORIAN)
  })
})

describe('sync math', () => {
  it('moves a Gregorian position to the same instant on another calendar', () => {
    const at = syncedStart(2024.5, GREGORIAN, LUNAR)
    expect(at).toBeCloseTo(syncPosition({ position: 2024.5, from: { ruleset: GREGORIAN, offsetHours: 0 }, to: { ruleset: LUNAR, offsetHours: 0 } }), 9)
    expect(at).not.toBeCloseTo(2024.5, 3)
  })

  it('applies the other calendar offset', () => {
    expect(syncedStart(2024.5, GREGORIAN, SHIFTED)).not.toBeCloseTo(syncedStart(2024.5, GREGORIAN, LUNAR), 3)
  })

  it('returns to the start after a round trip', () => {
    const there = syncedStart(2024.25, GREGORIAN, SHIFTED)
    expect(syncedStart(there, SHIFTED, GREGORIAN)).toBeCloseTo(2024.25, 9)
  })

  it('gives each calendar the same pixels per hour as the Gregorian reference', () => {
    const pph = sharedPxPerHour('month', 1.5)
    for (const ruleset of [GREGORIAN, LUNAR, SHIFTED]) {
      const zoom = syncedZoom(pph, 'month', ruleset)
      const pxPerYear = TICK_PX * ticksPerYearOn('month', ruleset) * zoom
      expect(pxPerYear / yearHours(ruleset)).toBeCloseTo(pph, 9)
      expect(pxPerYearAt(pph, ruleset)).toBeCloseTo(pxPerYear, 9)
    }
  })

  it('keeps the page zoom on the Gregorian block', () => {
    expect(syncedZoom(sharedPxPerHour('year', 2), 'year', GREGORIAN)).toBeCloseTo(2, 9)
    expect(scalePxPerYear('year')).toBe(TICK_PX * ticksPerYearOn('year', GREGORIAN))
  })
})

function setup(sync: boolean, extra: EffectiveEvent[] = [item('x', 'lunar')]) {
  const deps = {
    lanes: ref<Lane[]>([lane('g1', 'gregorian'), lane('l1', 'lunar')]),
    events: ref<EffectiveEvent[]>([item('a', null, 'g1'), ...extra]),
    rulesets: ref<Ruleset[]>([GREGORIAN, LUNAR]),
    scale: ref<'year' | 'month' | 'day' | 'hour' | 'quarter'>('year'),
    zoom: ref(1),
    sync: ref(sync),
  }
  return { deps, blocks: useCalendarBlocks({ ...deps, sync: computed(() => deps.sync.value) }) }
}

describe('useCalendarBlocks', () => {
  it('keeps every block on its own view start when sync is off', () => {
    const { blocks } = setup(false)
    blocks.pan('gregorian', 2030)
    expect(blocks.viewStartOf('gregorian')).toBe(2030)
    expect(blocks.viewStartOf('lunar')).toBeNull()
  })

  it('moves the other blocks by the offset-aware amount when sync is on', () => {
    const { blocks } = setup(true)
    blocks.pan('gregorian', 2030.5)
    expect(blocks.viewStartOf('lunar')).toBeCloseTo(syncedStart(2030.5, GREGORIAN, LUNAR), 9)
    blocks.pan('lunar', blocks.viewStartOf('lunar')!)
    expect(blocks.viewStartOf('gregorian')).toBeCloseTo(2030.5, 6)
  })

  it('uses the page zoom for every block when sync is off', () => {
    const { blocks, deps } = setup(false)
    deps.zoom.value = 1.5
    for (const block of blocks.blocks.value) expect(blocks.zoomOf(block)).toBe(1.5)
  })

  it('derives each block zoom from the shared pixels per hour when sync is on', () => {
    const { blocks, deps } = setup(true)
    deps.zoom.value = 1.5
    const [gregorian, lunar] = blocks.blocks.value
    expect(blocks.zoomOf(gregorian!)).toBeCloseTo(1.5, 9)
    expect(blocks.zoomOf(lunar!)).toBeCloseTo(syncedZoom(sharedPxPerHour('year', 1.5), 'year', LUNAR), 9)
  })

  it('keeps the page zoom with one block even when sync is on', () => {
    const { blocks, deps } = setup(true, [])
    deps.lanes.value = [lane('g1', 'gregorian')]
    deps.events.value = [item('a', null, 'g1')]
    deps.zoom.value = 0.75
    expect(blocks.blocks.value).toHaveLength(1)
    expect(blocks.zoomOf(blocks.blocks.value[0]!)).toBe(0.75)
  })

  it('gives each block only its own lanes and events', () => {
    const { blocks } = setup(false)
    expect(blocks.lanesOf('lunar').map((l) => l.id)).toEqual(['l1'])
    expect(blocks.eventsOf('gregorian').map((e) => e.event.id)).toEqual(['a'])
    expect(blocks.eventsOf('lunar').map((e) => e.event.id)).toEqual(['x'])
  })
})
