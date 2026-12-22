import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('./ipc', () => ({ call }))

import { lastSavedAt, resetSaveStamp } from '@/stores/saveStamp'
import {
  createManuscriptNode,
  deleteManuscriptNode,
  getManuscriptBookWordCount,
  getManuscriptChildren,
  getManuscriptTree,
  getManuscriptWordCount,
  getEntriesFirstAppearance,
  getEntryFirstAppearance,
  getManuscriptWordCounts,
  getManuscriptLastEdits,
  getSceneAppearances,
  getScenesMentioning,
  moveManuscriptNode,
  renameManuscriptNode,
  replaceMentions,
  setManuscriptBody,
} from './manuscript'

beforeEach(() => call.mockReset())

const cases: [string, () => Promise<unknown>, unknown[]][] = [
  ['getManuscriptTree', () => getManuscriptTree(), ['manuscript_tree']],
  [
    'getManuscriptChildren',
    () => getManuscriptChildren(null),
    ['manuscript_children', { parentId: null }],
  ],
  [
    'createManuscriptNode',
    () => createManuscriptNode(null, 'volume', 'T'),
    ['manuscript_node_create', { parentId: null, kind: 'volume', title: 'T' }],
  ],
  [
    'renameManuscriptNode',
    () => renameManuscriptNode('a', 'T'),
    ['manuscript_node_rename', { id: 'a', title: 'T' }],
  ],
  [
    'deleteManuscriptNode',
    () => deleteManuscriptNode('a'),
    ['manuscript_node_delete', { id: 'a' }],
  ],
  [
    'moveManuscriptNode',
    () => moveManuscriptNode('a', null, 0),
    ['manuscript_node_move', { id: 'a', newParent: null, index: 0 }],
  ],
  [
    'setManuscriptBody',
    () => setManuscriptBody('s', null, 0, 0),
    ['manuscript_set_body', { sceneId: 's', bodyJson: null, wordCount: 0, wordCountAll: 0 }],
  ],
  [
    'getManuscriptWordCount',
    () => getManuscriptWordCount('s'),
    ['manuscript_word_count', { id: 's' }],
  ],
  ['getManuscriptBookWordCount', () => getManuscriptBookWordCount(), ['manuscript_book_word_count']],
  ['getManuscriptWordCounts', () => getManuscriptWordCounts(), ['manuscript_word_counts']],
  ['getManuscriptLastEdits', () => getManuscriptLastEdits(), ['manuscript_last_edits']],
  [
    'replaceMentions',
    () => replaceMentions('s', [{ entryId: 'e', aliasId: null, position: 3 }]),
    ['mentions_replace', { sceneId: 's', mentions: [{ entryId: 'e', aliasId: null, position: 3 }] }],
  ],
  [
    'getSceneAppearances',
    () => getSceneAppearances('s'),
    ['scene_appearances', { sceneId: 's' }],
  ],
  ['getScenesMentioning', () => getScenesMentioning('e'), ['scenes_mentioning', { entryId: 'e' }]],
  [
    'getEntryFirstAppearance',
    () => getEntryFirstAppearance('e'),
    ['entry_first_appearance', { entryId: 'e' }],
  ],
  ['getEntriesFirstAppearance', () => getEntriesFirstAppearance(), ['entries_first_appearance']],
]

it.each(cases)('%s calls the matching command with exact arguments', async (_name, fn, expected) => {
  call.mockResolvedValue(undefined)
  await fn()
  expect(call).toHaveBeenCalledTimes(1)
  expect(call).toHaveBeenCalledWith(...expected)
})

it('returns the value from call unchanged', async () => {
  const counts = { s1: { words: 120, all: 131 } }
  call.mockResolvedValue(counts)
  await expect(getManuscriptWordCounts()).resolves.toBe(counts)
})

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

it('wraps every Rust tauri command in manuscript.rs', () => {
  const source = read('src-tauri/src/commands/manuscript.rs')
  const wrappers = read('src/api/manuscript.ts')
  const names = [...source.matchAll(/#\[tauri::command(?:\([^)]*\))?\]\s*pub fn (\w+)/g)].map((m) => m[1])
  expect(names.length).toBeGreaterThan(0)
  for (const name of names) expect(wrappers).toContain(`'${name}'`)
})

it('registers every command the wrappers call in lib.rs', () => {
  const wrappers = read('src/api/manuscript.ts')
  const lib = read('src-tauri/src/lib.rs')
  const names = [...wrappers.matchAll(/\bcall(?:<.*?>)?\(\s*'(\w+)'/g)].map((m) => m[1])
  expect(names.length).toBeGreaterThan(0)
  for (const name of names) expect(lib).toContain(`commands::manuscript::${name}`)
})

it('stamps the save time when a scene body autosaves', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 9, 17, 14, 32))
  resetSaveStamp()
  call.mockResolvedValue(undefined)
  await setManuscriptBody('s1', '{}', 120, 131)
  expect(lastSavedAt.value).toBe(new Date(2026, 9, 17, 14, 32).getTime())
  vi.useRealTimers()
  resetSaveStamp()
})
