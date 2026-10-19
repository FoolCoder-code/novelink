import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('./ipc', () => ({ call }))

import {
  archiveRegistryProject,
  checkFolder,
  deleteRegistryGroup,
  deleteSetting,
  forgetRegistryGroup,
  forgetRegistryProject,
  getSetting,
  listRegistryGroups,
  listRegistryProjects,
  listSettings,
  scanFolder,
  setSetting,
  type ScanReport,
} from './registry'

beforeEach(() => call.mockReset())

it.each([
  ['lists projects', () => listRegistryProjects(), 'registry_projects', undefined],
  ['lists groups', () => listRegistryGroups(), 'registry_groups', undefined],
  [
    'archives a project',
    () => archiveRegistryProject('p1', true),
    'registry_archive',
    { id: 'p1', archived: true },
  ],
  [
    'unarchives a project',
    () => archiveRegistryProject('p1', false),
    'registry_archive',
    { id: 'p1', archived: false },
  ],
  ['forgets a project', () => forgetRegistryProject('p1'), 'registry_forget_project', { id: 'p1' }],
  ['forgets a group', () => forgetRegistryGroup('g1'), 'registry_forget_group', { id: 'g1' }],
  ['deletes a group', () => deleteRegistryGroup('g1'), 'registry_delete_group', { id: 'g1' }],
  ['lists settings', () => listSettings(), 'settings_list', undefined],
  ['gets a setting', () => getSetting('theme'), 'setting_get', { key: 'theme' }],
  [
    'sets a setting',
    () => setSetting('theme', '"dark"'),
    'setting_set',
    { key: 'theme', valueJson: '"dark"' },
  ],
  ['deletes a setting', () => deleteSetting('theme'), 'setting_delete', { key: 'theme' }],
  ['checks a folder', () => checkFolder('/p'), 'registry_check_folder', { folder: '/p' }],
  ['scans a folder', () => scanFolder('/p'), 'registry_scan_folder', { folder: '/p' }],
])('%s', async (_name, run, command, args) => {
  await run()
  if (args === undefined) expect(call).toHaveBeenCalledWith(command)
  else expect(call).toHaveBeenCalledWith(command, args)
})

it('returns the result of the call', async () => {
  const project = {
    id: 'p1',
    path: '/p',
    name: 'P',
    groupId: null,
    archived: false,
    lastOpened: 1,
    wordCount: null,
    entryCount: null,
    missing: false,
  }
  call.mockResolvedValue([project])
  await expect(listRegistryProjects()).resolves.toEqual([project])
})

it('returns a ScanReport with the camelCase fields from Rust', async () => {
  const report: ScanReport = {
    projects: [{ id: 'p1', name: 'P', path: '/g/p', isNew: true }],
    groups: [],
    skipped: 2,
    errors: 0,
    truncated: false,
  }
  call.mockResolvedValue(report)
  await expect(scanFolder('/g')).resolves.toEqual(report)
})

const readSource = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
const registryTs = readSource('src/api/registry.ts')

it('wraps every #[tauri::command] in commands/registry', () => {
  const dir = join(process.cwd(), 'src-tauri/src/commands/registry')
  const rust = readdirSync(dir).map((file) => readFileSync(join(dir, file), 'utf8')).join('\n')
  const names = [...rust.matchAll(/#\[tauri::command(?:\([^)]*\))?\][\s\S]*?fn (\w+)/g)].map((m) => m[1])
  expect(names).toHaveLength(12)
  for (const name of names) expect(registryTs).toContain(`'${name}'`)
})

it('registers every command the wrappers call in lib.rs', async () => {
  call.mockResolvedValue(undefined)
  await listRegistryProjects()
  await listRegistryGroups()
  await archiveRegistryProject('', false)
  await forgetRegistryProject('')
  await forgetRegistryGroup('')
  await deleteRegistryGroup('')
  await listSettings()
  await getSetting('')
  await setSetting('', '')
  await deleteSetting('')
  await checkFolder('')
  await scanFolder('')
  const lib = readSource('src-tauri/src/lib.rs')
  const used = call.mock.calls.map((c) => c[0] as string)
  expect(used).toHaveLength(12)
  for (const name of used) expect(lib).toContain(`commands::registry::${name}`)
})
