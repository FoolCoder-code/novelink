import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ManuscriptNode } from '@/api/manuscript'
import { useTreeMenu, type TreeMenuItemId, type TreeMenuRow } from './useTreeMenu'

function node(id: string, kind: ManuscriptNode['kind'], parentId: string | null): ManuscriptNode {
  return { id, parentId, kind, title: id, bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 }
}

const volume = node('v1', 'volume', null)
const chapter = node('c1', 'chapter', 'v1')
const rootChapter = node('c2', 'chapter', null)
const scene = node('s1', 'scene', 'c1')

function ids(rows: TreeMenuRow[]): string[] {
  return rows.map((row) => ('separator' in row ? `|${row.id}` : row.id))
}

function itemIds(rows: TreeMenuRow[]): TreeMenuItemId[] {
  return rows.filter((row): row is Extract<TreeMenuRow, { label: string }> => 'label' in row).map((row) => row.id)
}

let api: ReturnType<typeof useTreeMenu>

beforeEach(() => {
  setActivePinia(createPinia())
  api = useTreeMenu()
})

describe('useTreeMenu creation items', () => {
  it('offers volume and chapter with nothing focused, and no scene', () => {
    expect(itemIds(api.creationRows(null))).toEqual(['newVolume', 'newChapter'])
  })

  it('offers volume and chapter under a focused volume and no scene', () => {
    expect(itemIds(api.creationRows(volume))).toEqual(['newVolume', 'newChapter'])
  })

  it('offers every kind under a focused chapter', () => {
    expect(itemIds(api.creationRows(rootChapter))).toEqual(['newVolume', 'newChapter', 'newScene'])
  })

  it('offers every kind under a focused scene', () => {
    expect(itemIds(api.creationRows(scene))).toEqual(['newVolume', 'newChapter', 'newScene'])
  })

  it('creates a volume at the root', () => {
    expect(api.creationTarget('newVolume', scene)).toEqual({ parentId: null, kind: 'volume' })
  })

  it('creates a chapter under a focused volume and at the root otherwise', () => {
    expect(api.creationTarget('newChapter', volume)).toEqual({ parentId: 'v1', kind: 'chapter' })
    expect(api.creationTarget('newChapter', scene)).toEqual({ parentId: null, kind: 'chapter' })
    expect(api.creationTarget('newChapter', null)).toEqual({ parentId: null, kind: 'chapter' })
  })

  it('creates a scene under a focused chapter or the chapter of a focused scene', () => {
    expect(api.creationTarget('newScene', chapter)).toEqual({ parentId: 'c1', kind: 'scene' })
    expect(api.creationTarget('newScene', scene)).toEqual({ parentId: 'c1', kind: 'scene' })
  })

  it('creates nothing for a scene without a chapter in context', () => {
    expect(api.creationTarget('newScene', volume)).toBeNull()
    expect(api.creationTarget('newScene', null)).toBeNull()
  })

  it('creates nothing for node actions', () => {
    expect(api.creationTarget('rename', chapter)).toBeNull()
    expect(api.creationTarget('delete', chapter)).toBeNull()
  })
})

describe('useTreeMenu node items', () => {
  const both = { canMoveUp: true, canMoveDown: true }

  it('lists new child, rename, both moves and delete for a volume with divider before each non-empty group', () => {
    const rows = api.nodeRows(volume, both)
    expect(ids(rows)).toEqual([
      'newChild',
      '|separator:rename',
      'rename',
      '|separator:order',
      'moveUp',
      'moveDown',
      '|separator:danger',
      'delete',
    ])
  })

  it('offers new scene as the child of a chapter', () => {
    const rows = api.nodeRows(chapter, both)
    expect(itemIds(rows)).toEqual(['newChild', 'rename', 'moveUp', 'moveDown', 'delete'])
    expect(api.creationTarget('newChild', chapter)).toEqual({ parentId: 'c1', kind: 'scene' })
  })

  it('omits the create group for a scene and the divider before it', () => {
    const rows = api.nodeRows(scene, { canMoveUp: false, canMoveDown: true })
    expect(ids(rows)).toEqual(['rename', '|separator:order', 'moveDown', '|separator:danger', 'delete'])
  })

  it('hides move up on the first sibling and move down on the last', () => {
    expect(itemIds(api.nodeRows(scene, { canMoveUp: false, canMoveDown: false }))).toEqual(['rename', 'delete'])
  })

  it('keeps delete last and marks only delete as dangerous', () => {
    const rows = api.nodeRows(chapter, both)
    const last = rows[rows.length - 1]!
    expect(last).toMatchObject({ id: 'delete', danger: true })
    expect(rows.filter((row) => 'label' in row && row.danger)).toHaveLength(1)
  })

  it('creates a child only for a volume or a chapter', () => {
    expect(api.creationTarget('newChild', volume)).toEqual({ parentId: 'v1', kind: 'chapter' })
    expect(api.creationTarget('newChild', scene)).toBeNull()
  })
})
