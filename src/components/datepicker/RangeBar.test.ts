import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import RangeBar from './RangeBar.vue'

function mountBar(props: { startHours: number | null; endHours: number | null; invalid?: boolean }) {
  return mount(RangeBar, { props })
}

function endAt(w: ReturnType<typeof mountBar>): number {
  return parseFloat((w.get('.range-bar__mark--end').element as HTMLElement).style.left)
}

/** Distance of the end mark from the centre, where start sits. */
function reach(startHours: number, endHours: number): number {
  return Math.abs(endAt(mountBar({ startHours, endHours })) - 50)
}

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('RangeBar', () => {
  it('draws a filled start dot at the centre and a ring at the end', () => {
    const w = mountBar({ startHours: 0, endHours: 26 })
    expect((w.get('.range-bar__mark--start').element as HTMLElement).style.left).toBe('50%')
    expect(w.find('.range-bar__mark--end').exists()).toBe(true)
    expect(w.find('.range-bar__fill').exists()).toBe(true)
  })

  it('draws no marks or fill without both picks', () => {
    const w = mountBar({ startHours: 0, endHours: null })
    expect(w.find('.range-bar__mark').exists()).toBe(false)
    expect(w.find('.range-bar__fill').exists()).toBe(false)
    expect(w.classes()).toContain('is-off')
  })

  it('draws equal picks as overlapped marks in the middle', () => {
    const w = mountBar({ startHours: 100, endHours: 100 })
    expect(endAt(w)).toBe(50)
    expect((w.get('.range-bar__fill').element as HTMLElement).style.width).toBe('0%')
  })

  it('extends right for a later end and left for an earlier one', () => {
    expect(endAt(mountBar({ startHours: 0, endHours: 50 }))).toBeGreaterThan(50)
    expect(endAt(mountBar({ startHours: 50, endHours: 0 }))).toBeLessThan(50)
  })

  it('grows the span on a log scale, so one hour is visible', () => {
    const spans = [1, 10, 100, 1000, 8766, 87660]
    const reaches = spans.map((hours) => reach(0, hours))
    expect(reaches[0]).toBeGreaterThan(0)
    for (let i = 1; i < reaches.length; i++) expect(reaches[i]).toBeGreaterThan(reaches[i - 1])
  })

  it('caps the length at a century', () => {
    expect(reach(0, 876600)).toBeCloseTo(45, 5)
    expect(reach(0, 876600 * 10)).toBeCloseTo(45, 5)
    expect(reach(0, 876600 * 10)).toBe(reach(0, 876600))
  })

  it('marks an invalid range with a class and a non-colour shape', () => {
    const w = mountBar({ startHours: 50, endHours: 0, invalid: true })
    expect(w.classes()).toContain('is-invalid')
    expect(endAt(w)).toBeLessThan(50)
  })

  it('exposes an accessible name with the span in words', () => {
    const w = mountBar({ startHours: 0, endHours: 26 })
    expect(w.attributes('role')).toBe('img')
    expect(w.attributes('aria-label')).toContain('Range')
    expect(w.attributes('aria-label')).toContain('26 hours')
  })

  it('says the range is inverted in the name when invalid', () => {
    const w = mountBar({ startHours: 50, endHours: 0, invalid: true })
    expect(w.attributes('aria-label')).toContain('end before start')
  })
})
