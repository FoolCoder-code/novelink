import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MonthWheel from './MonthWheel.vue'

const months13 = Array.from({ length: 13 }, (_, i) => ({ name: `M${i + 1}`, days: 30 }))
const months5 = months13.slice(0, 5)

let reduced = false

beforeEach(() => {
  setActivePinia(createPinia())
  reduced = false
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduced && query.includes('reduce'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  Element.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 220, height: 220 }) as DOMRect
  Element.prototype.setPointerCapture = vi.fn()
  Element.prototype.releasePointerCapture = vi.fn()
})

function mountWheel(props: Partial<{ months: { name: string; days: number }[]; modelValue: number | null; disabled: boolean; locked: boolean }> = {}) {
  return mount(MonthWheel, { props: { months: months13, modelValue: 6, ...props } })
}

const ring = (w: ReturnType<typeof mountWheel>) => w.get('svg')
const radios = (w: ReturnType<typeof mountWheel>) => w.findAll('[role="radio"]')
/** Visible month names in slot order. The DOM order is the draw order, so it is not slot order. */
const slotNames = (w: ReturnType<typeof mountWheel>) =>
  [...radios(w)].sort((a, b) => Number(a.attributes('data-slot')) - Number(b.attributes('data-slot'))).map((r) => r.attributes('aria-label'))
const checked = (w: ReturnType<typeof mountWheel>) => radios(w).find((r) => r.attributes('aria-checked') === 'true')!

/** Pointer position at the middle of ring fraction f (clockwise from the top), on a 220px ring. */
function at(f: number) {
  const t = -Math.PI / 2 + f * 2 * Math.PI
  return { clientX: 110 + 90 * Math.cos(t), clientY: 110 + 90 * Math.sin(t) }
}
/** Dispatches a pointer event at ring fraction f. jsdom has no PointerEvent, so a MouseEvent stands in. */
async function pointer(w: ReturnType<typeof mountWheel>, type: string, f: number) {
  ring(w).element.dispatchEvent(new MouseEvent(type, { bubbles: true, ...at(f) }))
  await w.vm.$nextTick()
}
/** Middle fraction of visible slot k when all months have equal days (12 slots). */
const slotMid = (k: number) => (k + 0.5) / 12

describe('MonthWheel', () => {
  it('shows at most 12 slots of a 13-month calendar and every month of a shorter one', () => {
    expect(radios(mountWheel())).toHaveLength(12)
    expect(radios(mountWheel({ months: months5, modelValue: 1 }))).toHaveLength(5)
  })

  it('marks the value as checked and points aria-activedescendant at it', () => {
    const w = mountWheel()
    expect(checked(w).attributes('aria-label')).toBe('M7')
    expect(ring(w).attributes('aria-activedescendant')).toBe(checked(w).attributes('id'))
  })

  it('shows the first month dimmed and emits nothing when the value is empty', () => {
    const w = mountWheel({ modelValue: null })
    expect(checked(w).attributes('aria-label')).toBe('M1')
    expect(w.find('.is-dim').exists()).toBe(true)
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })

  it('selects the month under a pointer press and keeps that slot selected', async () => {
    const w = mountWheel()
    await pointer(w, 'pointerdown', slotMid(3))
    expect(w.emitted('update:modelValue')).toEqual([[3]])
    expect(checked(w).attributes('data-slot')).toBe('3')
    expect(checked(w).attributes('aria-label')).toBe('M4')
  })

  it('follows the pointer while held and leaves the window in place', async () => {
    const w = mountWheel()
    const before = slotNames(w)
    await pointer(w, 'pointerdown', slotMid(1))
    await pointer(w, 'pointermove', slotMid(4))
    await ring(w).trigger('pointerup')
    expect(w.emitted('update:modelValue')).toEqual([[1], [4]])
    expect(checked(w).attributes('data-slot')).toBe('4')
    expect(slotNames(w)).toEqual(before)
  })

  it('slides the window when a drag crosses the seam, and holds while it stays in the edge slot', async () => {
    const w = mountWheel({ modelValue: 6 })
    await pointer(w, 'pointerdown', slotMid(11))
    await pointer(w, 'pointermove', slotMid(0))
    expect(w.emitted('update:modelValue')?.at(-1)).toEqual([12])
    expect(checked(w).attributes('data-slot')).toBe('11')
    expect(slotNames(w)[0]).toBe('M2')
    await pointer(w, 'pointermove', slotMid(0) + 0.01)
    expect(w.emitted('update:modelValue')).toHaveLength(2)
  })

  it('slides back when a drag crosses the seam the other way', async () => {
    const w = mountWheel({ modelValue: 6 })
    await pointer(w, 'pointerdown', slotMid(0))
    await pointer(w, 'pointermove', slotMid(11))
    expect(w.emitted('update:modelValue')?.at(-1)).toEqual([12])
    expect(checked(w).attributes('data-slot')).toBe('0')
    expect(slotNames(w)[0]).toBe('M13')
  })

  it('ignores the pointer when disabled or locked', async () => {
    for (const flag of [{ disabled: true }, { locked: true }]) {
      const w = mountWheel(flag)
      await pointer(w, 'pointerdown', slotMid(2))
      await ring(w).trigger('keydown', { key: 'ArrowDown' })
      await ring(w).trigger('wheel', { deltaY: 40 })
      expect(w.emitted('update:modelValue')).toBeUndefined()
    }
  })

  it('steps cyclically with the arrow keys', async () => {
    const w = mountWheel({ months: months5, modelValue: 0 })
    await ring(w).trigger('keydown', { key: 'ArrowDown' })
    expect(w.emitted('update:modelValue')?.at(-1)).toEqual([4])
    await ring(w).trigger('keydown', { key: 'ArrowUp' })
    expect(w.emitted('update:modelValue')?.at(-1)).toEqual([0])
  })

  it('slides the window only past the edge slot, and the selection stays on that edge', async () => {
    const w = mountWheel({ modelValue: 6 })
    for (let i = 0; i < 5; i++) await ring(w).trigger('keydown', { key: 'ArrowUp' })
    expect(checked(w).attributes('data-slot')).toBe('11')
    expect(checked(w).attributes('aria-label')).toBe('M12')
    expect(slotNames(w)[0]).toBe('M1')
    await ring(w).trigger('keydown', { key: 'ArrowUp' })
    expect(checked(w).attributes('data-slot')).toBe('11')
    expect(checked(w).attributes('aria-label')).toBe('M13')
    expect(slotNames(w)[0]).toBe('M2')
  })

  it('steps one month per wheel notch and ignores small deltas', async () => {
    const w = mountWheel({ modelValue: 6 })
    await ring(w).trigger('wheel', { deltaY: 10 })
    expect(w.emitted('update:modelValue')).toBeUndefined()
    await ring(w).trigger('wheel', { deltaY: 40 })
    await ring(w).trigger('wheel', { deltaY: -40 })
    await ring(w).trigger('wheel', { deltaY: -40 })
    expect(w.emitted('update:modelValue')).toEqual([[7], [6], [5]])
  })

  it('does not turn the ring on the first render', () => {
    expect(mountWheel().get('.mw__ring').attributes('style')).toContain('rotate(0deg)')
  })

  it('turns the ring with a short transition when the window slides', async () => {
    const w = mountWheel({ modelValue: 6 })
    for (let i = 0; i < 5; i++) await ring(w).trigger('keydown', { key: 'ArrowUp' })
    expect(w.get('.mw__ring').attributes('style')).not.toContain('rotate(30deg)')
    await ring(w).trigger('keydown', { key: 'ArrowUp' })
    // The displacement is instant; only the return to rest eases.
    expect(w.get('.mw__ring').attributes('style')).toContain('transition: none')
    expect(w.get('.mw__ring').attributes('style')).toContain('rotate(30deg)')
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(w.get('.mw__ring').attributes('style')).toContain('transition: transform 160ms')
    expect(w.get('.mw__ring').attributes('style')).toContain('rotate(0deg)')
  })

  it('changes the window instantly under reduced motion', async () => {
    reduced = true
    const w = mountWheel({ modelValue: 6 })
    for (let i = 0; i < 6; i++) await ring(w).trigger('keydown', { key: 'ArrowUp' })
    expect(checked(w).attributes('aria-label')).toBe('M13')
    expect(slotNames(w)[0]).toBe('M2')
    expect(w.get('.mw__ring').attributes('style')).toContain('transition: none')
    expect(w.get('.mw__ring').attributes('style')).toContain('rotate(0deg)')
  })
})
