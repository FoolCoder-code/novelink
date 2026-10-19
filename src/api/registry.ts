import { call } from './ipc'

export interface ProjectRecord {
  id: string
  path: string
  name: string
  groupId: string | null
  archived: boolean
  lastOpened: number
  wordCount: number | null
  entryCount: number | null
  missing: boolean
}

export interface GroupRecord {
  id: string
  path: string
  name: string
  lastOpened: number
  projectCount: number
  missing: boolean
}

export interface SettingEntry {
  key: string
  valueJson: string
}

export interface FolderCheck {
  hasDatabase: boolean
  kind: string | null
  id: string | null
  name: string | null
}

export interface ScanItem {
  id: string
  name: string
  path: string
  isNew: boolean
}

export interface ScanReport {
  projects: ScanItem[]
  groups: ScanItem[]
  skipped: number
  errors: number
  truncated: boolean
}

export function listRegistryProjects(): Promise<ProjectRecord[]> {
  return call<ProjectRecord[]>('registry_projects')
}

export function listRegistryGroups(): Promise<GroupRecord[]> {
  return call<GroupRecord[]>('registry_groups')
}

export function archiveRegistryProject(id: string, archived: boolean): Promise<void> {
  return call<void>('registry_archive', { id, archived })
}

export function forgetRegistryProject(id: string): Promise<void> {
  return call<void>('registry_forget_project', { id })
}

export function forgetRegistryGroup(id: string): Promise<void> {
  return call<void>('registry_forget_group', { id })
}

export function deleteRegistryGroup(id: string): Promise<void> {
  return call<void>('registry_delete_group', { id })
}

export function listSettings(): Promise<SettingEntry[]> {
  return call<SettingEntry[]>('settings_list')
}

export function getSetting(key: string): Promise<string | null> {
  return call<string | null>('setting_get', { key })
}

export function setSetting(key: string, valueJson: string): Promise<void> {
  return call<void>('setting_set', { key, valueJson })
}

export function deleteSetting(key: string): Promise<void> {
  return call<void>('setting_delete', { key })
}

export function checkFolder(folder: string): Promise<FolderCheck> {
  return call<FolderCheck>('registry_check_folder', { folder })
}

export function scanFolder(folder: string): Promise<ScanReport> {
  return call<ScanReport>('registry_scan_folder', { folder })
}
