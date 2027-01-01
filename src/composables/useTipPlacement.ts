import { nextTick, onBeforeUnmount, ref, type Ref, watch } from 'vue'
import { placePopup, windowBox, type Box } from '@/composables/placePopup'

/** The edges that cut a bubble off: those of the nearest box that scrolls or clips, less its scroll padding, and the window's. */
export function edges(el: HTMLElement): { left: number; top: number; right: number; bottom: number } {
  let box = el.parentElement
  while (box && getComputedStyle(box).overflowY === 'visible') box = box.parentElement
  const r = box && box !== document.body && box !== document.documentElement ? box.getBoundingClientRect() : null
  const covered = r ? parseFloat(getComputedStyle(box!).scrollPaddingBottom) || 0 : 0
  return {
    left: Math.max(0, r?.left ?? 0),
    top: Math.max(0, r?.top ?? 0),
    right: Math.min(window.innerWidth, r?.right ?? Infinity),
    bottom: Math.min(window.innerHeight, (r?.bottom ?? Infinity) - covered),
  }
}

const TIP_EDGE = 8

/**
 * Places a bubble that lives on the body beside its anchor, once it shows and its size is known. The bubble does not
 * follow a scroll, so any scroll calls `onScroll`, which should hide it. Shared by InfoTip and HoverTip.
 */
export function useTipPlacement(
  visible: Ref<boolean>,
  anchor: () => Box | undefined,
  bubble: Ref<HTMLElement | null>,
  gap: number,
  onScroll: () => void,
) {
  const left = ref(0)
  const top = ref(0)
  const placeAbove = ref(false)
  const stopWatching = () => document.removeEventListener('scroll', onScroll, true)
  watch(visible, async (show) => {
    stopWatching()
    if (!show) return
    document.addEventListener('scroll', onScroll, true)
    await nextTick()
    const a = anchor()
    const b = bubble.value?.getBoundingClientRect()
    if (!a || !b) return
    const place = placePopup(a, b, windowBox(), gap, TIP_EDGE)
    left.value = place.left
    top.value = place.top
    placeAbove.value = place.above
  })
  onBeforeUnmount(stopWatching)
  return { left, top, placeAbove }
}
