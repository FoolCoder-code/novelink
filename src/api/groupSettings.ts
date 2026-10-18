import { call } from './ipc'
import { recordSaved } from '@/stores/saveStamp'

export const GROUP_SCOPES = ['project', 'group'] as const

export type GroupScope = (typeof GROUP_SCOPES)[number]

/** `found`: the database is there and its name was read. `unreadable`: it is there but the name failed to read. */
export type GroupMemberStatus = 'found' | 'unreadable' | 'missing'

export interface GroupMember {
  projectId: string
  path: string
  /** Read from the member file. Null when the name cannot be read or the file is missing. */
  name: string | null
  status: GroupMemberStatus
}

export interface GroupSettings {
  name: string
  description: string
  /** Where a new entry made in a member project is created by default. */
  defaultEntryScope: GroupScope
  /** Where a new event made in a member project is created by default. */
  defaultEventScope: GroupScope
  members: GroupMember[]
}

/** The stored fields. Members are read-only and never sent back. */
export type GroupFields = Omit<GroupSettings, 'members'>

/** Each field is optional. Missing fields keep their stored value. */
export type GroupSettingsPatch = Partial<GroupFields>

export type GroupFieldName = keyof GroupFields

/** Mirrors the limits in `src-tauri/src/db/group_settings.rs`. */
export const GROUP_SETTINGS_LIMITS = { name: 200, description: 2000 } as const

export const GROUP_SETTINGS_EMPTY: GroupSettings = {
  name: '',
  description: '',
  defaultEntryScope: 'project',
  defaultEventScope: 'project',
  members: [],
}

export function getGroupSettings(): Promise<GroupSettings> {
  return call<GroupSettings>('group_settings_get')
}

export function setGroupSettings(patch: GroupSettingsPatch): Promise<GroupSettings> {
  return recordSaved(call<GroupSettings>('group_settings_set', { patch }))
}

/** Counts code points, as the Rust side does with `chars()`. The name is trimmed first, as the backend does. */
export function groupSettingsErrors(fields: GroupFields): Set<GroupFieldName> {
  const errors = new Set<GroupFieldName>()
  const name = fields.name.trim()
  if (name === '' || codePoints(name) > GROUP_SETTINGS_LIMITS.name) errors.add('name')
  if (codePoints(fields.description) > GROUP_SETTINGS_LIMITS.description) errors.add('description')
  return errors
}

function codePoints(value: string): number {
  return [...value.trim()].length
}
