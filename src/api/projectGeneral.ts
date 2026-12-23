import { call } from './ipc'
import { recordSaved } from '@/stores/saveStamp'

export interface ProjectGeneral {
  name: string
  notes: string
  /** Off: the writing page shows volumes and chapters only. The text still lives in scenes. */
  useScenes: boolean
  backupEnabled: boolean
  backupIntervalMinutes: number
}

/** Each field is optional. Missing fields keep their stored value. */
export type ProjectGeneralPatch = Partial<ProjectGeneral>

export type ProjectGeneralField = keyof ProjectGeneral

/** Mirrors the limits in `src-tauri/src/db/project_general.rs`. */
export const PROJECT_GENERAL_LIMITS = { name: 200, notes: 5000 } as const

export const BACKUP_INTERVALS = [5, 15, 30, 60] as const

export const PROJECT_GENERAL_EMPTY: ProjectGeneral = {
  name: '',
  notes: '',
  useScenes: true,
  backupEnabled: false,
  backupIntervalMinutes: 30,
}

export function getProjectGeneral(): Promise<ProjectGeneral> {
  return call<ProjectGeneral>('project_general_get')
}

export function setProjectGeneral(patch: ProjectGeneralPatch): Promise<ProjectGeneral> {
  return recordSaved(call<ProjectGeneral>('project_general_set', { patch }))
}

/** Counts code points, as the Rust side does with `chars()`. The name and notes are trimmed first. */
export function projectGeneralErrors(general: ProjectGeneral): Set<ProjectGeneralField> {
  const errors = new Set<ProjectGeneralField>()
  const name = general.name.trim()
  if (name === '' || codePoints(name) > PROJECT_GENERAL_LIMITS.name) errors.add('name')
  if (codePoints(general.notes) > PROJECT_GENERAL_LIMITS.notes) errors.add('notes')
  if (!(BACKUP_INTERVALS as readonly number[]).includes(general.backupIntervalMinutes)) {
    errors.add('backupIntervalMinutes')
  }
  return errors
}

function codePoints(value: string): number {
  return [...value.trim()].length
}
