import type { Options, Value } from '@/db/slots'

export interface EntryRef {
  id: string
  name: string
  typeId: string
  /** Set by the store. Mentions insert it, so the picker needs it. */
  handle?: string
}

/** Shape, color and name of a type, for the marker on an entry of that type. */
export interface TypeMark {
  name: string
  shape: string
  color: string
}

/** Supplied by the page: names of known entries and a search for the relation picker. */
export interface RelationLookup {
  names: Record<string, string>
  /** A `null` type searches every type. */
  search: (query: string, typeId: string | null) => Promise<EntryRef[]>
  /** Opens the target entry. Without it, selected relation names are plain text. */
  open?: (id: string) => void
  /** Marks entries of any-type relations. Entries with no known type have none. */
  typeOf?: (id: string) => TypeMark | undefined
  /** The entry that owns the field. Any-type results leave it out. */
  ownerId?: string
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
  /** Visible field name and required mark. Date fields draw them in their collapse toggle. */
  fieldName?: string
  required?: boolean
  /** Inert, but its tabs still switch sides. Date fields only. */
  locked?: boolean
}

export type FieldState = 'own' | 'inherited' | 'overridden'
