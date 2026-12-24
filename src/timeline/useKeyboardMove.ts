import { nextTick, ref, type Ref } from 'vue'
import type { EffectiveEvent, Lane, Precision } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { adjacentOwnLane, dragPrecision, keyboardAction, keyboardSpan, keptPrecision, sameSpan, type KeyboardAction, type Span } from '@/timeline/drag'
import { GREGORIAN } from '@/timeline/rulesetMath'
import { SCALES, type Scale } from '@/timeline/scale'

export interface KeyboardMoveDeps {
  lanes: Ref<Lane[]>
  hiddenLanes: Ref<string[]>
  mainEl: Ref<HTMLElement | null>
  scale: Ref<Scale>
  /** The calendar the steps count in. Gregorian when omitted. */
  ruleset?: Ref<Ruleset>
  commitSpan: (id: string, span: Span, laneId: string | null, precision: Precision) => Promise<boolean>
  /** Called before a move or end step is saved, and with false after a save that failed. */
  onStep?: (item: EffectiveEvent, action: KeyboardAction & { kind: 'move' | 'end' }) => void
  onStepFailed?: () => void
}

/** Keyboard steps on the axis. Arrow keys change the scale. Alt+arrow moves, resizes or changes the lane of an event, saved as a drag does. */
export function useKeyboardMove(deps: KeyboardMoveDeps) {
  const ruleset = deps.ruleset ?? ref(GREGORIAN)
  function onScaleKey(event: KeyboardEvent) {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    event.preventDefault()
    deps.scale.value = SCALES[(SCALES.indexOf(deps.scale.value) + step + SCALES.length) % SCALES.length]
  }

  function onEventKey(event: KeyboardEvent, item: EffectiveEvent) {
    const action = keyboardAction(event.key, event.altKey, event.shiftKey)
    if (!action) return
    event.preventDefault()
    void moveByKey(item, action)
  }

  /** Keeps keyboard focus on an event after its write re-renders it in another lane or position. */
  async function focusEvent(id: string) {
    await nextTick()
    Array.from(deps.mainEl.value?.querySelectorAll<HTMLElement>('[data-event-id]') ?? [])
      .find((el) => el.dataset.eventId === id)
      ?.focus()
  }

  /** Alt+arrow steps: move, end resize or lane change. The same save path as a drag. */
  async function moveByKey(item: EffectiveEvent, action: KeyboardAction) {
    const { start, end, laneId } = item.event
    if (start === null) return
    if (action.kind === 'lane') {
      const next = adjacentOwnLane(visibleOwnLaneIds(), laneId, action.delta)
      const precision = keptPrecision(item.event.precision, start, deps.scale.value)
      if (next !== null && (await deps.commitSpan(item.event.id, { start, end }, next, precision))) await focusEvent(item.event.id)
      return
    }
    const span = keyboardSpan(action.kind, { start, end }, action.units, deps.scale.value, ruleset.value, item.event.precision)
    const precision = dragPrecision({ start, end }, item.event.precision, deps.scale.value)
    if (sameSpan(span, { start, end })) return
    deps.onStep?.(item, action)
    if (await deps.commitSpan(item.event.id, span, laneId, precision)) await focusEvent(item.event.id)
    else deps.onStepFailed?.()
  }

  function visibleOwnLaneIds(): string[] {
    return deps.lanes.value.filter((lane) => lane.origin === 'own' && !deps.hiddenLanes.value.includes(lane.id)).map((lane) => lane.id)
  }

  return { onScaleKey, onEventKey }
}
