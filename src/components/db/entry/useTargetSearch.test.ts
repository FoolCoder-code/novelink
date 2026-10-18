import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, type UnwrapRef } from 'vue'
import type { EntryRef } from '@/components/slots/types'
import { useTargetSearch } from './useTargetSearch'

type TargetSearch = UnwrapRef<ReturnType<typeof useTargetSearch>>

const entries: EntryRef[] = [
  { id: 'e2', name: '甲', typeId: 't' } as EntryRef,
  { id: 'self', name: '自己', typeId: 't' } as EntryRef,
  { id: 'e3', name: '乙', typeId: 't' } as EntryRef,
]

function host(search = vi.fn(async () => entries), onEdit = vi.fn()) {
  const Host = defineComponent({
    setup() {
      return useTargetSearch({ idPrefix: 'p', search, excludeId: () => 'self', onEdit })
    },
    render: () => null,
  })
  const wrapper = mount(Host)
  return { vm: wrapper.vm as unknown as TargetSearch, search, onEdit }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useTargetSearch', () => {
  it('debounces the search and keeps the latest text', async () => {
    const { vm, search } = host()
    vm.query = 'a'
    vm.onQuery()
    vm.query = 'ab'
    vm.onQuery()
    await vi.advanceTimersByTimeAsync(199)
    expect(search).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(search).toHaveBeenCalledTimes(1)
    expect(search).toHaveBeenCalledWith('ab')
  })

  it('lists matches without the entry being related to itself and activates the first', async () => {
    const { vm } = host()
    vm.query = '甲'
    vm.onQuery()
    await vi.advanceTimersByTimeAsync(200)
    expect(vm.results.map((e) => e.id)).toEqual(['e2', 'e3'])
    expect(vm.activeIndex).toBe(0)
    expect(vm.open).toBe(true)
  })

  it('clears the active index when nothing matches', async () => {
    const { vm } = host(vi.fn(async () => []))
    vm.query = 'zzz'
    vm.onQuery()
    await vi.advanceTimersByTimeAsync(200)
    expect(vm.results).toEqual([])
    expect(vm.activeIndex).toBe(-1)
  })

  it('reports an edit and forgets the picked entry when the text changes', () => {
    const { vm, onEdit } = host()
    vm.picked = entries[0]
    vm.onQuery()
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(vm.picked).toBeNull()
    expect(vm.open).toBe(true)
  })

  it('picks an entry into the query and closes the list', async () => {
    const { vm } = host()
    vm.query = '甲'
    vm.onQuery()
    await vi.advanceTimersByTimeAsync(200)
    vm.pick(entries[2])
    expect(vm.picked).toEqual(entries[2])
    expect(vm.query).toBe('乙')
    expect(vm.open).toBe(false)
    expect(vm.activeIndex).toBe(-1)
  })

  it('moves the active option with arrows, wrapping at both ends', async () => {
    const { vm } = host()
    vm.query = '甲'
    vm.onQuery()
    await vi.advanceTimersByTimeAsync(200)
    vm.onComboKey(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
    expect(vm.activeIndex).toBe(1)
    vm.onComboKey(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    expect(vm.activeIndex).toBe(0)
  })

  it('picks the active option on Enter and closes on Escape', async () => {
    const { vm } = host()
    vm.query = '甲'
    vm.onQuery()
    await vi.advanceTimersByTimeAsync(200)
    vm.onComboKey(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(vm.picked?.id).toBe('e2')
    vm.query = '乙'
    vm.onQuery()
    vm.onComboKey(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(vm.open).toBe(false)
  })

  it('clears the query and the pick together', () => {
    const { vm } = host()
    vm.query = '甲'
    vm.picked = entries[0]
    vm.clear()
    expect(vm.query).toBe('')
    expect(vm.picked).toBeNull()
  })

  it('names options with the id prefix', () => {
    const { vm } = host()
    expect(vm.optionId(2)).toBe('p-opt-2')
  })
})
