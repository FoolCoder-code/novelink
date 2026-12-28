import { invoke } from '@tauri-apps/api/core'

export type IpcErrorCode =
  | 'notFound'
  | 'invalid'
  | 'newerSchema'
  | 'pathExists'
  | 'wrongKind'
  | 'sqlite'
  | 'noSession'
  | 'confirmRequired'
  | 'notGroup'
  | 'groupFolderNested'
  | 'groupHasData'
  | 'groupInUse'
  | 'groupUnavailable'
  | 'alreadyGrouped'
  | 'sameGroup'
  | 'handleClash'
  | 'holdsGroupData'
  | 'moveInProgress'
  | 'relationClash'
  | 'aliasClash'
  | 'calendarClash'
  | 'notProject'
  | 'projectFolderHasOtherFiles'
  | 'projectFolderNested'
  | 'projectInUse'
  | 'trashFailed'

export interface IpcError {
  code: IpcErrorCode
  message: string
}

export function isIpcError(e: unknown): e is IpcError {
  return typeof e === 'object' && e !== null && 'code' in e && 'message' in e
}

/** Calls a Rust command. Rejects with an `IpcError` when Rust returns one. */
export function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  return invoke<T>(command, args)
}
