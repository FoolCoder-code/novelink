import { describe, expect, it } from 'vitest'
import { MAX_ZOOM, MIN_ZOOM, fitView, hitTest, labelFade, parseViewport, toScreen, toWorld, wheelFactor, zoomAt } from './viewport'

describe('viewport transforms', () => {
  it('round-trips between world and screen', () => {
    const view = { zoom: 2, panX: 30, panY: -10 }
    const screen = toScreen({ x: 5, y: 7 }, view)
    expect(screen).toEqual({ x: 40, y: 4 })
    expect(toWorld(screen, view)).toEqual({ x: 5, y: 7 })
  })

  it('keeps the anchor point still while zooming', () => {
    const view = { zoom: 1, panX: 100, panY: 50 }
    const anchor = { x: 300, y: 200 }
    const before = toWorld(anchor, view)
    const next = zoomAt(view, 2, anchor)
    expect(next.zoom).toBe(2)
    expect(toWorld(anchor, next)).toEqual(before)
  })

  it('clamps zoom to the allowed range', () => {
    expect(zoomAt({ zoom: 1, panX: 0, panY: 0 }, 100, { x: 0, y: 0 }).zoom).toBe(MAX_ZOOM)
    expect(zoomAt({ zoom: 1, panX: 0, panY: 0 }, 0.0001, { x: 0, y: 0 }).zoom).toBe(MIN_ZOOM)
  })

  it('fits points inside the viewport and centres them', () => {
    const view = fitView([{ x: -100, y: -50 }, { x: 100, y: 50 }], 800, 600)
    const a = toScreen({ x: -100, y: -50 }, view)
    const b = toScreen({ x: 100, y: 50 }, view)
    expect(a.x).toBeGreaterThanOrEqual(0)
    expect(b.x).toBeLessThanOrEqual(800)
    expect((a.x + b.x) / 2).toBeCloseTo(400)
    expect((a.y + b.y) / 2).toBeCloseTo(300)
  })

  it('centres the origin when there is nothing to fit', () => {
    expect(fitView([], 800, 600)).toEqual({ zoom: 1, panX: 400, panY: 300 })
  })
})

describe('wheelFactor', () => {
  it('zooms by half as much again per notch, in lines and pages too', () => {
    expect(wheelFactor({ deltaY: -120, deltaMode: 0 })).toBeCloseTo(1.5)
    expect(wheelFactor({ deltaY: 120, deltaMode: 0 })).toBeCloseTo(1 / 1.5)
    expect(wheelFactor({ deltaY: -3, deltaMode: 1 })).toBeCloseTo(1.5)
    expect(wheelFactor({ deltaY: 1, deltaMode: 2 })).toBeLessThan(0.1)
    expect(wheelFactor({ deltaY: -2, deltaMode: 0 })).toBeLessThan(1.01)
  })
})

describe('labelFade', () => {
  it('shows labels at or above the threshold and hides them well below it', () => {
    expect(labelFade(0.5, 0.5)).toBe(1)
    expect(labelFade(2, 0.5)).toBe(1)
    expect(labelFade(0.25, 0.5)).toBe(0)
    expect(labelFade(0.5 / Math.SQRT2, 0.5)).toBeCloseTo(0.5)
    expect(labelFade(0.01, 0)).toBe(1)
  })
})

describe('hitTest', () => {
  const view = { zoom: 1, panX: 0, panY: 0 }
  const targets = [
    { id: 'back', x: 10, y: 10, radius: 20 },
    { id: 'front', x: 20, y: 10, radius: 10 },
  ]

  it('returns the topmost node under the pointer', () => {
    expect(hitTest(targets, { x: 22, y: 10 }, view)).toBe('front')
  })

  it('returns null on empty background', () => {
    expect(hitTest(targets, { x: 300, y: 300 }, view)).toBeNull()
  })
})

describe('parseViewport', () => {
  it('reads a saved view', () => {
    expect(parseViewport('{"zoom":1.5,"panX":-20,"panY":33.5}')).toEqual({ zoom: 1.5, panX: -20, panY: 33.5 })
  })

  it.each([
    ['nothing saved', null],
    ['not JSON', '{"zoom":'],
    ['not an object', '42'],
    ['a missing field', '{"zoom":1,"panX":0}'],
    ['a string number', '{"zoom":"1","panX":0,"panY":0}'],
    ['zoom below the range', '{"zoom":0.005,"panX":0,"panY":0}'],
    ['zoom above the range', '{"zoom":9,"panX":0,"panY":0}'],
    ['a pan too big to be a number', '{"zoom":1,"panX":1e999,"panY":0}'],
  ])('refuses %s', (_name, raw) => {
    expect(parseViewport(raw)).toBeNull()
  })
})
