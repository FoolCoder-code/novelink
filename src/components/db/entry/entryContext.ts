import { inject, provide, type ComputedRef, type Ref } from 'vue'
import type { EffectiveEntry } from '@/api/world'
import type { useEntryDraft } from '@/components/db/entry/useEntryDraft'
import type { Value } from '@/db/slots'

export type EntryDraft = ReturnType<typeof useEntryDraft>

export interface EntryContext {
  /** Read only after the layout has loaded the entry. */
  entry: ComputedRef<EffectiveEntry>
  primaryName: ComputedRef<string>
  handleConflict: ComputedRef<boolean>
  setEntry: (next: EffectiveEntry) => void
  /** The Profile draft lives in the layout so every tab can save it. */
  draft: EntryDraft
  draftLoading: Ref<boolean>
  saving: Ref<boolean>
  /** Required errors shown now: after a Save attempt or once the field is touched. */
  shownErrors: ComputedRef<Record<string, string>>
  edit: (slotId: string, value: Value) => void
  markTouched: (slotId: string) => void
}

const KEY = Symbol('entryContext')

export function provideEntryContext(ctx: EntryContext) {
  provide(KEY, ctx)
}

export function useEntryContext(): EntryContext {
  const ctx = inject<EntryContext | null>(KEY, null)
  if (!ctx) throw new Error('useEntryContext needs DbEntryLayout')
  return ctx
}
