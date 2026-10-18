import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import type { SelectOptions } from '@/db/slots'
import { useToastStore } from '@/stores/toast'
import {
  normalizePreset,
  parseSlotPresets,
  presetOptions,
  presetProblem,
  useSlotPresetsStore,
  type SlotPreset,
} from './slotPresets'

vi.mock('@/api/registry')

const status: SlotPreset = { id: 'p1', name: '狀態', kind: 'SELECT', options: ['存活', '死亡'], defaultValue: '存活' }
const tags: SlotPreset = { id: 'p2', name: '標籤', kind: 'MULTI_SELECT', options: ['主角', '配角', '反派'], defaultValue: ['主角'] }
const age: SlotPreset = { id: 'p3', name: '年齡', kind: 'NUMBER', defaultValue: 18 }
const note: SlotPreset = { id: 'p4', name: '備註', kind: 'LONG_TEXT' }

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

describe('parseSlotPresets', () => {
  it('reads every well-formed preset in order', () => {
    expect(parseSlotPresets(JSON.stringify([status, tags, age, note]))).toEqual([status, tags, age, note])
  })

  it.each([null, '', '{', '"x"', '{"a":1}', 'null'])('reads %j as no presets', (raw) => {
    expect(parseSlotPresets(raw)).toEqual([])
  })

  it('drops a bad entry alone and keeps the rest', () => {
    const raw = JSON.stringify([status, { id: 'x', name: '', kind: 'TEXT' }, { id: 'y', name: '壞', kind: 'DATE' }, age])
    expect(parseSlotPresets(raw)).toEqual([status, age])
  })

  it('drops a second preset whose name matches the first without regard to case or spaces', () => {
    const raw = JSON.stringify([{ id: 'a', name: 'Role', kind: 'TEXT' }, { id: 'b', name: ' role ', kind: 'TEXT' }])
    expect(parseSlotPresets(raw).map((p) => p.id)).toEqual(['a'])
  })

  it('drops a preset whose id repeats', () => {
    const raw = JSON.stringify([note, { ...age, id: note.id }])
    expect(parseSlotPresets(raw)).toEqual([note])
  })

  it('drops a select with a blank or repeated option', () => {
    const raw = JSON.stringify([
      { id: 'a', name: 'A', kind: 'SELECT', options: ['甲', '  '] },
      { id: 'b', name: 'B', kind: 'SELECT', options: ['甲', '甲 '] },
    ])
    expect(parseSlotPresets(raw)).toEqual([])
  })

  it('drops a number default that is not a finite number', () => {
    expect(parseSlotPresets(JSON.stringify([{ id: 'a', name: 'N', kind: 'NUMBER', defaultValue: 'abc' }]))).toEqual([])
  })

  it('drops a multi-select default that is not a subset of its options', () => {
    expect(parseSlotPresets(JSON.stringify([{ ...tags, defaultValue: ['鬼'] }]))).toEqual([])
  })

  it('drops an option list that holds a non-text item', () => {
    expect(parseSlotPresets(JSON.stringify([{ id: 'a', name: 'A', kind: 'SELECT', options: [1] }]))).toEqual([])
  })

  it('keeps the options of a non-select kind out of the preset', () => {
    const raw = JSON.stringify([{ id: 'a', name: 'A', kind: 'TEXT', options: ['x'] }])
    expect(parseSlotPresets(raw)).toEqual([{ id: 'a', name: 'A', kind: 'TEXT' }])
  })
})

describe('normalizePreset', () => {
  it('trims the name and drops a blank default', () => {
    expect(normalizePreset({ name: '  狀態 ', kind: 'TEXT', defaultValue: '   ' })).toEqual({
      id: expect.any(String),
      name: '狀態',
      kind: 'TEXT',
    })
  })

  it('trims select options and default', () => {
    expect(normalizePreset({ id: 's', name: 'S', kind: 'SELECT', options: [' 甲 ', '乙'], defaultValue: ' 甲 ' })).toEqual({
      id: 's',
      name: 'S',
      kind: 'SELECT',
      options: ['甲', '乙'],
      defaultValue: '甲',
    })
  })
})

describe('presetProblem', () => {
  it('names the field that breaks a rule', () => {
    expect(presetProblem({ name: ' ', kind: 'TEXT' }, [])?.field).toBe('name')
    expect(presetProblem({ name: 'x', kind: 'TEXT' }, [{ ...note, name: 'X' }])?.field).toBe('name')
    expect(presetProblem({ name: 'x', kind: 'SELECT', options: ['a', ''] }, [])?.field).toBe('options')
    expect(presetProblem({ name: 'x', kind: 'SELECT', options: ['a'], defaultValue: 'b' }, [])?.field).toBe('defaultValue')
    expect(presetProblem({ name: 'x', kind: 'NUMBER', defaultValue: Number.NaN }, [])?.field).toBe('defaultValue')
  })

  it('lets a preset keep its own name when it is edited', () => {
    expect(presetProblem({ id: note.id, name: '備註', kind: 'LONG_TEXT' }, [note])).toBeNull()
  })

  it('accepts a text default with no options', () => {
    expect(presetProblem({ name: 'x', kind: 'LONG_TEXT', defaultValue: '' }, [])).toBeNull()
  })
})

describe('presetOptions', () => {
  it('turns a select preset into fresh choices each time', () => {
    const first = presetOptions(status) as SelectOptions
    const second = presetOptions(status) as SelectOptions
    expect(first).toEqual({ choices: [{ id: expect.any(String), label: '存活' }, { id: expect.any(String), label: '死亡' }] })
    expect(first.choices[0]!.id).not.toBe(second.choices[0]!.id)
  })

  it('gives no options for a non-select preset', () => {
    expect(presetOptions(age)).toBeUndefined()
  })
})

describe('useSlotPresetsStore', () => {
  it('loads the saved presets from the registry', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify([status]))
    const store = useSlotPresetsStore()
    await store.load()
    expect(getSetting).toHaveBeenCalledWith('slotPresets')
    expect(store.presets).toEqual([status])
  })

  it('blocks writes before a load and says why', async () => {
    const store = useSlotPresetsStore()
    const toast = useToastStore()
    expect(await store.save({ name: 'x', kind: 'TEXT' })).toBeNull()
    expect(setSetting).not.toHaveBeenCalled()
    expect(toast.current?.text).toContain('欄位預設尚未載入，未儲存')
  })

  it('blocks writes after a failed read so saved presets are not overwritten', async () => {
    vi.mocked(getSetting).mockRejectedValue(new Error('boom'))
    const store = useSlotPresetsStore()
    await store.load()
    expect(await store.save({ name: 'x', kind: 'TEXT' })).toBeNull()
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('adds a preset and writes the whole list as JSON under slotPresets', async () => {
    const store = useSlotPresetsStore()
    await store.load()
    const saved = await store.save({ name: '  年齡 ', kind: 'NUMBER', defaultValue: 3 })
    expect(saved).toEqual({ id: expect.any(String), name: '年齡', kind: 'NUMBER', defaultValue: 3 })
    expect(setSetting).toHaveBeenCalledWith('slotPresets', JSON.stringify([saved]))
  })

  it('replaces a preset that has the same id', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify([note]))
    const store = useSlotPresetsStore()
    await store.load()
    await store.save({ id: note.id, name: '摘要', kind: 'TEXT' })
    expect(store.presets.map((p) => [p.id, p.name, p.kind])).toEqual([[note.id, '摘要', 'TEXT']])
  })

  it('shows a name problem as one toast and writes nothing', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify([status]))
    const store = useSlotPresetsStore()
    const toast = useToastStore()
    await store.load()
    expect(await store.save({ name: '狀態', kind: 'TEXT' })).toBeNull()
    expect(toast.current?.text).toContain('名稱不可重複')
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('keeps the new value in the list and toasts once when the write fails', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify([note]))
    vi.mocked(setSetting).mockRejectedValue(new Error('disk full'))
    const store = useSlotPresetsStore()
    const toast = useToastStore()
    await store.load()
    expect(await store.save({ name: '摘要', kind: 'TEXT' })).toBeNull()
    expect(store.presets.map((p) => p.name)).toEqual(['備註', '摘要'])
    expect(toast.current?.kind).toBe('error')
  })

  it('removes a preset by id', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify([status, note]))
    const store = useSlotPresetsStore()
    await store.load()
    expect(await store.remove(status.id)).toBe(true)
    expect(store.presets).toEqual([note])
  })

  it('copies a preset right after itself under a free name', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify([status, note]))
    const store = useSlotPresetsStore()
    await store.load()
    const copy = await store.duplicate(status.id)
    expect(copy).toEqual({ ...status, id: copy!.id, name: '狀態 副本' })
    expect(store.presets.map((p) => p.name)).toEqual(['狀態', '狀態 副本', '備註'])
    await store.duplicate(status.id)
    expect(store.presets.map((p) => p.name)).toEqual(['狀態', '狀態 副本 2', '狀態 副本', '備註'])
  })

  it('moves a preset up and down and refuses to move past the ends', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify([status, tags, note]))
    const store = useSlotPresetsStore()
    await store.load()
    expect(await store.move(note.id, -1)).toBe(true)
    expect(store.presets.map((p) => p.id)).toEqual(['p1', 'p4', 'p2'])
    expect(await store.move(status.id, -1)).toBe(false)
    expect(setSetting).toHaveBeenCalledTimes(1)
  })
})
