import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { ManuscriptNode } from '@/api/manuscript'
import type { MenuId, MenuItem, MenuRow } from '@/composables/menuModel'
import { useTreeMenu } from './useTreeMenu'

function node(id: string, kind: ManuscriptNode['kind'], parentId: string | null): ManuscriptNode {
  return { id, parentId, kind, title: id, bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 }
}

const volume = node('v1', 'volume', null)
const chapter = node('c1', 'chapter', 'v1')
const rootChapter = node('c2', 'chapter', null)
const scene = node('s1', 'scene', 'c1')

// Rows as a compact string: a menu id, or '|' for a divider.
function shape(rows: MenuRow[]): string[] {
  return rows.map((row) => ('separator' in row ? '|' : row.id))
}

function itemOf(rows: MenuRow[], id: MenuItem['id']): MenuItem {
  const found = rows.find((row): row is MenuItem => !('separator' in row) && row.id === id)
  if (!found) throw new Error(`no ${id} item`)
  return found
}

const NODE = ['newChild', '|', 'copyHandle', 'switchView', '|', 'rename', 'moveUp', 'moveDown', 'move', '|', 'delete']

let api: ReturnType<typeof useTreeMenu>
let act: Mock<(id: MenuId) => void>

beforeEach(() => {
  setActivePinia(createPinia())
  api = useTreeMenu()
  act = vi.fn<(id: MenuId) => void>()
})

describe('useTreeMenu creation items', () => {
  it('offers volume and chapter with nothing focused, and disables scene', () => {
    const rows = api.creationRows(null, act)
    expect(shape(rows)).toEqual(['newVolume', 'newChapter', 'newScene'])
    expect(itemOf(rows, 'newVolume').disabledReason).toBeUndefined()
    expect(itemOf(rows, 'newChapter').disabledReason).toBeUndefined()
    expect(itemOf(rows, 'newScene').disabledReason).toBe('請先選擇一章或一個場景 Select a chapter or scene first')
  })

  it('enables scene under a focused chapter or the chapter of a focused scene', () => {
    expect(itemOf(api.creationRows(rootChapter, act), 'newScene').disabledReason).toBeUndefined()
    expect(itemOf(api.creationRows(scene, act), 'newScene').disabledReason).toBeUndefined()
  })

  it('keeps scene in place but disabled under a focused volume', () => {
    expect(itemOf(api.creationRows(volume, act), 'newScene').disabledReason).toBeTruthy()
  })

  it('runs an enabled creation item through the caller and not a disabled one', () => {
    itemOf(api.creationRows(volume, act), 'newVolume').run()
    itemOf(api.creationRows(volume, act), 'newScene').run()
    expect(act).toHaveBeenCalledTimes(1)
    expect(act).toHaveBeenCalledWith('newVolume')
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

  it('lists the shared items in the shared order for a volume', () => {
    expect(shape(api.nodeRows(volume, both, act))).toEqual(NODE)
  })

  it('disables the items a node cannot use, with a reason, and keeps them in place', () => {
    const rows = api.nodeRows(chapter, both, act)
    expect(shape(rows)).toEqual(NODE)
    expect(itemOf(rows, 'copyHandle').disabledReason).toBe('卷、章與場景沒有代號 Volumes, chapters and scenes have no handle')
    expect(itemOf(rows, 'switchView').disabledReason).toBe('章節不分 View，沒有可切換的 View Manuscript nodes have no View to switch to')
    expect(itemOf(rows, 'move').disabledReason).toBe(
      '章節不能在專案與群組之間移動 Manuscript nodes cannot be moved between project and group',
    )
  })

  it('offers a new child for a chapter, which makes a scene', () => {
    const rows = api.nodeRows(chapter, both, act)
    expect(itemOf(rows, 'newChild').disabledReason).toBeUndefined()
    itemOf(rows, 'newChild').run()
    expect(act).toHaveBeenCalledWith('newChild')
  })

  it('disables new child on a scene, which has no children', () => {
    const rows = api.nodeRows(scene, { canMoveUp: false, canMoveDown: true }, act)
    expect(itemOf(rows, 'newChild').disabledReason).toBe('場景之下不能新增子項 Scenes cannot have children')
    expect(itemOf(rows, 'moveUp').disabledReason).toBe('已在最上方 Already first')
    expect(itemOf(rows, 'moveDown').disabledReason).toBeUndefined()
  })

  it('disables move down on the last sibling', () => {
    const rows = api.nodeRows(scene, { canMoveUp: true, canMoveDown: false }, act)
    expect(itemOf(rows, 'moveDown').disabledReason).toBe('已在最下方 Already last')
  })

  it('does not run a disabled item and runs an enabled one through act', () => {
    const rows = api.nodeRows(scene, { canMoveUp: false, canMoveDown: true }, act)
    itemOf(rows, 'moveUp').run()
    itemOf(rows, 'newChild').run()
    expect(act).not.toHaveBeenCalled()
    itemOf(rows, 'moveDown').run()
    expect(act).toHaveBeenCalledWith('moveDown')
  })

  it('keeps delete last and marks only delete as dangerous', () => {
    const rows = api.nodeRows(chapter, both, act)
    expect(rows.at(-1)).toMatchObject({ id: 'delete', danger: true })
    expect(rows.filter((row) => 'label' in row && row.danger)).toHaveLength(1)
  })

  it('creates a child only for a volume or a chapter', () => {
    expect(api.creationTarget('newChild', volume)).toEqual({ parentId: 'v1', kind: 'chapter' })
    expect(api.creationTarget('newChild', scene)).toBeNull()
  })
})
