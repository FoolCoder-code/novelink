import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Ruler from './Ruler.vue'
import rulerSource from './Ruler.vue?raw'

type Props = { count: number; first: number; modelValue: number | null; caption: string; disabled?: boolean; locked?: boolean }

function mountRuler(props: Partial<Props> = {}) {
  return mount(Ruler, { props: { count: 31, first: 1, modelValue: null, caption: '日 Day', ...props } })
}

function slider(w: ReturnType<typeof mountRuler>) {
  return w.get('[role="slider"]')
}

/** jsdom has no layout, so the track is a 100px strip starting at 0. */
function stubTrack(w: ReturnType<typeof mountRuler>) {
  const el = slider(w).element as HTMLElement
  el.setPointerCapture = vi.fn()
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 100, top: 0, height: 28, right: 100, bottom: 28, x: 0, y: 0, toJSON: () => ({}) })
  return el
}

function pointer(el: Element, type: string, clientX: number) {
  el.dispatchEvent(new MouseEvent(type, { clientX, bubbles: true }))
}

function emitted(w: ReturnType<typeof mountRuler>): number[] {
  return (w.emitted('update:modelValue') ?? []).map((args) => args[0] as number)
}

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('Ruler', () => {
  it.each([17, 31, 40, 20, 24])('renders exactly %i ticks', (count) => {
    const w = mountRuler({ count })
    expect(w.findAll('.ruler__tick')).toHaveLength(count)
  })

  it('shows the caption and the value over the range', async () => {
    const w = mountRuler({ modelValue: 12 })
    expect(w.get('.ruler__caption').text()).toBe('日 Day')
    expect(w.get('.ruler__read').text()).toBe('12 / 31')
    expect(w.get('.ruler__read').classes()).not.toContain('is-dim')
  })

  it('shows the first value dimmed when empty', () => {
    const w = mountRuler({ modelValue: null })
    expect(w.get('.ruler__read').text()).toBe('1 / 31')
    expect(w.get('.ruler__read').classes()).toContain('is-dim')
    expect(w.get('.ruler__mark').classes()).toContain('is-dim')
  })

  it('counts hours from zero', () => {
    const w = mountRuler({ count: 24, first: 0, modelValue: 18, caption: '時 Hour' })
    expect(w.get('.ruler__read').text()).toBe('18 / 23')
  })

  it('exposes a slider with its range and value', () => {
    const w = mountRuler({ modelValue: 12 })
    expect(slider(w).attributes()).toMatchObject({
      'aria-valuemin': '1',
      'aria-valuemax': '31',
      'aria-valuenow': '12',
      'aria-label': '日 Day',
    })
  })

  it('labels every tick when there is room', () => {
    const w = mountRuler({ count: 24, first: 0 })
    const labels = w.findAll('.ruler__num').map((n) => n.text()).filter(Boolean)
    expect(labels).toEqual(['0', '2', '4', '6', '8', '10', '12', '14', '16', '18', '20', '22'])
  })

  it('labels only every Nth number when 40 ticks are crowded', () => {
    const w = mountRuler({ count: 40 })
    const labels = w.findAll('.ruler__num').map((n) => n.text()).filter(Boolean)
    expect(labels[0]).toBe('1')
    expect(labels.length).toBeGreaterThan(0)
    expect(labels.length).toBeLessThanOrEqual(16)
    expect(labels[1]).toBe('6')
  })

  it('selects the tick under the pointer on press', async () => {
    const w = mountRuler({ count: 10, first: 1 })
    const el = stubTrack(w)
    pointer(el, 'pointerdown', 35)
    expect(emitted(w)).toEqual([4])
    expect(el.setPointerCapture).toHaveBeenCalled()
  })

  it('follows the pointer while pressed and stops on release', async () => {
    const w = mountRuler({ count: 10, first: 1 })
    const el = stubTrack(w)
    pointer(el, 'pointerdown', 5)
    pointer(el, 'pointermove', 55)
    pointer(el, 'pointermove', 95)
    pointer(el, 'pointerup', 95)
    pointer(el, 'pointermove', 15)
    expect(emitted(w)).toEqual([1, 6, 10])
  })

  it('steps by one with the arrow keys and clamps at the ends', async () => {
    const w = mountRuler({ modelValue: 5 })
    await slider(w).trigger('keydown', { key: 'ArrowRight' })
    await slider(w).trigger('keydown', { key: 'ArrowLeft' })
    await slider(w).trigger('keydown', { key: 'ArrowDown' })
    expect(emitted(w)).toEqual([6, 4, 4])
    const first = mountRuler({ modelValue: 1 })
    await slider(first).trigger('keydown', { key: 'ArrowLeft' })
    expect(emitted(first)).toEqual([])
    const last = mountRuler({ modelValue: 31 })
    await slider(last).trigger('keydown', { key: 'ArrowRight' })
    expect(emitted(last)).toEqual([])
  })

  it('steps from the first value when empty', async () => {
    const w = mountRuler({ modelValue: null })
    await slider(w).trigger('keydown', { key: 'ArrowRight' })
    expect(emitted(w)).toEqual([2])
  })

  it('jumps to the ends with Home and End', async () => {
    const w = mountRuler({ modelValue: 12 })
    await slider(w).trigger('keydown', { key: 'Home' })
    await slider(w).trigger('keydown', { key: 'End' })
    expect(emitted(w)).toEqual([1, 31])
  })

  it('moves by ten with PageUp and PageDown, clamped', async () => {
    const w = mountRuler({ modelValue: 12 })
    await slider(w).trigger('keydown', { key: 'PageUp' })
    await slider(w).trigger('keydown', { key: 'PageDown' })
    const high = mountRuler({ modelValue: 25 })
    await slider(high).trigger('keydown', { key: 'PageUp' })
    expect(emitted(w)).toEqual([22, 2])
    expect(emitted(high)).toEqual([31])
  })

  it('emits the clamped value at once when the count shrinks below it', async () => {
    const w = mountRuler({ count: 31, modelValue: 28 })
    await w.setProps({ count: 20 })
    expect(emitted(w)).toEqual([20])
  })

  it('keeps the value when it still fits the new count', async () => {
    const w = mountRuler({ count: 31, modelValue: 28 })
    await w.setProps({ count: 30 })
    expect(emitted(w)).toEqual([])
  })

  it('ignores pointer and keys when disabled', async () => {
    const w = mountRuler({ modelValue: 5, disabled: true })
    const el = stubTrack(w)
    pointer(el, 'pointerdown', 75)
    await slider(w).trigger('keydown', { key: 'ArrowRight' })
    expect(emitted(w)).toEqual([])
    expect(slider(w).attributes()).toMatchObject({ 'aria-disabled': 'true', tabindex: '-1' })
  })

  it('is inert when locked', async () => {
    const w = mountRuler({ modelValue: 5, locked: true })
    const el = stubTrack(w)
    pointer(el, 'pointerdown', 75)
    await slider(w).trigger('keydown', { key: 'End' })
    expect(emitted(w)).toEqual([])
    expect(slider(w).attributes('inert')).toBeDefined()
  })

  it('fills the width of its panel and keeps its value inside', () => {
    expect(rulerSource).toMatch(/\.ruler \{[^}]*width: 100%/)
    expect(rulerSource).toMatch(/\.ruler \{[^}]*grid-template-columns: minmax\(0, 1fr\)/)
    expect(rulerSource).toMatch(/\.ruler__track \{[^}]*width: 100%/)
    expect(rulerSource).toMatch(/\.ruler__read \{[^}]*white-space: nowrap/)
  })

  it('labels fewer numbers when the track is narrower than the labels need', async () => {
    let notify: ResizeObserverCallback = () => {}
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { notify = callback }
      observe() {}
      disconnect() {}
    })
    const w = mountRuler({ count: 31, first: 1 })
    notify([{ contentRect: { width: 120 } } as ResizeObserverEntry], {} as ResizeObserver)
    await w.vm.$nextTick()
    const labels = w.findAll('.ruler__num').map((n) => n.text()).filter(Boolean)
    expect(labels).toEqual(['1', '11', '21', '31'])
    vi.unstubAllGlobals()
  })
})
