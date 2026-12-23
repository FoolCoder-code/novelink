import { onBeforeUnmount, ref, type Ref } from 'vue'

const PX_PER_SECOND = 45
const MIN_SECONDS = 0.8
/** A little longer than the way back takes in MarqueeText. */
const BACK_MS = 200

/** Scroll time for the hidden part of a line of text. */
export function marqueeDuration(overflow: number): number {
  return Math.max(MIN_SECONDS, overflow / PX_PER_SECOND)
}

/**
 * Measures how far a clipped line must slide to show its end. Nothing moves for text that fits
 * or when the user prefers reduced motion; the ellipsis stays.
 */
export function useMarquee(box: Ref<HTMLElement | null>, inner: Ref<HTMLElement | null>) {
  const running = ref(false)
  /** From the start until the text is back. Text that can slide is a box, and a box that is cut off gets no ellipsis. */
  const sliding = ref(false)
  const shift = ref(0)
  const duration = ref(0)

  let back = 0

  function start() {
    const b = box.value
    const i = inner.value
    if (!b || !i) return
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // The text has a width of its own only while it slides. At rest the line around it knows.
    const overflow = Math.max(i.scrollWidth, b.scrollWidth) - b.clientWidth
    if (overflow <= 1) return
    shift.value = -overflow
    duration.value = marqueeDuration(overflow)
    window.clearTimeout(back)
    sliding.value = true
    running.value = true
  }

  // Leaving mid-scroll lets the text glide back from wherever it is.
  function stop() {
    running.value = false
    window.clearTimeout(back)
    back = window.setTimeout(() => (sliding.value = false), BACK_MS)
  }
  onBeforeUnmount(() => window.clearTimeout(back))

  return { running, sliding, shift, duration, start, stop }
}
