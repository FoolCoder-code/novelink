import { computed, onBeforeUnmount, ref, watch, type ComputedRef, type Ref } from 'vue'
import type { EffectiveEvent, Lane, Precision } from '@/api/timeline'
import { labelNow, useLabel } from '@/i18n/label'
import { isKeybindHeld, TIMELINE_KEEP_FINE, useKeybindsStore, type ModifierState } from '@/stores/keybinds'
import { useToastStore } from '@/stores/toast'
import {
  beginDrag,
  clampToViewport,
  describeSpan,
  dragResult,
  hitLane,
  savePrecision,
  trackDrag,
  withKeepFine,
  type DragKind,
  type DragState,
  type LaneHit,
  type LaneRect,
  type Span,
} from '@/timeline/drag'
import type { Scale } from '@/timeline/scale'
import type { Ruleset } from '@/db/calendar'
import { GREGORIAN } from '@/timeline/rulesetMath'

/** Stands for scheduled events whose lane is unknown. */
export const NONE_LANE = '__none'

export interface DragDeps {
  events: Ref<EffectiveEvent[]>
  lanes: Ref<Lane[]>
  layout: ComputedRef<{ from: number; pxPerYear: number }>
  scale: Ref<Scale>
  /** The calendar's zoom. Changing it cancels a drag, as the scale does. */
  zoom: Ref<number>
  /** The calendar the drag is laid out on. Gregorian when omitted. */
  ruleset?: Ref<Ruleset>
  viewStart: Ref<number | null>
  viewportEl: Ref<HTMLElement | null>
  mainEl: Ref<HTMLElement | null>
  laneIsGroup: (laneId: string | null) => boolean
  waitIfSaving: (id: string | null) => boolean
  formBlocks: (id: string) => boolean
  saveIssue: (item: EffectiveEvent, span: Span, laneId: string | null, precision: Precision) => { zh: string; en: string } | null
  commitSpan: (id: string, span: Span, laneId: string | null, precision: Precision) => Promise<boolean>
}

/** Pointer drag of an event body or border. Nothing is written until the pointer passes the threshold, and a write goes through `commitSpan`. */
export function useDragController(deps: DragDeps) {
  const label = useLabel()
  const toast = useToastStore()
  const drag = ref<DragState | null>(null)
  const dragClickSuppressed = ref(false)

  const ruleset = deps.ruleset ?? ref(GREGORIAN)
  const dragAxis = computed(() => ({ from: deps.layout.value.from, pxPerYear: deps.layout.value.pxPerYear, scale: deps.scale.value }))
  /** What releasing now would save, and why it would not. Null until the pointer passes the threshold. */
  const dragPreview = computed(() => {
    const state = drag.value
    const item = state && deps.events.value.find((e) => e.event.id === state.eventId)
    if (!state?.moved || !item) return null
    const result = dragResult(state, dragAxis.value, ruleset.value)
    return { result, title: item.event.title, issue: deps.saveIssue(item, result.span, result.laneId, savePrecision(result, item.event.precision, deps.scale.value)) }
  })
  const dragTip = computed(() => (dragPreview.value ? label(...describeSpan(dragPreview.value.result.span, deps.scale.value, ruleset.value)) : ''))

  function isDragging(id: string): boolean {
    return drag.value?.moved === true && drag.value.eventId === id
  }

  function isDragTarget(laneId: string | null): boolean {
    const state = drag.value
    return !!state && laneId !== null && dragPreview.value?.result.laneId === laneId && laneId !== state.originLaneId
  }

  function laneHitAt(y: number): LaneHit | null {
    const rects = Array.from(deps.mainEl.value?.querySelectorAll<HTMLElement>('[data-lane-key]') ?? []).map((el): LaneRect => {
      const key = el.dataset.laneKey ?? NONE_LANE
      const { top, bottom } = el.getBoundingClientRect()
      return { laneId: key, own: deps.lanes.value.some((lane) => lane.id === key && lane.origin === 'own'), top, bottom }
    })
    return hitLane(y, rects)
  }

  /** Starts a drag on an event body or one of its borders. Nothing is written until the pointer passes the threshold. */
  function onEventDown(event: PointerEvent, item: EffectiveEvent, kind: DragKind) {
    const { start, end } = item.event
    if (event.button !== 0 || start === null) return
    if (deps.waitIfSaving(item.event.id)) return
    dragClickSuppressed.value = false
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    drag.value = withKeepFine(beginDrag(item.event.id, kind, { start, end }, item.event.laneId, { x: event.clientX, y: event.clientY }), keepFineHeld(event))
    window.addEventListener('keydown', onDragKey, true)
    window.addEventListener('keyup', onDragKeyUp, true)
    window.addEventListener('blur', onDragBlur)
  }

  /** Losing focus can drop the keyup that releases keep-finer, so the held state resets here. */
  function onDragBlur() {
    if (drag.value) drag.value = withKeepFine(drag.value, false)
  }

  /** Whether the keep-finer keybind is held in these modifier flags. Read live, so a rebind applies to the next move. */
  function keepFineHeld(flags: ModifierState): boolean {
    return isKeybindHeld(useKeybindsStore().bindings[TIMELINE_KEEP_FINE].primary, flags)
  }

  function onDragMove(event: PointerEvent) {
    const state = drag.value
    if (!state) return
    const bounds = deps.viewportEl.value?.getBoundingClientRect()
    const x = bounds ? clampToViewport(event.clientX, bounds.left, bounds.right) : event.clientX
    const point = { x, y: event.clientY }
    const next = withKeepFine(trackDrag(state, point, state.kind === 'move' ? laneHitAt(point.y) : null), keepFineHeld(event))
    if (next.moved && !state.moved && deps.formBlocks(state.eventId)) {
      dragClickSuppressed.value = true
      endDrag()
      toast.push(labelNow('請先儲存或捨棄此事件的變更', 'Save or discard this event first'), 'error')
      return
    }
    drag.value = next
  }

  async function onDragUp(event: PointerEvent) {
    const current = drag.value
    if (!current) return
    const state = withKeepFine(current, keepFineHeld(event))
    endDrag()
    if (!state.moved) return
    dragClickSuppressed.value = true
    const hit = laneHitAt(event.clientY)
    if (state.kind === 'move' && hit && deps.laneIsGroup(hit.laneId)) {
      toast.push(labelNow('群組軌道唯讀，事件留在原軌道', 'Group lanes are read-only, the event stays in its lane'), 'info')
    }
    const result = dragResult(state, dragAxis.value, ruleset.value)
    const eventPrecision = deps.events.value.find((e) => e.event.id === state.eventId)?.event.precision ?? null
    if (result.changed) await deps.commitSpan(state.eventId, result.span, result.laneId, savePrecision(result, eventPrecision, deps.scale.value))
  }

  function onDragCancel() {
    dragClickSuppressed.value = drag.value?.moved ?? false
    endDrag()
  }

  /** Esc restores the axis. Nothing was written during the drag, so ending it is the whole restore. Other keys update the keep-finer flag. */
  function onDragKey(event: KeyboardEvent) {
    if (!drag.value) return
    if (event.key !== 'Escape') return onDragKeyUp(event)
    event.preventDefault()
    event.stopPropagation()
    onDragCancel()
  }

  function onDragKeyUp(event: KeyboardEvent) {
    if (drag.value) drag.value = withKeepFine(drag.value, keepFineHeld(event))
  }

  function endDrag() {
    drag.value = null
    window.removeEventListener('keydown', onDragKey, true)
    window.removeEventListener('keyup', onDragKeyUp, true)
    window.removeEventListener('blur', onDragBlur)
  }

  /** Resizing keeps ew-resize across the whole page, even after the pointer leaves the handle. */
  watch(
    () => drag.value?.kind,
    (kind) => document.body.classList.toggle('tlv-resizing', kind === 'start' || kind === 'end'),
  )
  onBeforeUnmount(endDrag)

  /** Changing the scale, the zoom or the window mid-drag cancels it. The preview no longer matches the axis, so nothing is written. */
  watch([deps.scale, deps.zoom, deps.viewStart], () => {
    if (!drag.value) return
    dragClickSuppressed.value = drag.value.moved
    endDrag()
  })

  return { drag, dragClickSuppressed, dragPreview, dragTip, isDragging, isDragTarget, onEventDown, onDragMove, onDragUp, onDragCancel }
}
