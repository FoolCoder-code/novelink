import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { arrangeMenu, useMenuItem, type MenuId, type MenuItem, type MenuRow } from './menuModel'

function shape(rows: MenuRow[]): string[] {
  return rows.map((row) => ('separator' in row ? '|' : row.id))
}

function bare(id: MenuId): MenuItem {
  return { id, label: id, danger: id === 'delete', run: () => undefined }
}

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('arrangeMenu', () => {
  it('sorts items into the shared order whatever order they arrive in', () => {
    const rows = arrangeMenu([bare('delete'), bare('move'), bare('copyHandle'), bare('rename')])
    expect(shape(rows)).toEqual(['copyHandle', '|', 'rename', 'move', '|', 'delete'])
  })

  it('puts a divider only between two non-empty groups', () => {
    expect(shape(arrangeMenu([bare('copyHandle'), bare('delete')]))).toEqual(['copyHandle', '|', 'delete'])
    expect(shape(arrangeMenu([bare('rename'), bare('moveUp')]))).toEqual(['rename', 'moveUp'])
    expect(shape(arrangeMenu([bare('newChild')]))).toEqual(['newChild'])
  })

  it('returns no rows for no items', () => {
    expect(arrangeMenu([])).toEqual([])
  })

  it('gives each divider a unique id', () => {
    const rows = arrangeMenu([bare('newChild'), bare('copyHandle'), bare('rename'), bare('delete')])
    const ids = rows.filter((row) => 'separator' in row).map((row) => row.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toHaveLength(3)
  })
})

describe('useMenuItem', () => {
  it('uses the shared label for each id', () => {
    const item = useMenuItem()
    expect(item('copyHandle', () => undefined).label).toBe('複製代號 Copy handle')
    expect(item('rename', () => undefined).label).toBe('重新命名 Rename')
    expect(item('delete', () => undefined).label).toBe('刪除 Delete')
  })

  it('labels switchView and move by the side they go to', () => {
    const item = useMenuItem()
    expect(item('switchView', () => undefined, { target: 'group' }).label).toBe('切換到群組 View Switch to group View')
    expect(item('switchView', () => undefined, { target: 'project' }).label).toBe('切換到專案 View Switch to project View')
    expect(item('move', () => undefined, { target: 'group' }).label).toBe('移到群組 Move to group')
    expect(item('move', () => undefined, { target: 'project' }).label).toBe('移到專案 Move to project')
  })

  it('marks only delete as danger', () => {
    const item = useMenuItem()
    expect(item('delete', () => undefined).danger).toBe(true)
    expect(item('rename', () => undefined).danger).toBe(false)
  })

  it('keeps the reason on a disabled item', () => {
    const item = useMenuItem()
    expect(item('move', () => undefined, { disabledReason: '沒有附加群組' }).disabledReason).toBe('沒有附加群組')
    expect(item('move', () => undefined).disabledReason).toBeUndefined()
  })

  it('runs an enabled item', async () => {
    const run = vi.fn()
    await useMenuItem()('copyHandle', run).run()
    expect(run).toHaveBeenCalledOnce()
  })

  it('never runs a disabled item, even when called directly', async () => {
    const run = vi.fn()
    const disabled = useMenuItem()('delete', run, { disabledReason: '群組條目不能在專案中刪除' })
    await disabled.run()
    expect(run).not.toHaveBeenCalled()
  })
})
