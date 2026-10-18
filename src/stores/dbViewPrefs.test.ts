import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { DEFAULT_VIEW_PREFS, parseViewPrefs, prefsKey, useDbViewPrefsStore } from './dbViewPrefs'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

describe('prefsKey', () => {
  it('keys the choice by scope and type', () => {
    expect(prefsKey('p1', 't-char')).toBe('dbView.p1.t-char')
  })

  it('keeps a project and a group with the same type apart', () => {
    expect(prefsKey('g1', 't-char')).not.toBe(prefsKey('p1', 't-char'))
  })
})

describe('parseViewPrefs', () => {
  it('reads a saved choice', () => {
    expect(parseViewPrefs('{"group":"s1","sort":"mentions","view":"table"}')).toEqual({
      group: 's1',
      sort: 'mentions',
      view: 'table',
    })
  })

  it.each([null, '', 'abc', '[]', '"list"', 'null', '{'])('falls back to the default for %j', (raw) => {
    expect(parseViewPrefs(raw)).toEqual(DEFAULT_VIEW_PREFS)
  })

  it('falls back field by field for values it does not know', () => {
    expect(parseViewPrefs('{"group":"","sort":"color","view":"grid"}')).toEqual({ group: 'none', sort: 'name', view: 'grid' })
  })

  it('does not accept a group that is not a string', () => {
    expect(parseViewPrefs('{"group":3,"sort":"updated","view":"list"}')).toEqual({ group: 'none', sort: 'updated', view: 'list' })
  })
})

describe('useDbViewPrefsStore', () => {
  it('returns the default before anything is saved', () => {
    expect(useDbViewPrefsStore().prefsFor('p1', 't-char')).toEqual(DEFAULT_VIEW_PREFS)
  })

  it('restores the saved choice for the type it was saved under', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) =>
      key === 'dbView.p1.t-char' ? '{"group":"source","sort":"updated","view":"grid"}' : null,
    )
    const store = useDbViewPrefsStore()
    await store.load('p1', 't-char')
    expect(getSetting).toHaveBeenCalledWith('dbView.p1.t-char')
    expect(store.prefsFor('p1', 't-char')).toEqual({ group: 'source', sort: 'updated', view: 'grid' })
  })

  it('keeps each type independent', async () => {
    const store = useDbViewPrefsStore()
    await store.load('p1', 't-char')
    await store.load('p1', 't-fac')
    await store.update('p1', 't-char', { view: 'table', group: 'source' })
    expect(store.prefsFor('p1', 't-fac')).toEqual(DEFAULT_VIEW_PREFS)
    expect(setSetting).toHaveBeenCalledWith('dbView.p1.t-char', JSON.stringify({ group: 'source', sort: 'name', view: 'table' }))
  })

  it('keeps each scope independent', async () => {
    const store = useDbViewPrefsStore()
    await store.update('p1', 't-char', { sort: 'created' })
    expect(store.prefsFor('g1', 't-char')).toEqual(DEFAULT_VIEW_PREFS)
  })

  it('reads a bad saved value as the default', async () => {
    vi.mocked(getSetting).mockResolvedValue('{')
    const store = useDbViewPrefsStore()
    await store.load('p1', 't-char')
    expect(store.prefsFor('p1', 't-char')).toEqual(DEFAULT_VIEW_PREFS)
  })

  it('reads the default when the saved value cannot be loaded', async () => {
    vi.mocked(getSetting).mockRejectedValue(new Error('locked'))
    const store = useDbViewPrefsStore()
    await store.load('p1', 't-char')
    expect(store.prefsFor('p1', 't-char')).toEqual(DEFAULT_VIEW_PREFS)
  })

  it('restores the choice after a restart', async () => {
    const first = useDbViewPrefsStore()
    await first.update('p1', 't-char', { group: 'source', sort: 'mentions', view: 'grid' })
    const saved = vi.mocked(setSetting).mock.calls[0][1]

    setActivePinia(createPinia())
    vi.mocked(getSetting).mockResolvedValue(saved)
    const restarted = useDbViewPrefsStore()
    await restarted.load('p1', 't-char')
    expect(restarted.prefsFor('p1', 't-char')).toEqual({ group: 'source', sort: 'mentions', view: 'grid' })
  })

  it('does not let a late read overwrite a choice the user already made', async () => {
    let release!: (value: string) => void
    vi.mocked(getSetting).mockReturnValue(new Promise((resolve) => (release = resolve)))
    const store = useDbViewPrefsStore()
    const loading = store.load('p1', 't-char')
    await store.update('p1', 't-char', { sort: 'created' })
    release('{"group":"source","sort":"name","view":"grid"}')
    await loading
    expect(store.prefsFor('p1', 't-char')).toEqual({ group: 'none', sort: 'created', view: 'list' })
  })

  it('shows one toast and keeps the chosen value when the write fails', async () => {
    vi.mocked(setSetting).mockRejectedValue(new Error('disk full'))
    const store = useDbViewPrefsStore()
    const toast = useToastStore()
    await store.update('p1', 't-char', { view: 'grid' })
    expect(store.prefsFor('p1', 't-char').view).toBe('grid')
    expect(toast.current?.kind).toBe('error')
  })
})
