import { describe, expect, it } from 'vitest'
import { changedLabel, shownTicks } from './layout'

describe('changedLabel', () => {
  it('shows only the hour when only the hour changes', () => {
    expect(changedLabel('Y303-07-01 03:00', 'Y303-07-01 02:00')).toBe('03:00')
  })

  it('keeps the month beside a changed day', () => {
    expect(changedLabel('Y301-07-17 00:00', 'Y301-07-16 23:00')).toBe('07-17 00:00')
    expect(changedLabel('Y301-07-17', 'Y301-07-16')).toBe('07-17')
  })

  it('shows the month alone at month scale, and the whole date when the year turns', () => {
    expect(changedLabel('Y301-08', 'Y301-07')).toBe('08')
    expect(changedLabel('Y302-01', 'Y301-12')).toBe('Y302-01')
    expect(changedLabel('Y302', 'Y301')).toBe('Y302')
    expect(changedLabel('Y-3-01-01 00:00', 'Y-4-12-31 23:00')).toBe('Y-3-01-01 00:00')
  })

  it('leaves a label whole with nothing before it', () => {
    expect(changedLabel('Y301-07-16 19:00', null)).toBe('Y301-07-16 19:00')
  })
})

describe('shownTicks', () => {
  it('shows the first label fully in view whole, and only what changes everywhere else', () => {
    const ticks = ['Y301-07-16 17:00', 'Y301-07-16 18:00', 'Y301-07-16 19:00', 'Y301-07-16 20:00', 'Y301-07-17 00:00'].map((label, i) => ({ label, position: i }))
    // 18:00 sits just left of the view, cut by its edge; 19:00 is the first one fully in it.
    expect(shownTicks(ticks, 1.5).map((t) => t.shown)).toEqual(['Y301-07-16 17:00', '18:00', 'Y301-07-16 19:00', '20:00', '07-17 00:00'])
  })
})
