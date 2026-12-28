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

/** How a join treats an own type whose name a group type has: both stay, or the own one merges into the group's. */
export type SameNames = 'keep' | 'merge'

/** Type and calendar names that the project and a group both use. A calendar with the same settings can merge. */
export interface SameNamesFound {
  types: string[]
  calendars: { name: string; sameSettings: boolean }[]
}

/** What a join or change to the group in `groupFolder` would find twice. */
export function groupPreview(groupFolder: string): Promise<SameNamesFound> {
  return call<SameNamesFound>('project_group_preview', { groupFolder })
}

/** Joins the group in `groupFolder`. Resolves the project's new session info. */
export function joinGroup(groupFolder: string, mode: SameNames): Promise<SessionInfo> {
  return call<SessionInfo>('project_join_group', { groupFolder, mode })
}

/** Leaves the project's group and joins the one in `groupFolder`, as one action. */
export function changeGroup(groupFolder: string, mode: SameNames): Promise<SessionInfo> {
  return call<SessionInfo>('project_change_group', { groupFolder, mode })
}
