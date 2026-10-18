import type { Options, Value } from '@/db/slots'

export interface EntryRef {
  id: string
  name: string
  typeId: string
  /** Set by the store. Mentions insert it, so the picker needs it. */
  handle?: string
}

/** Supplied by the page: names of known entries and a search for the relation picker. */
export interface RelationLookup {
  names: Record<string, string>
  search: (query: string, typeId: string | null) => Promise<EntryRef[]>
  /** Opens the target entry. Without it, selected relation names are plain text. */
  open?: (id: string) => void
}

/** Props shared by every field component in `fields/`. */
export interface FieldProps {
  modelValue: Value
  options: Options
  /** The `id` of the focusable control, so a `<label for>` can point at it. */
  inputId: string
  /** Accessible name for the control when no visible label points at it (cells in LIST and TABLE). */
  ariaLabel?: string
  disabled?: boolean
  invalid?: boolean
  lookup?: RelationLookup
}

export type FieldState = 'own' | 'inherited' | 'overridden'
