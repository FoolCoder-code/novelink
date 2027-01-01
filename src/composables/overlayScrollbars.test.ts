import { afterEach, describe, expect, it, vi } from 'vitest'
import { hideOverlayScrollbarsUnder } from './overlayScrollbars'

function box(el: HTMLElement, rect: Partial<DOMRect>) {
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, ...rect, toJSON: () => ({}) }) as DOMRect
}

/** A box that scrolls down; `bar` is the room its scrollbar takes (0 for an overlay scrollbar). */
function scroller(bar: number): HTMLElement {
  const el = document.createElement('div')
  el.style.overflowY = 'auto'
  Object.defineProperty(el, 'scrollHeight', { value: 500 })
  Object.defineProperty(el, 'clientHeight', { value: 200 })
  Object.defineProperty(el, 'offsetWidth', { value: 300 })
  Object.defineProperty(el, 'clientWidth', { value: 300 - bar })
  document.body.append(el)
  return el
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('hideOverlayScrollbarsUnder', () => {
  it('hides the overlay scrollbar of a box under the popup, and gives it back on release', () => {
    const list = scroller(0)
    const row = document.createElement('div')
    list.append(row)
    const popup = document.createElement('div')
    document.body.append(popup)
    box(popup, { left: 100, top: 100, right: 260, bottom: 280, width: 160, height: 180 })
    vi.spyOn(document, 'elementsFromPoint').mockImplementation(() => [popup, row, list, document.body])
    const release = hideOverlayScrollbarsUnder(popup)
    expect(list.style.scrollbarWidth).toBe('none')
    release()
    expect(list.style.scrollbarWidth).toBe('')
  })

  it('leaves a scrollbar that takes room alone, so nothing shifts', () => {
    const list = scroller(12)
    const popup = document.createElement('div')
    document.body.append(popup)
    box(popup, { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 })
    vi.spyOn(document, 'elementsFromPoint').mockImplementation(() => [popup, list])
    hideOverlayScrollbarsUnder(popup)
    expect(list.style.scrollbarWidth).toBe('')
  })

  it('keeps the popup its own scrollbar', () => {
    const popup = scroller(0)
    box(popup, { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 })
    vi.spyOn(document, 'elementsFromPoint').mockImplementation(() => [popup])
    hideOverlayScrollbarsUnder(popup)
    expect(popup.style.scrollbarWidth).toBe('')
  })
})
