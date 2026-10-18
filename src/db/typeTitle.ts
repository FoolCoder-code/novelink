import type { EntryType } from '@/api/world'

type Label = (zh: string, en: string) => string

/** Built-in display names of system types, keyed by `systemKey`. */
const BUILTIN_NAMES: Record<string, { zh: string; en: string }> = {
  event: { zh: '事件', en: 'Event' },
}

/** A renamed system type keeps the user's name; an untouched one is shown in the reader's language. */
export function systemTypeTitle(type: Pick<EntryType, 'name' | 'systemKey'>, label: Label): string {
  const builtin = type.systemKey ? BUILTIN_NAMES[type.systemKey] : undefined
  if (!builtin || (type.name !== builtin.zh && type.name !== builtin.en)) return type.name
  return label(builtin.zh, builtin.en)
}
