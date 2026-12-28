import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { resolveMention } from '@/api/mention'
import { listEntrySummaries, type EntrySummary } from '@/api/summary'
import { resolveMentionIds } from '@/api/mention'
import { listDerivedAliases, listRelationEnds, type DerivedAlias } from '@/api/timeline'
import { listSlots, type Slot } from '@/api/world'
import { useToastStore } from '@/stores/toast'
import { useMentionPicker, type LineBox } from './useMentionPicker'

vi.mock('@/api/mention', () => ({ resolveMention: vi.fn(), resolveMentionIds: vi.fn() }))
vi.mock('@/api/timeline', () => ({ listDerivedAliases: vi.fn(), listRelationEnds: vi.fn() }))
vi.mock('@/api/summary', () => ({ listEntrySummaries: vi.fn() }))
vi.mock('@/api/world', () => ({ listSlots: vi.fn() }))

const summary = (id: string, name: string, handle: string) => ({ id, name, handle, typeId: 't1' }) as EntrySummary

function setup() {
  const host = {
    field: ref<HTMLElement | null>(null),
    caretBox: vi.fn((): LineBox | null => null),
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
  const withRelation = () => {
    vi.mocked(listRelationEnds).mockResolvedValue([{ relation: { id: 'r', sourceEntryId: 'e1', targetEntryId: 'e2', kind: '師徒' } }] as never)
    vi.mocked(listDerivedAliases).mockResolvedValue([alias()])
  }

  it('finishes the mention on the chosen entry, also when it has relations', async () => {
    withRelation()
    const { host, picker } = setup()
    await picker.refresh('{{', 2)
    expect(picker.hint.value).toContain('「:」')
    picker.accept(picker.items.value[0])
    expect(host.anchorRange).toHaveBeenCalledWith({ start: 0, end: 2 }, '{{hero}}', { entryId: 'e1' })
    expect(picker.open.value).toBe(false)
  })

  it('goes on to the relations of the active entry when a colon follows part of its name', async () => {
    withRelation()
    const { host, picker } = setup()
    await picker.refresh('{{林}}', 3)
    await picker.refresh('{{林：}}', 4)
    await flushPromises()
    expect(host.replaceRange).toHaveBeenCalledWith({ start: 0, end: 6 }, '{{hero:}}', 7)
    expect(picker.items.value.map((i) => i.key)).toEqual(['self', '師徒:ann'])
    expect(picker.hint.value).toBe('')
  })

  it('finishes on the entry when a colon asks for relations and it has none', async () => {
    const { host, picker } = setup()
    await picker.refresh('{{林}}', 3)
    await picker.refresh('{{林:}}', 4)
    await flushPromises()
    expect(host.anchorRange).toHaveBeenCalledWith({ start: 0, end: 7 }, '{{hero}}', { entryId: 'e1' })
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
    expect(host.anchorRange).toHaveBeenCalledWith({ start: 0, end: 2 }, '{{ann}}', { entryId: 'e2' })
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
  const at = (host: ReturnType<typeof setup>['host'], line: LineBox | null) => {
    host.field.value = document.createElement('div')
    host.field.value.getBoundingClientRect = () => ({ left: 100, top: 50, right: 900, bottom: 700, height: 650 }) as DOMRect
    host.caretBox.mockReturnValue(line)
  }

  it('opens under the line the caret is on', () => {
    const { host, picker } = setup()
    at(host, { left: 300, top: 200, bottom: 230 })
    picker.placePicker()
    expect(picker.pickerStyle.value).toEqual({ left: '200px', top: '184px', maxHeight: '240px' })
  })

  it('opens above a line near the bottom of the window, against that line', () => {
    const { host, picker } = setup()
    at(host, { left: 300, top: 650, bottom: 680 })
    picker.placePicker()
    expect(picker.pickerStyle.value).toEqual({ left: '200px', bottom: '54px', maxHeight: '240px' })
  })

  it('stays inside the window at its right edge', () => {
    const { host, picker } = setup()
    at(host, { left: 1000, top: 200, bottom: 230 })
    picker.placePicker()
    expect(picker.pickerStyle.value.left).toBe(`${window.innerWidth - 240 - 8 - 100}px`)
  })

  it('goes under the field when the browser cannot place the caret, and nowhere without a field', () => {
    const { host, picker } = setup()
    picker.placePicker()
    expect(picker.pickerStyle.value).toEqual({})
    at(host, null)
    host.field.value!.getBoundingClientRect = () => ({ left: 100, top: 50, bottom: 90 }) as DOMRect
    picker.placePicker()
    expect(picker.pickerStyle.value.top).toBe('44px')
  })
})

describe('useMentionPicker slot links', () => {
  const slot = (id: string, name: string, kind: Slot['kind']) => ({ id, name, kind, typeId: 't1', optionsJson: null }) as Slot
  const VALUES: Record<string, string | null> = { age: '17', title: null, bio: '"很長"' }

  beforeEach(() => {
    vi.mocked(listSlots).mockResolvedValue([slot('age', '年齡', 'NUMBER'), slot('title', '稱號', 'TEXT'), slot('bio', '簡介', 'LONG_TEXT')])
    vi.mocked(resolveMentionIds).mockImplementation(async (refs) =>
      refs.map((ref) => {
        const s = ref.slotId ? [slot('age', '年齡', 'NUMBER'), slot('title', '稱號', 'TEXT'), slot('bio', '簡介', 'LONG_TEXT')].find((x) => x.id === ref.slotId) : undefined
        const field = s && { name: s.name, kind: s.kind, optionsJson: null, valueJson: VALUES[s.id] ?? null }
        return { status: 'ok', displayText: null, handle: 'hero', name: '林默', typeId: 't1', entryId: ref.entryId, literal: null, slot: field ?? null }
      }),
    )
  })

  it('goes on to the fields of the active entry when a dot follows part of its name', async () => {
    const { host, picker } = setup()
    await picker.refresh('{{林}}', 3)
    expect(picker.hint.value).toContain('「.」')
    await picker.refresh('{{林.}}', 4)
    await flushPromises()
    expect(host.replaceRange).toHaveBeenCalledWith({ start: 0, end: 6 }, '{{hero.}}', 7)
    expect(listSlots).toHaveBeenCalledWith('t1')
    expect(picker.items.value.map((i) => i.label)).toEqual(['年齡', '稱號', '簡介'])
    expect(picker.items.value[0]!.detail).toBe('17')
    picker.accept(picker.items.value[0]!)
    expect(host.anchorRange).toHaveBeenCalledWith({ start: 0, end: 7 }, '{{hero.年齡}}', { entryId: 'e1', slotId: 'age' })
  })

  it('lists the fields whose name holds what is typed after the dot', async () => {
    const { picker } = setup()
    await picker.refresh('{{hero.稱', 8)
    expect(picker.items.value.map((i) => i.label)).toEqual(['稱號'])
    expect(useToastStore().current).toBeNull()
  })

  it('links a field it cannot show yet, and says so once in the status bar', async () => {
    const { host, picker } = setup()
    await picker.refresh('{{hero.簡', 8)
    picker.accept(picker.items.value[0]!)
    expect(host.anchorRange).toHaveBeenCalledWith({ start: 0, end: 8 }, '{{hero.簡介}}', { entryId: 'e1', slotId: 'bio' })
    expect(useToastStore().current).toMatchObject({ kind: 'info' })
  })
})
