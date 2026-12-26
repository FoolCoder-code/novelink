import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EffectiveEvent, EventDate, EventSource } from '@/api/timeline'
import { useEventLinksStore } from '@/stores/eventLinks'
import TimelineLinkDots from './TimelineLinkDots.vue'

const d = (year: number): EventDate => ({ year, month: null, day: null, hour: null })

function ev(id: string, source: EventSource = 'own'): EffectiveEvent {
  const event = { id, title: id, start: d(1), end: d(2), precision: 'year' } as EffectiveEvent['event']
  return { event, source, overriddenFields: [] }
}

/** Rects come from a `data-box` attribute: left, top, right, bottom. */
function rect(el: Element) {
  const [left, top, right, bottom] = (el.getAttribute('data-box') ?? '0,0,0,0').split(',').map(Number)
  return { left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON() {} }
}

function chip(id: string, box: string): HTMLElement {
  const el = document.createElement('button')
  el.dataset.eventId = id
  el.setAttribute('data-box', box)
  return el
}

const events = [ev('a'), ev('b'), ev('short'), ev('g', 'group')]
let chips: Record<string, HTMLElement>

beforeEach(() => {
  setActivePinia(createPinia())
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return rect(this)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** Mounts the dots in a scroll area holding a viewport and chips, as the timeline does. */
async function mountDots(props: Partial<{ hoverId: string | null; disabled: boolean; slides: Record<string, number> }> = {}) {
  const wrapper = mount(TimelineLinkDots, { props: { events, hoverId: null, disabled: false, slides: {} } })
  const host = wrapper.element.parentElement as HTMLElement
  const viewport = document.createElement('div')
  viewport.className = 'tlv__viewport'
  viewport.setAttribute('data-box', '0,0,500,300')
  chips = { a: chip('a', '100,10,200,38'), b: chip('b', '300,60,360,88'), short: chip('short', '250,10,254,38'), g: chip('g', '400,10,450,38') }
  host.append(viewport, ...Object.values(chips))
  await wrapper.setProps({ hoverId: null, disabled: false, slides: props.hoverId ? { [props.hoverId]: 1 } : {}, ...props })
  await flushPromises()
  return wrapper
}

const dotsOf = (wrapper: Awaited<ReturnType<typeof mountDots>>) =>
  wrapper.findAll('.tld__dot').map((dot) => [dot.attributes('data-side'), dot.attributes('style')])

describe('TimelineLinkDots', () => {
  it('asks for the hovered event dots to come out, and puts them past the middle of its sides', async () => {
    const wrapper = await mountDots({ hoverId: 'a' })
    expect(wrapper.emitted('out')?.at(-1)).toEqual([['a']])
    expect(dotsOf(wrapper)).toEqual([
      ['start', 'left: 86px; top: 24px; opacity: 1;'],
      ['end', 'left: 214px; top: 24px; opacity: 1;'],
    ])
  })

  it('draws the dots part way out, fading in, while they slide', async () => {
    const wrapper = await mountDots({ hoverId: 'a', slides: { a: 0.5 } })
    expect(dotsOf(wrapper)).toEqual([
      ['start', 'left: 93px; top: 24px; opacity: 0.75;'],
      ['end', 'left: 207px; top: 24px; opacity: 0.75;'],
    ])
  })

  it('asks for no dots on a group event, or while another gesture runs', async () => {
    expect((await mountDots({ hoverId: 'g', slides: {} })).emitted('out')?.at(-1)).toEqual([[]])
    expect((await mountDots({ hoverId: 'a', disabled: true, slides: {} })).emitted('out')?.at(-1)).toEqual([[]])
  })

  /** Presses the hovered event's dot and moves the pointer, with the near event's dots out as the timeline puts them. */
  async function dragTo(wrapper: Awaited<ReturnType<typeof mountDots>>, side: 'start' | 'end', x: number, y: number) {
    await wrapper.find(`.tld__dot[data-event="a"][data-side="${side}"]`).trigger('pointerdown', { button: 0, clientX: side === 'end' ? 214 : 86, clientY: 24 })
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }))
    await flushPromises()
    await wrapper.setProps({ slides: { a: 1, b: 1 } })
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }))
    await flushPromises()
  }

  it('puts out the dots of the event nearest the pointer while dragging', async () => {
    const wrapper = await mountDots({ hoverId: 'a' })
    await dragTo(wrapper, 'end', 330, 110)
    expect(wrapper.emitted('out')?.at(-1)).toEqual([['a', 'b']])
    expect(wrapper.find('.tld__drop').exists()).toBe(false)
  })

  it('links the dragged side to the side whose dot it is released on', async () => {
    const wrapper = await mountDots({ hoverId: 'a' })
    const create = vi.spyOn(useEventLinksStore(), 'create').mockResolvedValue(true)
    // b's start dot: 14px left of its core, at its middle.
    await dragTo(wrapper, 'end', 287, 75)
    expect(wrapper.find('.tld__drop').text()).toContain('連結：結束 → 開始')
    expect(wrapper.find('.tld__line').classes()).toContain('tld__line--set')
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 287, clientY: 75 }))
    await flushPromises()
    expect(create).toHaveBeenCalledWith('a', 'end', 'b', 'start')
    expect(wrapper.find('.tld__line').exists()).toBe(false)
  })

  it('unlinks two sides that are already linked, and says so before the release', async () => {
    const wrapper = await mountDots({ hoverId: 'a' })
    const store = useEventLinksStore()
    store.links = [{ id: 'l1', aEntryId: 'b', aSide: 'start', bEntryId: 'a', bSide: 'end' }]
    const create = vi.spyOn(store, 'create').mockResolvedValue(true)
    const remove = vi.spyOn(store, 'remove').mockResolvedValue(true)
    await dragTo(wrapper, 'end', 287, 75)
    expect(wrapper.find('.tld__drop').text()).toContain('取消連結')
    expect(wrapper.find('.tld').classes()).toContain('tld--remove')
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 287, clientY: 75 }))
    await flushPromises()
    expect(remove).toHaveBeenCalledWith('l1')
    expect(create).not.toHaveBeenCalled()
  })

  it('does nothing when released away from a dot, or after Escape', async () => {
    const wrapper = await mountDots({ hoverId: 'a' })
    const create = vi.spyOn(useEventLinksStore(), 'create').mockResolvedValue(true)
    await dragTo(wrapper, 'end', 330, 110)
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 330, clientY: 110 }))
    await flushPromises()
    await dragTo(wrapper, 'start', 287, 75)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 287, clientY: 75 }))
    await flushPromises()
    expect(create).not.toHaveBeenCalled()
  })

  it('keeps the dot of the event already out when a neighbour lies under it', async () => {
    const wrapper = await mountDots({ hoverId: 'a' })
    const create = vi.spyOn(useEventLinksStore(), 'create').mockResolvedValue(true)
    // A neighbour right after b, under b's end dot (14px past b's end, at 374).
    chips.short!.setAttribute('data-box', '368,60,420,88')
    await dragTo(wrapper, 'end', 330, 100)
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 374, clientY: 74 }))
    await flushPromises()
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 374, clientY: 74 }))
    await flushPromises()
    expect(create).toHaveBeenCalledWith('a', 'end', 'b', 'end')
  })

  it('slides the source dots back after a release away from them', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const wrapper = await mountDots({ hoverId: 'a' })
    await dragTo(wrapper, 'end', 330, 110)
    await wrapper.setProps({ hoverId: null })
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 330, clientY: 110 }))
    await flushPromises()
    expect(wrapper.emitted('out')?.at(-1)).toEqual([['a']])
    vi.advanceTimersByTime(300)
    await flushPromises()
    expect(wrapper.emitted('out')?.at(-1)).toEqual([[]])
    vi.useRealTimers()
  })

  it('names the link a release would remove, so the timeline can hide it meanwhile', async () => {
    const wrapper = await mountDots({ hoverId: 'a' })
    useEventLinksStore().links = [{ id: 'l1', aEntryId: 'b', aSide: 'start', bEntryId: 'a', bSide: 'end' }]
    await dragTo(wrapper, 'end', 287, 75)
    expect(wrapper.emitted('removing')?.at(-1)).toEqual(['l1'])
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(wrapper.emitted('removing')?.at(-1)).toEqual([null])
  })
})
