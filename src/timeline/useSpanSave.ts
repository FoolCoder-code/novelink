import { ref, type Ref } from 'vue'
import { applyEventOverrides, updateEvent, type EffectiveEvent, type EventWrite, type Lane, type Precision } from '@/api/timeline'
import { useLabel, labelNow } from '@/i18n/label'
import { calendarIssue, draftIssue, eventRulesetId, toInput, type OverridePlan } from '@/timeline/draft'
import { createKeyedGate, describeSpan, draftForSpan, planDragSave, rangeIssue, type Span } from '@/timeline/drag'
import type { Scale } from '@/timeline/scale'
import { useToastStore } from '@/stores/toast'

export interface SpanSaveDeps {
  events: Ref<EffectiveEvent[]>
  lanes: Ref<Lane[]>
  selectedId: Ref<string | null>
  dirty: Ref<boolean>
  scale: Ref<Scale>
  reload: () => Promise<void>
  refreshSelected: (id: string) => void
  /** Receives an own write's moved and blocked events, after the reload. */
  onShift?: (write: EventWrite) => void
}

/** Saves an inherited event's plan in one call. A plan with nothing to set or clear writes nothing. */
export async function writeOverrides(plan: OverridePlan) {
  if (Object.keys(plan.set).length + plan.clear.length === 0) return
  await applyEventOverrides(plan.groupEventId, plan.set, plan.clear)
}

/** Validates, writes and reloads a span change from a drag or the keyboard. One write per event at a time. */
export function useSpanSave(deps: SpanSaveDeps) {
  const label = useLabel()
  const toast = useToastStore()
  const writes = createKeyedGate()
  const announcement = ref('')

  /** Shows the wait message and reports true while the event has a write in flight. */
  function waitIfSaving(id: string | null): boolean {
    if (id === null || !writes.busy(id)) return false
    toast.push(labelNow('請稍候，此事件正在儲存', 'Wait, this event is saving'), 'error')
    return true
  }

  /** Editing the same event in the open form blocks its drag until the form is saved or discarded. */
  function formBlocks(id: string): boolean {
    return deps.selectedId.value === id && deps.dirty.value
  }

  /** The reason a span cannot be saved, or null. Range and draft rules both apply. */
  function saveIssue(item: EffectiveEvent, span: Span, laneId: string | null, precision: Precision): { zh: string; en: string } | null {
    return (
      rangeIssue(span) ??
      draftIssue(draftForSpan(item.event, span, laneId, precision)) ??
      calendarIssue(deps.lanes.value, laneId, eventRulesetId(item.event))
    )
  }

  /** Validates, writes and reloads. Own events update in place. Inherited events override the changed fields. Resolves true when written. */
  async function commitSpan(id: string, span: Span, laneId: string | null, precision: Precision): Promise<boolean> {
    if (waitIfSaving(id)) return false
    return (await writes.run(id, () => writeSpan(id, span, laneId, precision))) === true
  }

  async function writeSpan(id: string, span: Span, laneId: string | null, precision: Precision): Promise<boolean> {
    const item = deps.events.value.find((e) => e.event.id === id)
    if (!item) return false
    if (formBlocks(id)) {
      toast.push(labelNow('請先儲存或捨棄此事件的變更', 'Save or discard this event first'), 'error')
      return false
    }
    const issue = saveIssue(item, span, laneId, precision)
    if (issue) {
      toast.push(labelNow(issue.zh, issue.en), 'error')
      return false
    }
    let write: EventWrite | undefined
    try {
      const input = toInput(draftForSpan(item.event, span, laneId, precision), eventRulesetId(item.event))
      const plan = planDragSave(item, input)
      if (plan.kind === 'update') write = await updateEvent(plan.id, input)
      else await writeOverrides(plan)
    } catch (e) {
      toast.pushError(e)
      await deps.reload()
      return false
    }
    await deps.reload()
    if (write) deps.onShift?.(write)
    deps.refreshSelected(id)
    const [zh, en] = describeSpan(span, deps.scale.value, undefined, precision)
    announcement.value = label(`已更新 ${zh}`, `Updated ${en}`)
    return true
  }

  return { writes, announcement, waitIfSaving, formBlocks, saveIssue, commitSpan }
}
