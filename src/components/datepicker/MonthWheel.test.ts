import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MonthWheel from './MonthWheel.vue'

const monthsOf = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `M${i + 1}`, days: 30 }))
const months12 = monthsOf(12)
const months13 = monthsOf(13)
const months7 = monthsOf(7)
const months5 = monthsOf(5)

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
  return mount(MonthWheel, { props: { months: months12, modelValue: null, ...props } })
}

type Wheel = ReturnType<typeof mountWheel>
const ring = (w: Wheel) => w.get('svg')
const radios = (w: Wheel) => w.findAll('[role="radio"]')
/** Visible month names in slot order. The DOM order is the draw order, so it is not slot order. */
const slotNames = (w: Wheel) =>
  [...radios(w)].sort((a, b) => Number(a.attributes('data-slot')) - Number(b.attributes('data-slot'))).map((r) => r.attributes('aria-label'))
const checked = (w: Wheel) => radios(w).find((r) => r.attributes('aria-checked') === 'true')!
const lastEmit = (w: Wheel) => w.emitted('update:modelValue')?.at(-1)?.[0]
const key = async (w: Wheel, k: string, times = 1) => {
  for (let i = 0; i < times; i++) await ring(w).trigger('keydown', { key: k })
}

/** Pointer position at the middle of ring fraction f (clockwise from the top), on a 220px ring. */
function at(f: number) {
  const t = -Math.PI / 2 + f * 2 * Math.PI
  return { clientX: 110 + 90 * Math.cos(t), clientY: 110 + 90 * Math.sin(t) }
}
/** Dispatches a pointer event at ring fraction f. jsdom has no PointerEvent, so a MouseEvent stands in. */
async function pointer(w: Wheel, type: string, f: number) {
  ring(w).element.dispatchEvent(new MouseEvent(type, { bubbles: true, ...at(f) }))
  await w.vm.$nextTick()
}
/** Middle fraction of slot k. The ring always has 12 equal slots. */
const slotMid = (k: number) => (k + 0.5) / 12

describe('MonthWheel', () => {
  it('always draws 12 equal slots, whatever the month count', () => {
    for (const months of [months5, months7, months12, months13]) {
      expect(radios(mountWheel({ months }))).toHaveLength(12)
    }
  })

  it('shows 1月 to 12月 in order on the Gregorian calendar and selects the first month by default', () => {
    const w = mountWheel()
    expect(slotNames(w)).toEqual(months12.map((m) => m.name))
    expect(checked(w).attributes('aria-label')).toBe('M1')
    expect(checked(w).attributes('data-slot')).toBe('0')
  })

  it('repeats a 5-month list cyclically to fill the 12 slots', () => {
    expect(slotNames(mountWheel({ months: months5, modelValue: 0 }))).toEqual([
      'M1', 'M2', 'M3', 'M4', 'M5', 'M1', 'M2', 'M3', 'M4', 'M5', 'M1', 'M2',
    ])
  })

  it('repeats a 7-month list cyclically to fill the 12 slots', () => {
    expect(slotNames(mountWheel({ months: months7, modelValue: 0 }))).toEqual([
      'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M1', 'M2', 'M3', 'M4', 'M5',
    ])
  })

  it('marks the value as checked and points aria-activedescendant at it', () => {
    const w = mountWheel({ modelValue: 6 })
    expect(checked(w).attributes('aria-label')).toBe('M7')
    expect(ring(w).attributes('aria-activedescendant')).toBe(checked(w).attributes('id'))
  })

  it('shows the first month dimmed and emits nothing when the value is empty', () => {
    const w = mountWheel({ modelValue: null })
    expect(checked(w).attributes('aria-label')).toBe('M1')
    expect(w.find('.is-dim').exists()).toBe(true)
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })

  it('selects the month under a pointer press, with each slot as its own target', async () => {
    const w = mountWheel({ months: months5, modelValue: 0 })
    await pointer(w, 'pointerdown', slotMid(7))
    expect(w.emitted('update:modelValue')).toEqual([[2]])
    expect(checked(w).attributes('data-slot')).toBe('7')
  })

  it('hover alone changes nothing', async () => {
    const w = mountWheel({ modelValue: 3 })
    const before = slotNames(w)
    await pointer(w, 'pointermove', slotMid(9))
    await pointer(w, 'pointermove', slotMid(2))
    expect(w.emitted('update:modelValue')).toBeUndefined()
    expect(slotNames(w)).toEqual(before)
    expect(checked(w).attributes('data-slot')).toBe('3')
  })

  it('steps the selection one month at a time while dragging, and never more than one per move', async () => {
    const w = mountWheel({ months: months13, modelValue: 0 })
    await pointer(w, 'pointerdown', slotMid(1))
    await pointer(w, 'pointermove', slotMid(9))
    expect(w.emitted('update:modelValue')).toEqual([[1], [0]])
  })

  it('sweeps the whole ring of a 13-month calendar through consecutive months, with no skip and no jump over one', async () => {
    const w = mountWheel({ months: months13, modelValue: 0 })
    const seen: number[] = []
    await pointer(w, 'pointerdown', slotMid(0))
    seen.push(lastEmit(w) as number)
    // One full turn of the pointer, plus the step back into the first slot.
    for (let k = 1; k <= 12; k++) {
      await pointer(w, 'pointermove', slotMid(k % 12))
      seen.push(lastEmit(w) as number)
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(new Set(seen).size).toBe(13)
  })

  it('sweeps a 12-month calendar through consecutive months, wrapping from December to January', async () => {
    const w = mountWheel({ months: months12, modelValue: 0 })
    const seen: number[] = []
    await pointer(w, 'pointerdown', slotMid(0))
    seen.push(lastEmit(w) as number)
    for (let k = 1; k <= 12; k++) {
      await pointer(w, 'pointermove', slotMid(k % 12))
      seen.push(lastEmit(w) as number)
    }
    for (let i = 1; i < seen.length; i++) expect((seen[i] - seen[i - 1] + 12) % 12).toBe(1)
  })

  it('sweeps a 7-month calendar slot by slot, every slot being its own target', async () => {
    const w = mountWheel({ months: months7, modelValue: 0 })
    const slots: number[] = []
    await pointer(w, 'pointerdown', slotMid(0))
    slots.push(Number(checked(w).attributes('data-slot')))
    for (let k = 1; k <= 12; k++) {
      await pointer(w, 'pointermove', slotMid(k % 12))
      slots.push(Number(checked(w).attributes('data-slot')))
    }
    for (let i = 1; i < slots.length; i++) expect((slots[i] - slots[i - 1] + 12) % 12).toBe(1)
  })

  it('ignores the pointer when disabled or locked', async () => {
    for (const flag of [{ disabled: true }, { locked: true }]) {
      const w = mountWheel({ ...flag, modelValue: 0 })
      await pointer(w, 'pointerdown', slotMid(2))
      await key(w, 'ArrowDown')
      await ring(w).trigger('wheel', { deltaY: 40 })
      expect(w.emitted('update:modelValue')).toBeUndefined()
    }
  })

  it('steps forward with ArrowRight and ArrowUp, and backward with ArrowLeft and ArrowDown', async () => {
    const w = mountWheel({ months: months5, modelValue: 0 })
    await key(w, 'ArrowRight')
    expect(lastEmit(w)).toBe(1)
    await key(w, 'ArrowUp')
    expect(lastEmit(w)).toBe(2)
    await key(w, 'ArrowLeft')
    await key(w, 'ArrowDown')
    expect(lastEmit(w)).toBe(0)
  })

  it('wraps a 12-month calendar at its last slot without moving the window', async () => {
    const w = mountWheel({ modelValue: 11 })
    await key(w, 'ArrowRight')
    expect(checked(w).attributes('data-slot')).toBe('0')
    expect(slotNames(w)).toEqual(months12.map((m) => m.name))
    expect(lastEmit(w)).toBe(0)
  })

  it('starts with the first 12 months of a 13-month calendar', () => {
    expect(slotNames(mountWheel({ months: months13, modelValue: 0 }))).toEqual(months13.slice(0, 12).map((m) => m.name))
  })

  it('moves the window forward past slot 11, showing the 13th month and dropping the first', async () => {
    const w = mountWheel({ months: months13, modelValue: 0 })
    await key(w, 'ArrowRight', 11)
    expect(checked(w).attributes('data-slot')).toBe('11')
    expect(slotNames(w)).toEqual(months13.slice(0, 12).map((m) => m.name))
    await key(w, 'ArrowRight')
    expect(checked(w).attributes('aria-label')).toBe('M13')
    expect(checked(w).attributes('data-slot')).toBe('11')
    expect(slotNames(w)).toEqual(months13.slice(1).map((m) => m.name))
    expect(lastEmit(w)).toBe(12)
  })

  it('wraps back from slot 0 to slot 11 without moving the window of a 13-month calendar', async () => {
    const w = mountWheel({ months: months13, modelValue: 0 })
    await key(w, 'ArrowRight', 12)
    const shown = slotNames(w)
    await key(w, 'ArrowLeft', 11)
    expect(checked(w).attributes('data-slot')).toBe('0')
    await key(w, 'ArrowLeft')
    expect(checked(w).attributes('data-slot')).toBe('11')
    expect(slotNames(w)).toEqual(shown)
  })

  it('steps one month per wheel notch, forward for a positive delta and back for a negative one', async () => {
    const w = mountWheel({ modelValue: 6 })
    await ring(w).trigger('wheel', { deltaY: 10 })
    expect(w.emitted('update:modelValue')).toBeUndefined()
    await ring(w).trigger('wheel', { deltaY: 40 })
    await ring(w).trigger('wheel', { deltaY: -40 })
    await ring(w).trigger('wheel', { deltaY: -40 })
    expect(w.emitted('update:modelValue')).toEqual([[7], [6], [5]])
  })

  it('does not turn the ring on the first render', () => {
    expect(mountWheel({ months: months13 }).get('.mw__ring').attributes('style')).toContain('rotate(0deg)')
  })

  it('turns the ring with a short transition when the window moves', async () => {
    const w = mountWheel({ months: months13, modelValue: 0 })
    await key(w, 'ArrowRight', 11)
    expect(w.get('.mw__ring').attributes('style')).not.toContain('rotate(30deg)')
    await key(w, 'ArrowRight')
    // The displacement is instant; only the return to rest eases.
    expect(w.get('.mw__ring').attributes('style')).toContain('transition: none')
    expect(w.get('.mw__ring').attributes('style')).toContain('rotate(30deg)')
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(w.get('.mw__ring').attributes('style')).toContain('transition: transform 160ms')
    expect(w.get('.mw__ring').attributes('style')).toContain('rotate(0deg)')
  })

  it('moves the window instantly under reduced motion', async () => {
    reduced = true
    const w = mountWheel({ months: months13, modelValue: 0 })
    await key(w, 'ArrowRight', 12)
    expect(checked(w).attributes('aria-label')).toBe('M13')
    expect(slotNames(w)[0]).toBe('M2')
    expect(w.get('.mw__ring').attributes('style')).toContain('transition: none')
    expect(w.get('.mw__ring').attributes('style')).toContain('rotate(0deg)')
  })
})
