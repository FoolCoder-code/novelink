import { onBeforeUnmount, ref, watch, type Ref } from 'vue'

/** How long a pair of link dots takes to slide out or back, as --dur-base. */
export const SLIDE_MS = 200

const easeOut = (t: number) => 1 - (1 - t) ** 3

/**
 * How far each event's link dots have slid out, from 0 (behind the core) to 1 (out), eased. The dots, the lines that
 * end on them and the name beside them all read this one value, so they move together. `targets` are the events
 * whose dots should be out; the others slide back. With motion off they jump.
 */
export function useDotSlide(targets: () => string[], animate: () => boolean): Ref<Record<string, number>> {
  const shown = ref<Record<string, number>>({})
  let linear: Record<string, number> = {}
  let frame = 0
  let last: number | null = null

  function tick(now: number) {
    const step = last === null ? 1 / 12 : (now - last) / SLIDE_MS
    last = now
    const want = new Set(targets())
    const next: Record<string, number> = {}
    let moving = false
    for (const id of new Set([...Object.keys(linear), ...want])) {
      const goal = want.has(id) ? 1 : 0
      const at = linear[id] ?? 0
      const value = goal > at ? Math.min(1, at + step) : Math.max(0, at - step)
      if (value > 0) next[id] = value
      if (value !== goal) moving = true
    }
    linear = next
    shown.value = Object.fromEntries(Object.entries(next).map(([id, t]) => [id, easeOut(t)]))
    frame = moving ? requestAnimationFrame(tick) : 0
    if (!moving) last = null
  }

  watch(
    targets,
    (ids) => {
      if (!animate() || typeof requestAnimationFrame !== 'function') {
        cancelAnimationFrame?.(frame)
        frame = 0
        linear = Object.fromEntries(ids.map((id) => [id, 1]))
        shown.value = { ...linear }
        return
      }
      if (!frame && (ids.length > 0 || Object.keys(linear).length > 0)) frame = requestAnimationFrame(tick)
    },
    { immediate: true },
  )
  onBeforeUnmount(() => frame && cancelAnimationFrame(frame))
  return shown
}
