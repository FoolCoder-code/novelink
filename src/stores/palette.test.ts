import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { usePaletteStore } from './palette'

beforeEach(() => {
  setActivePinia(createPinia())
  document.body.innerHTML = ''
})

describe('usePaletteStore', () => {
  it('toggles open and closed', () => {
    const palette = usePaletteStore()
    palette.toggle()
    expect(palette.isOpen).toBe(true)
    palette.toggle()
    expect(palette.isOpen).toBe(false)
  })

  it('returns focus to the element that was focused before opening', () => {
    const button = document.createElement('button')
    document.body.append(button)
    button.focus()
    const palette = usePaletteStore()
    palette.open()
    document.body.append(document.createElement('input'))
    palette.close()
    expect(document.activeElement).toBe(button)
  })

  it('does not steal focus back when the remembered element was removed', () => {
    const button = document.createElement('button')
    document.body.append(button)
    button.focus()
    const palette = usePaletteStore()
    palette.open()
    button.remove()
    expect(() => palette.close()).not.toThrow()
    expect(palette.isOpen).toBe(false)
  })

  it('keeps the first focus target when opened twice', () => {
    const first = document.createElement('button')
    const second = document.createElement('button')
    document.body.append(first, second)
    first.focus()
    const palette = usePaletteStore()
    palette.open()
    second.focus()
    palette.open()
    palette.close()
    expect(document.activeElement).toBe(first)
  })
})
