import type { EffectiveType } from '@/api/world'

/** System types that stay above the other types, in their stored order. */
const PINNED_SYSTEM_KEYS: readonly string[] = ['event']

export interface ArrangedTypes {
  types: EffectiveType[]
  /** The first `pinnedCount` entries of `types` are pinned. */
  pinnedCount: number
}

/** Moves pinned system types to the top. Other types keep their order. */
export function arrangeTypes(types: EffectiveType[]): ArrangedTypes {
  const pinned = types.filter((t) => isPinned(t))
  const rest = types.filter((t) => !isPinned(t))
  return { types: [...pinned, ...rest], pinnedCount: pinned.length }
}

function isPinned(type: EffectiveType): boolean {
  const key = type.entryType.systemKey
  return key !== null && PINNED_SYSTEM_KEYS.includes(key)
}
