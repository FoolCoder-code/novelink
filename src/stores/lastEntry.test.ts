import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useLastEntryStore } from './lastEntry'

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('lastEntry store', () => {
  it('recalls nothing before an entry is remembered', () => {
    expect(useLastEntryStore().recall('/db/t-char')).toBeUndefined()
  })

  it('remembers the last entry per type base path', () => {
    const store = useLastEntryStore()
    store.remember('/db/t-char', '/db/t-char/e1/relations')
    store.remember('/db/t-fac', '/db/t-fac/f1')
    store.remember('/db/t-char', '/db/t-char/e2')
    expect(store.recall('/db/t-char')).toBe('/db/t-char/e2')
    expect(store.recall('/db/t-fac')).toBe('/db/t-fac/f1')
  })

  it('keeps project and group scopes apart', () => {
    const store = useLastEntryStore()
    store.remember('/db/t-char', '/db/t-char/e1')
    expect(store.recall('/group/db/t-char')).toBeUndefined()
  })
})
