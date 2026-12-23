import type { SnapshotBody, SnapshotSummary } from '@/api/snapshots'
import type { SampleWorld } from './fixtures'
import type { Handler } from './handlers'
import { arg, invalid, notFound, overlayOf } from './overlay'

export interface MockSnapshot extends SnapshotBody {
  sceneId: string
}

let made = 0

export function record(world: SampleWorld, sceneId: string, body: string, wordCount: number, manual: boolean): string {
  const snapshots = overlayOf(world).snapshots
  const id = `snap-${(made += 1)}`
  snapshots.push({ id, sceneId, createdAt: Date.now(), body, wordCount, merged: false, manual })
  return id
}

/** Newest first, with the delta against the next older snapshot. */
export const snapshotList: Handler = (args, world): SnapshotSummary[] => {
  const sceneId = arg<string>(args, 'sceneId')
  const rows = overlayOf(world).snapshots.filter((row) => row.sceneId === sceneId).reverse()
  return rows.map((row, index) => ({
    id: row.id,
    sceneId: row.sceneId,
    createdAt: row.createdAt,
    wordCount: row.wordCount,
    wordCountDelta: row.wordCount - (rows[index + 1]?.wordCount ?? 0),
    merged: row.merged,
    manual: row.manual,
  }))
}

/** Mirrors an autosave: the body is stored and, when it differs from the newest snapshot, recorded as one. */
export const manuscriptSetBody: Handler = (args, world) => {
  const sceneId = arg<string>(args, 'sceneId')
  const node = world.manuscript.find((candidate) => candidate.id === sceneId)
  if (!node) throw notFound(`manuscript node ${sceneId} not found in the sample world`)
  const body = arg<string | null>(args, 'bodyJson') ?? null
  node.bodyJson = body
  node.wordCount = arg<number>(args, 'wordCount')
  const newest = overlayOf(world).snapshots.filter((row) => row.sceneId === sceneId).at(-1)
  if (body !== null && newest?.body !== body) record(world, sceneId, body, node.wordCount, false)
  return undefined
}

export const snapshotGet: Handler = (args, world) => {
  const id = arg<string>(args, 'id')
  const row = overlayOf(world).snapshots.find((candidate) => candidate.id === id)
  if (!row) throw notFound(`snapshot ${id} not found`)
  return structuredClone(row)
}

export const snapshotCreate: Handler = (args, world) => {
  const sceneId = arg<string>(args, 'sceneId')
  const node = world.manuscript.find((candidate) => candidate.id === sceneId)
  if (!node) throw notFound(`manuscript node ${sceneId} not found in the sample world`)
  if (node.kind !== 'scene') throw invalid('only scenes have a body')
  if (node.bodyJson === null) throw invalid('scene has no body')
  return record(world, sceneId, node.bodyJson, node.wordCount, true)
}

export const snapshotDelete: Handler = (args, world) => {
  const rows = overlayOf(world).snapshots
  const at = rows.findIndex((row) => row.id === arg<string>(args, 'id'))
  if (at < 0) throw notFound('snapshot not found')
  rows.splice(at, 1)
  return undefined
}

/** Mirrors the backend: the restored body is recorded as a new snapshot. */
export const snapshotRestore: Handler = (args, world) => {
  const id = arg<string>(args, 'id')
  const row = overlayOf(world).snapshots.find((candidate) => candidate.id === id)
  if (!row) throw notFound(`snapshot ${id} not found`)
  const node = world.manuscript.find((candidate) => candidate.id === row.sceneId)
  if (node) {
    node.bodyJson = row.body
    node.wordCount = row.wordCount
  }
  record(world, row.sceneId, row.body, row.wordCount, false)
  return row.body
}
