import { call } from './ipc'

/** What an undo or redo did. `op` is the action itself, not its reverse. */
export interface Undone {
  /** The page the action was made on. */
  page: string
  table: string
  op: 'insert' | 'update' | 'delete'
  /** The row the action is named after. */
  id: string
  name: string | null
}

/** Undoes the last action on the project's data, or redoes the last undone one. Null when there is none. */
export function runUndo(redo: boolean): Promise<Undone | null> {
  return call<Undone | null>('undo_run', { redo })
}

/** The next actions belong to this page. */
export function setUndoPage(page: string): Promise<void> {
  return call<void>('undo_page_set', { page })
}
