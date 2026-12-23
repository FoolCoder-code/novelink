import { call } from './ipc'
import { recordSaved } from '@/stores/saveStamp'

/** From the global settings. Omitted values take the backend defaults (30 minutes, 200 snapshots). */
export interface SnapshotSettings {
  mergeWindowMinutes?: number
  retention?: number
}

export interface SnapshotSummary {
  id: string
  sceneId: string
  createdAt: number
  wordCount: number
  /** Against the next older snapshot. The oldest counts from zero. */
  wordCountDelta: number
  merged: boolean
  manual: boolean
}

export interface SnapshotBody {
  id: string
  createdAt: number
  body: string
  wordCount: number
  merged: boolean
  manual: boolean
}

/** Newest first. */
export function listSnapshots(sceneId: string): Promise<SnapshotSummary[]> {
  return call<SnapshotSummary[]>('snapshot_list', { sceneId })
}

export function getSnapshot(id: string): Promise<SnapshotBody> {
  return call<SnapshotBody>('snapshot_get', { id })
}

/** Resolves to the new snapshot's id. */
export function createSnapshot(sceneId: string, settings: SnapshotSettings = {}): Promise<string> {
  return recordSaved(call<string>('snapshot_create', { sceneId, ...settings }))
}

/** The scene's text stays as it is. This cannot be undone. */
export function deleteSnapshot(id: string): Promise<void> {
  return recordSaved(call<void>('snapshot_delete', { id }))
}

/** Resolves to the scene's body after the restore. */
export function restoreSnapshot(id: string, settings: SnapshotSettings = {}): Promise<string> {
  return recordSaved(call<string>('snapshot_restore', { id, ...settings }))
}
