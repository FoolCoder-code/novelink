import { call } from './ipc'
import type { SessionInfo } from './session'

/** True when another window has this window's project open. */
export function projectOpenElsewhere(): Promise<boolean> {
  return call<boolean>('project_open_elsewhere')
}

/** Copies the group's data into the project and clears its group link. Resolves the project's new session info. */
export function leaveGroup(): Promise<SessionInfo> {
  return call<SessionInfo>('project_leave_group')
}
