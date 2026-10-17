import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { resolveEntryTab, useEntryTabStore } from './entryTab'

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('entryTab store', () => {
  it('starts on the profile tab', () => {
    expect(useEntryTabStore().tab).toBe('profile')
  })

  it('remembers the last tab that was opened', () => {
    const store = useEntryTabStore()
    store.remember('relations')
    expect(store.tab).toBe('relations')
    store.remember('appearances')
    expect(store.tab).toBe('appearances')
  })
})

describe('resolveEntryTab', () => {
  it('keeps a tab the entry offers', () => {
    expect(resolveEntryTab('relations')).toBe('relations')
    expect(resolveEntryTab('appearances', ['profile', 'appearances'])).toBe('appearances')
  })

  it('falls back to profile when the entry does not offer the tab', () => {
    expect(resolveEntryTab('relations', ['profile'])).toBe('profile')
  })
})
