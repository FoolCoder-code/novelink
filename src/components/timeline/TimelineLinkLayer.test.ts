import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EventLink } from '@/api/timeline'
import TimelineLinkLayer from './TimelineLinkLayer.vue'

type Box = { left: number; top: number; right: number; bottom: number }

/** Rects come from a `data-box` attribute, so each test lays out its own timeline. */
function boxOf(el: Element): Box {
  const raw = el.getAttribute('data-box')
  const [left, top, right, bottom] = raw ? raw.split(',').map(Number) : [0, 0, 0, 0]
  return { left, top, right, bottom }
}

function rect(el: Element) {
  const box = boxOf(el)
  return { ...box, x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top, toJSON() {} }
}

function chip(id: string, box: string): HTMLElement {
  const el = document.createElement('button')
  el.className = 'nl-ev tlv__ev'
  el.dataset.eventId = id
  el.setAttribute('data-box', box)
  return el
}

const link: EventLink = { id: 'l1', aEntryId: 'a', aSide: 'end', bEntryId: 'b', bSide: 'start' }

let host: HTMLElement
let viewport: HTMLElement

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return rect(this)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** Mounts the layer inside a scroll area holding a viewport and chips, as the timeline does. */
async function mountLayer(links: EventLink[], draggingId: string | null = null, chips: HTMLElement[] = []) {
  const wrapper = mount(TimelineLinkLayer, { props: { links, draggingId } })
  host = wrapper.element.parentElement as HTMLElement
  viewport = document.createElement('div')
  viewport.className = 'tlv__viewport'
  viewport.setAttribute('data-box', '100,0,500,300')
  host.append(viewport, ...chips)
  await wrapper.setProps({ links: [...links] })
  await flushPromises()
  return wrapper
}

describe('TimelineLinkLayer', () => {
  it('joins the end of one event at the middle of its right side and the start of the other at its left', async () => {
    const wrapper = await mountLayer([link], null, [chip('a', '150,20,200,40'), chip('b', '300,120,360,140')])
    expect(wrapper.findAll('.tll__link').map((p) => p.attributes('d'))).toEqual([
      'M 100 30 C 150 30, 150 130, 200 130',
    ])
  })

  it('joins the core, not the name in its tag, and turns in the room before the name', async () => {
    const point = chip('a', '150,20,170,40')
    const tag = document.createElement('span')
    tag.className = 'tlv__tag'
    tag.setAttribute('data-box', '174,23,240,37')
    point.append(tag)
    const wrapper = await mountLayer([link], null, [point, chip('b', '300,120,360,140')])
    expect(wrapper.find('.tll__link').attributes('d')).toMatch(/^M 70 30 H 77 Q 84 30, 84 37 /)
  })

  it('runs under the name instead of turning before it when told so', async () => {
    const point = chip('a', '150,20,170,40')
    const tag = document.createElement('span')
    tag.className = 'tlv__tag'
    point.append(tag)
    const wrapper = await mountLayer([link], null, [point, chip('b', '300,120,360,140')])
    await wrapper.setProps({ turnAtName: false })
    await flushPromises()
    expect(wrapper.find('.tll__link').attributes('d')).toMatch(/^M 70 30 C /)
  })

  it('draws a link previewed in the Links tab as a ghost, under a name it has no room before', async () => {
    const a = chip('a', '150,20,170,40')
    const tag = document.createElement('span')
    tag.className = 'tlv__tag'
    a.append(tag)
    const wrapper = await mountLayer([], null, [a, chip('b', '300,120,360,140')])
    await wrapper.setProps({ ghost: { aEntryId: 'a', aSide: 'end', bEntryId: 'b', bSide: 'start' } })
    await flushPromises()
    const ghost = wrapper.get('.tll__link--ghost')
    expect(ghost.attributes('d')).toMatch(/^M 70 30 C /)
  })

  it('leaves out the link a drag would remove', async () => {
    const wrapper = await mountLayer([link], null, [chip('a', '150,20,200,40'), chip('b', '300,120,360,140')])
    await wrapper.setProps({ hideId: 'l1' })
    await flushPromises()
    expect(wrapper.findAll('.tll__link')).toHaveLength(0)
  })

  it('cuts names out of raised links when links run under names', async () => {
    const a = chip('a', '150,20,170,40')
    const tag = document.createElement('span')
    tag.className = 'tlv__tag'
    tag.setAttribute('data-box', '174,23,240,37')
    a.append(tag)
    const wrapper = await mountLayer([link], null, [a, chip('b', '300,120,360,140')])
    await wrapper.setProps({ focusId: 'a' })
    await flushPromises()
    expect(wrapper.find('mask').exists()).toBe(false)
    await wrapper.setProps({ turnAtName: false })
    await flushPromises()
    expect(wrapper.findAll('.tll__mask-cut').map((r) => [r.attributes('x'), r.attributes('width')])).toEqual([['174', '66']])
    expect(wrapper.find('g').attributes('mask')).toMatch(/^url\(#tll-names-/)
  })

  it('raises the selected event links over the events and draws them last', async () => {
    const other: EventLink = { id: 'l2', aEntryId: 'c', aSide: 'end', bEntryId: 'd', bSide: 'start' }
    const wrapper = await mountLayer([link, other], null, [chip('a', '150,20,200,40'), chip('b', '250,80,300,100'), chip('c', '150,120,200,140'), chip('d', '250,180,300,200')])
    expect(wrapper.find('svg').classes()).not.toContain('tll--focus')
    await wrapper.setProps({ focusId: 'a' })
    await flushPromises()
    expect(wrapper.find('svg').classes()).toContain('tll--focus')
    const paths = wrapper.findAll('.tll__link')
    expect(paths.map((p) => p.classes().includes('tll__link--focus'))).toEqual([false, true])
  })

  it('joins a merged event at its group, and leaves out a link inside one group', async () => {
    const group = document.createElement('button')
    group.className = 'tlv__group'
    group.dataset.eventIds = 'b c'
    group.setAttribute('data-box', '300,120,330,140')
    const wrapper = await mountLayer([link, { id: 'l2', aEntryId: 'b', aSide: 'end', bEntryId: 'c', bSide: 'start' }], null, [chip('a', '150,20,200,40'), group])
    expect(wrapper.findAll('.tll__link').map((p) => p.attributes('d'))).toEqual(['M 100 30 C 150 30, 150 130, 200 130'])
  })

  it('joins a card at the middle of its sides, not at the rail along its bottom', async () => {
    const card = chip('a', '150,20,260,40')
    const rail = document.createElement('span')
    rail.className = 'tlv__rail'
    rail.setAttribute('data-box', '150,36,170,40')
    card.append(rail)
    const wrapper = await mountLayer([link], null, [card, chip('b', '300,120,360,140')])
    expect(wrapper.find('.tll__link').attributes('d')).toMatch(/^M 160 30 /)
  })

  it('ends a link on the dot of an event whose dots have slid out', async () => {
    const wrapper = await mountLayer([link], null, [chip('a', '150,20,200,40'), chip('b', '300,120,360,140')])
    await wrapper.setProps({ slides: { a: 1, b: 0.5 } })
    await flushPromises()
    expect(wrapper.find('.tll__link').attributes('d')).toMatch(/^M 114 30 .* 193 130$/)
  })

  it('sizes itself to the viewport so nothing draws outside it', async () => {
    const wrapper = await mountLayer([link], null, [chip('a', '150,20,200,40'), chip('b', '300,120,360,140')])
    expect(wrapper.element.style.width).toBe('400px')
  })

  it('runs a link off the edge of the view toward an event outside it', async () => {
    const wrapper = await mountLayer([link], null, [chip('a', '150,20,200,40'), chip('b', '600,120,660,140')])
    expect(wrapper.find('.tll__link').attributes('d')).toMatch(/^M 100 30 .* 500 130$/)
  })

  it('previews a link whose own side is outside the view', async () => {
    const wrapper = await mountLayer([], null, [chip('a', '60,20,200,40'), chip('b', '300,120,360,140')])
    await wrapper.setProps({ ghost: { aEntryId: 'a', aSide: 'start', bEntryId: 'b', bSide: 'end' } })
    await flushPromises()
    expect(wrapper.get('.tll__link--ghost').attributes('d')).toMatch(/^M -40 30 /)
  })

  it('hides a link when an event is filtered out of the view', async () => {
    const wrapper = await mountLayer([link], null, [chip('a', '150,20,200,40')])
    expect(wrapper.findAll('.tll__link')).toHaveLength(0)
  })

  it('anchors a dragged event to its drag ghost', async () => {
    const ghost = document.createElement('div')
    ghost.className = 'tlv__ghost tlv__ghost--move'
    ghost.setAttribute('data-box', '250,220,310,240')
    const wrapper = await mountLayer([link], 'b', [chip('a', '150,20,200,40'), chip('b', '300,120,360,140'), ghost])
    expect(wrapper.findAll('.tll__link').map((p) => p.attributes('d'))).toEqual([
      'M 100 30 C 200 30, 50 230, 150 230',
    ])
  })

  it('redraws when a chip moves', async () => {
    const wrapper = await mountLayer([link], null, [chip('a', '150,20,200,40'), chip('b', '300,120,360,140')])
    const moved = host.querySelector<HTMLElement>('[data-event-id="b"]')!
    const before = wrapper.find('.tll__link').attributes('d')
    moved.setAttribute('data-box', '320,160,380,180')
    moved.setAttribute('style', 'left: 220px')
    await flushPromises()
    expect(wrapper.find('.tll__link').attributes('d')).not.toBe(before)
    expect(wrapper.find('.tll__link').attributes('d')).toMatch(/ 220 170$/)
  })
})
