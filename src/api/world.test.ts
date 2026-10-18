import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useToastStore } from '@/stores/toast'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('./ipc', () => ({ call }))
vi.mock('@/log', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

import * as world from './world'

beforeEach(() => call.mockReset())

// [wrapper, invocation, exact arguments passed to call]
const cases: [string, () => Promise<unknown>, unknown[]][] = [
  ['listTypes', () => world.listTypes(), ['types_list']],
  ['getTypeHealth', () => world.getTypeHealth(), ['type_health']],
  ['createType', () => world.createType('Character', '#fff', 'circle'), ['type_create', { name: 'Character', color: '#fff', shape: 'circle' }]],
  ['updateType', () => world.updateType('t1', 'Name', '#000', 'diamond'), ['type_update', { id: 't1', name: 'Name', color: '#000', shape: 'diamond' }]],
  ['deleteType', () => world.deleteType('t1'), ['type_delete', { id: 't1' }]],
  ['reorderTypes', () => world.reorderTypes(['a', 'b']), ['types_reorder', { ids: ['a', 'b'] }]],
  ['seedBuiltinTypes', () => world.seedBuiltinTypes(), ['types_seed_builtin']],
  ['listSlots', () => world.listSlots('t1'), ['slots_list', { typeId: 't1' }]],
  ['createSlot', () => world.createSlot('t1', 'Age', 'NUMBER', true, false, null), ['slot_create', { typeId: 't1', name: 'Age', kind: 'NUMBER', required: true, showInList: false, optionsJson: null }]],
  ['updateSlot', () => world.updateSlot('s1', 'Age', false, true, '["a"]'), ['slot_update', { id: 's1', name: 'Age', required: false, showInList: true, optionsJson: '["a"]' }]],
  ['deleteSlot', () => world.deleteSlot('s1'), ['slot_delete', { id: 's1' }]],
  ['reorderSlots', () => world.reorderSlots('t1', ['s1', 's2']), ['slots_reorder', { typeId: 't1', ids: ['s1', 's2'] }]],
  ['createProjectSlot', () => world.createProjectSlot('t1', 'Age', 'NUMBER', true, false, null), ['project_slot_create', { groupTypeId: 't1', name: 'Age', kind: 'NUMBER', required: true, showInList: false, optionsJson: null }]],
  ['updateProjectSlot', () => world.updateProjectSlot('s1', 'Age', false, true, null), ['project_slot_update', { id: 's1', name: 'Age', required: false, showInList: true, optionsJson: null }]],
  ['deleteProjectSlot', () => world.deleteProjectSlot('s1'), ['project_slot_delete', { id: 's1' }]],
  ['reorderProjectSlots', () => world.reorderProjectSlots('t1', ['s1', 's2']), ['project_slots_reorder', { groupTypeId: 't1', ids: ['s1', 's2'] }]],
  ['setProjectSlotOverride', () => world.setProjectSlotOverride('s1', 'Age', true, true, null), ['project_slot_override_set', { groupSlotId: 's1', name: 'Age', required: true, showInList: true, optionsJson: null }]],
  ['clearProjectSlotOverride', () => world.clearProjectSlotOverride('s1'), ['project_slot_override_clear', { groupSlotId: 's1' }]],
  ['listEntries (all)', () => world.listEntries(null), ['entries_list', { typeId: null }]],
  ['listEntries (by type)', () => world.listEntries('t1'), ['entries_list', { typeId: 't1' }]],
  ['getEntry', () => world.getEntry('e1'), ['entry_get', { id: 'e1' }]],
  ['deleteEntry', () => world.deleteEntry('e1'), ['entry_delete', { id: 'e1' }]],
  ['previewEntryMove', () => world.previewEntryMove('e1'), ['entry_move_preview', { id: 'e1' }]],
  ['moveEntryToGroup', () => world.moveEntryToGroup('e1'), ['entry_move_to_group', { id: 'e1' }]],
  ['moveEntryToProject', () => world.moveEntryToProject('e1', true), ['entry_move_to_project', { id: 'e1', confirm: true }]],
  ['listEntryValues', () => world.listEntryValues('e1'), ['entry_values', { entryId: 'e1' }]],
  ['setEntryValue', () => world.setEntryValue('e1', 's1', '"x"'), ['entry_value_set', { entryId: 'e1', slotId: 's1', valueJson: '"x"' }]],
  ['clearEntryValue', () => world.clearEntryValue('e1', 's1'), ['entry_value_clear', { entryId: 'e1', slotId: 's1' }]],
  ['listEntryOverrides', () => world.listEntryOverrides('e1'), ['entry_overrides', { entryId: 'e1' }]],
  ['listEntryAliases', () => world.listEntryAliases('e1'), ['entry_aliases', { entryId: 'e1' }]],
  ['setEntryHandle', () => world.setEntryHandle('e1', 'Test'), ['entry_handle_set', { entryId: 'e1', handle: 'Test' }]],
  ['setEntryName', () => world.setEntryName('e1', 'Ann'), ['entry_name_set', { entryId: 'e1', name: 'Ann' }]],
  ['setEntryHandleSync', () => world.setEntryHandleSync('e1', true), ['entry_handle_sync_set', { entryId: 'e1', sync: true }]],
  ['setEntryNameOverride', () => world.setEntryNameOverride('e1', 'Ann'), ['entry_name_override_set', { entryId: 'e1', name: 'Ann' }]],
  ['clearEntryNameOverride', () => world.clearEntryNameOverride('e1'), ['entry_name_override_clear', { entryId: 'e1' }]],
]

it.each(cases)('%s calls the matching command with exact arguments', async (_name, run, expected) => {
  call.mockResolvedValue('result')
  await expect(run()).resolves.toBe('result')
  expect(call).toHaveBeenCalledTimes(1)
  expect(call).toHaveBeenCalledWith(...expected)
})

describe('createEntry', () => {
  const entry = { id: 'e1', handleSync: false }

  function answerWith(setting: string | null) {
    call.mockImplementation(async (command?: string) => {
      if (command === 'setting_get') return setting
      if (command === 'entry_create') return entry
      if (command === 'entry_handle_sync_set') return { entry: { ...entry, handleSync: true }, warning: null }
      return undefined
    })
  }

  it.each([
    ['absent', null],
    ['false', 'false'],
    ['unreadable', '{not json'],
  ])('creates unsynced when the default is %s, as before', async (_name, setting) => {
    answerWith(setting)
    await expect(world.createEntry('t1', 'Ann')).resolves.toEqual(entry)
    expect(call.mock.calls.map(([command]) => command)).toEqual(['setting_get', 'entry_create'])
    expect(call).toHaveBeenLastCalledWith('entry_create', { typeId: 't1', primaryAlias: 'Ann' })
  })

  it('turns handle sync on right after creating when the default is true', async () => {
    answerWith('true')
    const created = await world.createEntry('t1', 'Ann')
    expect(call.mock.calls.map(([command]) => command)).toEqual(['setting_get', 'entry_create', 'entry_handle_sync_set'])
    expect(call).toHaveBeenLastCalledWith('entry_handle_sync_set', { entryId: 'e1', sync: true })
    expect(created.handleSync).toBe(true)
  })

  describe('when handle sync fails after the entry exists', () => {
    beforeEach(() => {
      setActivePinia(createPinia())
      localStorage.setItem('novelink.secondaryLanguage', 'en')
      call.mockImplementation(async (command?: string) => {
        if (command === 'setting_get') return 'true'
        if (command === 'entry_create') return entry
        if (command === 'entry_handle_sync_set') throw new Error('sync down')
        return undefined
      })
    })

    it('still returns the created entry, unsynced', async () => {
      await expect(world.createEntry('t1', 'Ann')).resolves.toEqual(entry)
    })

    it('pushes exactly one bilingual error message to the status bar', async () => {
      await world.createEntry('t1', 'Ann')
      const toast = useToastStore()
      expect(toast.current?.kind).toBe('error')
      expect(toast.current?.text).toBe('已建立條目，但無法開啟代號同步 Entry created, but handle sync could not be enabled')
      expect(toast.current?.id).toBe(1)
    })
  })
})

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
const typesEntriesDir = 'src-tauri/src/commands/types_entries'
const rustSources = [read('src-tauri/src/commands/entry_move.rs'), ...readdirSync(join(process.cwd(), typesEntriesDir)).map((file) => read(`${typesEntriesDir}/${file}`))]
const rustCommands = rustSources.flatMap((src) =>
  [...src.matchAll(/#\[tauri::command(?:\([^)]*\))?\]\s*pub fn (\w+)/g)].map((m) => m[1]),
)
const worldSource = read('src/api/world.ts')
const wrapperCommands = [...worldSource.matchAll(/call<[^>]*>\('(\w+)'/g)].map((m) => m[1])

it('finds the Rust commands', () => {
  expect(rustCommands).toHaveLength(35)
})

it.each(rustCommands)('wraps Rust command %s', (name) => {
  expect(worldSource).toContain(`'${name}'`)
})

it('wraps only Rust commands', () => {
  expect([...wrapperCommands].sort()).toEqual([...rustCommands].sort())
})

it.each(wrapperCommands)('registers %s in the Tauri handler list', (name) => {
  expect(read('src-tauri/src/lib.rs')).toMatch(new RegExp(`commands::(types_entries|entry_move)::${name}\\b`))
})
