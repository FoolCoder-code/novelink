import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { defineComponent, h } from 'vue'
import { listRegistryProjects, type ProjectRecord } from '@/api/registry'
import type { SessionInfo } from '@/api/session'
import type { EntrySummary } from '@/api/summary'
import { getTypeCounts } from '@/api/summary'
import {
  listTypes,
  moveEntryToGroup,
  moveEntryToProject,
  previewEntryMove,
  type EffectiveType,
  type EntryMovePreview,
} from '@/api/world'
import type { MenuItem, MenuRow } from '@/composables/menuModel'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { useEntryMenu, type EntryMenuEntry } from './useEntryMenu'

vi.mock('@/api/registry')
vi.mock('@/api/summary')
vi.mock('@/api/world')

const projectInfo: SessionInfo = {
  kind: 'project',
  path: '/p/novel',
  id: 'p1',
  name: '長篇 Novel',
  groupStatus: 'attached',
  groupId: 'g1',
  groupFolder: '/g/world',
}

const groupInfo: SessionInfo = {
  kind: 'group',
  path: '/g/world',
  id: 'g1',
  name: '世界 World',
  groupStatus: null,
  groupId: null,
  groupFolder: null,
}

const summaries = [
  { id: 'e-own', typeId: 'char', handle: 'own', name: '林默', source: 'own' },
  { id: 'e-group', typeId: 'char', handle: 'grp', name: '沈舟', source: 'group' },
  { id: 'e-over', typeId: 'char', handle: 'ovr', name: '蘇禾', source: 'overridden' },
] as EntrySummary[]

const own: EntryMenuEntry = summaries[0]
const group: EntryMenuEntry = summaries[1]
const overridden: EntryMenuEntry = summaries[2]

function record(id: string): ProjectRecord {
  return {
    id,
    path: `/p/${id}`,
    name: `專案 ${id}`,
    groupId: 'g1',
    archived: false,
    lastOpened: 0,
    wordCount: null,
    entryCount: null,
    missing: false,
  }
}

function typeOf(id: string, source: EffectiveType['source']): EffectiveType {
  return { entryType: { id, name: id, color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false }, source }
}

const stub = { render: () => null }
let router: Router

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db/:typeId', component: stub },
      { path: '/db/:typeId/:entryId', component: stub },
      { path: '/group/db/:typeId', component: stub },
      { path: '/group/db/:typeId/:entryId', component: stub },
    ],
  })
}

async function setup(path: string, info: SessionInfo) {
  setActivePinia(createPinia())
  router = makeRouter()
  const session = useSessionStore()
  const db = useDbStore()
  session.info = info
  db.summaries = summaries
  vi.spyOn(db, 'isGroupType').mockImplementation((id) => id === 'char')
  await router.push(path)
  let api!: ReturnType<typeof useEntryMenu>
  const Host = defineComponent({
    setup: () => {
      api = useEntryMenu()
      return () => h('div')
    },
  })
  mount(Host, { global: { plugins: [router] } })
  await flushPromises()
  return { api, session, db, confirm: useConfirmStore(), toast: useToastStore() }
}

const CANONICAL = ['copyHandle', 'switchView', 'rename', 'move', 'delete']

function isItem(row: MenuRow): row is MenuItem {
  return !('separator' in row)
}

function itemsOf(entry: EntryMenuEntry, api: ReturnType<typeof useEntryMenu>): MenuItem[] {
  return api.itemsFor(entry).filter(isItem)
}

function itemOf(entry: EntryMenuEntry, api: ReturnType<typeof useEntryMenu>, id: MenuItem['id']): MenuItem {
  const found = itemsOf(entry, api).find((i) => i.id === id)
  if (!found) throw new Error(`no ${id} item`)
  return found
}

function reasonOf(entry: EntryMenuEntry, api: ReturnType<typeof useEntryMenu>, id: MenuItem['id']): string | undefined {
  return itemOf(entry, api, id).disabledReason
}

beforeEach(() => {
  vi.mocked(listRegistryProjects).mockReset().mockResolvedValue([])
  vi.mocked(listTypes).mockResolvedValue([typeOf('char', 'group')])
  vi.mocked(getTypeCounts).mockResolvedValue([])
})

describe('useEntryMenu items in a project', () => {
  it('lists the shared items for an own entry, with switch disabled when no group copy exists', async () => {
    const { api } = await setup('/db/char', projectInfo)
    expect(itemsOf(own, api).map((i) => i.id)).toEqual(CANONICAL)
    expect(reasonOf(own, api, 'switchView')).toBe('此條目在另一個 View 沒有對應條目 This entry has no counterpart in the other View')
    expect(reasonOf(own, api, 'copyHandle')).toBeUndefined()
  })

  it('enables switch to group View for a group entry, with its label', async () => {
    const { api } = await setup('/db/char', projectInfo)
    expect(reasonOf(group, api, 'switchView')).toBeUndefined()
    expect(itemOf(group, api, 'switchView').label).toBe('切換到群組 View Switch to group View')
  })

  it('enables switch to group View for an overridden entry', async () => {
    const { api } = await setup('/db/char', projectInfo)
    expect(reasonOf(overridden, api, 'switchView')).toBeUndefined()
  })

  it('disables switch with the group reason when the group is unavailable', async () => {
    const { api } = await setup('/db/char', { ...projectInfo, groupFolder: null })
    expect(reasonOf(group, api, 'switchView')).toBeTruthy()
    expect(reasonOf(group, api, 'switchView')).not.toBe('')
  })

  it('disables rename with a reason, since names are edited on the entry page', async () => {
    const { api } = await setup('/db/char', projectInfo)
    expect(reasonOf(own, api, 'rename')).toBe('請在條目頁的名稱欄修改 Edit the name in the entry page')
  })
})

describe('useEntryMenu items in a group', () => {
  it('enables switch to project View for an own group entry when a project exists', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('a')])
    const { api } = await setup('/group/db/char', groupInfo)
    await flushPromises()
    expect(reasonOf(own, api, 'switchView')).toBeUndefined()
    expect(itemOf(own, api, 'switchView').label).toBe('切換到專案 View Switch to project View')
  })

  it('disables switch to project View when no project is attached', async () => {
    const { api } = await setup('/group/db/char', groupInfo)
    expect(reasonOf(own, api, 'switchView')).toBeTruthy()
  })
})

describe('useEntryMenu copy handle', () => {
  it('copies the braced mention and confirms in the status bar', async () => {
    const { api, toast } = await setup('/db/char', projectInfo)
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await itemOf(own, api, 'copyHandle').run()
    expect(writeText).toHaveBeenCalledWith('{{own}}')
    expect(toast.current?.kind).toBe('success')
    expect(toast.current?.text).toContain('{{own}}')
  })

  it('falls back to the name when the handle is empty', async () => {
    const { api } = await setup('/db/char', projectInfo)
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const entry = { ...own, handle: '' }
    await itemOf(entry, api, 'copyHandle').run()
    expect(writeText).toHaveBeenCalledWith('{{林默}}')
  })

  it('reports a clipboard failure through the toast', async () => {
    const { api, toast } = await setup('/db/char', projectInfo)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new DOMException('denied')) },
      configurable: true,
    })
    await itemOf(own, api, 'copyHandle').run()
    expect(toast.current?.kind).toBe('error')
    expect(toast.current?.text).toContain('複製代號失敗，請再試一次。')
  })
})

describe('useEntryMenu delete', () => {
  it('deletes an own entry after confirmation', async () => {
    const { api, db, confirm, toast } = await setup('/db/char', projectInfo)
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    const remove = vi.spyOn(db, 'removeEntry').mockResolvedValue(true)
    await itemOf(own, api, 'delete').run()
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ danger: true }))
    expect(remove).toHaveBeenCalledWith('e-own')
    expect(toast.current?.kind).toBe('success')
    expect(router.currentRoute.value.path).toBe('/db/char')
  })

  it('keeps the entry when the confirmation is declined', async () => {
    const { api, db, confirm } = await setup('/db/char', projectInfo)
    vi.spyOn(confirm, 'ask').mockResolvedValue(false)
    const remove = vi.spyOn(db, 'removeEntry').mockResolvedValue(true)
    await itemOf(own, api, 'delete').run()
    expect(remove).not.toHaveBeenCalled()
  })

  it('leaves the open entry page before deleting it', async () => {
    const { api, db, confirm } = await setup('/db/char/e-own', projectInfo)
    vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    const remove = vi.spyOn(db, 'removeEntry').mockResolvedValue(true)
    await itemOf(own, api, 'delete').run()
    expect(router.currentRoute.value.path).toBe('/db/char')
    expect(remove).toHaveBeenCalledWith('e-own')
  })

  it('does not delete when the page change is blocked by the unsaved-changes guard', async () => {
    const { api, db, confirm } = await setup('/db/char/e-own', projectInfo)
    vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    const remove = vi.spyOn(db, 'removeEntry').mockResolvedValue(true)
    const unguard = router.beforeEach((to) => (to.path === '/db/char' ? false : true))
    await itemOf(own, api, 'delete').run()
    unguard()
    expect(router.currentRoute.value.path).toBe('/db/char/e-own')
    expect(remove).not.toHaveBeenCalled()
  })

  it('disables delete for a group entry with the reason, and never asks or runs', async () => {
    const { api, db, confirm } = await setup('/db/char', projectInfo)
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    const remove = vi.spyOn(db, 'removeEntry').mockResolvedValue(true)
    expect(reasonOf(group, api, 'delete')).toBe(
      '群組條目不能在專案中刪除，請到群組視窗 Group entries cannot be deleted from a project',
    )
    await itemOf(group, api, 'delete').run()
    expect(ask).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it('exposes remove for the unknown-type view, which runs the same confirmed delete', async () => {
    const { api, db, confirm } = await setup('/db/char', projectInfo)
    vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    const remove = vi.spyOn(db, 'removeEntry').mockResolvedValue(true)
    await api.remove(own)
    expect(remove).toHaveBeenCalledWith('e-own')
  })
})

describe('useEntryMenu switch version', () => {
  it('opens the group at the entry page', async () => {
    const { api, session } = await setup('/db/char', projectInfo)
    const open = vi.spyOn(session, 'openGroup').mockResolvedValue(true)
    await itemOf(group, api, 'switchView').run()
    await flushPromises()
    expect(open).toHaveBeenCalledWith('/g/world')
    expect(router.currentRoute.value.path).toBe('/group/db/char/e-group')
  })

  it('does not run for an own entry in a project, because it is disabled', async () => {
    const { api, session } = await setup('/db/char', projectInfo)
    const open = vi.spyOn(session, 'openGroup').mockResolvedValue(true)
    await itemOf(own, api, 'switchView').run()
    expect(open).not.toHaveBeenCalled()
  })
})

function preview(over: Partial<EntryMovePreview> = {}): EntryMovePreview {
  return {
    entryId: 'e-own',
    direction: 'toGroup',
    values: 1,
    aliases: 0,
    relationsMoved: 0,
    relationsToGroupEntries: 0,
    relationsKept: 0,
    groupEventLinks: 0,
    affectsGroupRelations: false,
    blockedReason: null,
    ...over,
  }
}

describe('useEntryMenu move items', () => {
  it('labels move to group for an own entry and move to project for a group entry', async () => {
    const { api } = await setup('/db/char', projectInfo)
    expect(itemOf(own, api, 'move').label).toBe('移到群組 Move to group')
    expect(itemOf(group, api, 'move').label).toBe('移到專案 Move to project')
    expect(reasonOf(own, api, 'move')).toBeUndefined()
    expect(reasonOf(group, api, 'move')).toBeUndefined()
  })

  it('disables move for an overridden entry with the reason', async () => {
    const { api } = await setup('/db/char', projectInfo)
    expect(reasonOf(overridden, api, 'move')).toBe('覆寫的群組條目不能移動 Overridden group entries cannot be moved')
  })

  it('disables move in a group window and says to move from the project', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('a')])
    const { api } = await setup('/group/db/char', groupInfo)
    await flushPromises()
    expect(reasonOf(own, api, 'move')).toBe('請在專案視窗移動條目 Move entries from a project window')
    expect(reasonOf(group, api, 'move')).toBe('請在專案視窗移動條目 Move entries from a project window')
  })

  it('disables move when no group is attached', async () => {
    const { api } = await setup('/db/char', { ...projectInfo, groupStatus: 'none', groupId: null, groupFolder: null })
    expect(reasonOf(own, api, 'move')).toBeTruthy()
    expect(reasonOf(group, api, 'move')).toBeTruthy()
  })

  it('disables move when the group is unavailable', async () => {
    const { api } = await setup('/db/char', { ...projectInfo, groupStatus: 'unavailable' })
    expect(reasonOf(own, api, 'move')).toBeTruthy()
  })
})

describe('useEntryMenu move', () => {
  beforeEach(() => {
    vi.mocked(previewEntryMove).mockReset().mockResolvedValue(preview())
    vi.mocked(moveEntryToGroup).mockReset().mockResolvedValue({} as never)
    vi.mocked(moveEntryToProject).mockReset().mockResolvedValue({} as never)
  })

  it('shows the blocked reason in the status bar and does not move', async () => {
    const reason = '條目正在移動中 The entry is already being moved'
    vi.mocked(previewEntryMove).mockResolvedValue(preview({ blockedReason: reason }))
    const { api, confirm, toast } = await setup('/db/char', projectInfo)
    const ask = vi.spyOn(confirm, 'ask')
    await itemOf(own, api, 'move').run()
    expect(toast.current).toMatchObject({ kind: 'error', text: reason })
    expect(moveEntryToGroup).not.toHaveBeenCalled()
    expect(ask).not.toHaveBeenCalled()
  })

  it('warns that the undo history is cleared, then moves an own entry to the group and refreshes', async () => {
    const { api, db, confirm, toast } = await setup('/db/char', projectInfo)
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    const refresh = vi.spyOn(db, 'refresh').mockResolvedValue()
    await itemOf(own, api, 'move').run()
    expect(ask).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: '移到群組 Move to group', text: expect.stringContaining('復原歷史會清空'), danger: true }),
    )
    expect(moveEntryToGroup).toHaveBeenCalledWith('e-own')
    expect(refresh).toHaveBeenCalled()
    expect(toast.current).toMatchObject({ kind: 'success', text: '已移到群組 Moved to group' })
  })

  it('stays on the open entry and moves nothing when the warning is declined', async () => {
    const { api, confirm } = await setup('/db/char/e-own', projectInfo)
    vi.spyOn(confirm, 'ask').mockResolvedValue(false)
    await itemOf(own, api, 'move').run()
    expect(moveEntryToGroup).not.toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/db/char/e-own')
  })

  it('returns to the entry page after moving the open entry', async () => {
    const { api, db, confirm } = await setup('/db/char/e-own', projectInfo)
    vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    vi.spyOn(db, 'refresh').mockResolvedValue()
    await itemOf(own, api, 'move').run()
    expect(moveEntryToGroup).toHaveBeenCalledWith('e-own')
    expect(router.currentRoute.value.path).toBe('/db/char/e-own')
  })

  it('does not move the open entry when the unsaved-changes guard blocks leaving', async () => {
    const { api, confirm } = await setup('/db/char/e-own', projectInfo)
    vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    const unguard = router.beforeEach((to) => (to.path === '/db/char' ? false : true))
    await itemOf(own, api, 'move').run()
    unguard()
    expect(moveEntryToGroup).not.toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/db/char/e-own')
  })

  it('asks for confirmation with the counts before moving to the project', async () => {
    vi.mocked(previewEntryMove).mockResolvedValue(
      preview({ direction: 'toProject', affectsGroupRelations: true, relationsMoved: 2, groupEventLinks: 1 }),
    )
    const { api, confirm } = await setup('/db/char', projectInfo)
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    await itemOf(group, api, 'move').run()
    expect(ask).toHaveBeenCalledWith(
      expect.objectContaining({
        confirmLabel: '移到專案 Move to project',
        text: expect.stringContaining('2 條關係'),
      }),
    )
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('1 個群組事件') }))
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('復原歷史會清空') }))
    expect(moveEntryToProject).toHaveBeenCalledWith('e-group', true)
  })

  it('warns only about the undo history when moving to the project affects nothing else', async () => {
    vi.mocked(previewEntryMove).mockResolvedValue(preview({ direction: 'toProject' }))
    const { api, db, confirm, toast } = await setup('/db/char', projectInfo)
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    vi.spyOn(db, 'refresh').mockResolvedValue()
    await itemOf(group, api, 'move').run()
    expect(ask).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ text: expect.stringContaining('復原歷史會清空') }))
    expect(ask).not.toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('條關係') }))
    expect(moveEntryToProject).toHaveBeenCalledWith('e-group', true)
    expect(toast.current).toMatchObject({ kind: 'success', text: '已移到專案 Moved to project' })
  })

  it('does not move to the project when the dialog is declined', async () => {
    vi.mocked(previewEntryMove).mockResolvedValue(preview({ direction: 'toProject', groupEventLinks: 1 }))
    const { api, confirm } = await setup('/db/char', projectInfo)
    vi.spyOn(confirm, 'ask').mockResolvedValue(false)
    await itemOf(group, api, 'move').run()
    expect(moveEntryToProject).not.toHaveBeenCalled()
  })

  it('reports a failed move in one message and reloads the lists', async () => {
    const message = '條目正在移動中 The entry is already being moved'
    vi.mocked(moveEntryToGroup).mockRejectedValue({ code: 'invalid', message })
    const { api, db, confirm, toast } = await setup('/db/char/e-own', projectInfo)
    vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    const refresh = vi.spyOn(db, 'refresh').mockResolvedValue()
    await itemOf(own, api, 'move').run()
    expect(refresh).toHaveBeenCalled()
    expect(toast.current).toMatchObject({ kind: 'error', text: message })
    expect(router.currentRoute.value.path).toBe('/db/char/e-own')
  })
})

describe('useEntryMenu shared order', () => {
  const windows = [
    { name: 'project', path: '/db/char', info: projectInfo },
    { name: 'group', path: '/group/db/char', info: groupInfo },
  ]
  const entries = [
    { name: 'own', entry: own },
    { name: 'group', entry: group },
    { name: 'overridden', entry: overridden },
  ]

  for (const w of windows) {
    for (const e of entries) {
      for (const withGroup of [true, false]) {
        it(`lists every shared item in order for ${e.name} in ${w.name} window, ${withGroup ? 'with' : 'without'} group`, async () => {
          vi.mocked(listRegistryProjects).mockResolvedValue(withGroup ? [record('p1')] : [])
          const { api } = await setup(w.path, w.info)
          await flushPromises()
          const rows = api.itemsFor(e.entry)

          expect(rows.filter(isItem).map((i) => i.id)).toEqual(CANONICAL)
          expect(isItem(rows[0])).toBe(true)
          expect(isItem(rows.at(-1)!)).toBe(true)
          rows.forEach((row, i) => {
            if (!isItem(row)) expect(isItem(rows[i + 1])).toBe(true)
          })
        })
      }
    }
  }

  it('divides copy and switch, rename and move, then delete for an own entry', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('p1')])
    const { api } = await setup('/db/char', projectInfo)
    await flushPromises()
    const rows = api.itemsFor(own)
    expect(rows.map((r) => (isItem(r) ? r.id : 'sep'))).toEqual([
      'copyHandle',
      'switchView',
      'sep',
      'rename',
      'move',
      'sep',
      'delete',
    ])
    expect(rows.find((r) => isItem(r) && r.id === 'delete')).toMatchObject({ danger: true })
  })
})
