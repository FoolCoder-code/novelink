import { nextTick, ref, type Ref, watch } from 'vue'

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

/** Flips a bubble toward the side with room, measured once it is shown. Shared by InfoTip and HoverTip. */
export function useTipPlacement(
  visible: Ref<boolean>,
  anchor: Ref<HTMLElement | null>,
  bubble: Ref<HTMLElement | null>,
  gap: number,
) {
  const alignEnd = ref(false)
  const placeAbove = ref(false)
  watch(visible, async (show) => {
    if (!show) return
    await nextTick()
    const a = anchor.value?.getBoundingClientRect()
    const b = bubble.value?.getBoundingClientRect()
    if (!a || !b) return
    const { right, bottom } = edges(anchor.value!)
    alignEnd.value = a.left + b.width > right
    placeAbove.value = a.bottom + gap + b.height > bottom
  })
  return { alignEnd, placeAbove }
}
