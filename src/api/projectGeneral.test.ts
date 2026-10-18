import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BACKUP_INTERVALS,
  PROJECT_GENERAL_EMPTY,
  PROJECT_GENERAL_LIMITS,
  getProjectGeneral,
  projectGeneralErrors,
  setProjectGeneral,
  type ProjectGeneral,
} from './projectGeneral'
import { call } from './ipc'
import { lastSavedAt, resetSaveStamp } from '@/stores/saveStamp'

vi.mock('./ipc', () => ({ call: vi.fn() }))

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

const general = (overrides: Partial<ProjectGeneral> = {}): ProjectGeneral => ({ ...PROJECT_GENERAL_EMPTY, name: '灰港之夜', ...overrides })

beforeEach(() => {
  vi.mocked(call).mockReset()
  resetSaveStamp()
})

describe('project general wrappers', () => {
  it('reads the settings without a payload', async () => {
    vi.mocked(call).mockResolvedValueOnce(PROJECT_GENERAL_EMPTY)
    await expect(getProjectGeneral()).resolves.toBe(PROJECT_GENERAL_EMPTY)
    expect(call).toHaveBeenLastCalledWith('project_general_get')
  })

  it('sends the patch and stamps the save', async () => {
    vi.mocked(call).mockResolvedValue(PROJECT_GENERAL_EMPTY)
    const patch = { name: '灰港之夜', backupIntervalMinutes: 15 }
    await setProjectGeneral(patch)
    expect(call).toHaveBeenLastCalledWith('project_general_set', { patch })
    expect(lastSavedAt.value).not.toBeNull()
  })
})

describe('project general validation', () => {
  it('accepts a named project with empty notes', () => {
    expect(projectGeneralErrors(general()).size).toBe(0)
  })

  it('requires a name after trimming', () => {
    expect(projectGeneralErrors(general({ name: '   ' })).has('name')).toBe(true)
  })

  it('counts the name limit in code points and accepts it exactly', () => {
    expect(projectGeneralErrors(general({ name: '字'.repeat(PROJECT_GENERAL_LIMITS.name) })).has('name')).toBe(false)
    expect(projectGeneralErrors(general({ name: '字'.repeat(PROJECT_GENERAL_LIMITS.name + 1) })).has('name')).toBe(true)
  })

  it('counts the notes limit and refuses one more', () => {
    expect(projectGeneralErrors(general({ notes: '字'.repeat(PROJECT_GENERAL_LIMITS.notes) })).has('notes')).toBe(false)
    expect(projectGeneralErrors(general({ notes: '字'.repeat(PROJECT_GENERAL_LIMITS.notes + 1) })).has('notes')).toBe(true)
  })

  it('accepts only the four backup intervals', () => {
    for (const minutes of BACKUP_INTERVALS) {
      expect(projectGeneralErrors(general({ backupIntervalMinutes: minutes })).has('backupIntervalMinutes')).toBe(false)
    }
    expect(projectGeneralErrors(general({ backupIntervalMinutes: 45 })).has('backupIntervalMinutes')).toBe(true)
  })
})

describe('project general contract', () => {
  it('lists the Rust commands the wrappers call', () => {
    const lib = read('src-tauri/src/lib.rs')
    expect(lib).toContain('commands::project_general::project_general_get,')
    expect(lib).toContain('commands::project_general::project_general_set,')
  })

  it('matches the limits and intervals in project_general.rs', () => {
    const rust = read('src-tauri/src/db/project_general.rs')
    const constant = (name: string) => Number(rust.match(new RegExp(`const ${name}: usize = (\\d+);`))![1])
    expect(PROJECT_GENERAL_LIMITS.name).toBe(constant('MAX_NAME'))
    expect(PROJECT_GENERAL_LIMITS.notes).toBe(constant('MAX_NOTES'))
    const intervals = rust.match(/const INTERVALS: \[u32; 4\] = \[([\d, ]+)\];/)![1]!
    expect([...BACKUP_INTERVALS]).toEqual(intervals.split(',').map((item) => Number(item.trim())))
    const fallback = Number(rust.match(/const DEFAULT_INTERVAL: u32 = (\d+);/)![1])
    expect(PROJECT_GENERAL_EMPTY.backupIntervalMinutes).toBe(fallback)
  })
})
