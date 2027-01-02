import { afterEach, describe, expect, it, vi } from 'vitest'
import { fitWidth } from './useCellWidth'

/** Each character measures 10px, as a canvas would with a fixed-width font. */
function stubCanvas() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    font: '',
    measureText: (text: string) => ({ width: text.length * 10 }),
  } as unknown as CanvasRenderingContext2D)
}

function box(className: string, width: number, text = ''): HTMLElement {
  const el = document.createElement('span')
  el.className = className
  el.textContent = text
  Object.defineProperty(el, 'offsetWidth', { value: width })
  return el
}

describe('fitWidth', () => {
  afterEach(() => vi.restoreAllMocks())

  it('counts the stretched type label by its text, not by the room it fills', () => {
    stubCanvas()
    const grid = document.createElement('div')
    Object.defineProperty(grid, 'clientWidth', { value: 800 })
    const cell = document.createElement('div')
    const head = document.createElement('div')
    head.className = 'nl-slot__head'
    head.append(box('nl-slot__label', 60, '年齡'), box('nl-slot__type', 500, 'NUMBER'))
    cell.append(head)
    // 60px label + 60px of type text = 120px: two 100px eighths, not six.
    expect(fitWidth(cell, 'NUMBER', grid)).toBe(2)
  })
})
