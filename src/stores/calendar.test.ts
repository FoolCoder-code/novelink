import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createRuleset,
  deleteRuleset,
  listRulesets,
  reorderRulesets,
  updateRuleset,
  type EffectiveRuleset,
} from '@/api/calendar'
import { useCalendarStore } from './calendar'

vi.mock('@/api/calendar')

const input = { name: 'Tide', hoursPerDay: 20, minutesPerHour: 50, offsetHours: 0, months: [{ name: 'M1', days: 30 }] }
const saved: EffectiveRuleset = { yearHours: 0, id: 'r1', ...input, leap: 'none', origin: 'project' }

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(listRulesets).mockResolvedValue([saved])
})

describe('useCalendarStore', () => {
  it('loads the visible rulesets', async () => {
    const store = useCalendarStore()
    await store.load()
    expect(store.rulesets).toEqual([saved])
  })

  it('creates and reloads', async () => {
    vi.mocked(createRuleset).mockResolvedValue(saved)
    const store = useCalendarStore()
    const created = await store.create(input)
    expect(createRuleset).toHaveBeenCalledWith(input)
    expect(created).toEqual(saved)
    expect(listRulesets).toHaveBeenCalledOnce()
  })

  it('updates and reloads', async () => {
    vi.mocked(updateRuleset).mockResolvedValue(saved)
    const store = useCalendarStore()
    await store.update('r1', input)
    expect(updateRuleset).toHaveBeenCalledWith('r1', input)
    expect(listRulesets).toHaveBeenCalledOnce()
  })

  it('deletes and reloads', async () => {
    vi.mocked(deleteRuleset).mockResolvedValue(undefined)
    const store = useCalendarStore()
    await store.remove('r1')
    expect(deleteRuleset).toHaveBeenCalledWith('r1')
    expect(listRulesets).toHaveBeenCalledOnce()
  })

  it('reorders with the given ids and reloads', async () => {
    vi.mocked(reorderRulesets).mockResolvedValue(undefined)
    const store = useCalendarStore()
    await store.reorder(['r2', 'r1'])
    expect(reorderRulesets).toHaveBeenCalledWith(['r2', 'r1'])
    expect(listRulesets).toHaveBeenCalledOnce()
  })

  it('keeps the list when a write fails', async () => {
    vi.mocked(createRuleset).mockRejectedValue({ code: 'invalid', message: 'dup' })
    const store = useCalendarStore()
    await store.load()
    await expect(store.create(input)).rejects.toEqual({ code: 'invalid', message: 'dup' })
    expect(store.rulesets).toEqual([saved])
  })
})
