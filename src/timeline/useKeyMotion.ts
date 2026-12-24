import { computed, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import type { EffectiveEvent, EventDate, Precision } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { endEdge, ordinal } from '@/timeline/date'

/** Where an event is, in years on the axis. A point has no end. */
export interface Ords {
  start: number
  end: number | null
}

/** The edge a keyboard step changed, from where it was before the first of a run of steps to where it is now. */
export interface KeyMark {
  id: string
  kind: 'move' | 'end'
  from: number
  to: number
  units: number
  /** Grows with every step, so the mark's fade starts over. */
  serial: number
}

const MOTION_MS = 200
const MARK_MS = 1400

const ease = (t: number) => 1 - (1 - t) ** 3

/**
 * Motion for keyboard steps. A step is armed before it is saved; when the event's dates change, it eases from
 * where it was drawn to its new place, in axis years so a new layout origin cannot make it jump, and the edge
 * that moved is marked for a moment. With motion off the event moves at once and only the mark shows.
 */
export function useKeyMotion(deps: { events: Ref<EffectiveEvent[]>; ruleset: Ref<Ruleset>; moving: () => boolean }) {
  // The end is where the range stops: the end of its last included unit.
  const ords = (start: EventDate, end: EventDate | null, precision: Precision | null): Ords => ({
    start: ordinal(start, deps.ruleset.value),
    end: end ? ordinal(endEdge(end, precision, deps.ruleset.value), deps.ruleset.value) : null,
  })

  const anim = shallowRef<{ id: string; from: Ords; to: Ords; at: number } | null>(null)
  const progress = ref(1)
  let frame = 0
  function step(now: number) {
    const a = anim.value
    if (!a) return
    const t = Math.min(1, (now - a.at) / MOTION_MS)
    progress.value = ease(t)
    if (t < 1) frame = requestAnimationFrame(step)
    else anim.value = null
  }

  /** Where the event is drawn now, or null when it is not moving. */
  function shownOrds(id: string): Ords | null {
    const a = anim.value
    if (!a || a.id !== id) return null
    const p = progress.value
    const lerp = (x: number, y: number) => x + (y - x) * p
    const fromEnd = a.from.end ?? a.from.start
    return { start: lerp(a.from.start, a.to.start), end: a.to.end === null ? null : lerp(fromEnd, a.to.end) }
  }

  const armed = shallowRef<{ id: string; kind: 'move' | 'end'; units: number; from: Ords; before: Ords } | null>(null)
  function arm(item: EffectiveEvent, action: { kind: 'move' | 'end'; units: number }) {
    const { id, start, end, precision } = item.event
    if (start === null) return
    const before = ords(start, end, precision)
    armed.value = { id, kind: action.kind, units: action.units, from: shownOrds(id) ?? before, before }
  }
  function disarm() {
    armed.value = null
  }

  const mark = shallowRef<KeyMark | null>(null)
  let markTimer = 0

  // Pre-flush, so the first frame after the save still draws the event where it was.
  watch(
    () => {
      const a = armed.value
      const event = a && deps.events.value.find((e) => e.event.id === a.id)?.event
      return event?.start ? JSON.stringify(ords(event.start, event.end, event.precision)) : null
    },
    (key) => {
      const a = armed.value
      if (!a || key === null) return
      const to = JSON.parse(key) as Ords
      if (to.start === a.before.start && to.end === a.before.end) return
      armed.value = null
      if (deps.moving() && typeof requestAnimationFrame === 'function') {
        cancelAnimationFrame(frame)
        anim.value = { id: a.id, from: a.from, to, at: performance.now() }
        progress.value = 0
        frame = requestAnimationFrame(step)
      }
      const edge = (o: Ords) => (a.kind === 'move' ? o.start : (o.end ?? o.start))
      const run = mark.value && mark.value.id === a.id && mark.value.kind === a.kind ? mark.value : null
      mark.value = {
        id: a.id,
        kind: a.kind,
        from: run ? run.from : edge(a.before),
        to: edge(to),
        units: (run?.units ?? 0) + a.units,
        serial: (mark.value?.serial ?? 0) + 1,
      }
      window.clearTimeout(markTimer)
      markTimer = window.setTimeout(() => (mark.value = null), MARK_MS)
    },
    { flush: 'pre' },
  )

  onBeforeUnmount(() => {
    cancelAnimationFrame(frame)
    window.clearTimeout(markTimer)
  })

  return { arm, disarm, shownOrds, mark: computed(() => mark.value), moving: computed(() => anim.value !== null) }
}
