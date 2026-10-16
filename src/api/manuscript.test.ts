import { beforeEach, expect, it, vi } from 'vitest'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('./ipc', () => ({ call }))

import {
  createManuscriptNode,
  deleteManuscriptNode,
  getManuscriptBookWordCount,
  getManuscriptChildren,
  getManuscriptTree,
  getManuscriptWordCount,
  getManuscriptWordCounts,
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
    () => setManuscriptBody('s', null, 0),
    ['manuscript_set_body', { sceneId: 's', bodyJson: null, wordCount: 0 }],
  ],
  [
    'getManuscriptWordCount',
    () => getManuscriptWordCount('s'),
    ['manuscript_word_count', { id: 's' }],
  ],
  ['getManuscriptBookWordCount', () => getManuscriptBookWordCount(), ['manuscript_book_word_count']],
  ['getManuscriptWordCounts', () => getManuscriptWordCounts(), ['manuscript_word_counts']],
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
]

it.each(cases)('%s calls the matching command with exact arguments', async (_name, fn, expected) => {
  call.mockResolvedValue(undefined)
  await fn()
  expect(call).toHaveBeenCalledTimes(1)
  expect(call).toHaveBeenCalledWith(...expected)
})

it('returns the value from call unchanged', async () => {
  const counts = { s1: 120 }
  call.mockResolvedValue(counts)
  await expect(getManuscriptWordCounts()).resolves.toBe(counts)
})
