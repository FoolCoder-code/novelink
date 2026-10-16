import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDirtyStore } from './dirty'

function source() {
  return { save: vi.fn(() => Promise.resolve()), discard: vi.fn() }
}

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('dirty store', () => {
  it('tracks dirty sources by id', () => {
    const store = useDirtyStore()
    store.register('a', source())
    store.register('b', source())
    expect(store.isDirty).toBe(false)
    store.setDirty('b', true)
    expect(store.isDirty).toBe(true)
    expect(store.dirtyIds).toEqual(['b'])
  })

  it('drops a source when it is unregistered', () => {
    const store = useDirtyStore()
    store.register('a', source())
    store.setDirty('a', true)
    store.unregister('a')
    expect(store.isDirty).toBe(false)
    expect(store.dirtyIds).toEqual([])
  })

  it('resolves true without a dialog when nothing is dirty', async () => {
    const store = useDirtyStore()
    store.register('a', source())
    await expect(store.confirmDiscard()).resolves.toBe(true)
    expect(store.confirmOpen).toBe(false)
  })

  it('saves dirty sources and resolves true on save', async () => {
    const store = useDirtyStore()
    const a = source()
    const b = source()
    store.register('a', a)
    store.register('b', b)
    store.setDirty('a', true)
    const result = store.confirmDiscard()
    expect(store.confirmOpen).toBe(true)
    store.answer('save')
    await expect(result).resolves.toBe(true)
    expect(a.save).toHaveBeenCalledTimes(1)
    expect(a.discard).not.toHaveBeenCalled()
    expect(b.save).not.toHaveBeenCalled()
    expect(store.isDirty).toBe(false)
    expect(store.confirmOpen).toBe(false)
  })

  it('discards dirty sources and resolves true on discard', async () => {
    const store = useDirtyStore()
    const a = source()
    store.register('a', a)
    store.setDirty('a', true)
    const result = store.confirmDiscard()
    store.answer('discard')
    await expect(result).resolves.toBe(true)
    expect(a.discard).toHaveBeenCalledTimes(1)
    expect(a.save).not.toHaveBeenCalled()
    expect(store.isDirty).toBe(false)
  })

  it('resolves false and keeps dirty flags on cancel', async () => {
    const store = useDirtyStore()
    const a = source()
    store.register('a', a)
    store.setDirty('a', true)
    const result = store.confirmDiscard()
    store.answer('cancel')
    await expect(result).resolves.toBe(false)
    expect(a.save).not.toHaveBeenCalled()
    expect(a.discard).not.toHaveBeenCalled()
    expect(store.dirtyIds).toEqual(['a'])
    expect(store.confirmOpen).toBe(false)
    expect(store.pending).toBeNull()
  })

  it('resolves false and stays dirty when a save rejects', async () => {
    const store = useDirtyStore()
    store.register('a', { save: () => Promise.reject(new Error('disk')), discard: vi.fn() })
    store.setDirty('a', true)
    const result = store.confirmDiscard()
    store.answer('save')
    await expect(result).resolves.toBe(false)
    expect(store.dirtyIds).toEqual(['a'])
    expect(store.confirmOpen).toBe(false)
  })

  it('shares one dialog between concurrent calls', async () => {
    const store = useDirtyStore()
    const a = source()
    store.register('a', a)
    store.setDirty('a', true)
    const first = store.confirmDiscard()
    const second = store.confirmDiscard()
    store.answer('save')
    await expect(Promise.all([first, second])).resolves.toEqual([true, true])
    expect(a.save).toHaveBeenCalledTimes(1)
  })

  it('ignores answer when no dialog is open', () => {
    const store = useDirtyStore()
    expect(() => store.answer('discard')).not.toThrow()
    expect(store.confirmOpen).toBe(false)
  })
})
