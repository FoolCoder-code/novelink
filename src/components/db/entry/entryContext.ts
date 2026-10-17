import { inject, provide, type ComputedRef } from 'vue'
import type { EffectiveEntry } from '@/api/world'

/** The Profile tab reports its draft here; the layout owns the header and guard. */
export interface ProfileBridge {
  dirty: boolean
  saving: boolean
  save: (() => Promise<boolean>) | null
  discard: (() => void) | null
}

export interface EntryContext {
  /** Read only after the layout has loaded the entry. */
  entry: ComputedRef<EffectiveEntry>
  primaryName: ComputedRef<string>
  handleConflict: ComputedRef<boolean>
  setEntry: (next: EffectiveEntry) => void
  profile: ProfileBridge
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
