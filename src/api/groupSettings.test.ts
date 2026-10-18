import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  GROUP_SCOPES,
  GROUP_SETTINGS_EMPTY,
  GROUP_SETTINGS_LIMITS,
  getGroupSettings,
  groupSettingsErrors,
  setGroupSettings,
} from './groupSettings'
import { call } from './ipc'
import { lastSavedAt, resetSaveStamp } from '@/stores/saveStamp'

vi.mock('./ipc', () => ({ call: vi.fn() }))

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

const fields = { name: '灰港宇宙', description: '', defaultEntryScope: 'project', defaultEventScope: 'group' } as const

beforeEach(() => {
  vi.mocked(call).mockReset()
  resetSaveStamp()
})

describe('group settings wrappers', () => {
  it('reads the settings without a payload', async () => {
    vi.mocked(call).mockResolvedValueOnce(GROUP_SETTINGS_EMPTY)
    await expect(getGroupSettings()).resolves.toBe(GROUP_SETTINGS_EMPTY)
    expect(call).toHaveBeenLastCalledWith('group_settings_get')
  })

  it('sends the patch under the patch key and stamps the save', async () => {
    vi.mocked(call).mockResolvedValue(GROUP_SETTINGS_EMPTY)
    const patch = { name: 'Saga', defaultEventScope: 'group' as const }
    await setGroupSettings(patch)
    expect(call).toHaveBeenLastCalledWith('group_settings_set', { patch })
    expect(lastSavedAt.value).not.toBeNull()
  })

  it('does not stamp a save that the backend refused', async () => {
    vi.mocked(call).mockRejectedValueOnce({ code: 'invalid', message: 'invalid: name' })
    await expect(setGroupSettings({ name: '' })).rejects.toEqual({ code: 'invalid', message: 'invalid: name' })
    expect(lastSavedAt.value).toBeNull()
  })
})

describe('group settings validation', () => {
  it('accepts a valid name and an empty description', () => {
    expect(groupSettingsErrors(fields).size).toBe(0)
  })

  it('refuses a blank or overlong name', () => {
    expect(groupSettingsErrors({ ...fields, name: '   ' }).has('name')).toBe(true)
    expect(groupSettingsErrors({ ...fields, name: 'a'.repeat(GROUP_SETTINGS_LIMITS.name + 1) }).has('name')).toBe(true)
    expect(groupSettingsErrors({ ...fields, name: 'a'.repeat(GROUP_SETTINGS_LIMITS.name) }).has('name')).toBe(false)
  })

  it('counts description length in code points', () => {
    const limit = GROUP_SETTINGS_LIMITS.description
    expect(groupSettingsErrors({ ...fields, description: '字'.repeat(limit) }).has('description')).toBe(false)
    expect(groupSettingsErrors({ ...fields, description: '字'.repeat(limit + 1) }).has('description')).toBe(true)
  })
})

describe('group settings contract', () => {
  it('lists the Rust commands the wrappers call', () => {
    const lib = read('src-tauri/src/lib.rs')
    expect(lib).toContain('commands::group_settings::group_settings_get,')
    expect(lib).toContain('commands::group_settings::group_settings_set,')
  })

  it('matches the name and description limits in group_settings.rs', () => {
    const rust = read('src-tauri/src/db/group_settings.rs')
    const constant = (name: string) => Number(rust.match(new RegExp(`const ${name}: usize = (\\d+);`))![1])
    expect(GROUP_SETTINGS_LIMITS.name).toBe(constant('MAX_NAME'))
    expect(GROUP_SETTINGS_LIMITS.description).toBe(constant('MAX_DESCRIPTION'))
  })

  it('matches the scope list in group_settings.rs', () => {
    const rust = read('src-tauri/src/db/group_settings.rs')
    const scopes = rust.match(/const SCOPES: \[&str; \d\] = \[([^\]]*)\];/)![1]!
    expect([...scopes.matchAll(/"([a-z]+)"/g)].map((match) => match[1])).toEqual([...GROUP_SCOPES])
  })

  it('keeps the empty value in step with the Rust fields', () => {
    const rust = read('src-tauri/src/db/group_settings.rs')
    const struct = rust.match(/pub struct GroupSettings \{([\s\S]*?)\n\}/)![1]!
    const fieldNames = [...struct.matchAll(/pub (\w+):/g)].map((match) => match[1]!)
    const camel = (name: string) => name.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())
    expect(Object.keys(GROUP_SETTINGS_EMPTY).sort()).toEqual(fieldNames.map(camel).sort())
  })
})
