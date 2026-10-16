import { call } from './ipc'

export type SessionKind = 'project' | 'group'

export type GroupStatus = 'none' | 'attached' | 'unavailable' | 'idMismatch'

export interface SessionInfo {
  kind: SessionKind
  path: string
  id: string
  name: string
  groupStatus: GroupStatus | null
}

export function createGroupSession(path: string, name: string): Promise<SessionInfo> {
  return call<SessionInfo>('session_create_group', { path, name })
}

export function createProjectSession(
  path: string,
  name: string,
  groupPath: string | null,
): Promise<SessionInfo> {
  return call<SessionInfo>('session_create_project', { path, name, groupPath })
}

export function openGroupSession(path: string): Promise<SessionInfo> {
  return call<SessionInfo>('session_open_group', { path })
}

export function openProjectSession(path: string): Promise<SessionInfo> {
  return call<SessionInfo>('session_open_project', { path })
}

export function sessionInfo(): Promise<SessionInfo> {
  return call<SessionInfo>('session_info')
}

export function closeSession(): Promise<void> {
  return call<void>('session_close')
}
