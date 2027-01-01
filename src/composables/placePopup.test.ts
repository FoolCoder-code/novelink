import { describe, expect, it } from 'vitest'
import { placePopup, visibleBox } from './placePopup'

const view = { left: 0, top: 0, right: 1000, bottom: 800 }
const box = (left: number, top: number, right = left, bottom = top) => ({ left, top, right, bottom })
const size = { width: 200, height: 100 }

describe('placePopup', () => {
  it('opens below the anchor, at its left edge, when there is room', () => {
    expect(placePopup(box(100, 100, 140, 124), size, view, 4)).toEqual({ left: 100, top: 128, above: false })
  })

  it('flips above the anchor when only the top has room', () => {
    expect(placePopup(box(100, 700, 140, 724), size, view, 4)).toEqual({ left: 100, top: 596, above: true })
  })

  it('opens above a point near the bottom, so the menu ends at the pointer', () => {
    expect(placePopup(box(300, 780), size, view)).toEqual({ left: 300, top: 680, above: true })
  })

  it('ends at the anchor right edge when the left edge leaves no room', () => {
    expect(placePopup(box(900, 100, 960, 124), size, view)).toEqual({ left: 760, top: 124, above: false })
  })

  it('ends at the anchor right edge when asked, and starts at its left edge when that leaves no room', () => {
    expect(placePopup(box(500, 100, 524, 124), size, view, 0, 4, 'end')).toEqual({ left: 324, top: 124, above: false })
    expect(placePopup(box(20, 100, 44, 124), size, view, 0, 4, 'end')).toEqual({ left: 20, top: 124, above: false })
  })

  it('keeps the popup inside the view when neither side fits', () => {
    const tall = { width: 200, height: 700 }
    expect(placePopup(box(100, 300, 140, 324), tall, view, 0, 4)).toEqual({ left: 100, top: 96, above: false })
    expect(placePopup(box(100, 60, 140, 84), tall, view, 0, 4)).toEqual({ left: 100, top: 84, above: false })
  })

  it('starts at the view edge when the popup is wider than the view', () => {
    expect(placePopup(box(50, 100), { width: 1200, height: 100 }, view, 0, 4).left).toBe(4)
  })
})

describe('visibleBox', () => {
  it('is the part of the window that every clipping ancestor shows', () => {
    window.innerWidth = 1000
    window.innerHeight = 800
    const pane = document.createElement('div')
    pane.style.overflowY = 'auto'
    pane.getBoundingClientRect = () => ({ left: 200, top: 50, right: 1200, bottom: 700 }) as DOMRect
    const loose = document.createElement('div')
    loose.getBoundingClientRect = () => ({ left: 300, top: 300, right: 400, bottom: 400 }) as DOMRect
    const field = document.createElement('div')
    pane.append(loose)
    loose.append(field)
    document.body.append(pane)
    expect(visibleBox(field)).toEqual({ left: 200, top: 50, right: 1000, bottom: 700 })
    pane.remove()
  })
})
