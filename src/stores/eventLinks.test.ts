import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEventLink, deleteEventLink, listEventLinks, type EventLink } from '@/api/timeline'
import { useToastStore } from './toast'
import { useEventLinksStore } from './eventLinks'

vi.mock('@/api/timeline', () => ({
  listEventLinks: vi.fn(),
  createEventLink: vi.fn(),
  deleteEventLink: vi.fn(),
}))
vi.mock('@/log', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const link: EventLink = { id: 'l1', aEntryId: 'a', aSide: 'end', bEntryId: 'b', bSide: 'start' }

beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  vi.mocked(listEventLinks).mockReset().mockResolvedValue([link])
  vi.mocked(createEventLink).mockReset().mockResolvedValue(link)
  vi.mocked(deleteEventLink).mockReset().mockResolvedValue(undefined)
})

afterEach(() => {
  useToastStore().clear()
  vi.useRealTimers()
})

describe('event links store', () => {
  it('loads the links', async () => {
    const store = useEventLinksStore()
    await store.load()
    expect(store.links).toEqual([link])
  })

  it('reports a failed load through the status bar', async () => {
    vi.mocked(listEventLinks).mockRejectedValueOnce(new Error('boom'))
    const store = useEventLinksStore()
    await store.load()
    expect(useToastStore().current?.kind).toBe('error')
    expect(store.links).toEqual([])
  })

  it('creates a link and reloads the list', async () => {
    const store = useEventLinksStore()
    const ok = await store.create('a', 'end', 'b', 'start')
    expect(ok).toBe(true)
    expect(createEventLink).toHaveBeenCalledWith('a', 'end', 'b', 'start')
    expect(listEventLinks).toHaveBeenCalled()
  })

  it('keeps the list and shows the refusal when a create is rejected', async () => {
    vi.mocked(createEventLink).mockRejectedValueOnce(new Error('同軌不可連結'))
    const store = useEventLinksStore()
    const ok = await store.create('a', 'end', 'a', 'start')
    expect(ok).toBe(false)
    expect(useToastStore().current?.kind).toBe('error')
  })

  it('deletes a link and reloads the list', async () => {
    const store = useEventLinksStore()
    const ok = await store.remove('l1')
    expect(ok).toBe(true)
    expect(deleteEventLink).toHaveBeenCalledWith('l1')
    expect(listEventLinks).toHaveBeenCalled()
  })

  it('marks every blocked event, and a later shift report replaces the marks', () => {
    const store = useEventLinksStore()
    store.reportShift({ moved: [], blocked: ['b', 'c'] })
    expect(store.blocked).toEqual(['b', 'c'])
    store.reportShift({ moved: ['d'], blocked: [] })
    expect(store.blocked).toEqual([])
  })

  it('clears the blocked marks on demand', () => {
    const store = useEventLinksStore()
    store.reportShift({ moved: [], blocked: ['b'] })
    store.clearBlocked()
    expect(store.blocked).toEqual([])
  })

  it('shows no notice and returns no blocked events for a write that moved nothing', () => {
    const store = useEventLinksStore()
    expect(store.reportShift({ moved: [], blocked: [] })).toEqual([])
    expect(useToastStore().current).toBeNull()
  })

  it('shows one info notice with both counts when events moved', () => {
    const store = useEventLinksStore()
    expect(store.reportShift({ moved: ['b', 'c'], blocked: [] })).toEqual([])
    const toast = useToastStore()
    expect(toast.current).toMatchObject({ kind: 'info' })
    expect(toast.current?.text).toContain('2 個事件已位移')
    expect(toast.current?.text).toContain('0 個事件未能位移')
  })

  it('shows one error notice and returns the blocked events', () => {
    const store = useEventLinksStore()
    expect(store.reportShift({ moved: ['b'], blocked: ['c', 'd'] })).toEqual(['c', 'd'])
    const toast = useToastStore()
    expect(toast.current).toMatchObject({ kind: 'error' })
    expect(toast.current?.text).toContain('1 個事件已位移')
    expect(toast.current?.text).toContain('2 個事件未能位移')
  })

  it('marks moved events until the highlight time passes', () => {
    const store = useEventLinksStore()
    store.reportShift({ moved: ['b'], blocked: [] })
    expect(store.moved).toEqual(['b'])
    vi.advanceTimersByTime(2000)
    expect(store.moved).toEqual([])
  })
})
