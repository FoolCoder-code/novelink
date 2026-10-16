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
}

export function createGroupSession(folder: string, name: string): Promise<SessionInfo> {
  return call<SessionInfo>('session_create_group', { folder, name })
}

export function createProjectSession(
  folder: string,
  name: string,
  groupFolder: string | null,
  template: ProjectTemplate,
): Promise<SessionInfo> {
  return call<SessionInfo>('session_create_project', { folder, name, groupFolder, template })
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

