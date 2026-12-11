import { nextTick, ref, type Ref, watch } from 'vue'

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
    alignEnd.value = a.left + b.width > window.innerWidth
    placeAbove.value = a.bottom + gap + b.height > window.innerHeight
  })
  return { alignEnd, placeAbove }
}
