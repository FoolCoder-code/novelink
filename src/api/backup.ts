import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { call } from './ipc'

/** Mirrors `db::backup::INTERVALS`. */
export const BACKUP_INTERVALS = [5, 15, 30, 60] as const

export interface BackupFile {
  name: string
  createdMs: number
  size: number
  /** Made before the project joined, left or changed its group. Automatic backups never push it out. */
  kept: boolean
}

/** The open project's or group's backup settings and its automatic backups, newest first. */
export interface BackupState {
  enabled: boolean
  intervalMinutes: number
  backups: BackupFile[]
}

export interface BackupPatch {
  enabled?: boolean
  intervalMinutes?: number
}

export function getBackupState(): Promise<BackupState> {
  return call<BackupState>('backup_state')
}

export function setBackup(patch: BackupPatch): Promise<BackupState> {
  return call<BackupState>('backup_set', { patch })
}

/** Replaces the open file's content with the named backup. The current content is backed up first. */
export function restoreBackup(name: string): Promise<BackupState> {
  return call<BackupState>('backup_restore', { name })
}

/** Calls `handle` with the reason each time a scheduled backup of this window's file fails. */
export function onBackupFailed(handle: (reason: string) => void): Promise<UnlistenFn> {
  return listen<string>('backup-failed', (event) => handle(event.payload))
}
