import { describe, expect, it } from 'vitest'
import type { EffectiveEvent, Event, EventDate, Lane } from '@/api/timeline'
import { buildLayout, DEFAULT_ROW_PITCH, densestStart, emptyLane, HAIR_PX, RANGE_BLOCK_PX, roomyTicks } from './layout'
import { ordinal } from './date'
import { GREGORIAN } from './rulesetMath'
import { clampStart, limitSpan, pxPerYear, SCALES, ticksBetween, ticksPerYear, type Scale } from './scale'

const PX_PER_YEAR = pxPerYear('year')

const d = (year: number, month: number | null = null, day: number | null = null): EventDate => ({
  year,
  month,
  day,
  hour: null,
})

function ev(id: string, title: string, start: EventDate | null, laneId: string | null, end: EventDate | null = null): EffectiveEvent {
  const event: Event = { rulesetId: null,
    id,
    title,
    laneId,
    start,
    end,
    precision: start ? 'day' : null,
    sceneId: null,
    image: null,
    createdAt: 0,
    updatedAt: 0,
  }
  return { event, source: 'own', overriddenFields: [] }
}

const lanes: Lane[] = [
  { rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
  { rulesetId: 'gregorian', id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'own' },
  { rulesetId: 'gregorian', id: 'l3', name: '空軌道', sort: 2, shape: 'circle', color: null, origin: 'own' },
]

describe('buildLayout lanes', () => {
  it('renders every lane in its given order, including empty ones', () => {
    const layout = buildLayout([ev('a', 'A', d(417), 'l2')], lanes)
    expect(layout.lanes.map((l) => l.laneId)).toEqual(['l1', 'l2', 'l3'])
    expect(layout.lanes[2].items).toEqual([])
    expect(layout.lanes[2].rows).toBe(1)
  })

  it('collects events with no lane or an unknown lane into one trailing bucket', () => {
    const layout = buildLayout([ev('a', 'A', d(417), null), ev('b', 'B', d(418), 'gone')], lanes)
    expect(layout.lanes.at(-1)?.laneId).toBeNull()
    expect(layout.lanes.at(-1)?.items.map((p) => p.event.event.id)).toEqual(['a', 'b'])
  })

  it('omits the trailing bucket when every event has a lane', () => {
    const layout = buildLayout([ev('a', 'A', d(417), 'l1')], lanes)
    expect(layout.lanes.map((l) => l.laneId)).toEqual(['l1', 'l2', 'l3'])
  })

  it('leaves unscheduled events out of the layout', () => {
    const layout = buildLayout([ev('a', 'A', null, 'l1')], lanes)
    expect(layout.lanes.every((l) => l.items.length === 0)).toBe(true)
  })
})

describe('buildLayout placement', () => {
  it('places items in date order within a lane, whatever the input order', () => {
    const layout = buildLayout(
      [ev('late', 'Late', d(419), 'l1'), ev('early', 'Early', d(416, 2), 'l1'), ev('mid', 'Mid', d(417, 3, 14), 'l1')],
      lanes,
    )
    expect(layout.lanes[0].items.map((p) => p.event.event.id)).toEqual(['early', 'mid', 'late'])
  })

  it('positions x by year from the axis start', () => {
    const layout = buildLayout([ev('a', 'A', d(415), 'l1'), ev('b', 'B', d(417), 'l1')], lanes)
    const [first, second] = layout.lanes[0].items
    expect(second.x - first.x).toBeCloseTo(2 * PX_PER_YEAR)
    expect(layout.ticks[0].position).toBe(layout.from)
    expect(layout.ticks.at(-1)?.position).toBe(layout.to)
    expect(layout.ticks.at(-1)?.label).toBe(`Y${layout.to}`)
    expect(layout.width).toBe((layout.to - layout.from) * PX_PER_YEAR)
  })

  it('makes a range as wide as the units it includes and keeps a point at marker width', () => {
    const layout = buildLayout([ev('point', 'P', d(415), 'l1'), ev('range', 'R', d(416), 'l1', d(418))], lanes)
    const [point, range] = layout.lanes[0].items
    expect(point.width).toBe(10)
    // Y416 through Y418 is three years.
    expect(range.width).toBeCloseTo(3 * PX_PER_YEAR)
  })

  it('reports the horizontal footprint used for stacking', () => {
    const layout = buildLayout([ev('a', 'ABCD', d(417), 'l1'), ev('b', 'B', d(418), 'l1', d(419))], lanes)
    const [point, range] = layout.lanes[0].items
    // The name sits in a tag right of the 10px mark: a 4px gap, then 4 Latin letters at 7px and the tag's 16px of padding and border.
    expect(point.span).toEqual({ left: point.x, right: point.x + 10 + 4 + 4 * 7 + 16 })
    expect(point).toMatchObject({ inside: false, extent: 10 + 4 + 4 * 7 + 16 })
    expect(range.span).toEqual({ left: range.x, right: range.x + range.width })
  })

  it('reserves the room a link turns in before an outside name, and none for a name inside its core', () => {
    const style = { design: 'core' as const, crowding: 'stack' as const, grouping: 'off' as const, roomBeforeName: () => 14 }
    const layout = buildLayout([ev('a', 'ABCD', d(417), 'l1'), ev('b', 'B', d(418), 'l1', d(419))], lanes, 'year', 1, undefined, DEFAULT_ROW_PITCH, GREGORIAN, null, style)
    const [point, range] = layout.lanes[0].items
    expect(point).toMatchObject({ inside: false, extent: 10 + 14 + 4 * 7 + 16 })
    expect(range.extent).toBe(range.width)
  })

  it('counts the name of a range too short to hold it in its footprint', () => {
    const [range] = buildLayout([ev('r', '一個很長很長的名稱', d(416), 'l1', d(416, 1, 2))], lanes, 'month').lanes[0].items
    expect(range.span.right).toBe(range.x + range.width + 4 + 9 * 13 + 16)
  })

  it('keeps a point with a short label beside a long label that reaches back over it', () => {
    const layout = buildLayout(
      [ev('short', 'S', d(416), 'l1'), ev('long', 'A very long title', d(417), 'l1')],
      lanes,
      'year',
      0.25,
    )
    const rows = Object.fromEntries(layout.lanes[0].items.map((p) => [p.event.event.id, p.row]))
    expect(rows).toEqual({ short: 0, long: 1 })
  })

  it('lets nearby points share a row when their labels fit beside each other', () => {
    const layout = buildLayout([ev('a', 'A', d(417), 'l1'), ev('b', 'B', d(418), 'l1')], lanes)
    const rows = Object.fromEntries(layout.lanes[0].items.map((p) => [p.event.event.id, p.row]))
    expect(rows).toEqual({ a: 0, b: 0 })
  })

  it('stacks overlapping events onto the next row', () => {
    const layout = buildLayout(
      [ev('a', 'A very long event title here', d(417), 'l1'), ev('b', 'B', d(417, 1, 2), 'l1'), ev('c', 'C', d(430), 'l1')],
      lanes,
    )
    const rows = Object.fromEntries(layout.lanes[0].items.map((p) => [p.event.event.id, p.row]))
    expect(rows).toEqual({ a: 0, b: 1, c: 0 })
    expect(layout.lanes[0].rows).toBe(2)
  })

  it('packs a pending draft after the saved events, so a draft that starts earlier leaves their rows alone', () => {
    const range = ev('range', 'R', d(418), 'l1', d(420))
    const point = ev('point', 'P', d(419), 'l1')
    const draft = ev('draft', 'D', d(416), 'l1', d(421))
    const layout = buildLayout([range, point], lanes, 'year', 1, { start: 400, years: 100 }, DEFAULT_ROW_PITCH, GREGORIAN, draft)
    const rows = Object.fromEntries(layout.lanes[0].items.map((p) => [p.event.event.id, p.row]))
    expect(rows).toEqual({ range: 0, point: 1, draft: 2 })
  })

  it('packs a real range that contains a real point onto the next row, whatever the order', () => {
    const layout = buildLayout([ev('point', 'P', d(418), 'l1'), ev('range', 'R', d(417), 'l1', d(420))], lanes)
    const rows = Object.fromEntries(layout.lanes[0].items.map((p) => [p.event.event.id, p.row]))
    expect(rows).toEqual({ range: 0, point: 1 })
  })

  it('keeps a range ending 12/31 23:00 and one starting 1/1 00:00 in the same row', () => {
    const endsAtNewYearsEve: EventDate = { year: 4, month: 12, day: 31, hour: 23 }
    const layout = buildLayout(
      [ev('test', 'Test', d(4, 1, 1), 'l1', endsAtNewYearsEve), ev('boom', '爆破', d(5, 1, 1), 'l1', d(7, 1, 1))],
      lanes,
    )
    const rows = Object.fromEntries(layout.lanes[0].items.map((p) => [p.event.event.id, p.row]))
    expect(rows).toEqual({ test: 0, boom: 0 })
    expect(layout.lanes[0].rows).toBe(1)
  })
})

describe('buildLayout scales', () => {
  it('zooms the axis with the scale and keeps ticks the same distance apart', () => {
    const events = [ev('a', 'A', d(415, 1), 'l1'), ev('b', 'B', d(416, 1), 'l1')]
    const year = buildLayout(events, lanes, 'year')
    const month = buildLayout(events, lanes, 'month')
    expect(month.pxPerYear).toBe(12 * year.pxPerYear)
    expect(month.ticks[1].label).toBe('Y414-02')
    expect(year.ticks.map((t) => t.label)).toEqual(['Y414', 'Y415', 'Y416', 'Y417'])
  })

  it('places a month-precision event at its month on a month axis', () => {
    const layout = buildLayout([ev('a', 'A', d(415, 3), 'l1'), ev('b', 'B', d(415, 5), 'l1')], lanes, 'month')
    const [first, second] = layout.lanes[0].items
    // 1 March to 1 May 415 is 61 Gregorian days, not two twelfths of a year.
    expect(second.x - first.x).toBeCloseTo((61 / 365) * layout.pxPerYear)
  })

  it('multiplies the axis width by the zoom factor', () => {
    const events = [ev('a', 'A', d(415), 'l1'), ev('b', 'B', d(417), 'l1')]
    const base = buildLayout(events, lanes, 'year', 1)
    const zoomed = buildLayout(events, lanes, 'year', 1.5)
    expect(zoomed.pxPerYear).toBeCloseTo(1.5 * base.pxPerYear)
    expect(zoomed.lanes[0].items[1].x - zoomed.lanes[0].items[0].x).toBeCloseTo(2 * 1.5 * PX_PER_YEAR)
  })

  it('defaults to the year scale', () => {
    const events = [ev('a', 'A', d(415), 'l1')]
    expect(buildLayout(events, lanes).pxPerYear).toBe(buildLayout(events, lanes, 'year').pxPerYear)
  })
})

describe('buildLayout without events', () => {
  it('still lays out one row per lane, so empty rails render', () => {
    const layout = buildLayout([], lanes)
    expect(layout.lanes.map((l) => l.laneId)).toEqual(['l1', 'l2', 'l3'])
    expect(layout.lanes.every((l) => l.items.length === 0 && l.rows === 1)).toBe(true)
  })
})

describe('buildLayout calendar ticks', () => {
  it('follows real month lengths, so 28 February is followed by 1 March in a common year', () => {
    const labels = buildLayout([ev('a', 'A', d(417, 2, 27), 'l1', d(417, 3, 2))], lanes, 'day').ticks.map((t) => t.label)
    expect(labels[labels.indexOf('Y417-02-28') + 1]).toBe('Y417-03-01')
    expect(labels).not.toContain('Y417-02-29')
    expect(labels).toContain('Y416-02-29')
  })
})

describe('buildLayout day and hour scales', () => {
  it('ticks each day and hour, labelled at that unit', () => {
    const events = [ev('a', 'A', d(417, 8, 14), 'l1')]
    const days = buildLayout(events, lanes, 'day')
    expect(days.ticks.find((t) => t.label === 'Y417-08-14')?.position).toBeCloseTo(417 + (31 * 7 + 13) / 372)
    expect(days.pxPerYear).toBe(pxPerYear('day'))
    const hours = buildLayout(events, lanes, 'hour')
    expect(hours.ticks[1].label).toBe('Y416-01-01 01:00')
  })
})

describe('buildLayout windowed ticks', () => {
  it('builds only the hour ticks near the window for a 100-year range', () => {
    const events = [ev('a', 'A', d(300), 'l1'), ev('b', 'B', d(399), 'l1')]
    const window = { start: 350, years: 1200 / pxPerYear('hour') }
    expect(buildLayout(events, lanes, 'hour', 1, window).ticks.length).toBeLessThan(500)
  })

  it('keeps every tick that the window shows, as the full list would', () => {
    const events = [ev('a', 'A', d(414, 2, 3), 'l1'), ev('b', 'B', d(416, 11, 20), 'l2')]
    let seed = 7
    const random = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    for (const scale of SCALES as readonly Scale[]) {
      const { from, to } = buildLayout(events, lanes, scale, 1)
      for (let i = 0; i < 25; i++) {
        const years = 0.001 + random() * (to - from)
        const start = from - 1 + random() * (to - from + 2)
        const edge = 1 / ticksPerYear(scale)
        const at = clampStart(start, limitSpan(years))
        const full = ticksBetween(at - 2, at + years + 2, scale)
        const shown = (t: { position: number }) => t.position >= at - edge && t.position <= at + years + edge
        const windowed = buildLayout(events, lanes, scale, 1, { start, years }).ticks
        expect(windowed.filter(shown)).toEqual(full.filter(shown))
      }
    }
  }, 30000)
})

describe('buildLayout unbounded window', () => {
  it('opens at year 0 with no events, and the window runs past it', () => {
    const layout = buildLayout([], lanes, 'year', 1, { start: -3, years: 1 })
    expect(layout.start).toBe(-3)
    expect(layout.eventFrom).toBeNull()
    expect(layout.ticks.map((t) => t.position)).toContain(-3)
  })

  it('keeps the window origin near its edge far from the events', () => {
    const layout = buildLayout([ev('a', 'A', d(415), 'l1')], lanes, 'month', 1, { start: 50000.5, years: 2 })
    expect(layout.start).toBe(50000.5)
    expect(layout.from).toBe(50000)
    expect(layout.width / layout.pxPerYear).toBeLessThan(5)
  })

  it('reports the first and last event years, with the one-year pad', () => {
    const layout = buildLayout([ev('a', 'A', d(415), 'l1'), ev('b', 'B', d(417, 2), 'l1', d(418))], lanes)
    expect(layout.eventFrom).toBe(414)
    // Through Y418 stops at Y419, padded by a year.
    expect(layout.eventTo).toBe(420)
  })
})

describe('buildLayout row pitch', () => {
  const ranges = [ev('a', 'A', d(1), 'l1', d(3)), ev('b', 'B', d(2), 'l1', d(4))]
  const points = [ev('a', 'A', d(1), 'l1'), ev('b', 'B', d(1), 'l1')]
  const mixed = [ev('p', 'P', d(1), 'l1'), ev('r', 'R', d(1), 'l1', d(3))]
  const tops = (events: EffectiveEvent[], pitch?: number) => buildLayout(events, lanes, 'year', 1, undefined, pitch).lanes[0]!.rowTops

  it('defaults to 38px a row for range, point, mixed and empty lanes, starting half a gap down', () => {
    expect(DEFAULT_ROW_PITCH).toBe(38)
    expect(tops(ranges)).toEqual([5, 43])
    expect(tops(points)).toEqual([5, 43])
    expect(tops(mixed)).toEqual([5, 43])
    expect(buildLayout([], lanes).lanes[0]!.height).toBe(38)
  })

  it('lets zero-pitch range rows touch edge to edge', () => {
    expect(tops(ranges, 0)).toEqual([0, RANGE_BLOCK_PX])
  })

  it('keeps point labels clear of the next row even at zero pitch', () => {
    expect(tops(points, 0)).toEqual([0, RANGE_BLOCK_PX])
    expect(tops(mixed, 0)).toEqual([0, RANGE_BLOCK_PX])
  })

  it('follows the chosen pitch above the minimum', () => {
    expect(tops(ranges, 32)).toEqual([2, 34])
    expect(tops(points, 64)).toEqual([18, 82])
  })

  it('sizes a lane by its rows alone, with even space above and below', () => {
    const lane = buildLayout([ev('r', 'R', d(1), 'l1', d(3)), ev('p', 'P', d(2), 'l1')], lanes, 'year', 1, undefined, 0).lanes[0]!
    expect(lane.rowTops).toEqual([0, RANGE_BLOCK_PX])
    expect(lane.height).toBe(2 * RANGE_BLOCK_PX)
    const loose = buildLayout([ev('a', 'A', d(1), 'l1', d(3)), ev('b', 'B', d(1), 'l1', d(3)), ev('c', 'C', d(1), 'l1', d(3))], lanes).lanes[0]!
    expect(loose.rowTops).toEqual([5, 43, 81])
    expect(loose.height).toBe(3 * 38)
    // Space above the first row equals space below the last one.
    expect(loose.rowTops[0]).toBe(loose.height - (loose.rowTops[2]! + RANGE_BLOCK_PX))
  })

  it('makes an empty lane and the unassigned lane only as tall as their rows', () => {
    expect(emptyLane('l1', RANGE_BLOCK_PX).height).toBe(RANGE_BLOCK_PX)
    const unassigned = [ev('a', 'A', d(1), null, d(3)), ev('b', 'B', d(1), null, d(3)), ev('c', 'C', d(1), null, d(3))]
    const rail = buildLayout(unassigned, lanes, 'year', 1, undefined, RANGE_BLOCK_PX).lanes.find((lane) => lane.laneId === null)!
    expect(rail.height).toBe(3 * RANGE_BLOCK_PX)
  })

  it('draws a range narrower than a marker at its true place and width, never thinner than a hair', () => {
    // 1 to 10 January, ten days, is about 3px wide at year scale and 40px at month scale; an hour is far under a pixel.
    const short = [ev('s', 'S', d(1, 1, 1), 'l1', d(1, 1, 10))]
    const year = buildLayout(short, lanes, 'year')
    const item = year.lanes[0]!.items[0]!
    const px = year.pxPerYear
    expect(item.compact).toBe(true)
    expect(item.x).toBeCloseTo((ordinal(d(1, 1, 1)) - year.from) * px, 9)
    expect(item.width).toBeCloseTo((ordinal(d(1, 1, 11)) - ordinal(d(1, 1, 1))) * px, 9)
    expect(buildLayout(short, lanes, 'month').lanes[0]!.items[0]!.compact).toBe(false)
    const hour = buildLayout([ev('h', 'H', { year: 1, month: 6, day: 1, hour: 3 }, 'l1', { year: 1, month: 6, day: 1, hour: 4 })], lanes, 'year')
    const tiny = hour.lanes[0]!.items[0]!
    expect(tiny.x).toBeCloseTo((ordinal({ year: 1, month: 6, day: 1, hour: 3 }) - hour.from) * hour.pxPerYear, 9)
    expect(tiny.width).toBe(HAIR_PX)
  })

  it('centres a point marker on its time', () => {
    const at = buildLayout([ev('p', 'P', d(1, 6, 1), 'l1')], lanes, 'year')
    const item = at.lanes[0]!.items[0]!
    expect(item.x + item.width / 2).toBeCloseTo((ordinal(d(1, 6, 1)) - at.from) * at.pxPerYear, 9)
  })
})

describe('buildLayout opening window', () => {
  it('opens where the events are densest when no view start is kept', () => {
    const events = [ev('a', 'Old', d(1), 'l1'), ev('b', 'B', d(301), 'l1'), ev('c', 'C', d(302), 'l1'), ev('e', 'E', d(304), 'l2')]
    const layout = buildLayout(events, lanes, 'year', 1, { start: null, years: 8 })
    expect(layout.start).toBeCloseTo((301 + 304) / 2 - 4, 0)
    expect(buildLayout(events, lanes, 'year', 1, { start: 5, years: 8 }).start).toBe(5)
  })
})

describe('densestStart', () => {
  it('centres the window on the place that holds the most event starts', () => {
    const starts = [1, 87, 186, 299, 302, 302.5, 303, 305]
    expect(densestStart(starts, 8)).toBeCloseTo((302 + 305) / 2 - 4)
  })

  it('takes the first of equally dense places, and nothing without events or a measured window', () => {
    expect(densestStart([10, 11, 50, 51], 5)).toBeCloseTo(10.5 - 2.5)
    expect(densestStart([], 5)).toBeNull()
    expect(densestStart([3], 0)).toBeNull()
  })
})

describe('roomyTicks', () => {
  it('drops the label of a unit too short for it, and keeps the last one', () => {
    const ticks = [
      { position: 0, label: 'Y0-12' },
      { position: 0.98, label: 'Y0-13' },
      { position: 1, label: 'Y1-01' },
      { position: 1.1, label: 'Y1-02' },
    ]
    expect(roomyTicks(ticks, 1200).map((t) => t.label)).toEqual(['Y0-12', 'Y1-01', 'Y1-02'])
  })
})
