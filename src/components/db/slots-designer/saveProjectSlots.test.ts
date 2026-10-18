import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createProjectSlot,
  deleteProjectSlot,
  reorderProjectSlots,
  setProjectSlotOverride,
  updateProjectSlot,
  type Slot,
} from '@/api/world'
import type { ProjectSlotPlan } from './useSlotsDraft'
import { saveProjectSlots } from './saveProjectSlots'

vi.mock('@/api/world')

const emptyPlan: ProjectSlotPlan = { creates: [], updates: [], deletes: [], overrides: [], order: ['p1', 'p2'], savedOrder: ['p1', 'p2'] }

function created(id: string): Slot {
  return { id, typeId: 'g-fac', name: '新', kind: 'TEXT', required: false, showInList: false, optionsJson: null, sort: 0, origin: 'project', systemKey: null, system: false }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(createProjectSlot).mockImplementation(async () => created('p-new'))
})

describe('saveProjectSlots', () => {
  it('makes no calls when the plan is empty', async () => {
    await saveProjectSlots('g-fac', emptyPlan)
    expect(createProjectSlot).not.toHaveBeenCalled()
    expect(updateProjectSlot).not.toHaveBeenCalled()
    expect(deleteProjectSlot).not.toHaveBeenCalled()
    expect(reorderProjectSlots).not.toHaveBeenCalled()
  })

  it('runs deletes, overrides, updates and creates, then skips reorder when the order holds', async () => {
    const plan: ProjectSlotPlan = {
      creates: [{ key: 'new-1', name: '幸運數', kind: 'NUMBER', required: true, showInList: false, optionsJson: '{}' }],
      updates: [{ id: 'p1', name: '綽號', required: false, showInList: true, optionsJson: null }],
      deletes: ['p2'],
      overrides: [{ groupSlotId: 'g1', name: '出身', required: true, showInList: false, optionsJson: null }],
      order: ['p1', 'new-1'],
      savedOrder: ['p1', 'p2'],
    }
    await saveProjectSlots('g-fac', plan)
    expect(createProjectSlot).toHaveBeenCalledWith('g-fac', '幸運數', 'NUMBER', true, false, '{}')
    expect(updateProjectSlot).toHaveBeenCalledWith('p1', '綽號', false, true, null)
    expect(deleteProjectSlot).toHaveBeenCalledWith('p2')
    expect(setProjectSlotOverride).toHaveBeenCalledWith('g1', '出身', true, false, null)
    expect(reorderProjectSlots).not.toHaveBeenCalled()
    const order = [
      vi.mocked(deleteProjectSlot).mock.invocationCallOrder[0],
      vi.mocked(setProjectSlotOverride).mock.invocationCallOrder[0],
      vi.mocked(updateProjectSlot).mock.invocationCallOrder[0],
      vi.mocked(createProjectSlot).mock.invocationCallOrder[0],
    ]
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('stops at a failed override and does not create, update or reorder after it', async () => {
    vi.mocked(setProjectSlotOverride).mockRejectedValue({ code: 'invalid', message: 'duplicate slot name: 出身' })
    const plan: ProjectSlotPlan = {
      creates: [{ key: 'new-1', name: '新', kind: 'TEXT', required: false, showInList: false, optionsJson: null }],
      updates: [{ id: 'p1', name: '綽號', required: false, showInList: false, optionsJson: null }],
      deletes: [],
      overrides: [{ groupSlotId: 'g1', name: '出身', required: false, showInList: false, optionsJson: null }],
      order: ['p1', 'new-1'],
      savedOrder: ['p1', 'p2'],
    }
    await expect(saveProjectSlots('g-fac', plan)).rejects.toMatchObject({ code: 'invalid' })
    expect(updateProjectSlot).not.toHaveBeenCalled()
    expect(createProjectSlot).not.toHaveBeenCalled()
    expect(reorderProjectSlots).not.toHaveBeenCalled()
  })

  it('reorders with the ids the backend returned when a created row sits above a saved one', async () => {
    const plan: ProjectSlotPlan = {
      creates: [{ key: 'new-1', name: '新', kind: 'TEXT', required: false, showInList: false, optionsJson: null }],
      updates: [],
      deletes: [],
      overrides: [],
      order: ['new-1', 'p1', 'p2'],
      savedOrder: ['p1', 'p2'],
    }
    await saveProjectSlots('g-fac', plan)
    expect(reorderProjectSlots).toHaveBeenCalledWith('g-fac', ['p-new', 'p1', 'p2'])
    expect(vi.mocked(reorderProjectSlots).mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(createProjectSlot).mock.invocationCallOrder[0],
    )
  })

  it('reorders saved rows after a move', async () => {
    await saveProjectSlots('g-fac', { ...emptyPlan, order: ['p2', 'p1'] })
    expect(reorderProjectSlots).toHaveBeenCalledWith('g-fac', ['p2', 'p1'])
    expect(createProjectSlot).not.toHaveBeenCalled()
  })

  it('stops at the first failure and does not run the later steps', async () => {
    vi.mocked(updateProjectSlot).mockRejectedValue({ code: 'invalid', message: 'duplicate slot name: 綽號' })
    const plan: ProjectSlotPlan = {
      creates: [],
      updates: [{ id: 'p1', name: '綽號', required: false, showInList: false, optionsJson: null }],
      deletes: ['p2'],
      overrides: [],
      order: ['p1'],
      savedOrder: ['p1', 'p2'],
    }
    await expect(saveProjectSlots('g-fac', plan)).rejects.toMatchObject({ code: 'invalid' })
    expect(deleteProjectSlot).toHaveBeenCalledWith('p2')
    expect(reorderProjectSlots).not.toHaveBeenCalled()
  })
})
