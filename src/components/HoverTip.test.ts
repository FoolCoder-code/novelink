import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import HoverTip from './HoverTip.vue'

const mounted: VueWrapper[] = []
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function mountTip(text: string | undefined = '沈舟|提及 5 次|@shen-zhou') {
  const w = mount(HoverTip, { props: { text }, slots: { default: '<button class="host">row</button>' }, attachTo: document.body })
  mounted.push(w)
  return w
}
// The bubble lives on the body, outside the host.
const bubble = () => document.querySelector<HTMLElement>('[role="tooltip"]')
const shown = () => bubble()?.style.display !== 'none'

describe('HoverTip', () => {
  it('splits the text on "|": a title, then detail lines', () => {
    const w = mountTip()
    expect(bubble()?.querySelector('.nl-hovertip__title')?.textContent).toBe('沈舟')
    expect([...bubble()!.querySelectorAll('.nl-hovertip__line')].map((l) => l.textContent)).toEqual(['提及 5 次', '@shen-zhou'])
    expect(bubble()?.classList).toContain('nl-glass--tip')
    expect(w.element.contains(bubble())).toBe(false)
    expect(bubble()?.parentElement).toBe(document.body)
  })

  it('shows 350ms after hover, not before, and not at all if the pointer leaves first', async () => {
    const w = mountTip()
    expect(shown()).toBe(false)
    await w.trigger('mouseenter')
    vi.advanceTimersByTime(349)
    await nextTick()
    expect(shown()).toBe(false)
    vi.advanceTimersByTime(1)
    await nextTick()
    expect(shown()).toBe(true)
    await w.trigger('mouseleave')
    expect(shown()).toBe(false)

    await w.trigger('mouseenter')
    vi.advanceTimersByTime(200)
    await w.trigger('mouseleave')
    vi.advanceTimersByTime(500)
    await nextTick()
    expect(shown()).toBe(false)
  })

  it('opens on keyboard focus too, and Esc closes it', async () => {
    const w = mountTip()
    await w.trigger('focusin')
    vi.advanceTimersByTime(350)
    await nextTick()
    expect(shown()).toBe(true)
    await w.trigger('keydown', { key: 'Escape' })
    expect(shown()).toBe(false)
  })

  it('closes when anything scrolls, since it does not follow its host', async () => {
    const w = mountTip()
    await w.trigger('mouseenter')
    vi.advanceTimersByTime(350)
    await nextTick()
    document.body.dispatchEvent(new Event('scroll'))
    await nextTick()
    expect(shown()).toBe(false)
  })

  it('stands below its host, flipped above when the window bottom has no room', async () => {
    vi.stubGlobal('innerHeight', 300)
    const w = mountTip()
    w.element.getBoundingClientRect = () => ({ left: 100, top: 250, right: 400, bottom: 282, width: 300, height: 32 }) as DOMRect
    bubble()!.getBoundingClientRect = () => ({ left: 0, top: 0, right: 120, bottom: 60, width: 120, height: 60 }) as DOMRect
    await w.trigger('mouseenter')
    vi.advanceTimersByTime(350)
    for (let i = 0; i < 4; i++) await nextTick()
    expect(bubble()?.style.left).toBe('112px')
    expect(bubble()?.style.top).toBe('186px')
  })

  it('describes its host by id, and is inert without text', () => {
    mountTip()
    expect(bubble()?.getAttribute('id')).toBeTruthy()
    mounted.splice(0).forEach((w) => w.unmount())
    mountTip('')
    expect(bubble()).toBeNull()
  })
})
