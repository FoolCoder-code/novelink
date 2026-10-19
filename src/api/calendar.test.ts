import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createRuleset,
  deleteRuleset,
  listRulesets,
  reorderRulesets,
  updateRuleset,
  validateDatetime,
  type RulesetInput,
} from './calendar'
import { call } from './ipc'

vi.mock('./ipc', () => ({ call: vi.fn() }))

const input: RulesetInput = { offsetHours: 0,
  name: 'Fantasy',
  hoursPerDay: 20,
  minutesPerHour: 50,
  months: [{ name: 'M1', days: 30 }],
}

beforeEach(() => {
  vi.mocked(call).mockReset()
})

describe('calendar wrappers', () => {
  it('lists rulesets with their origin', async () => {
    const rows = [{ id: 'gregorian', origin: 'builtin' }]
    vi.mocked(call).mockResolvedValue(rows)
    await expect(listRulesets()).resolves.toBe(rows)
    expect(call).toHaveBeenCalledWith('calendar_rulesets_list')
  })

  it('sends the input object for create and update', async () => {
    vi.mocked(call).mockResolvedValue({ id: 'r1' })
    await createRuleset(input)
    expect(call).toHaveBeenLastCalledWith('calendar_ruleset_create', { input })
    await updateRuleset('r1', input)
    expect(call).toHaveBeenLastCalledWith('calendar_ruleset_update', { id: 'r1', input })
  })

  it('sends ids for delete and reorder', async () => {
    vi.mocked(call).mockResolvedValue(undefined)
    await deleteRuleset('r1')
    expect(call).toHaveBeenLastCalledWith('calendar_ruleset_delete', { id: 'r1' })
    await reorderRulesets(['r2', 'r1'])
    expect(call).toHaveBeenLastCalledWith('calendar_rulesets_reorder', { ids: ['r2', 'r1'] })
  })

  it('sends the ruleset id and parts for validation', async () => {
    vi.mocked(call).mockResolvedValue([])
    await expect(validateDatetime('gregorian', { month: 2, day: 29 })).resolves.toEqual([])
    expect(call).toHaveBeenCalledWith('calendar_validate', { rulesetId: 'gregorian', parts: { month: 2, day: 29 } })
  })
})

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

it('wraps every calendar command in lib.rs and registers each one', () => {
  const wrappers = read('src/api/calendar.ts')
  const commands = read('src-tauri/src/commands/calendar.rs')
  const lib = read('src-tauri/src/lib.rs')
  const rust = [...commands.matchAll(/#\[tauri::command\(async\)\]\s*pub fn (\w+)/g)].map((m) => m[1])
  const used = [...wrappers.matchAll(/\bcall(?:<.*?>)?\(\s*'(\w+)'/g)].map((m) => m[1])
  expect(rust.length).toBe(6)
  expect(used.sort()).toEqual([...rust].sort())
  for (const name of rust) {
    expect(lib).toContain(`commands::calendar::${name}`)
  }
})
