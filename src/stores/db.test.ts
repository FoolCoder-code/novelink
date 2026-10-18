import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getEntryNames, getTypeCounts, listEntrySummaries, type EntrySummary } from '@/api/summary'
import { deleteEntry, listSlots, listTypes, type EffectiveType, type Slot } from '@/api/world'
import { useToastStore } from '@/stores/toast'
import { useDbStore } from './db'

vi.mock('@/api/world')
vi.mock('@/api/summary')

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('@/router', () => ({ router: { push } }))

const characters: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false },
  source: 'own',
}

const factions: EffectiveType = {
  entryType: { id: 't-fac', name: '勢力', color: 'entity-faction', shape: 'hexagon', sort: 1, systemKey: null, undeletable: false },
  source: 'group',
}

const nameSlot: Slot = {
  id: 's1',
  typeId: 't-char',
  name: '稱號',
  kind: 'TEXT',
  required: false,
  showInList: true,
  optionsJson: null,
  sort: 0,
  systemKey: null,
  system: false,
}

function summary(id: string, name: string, typeId = 't-char'): EntrySummary {
  return { id, typeId, handle: id, handleConflict: false, source: 'own', name, listValues: [], mentionCount: 0, createdAt: 0, updatedAt: 0 }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.resetAllMocks()
})

describe('db store loading', () => {
  it('loads types', async () => {
    vi.mocked(listTypes).mockResolvedValue([characters, factions])
    const db = useDbStore()
    await db.loadTypes()
    expect(db.types).toEqual([characters, factions])
    expect(db.error).toBeNull()
  })

  it('loads counts keyed by type id', async () => {
    vi.mocked(getTypeCounts).mockResolvedValue([{ typeId: 't-char', count: 24, inherited: 0 }])
    const db = useDbStore()
    await db.loadCounts()
    expect(db.counts).toEqual({ 't-char': 24 })
  })

  it('loads slots for a type', async () => {
    vi.mocked(listSlots).mockResolvedValue([nameSlot])
    const db = useDbStore()
    await db.loadSlots('t-char')
    expect(listSlots).toHaveBeenCalledWith('t-char')
    expect(db.slots['t-char']).toEqual([nameSlot])
  })

  it('loads summaries and caches their names', async () => {
    vi.mocked(listEntrySummaries).mockResolvedValue([summary('e1', '林默')])
    const db = useDbStore()
    await db.loadSummaries('t-char')
    expect(db.summaries.map((s) => s.name)).toEqual(['林默'])
    expect(db.names).toEqual({ e1: '林默' })
  })

  it('sets error from an IpcError message without throwing', async () => {
    vi.mocked(listTypes).mockRejectedValue({ code: 'sqlite', message: '資料庫錯誤' })
    const db = useDbStore()
    await expect(db.loadTypes()).resolves.toBeUndefined()
    expect(db.error).toBe('資料庫錯誤')
    expect(db.types).toEqual([])
  })

  it('uses a generic message for other failures and keeps other state', async () => {
    vi.mocked(listTypes).mockResolvedValue([characters])
    vi.mocked(getTypeCounts).mockRejectedValue(new Error('boom'))
    const db = useDbStore()
    await db.loadTypes()
    await db.loadCounts()
    expect(db.error).toBe('操作失敗，請再試一次。 Action failed. Try again.')
    expect(db.types).toEqual([characters])
  })

  it('clears a previous error when the next action succeeds', async () => {
    vi.mocked(listTypes).mockRejectedValueOnce({ code: 'sqlite', message: 'x' }).mockResolvedValueOnce([])
    const db = useDbStore()
    await db.loadTypes()
    await db.loadTypes()
    expect(db.error).toBeNull()
  })
})

describe('db store selection', () => {
  it('selectType sets the current type and loads slots and summaries', async () => {
    vi.mocked(listTypes).mockResolvedValue([characters])
    vi.mocked(listSlots).mockResolvedValue([nameSlot])
    vi.mocked(listEntrySummaries).mockResolvedValue([summary('e1', '林默')])
    const db = useDbStore()
    await db.loadTypes()
    await db.selectType('t-char')
    expect(db.currentTypeId).toBe('t-char')
    expect(db.currentType?.entryType.name).toBe('角色')
    expect(db.currentSlots).toEqual([nameSlot])
    expect(db.summaries).toHaveLength(1)
    expect(db.names.e1).toBe('林默')
    expect(db.loading).toBe(false)
  })

  it('selectType keeps the type when slots fail and still loads summaries', async () => {
    vi.mocked(listSlots).mockRejectedValue({ code: 'notFound', message: '找不到類型' })
    vi.mocked(listEntrySummaries).mockResolvedValue([summary('e1', '林默')])
    const db = useDbStore()
    await db.selectType('t-char')
    expect(db.currentTypeId).toBe('t-char')
    expect(db.error).toBe('找不到類型')
    expect(db.summaries).toHaveLength(1)
  })

  it('ignores summaries that arrive after the user picked another type', async () => {
    let resolveFirst: (v: EntrySummary[]) => void = () => {}
    vi.mocked(listEntrySummaries)
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce([summary('e2', '沈舟', 't-fac')])
    vi.mocked(listSlots).mockResolvedValue([])
    const db = useDbStore()
    const first = db.selectType('t-char')
    await db.selectType('t-fac')
    resolveFirst([summary('e1', '林默')])
    await first
    expect(db.currentTypeId).toBe('t-fac')
    expect(db.summaries.map((s) => s.id)).toEqual(['e2'])
  })

  it('reports isGroupType and typeById from the loaded types', async () => {
    vi.mocked(listTypes).mockResolvedValue([characters, factions])
    const db = useDbStore()
    await db.loadTypes()
    expect(db.isGroupType('t-fac')).toBe(true)
    expect(db.isGroupType('t-char')).toBe(false)
    expect(db.typeById('missing')).toBeUndefined()
  })
})

describe('db store refresh', () => {
  it('reloads types, counts, and the current type', async () => {
    vi.mocked(listTypes).mockResolvedValue([characters])
    vi.mocked(getTypeCounts).mockResolvedValue([{ typeId: 't-char', count: 3, inherited: 0 }])
    vi.mocked(listSlots).mockResolvedValue([nameSlot])
    vi.mocked(listEntrySummaries).mockResolvedValue([summary('e1', '林默')])
    const db = useDbStore()
    db.currentTypeId = 't-char'
    await db.refresh()
    expect(db.types).toEqual([characters])
    expect(db.counts).toEqual({ 't-char': 3 })
    expect(db.currentSlots).toEqual([nameSlot])
    expect(db.summaries).toHaveLength(1)
  })

  it('skips slots and summaries when no type is selected', async () => {
    vi.mocked(listTypes).mockResolvedValue([])
    vi.mocked(getTypeCounts).mockResolvedValue([])
    const db = useDbStore()
    await db.refresh()
    expect(listSlots).not.toHaveBeenCalled()
    expect(listEntrySummaries).not.toHaveBeenCalled()
  })
})

describe('db store names', () => {
  it('fetches only the ids that are not cached yet, in one call', async () => {
    vi.mocked(getEntryNames).mockResolvedValue([{ id: 'e2', handle: 'e2', name: '沈舟', typeId: 't-char', source: 'own' }])
    const db = useDbStore()
    db.names.e1 = '林默'
    await db.cacheNames(['e1', 'e2', 'e2'])
    expect(getEntryNames).toHaveBeenCalledTimes(1)
    expect(getEntryNames).toHaveBeenCalledWith(['e2'])
    expect(db.names).toEqual({ e1: '林默', e2: '沈舟' })
  })

  it('does not call the API when every id is cached', async () => {
    const db = useDbStore()
    db.names.e1 = '林默'
    await db.cacheNames(['e1'])
    expect(getEntryNames).not.toHaveBeenCalled()
  })
})

describe('db store lookup', () => {
  it('filters names case-insensitively', async () => {
    vi.mocked(listEntrySummaries).mockResolvedValue([summary('e1', 'Alpha'), summary('e2', 'beta')])
    const db = useDbStore()
    const refs = await db.lookup.search('ALP', 't-char')
    expect(refs).toEqual([{ id: 'e1', name: 'Alpha', typeId: 't-char', handle: 'e1' }])
    expect(db.lookup.names.e1).toBe('Alpha')
  })

  it('opens a known entry at its type route and ignores ids it does not know', async () => {
    vi.mocked(listEntrySummaries).mockResolvedValue([summary('e1', 'Alpha')])
    const db = useDbStore()
    await db.lookup.search('Alp', 't-char')
    db.lookup.open?.('e1')
    db.lookup.open?.('gone')
    await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1))
    expect(push).toHaveBeenCalledWith('/db/t-char/e1')
  })

  it('gives the type mark of a known entry', async () => {
    vi.mocked(listTypes).mockResolvedValue([characters])
    vi.mocked(listEntrySummaries).mockResolvedValue([summary('e1', 'Alpha')])
    const db = useDbStore()
    await db.loadTypes()
    await db.lookup.search('Alp', null)
    expect(db.lookup.typeOf?.('e1')).toEqual({ name: '角色', shape: 'circle', color: 'entity-character' })
    expect(db.lookup.typeOf?.('gone')).toBeUndefined()
  })

  it('returns the first 20 entries for an empty query', async () => {
    const many = Array.from({ length: 25 }, (_, i) => summary(`e${i}`, `條目${i}`))
    vi.mocked(listEntrySummaries).mockResolvedValue(many)
    const db = useDbStore()
    const refs = await db.lookup.search('  ', null)
    expect(refs).toHaveLength(20)
    expect(refs[0].id).toBe('e0')
  })

  it('caches the summaries per type until refresh', async () => {
    vi.mocked(listEntrySummaries).mockResolvedValue([summary('e1', '林默')])
    vi.mocked(listTypes).mockResolvedValue([])
    vi.mocked(getTypeCounts).mockResolvedValue([])
    const db = useDbStore()
    await db.lookup.search('林', 't-char')
    await db.lookup.search('默', 't-char')
    expect(listEntrySummaries).toHaveBeenCalledTimes(1)
    await db.refresh()
    await db.lookup.search('林', 't-char')
    expect(listEntrySummaries).toHaveBeenCalledTimes(2)
  })

  it('returns an empty list and sets error when the search fails', async () => {
    vi.mocked(listEntrySummaries).mockRejectedValue({ code: 'sqlite', message: '查詢失敗' })
    const db = useDbStore()
    await expect(db.lookup.search('林', null)).resolves.toEqual([])
    expect(db.error).toBe('查詢失敗')
  })
})

describe('db store reset', () => {
  it('clears all state', async () => {
    vi.mocked(listTypes).mockResolvedValue([characters])
    vi.mocked(listSlots).mockResolvedValue([nameSlot])
    vi.mocked(listEntrySummaries).mockResolvedValue([summary('e1', '林默')])
    vi.mocked(getTypeCounts).mockResolvedValue([{ typeId: 't-char', count: 1, inherited: 0 }])
    const db = useDbStore()
    await db.loadTypes()
    await db.loadCounts()
    await db.selectType('t-char')
    db.error = 'x'
    db.reset()
    expect(db.types).toEqual([])
    expect(db.counts).toEqual({})
    expect(db.slots).toEqual({})
    expect(db.summaries).toEqual([])
    expect(db.currentTypeId).toBeNull()
    expect(db.names).toEqual({})
    expect(db.loading).toBe(false)
    expect(db.error).toBeNull()
  })
})

type CountRows = Awaited<ReturnType<typeof getTypeCounts>>

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('db store scope reload', () => {
  it('issues the type and count reads together', async () => {
    const types = deferred<EffectiveType[]>()
    const counts = deferred<CountRows>()
    vi.mocked(listTypes).mockReturnValue(types.promise)
    vi.mocked(getTypeCounts).mockReturnValue(counts.promise)
    const db = useDbStore()
    const reload = db.reloadScope()
    expect(listTypes).toHaveBeenCalledTimes(1)
    expect(getTypeCounts).toHaveBeenCalledTimes(1)
    types.resolve([characters])
    counts.resolve([{ typeId: 't-char', count: 2, inherited: 0 }])
    await reload
    expect(db.types).toEqual([characters])
    expect(db.counts).toEqual({ 't-char': 2 })
  })

  it('drops a reload that resolves after reset', async () => {
    const types = deferred<EffectiveType[]>()
    const counts = deferred<CountRows>()
    vi.mocked(listTypes).mockReturnValue(types.promise)
    vi.mocked(getTypeCounts).mockReturnValue(counts.promise)
    const db = useDbStore()
    const reload = db.reloadScope()
    db.reset()
    types.resolve([characters])
    counts.resolve([{ typeId: 't-char', count: 2, inherited: 0 }])
    await reload
    expect(db.types).toEqual([])
    expect(db.counts).toEqual({})
  })
})

describe('db store fresh scope', () => {
  it('hands the fresh scope to one taker and clears it on reset', async () => {
    vi.mocked(listTypes).mockResolvedValue([characters])
    vi.mocked(getTypeCounts).mockResolvedValue([])
    const db = useDbStore()
    await db.reloadScope()
    expect(db.takeFreshScope()).toBe(true)
    expect(db.takeFreshScope()).toBe(false)
    await db.reloadScope()
    db.reset()
    expect(db.takeFreshScope()).toBe(false)
  })

  it('leaves no fresh scope after a reload that failed', async () => {
    vi.mocked(listTypes).mockRejectedValue(new Error('down'))
    vi.mocked(getTypeCounts).mockResolvedValue([])
    const db = useDbStore()
    await db.reloadScope()
    expect(db.takeFreshScope()).toBe(false)
  })
})

describe('db store generation', () => {
  it('drops a loadTypes result that resolves after reset', async () => {
    const d = deferred<EffectiveType[]>()
    vi.mocked(listTypes).mockReturnValueOnce(d.promise)
    const db = useDbStore()
    const p = db.loadTypes()
    db.reset()
    d.resolve([characters])
    await p
    expect(db.types).toEqual([])
    expect(db.loading).toBe(false)
  })

  it('drops a loadCounts result that resolves after reset', async () => {
    const d = deferred<CountRows>()
    vi.mocked(getTypeCounts).mockReturnValueOnce(d.promise)
    const db = useDbStore()
    const p = db.loadCounts()
    db.reset()
    d.resolve([{ typeId: 't-char', count: 24, inherited: 0 }])
    await p
    expect(db.counts).toEqual({})
    expect(db.loading).toBe(false)
  })

  it('drops a loadSlots result that resolves after reset', async () => {
    const d = deferred<Slot[]>()
    vi.mocked(listSlots).mockReturnValueOnce(d.promise)
    const db = useDbStore()
    const p = db.loadSlots('t-char')
    db.reset()
    d.resolve([nameSlot])
    await p
    expect(db.slots).toEqual({})
    expect(db.loading).toBe(false)
  })

  it('drops loadSummaries results and their names after reset', async () => {
    const d = deferred<EntrySummary[]>()
    vi.mocked(listEntrySummaries).mockReturnValueOnce(d.promise)
    const db = useDbStore()
    const p = db.loadSummaries('t-char')
    db.reset()
    d.resolve([summary('e1', '林默')])
    await p
    expect(db.summaries).toEqual([])
    expect(db.names).toEqual({})
    expect(db.loading).toBe(false)
  })

  it('drops a selectType that resolves after reset', async () => {
    const ds = deferred<Slot[]>()
    const dl = deferred<EntrySummary[]>()
    vi.mocked(listSlots).mockReturnValueOnce(ds.promise)
    vi.mocked(listEntrySummaries).mockReturnValueOnce(dl.promise)
    const db = useDbStore()
    const p = db.selectType('t-char')
    db.reset()
    ds.resolve([nameSlot])
    dl.resolve([summary('e1', '林默')])
    await p
    expect(db.currentTypeId).toBeNull()
    expect(db.slots).toEqual({})
    expect(db.summaries).toEqual([])
    expect(db.names).toEqual({})
    expect(db.loading).toBe(false)
  })

  it('drops a refresh that resolves after reset and does not load the new type', async () => {
    const d = deferred<EffectiveType[]>()
    vi.mocked(listTypes).mockReturnValueOnce(d.promise)
    vi.mocked(getTypeCounts).mockResolvedValue([{ typeId: 't-char', count: 3, inherited: 0 }])
    const db = useDbStore()
    const p = db.refresh()
    db.reset()
    db.currentTypeId = 't-fac'
    d.resolve([characters])
    await p
    expect(db.types).toEqual([])
    expect(db.counts).toEqual({})
    expect(listSlots).not.toHaveBeenCalled()
    expect(listEntrySummaries).not.toHaveBeenCalled()
    expect(db.loading).toBe(false)
  })

  it('does not set error from a stale request that fails', async () => {
    const d = deferred<EffectiveType[]>()
    vi.mocked(listTypes).mockReturnValueOnce(d.promise)
    const db = useDbStore()
    const p = db.loadTypes()
    db.reset()
    d.reject({ code: 'sqlite', message: '舊檔案錯誤' })
    await p
    expect(db.error).toBeNull()
    expect(db.loading).toBe(false)
  })

  it('works normally for a request started after reset', async () => {
    const d = deferred<EffectiveType[]>()
    vi.mocked(listTypes).mockReturnValueOnce(d.promise)
    const db = useDbStore()
    const stale = db.loadTypes()
    db.reset()
    vi.mocked(listTypes).mockResolvedValueOnce([factions])
    await db.loadTypes()
    expect(db.types).toEqual([factions])
    expect(db.loading).toBe(false)
    d.resolve([characters])
    await stale
    expect(db.types).toEqual([factions])
  })

  it('keeps loading true while a newer request is in flight after a stale one ends', async () => {
    const dA = deferred<EffectiveType[]>()
    const dB = deferred<EffectiveType[]>()
    vi.mocked(listTypes).mockReturnValueOnce(dA.promise).mockReturnValueOnce(dB.promise)
    const db = useDbStore()
    const pA = db.loadTypes()
    db.reset()
    const pB = db.loadTypes()
    dA.resolve([characters])
    await pA
    expect(db.loading).toBe(true)
    expect(db.types).toEqual([])
    dB.resolve([factions])
    await pB
    expect(db.loading).toBe(false)
    expect(db.types).toEqual([factions])
  })

  it('keeps overlapping requests in the same generation working as before', async () => {
    const d1 = deferred<EffectiveType[]>()
    const d2 = deferred<EffectiveType[]>()
    vi.mocked(listTypes).mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise)
    const db = useDbStore()
    const p1 = db.loadTypes()
    const p2 = db.loadTypes()
    d2.resolve([factions])
    await p2
    expect(db.loading).toBe(true)
    d1.resolve([characters])
    await p1
    expect(db.loading).toBe(false)
    expect(db.types).toEqual([characters])
  })
})

describe('db store generation names and search', () => {
  it('drops cacheNames results that resolve after reset', async () => {
    const d = deferred<Awaited<ReturnType<typeof getEntryNames>>>()
    vi.mocked(getEntryNames).mockReturnValueOnce(d.promise)
    const db = useDbStore()
    const p = db.cacheNames(['e2'])
    db.reset()
    d.resolve([{ id: 'e2', handle: 'e2', name: '沈舟', typeId: 't-char', source: 'own' }])
    await p
    expect(db.names).toEqual({})
    expect(db.loading).toBe(false)
  })

  it('drops a search that resolves after reset and leaves the cache empty', async () => {
    const d = deferred<EntrySummary[]>()
    vi.mocked(listEntrySummaries).mockReturnValueOnce(d.promise)
    const db = useDbStore()
    const p = db.lookup.search('林', 't-char')
    db.reset()
    d.resolve([summary('e1', '林默')])
    await expect(p).resolves.toEqual([])
    expect(db.names).toEqual({})
    expect(db.error).toBeNull()
    vi.mocked(listEntrySummaries).mockResolvedValueOnce([summary('e2', '沈舟')])
    const refs = await db.lookup.search('沈', 't-char')
    expect(listEntrySummaries).toHaveBeenCalledTimes(2)
    expect(refs).toEqual([{ id: 'e2', name: '沈舟', typeId: 't-char', handle: 'e2' }])
  })

  it('does not set error from a stale search that fails', async () => {
    const d = deferred<EntrySummary[]>()
    vi.mocked(listEntrySummaries).mockReturnValueOnce(d.promise)
    const db = useDbStore()
    const p = db.lookup.search('林', null)
    db.reset()
    d.reject({ code: 'sqlite', message: '舊檔案錯誤' })
    await expect(p).resolves.toEqual([])
    expect(db.error).toBeNull()
  })
})

describe('db store inherited counts', () => {
  it('fills inheritedCounts from the inherited value and keeps counts as totals', async () => {
    vi.mocked(getTypeCounts).mockResolvedValue([{ typeId: 't-char', count: 24, inherited: 5 }])
    const db = useDbStore()
    await db.loadCounts()
    expect(db.counts).toEqual({ 't-char': 24 })
    expect(db.inheritedCounts).toEqual({ 't-char': 5 })
  })

  it('updates inheritedCounts on refresh', async () => {
    vi.mocked(listTypes).mockResolvedValue([characters])
    vi.mocked(getTypeCounts).mockResolvedValue([{ typeId: 't-char', count: 3, inherited: 2 }])
    const db = useDbStore()
    await db.refresh()
    expect(db.inheritedCounts).toEqual({ 't-char': 2 })
  })

  it('clears inheritedCounts on reset', async () => {
    vi.mocked(getTypeCounts).mockResolvedValue([{ typeId: 't-char', count: 3, inherited: 2 }])
    const db = useDbStore()
    await db.loadCounts()
    db.reset()
    expect(db.inheritedCounts).toEqual({})
  })

  it('drops a loadCounts result that resolves after reset', async () => {
    const d = deferred<CountRows>()
    vi.mocked(getTypeCounts).mockReturnValueOnce(d.promise)
    const db = useDbStore()
    const p = db.loadCounts()
    db.reset()
    d.resolve([{ typeId: 't-char', count: 24, inherited: 5 }])
    await p
    expect(db.inheritedCounts).toEqual({})
  })
})

describe('db store toasts', () => {
  it('pushes an IpcError message as an error toast', async () => {
    vi.mocked(listTypes).mockRejectedValue({ code: 'sqlite', message: '資料庫錯誤' })
    const db = useDbStore()
    const toast = useToastStore()
    const spy = vi.spyOn(toast, 'pushError')
    await db.loadTypes()
    expect(spy).toHaveBeenCalledTimes(1)
    expect(toast.current).toMatchObject({ text: '資料庫錯誤', kind: 'error' })
  })

  it('pushes the generic message for other failures', async () => {
    vi.mocked(getTypeCounts).mockRejectedValue(new Error('boom'))
    const db = useDbStore()
    const toast = useToastStore()
    await db.loadCounts()
    expect(toast.current).toMatchObject({ text: '操作失敗，請再試一次。 Action failed. Try again.', kind: 'error' })
  })

  it('pushes a toast when a search fails', async () => {
    vi.mocked(listEntrySummaries).mockRejectedValue({ code: 'sqlite', message: '搜尋錯誤' })
    const db = useDbStore()
    const toast = useToastStore()
    await db.lookup.search('林', null)
    expect(toast.current?.text).toBe('搜尋錯誤')
  })

  it('does not push a toast from a stale request that fails', async () => {
    const d = deferred<EntrySummary[]>()
    vi.mocked(listEntrySummaries).mockReturnValueOnce(d.promise)
    const db = useDbStore()
    const toast = useToastStore()
    const p = db.lookup.search('林', null)
    db.reset()
    d.reject({ code: 'sqlite', message: '舊檔案錯誤' })
    await p
    expect(toast.current).toBeNull()
  })
})

describe('reloadScope', () => {
  it('reloads the types and counts after a reset', async () => {
    const db = useDbStore()
    vi.mocked(listTypes).mockResolvedValue([characters])
    vi.mocked(getTypeCounts).mockResolvedValue([{ typeId: 't-char', count: 4, inherited: 1 }])
    await db.loadTypes()
    await db.loadCounts()
    db.reset()
    expect(db.types).toEqual([])
    vi.mocked(listTypes).mockResolvedValue([factions])
    vi.mocked(getTypeCounts).mockResolvedValue([{ typeId: 't-fac', count: 2, inherited: 0 }])
    await db.reloadScope()
    expect(db.types).toEqual([factions])
    expect(db.counts).toEqual({ 't-fac': 2 })
    expect(db.inheritedCounts).toEqual({ 't-fac': 0 })
  })
})

describe('removeEntry', () => {
  it('deletes the entry, drops its name and reloads the list', async () => {
    vi.mocked(deleteEntry).mockResolvedValue(undefined)
    vi.mocked(listTypes).mockResolvedValue([characters])
    vi.mocked(getTypeCounts).mockResolvedValue([])
    const db = useDbStore()
    db.names.e1 = '林默'
    await expect(db.removeEntry('e1')).resolves.toBe(true)
    expect(deleteEntry).toHaveBeenCalledWith('e1')
    expect(db.names.e1).toBeUndefined()
    expect(listTypes).toHaveBeenCalled()
  })

  it('returns false and pushes one error when the delete fails', async () => {
    vi.mocked(deleteEntry).mockRejectedValue(new Error('boom'))
    const db = useDbStore()
    const toast = useToastStore()
    await expect(db.removeEntry('e1')).resolves.toBe(false)
    expect(toast.current?.kind).toBe('error')
    expect(listTypes).not.toHaveBeenCalled()
  })
})

describe('db store with a type missing from the list', () => {
  it('loads no slots and reports no error for an entry of that type', async () => {
    vi.mocked(listEntrySummaries).mockResolvedValue([summary('e1', '林默', 't-gone')])
    const db = useDbStore()
    db.types = [{ entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false }, source: 'own' }]
    await db.selectType('t-gone')
    expect(listSlots).not.toHaveBeenCalled()
    expect(db.slots['t-gone']).toEqual([])
    expect(db.error).toBeNull()
  })
})
