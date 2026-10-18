import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getTypeHealth, type TypeHealth } from '@/api/world'
import { useToastStore } from '@/stores/toast'
import { useTypeHealthStore } from './typeHealth'

vi.mock('@/api/world')
vi.mock('@/log', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

function orphans(total: number): TypeHealth {
  return { missingTypeEntries: [{ entryId: 'e1', name: 'Harbor', typeId: 'gone' }], total }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(getTypeHealth).mockReset()
})

describe('type health store', () => {
  it('warns once with the count when entries have a missing type', async () => {
    vi.mocked(getTypeHealth).mockResolvedValue(orphans(3))
    const toast = useToastStore()
    await useTypeHealthStore().checkOnOpen()
    expect(getTypeHealth).toHaveBeenCalledTimes(1)
    expect(toast.current?.text).toContain('3')
    expect(toast.current?.kind).toBe('error')
    expect(useTypeHealthStore().health.total).toBe(3)
  })

  it('stays silent when no entry is missing a type', async () => {
    vi.mocked(getTypeHealth).mockResolvedValue({ missingTypeEntries: [], total: 0 })
    await useTypeHealthStore().checkOnOpen()
    expect(useToastStore().current).toBeNull()
  })

  it('checks again on each session open and warns on each', async () => {
    vi.mocked(getTypeHealth).mockResolvedValue(orphans(2))
    const store = useTypeHealthStore()
    await store.checkOnOpen()
    await store.checkOnOpen()
    expect(getTypeHealth).toHaveBeenCalledTimes(2)
  })

  it('refresh updates the list without a message', async () => {
    vi.mocked(getTypeHealth).mockResolvedValue(orphans(2))
    const store = useTypeHealthStore()
    await store.refresh()
    expect(store.health.missingTypeEntries).toHaveLength(1)
    expect(useToastStore().current).toBeNull()
  })

  it('reports a failed read through the status bar and keeps the result empty', async () => {
    vi.mocked(getTypeHealth).mockRejectedValue(new Error('boom'))
    const store = useTypeHealthStore()
    await store.checkOnOpen()
    expect(useToastStore().current?.kind).toBe('error')
    expect(store.health.total).toBe(0)
  })

  it('drops a result that arrives after a reset', async () => {
    let resolve: (value: TypeHealth) => void = () => {}
    vi.mocked(getTypeHealth).mockReturnValueOnce(new Promise((r) => (resolve = r)))
    const store = useTypeHealthStore()
    const pending = store.checkOnOpen()
    store.reset()
    resolve(orphans(3))
    await pending
    expect(store.health.total).toBe(0)
    expect(useToastStore().current).toBeNull()
  })
})
