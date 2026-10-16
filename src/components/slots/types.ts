import type { Options, Value } from '@/db/slots'

export interface EntryRef {
  id: string
  name: string
  typeId: string
}

/** Supplied by the page: names of known entries and a search for the relation picker. */
export interface RelationLookup {
  names: Record<string, string>
  search: (query: string, typeId: string | null) => Promise<EntryRef[]>
}

/** Props shared by every field component in `fields/`. */
export interface FieldProps {
  modelValue: Value
  options: Options
  /** The `id` of the focusable control, so a `<label for>` can point at it. */
  inputId: string
  disabled?: boolean
  invalid?: boolean
  lookup?: RelationLookup
}

export type FieldState = 'own' | 'inherited' | 'overridden'
