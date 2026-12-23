import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { DEFAULT_APPEARANCE, parseAppearance, useAppearanceStore } from './appearance'

const root = document.documentElement

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  root.removeAttribute('data-bg')
  root.removeAttribute('style')
  root.classList.remove('fx-spec', 'fx-shadow', 'fx-spot')
})

describe('parseAppearance', () => {
  it('starts with grain, no motion and no effects', () => {
    const d = parseAppearance(null)
    expect(d).toEqual(DEFAULT_APPEARANCE)
    expect(d.mode).toBe('grain')
    expect(d.animate).toBe(false)
    expect(d.glassHighlight).toBe(false)
    expect(d.layeredShadow).toBe(false)
  })

  it('falls back on unreadable or invalid values and clamps ranges', () => {
    expect(parseAppearance('not json')).toEqual(DEFAULT_APPEARANCE)
    const p = parseAppearance(JSON.stringify({ mode: 'plaid', density: { grain: 400, contour: -3 }, grainPx: 99, animate: 'yes' }))
    expect(p.mode).toBe('grain')
    expect(p.density).toEqual({ grain: 100, contour: 0, marble: 30, image: 40 })
    expect(p.grainPx).toBe(6)
    expect(p.animate).toBe(false)
  })
})

describe('useAppearanceStore', () => {
  it('applies the saved mode, density and effects to <html> at creation', () => {
    localStorage.setItem('novelink.appearance', JSON.stringify({ mode: 'contour', density: { contour: 80 }, spotlight: true, glassHighlight: true }))
    useAppearanceStore()
    expect(root.dataset.bg).toBe('contour')
    expect(root.style.getPropertyValue('--bgv')).toBe('0.8')
    expect(root.classList.contains('fx-spot')).toBe(true)
    expect(root.classList.contains('fx-spec')).toBe(true)
    expect(root.classList.contains('fx-shadow')).toBe(false)
  })

  it('keeps one density per mode and persists changes', async () => {
    const a = useAppearanceStore()
    a.state.density.grain = 10
    a.state.mode = 'marble'
    await nextTick()
    expect(root.style.getPropertyValue('--bgv')).toBe('0.3')
    a.state.mode = 'grain'
    await nextTick()
    expect(root.style.getPropertyValue('--bgv')).toBe('0.1')
    expect(JSON.parse(localStorage.getItem('novelink.appearance')!).density.grain).toBe(10)
  })

  it('spotlight only counts on the contour background; none draws nothing', async () => {
    const a = useAppearanceStore()
    a.state.spotlight = true
    await nextTick()
    expect(root.classList.contains('fx-spot')).toBe(false)
    a.state.mode = 'none'
    await nextTick()
    expect(root.dataset.bg).toBe('none')
    expect(root.style.getPropertyValue('--bgv')).toBe('0')
  })
})
