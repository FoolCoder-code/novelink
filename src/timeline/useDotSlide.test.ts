import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick, ref } from 'vue'
import { useDotSlide } from './useDotSlide'

function host(animate: boolean) {
  const targets = ref<string[]>([])
  let slides!: ReturnType<typeof useDotSlide>
  mount(defineComponent({ setup: () => ((slides = useDotSlide(() => targets.value, () => animate)), () => null) }))
  return { targets, slides: () => slides.value }
}

afterEach(() => vi.unstubAllGlobals())

describe('useDotSlide', () => {
  it('jumps out and back with motion off', async () => {
    const h = host(false)
    h.targets.value = ['a']
    await nextTick()
    expect(h.slides()).toEqual({ a: 1 })
    h.targets.value = []
    await nextTick()
    expect(h.slides()).toEqual({})
  })

  it('slides out over 200ms, eased, then slides back and drops the event', async () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    const run = (now: number) => frames.splice(0).forEach((cb) => cb(now))
    const h = host(true)
    h.targets.value = ['a']
    await nextTick()
    run(0)
    run(100)
    // Halfway in time, past halfway in distance: it eases out.
    expect(h.slides().a).toBeGreaterThan(0.5)
    expect(h.slides().a).toBeLessThan(1)
    run(200)
    expect(h.slides().a).toBe(1)
    expect(frames).toHaveLength(0)
    h.targets.value = []
    await nextTick()
    run(300)
    run(500)
    expect(h.slides()).toEqual({})
  })
})
