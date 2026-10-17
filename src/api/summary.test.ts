import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('./ipc', () => ({ call }))

import * as summary from './summary'

beforeEach(() => call.mockReset())

// [wrapper, invocation, exact arguments passed to call]
const cases: [string, () => Promise<unknown>, unknown[]][] = [
  ['listEntrySummaries (all)', () => summary.listEntrySummaries(null), ['entries_summary', { typeId: null }]],
  ['listEntrySummaries (by type)', () => summary.listEntrySummaries('t1'), ['entries_summary', { typeId: 't1' }]],
  ['getTypeCounts', () => summary.getTypeCounts(), ['type_counts']],
  ['getEntryNames', () => summary.getEntryNames(['e1', 'e2']), ['entry_names', { ids: ['e1', 'e2'] }]],
  ['countRelations', () => summary.countRelations(), ['relation_count']],
  ['getOverviewAttention', () => summary.getOverviewAttention(), ['overview_attention']],
]

it('returns TypeCount rows with the inherited count', async () => {
  const counts = [{ typeId: 't1', count: 5, inherited: 2 }]
  call.mockResolvedValue(counts)
  await expect(summary.getTypeCounts()).resolves.toEqual(counts)
})

it.each(cases)('%s calls the matching command with exact arguments', async (_name, run, expected) => {
  call.mockResolvedValue('result')
  await expect(run()).resolves.toBe('result')
  expect(call).toHaveBeenCalledTimes(1)
  expect(call).toHaveBeenCalledWith(...expected)
})

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
const rustCommands = [...read('src-tauri/src/commands/summary.rs').matchAll(/#\[tauri::command(?:\([^)]*\))?\]\s*pub fn (\w+)/g)].map((m) => m[1])
const summarySource = read('src/api/summary.ts')
const wrapperCommands = [...summarySource.matchAll(/call<[^>]*>\('(\w+)'/g)].map((m) => m[1])

it('finds the Rust commands', () => {
  expect(rustCommands).toHaveLength(5)
})

it.each(rustCommands)('wraps Rust command %s', (name) => {
  expect(summarySource).toContain(`'${name}'`)
})

it('wraps only Rust commands', () => {
  expect([...wrapperCommands].sort()).toEqual([...rustCommands].sort())
})

it.each(wrapperCommands)('registers %s in the Tauri handler list', (name) => {
  expect(read('src-tauri/src/lib.rs')).toMatch(new RegExp(`commands::summary::${name}\\b`))
})
