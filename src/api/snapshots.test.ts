import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('./ipc', () => ({ call }))

import { resetSaveStamp } from '@/stores/saveStamp'
import { createSnapshot, deleteSnapshot, getSnapshot, listSnapshots, restoreSnapshot } from './snapshots'
import { setManuscriptBody } from './manuscript'

const readRepo = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
const wrapperSource = readRepo('src/api/snapshots.ts')
const libSource = readRepo('src-tauri/src/lib.rs')
const rustCommands = [...readRepo('src-tauri/src/commands/snapshots.rs').matchAll(/#\[tauri::command\(async\)\]\s*pub fn (\w+)/g)].map((m) => m[1]!)
const wrapperCommands = [...wrapperSource.matchAll(/call<[^>]*>\('(\w+)'/g)].map((m) => m[1]!)

beforeEach(() => {
  call.mockReset()
  resetSaveStamp()
})

const cases: [string, () => Promise<unknown>, unknown[]][] = [
  ['listSnapshots', () => listSnapshots('s'), ['snapshot_list', { sceneId: 's' }]],
  ['getSnapshot', () => getSnapshot('n'), ['snapshot_get', { id: 'n' }]],
  ['createSnapshot', () => createSnapshot('s'), ['snapshot_create', { sceneId: 's' }]],
  [
    'createSnapshot with settings',
    () => createSnapshot('s', { mergeWindowMinutes: 5, retention: 50 }),
    ['snapshot_create', { sceneId: 's', mergeWindowMinutes: 5, retention: 50 }],
  ],
  ['deleteSnapshot', () => deleteSnapshot('n'), ['snapshot_delete', { id: 'n' }]],
  ['restoreSnapshot', () => restoreSnapshot('n'), ['snapshot_restore', { id: 'n' }]],
]

it.each(cases)('%s calls the matching command with exact arguments', async (_name, fn, expected) => {
  call.mockResolvedValue(undefined)
  await fn()
  expect(call).toHaveBeenCalledTimes(1)
  expect(call).toHaveBeenCalledWith(...expected)
})

it('passes the snapshot settings with a scene save', async () => {
  call.mockResolvedValue(undefined)
  await setManuscriptBody('s', '{"v":1}', 1, 2, { mergeWindowMinutes: 10, retention: 20 })
  expect(call).toHaveBeenCalledWith('manuscript_set_body', {
    sceneId: 's',
    bodyJson: '{"v":1}',
    wordCount: 1,
    wordCountAll: 2,
    mergeWindowMinutes: 10,
    retention: 20,
  })
})

it('returns the restored body from call unchanged', async () => {
  call.mockResolvedValue('{"v":1}')
  await expect(restoreSnapshot('n')).resolves.toBe('{"v":1}')
})

it('wraps every snapshot command in commands/snapshots.rs', () => {
  expect(rustCommands).toHaveLength(5)
  for (const name of rustCommands) expect(wrapperCommands).toContain(name)
})

it.each(wrapperCommands)('registers %s in lib.rs', (name) => {
  expect(libSource).toMatch(new RegExp(`commands::snapshots::${name}\\b`))
})
