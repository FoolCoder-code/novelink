import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import HoverTip from './HoverTip.vue'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function mountTip(text: string | undefined = '沈舟|提及 5 次|@shen-zhou') {
  return mount(HoverTip, { props: { text }, slots: { default: '<button class="host">row</button>' } })
}
const shown = (w: ReturnType<typeof mountTip>) => (w.get('[role="tooltip"]').element as HTMLElement).style.display !== 'none'

describe('HoverTip', () => {
  it('splits the text on "|": a title, then detail lines', () => {
    const w = mountTip()
    expect(w.get('.nl-hovertip__title').text()).toBe('沈舟')
    expect(w.findAll('.nl-hovertip__line').map((l) => l.text())).toEqual(['提及 5 次', '@shen-zhou'])
    expect(w.get('[role="tooltip"]').classes()).toContain('nl-glass--tip')
  })

  it('shows 350ms after hover, not before, and not at all if the pointer leaves first', async () => {
    const w = mountTip()
    expect(shown(w)).toBe(false)
    await w.trigger('mouseenter')
    vi.advanceTimersByTime(349)
    await nextTick()
    expect(shown(w)).toBe(false)
    vi.advanceTimersByTime(1)
    await nextTick()
    expect(shown(w)).toBe(true)
    await w.trigger('mouseleave')
    expect(shown(w)).toBe(false)

    await w.trigger('mouseenter')
    vi.advanceTimersByTime(200)
    await w.trigger('mouseleave')
    vi.advanceTimersByTime(500)
    await nextTick()
    expect(shown(w)).toBe(false)
  })

  it('opens on keyboard focus too, and Esc closes it', async () => {
    const w = mountTip()
    await w.trigger('focusin')
    vi.advanceTimersByTime(350)
    await nextTick()
    expect(shown(w)).toBe(true)
    await w.trigger('keydown', { key: 'Escape' })
    expect(shown(w)).toBe(false)
  })

  it('describes its host by id, and is inert without text', () => {
    const w = mountTip()
    expect(w.get('[role="tooltip"]').attributes('id')).toBeTruthy()
    expect(mountTip('').find('[role="tooltip"]').exists()).toBe(false)
  })
})
