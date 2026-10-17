import { describe, expect, it, vi } from 'vitest'
import { createEntrySearch, type EntryRow, type EntrySearchSource } from './entrySearch'

const ships: EntryRow = { id: 'e1', name: '船工公會', typeId: 'faction' }
const lin: EntryRow = { id: 'e2', name: '林默', typeId: 'character' }
const sea: EntryRow = { id: 'e3', name: '海', typeId: 'place' }

function source(overrides: Partial<EntrySearchSource> = {}): EntrySearchSource {
  return {
    nameMatches: vi.fn(async (query: string) => [ships, lin, sea].filter((e) => e.name.includes(query))),
    listEntries: vi.fn(async () => [ships, lin, sea]),
    primaryAlias: vi.fn(async (id: string) => (id === 'e2' ? '船夫' : null)),
    ...overrides,
  }
}

describe('createEntrySearch', () => {
  it('returns nothing for a blank query without asking for entries', async () => {
    const src = source()
    const search = createEntrySearch(src, vi.fn())
    expect(await search.search('   ')).toEqual([])
    expect(src.listEntries).not.toHaveBeenCalled()
  })

  it('lists name matches with no matched alias', async () => {
    const search = createEntrySearch(source(), vi.fn())
    expect(await search.search('船工')).toEqual([{ ...ships, matchedAlias: null }])
  })

  it('finds an entry through its primary alias and keeps the alias text', async () => {
    const search = createEntrySearch(source(), vi.fn())
    expect(await search.search('船夫')).toEqual([{ ...lin, matchedAlias: '船夫' }])
  })

  it('puts name matches before alias matches and does not repeat an entry', async () => {
    const src = source({
      nameMatches: vi.fn(async () => [lin]),
      primaryAlias: vi.fn(async (id: string) => (id === 'e1' ? '林' : null)),
    })
    const hits = await createEntrySearch(src, vi.fn()).search('林')
    expect(hits?.map((h) => [h.id, h.matchedAlias])).toEqual([
      ['e2', null],
      ['e1', '林'],
    ])
  })

  it('drops a response when a newer search started before it finished', async () => {
    let release!: () => void
    const slow = new Promise<EntryRow[]>((resolve) => {
      release = () => resolve([lin])
    })
    const src = source({ nameMatches: vi.fn((q: string) => (q === 'old' ? slow : Promise.resolve([sea]))) })
    const search = createEntrySearch(src, vi.fn())
    const stale = search.search('old')
    const fresh = await search.search('new')
    release()
    expect(await stale).toBeNull()
    expect(fresh).toEqual([{ ...sea, matchedAlias: null }])
  })

  it('caches aliases until reset', async () => {
    const src = source()
    const search = createEntrySearch(src, vi.fn())
    await search.search('船夫')
    await search.search('船夫')
    expect(src.primaryAlias).toHaveBeenCalledTimes(3)
    search.reset()
    await search.search('船夫')
    expect(src.primaryAlias).toHaveBeenCalledTimes(6)
  })

  it('treats a failed alias read as no alias and keeps the other hits', async () => {
    const src = source({
      primaryAlias: vi.fn(async (id: string) => {
        if (id === 'e1') throw new Error('boom')
        return id === 'e2' ? '船夫' : null
      }),
    })
    expect(await createEntrySearch(src, vi.fn()).search('船夫')).toEqual([{ ...lin, matchedAlias: '船夫' }])
  })

  it('reports a failed entry list to the caller and still returns name matches', async () => {
    const onError = vi.fn()
    const src = source({ listEntries: vi.fn(async () => Promise.reject(new Error('down'))) })
    const hits = await createEntrySearch(src, onError).search('海')
    expect(onError).toHaveBeenCalledOnce()
    expect(hits).toEqual([{ ...sea, matchedAlias: null }])
  })
})
