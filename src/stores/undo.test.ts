import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runUndo, setUndoPage, type Undone } from '@/api/undo'
import type { SessionInfo } from '@/api/session'
import { useDirtyStore } from './dirty'
import { useSessionStore } from './session'
import { useToastStore } from './toast'
import { deleteNote, describeUndone, pageAfter, useUndoStore } from './undo'

vi.mock('@/api/undo', () => ({ runUndo: vi.fn(), setUndoPage: vi.fn(() => Promise.resolve()) }))
vi.mock('@/api/world', async (original) => ({
  ...(await original<object>()),
  getTypeHealth: vi.fn(() => Promise.resolve({ missingTypeEntries: [], total: 0 })),
}))

const done = (over: Partial<Undone> = {}): Undone => ({ page: '/db/t/e1', table: 'entries', op: 'delete', id: 'e1', name: '林默', ...over })

function open(kind: 'project' | 'group') {
  useSessionStore().info = { kind, path: '', id: 'p', name: 'P', groupStatus: null, groupId: null, groupFolder: null } as SessionInfo
}

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  vi.clearAllMocks()
  open('project')
})

describe('describeUndone', () => {
  it('names the action and the thing', () => {
    expect(describeUndone(done())).toBe('刪除條目「林默」')
    expect(describeUndone(done({ table: 'lanes', op: 'insert', name: '主線' }))).toBe('新增軌道「主線」')
  })

  it('calls a changed part of an entry a change of the entry', () => {
    expect(describeUndone(done({ table: 'entry_values', op: 'insert' }))).toBe('修改條目「林默」')
    expect(describeUndone(done({ table: 'event_placements', op: 'delete', name: null }))).toBe('修改事件')
  })
})

describe('pageAfter', () => {
  it('stays above a thing that is gone now, and opens one that is back', () => {
    expect(pageAfter(done({ op: 'insert' }), false)).toBe('/db/t')
    expect(pageAfter(done({ op: 'insert' }), true)).toBe('/db/t/e1')
    expect(pageAfter(done(), false)).toBe('/db/t/e1')
    expect(pageAfter(done(), true)).toBe('/db/t')
    expect(pageAfter(done({ page: '/timeline', op: 'insert' }), false)).toBe('/timeline')
  })
})

describe('run', () => {
  const go = vi.fn(() => Promise.resolve())

  it('goes to the page of the action, then reloads the pages that can', async () => {
    const undo = useUndoStore()
    const order: string[] = []
    go.mockImplementationOnce(async () => void order.push('go'))
    const stop = undo.register(() => order.push('reload'))
    vi.mocked(runUndo).mockResolvedValue(done())
    await undo.run(false, () => '/timeline', go)
    expect(go).toHaveBeenCalledWith('/db/t/e1')
    expect(order).toEqual(['go', 'reload'])
    expect(undo.generation).toBe(0)
    expect(useToastStore().current?.text).toBe('已復原：刪除條目「林默」')
    stop()
    await undo.run(true, () => '/db/t', go)
    expect(undo.generation).toBe(1)
    expect(useToastStore().current?.text).toBe('已重做：刪除條目「林默」')
  })

  it('stays on the page when the action was made here', async () => {
    vi.mocked(runUndo).mockResolvedValue(done({ page: '/timeline' }))
    await useUndoStore().run(false, () => '/timeline', go)
    expect(go).not.toHaveBeenCalled()
  })

  it('says so when there is nothing left, and passes on a refusal', async () => {
    vi.mocked(runUndo).mockResolvedValueOnce(null)
    await useUndoStore().run(false, () => '/', go)
    expect(useToastStore().current?.text).toBe('沒有可以復原的操作。')
    vi.mocked(runUndo).mockRejectedValueOnce({ code: 'invalid', message: '無法復原這一步' })
    await useUndoStore().run(false, () => '/', go)
    expect(useToastStore().current).toMatchObject({ kind: 'error', text: '無法復原這一步' })
  })

  it('refuses while a form has unsaved changes, and never runs twice at once', async () => {
    const dirty = useDirtyStore()
    dirty.register('form', { save: async () => {}, discard: () => {} })
    dirty.setDirty('form', true)
    await useUndoStore().run(false, () => '/', go)
    expect(runUndo).not.toHaveBeenCalled()
    dirty.setDirty('form', false)
    vi.mocked(runUndo).mockResolvedValue(null)
    await Promise.all([useUndoStore().run(false, () => '/', go), useUndoStore().run(false, () => '/', go)])
    expect(runUndo).toHaveBeenCalledTimes(1)
  })
})

describe('group windows', () => {
  it('have no history and say that deleting is final', () => {
    expect(deleteNote().zh).toContain('可以復原')
    useUndoStore().visit('/timeline')
    expect(setUndoPage).toHaveBeenCalledWith('/timeline')
    vi.mocked(setUndoPage).mockClear()
    open('group')
    useUndoStore().visit('/group/timeline')
    expect(setUndoPage).not.toHaveBeenCalled()
    expect(deleteNote().zh).toContain('無法復原')
  })
})
