import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { resolveMention } from '@/api/mention'
import { listEntrySummaries, type EntrySummary } from '@/api/summary'
import { resolveMentionIds } from '@/api/mention'
import { listDerivedAliases, listRelationEnds, type DerivedAlias } from '@/api/timeline'
import { useMentionPicker } from './useMentionPicker'

vi.mock('@/api/mention', () => ({ resolveMention: vi.fn(), resolveMentionIds: vi.fn() }))
vi.mock('@/api/timeline', () => ({ listDerivedAliases: vi.fn(), listRelationEnds: vi.fn() }))
vi.mock('@/api/summary', () => ({ listEntrySummaries: vi.fn() }))

const summary = (id: string, name: string, handle: string) => ({ id, name, handle }) as EntrySummary

function setup() {
  const host = {
    field: ref<HTMLElement | null>(null),
    replaceRange: vi.fn(() => 5),
    anchorRange: vi.fn(),
  }
  return { host, picker: useMentionPicker(host) }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(listEntrySummaries).mockResolvedValue([summary('e1', '林默', 'hero'), summary('e2', '沈舟', 'ann')])
  vi.mocked(resolveMention).mockResolvedValue({ status: 'resolved', entryId: 'e1' } as never)
  vi.mocked(listDerivedAliases).mockResolvedValue([])
  vi.mocked(listRelationEnds).mockResolvedValue([])
  vi.mocked(resolveMentionIds).mockImplementation(async (refs) => refs.map(() => ({ status: 'ok' }) as never))
})

const alias = (over: Partial<DerivedAlias> = {}) =>
  ({
    key: 'k',
    relationId: 'r',
    side: 'source',
    otherEntryId: 'e1',
    otherHandle: 'hero',
    head: '師徒',
    values: [],
    valueIds: [],
    aliasesEnabled: true,
    ...over,
  }) as DerivedAlias

describe('useMentionPicker refresh', () => {
  it('offers the plain @ and the braced mention after a typed @', async () => {
    const { picker } = setup()
    await picker.refresh('@', 1)
    expect(picker.open.value).toBe(true)
    expect(picker.items.value.map((i) => i.label)).toEqual(['@', '{{…}}'])
    expect(listEntrySummaries).not.toHaveBeenCalled()
  })

  it('opens with the entries after an opening {{', async () => {
    const { picker } = setup()
    await picker.refresh('{{', 2)
    expect(picker.items.value.map((i) => i.label)).toEqual(['林默', '沈舟'])
    expect(picker.active.value).toBe(0)
  })

  it('closes when the caret is outside any trigger', async () => {
    const { picker } = setup()
    await picker.refresh('{{', 2)
    await picker.refresh('plain', 5)
    expect(picker.open.value).toBe(false)
  })

  it('closes when no entry matches', async () => {
    const { picker } = setup()
    await picker.refresh('{{zzz', 5)
    expect(picker.open.value).toBe(false)
  })

  it('lists only the entries that still resolve', async () => {
    vi.mocked(resolveMentionIds).mockResolvedValue([{ status: 'ok' }, { status: 'entryMissing' }] as never)
    const { picker } = setup()
    await picker.refresh('{{', 2)
    expect(picker.items.value.map((i) => i.key)).toEqual(['e1'])
  })

  it('closes when no listed entry still resolves', async () => {
    vi.mocked(resolveMentionIds).mockResolvedValue([{ status: 'entryMissing' }, { status: 'entryMissing' }] as never)
    const { picker } = setup()
    await picker.refresh('{{', 2)
    expect(picker.open.value).toBe(false)
  })

  it('extends the range over a closing pair right after the caret', async () => {
    const { host, picker } = setup()
    await picker.refresh('{{}}', 2)
    picker.accept({ key: 'x', label: 'x', detail: '', text: '{{x}}', ref: { entryId: 'e9' } })
    expect(host.anchorRange).toHaveBeenCalledWith({ start: 0, end: 4 }, '{{x}}', { entryId: 'e9' })
  })

  it('fetches the entries once until the session ends', async () => {
    const { picker } = setup()
    await picker.refresh('{{', 2)
    await picker.refresh('{{h', 3)
    expect(listEntrySummaries).toHaveBeenCalledTimes(1)
    picker.endSession()
    await picker.refresh('{{', 2)
    expect(listEntrySummaries).toHaveBeenCalledTimes(2)
  })
})

describe('useMentionPicker accept', () => {
  it('replaces the trigger with an open braced item and opens the keys stage for an entry with relations', async () => {
    const { host, picker } = setup()
    vi.mocked(listRelationEnds).mockResolvedValue([{ relation: { id: 'r', sourceEntryId: 'e1', targetEntryId: 'e2', kind: '師徒' } }] as never)
    vi.mocked(listDerivedAliases).mockResolvedValue([alias()])
    await picker.refresh('{{', 2)
    picker.accept(picker.items.value[0])
    expect(host.replaceRange).toHaveBeenCalledWith({ start: 0, end: 2 }, '{{hero:}}', 7)
    await flushPromises()
    expect(picker.items.value.map((i) => i.key)).toEqual(['self', '師徒:ann'])
  })

  it('anchors the entry when its keys stage is empty', async () => {
    const { host, picker } = setup()
    await picker.refresh('{{', 2)
    picker.accept(picker.items.value[0])
    await flushPromises()
    expect(host.anchorRange).toHaveBeenCalledWith({ start: 0, end: 7 }, '{{hero}}', { entryId: 'e1' })
    expect(picker.open.value).toBe(false)
  })

  it('anchors straight away for an item with a reference and no next stage', async () => {
    const { host, picker } = setup()
    await picker.refresh('{{', 2)
    picker.accept({ key: 'x', label: 'x', detail: '', text: '{{x}}', ref: { entryId: 'e9' } })
    expect(host.anchorRange).toHaveBeenCalledWith({ start: 0, end: 2 }, '{{x}}', { entryId: 'e9' })
  })

  it('closes without a range or a reference', async () => {
    const { host, picker } = setup()
    picker.accept({ key: 'x', label: 'x', detail: '', text: '' })
    expect(host.anchorRange).not.toHaveBeenCalled()
    expect(host.replaceRange).not.toHaveBeenCalled()
  })

  it('turns a typed @ into braces with the caret inside, then opens the entries', async () => {
    const { host, picker } = setup()
    await picker.refresh('@', 1)
    picker.accept(picker.items.value[1])
    expect(host.replaceRange).toHaveBeenCalledWith({ start: 0, end: 1 }, '{{}}', 2)
    await flushPromises()
    expect(picker.items.value.map((i) => i.label)).toEqual(['林默', '沈舟'])
  })

  it('keeps the plain @ and changes nothing', async () => {
    const { host, picker } = setup()
    await picker.refresh('@', 1)
    picker.accept(picker.items.value[0])
    expect(picker.open.value).toBe(false)
    expect(host.replaceRange).not.toHaveBeenCalled()
    expect(host.anchorRange).not.toHaveBeenCalled()
  })

  it('opens the entries at the selection for openBraces, the Ctrl+J insert', async () => {
    const { host, picker } = setup()
    picker.openBraces({ start: 3, end: 3 })
    expect(host.replaceRange).toHaveBeenCalledWith({ start: 3, end: 3 }, '{{}}', 2)
    await flushPromises()
    expect(picker.items.value.map((i) => i.key)).toEqual(['e1', 'e2'])
  })
})

describe('useMentionPicker keyboard', () => {
  const key = (k: string) => new KeyboardEvent('keydown', { key: k, cancelable: true })

  it('moves the active item and wraps around', async () => {
    const { picker } = setup()
    await picker.refresh('{{', 2)
    picker.onKeydown(key('ArrowDown'))
    expect(picker.active.value).toBe(1)
    picker.onKeydown(key('ArrowDown'))
    expect(picker.active.value).toBe(0)
    picker.onKeydown(key('ArrowUp'))
    expect(picker.active.value).toBe(1)
  })

  it('accepts the active item on Enter', async () => {
    const { host, picker } = setup()
    await picker.refresh('{{', 2)
    picker.onKeydown(key('ArrowDown'))
    picker.onKeydown(key('Enter'))
    expect(host.replaceRange).toHaveBeenCalledWith({ start: 0, end: 2 }, '{{ann:}}', 6)
  })

  it('closes on Escape without touching the text', async () => {
    const { host, picker } = setup()
    await picker.refresh('{{', 2)
    picker.onKeydown(key('Escape'))
    expect(picker.open.value).toBe(false)
    expect(host.replaceRange).not.toHaveBeenCalled()
  })

  it('ignores keys while closed', () => {
    const { picker } = setup()
    const event = key('ArrowDown')
    picker.onKeydown(event)
    expect(event.defaultPrevented).toBe(false)
  })
})

describe('useMentionPicker placement', () => {
  it('places the picker below the field when it fits', async () => {
    const { host, picker } = setup()
    host.field.value = { offsetHeight: 40, getBoundingClientRect: () => ({ bottom: 100, left: 0 }) } as HTMLElement
    picker.placePicker()
    expect(picker.pickerStyle.value).toEqual({ top: '44px', left: '0px' })
  })

  it('flips the picker above the field near the bottom of the viewport', async () => {
    const { host, picker } = setup()
    host.field.value = { offsetHeight: 40, getBoundingClientRect: () => ({ bottom: 760, left: 0 }) } as HTMLElement
    picker.placePicker()
    expect(picker.pickerStyle.value.top).toBe('-244px')
  })

  it('leaves the position alone without a field', () => {
    const { picker } = setup()
    picker.placePicker()
    expect(picker.pickerStyle.value).toEqual({ top: '0px', left: '0px' })
  })
})
