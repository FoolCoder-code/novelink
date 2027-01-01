import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MonthWheel from './MonthWheel.vue'

const monthsOf = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `M${i + 1}`, days: 30 }))
const months12 = monthsOf(12)
const months13 = monthsOf(13)
const months7 = monthsOf(7)
const months5 = monthsOf(5)

type Wheel = VueWrapper<InstanceType<typeof MonthWheel>>
const wheels: Wheel[] = []

function mountWheel(props: Partial<{ months: { name: string; days: number }[]; modelValue: number | null; disabled: boolean; locked: boolean; dockTo: HTMLElement | null; dockRow: HTMLElement | null }> = {}) {
  const w = mount(MonthWheel, { props: { months: months12, modelValue: null, ...props } })
  wheels.push(w)
  return w
}

const dial = (w: Wheel) => w.get('svg').element as unknown as SVGSVGElement
const radios = (w: Wheel) => w.findAll('[role="radio"]')
/** Names of the shown months, in slice order. */
const shown = (w: Wheel) =>
  [...radios(w)].sort((a, b) => Number(a.attributes('data-slot')) - Number(b.attributes('data-slot'))).map((r) => r.attributes('aria-label'))
const checked = (w: Wheel) => radios(w).find((r) => r.attributes('aria-checked') === 'true')!
const turnOf = (w: Wheel) => w.get('.mw__ring').attributes('style')
const lastEmit = (w: Wheel) => w.emitted('update:modelValue')?.at(-1)?.[0]
const emits = (w: Wheel) => (w.emitted('update:modelValue') ?? []).map((e) => e[0])

/** Wheel event on the disc. Returns whether the default was prevented. */
function wheel(w: Wheel, deltaY: number) {
  const event = new WheelEvent('wheel', { deltaY, cancelable: true, bubbles: true })
  dial(w).dispatchEvent(event)
  return event.defaultPrevented
}

/** Click at the slice `offset` steps from the 9 o'clock position, on a 220px wheel at the origin. */
function clickSlice(w: Wheel, offset: number, months = 12) {
  const step = (2 * Math.PI) / Math.min(months, 12)
  const angle = Math.PI - offset * step
  dial(w).dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 110 + 90 * Math.cos(angle), clientY: 110 + 90 * Math.sin(angle) }))
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  vi.setSystemTime(10_000)
  Element.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 220, height: 220, right: 220, bottom: 220 }) as DOMRect
})

afterEach(() => {
  for (const w of wheels.splice(0)) w.unmount()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('MonthWheel', () => {
  it('cuts the disc into min(months, 12) slices', () => {
    expect(radios(mountWheel({ months: months5 }))).toHaveLength(5)
    expect(radios(mountWheel({ months: months7 }))).toHaveLength(7)
    expect(radios(mountWheel({ months: months12 }))).toHaveLength(12)
    expect(radios(mountWheel({ months: months13 }))).toHaveLength(12)
  })

  it('shows each month of a calendar of 12 or fewer once', () => {
    expect(shown(mountWheel({ months: months7, modelValue: 0 })).sort()).toEqual(months7.map((m) => m.name).sort())
    expect(shown(mountWheel({ months: months5, modelValue: 2 })).sort()).toEqual(months5.map((m) => m.name).sort())
  })

  it('shows 12 consecutive months centred on the selection of a longer calendar', () => {
    const w = mountWheel({ months: months13, modelValue: 7 })
    const names = shown(w)
    expect(names).toHaveLength(12)
    expect(names).not.toContain('M2')
    expect(checked(w).attributes('aria-label')).toBe('M8')
  })

  it('keeps every slice out of the Tab order', () => {
    const w = mountWheel({ modelValue: 2 })
    expect(w.get('svg').attributes('tabindex')).toBeUndefined()
    expect(radios(w).every((r) => r.attributes('tabindex') === undefined)).toBe(true)
    expect(w.get('svg').attributes('aria-label')).toBe('月 Month')
  })

  it('selects the first month by default, dimmed and centred, and emits nothing', () => {
    const w = mountWheel()
    expect(checked(w).attributes('aria-label')).toBe('M1')
    expect(w.find('.is-dim').exists()).toBe(true)
    expect(turnOf(w)).toContain('rotate(0deg)')
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })

  it('is not in the Tab order, so no focus ring is drawn around the whole wheel', () => {
    const w = mountWheel({ modelValue: 6 })
    expect(checked(w).attributes('aria-label')).toBe('M7')
    expect(w.get('svg').attributes('role')).toBe('radiogroup')
    expect(checked(w).attributes('aria-checked')).toBe('true')
  })

  it('selects a clicked slice and turns it to the 9 o clock position', async () => {
    const w = mountWheel({ modelValue: 0 })
    clickSlice(w, 1)
    await w.vm.$nextTick()
    expect(emits(w)).toEqual([1])
    expect(checked(w).attributes('aria-label')).toBe('M2')
    expect(turnOf(w)).toContain('rotate(30deg)')
  })

  it('selects a clicked slice on the other side of the disc', async () => {
    const w = mountWheel({ modelValue: 0 })
    clickSlice(w, -2)
    await w.vm.$nextTick()
    expect(emits(w)).toEqual([10])
    expect(checked(w).attributes('aria-label')).toBe('M11')
  })

  it('does not select on press and drag, so a drag over slices changes nothing', async () => {
    const w = mountWheel({ months: months13, modelValue: 0 })
    dial(w).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 150, clientY: 60 }))
    dial(w).dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 150, clientY: 170 }))
    dial(w).dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
    await w.vm.$nextTick()
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })

  it('does not change the month with the arrow keys', async () => {
    const w = mountWheel({ months: months5, modelValue: 0 })
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']) {
      await w.get('svg').trigger('keydown', { key })
    }
    expect(w.emitted('update:modelValue')).toBeUndefined()
    expect(checked(w).attributes('aria-label')).toBe('M1')
  })

  it('steps one month per wheel event, next for wheel down and previous for wheel up', async () => {
    const w = mountWheel({ modelValue: 6 })
    wheel(w, 100)
    vi.advanceTimersByTime(61)
    wheel(w, -100)
    await w.vm.$nextTick()
    expect(emits(w)).toEqual([7, 6])
  })

  it('moves one month however large the wheel delta is', async () => {
    const w = mountWheel({ modelValue: 0 })
    wheel(w, 5000)
    await w.vm.$nextTick()
    expect(emits(w)).toEqual([1])
  })

  it('wraps cyclically past the last month and back past the first', async () => {
    const w = mountWheel({ modelValue: 11 })
    wheel(w, 1)
    await w.vm.$nextTick()
    expect(lastEmit(w)).toBe(0)
    vi.advanceTimersByTime(61)
    wheel(w, -1)
    await w.vm.$nextTick()
    expect(lastEmit(w)).toBe(11)
  })

  it('ignores wheel events inside the 60 ms cooldown of the last step', async () => {
    const w = mountWheel({ modelValue: 0 })
    wheel(w, 1)
    vi.advanceTimersByTime(30)
    wheel(w, 1)
    vi.advanceTimersByTime(29)
    wheel(w, 1)
    vi.advanceTimersByTime(61)
    wheel(w, 1)
    await w.vm.$nextTick()
    expect(emits(w)).toEqual([1, 2])
  })

  it('stops the page behind the disc from scrolling on wheel, even within the cooldown', () => {
    const w = mountWheel({ modelValue: 0 })
    expect(wheel(w, 40)).toBe(true)
    expect(wheel(w, 40)).toBe(true)
  })

  it('turns the disc clockwise on wheel down, so the next month rises from below into the centre', async () => {
    const w = mountWheel({ modelValue: 0 })
    // Before the turn, slice 1 sits below the 9 o clock position: its label is under the centre line.
    const label = w.findAll('text')[radios(w).findIndex((r) => r.attributes('data-slot') === '1')]
    expect(Number(label.attributes('y'))).toBeGreaterThan(110)
    wheel(w, 40)
    await w.vm.$nextTick()
    expect(turnOf(w)).toContain('rotate(30deg)')
    vi.advanceTimersByTime(61)
    wheel(w, -40)
    await w.vm.$nextTick()
    expect(turnOf(w)).toContain('rotate(0deg)')
  })

  it('keeps the selected slice in the centre and counter-turns the labels so they stay upright', async () => {
    const w = mountWheel({ modelValue: 0 })
    wheel(w, 40)
    await w.vm.$nextTick()
    expect(w.get('text').attributes('style')).toContain('rotate(-30deg)')
  })

  it('draws the selected slice enlarged and no neighbour', () => {
    const w = mountWheel({ modelValue: 3 })
    const enlarged = w.findAll('[role="radio"]').filter((r) => r.find('path').attributes('d')!.includes('A100 100'))
    expect(enlarged).toHaveLength(1)
    expect(enlarged[0].attributes('aria-checked')).toBe('true')
  })

  it('ignores clicks, wheel and keys when disabled or locked, and still keeps the page from scrolling', async () => {
    for (const flag of [{ disabled: true }, { locked: true }]) {
      const w = mountWheel({ ...flag, modelValue: 0 })
      clickSlice(w, 2)
      expect(wheel(w, 40)).toBe(true)
      await w.vm.$nextTick()
      expect(w.emitted('update:modelValue')).toBeUndefined()
    }
  })

  it('docks to the right edge of the panel as a half disc teleported to the page root', async () => {
    const panel = document.createElement('section')
    document.body.append(panel)
    panel.getBoundingClientRect = () => ({ left: 600, right: 800, top: 100, bottom: 500, width: 200, height: 400 }) as DOMRect
    mountWheel({ modelValue: 0, dockTo: panel })
    const docked = document.body.querySelector('svg.mw.is-docked') as SVGElement
    expect(docked).not.toBeNull()
    // Centre on the panel's left edge, 110px above its bottom: left half over the timeline area.
    expect(docked.style.left).toBe('490px')
    expect(docked.style.top).toBe('280px')
    expect(docked.closest('section')).toBeNull()
  })

  it('fades a disc docked to a row as the row nears the panel edge, and hides it once the row centre leaves', async () => {
    const panel = document.createElement('section')
    const row = document.createElement('div')
    panel.append(row)
    document.body.append(panel)
    panel.getBoundingClientRect = () => ({ left: 600, right: 800, top: 100, bottom: 500, width: 200, height: 400 }) as DOMRect
    const rowAt = (centre: number) => {
      row.getBoundingClientRect = () => ({ left: 600, right: 800, top: centre - 10, bottom: centre + 10, width: 200, height: 20 }) as DOMRect
      window.dispatchEvent(new Event('resize'))
    }
    rowAt(300)
    const w = mountWheel({ modelValue: 0, dockTo: panel, dockRow: row })
    await w.vm.$nextTick()
    const docked = document.body.querySelector('svg.mw.is-docked') as SVGElement
    expect(docked.style.opacity).toBe('1')
    // 32px from the top edge: half of the 64px fade.
    rowAt(132)
    await w.vm.$nextTick()
    expect(docked.style.opacity).toBe('0.5')
    expect(docked.style.visibility).toBe('')
    rowAt(95)
    await w.vm.$nextTick()
    expect(docked.style.visibility).toBe('hidden')
  })

  it('draws a locked docked disc dimmed, and it ignores clicks and the wheel', () => {
    const panel = document.createElement('section')
    document.body.append(panel)
    panel.getBoundingClientRect = () => ({ left: 600, right: 800, top: 100, bottom: 500, width: 200, height: 400 }) as DOMRect
    const w = mountWheel({ modelValue: 0, locked: true, dockTo: panel })
    const docked = document.body.querySelector('svg.mw.is-docked') as SVGSVGElement
    expect(docked.classList).toContain('is-off')
    Object.assign(docked, { getBoundingClientRect: () => ({ left: 0, top: 0, width: 220, height: 220, right: 220, bottom: 220 }) as DOMRect })
    docked.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 200, clientY: 110 }))
    const event = new WheelEvent('wheel', { deltaY: 100, cancelable: true, bubbles: true })
    docked.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(w.emitted('update:modelValue')).toBeUndefined()
    panel.remove()
  })

  it('draws no docked disc and keeps the outside of the disc free of pointer events', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/datepicker/MonthWheel.vue'), 'utf8')
    expect(css).toMatch(/\.mw \{[^}]*pointer-events: none/)
    expect(css).toMatch(/\.mw__disc \{[^}]*pointer-events: all/)
    expect(css).toMatch(/\.mw\.is-docked \{[^}]*clip-path: inset\(0 50% 0 0\)/)
    expect(css).toMatch(/z-index: var\(--layer-island\)/)
    expect(css).not.toMatch(/focus-visible/)
    expect(mountWheel({ modelValue: 0 }).find('.mw.is-docked').exists()).toBe(false)
  })

  it('turns with a 160 ms ease-out transition, which reduced motion switches off', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/datepicker/MonthWheel.vue'), 'utf8')
    expect(css).toMatch(/\.mw__ring, \.mw__sector text \{ transition: transform 160ms ease-out; \}/)
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.mw__ring, \.mw__sector text \{ transition: none; \}/)
  })
})
