import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { usePageStatusStore } from './pageStatus'

describe('pageStatus store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('starts with no items', () => {
    const store = usePageStatusStore()
    expect(store.items).toEqual([])
    expect(store.statusItems).toEqual([])
  })

  it('maps each text to a status item', () => {
    const store = usePageStatusStore()
    store.setItems(['第 3 章', '4,860 字'])
    expect(store.statusItems).toEqual([
      { id: '0', label: '第 3 章', value: '' },
      { id: '1', label: '4,860 字', value: '' },
    ])
  })

  it('clears the items', () => {
    const store = usePageStatusStore()
    store.setItems(['第 3 章'])
    store.clear()
    expect(store.items).toEqual([])
  })
})
