import { call } from './ipc'

export type SessionKind = 'project' | 'group'

export type GroupStatus = 'none' | 'attached' | 'unavailable' | 'idMismatch'

export type ProjectTemplate = 'blank' | 'novel' | 'short'

export interface SessionInfo {
  kind: SessionKind
  path: string
  id: string
  name: string
  groupStatus: GroupStatus | null
  groupId: string | null
  groupFolder: string | null
}

/** With `open` false the group is only created: the window's current session stays as it is. */
export function createGroupSession(folder: string, name: string, open = true): Promise<SessionInfo> {
  return call<SessionInfo>('session_create_group', { folder, name, open })
}

export function createProjectSession(
  folder: string,
  name: string,
  groupFolder: string | null,
  template: ProjectTemplate,
  open = true,
): Promise<SessionInfo> {
  return call<SessionInfo>('session_create_project', { folder, name, groupFolder, template, open })
}

export function openGroupSession(folder: string): Promise<SessionInfo> {
  return call<SessionInfo>('session_open_group', { folder })
}

export function openProjectSession(folder: string): Promise<SessionInfo> {
  return call<SessionInfo>('session_open_project', { folder })
}

export function sessionInfo(): Promise<SessionInfo> {
  return call<SessionInfo>('session_info')
}

export function closeSession(): Promise<void> {
  return call<void>('session_close')
}

