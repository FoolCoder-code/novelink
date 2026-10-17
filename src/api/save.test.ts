import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('./ipc', () => ({ call }))

import * as save from './save'
import { lastSavedAt, resetSaveStamp } from '@/stores/saveStamp'

beforeEach(() => call.mockReset())

const changes = {
  values: [{ slotId: 's1', valueJson: null }],
  aliases: null,
}

const slots = [{ id: null, name: 'Age', kind: 'NUMBER' as const, required: true, showInList: false, optionsJson: null }]

// [wrapper, invocation, exact arguments passed to call]
const cases: [string, () => Promise<unknown>, unknown[]][] = [
  ['saveEntry', () => save.saveEntry('e1', changes), ['entry_save', { entryId: 'e1', changes }]],
  ['saveSlots', () => save.saveSlots('t1', slots), ['slots_save', { typeId: 't1', slots }]],
]

it.each(cases)('%s calls the matching command with exact arguments', async (_name, run, expected) => {
  call.mockResolvedValue('result')
  await expect(run()).resolves.toBe('result')
  expect(call).toHaveBeenCalledTimes(1)
  expect(call).toHaveBeenCalledWith(...expected)
})

it('passes handle and alias key through to entry_save', async () => {
  const withHandle = {
    values: [],
    handle: 'lin-mo',
    aliases: [{ id: null, text: '船夫', key: 'boat', isPrimary: false }],
  }
  call.mockResolvedValue('result')
  await save.saveEntry('e1', withHandle)
  expect(call).toHaveBeenCalledWith('entry_save', { entryId: 'e1', changes: withHandle })
})

describe('save stamp', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 17, 14, 32))
    resetSaveStamp()
  })

  afterEach(() => vi.useRealTimers())

  it('stamps the time when a save succeeds', async () => {
    call.mockResolvedValue('result')
    await save.saveSlots('t1', slots)
    expect(lastSavedAt.value).toBe(new Date(2026, 9, 17, 14, 32).getTime())
  })

  it('keeps the time when a save fails', async () => {
    call.mockRejectedValueOnce(new Error('locked'))
    const failed = save.saveEntry('e1', changes)
    await expect(failed).rejects.toThrow('locked')
    expect(lastSavedAt.value).toBeNull()
  })
})

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
const rustCommands = [...read('src-tauri/src/commands/save.rs').matchAll(/#\[tauri::command(?:\([^)]*\))?\]\s*pub fn (\w+)/g)].map((m) => m[1])
const saveSource = read('src/api/save.ts')
const wrapperCommands = [...saveSource.matchAll(/call<[^>]*>\('(\w+)'/g)].map((m) => m[1])

it('finds the Rust commands', () => {
  expect(rustCommands).toHaveLength(2)
})

it.each(rustCommands)('wraps Rust command %s', (name) => {
  expect(saveSource).toContain(`'${name}'`)
})

it('wraps only Rust commands', () => {
  expect([...wrapperCommands].sort()).toEqual([...rustCommands].sort())
})

it.each(wrapperCommands)('registers %s in the Tauri handler list', (name) => {
  expect(read('src-tauri/src/lib.rs')).toMatch(new RegExp(`commands::save::${name}\\b`))
})
