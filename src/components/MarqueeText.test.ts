import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { marqueeDuration } from '@/composables/useMarquee'
import MarqueeText from './MarqueeText.vue'

// jsdom has no layout: report widths by class.
function measure(inner: number, box: number) {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('nl-mq__in') ? inner : 0
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('nl-mq') ? box : 0
  })
}

function reduced(on: boolean) {
  window.matchMedia = ((q: string) => ({ matches: on, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia
}

afterEach(() => {
  vi.restoreAllMocks()
  reduced(false)
})

async function mountRunning(run: boolean) {
  const w = mount(MarqueeText, { props: { run: false }, slots: { default: '一段很長很長的名字' } })
  await w.setProps({ run })
  await nextTick()
  return w
}

describe('MarqueeText', () => {
  it('slides a line that is too long, by exactly the hidden width', async () => {
    measure(200, 120)
    const w = await mountRunning(true)
    expect(w.classes()).toContain('nl-mq--run')
    expect(w.attributes('style')).toContain('--mq-shift: -80px')
    expect(w.attributes('style')).toContain(`--mq-dur: ${marqueeDuration(80)}s`)
  })

  it('stays still when the text fits', async () => {
    measure(100, 120)
    expect((await mountRunning(true)).classes()).not.toContain('nl-mq--run')
  })

  it('stays still for reduced motion and keeps the ellipsis', async () => {
    measure(200, 120)
    reduced(true)
    expect((await mountRunning(true)).classes()).not.toContain('nl-mq--run')
  })

  it('returns to the start as soon as run turns off, mid-scroll or not, and then shows its ellipsis again', async () => {
    vi.useFakeTimers()
    measure(200, 120)
    const w = await mountRunning(true)
    await w.setProps({ run: false })
    expect(w.classes()).not.toContain('nl-mq--run')
    expect(w.classes()).toContain('nl-mq--slides')
    vi.advanceTimersByTime(300)
    await nextTick()
    expect(w.classes()).not.toContain('nl-mq--slides')
    vi.useRealTimers()
  })

  it('takes at least 0.8s and about 45px a second', () => {
    expect(marqueeDuration(10)).toBe(0.8)
    expect(marqueeDuration(90)).toBe(2)
  })
})
