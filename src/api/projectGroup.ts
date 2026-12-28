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

/** Joins the group in `groupFolder`. Resolves the project's new session info. */
export function joinGroup(groupFolder: string): Promise<SessionInfo> {
  return call<SessionInfo>('project_join_group', { groupFolder })
}

/** Leaves the project's group and joins the one in `groupFolder`, as one action. */
export function changeGroup(groupFolder: string): Promise<SessionInfo> {
  return call<SessionInfo>('project_change_group', { groupFolder })
}
